/**
 * Piezas sintéticas para el modo demo.
 *
 * Mientras no estén las imágenes de test de NEU-DET en /public/simulador/,
 * el simulador genera láminas de acero procedurales (200x200, escala de grises,
 * como NEU-DET) y les "pinta" defectos de las 6 clases. Como sabemos dónde
 * pintamos cada defecto, también tenemos su verdad de terreno: el detector demo
 * la usa para producir detecciones creíbles y probar tracker, base y dashboard.
 */
import type { Deteccion } from '../tipos';
import type { Azar } from './azar';

export const LADO = 200;

export interface PiezaGenerada {
  imagen: HTMLCanvasElement;
  /** Defectos en coordenadas de la imagen (0..200). */
  defectos: Deteccion[];
}

/** Superficie base: acero laminado con vetas horizontales y ruido de grano. */
function pintarBase(ctx: CanvasRenderingContext2D, azar: Azar) {
  const img = ctx.createImageData(LADO, LADO);
  const brillo = azar.rango(105, 150);
  const fase = azar.rango(0, 10);
  // Vetas de laminación: variación lenta por fila.
  const fila = Array.from({ length: LADO }, (_, y) =>
    Math.sin(y * 0.21 + fase) * 4 + Math.sin(y * 0.047 + fase * 2) * 7 + (azar.siguiente() - 0.5) * 6,
  );
  for (let y = 0; y < LADO; y++) {
    for (let x = 0; x < LADO; x++) {
      const v = brillo + fila[y] + (azar.siguiente() - 0.5) * 22 + Math.sin(x * 0.03 + fase) * 3;
      const i = (y * LADO + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

type Pintor = (ctx: CanvasRenderingContext2D, azar: Azar) => { x: number; y: number; ancho: number; alto: number };

/** Caja acotada al lienzo. */
function acotar(x0: number, y0: number, x1: number, y1: number) {
  const x = Math.max(0, x0), y = Math.max(0, y0);
  return { x, y, ancho: Math.min(LADO, x1) - x, alto: Math.min(LADO, y1) - y };
}

// --- Un "pintor" por clase. Cada uno devuelve la caja del defecto que pintó. ---

const agrietamiento: Pintor = (ctx, a) => {
  const cx = a.rango(40, 160), cy = a.rango(40, 160), r = a.rango(25, 45);
  ctx.strokeStyle = 'rgba(20,20,20,0.85)';
  ctx.lineWidth = 1.3;
  for (let k = 0; k < 14; k++) {
    let x = cx + a.rango(-r, r), y = cy + a.rango(-r, r);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let p = 0; p < 6; p++) {
      x += a.rango(-9, 9); y += a.rango(-9, 9);
      ctx.lineTo(Math.max(cx - r, Math.min(cx + r, x)), Math.max(cy - r, Math.min(cy + r, y)));
    }
    ctx.stroke();
  }
  return acotar(cx - r, cy - r, cx + r, cy + r);
};

const inclusion: Pintor = (ctx, a) => {
  const cx = a.rango(30, 170), cy = a.rango(30, 170);
  const largo = a.rango(30, 70), grosor = a.rango(3, 7);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a.rango(-0.25, 0.25));
  ctx.fillStyle = 'rgba(25,25,25,0.85)';
  ctx.beginPath();
  ctx.ellipse(0, 0, largo / 2, grosor / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return acotar(cx - largo / 2 - 3, cy - 8, cx + largo / 2 + 3, cy + 8);
};

const manchas: Pintor = (ctx, a) => {
  const cx = a.rango(45, 155), cy = a.rango(45, 155), r = a.rango(20, 42);
  ctx.save();
  ctx.filter = 'blur(4px)';
  for (let k = 0; k < 7; k++) {
    ctx.fillStyle = `rgba(15,15,15,${a.rango(0.4, 0.65)})`;
    ctx.beginPath();
    ctx.arc(cx + a.rango(-r / 2, r / 2), cy + a.rango(-r / 2, r / 2), a.rango(r / 3, r / 1.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return acotar(cx - r, cy - r, cx + r, cy + r);
};

const picaduras: Pintor = (ctx, a) => {
  const cx = a.rango(40, 160), cy = a.rango(40, 160), r = a.rango(18, 35);
  for (let k = 0; k < 28; k++) {
    const x = cx + a.rango(-r, r), y = cy + a.rango(-r, r), rr = a.rango(0.8, 2.6);
    ctx.fillStyle = 'rgba(15,15,15,0.85)';
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(230,230,230,0.35)';
    ctx.beginPath(); ctx.arc(x + 0.8, y + 0.8, rr * 0.6, 0, Math.PI * 2); ctx.fill();
  }
  return acotar(cx - r - 3, cy - r - 3, cx + r + 3, cy + r + 3);
};

const cascarilla: Pintor = (ctx, a) => {
  const x0 = a.rango(10, 90), y0 = a.rango(20, 140);
  const ancho = a.rango(60, 100), alto = a.rango(25, 50);
  for (let k = 0; k < 22; k++) {
    const x = x0 + a.rango(0, ancho), y = y0 + a.rango(0, alto);
    ctx.fillStyle = `rgba(35,35,35,${a.rango(0.5, 0.85)})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let p = 0; p < 4; p++) ctx.lineTo(x + a.rango(-6, 6), y + a.rango(-3, 3));
    ctx.fill();
  }
  return acotar(x0 - 4, y0 - 4, x0 + ancho + 4, y0 + alto + 4);
};

const rayones: Pintor = (ctx, a) => {
  const x = a.rango(20, 180), y0 = a.rango(5, 80), largo = a.rango(70, 120);
  const deriva = a.rango(-15, 15);
  ctx.lineWidth = a.rango(1, 2.2);
  ctx.strokeStyle = a.siguiente() < 0.5 ? 'rgba(235,235,235,0.85)' : 'rgba(20,20,20,0.8)';
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.quadraticCurveTo(x + deriva / 2 + a.rango(-4, 4), y0 + largo / 2, x + deriva, y0 + largo);
  ctx.stroke();
  return acotar(Math.min(x, x + deriva) - 5, y0 - 3, Math.max(x, x + deriva) + 5, y0 + largo + 3);
};

const PINTORES: Pintor[] = [agrietamiento, inclusion, manchas, picaduras, cascarilla, rayones];

/**
 * Genera una pieza. `probDefecto` depende del lote: así hay lotes "malos"
 * que disparan las alertas de proceso, como pasaría en planta.
 */
export function generarPieza(azar: Azar, probDefecto: number): PiezaGenerada {
  const imagen = document.createElement('canvas');
  imagen.width = imagen.height = LADO;
  const ctx = imagen.getContext('2d')!;
  pintarBase(ctx, azar);

  const defectos: Deteccion[] = [];
  if (azar.siguiente() < probDefecto) {
    // La mayoría de las piezas defectuosas tiene un solo tipo de defecto (como NEU-DET).
    const clase = azar.entero(0, PINTORES.length - 1);
    const cuantos = azar.siguiente() < 0.75 ? 1 : 2;
    for (let i = 0; i < cuantos; i++) {
      const caja = PINTORES[clase](ctx, azar);
      defectos.push({ ...caja, clase, confianza: 1 });
    }
  }
  return { imagen, defectos };
}
