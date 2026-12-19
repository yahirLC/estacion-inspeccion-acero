/**
 * Detector con el modelo YOLO real (ONNX), ejecutado en un Web Worker.
 *
 * Desde el hilo principal solo se recorta la ROI a un ImageBitmap (operación
 * barata, sin copiar píxeles a JS) y se transfiere al worker. El resto
 * (letterbox, tensor, modelo, NMS) ocurre fuera del hilo de la interfaz.
 */
import { CLASES, CONFIG } from '../config';
import type { Caja, Deteccion, Instantanea } from '../tipos';
import type { Detector, ResultadoInferencia } from './detector';
import type { Backend, MensajeDelWorker } from './mensajes';

export interface InfoModelo {
  backend: Backend;
  tamEntrada: number;
  numClases: number;
  msCarga: number;
  aviso?: string;
  /** Nombres de clase del modelo (de metadata.json), si se conocen. */
  clases?: string[];
}

export class DetectorOnnx implements Detector {
  readonly nombre: string;
  backend = '—';
  info!: InfoModelo;
  /** Última división de tiempos (preproceso / modelo / posproceso), ms. */
  ultimosTiempos = { pre: 0, modelo: 0, post: 0 };

  private worker: Worker;
  private siguienteId = 1;
  private pendientes = new Map<number, { ok: (d: Deteccion[]) => void; error: (e: Error) => void }>();
  /** Índice de clase del modelo → índice en CLASES (por nombre). */
  private mapaClases: number[] = [];

  private constructor(nombre: string) {
    this.nombre = nombre;
    this.worker = new Worker(new URL('./workerOnnx.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<MensajeDelWorker>) => this.recibir(e.data);
  }

  /** Crea el detector y espera a que el modelo esté cargado y "calentado". */
  static async crear(modelo: ArrayBuffer, nombre: string, clasesModelo?: string[]): Promise<DetectorOnnx> {
    const d = new DetectorOnnx(nombre);
    const listo = new Promise<InfoModelo>((ok, error) => {
      d.worker.onmessage = (e: MessageEvent<MensajeDelWorker>) => {
        const m = e.data;
        if (m.tipo === 'listo') ok({ backend: m.backend, tamEntrada: m.tamEntrada, numClases: m.numClases, msCarga: m.msCarga, aviso: m.aviso });
        else if (m.tipo === 'error') error(new Error(m.mensaje));
      };
    });
    // Ruta absoluta a public/ort/ resuelta contra la página (funciona en cualquier subruta).
    const rutaWasm = new URL('./ort/', document.baseURI).href;
    d.worker.postMessage({ tipo: 'cargar', modelo, rutaWasm, preferirWebGpu: true }, [modelo]);
    try {
      d.info = { ...(await listo), clases: clasesModelo };
    } catch (err) {
      d.worker.terminate();
      throw err;
    }
    d.backend = d.info.backend === 'webgpu' ? 'WebGPU' : 'WASM';
    d.worker.onmessage = (e: MessageEvent<MensajeDelWorker>) => d.recibir(e.data);
    d.mapaClases = Array.from({ length: d.info.numClases }, (_, i) => {
      const nombreClase = clasesModelo?.[i];
      const porNombre = nombreClase ? CLASES.indexOf(nombreClase as (typeof CLASES)[number]) : -1;
      return porNombre >= 0 ? porNombre : i < CLASES.length ? i : -1;
    });
    return d;
  }

  /** Advertencia si el modelo no parece entrenado con las 6 clases de NEU-DET. */
  get advertenciaClases() {
    if (this.info.numClases !== CLASES.length) {
      return `El modelo tiene ${this.info.numClases} clases (se esperaban ${CLASES.length}); se ignoran las que no correspondan.`;
    }
    return null;
  }

  /** La instantánea no se usa: el modelo solo ve píxeles (a diferencia del detector demo). */
  async detectar(cuadro: HTMLCanvasElement, roi: Caja, _inst: Instantanea, umbral: number): Promise<ResultadoInferencia> {
    const inicio = performance.now();
    // ROI acotada al cuadro.
    const x = Math.max(0, Math.round(roi.x)), y = Math.max(0, Math.round(roi.y));
    const w = Math.min(cuadro.width - x, Math.round(roi.ancho)), h = Math.min(cuadro.height - y, Math.round(roi.alto));
    const imagen = await createImageBitmap(cuadro, x, y, w, h);
    const id = this.siguienteId++;
    const dets = await new Promise<Deteccion[]>((ok, error) => {
      this.pendientes.set(id, { ok, error });
      this.worker.postMessage({ tipo: 'detectar', id, imagen, umbral, iou: CONFIG.iouNms }, [imagen]);
    });
    // Coordenadas de la ROI → coordenadas del cuadro, y clases del modelo → clases de la app.
    const detecciones = dets
      .map((d) => ({ ...d, x: d.x + x, y: d.y + y, clase: this.mapaClases[d.clase] ?? -1 }))
      .filter((d) => d.clase >= 0);
    return { detecciones, latenciaMs: performance.now() - inicio };
  }

  private recibir(m: MensajeDelWorker) {
    if (m.tipo === 'resultado') {
      this.ultimosTiempos = m.tiempos;
      this.pendientes.get(m.id)?.ok(m.detecciones);
      this.pendientes.delete(m.id);
    } else if (m.tipo === 'error' && m.id !== undefined) {
      this.pendientes.get(m.id)?.error(new Error(m.mensaje));
      this.pendientes.delete(m.id);
    }
  }

  liberar() {
    this.worker.terminate();
    for (const p of this.pendientes.values()) p.error(new Error('Detector liberado'));
    this.pendientes.clear();
  }
}
