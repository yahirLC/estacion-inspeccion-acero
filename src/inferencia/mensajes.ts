/** Protocolo de mensajes entre el hilo principal y el Web Worker de inferencia. */
import type { Deteccion } from '../tipos';

export type Backend = 'webgpu' | 'wasm';

export type MensajeAlWorker =
  | { tipo: 'cargar'; modelo: ArrayBuffer; rutaWasm: string; preferirWebGpu: boolean }
  | { tipo: 'detectar'; id: number; imagen: ImageBitmap; umbral: number; iou: number };

export type MensajeDelWorker =
  | { tipo: 'listo'; backend: Backend; tamEntrada: number; numClases: number; msCarga: number; aviso?: string }
  | { tipo: 'resultado'; id: number; detecciones: Deteccion[]; tiempos: { pre: number; modelo: number; post: number } }
  | { tipo: 'error'; id?: number; mensaje: string };
