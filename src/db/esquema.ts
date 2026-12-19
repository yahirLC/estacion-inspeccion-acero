/**
 * Esquema SQL de la estación.
 *
 * Modelo tipo "estrella" pensado para Power BI:
 *  - piezas y defectos son las tablas de hechos (una fila por pieza / por defecto).
 *  - sesiones registra cada corrida (fuente y umbral usados).
 *  - tipos_defecto es una tabla de dimensión: clave técnica del modelo
 *    (p. ej. 'scratches') → nombre en español y color.
 * Las fechas se guardan como TEXTO 'AAAA-MM-DD HH:MM:SS' en hora local: SQLite
 * las entiende con sus funciones de fecha y Power BI las detecta como fecha/hora.
 */
import { CLASES, INFO_CLASE } from '../config';

export const ESQUEMA = `
CREATE TABLE IF NOT EXISTS sesiones (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  inicio            TEXT    NOT NULL,
  fin               TEXT,
  fuente            TEXT    NOT NULL CHECK (fuente IN ('simulador','video','camara')),
  umbral_confianza  REAL    NOT NULL
);

CREATE TABLE IF NOT EXISTS piezas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  numero_pieza  TEXT    NOT NULL UNIQUE,
  lote          TEXT    NOT NULL,
  turno         INTEGER NOT NULL CHECK (turno IN (1,2,3)),
  fecha_hora    TEXT    NOT NULL,
  fuente        TEXT    NOT NULL,
  estado        TEXT    NOT NULL CHECK (estado IN ('aceptada','rechazada'))
);

CREATE TABLE IF NOT EXISTS defectos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  pieza_id    INTEGER NOT NULL REFERENCES piezas(id) ON DELETE CASCADE,
  tipo        TEXT    NOT NULL REFERENCES tipos_defecto(clave),
  confianza   REAL    NOT NULL CHECK (confianza BETWEEN 0 AND 1),
  x           INTEGER NOT NULL,
  y           INTEGER NOT NULL,
  ancho       INTEGER NOT NULL,
  alto        INTEGER NOT NULL,
  fecha_hora  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS tipos_defecto (
  clave   TEXT PRIMARY KEY,
  nombre  TEXT NOT NULL,
  color   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_piezas_fecha   ON piezas(fecha_hora);
CREATE INDEX IF NOT EXISTS ix_piezas_lote    ON piezas(lote);
CREATE INDEX IF NOT EXISTS ix_defectos_pieza ON defectos(pieza_id);
CREATE INDEX IF NOT EXISTS ix_defectos_fecha ON defectos(fecha_hora);
CREATE INDEX IF NOT EXISTS ix_defectos_tipo  ON defectos(tipo);
`;

/** Filas de la dimensión tipos_defecto (se re-sincronizan al abrir la base). */
export const TIPOS = CLASES.map((c) => [c, INFO_CLASE[c].etiqueta, INFO_CLASE[c].color] as const);

/** Consultas de ejemplo precargadas en la consola SQL. */
export const CONSULTAS_EJEMPLO = [
  {
    nombre: 'Top defectos',
    sql: `-- Defectos más frecuentes y su participación
SELECT t.nombre            AS defecto,
       COUNT(*)            AS cantidad,
       ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM defectos), 1) AS porcentaje
FROM defectos d
JOIN tipos_defecto t ON t.clave = d.tipo
GROUP BY t.nombre
ORDER BY cantidad DESC;`,
  },
  {
    nombre: 'Rechazo por turno',
    sql: `-- Piezas inspeccionadas y % de rechazo por turno
SELECT turno,
       COUNT(*)                                   AS piezas,
       SUM(estado = 'rechazada')                  AS rechazadas,
       ROUND(100.0 * SUM(estado = 'rechazada') / COUNT(*), 1) AS pct_rechazo
FROM piezas
GROUP BY turno
ORDER BY turno;`,
  },
  {
    nombre: 'Defectos por lote',
    sql: `-- Calidad por lote (los lotes más recientes primero)
SELECT p.lote,
       COUNT(DISTINCT p.id)                                            AS piezas,
       COUNT(DISTINCT CASE WHEN p.estado = 'rechazada' THEN p.id END)  AS rechazadas,
       COUNT(d.id)                                                     AS defectos,
       ROUND(100.0 * COUNT(DISTINCT CASE WHEN p.estado = 'rechazada' THEN p.id END)
             / COUNT(DISTINCT p.id), 1)                                AS pct_rechazo
FROM piezas p
LEFT JOIN defectos d ON d.pieza_id = p.id
GROUP BY p.lote
ORDER BY p.lote DESC;`,
  },
  {
    nombre: 'Confianza por tipo',
    sql: `-- Confianza promedio del modelo por tipo de defecto
SELECT t.nombre                     AS defecto,
       COUNT(*)                     AS n,
       ROUND(AVG(d.confianza), 3)   AS promedio,
       ROUND(MIN(d.confianza), 3)   AS minima,
       ROUND(MAX(d.confianza), 3)   AS maxima
FROM defectos d
JOIN tipos_defecto t ON t.clave = d.tipo
GROUP BY t.nombre
ORDER BY promedio DESC;`,
  },
];
