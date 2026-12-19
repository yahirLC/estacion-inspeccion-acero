/**
 * Turnos de planta:
 *   Turno 1: 06:00–14:00 · Turno 2: 14:00–22:00 · Turno 3: 22:00–06:00
 * El turno 3 cruza la medianoche: de 00:00 a 05:59 sigue siendo el turno 3
 * que empezó el día anterior.
 */
export type Turno = 1 | 2 | 3;

export function turnoDe(f: Date): Turno {
  const h = f.getHours();
  if (h >= 6 && h < 14) return 1;
  if (h >= 14 && h < 22) return 2;
  return 3;
}

/** Inicio del turno en curso para la fecha dada. */
export function inicioTurno(f: Date): Date {
  const inicio = new Date(f);
  inicio.setMinutes(0, 0, 0);
  const h = f.getHours();
  if (h >= 6 && h < 14) inicio.setHours(6);
  else if (h >= 14 && h < 22) inicio.setHours(14);
  else {
    if (h < 6) inicio.setDate(inicio.getDate() - 1);
    inicio.setHours(22);
  }
  return inicio;
}

export const nombreTurno = (t: Turno) => `Turno ${t}`;
export const horarioTurno = (t: Turno) => (t === 1 ? '06–14' : t === 2 ? '14–22' : '22–06');
