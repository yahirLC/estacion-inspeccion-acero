/**
 * Panel lateral y barra superior: KPIs, ventana de 20 piezas, última pieza,
 * registro de eventos, línea de alarma e indicadores de estado.
 *
 * Los estados usan las "intenciones" de Blueprint (success / warning / danger)
 * y siempre llevan texto, no solo color.
 */
import { CONFIG, INFO_CLASE } from '../config';
import type { EventoLog, PiezaInspeccionada } from '../produccion/bus';
import type { EstadisticasTurno } from '../produccion/estadisticas';
import { horarioTurno, turnoDe } from '../produccion/turno';
import type { Nivel } from '../tipos';
import { $, horaCorta } from './dom';

const MAX_LOG = 150;

type Intencion = 'success' | 'warning' | 'danger' | 'primary' | '';

const INTENCIONES = ['bp6-intent-success', 'bp6-intent-warning', 'bp6-intent-danger', 'bp6-intent-primary'];

/** Aplica una intención de Blueprint a un elemento (quita la anterior). */
function intencion(el: HTMLElement, i: Intencion) {
  el.classList.remove(...INTENCIONES);
  if (i) el.classList.add(`bp6-intent-${i}`);
}

/** Etiqueta e intención de cada nivel del registro de eventos. */
const ETIQUETA_NIVEL: Record<Nivel, [string, Intencion]> = {
  ok: ['OK', 'success'],
  info: ['Info', ''],
  advertencia: ['Aviso', 'warning'],
  alarma: ['Alarma', 'danger'],
};

export class PanelLateral {
  private log = $<HTMLOListElement>('log');
  private celdas = $('ventana-celdas');
  private alertasActivas = new Map<string, string>();
  private reconocidas = new Set<string>();

  constructor() {
    $('id-estacion').textContent = `${CONFIG.estacion.id}, ${CONFIG.estacion.linea}`;
    $('btn-limpiar-log').addEventListener('click', () => this.log.replaceChildren());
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
    $('turno-actual').textContent = `Turno ${t}, ${horarioTurno(t)} h`;
    $('kpi-turno').textContent = `Turno ${t}, ${horarioTurno(t)} h`;
  }

  estadoSistema(estado: 'ok' | 'adv' | 'alarma' | 'off', texto: string) {
    const el = $('ind-sistema');
    el.dataset.estado = estado;
    intencion(el, estado === 'ok' ? 'success' : estado === 'adv' ? 'warning' : estado === 'alarma' ? 'danger' : '');
    // La alarma se muestra con relleno sólido; los demás estados, en versión discreta.
    el.classList.toggle('bp6-minimal', estado !== 'alarma');
    el.querySelector('.ind-texto')!.textContent = texto;
  }

  detector(modo: 'demo' | 'modelo', texto: string) {
    const el = $('ind-detector');
    el.dataset.modo = modo;
    intencion(el, modo === 'modelo' ? 'primary' : 'warning');
    el.querySelector('.ind-texto')!.textContent = texto;
  }

  hayAlarma() {
    return this.alertasActivas.size > 0;
  }

  kpis(e: EstadisticasTurno) {
    $('kpi-insp').textContent = String(e.inspeccionadas);
    $('kpi-rech').textContent = String(e.rechazadas);
    const pct = e.porcentajeRechazo;
    $('kpi-pct').textContent = `${pct.toFixed(1)} %`;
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
    $('ventana-pct').textContent = n ? `${r} de ${n} rechazadas, ${((100 * r) / n).toFixed(0)} %` : '—';
  }

  ultimaPieza(p: PiezaInspeccionada) {
    const caja = $('ultima');
    caja.dataset.estado = p.estado;
    // ISA-101: la pieza buena es el estado normal y va en neutro; solo el rechazo se pinta.
    intencion(caja, p.estado === 'rechazada' ? 'danger' : '');
    $('ultima-num').textContent = `${p.numero} ${p.estado === 'rechazada' ? 'rechazada' : 'aceptada'}`;
    const tipos = [...new Set(p.defectos.map((d) => INFO_CLASE[d.tipo as keyof typeof INFO_CLASE].etiqueta))];
    const detalle = tipos.length
      ? `${tipos.join(', ')}, ${p.defectos.length} defecto${p.defectos.length === 1 ? '' : 's'}`
      : 'Sin defectos';
    $('ultima-det').textContent = `${detalle}. Lote ${p.lote}.`;
  }

  agregarLog(e: EventoLog) {
    const li = document.createElement('li');
    li.dataset.nivel = e.nivel;
    const hora = document.createElement('time');
    hora.textContent = horaCorta(e.fechaHora);
    const [texto, i] = ETIQUETA_NIVEL[e.nivel];
    const etiqueta = document.createElement('span');
    etiqueta.className = `bp6-tag ${e.nivel === 'alarma' ? '' : 'bp6-minimal'}`;
    intencion(etiqueta, i);
    etiqueta.textContent = texto;
    const txt = document.createElement('span');
    txt.textContent = e.mensaje;
    li.append(hora, etiqueta, txt);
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
    $('banner-alerta').hidden = pendientes.length === 0;
    $('banner-texto').textContent = pendientes.map(([, m]) => m).join('. ');
  }
}
