/**
 * Monitor de alertas de proceso:
 *   A1: N piezas rechazadas seguidas (por defecto 3).
 *   A2: % de rechazo de las últimas 20 piezas por encima del 30%.
 * Una alerta se dispara al ENTRAR en la condición (no en cada pieza) y se
 * reporta cuando la condición se normaliza.
 */
import { CONFIG } from '../config';
import { bus, log, type PiezaInspeccionada } from './bus';

export class MonitorAlertas {
  private seguidas = 0;
  private ventana: boolean[] = [];
  private activas = new Set<string>();

  procesar(p: PiezaInspeccionada) {
    const { rechazosSeguidos, ventana, porcentajeMaximo } = CONFIG.alertas;
    const rechazo = p.estado === 'rechazada';
    this.seguidas = rechazo ? this.seguidas + 1 : 0;
    this.ventana.push(rechazo);
    if (this.ventana.length > ventana) this.ventana.shift();

    this.evaluar(
      'RECHAZOS_SEGUIDOS',
      this.seguidas >= rechazosSeguidos,
      `${this.seguidas} piezas rechazadas seguidas (última: ${p.numero}, lote ${p.lote})`,
      'Racha de rechazos terminada',
    );

    const pct = this.porcentajeVentana();
    this.evaluar(
      'RECHAZO_VENTANA',
      this.ventana.length >= ventana && pct > porcentajeMaximo,
      `Rechazo de ${pct.toFixed(0)}% en las últimas ${ventana} piezas (límite ${porcentajeMaximo}%)`,
      `Rechazo de las últimas ${ventana} piezas normalizado (${pct.toFixed(0)}%)`,
    );
  }

  porcentajeVentana() {
    if (!this.ventana.length) return 0;
    return (100 * this.ventana.filter(Boolean).length) / this.ventana.length;
  }

  reiniciar() {
    this.seguidas = 0;
    this.ventana = [];
    for (const codigo of this.activas) bus.emitir('alerta', { codigo, mensaje: '', activa: false });
    this.activas.clear();
  }

  private evaluar(codigo: string, condicion: boolean, mensaje: string, mensajeFin: string) {
    if (condicion && !this.activas.has(codigo)) {
      this.activas.add(codigo);
      bus.emitir('alerta', { codigo, mensaje, activa: true });
      log('alarma', `ALERTA · ${mensaje}`);
    } else if (!condicion && this.activas.has(codigo)) {
      this.activas.delete(codigo);
      bus.emitir('alerta', { codigo, mensaje: mensajeFin, activa: false });
      log('info', mensajeFin);
    }
  }
}
