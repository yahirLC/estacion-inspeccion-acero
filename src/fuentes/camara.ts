/** Fuente: cámara del dispositivo (getUserMedia). En celular permite la trasera. */
import { FuenteMedia } from './fuenteMedia';

export class Camara extends FuenteMedia {
  readonly tipo = 'camara' as const;
  readonly nombre: string;
  private flujo: MediaStream | null = null;

  constructor(private trasera: boolean) {
    super();
    this.nombre = trasera ? 'Cámara trasera' : 'Cámara';
  }

  async iniciar() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Este navegador no permite usar la cámara (se requiere HTTPS o localhost).');
    }
    this.flujo = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: this.trasera ? { ideal: 'environment' } : 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    this.video.srcObject = this.flujo;
    await this.esperarVideo();
  }

  detener() {
    this.flujo?.getTracks().forEach((t) => t.stop());
    this.flujo = null;
    this.video.srcObject = null;
  }
}
