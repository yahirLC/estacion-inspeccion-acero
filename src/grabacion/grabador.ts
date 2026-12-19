/**
 * "Grabar demo": captura el canvas de la vista (con anotaciones) y lo exporta
 * a .webm con MediaRecorder. Útil para mandar un video corto del sistema
 * funcionando sin tener que instalar nada.
 */
export class Grabador {
  private grabadora: MediaRecorder | null = null;
  private trozos: Blob[] = [];
  inicio = 0;

  get grabando() {
    return this.grabadora?.state === 'recording';
  }

  static soportado() {
    return typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  }

  iniciar(lienzo: HTMLCanvasElement) {
    const tipo = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    const flujo = lienzo.captureStream(30);
    this.trozos = [];
    this.grabadora = new MediaRecorder(flujo, { mimeType: tipo, videoBitsPerSecond: 6_000_000 });
    this.grabadora.ondataavailable = (e) => e.data.size && this.trozos.push(e.data);
    this.grabadora.start(500);
    this.inicio = performance.now();
  }

  /** Detiene y descarga el archivo .webm. */
  async detener(): Promise<void> {
    const g = this.grabadora;
    if (!g) return;
    await new Promise<void>((ok) => {
      g.onstop = () => ok();
      g.stop();
    });
    g.stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(this.trozos, { type: 'video/webm' });
    const sello = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    descargar(blob, `demo-inspeccion-${sello}.webm`);
    this.grabadora = null;
  }
}

export function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
