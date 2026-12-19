/**
 * Contrato común para las tres fuentes de imagen (simulador, video, cámara).
 * El bucle principal no sabe de dónde vienen los cuadros: solo usa esta interfaz.
 */
import type { Caja, Instantanea, TipoFuente, EstadoPieza } from '../tipos';

export type ConsultaEstado = (idPieza: string) => EstadoPieza | 'pendiente';

export interface Fuente {
  readonly tipo: TipoFuente;
  readonly nombre: string;
  /** Resolución nativa de la fuente (px). */
  readonly ancho: number;
  readonly alto: number;
  /** Posición X de la línea de inspección (px de la fuente). */
  readonly lineaX: number;
  /** Región de interés que se manda al modelo. */
  readonly roi: Caja;

  iniciar(): Promise<void>;
  detener(): void;
  pausar(pausado: boolean): void;
  /** Avanza el estado interno (banda, video, temporizador de piezas). */
  actualizar(dtSeg: number, ahora: number): void;
  /** Pinta el cuadro actual (sin anotaciones) en un contexto de ancho x alto. */
  dibujar(ctx: CanvasRenderingContext2D): void;
  /** Estado de piezas en este instante: con esto se asignan defectos a piezas. */
  instantanea(ahora: number): Instantanea;
  /** Permite que la fuente pinte el sello OK/RECHAZO sobre cada pieza. */
  consultarEstado?: ConsultaEstado;
}
