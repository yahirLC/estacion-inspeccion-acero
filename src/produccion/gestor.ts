/**
 * Gestor de producción: convierte "cruces de línea" en defectos registrados
 * y decide el estado final de cada pieza.
 *
 * Regla de negocio: una pieza es RECHAZADA si tiene al menos un defecto
 * registrado; si cruza la línea completa sin defectos, es ACEPTADA.
 */
import { CLASES, INFO_CLASE } from '../config';
import type { Cruce } from '../seguimiento/tracker';
import type { EstadoPieza, Instantanea, SegmentoPieza, TipoFuente } from '../tipos';
import { bus, log, type DefectoRegistrado, type PiezaInspeccionada } from './bus';
import { turnoDe } from './turno';

interface RegistroPieza {
  seg: SegmentoPieza;
  defectos: DefectoRegistrado[];
  estado: EstadoPieza | 'pendiente';
}

export class GestorProduccion {
  private piezas = new Map<string, RegistroPieza>();
  private lienzoMini = document.createElement('canvas');

  constructor(public fuente: TipoFuente) {
    this.lienzoMini.width = this.lienzoMini.height = 72;
  }

  /** Estado de una pieza (lo usa el simulador para pintar el sello OK/RECHAZO). */
  estadoDe = (id: string) => this.piezas.get(id)?.estado ?? 'pendiente';

  /** Registra los defectos que cruzaron la línea en este cuadro. */
  registrarCruces(cruces: Cruce[], inst: Instantanea, cuadro: HTMLCanvasElement) {
    for (const { deteccion: d, track } of cruces) {
      const cx = d.x + d.ancho / 2;
      const seg = this.segmentoPara(cx, inst.piezas);
      if (!seg) continue;
      const reg = this.registro(seg);
      if (reg.estado !== 'pendiente') continue; // la pieza ya se cerró
      const tipo = CLASES[d.clase];
      const defecto: DefectoRegistrado = {
        piezaId: seg.id,
        numeroPieza: seg.numero,
        lote: seg.lote,
        tipo,
        clase: d.clase,
        confianza: Math.max(d.confianza, track.confianza),
        x: Math.round(d.x),
        y: Math.round(d.y),
        ancho: Math.round(d.ancho),
        alto: Math.round(d.alto),
        fechaHora: new Date(),
        miniatura: this.recortar(cuadro, d),
        idTrack: track.id,
      };
      reg.defectos.push(defecto);
      bus.emitir('defecto', defecto);
      log('advertencia', `${INFO_CLASE[tipo].etiqueta} en ${seg.numero} (${Math.round(defecto.confianza * 100)}%)`);
    }
  }

  /** Cierra las piezas que ya cruzaron por completo la línea. */
  procesarInstantanea(inst: Instantanea) {
    for (const seg of inst.piezas) {
      const reg = this.registro(seg);
      if (!seg.pasada || reg.estado !== 'pendiente') continue;
      reg.estado = reg.defectos.length > 0 ? 'rechazada' : 'aceptada';
      const ahora = new Date();
      const pieza: PiezaInspeccionada = {
        id: seg.id,
        numero: seg.numero,
        lote: seg.lote,
        turno: turnoDe(ahora),
        fechaHora: ahora,
        fuente: this.fuente,
        estado: reg.estado,
        defectos: reg.defectos,
      };
      bus.emitir('pieza', pieza);
      if (pieza.estado === 'rechazada') {
        log('alarma', `${pieza.numero} RECHAZADA · ${pieza.defectos.length} defecto(s)`);
      } else {
        log('ok', `${pieza.numero} aceptada`);
      }
    }
    this.purgar();
  }

  /** Pieza a la que pertenece un defecto: la que ocupa su posición (preferimos las no cerradas). */
  private segmentoPara(cx: number, piezas: SegmentoPieza[]) {
    const contienen = piezas.filter((p) => cx >= p.x0 && cx <= p.x1);
    const abierta = contienen.find((p) => !p.pasada) ?? contienen[0];
    if (abierta) return abierta;
    // En el hueco entre piezas: la más cercana.
    let mejor: SegmentoPieza | undefined;
    let dist = Infinity;
    for (const p of piezas) {
      const d = Math.min(Math.abs(cx - p.x0), Math.abs(cx - p.x1));
      if (d < dist) [dist, mejor] = [d, p];
    }
    return mejor;
  }

  private registro(seg: SegmentoPieza) {
    let reg = this.piezas.get(seg.id);
    if (!reg) {
      reg = { seg, defectos: [], estado: 'pendiente' };
      this.piezas.set(seg.id, reg);
    }
    return reg;
  }

  /** Mantiene acotada la memoria (solo las piezas recientes). */
  private purgar() {
    if (this.piezas.size <= 200) return;
    for (const [id, reg] of this.piezas) {
      if (reg.estado !== 'pendiente') this.piezas.delete(id);
      if (this.piezas.size <= 150) break;
    }
  }

  /** Recorte cuadrado del defecto para la tabla del dashboard. */
  private recortar(cuadro: HTMLCanvasElement, d: { x: number; y: number; ancho: number; alto: number }) {
    const lado = Math.max(d.ancho, d.alto) * 1.3 + 8;
    const cx = d.x + d.ancho / 2, cy = d.y + d.alto / 2;
    const ctx = this.lienzoMini.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 72, 72);
    ctx.drawImage(cuadro, cx - lado / 2, cy - lado / 2, lado, lado, 0, 0, 72, 72);
    return this.lienzoMini.toDataURL('image/jpeg', 0.8);
  }
}
