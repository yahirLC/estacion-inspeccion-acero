/**
 * Detector DEMO: produce detecciones simuladas.
 *
 * - En el simulador usa la verdad de terreno de cada pieza y le agrega lo que
 *   tendría un modelo real: ruido en las cajas, confianza variable, alguna
 *   detección perdida y algún falso positivo de baja confianza.
 * - En video/cámara no hay verdad de terreno: genera "defectos" sintéticos que
 *   cruzan el cuadro de izquierda a derecha.
 *
 * Sirve para probar tracker, conteo, base de datos y dashboard desde el día 1.
 */
import type { Caja, Deteccion, Instantanea } from '../tipos';
import type { Detector, ResultadoInferencia } from './detector';
import { CLASES } from '../config';

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ruido = (amp: number) => (Math.random() - 0.5) * 2 * amp;

/** Confianza "estable" por defecto, derivada de su forma (no cambia entre cuadros). */
function confianzaBase(d: Deteccion) {
  const h = Math.abs(Math.sin(d.ancho * 12.9898 + d.alto * 78.233 + d.clase * 3.7) * 43758.5453) % 1;
  return 0.52 + 0.45 * h;
}

const centroDentro = (d: Caja, r: Caja) => {
  const cx = d.x + d.ancho / 2, cy = d.y + d.alto / 2;
  return cx >= r.x && cx <= r.x + r.ancho && cy >= r.y && cy <= r.y + r.alto;
};

interface ObjetoSintetico extends Deteccion {
  vx: number;
}

export class DetectorDemo implements Detector {
  readonly nombre = 'Detecciones simuladas';
  readonly backend = 'DEMO';
  private objetos: ObjetoSintetico[] = [];
  private ultimoT = 0;
  private proximoAlta = 0;

  async detectar(cuadro: HTMLCanvasElement, roi: Caja, inst: Instantanea, umbral: number): Promise<ResultadoInferencia> {
    const inicio = performance.now();
    const candidatas = inst.verdad ? this.desdeVerdad(inst.verdad, roi) : this.sinteticas(cuadro, inst.t);

    // Falso positivo ocasional (casi siempre por debajo del umbral).
    if (Math.random() < 0.04) {
      const lado = 20 + Math.random() * 40;
      candidatas.push({
        x: roi.x + Math.random() * (roi.ancho - lado),
        y: roi.y + Math.random() * (roi.alto - lado),
        ancho: lado,
        alto: lado,
        clase: Math.floor(Math.random() * CLASES.length),
        confianza: 0.15 + Math.random() * 0.3,
      });
    }
    // Latencia típica de un modelo pequeño en navegador.
    await dormir(18 + Math.random() * 30);
    return {
      detecciones: candidatas.filter((d) => d.confianza >= umbral),
      latenciaMs: performance.now() - inicio,
    };
  }

  private desdeVerdad(verdad: Deteccion[], roi: Caja): Deteccion[] {
    return verdad
      .filter((d) => centroDentro(d, roi) && Math.random() > 0.05) // ~5% de detecciones perdidas
      .map((d) => ({
        x: d.x + ruido(3),
        y: d.y + ruido(3),
        ancho: d.ancho * (1 + ruido(0.05)),
        alto: d.alto * (1 + ruido(0.05)),
        clase: d.clase,
        confianza: Math.min(0.99, Math.max(0.05, confianzaBase(d) + ruido(0.04))),
      }));
  }

  private sinteticas(cuadro: HTMLCanvasElement, t: number): Deteccion[] {
    const W = cuadro.width, H = cuadro.height;
    const dt = this.ultimoT ? (t - this.ultimoT) / 1000 : 0;
    this.ultimoT = t;
    for (const o of this.objetos) o.x += o.vx * dt;
    this.objetos = this.objetos.filter((o) => o.x < W);
    if (t > this.proximoAlta) {
      const lado = (0.06 + Math.random() * 0.1) * H;
      this.objetos.push({
        x: -lado,
        y: H * (0.2 + Math.random() * 0.6) - lado / 2,
        ancho: lado * (0.6 + Math.random()),
        alto: lado,
        clase: Math.floor(Math.random() * CLASES.length),
        confianza: 0.5 + Math.random() * 0.45,
        vx: W * (0.12 + Math.random() * 0.08),
      });
      this.proximoAlta = t + 1200 + Math.random() * 2200;
    }
    return this.objetos.map((o) => ({
      x: o.x + ruido(2), y: o.y + ruido(2), ancho: o.ancho, alto: o.alto,
      clase: o.clase, confianza: Math.min(0.99, o.confianza + ruido(0.03)),
    }));
  }

  liberar() {
    this.objetos = [];
  }
}
