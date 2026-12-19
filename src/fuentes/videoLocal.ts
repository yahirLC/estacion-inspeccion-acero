/** Fuente: archivo de video local (.mp4 / .webm) reproducido en bucle. */
import { FuenteMedia } from './fuenteMedia';

export class VideoLocal extends FuenteMedia {
  readonly tipo = 'video' as const;
  readonly nombre: string;
  private url: string;

  constructor(archivo: File) {
    super();
    this.nombre = `Video · ${archivo.name}`;
    this.url = URL.createObjectURL(archivo);
    this.video.loop = true;
  }

  async iniciar() {
    this.video.src = this.url;
    await this.esperarVideo();
  }

  detener() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    URL.revokeObjectURL(this.url);
  }
}
