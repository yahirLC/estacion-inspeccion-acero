/**
 * Simulador de banda transportadora.
 *
 * Desplaza "piezas" (imágenes de acero) de izquierda a derecha sobre una banda
 * metálica. Si existe /simulador/manifest.json (generado por el notebook con el
 * split de TEST de NEU-DET) usa esas imágenes; si no, genera piezas sintéticas.
 *
 * El simulador conoce la posición exacta de cada pieza, así que la línea de
 * inspección puede asignar cada defecto a la pieza correcta.
 */
import { CONFIG, FUENTE } from '../config';
import type { Caja, Deteccion, Instantanea, SegmentoPieza } from '../tipos';
import type { ConsultaEstado, Fuente } from './fuente';
import { crearAzar, type Azar } from './azar';
import { generarPieza, LADO } from './piezasSinteticas';
import { nuevaPieza } from '../produccion/numeracion';

interface EntradaManifiesto {
  archivo: string;
  /** Cajas YOLO normalizadas: [clase, cx, cy, ancho, alto]. */
  cajas: [number, number, number, number, number][];
}

interface PiezaEnBanda {
  id: string;
  numero: string;
  lote: string;
  x: number;
  imagen: CanvasImageSource;
  /** Defectos en coordenadas de imagen (0..LADO). */
  defectos: Deteccion[];
}

const S = CONFIG.simulador;

export class Simulador implements Fuente {
  readonly tipo = 'simulador' as const;
  readonly ancho = S.ancho;
  readonly alto = S.alto;
  readonly lineaX = Math.round(S.ancho * S.lineaX);
  readonly yPieza = Math.round((S.alto - S.ladoPieza) / 2) + 12;
  readonly roi: Caja;
  consultarEstado?: ConsultaEstado;

  /** Velocidad de la banda en px/s (la cambia el slider). */
  velocidad = S.velocidad;
  nombre = 'Simulador de banda';
  /** true si se están usando imágenes reales del split de test. */
  usaImagenesReales = false;

  private piezas: PiezaEnBanda[] = [];
  private recorrido = 0;
  private pausado = false;
  private azar: Azar = crearAzar(20261219);
  private manifiesto: { entrada: EntradaManifiesto; img: HTMLImageElement }[] = [];
  private indiceManifiesto = 0;
  private probDefectoLote = 0.2;
  private texturaBanda!: HTMLCanvasElement;

  constructor() {
    // ROI centrada en la línea y del alto exacto de la pieza: la banda cepillada que queda arriba y
    // abajo tiene rayas horizontales que el modelo confunde con "rayones" (falsos positivos medidos:
    // 32 de 50 cuadros con una ROI cuadrada de 400 px, 5 de 50 con esta).
    const ancho = 400;
    this.roi = { x: this.lineaX - ancho / 2, y: this.yPieza, ancho, alto: S.ladoPieza };
  }

  async iniciar() {
    this.texturaBanda = crearTexturaBanda(S.ladoPieza + 60);
    await this.cargarManifiesto();
    this.nombre = this.usaImagenesReales ? 'Simulador con imágenes de test de NEU-DET' : 'Simulador con piezas sintéticas';
    // Precarga: la banda arranca con piezas que aún no llegan a la línea.
    this.piezas = [];
    let x = this.lineaX - S.ladoPieza - 40;
    while (x > -S.ladoPieza) {
      this.piezas.unshift(this.crearPieza(x));
      x -= S.ladoPieza + S.separacion;
    }
  }

  detener() {
    this.piezas = [];
  }

  pausar(p: boolean) {
    this.pausado = p;
  }

  /** Carga la lista de imágenes de test, si el notebook ya la generó. */
  private async cargarManifiesto() {
    try {
      const resp = await fetch('./simulador/manifest.json', { cache: 'no-cache' });
      if (!resp.ok) return;
      const datos = (await resp.json()) as { imagenes: EntradaManifiesto[] };
      const cargas = datos.imagenes.map(
        (entrada) =>
          new Promise<{ entrada: EntradaManifiesto; img: HTMLImageElement } | null>((ok) => {
            const img = new Image();
            img.onload = () => ok({ entrada, img });
            img.onerror = () => ok(null);
            img.src = `./simulador/${entrada.archivo}`;
          }),
      );
      this.manifiesto = (await Promise.all(cargas)).filter((x) => x !== null);
      // Barajado reproducible.
      for (let i = this.manifiesto.length - 1; i > 0; i--) {
        const j = Math.floor(this.azar.siguiente() * (i + 1));
        [this.manifiesto[i], this.manifiesto[j]] = [this.manifiesto[j], this.manifiesto[i]];
      }
      this.usaImagenesReales = this.manifiesto.length > 0;
    } catch {
      this.usaImagenesReales = false;
    }
  }

  private crearPieza(x: number): PiezaEnBanda {
    const { numero, lote, nuevoLote } = nuevaPieza(S.piezasPorLote);
    // Cada lote tiene su propia tasa de defectos: ~1 de cada 6 lotes sale "malo".
    if (nuevoLote) this.probDefectoLote = this.azar.siguiente() < 0.17 ? 0.6 : 0.18;

    const conDefecto = this.azar.siguiente() < this.probDefectoLote;
    if (this.usaImagenesReales && conDefecto) {
      // NEU-DET solo tiene imágenes CON defecto: las usamos para piezas defectuosas.
      const { entrada, img } = this.manifiesto[this.indiceManifiesto++ % this.manifiesto.length];
      const defectos = entrada.cajas.map(([clase, cx, cy, w, h]) => ({
        clase,
        confianza: 1,
        x: (cx - w / 2) * LADO,
        y: (cy - h / 2) * LADO,
        ancho: w * LADO,
        alto: h * LADO,
      }));
      return { id: numero, numero, lote, x, imagen: img, defectos };
    }
    // Pieza sintética (con o sin defecto según el lote).
    const generada = generarPieza(this.azar, this.usaImagenesReales ? 0 : conDefecto ? 1 : 0);
    return { id: numero, numero, lote, x, imagen: generada.imagen, defectos: generada.defectos };
  }

  actualizar(dtSeg: number) {
    if (this.pausado) return;
    const dx = this.velocidad * dtSeg;
    this.recorrido += dx;
    for (const p of this.piezas) p.x += dx;
    // Retirar piezas que salieron por la derecha.
    this.piezas = this.piezas.filter((p) => p.x < this.ancho + 20);
    // Alimentar piezas nuevas por la izquierda.
    const primera = this.piezas[0];
    const xNueva = primera ? primera.x - S.separacion - S.ladoPieza : -S.ladoPieza;
    if (!primera || xNueva > -S.ladoPieza - S.separacion) this.piezas.unshift(this.crearPieza(xNueva));
  }

  instantanea(ahora: number): Instantanea {
    const esc = S.ladoPieza / LADO;
    const piezas: SegmentoPieza[] = this.piezas.map((p) => ({
      id: p.id,
      numero: p.numero,
      lote: p.lote,
      x0: p.x,
      x1: p.x + S.ladoPieza,
      pasada: p.x > this.lineaX,
    }));
    const verdad: Deteccion[] = this.piezas.flatMap((p) =>
      p.defectos.map((d) => ({
        ...d,
        x: p.x + d.x * esc,
        y: this.yPieza + d.y * esc,
        ancho: d.ancho * esc,
        alto: d.alto * esc,
      })),
    );
    return { t: ahora, piezas, verdad };
  }

  dibujar(ctx: CanvasRenderingContext2D) {
    const { ancho, alto } = this;
    const L = S.ladoPieza;
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, ancho, alto);

    // Banda metálica (la textura se desplaza con el recorrido).
    const yBanda = this.yPieza - 30;
    const altoBanda = L + 60;
    const desfase = this.recorrido % this.texturaBanda.width;
    for (let x = desfase - this.texturaBanda.width; x < ancho; x += this.texturaBanda.width) {
      ctx.drawImage(this.texturaBanda, Math.round(x), yBanda);
    }
    // Rieles laterales con tornillos.
    for (const yr of [yBanda - 14, yBanda + altoBanda]) {
      ctx.fillStyle = '#252a31';
      ctx.fillRect(0, yr, ancho, 14);
      ctx.fillStyle = '#383e47';
      ctx.fillRect(0, yr, ancho, 2);
      ctx.fillStyle = '#5f6b7c';
      const paso = 80;
      for (let x = (this.recorrido % paso) - paso; x < ancho; x += paso) {
        ctx.beginPath();
        ctx.arc(x, yr + 7, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Piezas.
    ctx.imageSmoothingEnabled = true;
    ctx.font = `600 13px ${FUENTE.mono}`;
    ctx.textBaseline = 'alphabetic';
    for (const p of this.piezas) {
      const x = Math.round(p.x);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(x + 6, this.yPieza + 8, L, L);
      ctx.drawImage(p.imagen, x, this.yPieza, L, L);
      ctx.strokeStyle = '#111418';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, this.yPieza, L, L);

      // Placa de identificación de la pieza.
      ctx.fillStyle = 'rgba(28,33,39,0.88)';
      ctx.fillRect(x, this.yPieza - 26, L, 22);
      ctx.fillStyle = '#d3d8de';
      ctx.fillText(`${p.numero}   ${p.lote}`, x + 8, this.yPieza - 10);

      // Sello de resultado una vez que la pieza cruzó la línea.
      const estado = this.consultarEstado?.(p.id);
      if (p.x > this.lineaX && estado && estado !== 'pendiente') {
        const rechazo = estado === 'rechazada';
        const texto = rechazo ? 'Rechazo' : 'OK';
        ctx.save();
        ctx.font = `700 20px ${FUENTE.ui}`;
        const w = ctx.measureText(texto).width + 24;
        ctx.fillStyle = rechazo ? 'rgba(205,66,70,0.92)' : 'rgba(35,133,81,0.92)';
        ctx.fillRect(x + L - w - 10, this.yPieza + L - 44, w, 34);
        ctx.fillStyle = '#fff';
        ctx.fillText(texto, x + L - w + 2, this.yPieza + L - 19);
        ctx.restore();
      }
    }
  }
}

/** Textura de acero cepillado para la banda (se genera una sola vez). */
function crearTexturaBanda(alto: number) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = alto;
  const ctx = c.getContext('2d')!;
  const azar = crearAzar(7);
  const grad = ctx.createLinearGradient(0, 0, 0, alto);
  grad.addColorStop(0, '#3a424c');
  grad.addColorStop(0.5, '#4b545f');
  grad.addColorStop(1, '#353c45');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, alto);
  // Rayado horizontal fino (acero cepillado).
  for (let y = 0; y < alto; y++) {
    ctx.fillStyle = `rgba(${azar.siguiente() < 0.5 ? '255,255,255' : '0,0,0'},${azar.rango(0.02, 0.09)})`;
    ctx.fillRect(0, y, c.width, 1);
  }
  // Juntas entre tablillas de la banda.
  for (let x = 0; x < c.width; x += 64) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, 0, 2, alto);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x + 2, 0, 1, alto);
  }
  return c;
}
