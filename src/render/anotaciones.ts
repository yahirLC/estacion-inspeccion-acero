/**
 * Dibuja las anotaciones sobre el cuadro: ROI, línea de inspección, recuadros
 * de defectos (con color por tipo, etiqueta en español y confianza) y un
 * destello cuando un defecto se registra al cruzar la línea.
 */
import { infoClase } from '../config';
import type { Caja, Deteccion } from '../tipos';
import { predecir, type Track } from '../seguimiento/tracker';

export interface Destello {
  t: number;
  caja: Caja;
  color: string;
  /** Velocidad horizontal del defecto (px/s): el destello acompaña a la pieza. */
  vx: number;
}

export interface EscenaAnotada {
  ancho: number;
  alto: number;
  lineaX: number;
  roi: Caja;
  mostrarRoi: boolean;
  tracks: Track[];
  destellos: Destello[];
  ahora: number;
  /** true si se compensa el retraso de la inferencia desplazando las cajas con la velocidad del track. */
  compensarMovimiento: boolean;
  /** Píxeles de la fuente por píxel CSS en pantalla: mantiene el texto legible en celular. */
  escala: number;
  /** Cajas anotadas del dataset (verdad de terreno), para comparar con el modelo. */
  verdad?: Deteccion[];
}

const DURACION_DESTELLO = 600;

export function dibujarAnotaciones(ctx: CanvasRenderingContext2D, e: EscenaAnotada) {
  const k = Math.max(0.5, e.escala); // trazos y texto con tamaño constante en pantalla
  ctx.save();

  // ROI: región que se manda al modelo.
  if (e.mostrarRoi && (e.roi.ancho < e.ancho || e.roi.alto < e.alto)) {
    ctx.setLineDash([8 * k, 6 * k]);
    ctx.strokeStyle = 'rgba(148,163,184,0.55)';
    ctx.lineWidth = 1.5 * k;
    ctx.strokeRect(e.roi.x, e.roi.y, e.roi.ancho, e.roi.alto);
    ctx.setLineDash([]);
    ctx.font = `500 ${11 * k}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = 'rgba(148,163,184,0.85)';
    ctx.fillText('ROI MODELO', e.roi.x + 6 * k, e.roi.y + 14 * k);
  }

  // Línea de inspección (se ilumina cuando registra un defecto).
  const recientes = e.destellos.filter((d) => e.ahora - d.t < DURACION_DESTELLO);
  const intensidad = recientes.length ? 1 - (e.ahora - recientes[recientes.length - 1].t) / DURACION_DESTELLO : 0;
  ctx.strokeStyle = intensidad > 0 ? `rgba(248,113,113,${0.6 + 0.4 * intensidad})` : 'rgba(250,204,21,0.9)';
  ctx.lineWidth = (2 + 4 * intensidad) * k;
  ctx.shadowColor = intensidad > 0 ? '#ef4444' : '#facc15';
  ctx.shadowBlur = (6 + 18 * intensidad) * k;
  ctx.beginPath();
  ctx.moveTo(e.lineaX, 0);
  ctx.lineTo(e.lineaX, e.alto);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.font = `600 ${11 * k}px "IBM Plex Mono", monospace`;
  const rotulo = 'LÍNEA DE INSPECCIÓN';
  const wr = ctx.measureText(rotulo).width + 10 * k;
  ctx.fillStyle = 'rgba(10,13,17,0.85)';
  ctx.fillRect(e.lineaX - wr / 2, e.alto - 22 * k, wr, 18 * k);
  ctx.fillStyle = '#facc15';
  ctx.textAlign = 'center';
  ctx.fillText(rotulo, e.lineaX, e.alto - 9 * k);
  ctx.textAlign = 'left';

  // Anotación real: línea punteada blanca con la abreviatura de la clase.
  if (e.verdad) {
    ctx.setLineDash([4 * k, 3 * k]);
    ctx.lineWidth = 1.25 * k;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = `600 ${10 * k}px "IBM Plex Mono", monospace`;
    for (const v of e.verdad) {
      ctx.strokeRect(v.x, v.y, v.ancho, v.alto);
      ctx.fillText(`GT ${infoClase(v.clase).abrev}`, v.x + 2 * k, v.y + v.alto - 3 * k);
    }
    ctx.setLineDash([]);
  }

  // Recuadros de defectos.
  ctx.font = `600 ${12 * k}px "IBM Plex Sans", sans-serif`;
  for (const tr of e.tracks) {
    // Si el track no se vio hace rato, no lo dibujamos (evita "fantasmas").
    if (e.ahora - tr.tUltimo > 400) continue;
    const c = e.compensarMovimiento ? predecir(tr, e.ahora) : tr.caja;
    const info = infoClase(tr.clase);
    ctx.strokeStyle = info.color;
    ctx.lineWidth = (tr.registrado ? 2.5 : 1.75) * k;
    ctx.strokeRect(c.x, c.y, c.ancho, c.alto);

    const texto = `${info.etiqueta} ${Math.round(tr.confianza * 100)}%${tr.registrado ? ' ✓' : ''}`;
    const w = ctx.measureText(texto).width + 8 * k;
    const h = 16 * k;
    const yEtiqueta = c.y - h < 0 ? c.y + c.alto : c.y - h;
    ctx.fillStyle = info.color;
    ctx.fillRect(c.x - 1 * k, yEtiqueta, w, h);
    ctx.fillStyle = '#0a0d11';
    ctx.fillText(texto, c.x + 3 * k, yEtiqueta + 12 * k);
  }

  // Destello del registro: un recuadro que se expande y desvanece.
  for (const d of recientes) {
    const p = (e.ahora - d.t) / DURACION_DESTELLO;
    const m = 14 * k * p;
    const dx = (d.vx * (e.ahora - d.t)) / 1000;
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = 1 - p;
    ctx.lineWidth = 3 * k;
    ctx.strokeRect(d.caja.x + dx - m, d.caja.y - m, d.caja.ancho + 2 * m, d.caja.alto + 2 * m);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
