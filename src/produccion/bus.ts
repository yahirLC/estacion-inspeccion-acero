/** Bus de eventos tipado: desacopla la lógica de producción de la UI y la base de datos. */
import type { EstadoPieza, Nivel, TipoFuente } from '../tipos';
import type { Turno } from './turno';

export interface DefectoRegistrado {
  piezaId: string;
  numeroPieza: string;
  lote: string;
  /** Clave de clase (p. ej. 'scratches'). */
  tipo: string;
  clase: number;
  confianza: number;
  x: number;
  y: number;
  ancho: number;
  alto: number;
  fechaHora: Date;
  /** Recorte del defecto (data URL JPEG), solo en memoria para la tabla del dashboard. */
  miniatura: string;
  idTrack: number;
}

export interface PiezaInspeccionada {
  id: string;
  numero: string;
  lote: string;
  turno: Turno;
  fechaHora: Date;
  fuente: TipoFuente;
  estado: EstadoPieza;
  defectos: DefectoRegistrado[];
}

export interface EventoLog {
  fechaHora: Date;
  nivel: Nivel;
  mensaje: string;
}

type Mapa = {
  defecto: DefectoRegistrado;
  pieza: PiezaInspeccionada;
  log: EventoLog;
  alerta: { codigo: string; mensaje: string; activa: boolean };
};

type Oyente<K extends keyof Mapa> = (dato: Mapa[K]) => void;

class Bus {
  private oyentes = new Map<keyof Mapa, ((dato: never) => void)[]>();
  on<K extends keyof Mapa>(evento: K, fn: Oyente<K>) {
    const lista = this.oyentes.get(evento) ?? [];
    lista.push(fn as (dato: never) => void);
    this.oyentes.set(evento, lista);
  }
  emitir<K extends keyof Mapa>(evento: K, dato: Mapa[K]) {
    this.oyentes.get(evento)?.forEach((fn) => (fn as Oyente<K>)(dato));
  }
}

export const bus = new Bus();

export function log(nivel: Nivel, mensaje: string) {
  bus.emitir('log', { fechaHora: new Date(), nivel, mensaje });
}
