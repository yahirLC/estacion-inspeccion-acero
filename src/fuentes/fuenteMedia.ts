/**
 * Base para fuentes basadas en <video> (archivo local o cámara).
 *
 * Aquí no hay una banda con posiciones conocidas, así que la "pieza" se define
 * por tiempo: cada N segundos (o al pulsar "Cerrar pieza") se cierra la pieza
 * activa y se abre la siguiente. Es el equivalente a recibir la señal de un
 * sensor de presencia (fotocelda) desde el PLC.
 */
import { CONFIG } from '../config';
import type { Caja, Instantanea, SegmentoPieza, TipoFuente } from '../tipos';
import type { Fuente } from './fuente';
import { nuevaPieza } from '../produccion/numeracion';

export abstract class FuenteMedia implements Fuente {
  abstract readonly tipo: TipoFuente;
  abstract readonly nombre: string;
  readonly video = document.createElement('video');
  ancho = 1280;
  alto = 720;
  segundosPorPieza = CONFIG.segundosPorPieza;

  private activa: SegmentoPieza | null = null;
  private inicioActiva = 0;
  /** Piezas recién cerradas: se reportan como "pasadas" un momento para que el gestor las finalice. */
  private cerradas: { seg: SegmentoPieza; hasta: number }[] = [];
  private pausado = false;
  private cierrePedido = false;

  constructor() {
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
  }

  get lineaX() {
    return Math.round(this.ancho / 2);
  }
  get roi(): Caja {
    return { x: 0, y: 0, ancho: this.ancho, alto: this.alto };
  }

  abstract iniciar(): Promise<void>;
  abstract detener(): void;

  protected tomarDimensiones() {
    this.ancho = this.video.videoWidth || 1280;
    this.alto = this.video.videoHeight || 720;
  }

  pausar(p: boolean) {
    this.pausado = p;
    if (p) this.video.pause();
    else void this.video.play().catch(() => undefined);
  }

  /** Cierra la pieza activa (botón del operador o señal externa). */
  cerrarPieza() {
    this.cierrePedido = true;
  }

  actualizar(_dt: number, ahora: number) {
    if (this.pausado) return;
    if (this.video.videoWidth && (this.video.videoWidth !== this.ancho || this.video.videoHeight !== this.alto)) {
      this.tomarDimensiones();
    }
    const vencida = this.activa && ahora - this.inicioActiva > this.segundosPorPieza * 1000;
    if (!this.activa || vencida || this.cierrePedido) {
      if (this.activa) this.cerradas.push({ seg: { ...this.activa, pasada: true }, hasta: ahora + 1500 });
      const { numero, lote } = nuevaPieza(CONFIG.simulador.piezasPorLote);
      // Sin posiciones físicas: la pieza activa "ocupa" todo el cuadro.
      this.activa = { id: numero, numero, lote, x0: -1e9, x1: 1e9, pasada: false };
      this.inicioActiva = ahora;
      this.cierrePedido = false;
    }
    this.cerradas = this.cerradas.filter((c) => c.hasta > ahora);
  }

  /** Progreso (0..1) de la pieza activa, para la barra del HUD. */
  progresoPieza(ahora: number) {
    return Math.min(1, (ahora - this.inicioActiva) / (this.segundosPorPieza * 1000));
  }
  piezaActiva() {
    return this.activa;
  }

  instantanea(ahora: number): Instantanea {
    const piezas = this.cerradas.map((c) => c.seg);
    if (this.activa) piezas.push(this.activa);
    return { t: ahora, piezas };
  }

  dibujar(ctx: CanvasRenderingContext2D) {
    if (this.video.readyState >= 2) ctx.drawImage(this.video, 0, 0, this.ancho, this.alto);
    else {
      ctx.fillStyle = '#0a0d11';
      ctx.fillRect(0, 0, this.ancho, this.alto);
    }
  }

  protected async esperarVideo() {
    if (this.video.readyState < 1) {
      await new Promise<void>((ok, error) => {
        this.video.onloadedmetadata = () => ok();
        this.video.onerror = () => error(new Error('No se pudo abrir el video'));
      });
    }
    this.tomarDimensiones();
    await this.video.play();
  }
}
