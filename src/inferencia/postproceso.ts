/**
 * Pre y posprocesamiento de YOLO (Ultralytics) exportado a ONNX SIN NMS.
 *
 * Salida del modelo: tensor [1, 4 + nc, N] (N = 8400 para 640x640).
 *   - filas 0..3: caja (cx, cy, ancho, alto) en píxeles de la ENTRADA (640x640)
 *   - filas 4..:  puntaje por clase (ya pasado por sigmoide)
 * Aquí: filtramos por confianza, quitamos el letterbox y aplicamos NMS por clase.
 * Son funciones puras (sin DOM), así se pueden probar fuera del navegador.
 */
import type { Deteccion } from '../tipos';

export interface Letterbox {
  /** Factor de escala aplicado a la imagen original. */
  escala: number;
  /** Relleno (px de la entrada) a la izquierda y arriba. */
  dx: number;
  dy: number;
  /** Tamaño de la imagen escalada dentro del cuadro de entrada. */
  anchoEscalado: number;
  altoEscalado: number;
}

/** Igual que Ultralytics: escala sin deformar y centra con relleno gris (114). */
export function calcularLetterbox(ancho: number, alto: number, tam: number): Letterbox {
  const escala = Math.min(tam / ancho, tam / alto);
  const anchoEscalado = Math.round(ancho * escala);
  const altoEscalado = Math.round(alto * escala);
  return {
    escala,
    anchoEscalado,
    altoEscalado,
    dx: Math.floor((tam - anchoEscalado) / 2),
    dy: Math.floor((tam - altoEscalado) / 2),
  };
}

/** RGBA (ImageData) → Float32 en formato CHW normalizado a [0, 1]. */
export function rgbaACHW(rgba: Uint8ClampedArray, tam: number): Float32Array {
  const area = tam * tam;
  const salida = new Float32Array(3 * area);
  for (let i = 0, p = 0; i < area; i++, p += 4) {
    salida[i] = rgba[p] / 255;
    salida[i + area] = rgba[p + 1] / 255;
    salida[i + 2 * area] = rgba[p + 2] / 255;
  }
  return salida;
}

/**
 * Decodifica la salida cruda. `dims` = forma del tensor; acepta [1, 4+nc, N]
 * (lo normal) o [1, N, 4+nc] (algunas exportaciones lo transponen).
 * Devuelve cajas en coordenadas de la imagen ORIGINAL (antes del letterbox).
 */
export function decodificar(
  datos: Float32Array,
  dims: readonly number[],
  lb: Letterbox,
  umbral: number,
  anchoOriginal: number,
  altoOriginal: number,
): Deteccion[] {
  const [, a, b] = dims;
  const transpuesto = a > b; // [1, N, 4+nc]
  const canales = transpuesto ? b : a;
  const n = transpuesto ? a : b;
  const nc = canales - 4;
  const valor = transpuesto ? (c: number, i: number) => datos[i * canales + c] : (c: number, i: number) => datos[c * n + i];

  const salida: Deteccion[] = [];
  for (let i = 0; i < n; i++) {
    // Mejor clase de esta propuesta.
    let clase = 0;
    let mejor = -Infinity;
    for (let c = 0; c < nc; c++) {
      const s = valor(4 + c, i);
      if (s > mejor) [mejor, clase] = [s, c];
    }
    if (mejor < umbral) continue;
    const cx = valor(0, i), cy = valor(1, i), w = valor(2, i), h = valor(3, i);
    // Quitar el letterbox: entrada (640) → imagen original.
    let x0 = (cx - w / 2 - lb.dx) / lb.escala;
    let y0 = (cy - h / 2 - lb.dy) / lb.escala;
    let x1 = (cx + w / 2 - lb.dx) / lb.escala;
    let y1 = (cy + h / 2 - lb.dy) / lb.escala;
    x0 = Math.max(0, Math.min(anchoOriginal, x0));
    y0 = Math.max(0, Math.min(altoOriginal, y0));
    x1 = Math.max(0, Math.min(anchoOriginal, x1));
    y1 = Math.max(0, Math.min(altoOriginal, y1));
    if (x1 - x0 < 1 || y1 - y0 < 1) continue;
    salida.push({ x: x0, y: y0, ancho: x1 - x0, alto: y1 - y0, clase, confianza: mejor });
  }
  return salida;
}

function iouCajas(a: Deteccion, b: Deteccion) {
  const ix = Math.max(0, Math.min(a.x + a.ancho, b.x + b.ancho) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.alto, b.y + b.alto) - Math.max(a.y, b.y));
  const inter = ix * iy;
  return inter / (a.ancho * a.alto + b.ancho * b.alto - inter);
}

/**
 * Supresión de no-máximos por clase: de cada grupo de cajas que se traslapan
 * (IoU > umbralIou) se queda solo la de mayor confianza.
 */
export function nms(dets: Deteccion[], umbralIou: number, maximo = 100): Deteccion[] {
  const ordenadas = [...dets].sort((a, b) => b.confianza - a.confianza);
  const elegidas: Deteccion[] = [];
  const suprimida = new Uint8Array(ordenadas.length);
  for (let i = 0; i < ordenadas.length && elegidas.length < maximo; i++) {
    if (suprimida[i]) continue;
    const a = ordenadas[i];
    elegidas.push(a);
    for (let j = i + 1; j < ordenadas.length; j++) {
      if (!suprimida[j] && ordenadas[j].clase === a.clase && iouCajas(a, ordenadas[j]) > umbralIou) suprimida[j] = 1;
    }
  }
  return elegidas;
}
