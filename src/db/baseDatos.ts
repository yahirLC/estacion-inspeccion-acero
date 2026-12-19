/**
 * Base de datos SQLite en el navegador (sql.js = SQLite compilado a WebAssembly).
 *
 * - Toda la base vive en memoria; cada pocos segundos (si hubo cambios) se
 *   exporta el archivo .sqlite completo a IndexedDB.
 * - Al abrir la página se restaura desde IndexedDB.
 * - La consola SQL solo permite consultas de lectura (SELECT / WITH), y además
 *   las ejecuta con PRAGMA query_only = ON como segunda barrera.
 */
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import urlWasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { ESQUEMA, TIPOS } from './esquema';
import { leer, escribir } from './idb';
import type { PiezaInspeccionada } from '../produccion/bus';
import type { TipoFuente } from '../tipos';

const CLAVE_IDB = 'estacion.sqlite';
const RETRASO_GUARDADO_MS = 2000;

export interface ResultadoConsulta {
  columnas: string[];
  filas: SqlValue[][];
  ms: number;
}

const dos = (n: number) => String(n).padStart(2, '0');
/** Fecha local en formato 'AAAA-MM-DD HH:MM:SS'. */
export function fechaSql(f: Date) {
  return (
    `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())} ` +
    `${dos(f.getHours())}:${dos(f.getMinutes())}:${dos(f.getSeconds())}`
  );
}

export class BaseDatos {
  private temporizador: number | undefined;
  private sucio = false;
  /** Momento del último guardado exitoso en IndexedDB. */
  ultimoGuardado: Date | null = null;
  sesionActual: { id: number; inicio: string } | null = null;

  private constructor(private db: Database) {}

  static async abrir(): Promise<BaseDatos> {
    const SQL = await initSqlJs({ locateFile: () => urlWasm });
    let datos: Uint8Array | undefined;
    try {
      datos = await leer(CLAVE_IDB);
    } catch {
      datos = undefined; // IndexedDB no disponible (p. ej. modo privado): base solo en memoria
    }
    const bd = new BaseDatos(datos ? new SQL.Database(datos) : new SQL.Database());
    bd.db.run('PRAGMA foreign_keys = ON;');
    bd.db.run(ESQUEMA);
    for (const fila of TIPOS) {
      bd.db.run('INSERT OR REPLACE INTO tipos_defecto (clave, nombre, color) VALUES (?, ?, ?)', [...fila]);
    }
    // Sesiones que quedaron abiertas (se cerró la pestaña): se cierran con su última actividad.
    bd.db.run(`UPDATE sesiones SET fin = COALESCE(
                 (SELECT MAX(fecha_hora) FROM piezas WHERE fecha_hora >= sesiones.inicio), inicio)
               WHERE fin IS NULL`);
    window.addEventListener('pagehide', () => bd.cerrarSesion());
    return bd;
  }

  // ---------------- Escritura ----------------

  /** Abre una sesión nueva (y cierra la anterior). */
  abrirSesion(fuente: TipoFuente, umbral: number) {
    this.cerrarSesion();
    const inicio = fechaSql(new Date());
    this.db.run('INSERT INTO sesiones (inicio, fuente, umbral_confianza) VALUES (?, ?, ?)', [inicio, fuente, umbral]);
    this.sesionActual = { id: this.escalar('SELECT last_insert_rowid()') as number, inicio };
    this.marcarCambio();
  }

  cerrarSesion() {
    if (!this.sesionActual) return;
    this.db.run('UPDATE sesiones SET fin = ? WHERE id = ?', [fechaSql(new Date()), this.sesionActual.id]);
    this.sesionActual = null;
    this.guardarYa();
  }

  /** Inserta una pieza con todos sus defectos en una sola transacción. Devuelve los ids de defecto. */
  insertarPieza(p: PiezaInspeccionada): number[] {
    const ids: number[] = [];
    this.db.run('BEGIN');
    try {
      this.db.run(
        'INSERT INTO piezas (numero_pieza, lote, turno, fecha_hora, fuente, estado) VALUES (?, ?, ?, ?, ?, ?)',
        [p.numero, p.lote, p.turno, fechaSql(p.fechaHora), p.fuente, p.estado],
      );
      const piezaId = this.escalar('SELECT last_insert_rowid()') as number;
      for (const d of p.defectos) {
        this.db.run(
          `INSERT INTO defectos (pieza_id, tipo, confianza, x, y, ancho, alto, fecha_hora)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [piezaId, d.tipo, Number(d.confianza.toFixed(4)), d.x, d.y, d.ancho, d.alto, fechaSql(d.fechaHora)],
        );
        ids.push(this.escalar('SELECT last_insert_rowid()') as number);
      }
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.marcarCambio();
    return ids;
  }

  /** Borra todos los registros (conserva el esquema). */
  vaciar() {
    this.db.run('DELETE FROM defectos; DELETE FROM piezas; DELETE FROM sesiones; DELETE FROM sqlite_sequence;');
    this.sesionActual = null;
    this.guardarYa();
  }

  // ---------------- Lectura ----------------

  /** Consulta interna (la app controla el SQL). */
  consultar(sql: string, params: SqlValue[] = []): ResultadoConsulta {
    const t0 = performance.now();
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const filas: SqlValue[][] = [];
      while (stmt.step()) filas.push(stmt.get());
      return { columnas: stmt.getColumnNames(), filas, ms: performance.now() - t0 };
    } finally {
      stmt.free();
    }
  }

  /** Filas como objetos { columna: valor }. */
  objetos<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    const { columnas, filas } = this.consultar(sql, params);
    return filas.map((f) => Object.fromEntries(columnas.map((c, i) => [c, f[i]])) as T);
  }

  escalar(sql: string, params: SqlValue[] = []): SqlValue {
    return this.consultar(sql, params).filas[0]?.[0] ?? null;
  }

  /**
   * Consulta escrita por el usuario en la consola SQL.
   * Solo lectura: una sola sentencia SELECT/WITH, ejecutada con query_only.
   */
  consultaUsuario(sql: string): ResultadoConsulta {
    const limpio = sql
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim()
      .replace(/;\s*$/, '');
    if (!limpio) throw new Error('Escribe una consulta.');
    if (!/^(select|with)\b/i.test(limpio)) {
      throw new Error('Solo se permiten consultas de lectura (SELECT o WITH).');
    }
    if (limpio.includes(';')) throw new Error('Ejecuta una sola consulta a la vez.');
    this.db.run('PRAGMA query_only = ON');
    try {
      return this.consultar(limpio);
    } finally {
      this.db.run('PRAGMA query_only = OFF');
    }
  }

  // ---------------- Exportación ----------------

  exportarSqlite(): Uint8Array {
    return this.db.export();
  }

  /** CSV de una tabla (UTF-8 con BOM para que Excel / Power BI respeten acentos). */
  csvDeTabla(tabla: 'piezas' | 'defectos' | 'sesiones' | 'tipos_defecto'): string {
    return aCsv(this.consultar(`SELECT * FROM ${tabla} ORDER BY 1`));
  }

  tamanoBytes() {
    return (this.escalar('PRAGMA page_count') as number) * (this.escalar('PRAGMA page_size') as number);
  }

  // ---------------- Persistencia ----------------

  private marcarCambio() {
    this.sucio = true;
    if (this.temporizador === undefined) {
      this.temporizador = window.setTimeout(() => this.guardarYa(), RETRASO_GUARDADO_MS);
    }
  }

  /** Exporta la base a IndexedDB (si hubo cambios). */
  guardarYa() {
    window.clearTimeout(this.temporizador);
    this.temporizador = undefined;
    this.sucio = false;
    escribir(CLAVE_IDB, this.db.export())
      .then(() => (this.ultimoGuardado = new Date()))
      .catch(() => (this.sucio = true));
  }

  get pendienteDeGuardar() {
    return this.sucio;
  }
}

export function aCsv({ columnas, filas }: { columnas: string[]; filas: SqlValue[][] }) {
  const celda = (v: SqlValue) => {
    if (v === null) return '';
    const s = v instanceof Uint8Array ? `[${v.length} bytes]` : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas.map((c) => celda(c)).join(','), ...filas.map((f) => f.map(celda).join(','))];
  return '\uFEFF' + lineas.join('\r\n');
}
