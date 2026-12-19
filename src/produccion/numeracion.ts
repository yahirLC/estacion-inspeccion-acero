/**
 * Numeración de piezas y lotes.
 * Formato de pieza: P-000123. Formato de lote: L261219-03 (AAMMDD-consecutivo).
 */
let siguientePieza = 1;
let consecutivoLote = 0;
let loteActual = '';
let piezasEnLote = 0;

const dosDig = (n: number) => String(n).padStart(2, '0');

function codigoFecha(f = new Date()) {
  return `${dosDig(f.getFullYear() % 100)}${dosDig(f.getMonth() + 1)}${dosDig(f.getDate())}`;
}

/** Continúa la numeración desde lo que ya hay en la base de datos. */
export function continuarDesde(ultimaPieza: number, ultimoLote?: string) {
  siguientePieza = ultimaPieza + 1;
  const m = ultimoLote?.match(/^L(\d{6})-(\d+)$/);
  if (m && m[1] === codigoFecha()) consecutivoLote = Number(m[2]);
}

export function nuevaPieza(piezasPorLote: number) {
  if (!loteActual || piezasEnLote >= piezasPorLote) {
    consecutivoLote++;
    loteActual = `L${codigoFecha()}-${dosDig(consecutivoLote)}`;
    piezasEnLote = 0;
  }
  piezasEnLote++;
  const numero = `P-${String(siguientePieza++).padStart(6, '0')}`;
  return { numero, lote: loteActual, nuevoLote: piezasEnLote === 1 };
}
