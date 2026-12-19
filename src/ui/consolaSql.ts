/**
 * Panel "Base de datos": consola SQL de solo lectura, consultas de ejemplo,
 * resumen de tablas y exportaciones (.sqlite completo y CSV por tabla).
 */
import type { SqlValue } from 'sql.js';
import { aCsv, type BaseDatos, type ResultadoConsulta } from '../db/baseDatos';
import { CONSULTAS_EJEMPLO } from '../db/esquema';
import { descargar } from '../grabacion/grabador';
import { log } from '../produccion/bus';
import { $ } from './dom';

const MAX_FILAS_VISIBLES = 500;
const sello = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

export class ConsolaSql {
  private editor = $<HTMLTextAreaElement>('sql-editor');
  private ultimo: ResultadoConsulta | null = null;

  constructor(private bd: BaseDatos, private alVaciar: () => void) {
    // Botones de consultas de ejemplo.
    const cont = $('sql-ejemplos');
    CONSULTAS_EJEMPLO.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'bp6-button bp6-small bp6-outlined';
      b.textContent = c.nombre;
      b.addEventListener('click', () => {
        this.editor.value = c.sql;
        this.ejecutar();
      });
      cont.append(b);
      if (i === 0) this.editor.value = c.sql;
    });

    $('btn-sql-ejecutar').addEventListener('click', () => this.ejecutar());
    this.editor.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.ejecutar();
      }
    });
    $('btn-sql-csv').addEventListener('click', () => {
      if (this.ultimo) descargar(new Blob([aCsv(this.ultimo)], { type: 'text/csv' }), `consulta-${sello()}.csv`);
    });

    // Exportaciones.
    $('btn-exp-sqlite').addEventListener('click', () => {
      descargar(new Blob([this.bd.exportarSqlite() as BlobPart], { type: 'application/x-sqlite3' }), `inspeccion-${sello()}.sqlite`);
      log('info', 'Base exportada (.sqlite)');
    });
    for (const tabla of ['piezas', 'defectos', 'sesiones', 'tipos_defecto'] as const) {
      $(`btn-csv-${tabla}`).addEventListener('click', () => {
        descargar(new Blob([this.bd.csvDeTabla(tabla)], { type: 'text/csv' }), `${tabla}-${sello()}.csv`);
        log('info', `Tabla ${tabla} exportada (CSV)`);
      });
    }
    $('btn-vaciar').addEventListener('click', () => {
      if (!confirm('¿Borrar TODOS los registros de la base local? Esta acción no se puede deshacer.')) return;
      this.bd.vaciar();
      this.alVaciar();
      this.actualizarResumen();
      log('advertencia', 'Base de datos vaciada por el operador');
    });
  }

  ejecutar() {
    const estado = $('sql-estado');
    try {
      const r = this.bd.consultaUsuario(this.editor.value);
      this.ultimo = r;
      this.pintarTabla(r);
      const recorte = r.filas.length > MAX_FILAS_VISIBLES ? ` (se muestran ${MAX_FILAS_VISIBLES})` : '';
      estado.textContent = `${r.filas.length} fila(s)${recorte} en ${r.ms.toFixed(1)} ms`;
      estado.dataset.nivel = 'ok';
      $<HTMLButtonElement>('btn-sql-csv').disabled = false;
    } catch (err) {
      estado.textContent = `Error: ${(err as Error).message}`;
      estado.dataset.nivel = 'error';
    }
  }

  actualizarResumen() {
    const conteo = (t: string) => Number(this.bd.escalar(`SELECT COUNT(*) FROM ${t}`));
    $('bd-piezas').textContent = conteo('piezas').toLocaleString('es-MX');
    $('bd-defectos').textContent = conteo('defectos').toLocaleString('es-MX');
    $('bd-sesiones').textContent = conteo('sesiones').toLocaleString('es-MX');
    $('bd-tamano').textContent = `${(this.bd.tamanoBytes() / 1024).toFixed(0)} KB`;
    const g = this.bd.ultimoGuardado;
    $('bd-guardado').textContent = this.bd.pendienteDeGuardar
      ? 'Cambios pendientes…'
      : g
        ? `Guardado en el navegador ${g.toLocaleTimeString('es-MX')}`
        : 'Sin cambios';
  }

  private pintarTabla({ columnas, filas }: ResultadoConsulta) {
    const tabla = $<HTMLTableElement>('sql-resultado');
    const thead = document.createElement('thead');
    const trh = document.createElement('tr');
    // Columna numérica = su primer valor no nulo es número: encabezado alineado a la derecha.
    const numericas = columnas.map((_, i) => typeof filas.find((f) => f[i] !== null)?.[i] === 'number');
    for (const [i, c] of columnas.entries()) {
      const th = document.createElement('th');
      th.textContent = c;
      if (numericas[i]) th.className = 'num';
      trh.append(th);
    }
    thead.append(trh);
    const tbody = document.createElement('tbody');
    for (const f of filas.slice(0, MAX_FILAS_VISIBLES)) {
      const tr = document.createElement('tr');
      for (const v of f) {
        const td = document.createElement('td');
        td.textContent = formatear(v);
        if (typeof v === 'number') td.className = 'num';
        if (v === null) td.className = 'nulo';
        tr.append(td);
      }
      tbody.append(tr);
    }
    tabla.replaceChildren(thead, tbody);
  }
}

function formatear(v: SqlValue) {
  if (v === null) return 'NULL';
  if (v instanceof Uint8Array) return `[${v.length} bytes]`;
  return String(v);
}
