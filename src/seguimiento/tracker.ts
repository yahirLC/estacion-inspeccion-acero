/**
 * Tracker simple por IoU + línea de inspección.
 *
 * Problema que resuelve: el modelo ve el mismo defecto en muchos cuadros
 * seguidos. Si contáramos cada detección, un rayón contaría 30 veces.
 * Solución:
 *   1. Asociar detecciones entre cuadros (mismo defecto = mismo "track").
 *   2. Registrar el defecto UNA sola vez: cuando el centro de su track cruza
 *      la línea de inspección.
 *
 * Como la inferencia puede saltarse cuadros, cada track guarda una velocidad
 * estimada y se predice su posición antes de asociar (modelo de velocidad
 * constante). Así la asociación aguanta aunque el objeto avance mucho entre
 * inferencias.
 */
import { CONFIG } from '../config';
import type { Caja, Deteccion } from '../tipos';

export interface Track {
  id: number;
  caja: Caja;
  clase: number;
  confianza: number;
  /** Velocidad estimada del centro, px/s. */
  vx: number;
  vy: number;
  /** Momento (ms) de la última detección asociada. */
  tUltimo: number;
  /** Número de detecciones asociadas. */
  golpes: number;
  /** true una vez que cruzó la línea y se registró. */
  registrado: boolean;
}

export interface Cruce {
  track: Track;
  /** Detección del cuadro en que se cruzó la línea. */
  deteccion: Deteccion;
  t: number;
}

export function iou(a: Caja, b: Caja) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.ancho, b.x + b.ancho), y1 = Math.min(a.y + a.alto, b.y + b.alto);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.ancho * a.alto + b.ancho * b.alto - inter;
  return union > 0 ? inter / union : 0;
}

const centroX = (c: Caja) => c.x + c.ancho / 2;
const centroY = (c: Caja) => c.y + c.alto / 2;

/** Caja del track desplazada según su velocidad hasta el instante t. */
export function predecir(track: Track, t: number): Caja {
  const dt = (t - track.tUltimo) / 1000;
  return { ...track.caja, x: track.caja.x + track.vx * dt, y: track.caja.y + track.vy * dt };
}

export class Tracker {
  tracks: Track[] = [];
  private siguienteId = 1;

  reiniciar() {
    this.tracks = [];
  }

  /**
   * Actualiza con las detecciones de un cuadro capturado en el instante `t`.
   * Devuelve los defectos que cruzaron la línea en esta actualización.
   */
  actualizar(detecciones: Deteccion[], t: number, lineaX: number): Cruce[] {
    const cruces: Cruce[] = [];
    const libres = new Set(detecciones.map((_, i) => i));

    // 1) Todas las parejas (track, detección) de la misma clase, con su IoU contra la predicción.
    const parejas: { ti: number; di: number; puntaje: number }[] = [];
    this.tracks.forEach((track, ti) => {
      const pred = predecir(track, t);
      detecciones.forEach((d, di) => {
        if (d.clase !== track.clase) return;
        let puntaje = iou(pred, d);
        if (puntaje < CONFIG.tracker.iouMinimo) {
          // Respaldo por distancia de centros (cajas chicas que se movieron mucho).
          const dist = Math.hypot(centroX(pred) - centroX(d), centroY(pred) - centroY(d));
          const radio = 0.75 * Math.max(pred.ancho, pred.alto);
          puntaje = dist < radio ? 0.01 * (1 - dist / radio) : 0;
        }
        if (puntaje > 0) parejas.push({ ti, di, puntaje });
      });
    });

    // 2) Asociación codiciosa: primero las parejas con mayor IoU.
    parejas.sort((a, b) => b.puntaje - a.puntaje);
    const tracksUsados = new Set<number>();
    for (const { ti, di } of parejas) {
      if (tracksUsados.has(ti) || !libres.has(di)) continue;
      tracksUsados.add(ti);
      libres.delete(di);
      const track = this.tracks[ti];
      const d = detecciones[di];
      const dt = (t - track.tUltimo) / 1000;
      const cxAntes = centroX(track.caja);
      const cxAhora = centroX(d);

      // Velocidad: promedio móvil exponencial.
      if (dt > 0.001) {
        const vx = (cxAhora - cxAntes) / dt, vy = (centroY(d) - centroY(track.caja)) / dt;
        const a = track.golpes === 1 ? 1 : 0.4;
        track.vx = track.vx * (1 - a) + vx * a;
        track.vy = track.vy * (1 - a) + vy * a;
      }

      // 3) ¿El centro cruzó la línea entre la detección anterior y esta? (cualquier sentido)
      if (!track.registrado && cxAntes !== cxAhora && (cxAntes - lineaX) * (cxAhora - lineaX) <= 0) {
        track.registrado = true;
        cruces.push({ track, deteccion: d, t });
      }

      track.caja = { x: d.x, y: d.y, ancho: d.ancho, alto: d.alto };
      track.confianza = Math.max(track.confianza, d.confianza);
      track.tUltimo = t;
      track.golpes++;
    }

    // 4) Detecciones sin pareja => tracks nuevos.
    for (const di of libres) {
      const d = detecciones[di];
      this.tracks.push({
        id: this.siguienteId++,
        caja: { x: d.x, y: d.y, ancho: d.ancho, alto: d.alto },
        clase: d.clase,
        confianza: d.confianza,
        vx: 0,
        vy: 0,
        tUltimo: t,
        golpes: 1,
        registrado: false,
      });
    }

    // 5) Olvidar tracks que llevan demasiado tiempo sin verse.
    const limite = CONFIG.tracker.segundosSinVer * 1000;
    this.tracks = this.tracks.filter((tr) => t - tr.tUltimo <= limite);
    return cruces;
  }
}
