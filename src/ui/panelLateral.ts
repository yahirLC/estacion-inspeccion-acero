/**
 * Panel lateral y barra superior: KPIs, ventana de 20 piezas, última pieza,
 * registro de eventos, banner de alerta e indicadores de estado.
 */
import { CONFIG, INFO_CLASE } from '../config';
import type { EventoLog, PiezaInspeccionada } from '../produccion/bus';
import type { EstadisticasTurno } from '../produccion/estadisticas';
import { horarioTurno, turnoDe } from '../produccion/turno';
import { $, horaCorta } from './dom';

const MAX_LOG = 150;

export class PanelLateral {
  private log = $<HTMLOListElement>('log');
  private celdas = $('ventana-celdas');
  private alertasActivas = new Map<string, string>();
  private reconocidas = new Set<string>();

  constructor() {
    $('id-estacion').textContent = `${CONFIG.estacion.linea} · Estación ${CONFIG.estacion.id}`;
    $('btn-limpiar-log').addEventListener('click', () => (this.log.innerHTML = ''));
    $('btn-reconocer').addEventListener('click', () => {
      for (const codigo of this.alertasActivas.keys()) this.reconocidas.add(codigo);
      this.pintarAlerta();
    });
    this.celdas.innerHTML = '<i></i>'.repeat(CONFIG.alertas.ventana);
  }

  /** Reloj y turno (se llama una vez por segundo). */
  tic() {
    const ahora = new Date();
    $('reloj').textContent = horaCorta(ahora);
    const t = turnoDe(ahora);
    $('turno-actual').textContent = `${t} · ${horarioTurno(t)}`;
    $('kpi-turno').textContent = `Turno ${t} (${horarioTurno(t)})`;
  }

  estadoSistema(estado: 'ok' | 'adv' | 'alarma' | 'off', texto: string) {
    const el = $('ind-sistema');
    el.dataset.estado = estado;
    el.querySelector('.ind-texto')!.textContent = texto;
  }

  detector(modo: 'demo' | 'modelo', texto: string) {
    const el = $('ind-detector');
    el.dataset.modo = modo;
    el.querySelector('.ind-texto')!.textContent = texto;
  }

  hayAlarma() {
    return this.alertasActivas.size > 0;
  }

  kpis(e: EstadisticasTurno) {
    $('kpi-insp').textContent = String(e.inspeccionadas);
    $('kpi-rech').textContent = String(e.rechazadas);
    const pct = e.porcentajeRechazo;
    $('kpi-pct').textContent = `${pct.toFixed(1)}%`;
    const caja = $('kpi-pct-caja');
    caja.dataset.nivel = e.inspeccionadas === 0 ? '' : pct > CONFIG.alertas.porcentajeMaximo ? 'alarma' : pct > 10 ? 'adv' : 'ok';
    const top = e.masFrecuente;
    $('kpi-top').textContent = top ? `${INFO_CLASE[top.tipo].etiqueta} (${top.n})` : '—';

    // Ventana de las últimas 20 piezas: una celda por pieza.
    const celdas = this.celdas.children;
    const desfase = celdas.length - e.ultimas.length;
    for (let i = 0; i < celdas.length; i++) {
      const v = e.ultimas[i - desfase];
      celdas[i].className = v === undefined ? '' : v ? 'rech' : 'ok';
    }
    const n = e.ultimas.length;
    const r = e.ultimas.filter(Boolean).length;
    $('ventana-pct').textContent = n ? `${r}/${n} rechazadas · ${((100 * r) / n).toFixed(0)}%` : '—';
  }

  ultimaPieza(p: PiezaInspeccionada) {
    const est = $('ultima-estado');
    est.dataset.estado = p.estado;
    est.textContent = p.estado === 'rechazada' ? 'RECHAZO' : 'OK';
    $('ultima-num').textContent = `${p.numero} · ${p.lote}`;
    const tipos = [...new Set(p.defectos.map((d) => INFO_CLASE[d.tipo as keyof typeof INFO_CLASE].etiqueta))];
    $('ultima-det').textContent = tipos.length ? tipos.join(', ') : 'Sin defectos';
  }

  agregarLog(e: EventoLog) {
    const li = document.createElement('li');
    li.dataset.nivel = e.nivel;
    const hora = document.createElement('time');
    hora.textContent = horaCorta(e.fechaHora);
    const txt = document.createElement('span');
    txt.textContent = e.mensaje;
    li.append(hora, txt);
    this.log.prepend(li);
    while (this.log.children.length > MAX_LOG) this.log.lastElementChild?.remove();
  }

  alerta(codigo: string, mensaje: string, activa: boolean) {
    if (activa) {
      this.alertasActivas.set(codigo, mensaje);
      this.reconocidas.delete(codigo);
    } else {
      this.alertasActivas.delete(codigo);
      this.reconocidas.delete(codigo);
    }
    this.pintarAlerta();
  }

  private pintarAlerta() {
    const pendientes = [...this.alertasActivas].filter(([c]) => !this.reconocidas.has(c));
    const banner = $('banner-alerta');
    banner.hidden = pendientes.length === 0;
    $('banner-texto').textContent = pendientes.map(([, m]) => m).join(' · ');
  }
}
