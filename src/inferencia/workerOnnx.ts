/// <reference lib="webworker" />
/**
 * Web Worker de inferencia.
 *
 * Corre fuera del hilo principal para que la interfaz nunca se congele:
 * recibe un ImageBitmap (la ROI del cuadro), hace letterbox a 640x640,
 * ejecuta el modelo con onnxruntime-web (WebGPU si está disponible, si no
 * WASM en CPU) y devuelve las detecciones ya filtradas y con NMS.
 */
import * as ort from 'onnxruntime-web';
import { calcularLetterbox, decodificar, nms, rgbaACHW } from './postproceso';
import type { Backend, MensajeAlWorker, MensajeDelWorker } from './mensajes';

declare const self: DedicatedWorkerGlobalScope;

let sesion: ort.InferenceSession | null = null;
let nombreEntrada = 'images';
let tam = 640;
let lienzo: OffscreenCanvas;
let ctx: OffscreenCanvasRenderingContext2D;

const enviar = (m: MensajeDelWorker) => self.postMessage(m);

async function cargar(modelo: ArrayBuffer, rutaWasm: string, preferirWebGpu: boolean) {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = rutaWasm;
  // Hilos WASM solo si la página está "aislada" (COOP/COEP); GitHub Pages no lo permite => 1 hilo.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

  const intentos: Backend[] = preferirWebGpu && 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'];
  let aviso: string | undefined;
  const errores: string[] = [];
  for (const backend of intentos) {
    try {
      sesion = await ort.InferenceSession.create(modelo, {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
      });
      nombreEntrada = sesion.inputNames[0];
      // Tamaño de entrada desde los metadatos del modelo (forma [1, 3, H, W]).
      const meta = sesion.inputMetadata?.[0] as { shape?: (number | string)[] } | undefined;
      const lado = meta?.shape?.[3];
      tam = typeof lado === 'number' && lado > 0 ? lado : 640;
      lienzo = new OffscreenCanvas(tam, tam);
      ctx = lienzo.getContext('2d', { willReadFrequently: true })!;

      // Inferencia de calentamiento: la primera ejecución compila kernels/shaders.
      const salida = await sesion.run({ [nombreEntrada]: new ort.Tensor('float32', new Float32Array(3 * tam * tam), [1, 3, tam, tam]) });
      const dims = Object.values(salida)[0].dims;
      const numClases = Math.min(dims[1], dims[2]) - 4;
      enviar({ tipo: 'listo', backend, tamEntrada: tam, numClases, msCarga: performance.now() - t0, aviso });
      return;
    } catch (err) {
      errores.push(`${backend.toUpperCase()}: ${(err as Error).message}`);
      aviso = `No se pudo usar ${backend.toUpperCase()}; se usó el respaldo. Detalle: ${(err as Error).message}`;
      sesion = null;
    }
  }
  throw new Error(errores.join(' | ') || 'No se pudo crear la sesión de inferencia');
}

async function detectar(id: number, imagen: ImageBitmap, umbral: number, iou: number) {
  if (!sesion) throw new Error('Modelo no cargado');
  const t0 = performance.now();
  // 1) Letterbox: escalar sin deformar y rellenar con gris 114 (como en el entrenamiento).
  const lb = calcularLetterbox(imagen.width, imagen.height, tam);
  ctx.fillStyle = 'rgb(114,114,114)';
  ctx.fillRect(0, 0, tam, tam);
  ctx.drawImage(imagen, lb.dx, lb.dy, lb.anchoEscalado, lb.altoEscalado);
  const { width: anchoOrig, height: altoOrig } = imagen;
  imagen.close();
  const tensor = new ort.Tensor('float32', rgbaACHW(ctx.getImageData(0, 0, tam, tam).data, tam), [1, 3, tam, tam]);
  const t1 = performance.now();

  // 2) Modelo.
  const salida = await sesion.run({ [nombreEntrada]: tensor });
  const t2 = performance.now();

  // 3) Decodificar + NMS (en JS, el modelo se exportó sin NMS).
  const out = Object.values(salida)[0];
  const datos = (await out.getData()) as Float32Array;
  const detecciones = nms(decodificar(datos, out.dims, lb, umbral, anchoOrig, altoOrig), iou);
  out.dispose?.();
  enviar({ tipo: 'resultado', id, detecciones, tiempos: { pre: t1 - t0, modelo: t2 - t1, post: performance.now() - t2 } });
}

self.onmessage = async (e: MessageEvent<MensajeAlWorker>) => {
  const m = e.data;
  try {
    if (m.tipo === 'cargar') await cargar(m.modelo, m.rutaWasm, m.preferirWebGpu);
    else await detectar(m.id, m.imagen, m.umbral, m.iou);
  } catch (err) {
    enviar({ tipo: 'error', id: m.tipo === 'detectar' ? m.id : undefined, mensaje: (err as Error).message });
  }
};
