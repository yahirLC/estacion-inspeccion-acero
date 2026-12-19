/**
 * Contrato común de detectores. Hay dos implementaciones:
 *  - DetectorDemo: detecciones simuladas (para probar la UI sin modelo).
 *  - DetectorOnnx: YOLO exportado a ONNX corriendo en un Web Worker.
 */
import type { Caja, Deteccion, Instantanea } from '../tipos';

export interface ResultadoInferencia {
  /** Detecciones en píxeles de la fuente, ya filtradas por umbral y NMS. */
  detecciones: Deteccion[];
  /** Tiempo de inferencia (preproceso + modelo + NMS), ms. */
  latenciaMs: number;
}

export interface Detector {
  readonly nombre: string;
  /** 'DEMO', 'WebGPU' o 'WASM'. */
  readonly backend: string;
  detectar(cuadro: HTMLCanvasElement, roi: Caja, inst: Instantanea, umbral: number): Promise<ResultadoInferencia>;
  liberar(): void;
}
