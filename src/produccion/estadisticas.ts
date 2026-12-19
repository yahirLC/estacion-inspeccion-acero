/**
 * KPIs del turno en curso, calculados en memoria a partir de los eventos.
 * (En la etapa 2 se inicializan desde la base de datos al recargar la página.)
 */
import { CLASES } from '../config';
import type { PiezaInspeccionada } from './bus';
import { inicioTurno } from './turno';

export class EstadisticasTurno {
  inspeccionadas = 0;
  rechazadas = 0;
  porTipo = new Map<string, number>();
  /** Últimas 20 piezas (true = rechazada), de la más antigua a la más reciente. */
  ultimas: boolean[] = [];
  private inicio = inicioTurno(new Date()).getTime();

  /** Si cambió el turno, reinicia los contadores. Devuelve true si hubo cambio. */
  verificarCambioTurno(ahora = new Date()) {
    const inicio = inicioTurno(ahora).getTime();
    if (inicio === this.inicio) return false;
    this.inicio = inicio;
    this.inspeccionadas = this.rechazadas = 0;
    this.porTipo.clear();
    return true;
  }

  /** Restaura los contadores del turno en curso (leídos de la base al recargar). */
  cargar(d: { inspeccionadas: number; rechazadas: number; porTipo: [string, number][]; ultimas: boolean[] }) {
    this.inicio = inicioTurno(new Date()).getTime();
    this.inspeccionadas = d.inspeccionadas;
    this.rechazadas = d.rechazadas;
    this.porTipo = new Map(d.porTipo);
    this.ultimas = d.ultimas.slice(-20);
  }

  agregar(p: PiezaInspeccionada) {
    this.verificarCambioTurno(p.fechaHora);
    this.inspeccionadas++;
    if (p.estado === 'rechazada') this.rechazadas++;
    for (const d of p.defectos) this.porTipo.set(d.tipo, (this.porTipo.get(d.tipo) ?? 0) + 1);
    this.ultimas.push(p.estado === 'rechazada');
    if (this.ultimas.length > 20) this.ultimas.shift();
  }

  get porcentajeRechazo() {
    return this.inspeccionadas ? (100 * this.rechazadas) / this.inspeccionadas : 0;
  }

  /** Clave del defecto más frecuente del turno, o null. */
  get masFrecuente(): { tipo: (typeof CLASES)[number]; n: number } | null {
    let mejor: { tipo: (typeof CLASES)[number]; n: number } | null = null;
    for (const [tipo, n] of this.porTipo) {
      if (!mejor || n > mejor.n) mejor = { tipo: tipo as (typeof CLASES)[number], n };
    }
    return mejor;
  }
}
