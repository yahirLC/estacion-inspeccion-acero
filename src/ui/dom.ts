/** Utilidades mínimas de DOM. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta el elemento #${id}`);
  return el as T;
}

const dos = (n: number) => String(n).padStart(2, '0');
export const horaCorta = (f: Date) => `${dos(f.getHours())}:${dos(f.getMinutes())}:${dos(f.getSeconds())}`;
