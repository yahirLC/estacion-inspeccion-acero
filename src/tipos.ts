/** Tipos compartidos entre módulos. Coordenadas siempre en píxeles de la FUENTE. */

export interface Caja {
  /** Esquina superior izquierda. */
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export interface Deteccion extends Caja {
  /** Índice de clase (ver CLASES en config.ts). */
  clase: number;
  confianza: number;
}

/** Tramo horizontal que ocupa una pieza en el cuadro (para asignar defectos a piezas). */
export interface SegmentoPieza {
  id: string;
  numero: string;
  lote: string;
  x0: number;
  x1: number;
  /** true cuando la pieza ya cruzó por completo la línea de inspección. */
  pasada: boolean;
}

/** Estado de la fuente en el instante en que se capturó un cuadro. */
export interface Instantanea {
  /** Momento de captura (performance.now(), ms). */
  t: number;
  piezas: SegmentoPieza[];
  /** Verdad de terreno (solo simulador); el detector demo la usa para "fingir" detecciones. */
  verdad?: Deteccion[];
}

export type TipoFuente = 'simulador' | 'video' | 'camara';

export type EstadoPieza = 'aceptada' | 'rechazada';

export type Nivel = 'info' | 'ok' | 'advertencia' | 'alarma';
