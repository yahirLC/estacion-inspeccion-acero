/**
 * Dashboard de calidad (Chart.js), alimentado por consultas SQL a la base local.
 *  1. Barras: defectos por tipo.
 *  2. Barras: % de rechazo por turno.
 *  3. Línea: defectos por minuto en la sesión actual.
 *  4. Tabla: últimas 20 detecciones con miniatura del defecto.
 * Las dos gráficas de barras respetan el selector de alcance (hoy / 7 días / histórico).
 */
import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Filler,
} from 'chart.js';
import { CLASES, FUENTE, INFO_CLASE } from '../config';
import type { BaseDatos } from '../db/baseDatos';
import { $ } from '../ui/dom';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler);

// Estilo base: ejes y rejilla discretos, texto con los tonos del panel.
Chart.defaults.color = '#abb3bf';
Chart.defaults.borderColor = '#404854';
Chart.defaults.font.family = FUENTE.ui;
Chart.defaults.font.size = 12;
Chart.defaults.animation = false;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.plugins.tooltip.backgroundColor = '#1c2127';
Chart.defaults.plugins.tooltip.borderColor = '#5f6b7c';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.titleColor = '#f6f7f9';
Chart.defaults.plugins.tooltip.bodyColor = '#f6f7f9';
Chart.defaults.plugins.tooltip.padding = 8;

const COLOR_TURNO = '#4c90f0'; // una sola serie => un solo color (sin leyenda)
const COLOR_LIMITE = '#fbb360';

type Alcance = 'hoy' | '7d' | 'todo';

/** Filtro SQL por alcance, aplicado a la columna fecha_hora. */
function filtroFecha(alcance: Alcance, columna = 'fecha_hora') {
  if (alcance === 'hoy') return `${columna} >= date('now','localtime')`;
  if (alcance === '7d') return `${columna} >= date('now','localtime','-6 days')`;
  return '1 = 1';
}

export class Dashboard {
  private graficaTipos: Chart<'bar'>;
  private graficaTurnos: Chart<'bar'>;
  private graficaMinuto: Chart<'line'>;
  private alcance: Alcance = 'hoy';
  /** Miniaturas en memoria por id de defecto (no se guardan en la base). */
  private miniaturas = new Map<number, string>();
  private pendiente = false;
  visible = false;

  constructor(private bd: BaseDatos, private limiteRechazo: number) {
    const ejeEntero = { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#383e47' } };

    this.graficaTipos = new Chart($<HTMLCanvasElement>('g-tipos'), {
      type: 'bar',
      data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderRadius: 4, borderSkipped: 'start', barPercentage: 0.7 }] },
      options: {
        indexAxis: 'y',
        scales: { x: ejeEntero, y: { grid: { display: false }, ticks: { color: '#f6f7f9' } } },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.parsed.x} defectos` } } },
      },
    });

    this.graficaTurnos = new Chart($<HTMLCanvasElement>('g-turnos'), {
      type: 'bar',
      data: {
        labels: ['Turno 1', 'Turno 2', 'Turno 3'],
        datasets: [{ data: [], backgroundColor: COLOR_TURNO, borderRadius: 4, borderSkipped: 'start', barPercentage: 0.55 }],
      },
      options: {
        scales: {
          y: { beginAtZero: true, suggestedMax: 50, ticks: { callback: (v) => `${v}%` }, grid: { color: '#383e47' } },
          x: { grid: { display: false }, ticks: { color: '#f6f7f9' } },
        },
        plugins: {
          tooltip: {
            callbacks: {
              label: (c) => {
                const extra = (c.dataset as unknown as { extra?: string[] }).extra?.[c.dataIndex] ?? '';
                return ` ${(c.parsed.y ?? 0).toFixed(1)}% de rechazo ${extra}`;
              },
            },
          },
        },
      },
      plugins: [lineaLimite(() => this.limiteRechazo)],
    });

    this.graficaMinuto = new Chart($<HTMLCanvasElement>('g-minuto'), {
      type: 'line',
      data: {
        labels: [],
        datasets: [{
          data: [], borderColor: COLOR_TURNO, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5,
          pointHitRadius: 12, tension: 0.25, fill: true, backgroundColor: 'rgba(76,144,240,0.15)',
        }],
      },
      options: {
        interaction: { mode: 'index', intersect: false },
        scales: { y: ejeEntero, x: { grid: { display: false }, ticks: { maxTicksLimit: 10, autoSkip: true } } },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.parsed.y} defectos` } } },
      },
    });

    const sel = $<HTMLSelectElement>('sel-alcance');
    sel.addEventListener('change', () => {
      this.alcance = sel.value as Alcance;
      this.actualizar();
    });
  }

  guardarMiniatura(idDefecto: number, dataUrl: string) {
    this.miniaturas.set(idDefecto, dataUrl);
    if (this.miniaturas.size > 300) this.miniaturas.delete(this.miniaturas.keys().next().value!);
  }

  /** Pide una actualización (agrupada: máximo una por segundo). */
  solicitarActualizacion() {
    if (!this.visible || this.pendiente) return;
    this.pendiente = true;
    setTimeout(() => {
      this.pendiente = false;
      this.actualizar();
    }, 1000);
  }

  actualizar() {
    if (!this.visible) return;
    this.actualizarTipos();
    this.actualizarTurnos();
    this.actualizarMinuto();
    this.actualizarTabla();
    this.actualizarResumen();
  }

  private actualizarResumen() {
    const f = filtroFecha(this.alcance);
    const r = this.bd.objetos<{ piezas: number; rech: number; defectos: number }>(
      `SELECT COUNT(*) AS piezas, COALESCE(SUM(estado='rechazada'),0) AS rech,
              (SELECT COUNT(*) FROM defectos WHERE ${f}) AS defectos
       FROM piezas WHERE ${f}`,
    )[0];
    $('d-piezas').textContent = r.piezas.toLocaleString('es-MX');
    $('d-rech').textContent = r.rech.toLocaleString('es-MX');
    $('d-pct').textContent = r.piezas ? `${((100 * r.rech) / r.piezas).toFixed(1)} %` : '—';
    $('d-defectos').textContent = r.defectos.toLocaleString('es-MX');
  }

  private actualizarTipos() {
    const filas = this.bd.objetos<{ tipo: string; n: number }>(
      `SELECT tipo, COUNT(*) AS n FROM defectos WHERE ${filtroFecha(this.alcance)} GROUP BY tipo`,
    );
    const conteo = new Map(filas.map((f) => [f.tipo, f.n]));
    // Todas las clases siempre presentes y ordenadas de mayor a menor; el color sigue a la clase.
    const orden = [...CLASES].sort((a, b) => (conteo.get(b) ?? 0) - (conteo.get(a) ?? 0));
    const g = this.graficaTipos;
    g.data.labels = orden.map((c) => INFO_CLASE[c].etiqueta);
    g.data.datasets[0].data = orden.map((c) => conteo.get(c) ?? 0);
    g.data.datasets[0].backgroundColor = orden.map((c) => INFO_CLASE[c].color);
    g.update();
  }

  private actualizarTurnos() {
    const filas = this.bd.objetos<{ turno: number; piezas: number; rech: number }>(
      `SELECT turno, COUNT(*) AS piezas, SUM(estado = 'rechazada') AS rech
       FROM piezas WHERE ${filtroFecha(this.alcance)} GROUP BY turno`,
    );
    const porTurno = new Map(filas.map((f) => [f.turno, f]));
    const ds = this.graficaTurnos.data.datasets[0] as unknown as { data: number[]; extra: string[] };
    ds.data = [1, 2, 3].map((t) => {
      const f = porTurno.get(t);
      return f && f.piezas ? (100 * f.rech) / f.piezas : 0;
    });
    ds.extra = [1, 2, 3].map((t) => {
      const f = porTurno.get(t);
      return f ? `(${f.rech} de ${f.piezas} piezas)` : '(sin piezas)';
    });
    this.graficaTurnos.update();
  }

  private actualizarMinuto() {
    const sesion = this.bd.sesionActual;
    const g = this.graficaMinuto;
    if (!sesion) {
      g.data.labels = [];
      g.data.datasets[0].data = [];
      g.update();
      return;
    }
    const filas = this.bd.objetos<{ minuto: string; n: number }>(
      `SELECT strftime('%Y-%m-%d %H:%M', fecha_hora) AS minuto, COUNT(*) AS n
       FROM defectos WHERE fecha_hora >= ? GROUP BY minuto ORDER BY minuto`,
      [sesion.inicio],
    );
    const conteo = new Map(filas.map((f) => [f.minuto, f.n]));
    // Rellenar los minutos sin defectos con 0 (si no, la línea mentiría).
    const etiquetas: string[] = [];
    const valores: number[] = [];
    const t = new Date(sesion.inicio.replace(' ', 'T'));
    t.setSeconds(0, 0);
    const fin = new Date();
    while (t <= fin) {
      const clave = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
      etiquetas.push(clave.slice(11));
      valores.push(conteo.get(clave) ?? 0);
      t.setMinutes(t.getMinutes() + 1);
    }
    g.data.labels = etiquetas;
    g.data.datasets[0].data = valores;
    g.update();
    $('d-sesion').textContent = `Sesión ${sesion.id}, desde las ${sesion.inicio.slice(11, 16)}`;
  }

  private actualizarTabla() {
    const filas = this.bd.objetos<{
      id: number; fecha_hora: string; numero_pieza: string; lote: string; tipo: string;
      nombre: string; color: string; confianza: number; ancho: number; alto: number;
    }>(
      `SELECT d.id, d.fecha_hora, p.numero_pieza, p.lote, d.tipo, t.nombre, t.color, d.confianza, d.ancho, d.alto
       FROM defectos d JOIN piezas p ON p.id = d.pieza_id JOIN tipos_defecto t ON t.clave = d.tipo
       ORDER BY d.id DESC LIMIT 20`,
    );
    const cuerpo = $('t-detecciones');
    cuerpo.replaceChildren(
      ...filas.map((f) => {
        const tr = document.createElement('tr');
        const mini = this.miniaturas.get(f.id);
        const celdaMini = document.createElement('td');
        if (mini) {
          const img = document.createElement('img');
          img.src = mini;
          img.alt = `Recorte: ${f.nombre}`;
          img.width = img.height = 44;
          img.style.borderColor = f.color;
          celdaMini.append(img);
        } else {
          celdaMini.innerHTML = '<span class="sin-mini" title="Miniatura no disponible (sesión anterior)">—</span>';
        }
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.style.setProperty('--c', f.color);
        const celdas: (string | Node[])[] = [
          f.fecha_hora.slice(11),
          f.numero_pieza,
          f.lote,
          [chip, document.createTextNode(f.nombre)],
          `${(f.confianza * 100).toFixed(0)} %`,
          `${f.ancho}×${f.alto}`,
        ];
        tr.append(celdaMini);
        celdas.forEach((contenido, i) => {
          const td = document.createElement('td');
          if (i >= 4) td.className = 'num'; // confianza y tamaño: a la derecha
          if (i === 0) td.className = 'mono';
          if (typeof contenido === 'string') td.textContent = contenido;
          else td.append(...contenido);
          tr.append(td);
        });
        return tr;
      }),
    );
    $('t-vacia').hidden = filas.length > 0;
  }
}

/** Plugin: línea horizontal punteada con el límite de % de rechazo. */
function lineaLimite(limite: () => number) {
  return {
    id: 'lineaLimite',
    afterDatasetsDraw(chart: Chart) {
      const y = chart.scales.y.getPixelForValue(limite());
      const { left, right } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.strokeStyle = COLOR_LIMITE;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COLOR_LIMITE;
      ctx.font = `600 11px ${FUENTE.ui}`;
      ctx.textAlign = 'right';
      ctx.fillText(`Límite ${limite()} %`, right - 4, y - 5);
      ctx.restore();
    },
  };
}
