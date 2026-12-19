/**
 * Íconos de Blueprint (Apache-2.0) como SVG en línea.
 *
 * Solo se importan los trazos de los íconos que usa la estación, así el
 * bundle no carga la fuente de íconos completa. En el HTML basta con
 * `<span data-icono="pause"></span>`; `pintarIconos()` lo reemplaza por el SVG.
 */
import application from '@blueprintjs/icons/lib/esm/generated/16px/paths/application';
import camera from '@blueprintjs/icons/lib/esm/generated/16px/paths/camera';
import consola from '@blueprintjs/icons/lib/esm/generated/16px/paths/console';
import cube from '@blueprintjs/icons/lib/esm/generated/16px/paths/cube';
import database from '@blueprintjs/icons/lib/esm/generated/16px/paths/database';
import doubleCaretVertical from '@blueprintjs/icons/lib/esm/generated/16px/paths/double-caret-vertical';
import download from '@blueprintjs/icons/lib/esm/generated/16px/paths/download';
import error from '@blueprintjs/icons/lib/esm/generated/16px/paths/error';
import pause from '@blueprintjs/icons/lib/esm/generated/16px/paths/pause';
import play from '@blueprintjs/icons/lib/esm/generated/16px/paths/play';
import record from '@blueprintjs/icons/lib/esm/generated/16px/paths/record';
import stepForward from '@blueprintjs/icons/lib/esm/generated/16px/paths/step-forward';
import stop from '@blueprintjs/icons/lib/esm/generated/16px/paths/stop';
import tickCircle from '@blueprintjs/icons/lib/esm/generated/16px/paths/tick-circle';
import timelineBarChart from '@blueprintjs/icons/lib/esm/generated/16px/paths/timeline-bar-chart';
import trash from '@blueprintjs/icons/lib/esm/generated/16px/paths/trash';
import upload from '@blueprintjs/icons/lib/esm/generated/16px/paths/upload';
import warningSign from '@blueprintjs/icons/lib/esm/generated/16px/paths/warning-sign';

const TRAZOS: Record<string, string[]> = {
  application, camera, console: consola, cube, database, 'double-caret-vertical': doubleCaretVertical, download, error, pause, play, record,
  'step-forward': stepForward, stop, 'tick-circle': tickCircle,
  'timeline-bar-chart': timelineBarChart, trash, upload, 'warning-sign': warningSign,
};

export type NombreIcono = keyof typeof TRAZOS;

const NS = 'http://www.w3.org/2000/svg';

/** Crea el SVG de un ícono (16×16, hereda el color del texto). */
export function icono(nombre: NombreIcono): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('bp6-icon', 'icono');
  for (const d of TRAZOS[nombre] ?? []) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill-rule', 'evenodd');
    svg.append(p);
  }
  return svg;
}

/** Reemplaza cada `[data-icono]` del documento por su SVG. */
export function pintarIconos(raiz: ParentNode = document) {
  for (const el of raiz.querySelectorAll<HTMLElement>('[data-icono]')) {
    el.replaceWith(icono(el.dataset.icono as NombreIcono));
  }
}

/** Cambia el ícono de un botón que empieza con un SVG de `icono()`. */
export function cambiarIcono(boton: HTMLElement, nombre: NombreIcono) {
  boton.querySelector('svg.icono')?.replaceWith(icono(nombre));
}
