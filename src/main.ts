/**
 * Punto de entrada de la estación.
 *
 * Flujo de cada cuadro:
 *   fuente.actualizar() → fuente.dibujar() → [si el detector está libre]
 *   copia del cuadro → detector.detectar() → tracker → línea de inspección →
 *   gestor de producción (defectos/piezas) → bus de eventos → UI / alertas.
 *
 * La vista se pinta a la frecuencia del monitor; la inferencia corre a su
 * propio ritmo. Si el detector va lento, los cuadros intermedios se SALTAN
 * (no se encolan), así la latencia nunca crece sin límite.
 */
import '@blueprintjs/core/lib/css/blueprint.css';
import './estilos/app.css';

import { CONFIG, infoClase } from './config';
import type { Fuente } from './fuentes/fuente';
import { Simulador } from './fuentes/simulador';
import { VideoLocal } from './fuentes/videoLocal';
import { Camara } from './fuentes/camara';
import { FuenteMedia } from './fuentes/fuenteMedia';
import type { Detector } from './inferencia/detector';
import { DetectorDemo } from './inferencia/detectorDemo';
import { DetectorOnnx } from './inferencia/detectorOnnx';
import { Tracker } from './seguimiento/tracker';
import { GestorProduccion } from './produccion/gestor';
import { MonitorAlertas } from './produccion/alertas';
import { EstadisticasTurno } from './produccion/estadisticas';
import { bus, log } from './produccion/bus';
import { dibujarAnotaciones, type Destello } from './render/anotaciones';
import { Grabador } from './grabacion/grabador';
import { PanelLateral } from './ui/panelLateral';
import { $ } from './ui/dom';
import { cambiarIcono, pintarIconos } from './ui/iconos';
import { BaseDatos, fechaSql } from './db/baseDatos';
import { Dashboard } from './dashboard/dashboard';
import { ConsolaSql } from './ui/consolaSql';
import { continuarDesde } from './produccion/numeracion';
import { inicioTurno } from './produccion/turno';
import type { Instantanea, TipoFuente } from './tipos';

// ---------- Estado global de la estación ----------
const vista = $<HTMLCanvasElement>('vista');
const ctx = vista.getContext('2d')!;
/** Copia "limpia" (sin anotaciones) del cuadro que se manda al detector. */
const cuadro = document.createElement('canvas');
const ctxCuadro = cuadro.getContext('2d', { willReadFrequently: true })!;

const panel = new PanelLateral();
const tracker = new Tracker();
const alertas = new MonitorAlertas();
const estadisticas = new EstadisticasTurno();
const grabador = new Grabador();
const detectorDemo = new DetectorDemo();
let detectorOnnx: DetectorOnnx | null = null;
let detector: Detector = detectorDemo;
let bd: BaseDatos;
let dashboard: Dashboard;
let consola: ConsolaSql;
let fuente: Fuente;
let gestor: GestorProduccion;
let umbral = CONFIG.umbralConfianza;
let pausado = false;
let ocupado = false;
/** Se incrementa al cambiar de fuente: descarta resultados de inferencias viejas. */
let generacion = 0;
let destellos: Destello[] = [];

// Métricas de rendimiento (se reportan cada segundo).
const met = { cuadros: 0, inferencias: 0, saltados: 0, latencia: 0 };

// ---------- Eventos de producción → UI ----------
bus.on('log', (e) => panel.agregarLog(e));
bus.on('pieza', (p) => {
  // Persistir la pieza y sus defectos (una transacción).
  try {
    const ids = bd.insertarPieza(p);
    ids.forEach((id, i) => dashboard.guardarMiniatura(id, p.defectos[i].miniatura));
  } catch (err) {
    log('alarma', `Error al guardar ${p.numero} en la base: ${(err as Error).message}`);
  }
  dashboard.solicitarActualizacion();
  estadisticas.agregar(p);
  alertas.procesar(p);
  panel.kpis(estadisticas);
  panel.ultimaPieza(p);
});
bus.on('alerta', ({ codigo, mensaje, activa }) => {
  panel.alerta(codigo, mensaje, activa);
  actualizarEstadoSistema();
});

function actualizarEstadoSistema() {
  if (panel.hayAlarma()) panel.estadoSistema('alarma', 'Alerta de proceso');
  else if (pausado) panel.estadoSistema('adv', 'En pausa');
  else panel.estadoSistema('ok', 'En línea');
}

// ---------- Cambio de fuente ----------
async function usarFuente(tipo: TipoFuente, archivo?: File) {
  generacion++;
  fuente?.detener();
  tracker.reiniciar();
  destellos = [];
  let nueva: Fuente;
  if (tipo === 'video' && archivo) nueva = new VideoLocal(archivo);
  else if (tipo === 'camara') nueva = new Camara($<HTMLInputElement>('chk-trasera').checked);
  else nueva = new Simulador();

  try {
    await nueva.iniciar();
  } catch (err) {
    log('alarma', `No se pudo iniciar la fuente: ${(err as Error).message}`);
    if (tipo !== 'simulador') {
      $<HTMLSelectElement>('sel-fuente').value = 'simulador';
      return usarFuente('simulador');
    }
    throw err;
  }
  fuente = nueva;
  gestor = new GestorProduccion(tipo);
  fuente.consultarEstado = gestor.estadoDe;
  if (fuente instanceof Simulador) fuente.velocidad = Number($<HTMLInputElement>('rng-velocidad').value);
  if (fuente instanceof FuenteMedia) fuente.segundosPorPieza = Number($<HTMLInputElement>('rng-pieza').value);
  fuente.pausar(pausado);
  bd.abrirSesion(tipo, umbral);

  // Controles que dependen de la fuente.
  $('ctl-velocidad').hidden = tipo !== 'simulador';
  $('ctl-pieza').hidden = tipo === 'simulador';
  $('progreso-pieza').hidden = tipo === 'simulador';
  $('ctl-trasera').hidden = tipo !== 'camara';
  $('ctl-verdad').hidden = tipo !== 'simulador';
  $('fuente-nombre').textContent = fuente.nombre;
  log('info', `Fuente activa: ${fuente.nombre}`);
}

// ---------- Bucle principal ----------
let tAnterior = performance.now();

function bucle(ahora: number) {
  const dt = Math.min(0.1, (ahora - tAnterior) / 1000);
  tAnterior = ahora;

  if (fuente) {
    fuente.actualizar(dt, ahora);
    if (vista.width !== fuente.ancho || vista.height !== fuente.alto) {
      vista.width = cuadro.width = fuente.ancho;
      vista.height = cuadro.height = fuente.alto;
    }
    fuente.dibujar(ctx);
    met.cuadros++;

    // Inferencia: solo si el detector está libre; si no, este cuadro se salta.
    if (!pausado) {
      if (!ocupado) lanzarInferencia(ahora);
      else met.saltados++;
    }

    destellos = destellos.filter((d) => ahora - d.t < 1000);
    dibujarAnotaciones(ctx, {
      ancho: fuente.ancho,
      alto: fuente.alto,
      lineaX: fuente.lineaX,
      roi: fuente.roi,
      mostrarRoi: $<HTMLInputElement>('chk-roi').checked,
      tracks: tracker.tracks,
      destellos,
      ahora,
      compensarMovimiento: !pausado,
      verdad: $<HTMLInputElement>('chk-verdad').checked ? fuente.instantanea(ahora).verdad : undefined,
      escala: fuente.ancho / Math.max(1, vista.clientWidth),
    });

    if (fuente instanceof FuenteMedia) {
      $('barra-prog').style.width = `${fuente.progresoPieza(ahora) * 100}%`;
      $('pieza-activa').textContent = fuente.piezaActiva()?.numero ?? '—';
    }
  }
  requestAnimationFrame(bucle);
}

function lanzarInferencia(ahora: number) {
  ocupado = true;
  const gen = generacion;
  const f = fuente;
  ctxCuadro.drawImage(vista, 0, 0); // copia antes de dibujar anotaciones
  const inst = f.instantanea(ahora);
  detector
    .detectar(cuadro, f.roi, inst, umbral)
    .then((res) => {
      if (gen !== generacion) return; // la fuente cambió mientras inferíamos
      procesarResultado(res.detecciones, res.latenciaMs, inst, f);
    })
    .catch((err) => log('alarma', `Error de inferencia: ${(err as Error).message}`))
    .finally(() => (ocupado = false));
}

function procesarResultado(dets: Parameters<Tracker['actualizar']>[0], latencia: number, inst: Instantanea, f: Fuente) {
  met.inferencias++;
  met.latencia = met.latencia ? met.latencia * 0.8 + latencia * 0.2 : latencia;
  // 1) Tracker + línea de inspección: devuelve solo los defectos que CRUZARON en este cuadro.
  const cruces = tracker.actualizar(dets, inst.t, f.lineaX);
  // 2) Asignar esos defectos a su pieza.
  gestor.registrarCruces(cruces, inst, cuadro);
  for (const c of cruces) {
    destellos.push({ t: inst.t, caja: { ...c.deteccion }, color: infoClase(c.deteccion.clase).color, vx: c.track.vx });
  }
  // 3) Cerrar piezas que ya pasaron la línea (aceptada / rechazada).
  gestor.procesarInstantanea(inst);
}

// Métricas cada segundo.
setInterval(() => {
  const total = met.inferencias + met.saltados;
  $('m-fps').textContent = String(met.cuadros);
  $('m-ifps').textContent = String(met.inferencias);
  $('m-lat').textContent = met.latencia.toFixed(0);
  if (detector instanceof DetectorOnnx) {
    const t = detector.ultimosTiempos;
    $('m-lat-caja').title = `Preproceso ${t.pre.toFixed(1)} ms, modelo ${t.modelo.toFixed(1)} ms, NMS ${t.post.toFixed(1)} ms (+ transferencia al worker)`;
  } else $('m-lat-caja').title = 'Latencia simulada del detector demo';
  $('m-saltos').textContent = total ? ((100 * met.saltados) / total).toFixed(0) : '0';
  met.cuadros = met.inferencias = met.saltados = 0;
  panel.tic();
  if (vistaActiva === 'base') consola.actualizarResumen();
  if (estadisticas.verificarCambioTurno()) {
    panel.kpis(estadisticas);
    log('info', 'Cambio de turno: indicadores reiniciados');
  }
}, 1000);

// ---------- Controles ----------
const selFuente = $<HTMLSelectElement>('sel-fuente');
const archivoVideo = $<HTMLInputElement>('archivo-video');
let fuenteSeleccionada: TipoFuente = 'simulador';

selFuente.addEventListener('change', () => {
  const tipo = selFuente.value as TipoFuente;
  if (tipo === 'video') {
    archivoVideo.value = '';
    archivoVideo.click(); // la fuente cambia cuando el usuario elige un archivo
    selFuente.value = fuenteSeleccionada;
    return;
  }
  fuenteSeleccionada = tipo;
  void usarFuente(tipo);
});
archivoVideo.addEventListener('change', () => {
  const archivo = archivoVideo.files?.[0];
  if (!archivo) return;
  fuenteSeleccionada = 'video';
  selFuente.value = 'video';
  void usarFuente('video', archivo);
});
$<HTMLInputElement>('chk-trasera').addEventListener('change', () => {
  if (fuenteSeleccionada === 'camara') void usarFuente('camara');
});

// Íconos del HTML y avance de los deslizadores (el riel se pinta hasta el valor).
pintarIconos();
function pintarAvance(r: HTMLInputElement) {
  const t = (Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min));
  r.style.setProperty('--avance', `${(t * 100).toFixed(1)}%`);
}
for (const r of document.querySelectorAll<HTMLInputElement>('input.deslizador')) {
  pintarAvance(r);
  r.addEventListener('input', () => pintarAvance(r));
}

const rngVel = $<HTMLInputElement>('rng-velocidad');
rngVel.addEventListener('input', () => {
  $('val-velocidad').textContent = rngVel.value;
  if (fuente instanceof Simulador) fuente.velocidad = Number(rngVel.value);
});
const rngUmbral = $<HTMLInputElement>('rng-umbral');
rngUmbral.addEventListener('input', () => {
  umbral = Number(rngUmbral.value);
  $('val-umbral').textContent = umbral.toFixed(2);
});
rngUmbral.addEventListener('change', () => {
  // Cada sesión guarda un solo umbral: si cambia, se abre una sesión nueva.
  if (fuente) bd.abrirSesion(fuente.tipo, umbral);
  log('info', `Umbral de confianza: ${umbral.toFixed(2)} (nueva sesión #${bd.sesionActual?.id})`);
});
const rngPieza = $<HTMLInputElement>('rng-pieza');
rngPieza.addEventListener('input', () => {
  $('val-pieza').textContent = rngPieza.value;
  if (fuente instanceof FuenteMedia) fuente.segundosPorPieza = Number(rngPieza.value);
});
$('btn-cerrar-pieza').addEventListener('click', () => {
  if (fuente instanceof FuenteMedia) fuente.cerrarPieza();
});

const btnPausa = $<HTMLButtonElement>('btn-pausa');
btnPausa.addEventListener('click', () => {
  pausado = !pausado;
  fuente?.pausar(pausado);
  btnPausa.lastElementChild!.textContent = pausado ? 'Reanudar' : 'Pausar';
  cambiarIcono(btnPausa, pausado ? 'play' : 'pause');
  btnPausa.setAttribute('aria-pressed', String(pausado));
  log('info', pausado ? 'Inspección en pausa' : 'Inspección reanudada');
  actualizarEstadoSistema();
});

const btnGrabar = $<HTMLButtonElement>('btn-grabar');
if (!Grabador.soportado()) btnGrabar.hidden = true;
btnGrabar.addEventListener('click', async () => {
  if (grabador.grabando) {
    await grabador.detener();
    btnGrabar.classList.remove('grabando');
    btnGrabar.lastElementChild!.textContent = 'Grabar demo';
    cambiarIcono(btnGrabar, 'record');
    log('info', 'Grabación guardada (.webm)');
  } else {
    grabador.iniciar(vista);
    btnGrabar.classList.add('grabando');
    btnGrabar.lastElementChild!.textContent = 'Detener y guardar';
    cambiarIcono(btnGrabar, 'stop');
    log('info', 'Grabando demo…');
  }
});

// ---------- Detector: demo o modelo ONNX ----------
const selDetector = $<HTMLSelectElement>('sel-detector');
const archivoModelo = $<HTMLInputElement>('archivo-modelo');

function usarDetector(modo: 'demo' | 'modelo') {
  const nuevo = modo === 'modelo' && detectorOnnx ? detectorOnnx : detectorDemo;
  if (nuevo === detector) return;
  detector = nuevo;
  generacion++; // descarta inferencias en curso del detector anterior
  tracker.reiniciar();
  selDetector.value = detector === detectorOnnx ? 'modelo' : 'demo';
  if (detector instanceof DetectorOnnx) {
    panel.detector('modelo', `Modelo ONNX, ${detector.backend}`);
    log('ok', `Detector: modelo ONNX (${detector.nombre}) en ${detector.backend}`);
  } else {
    panel.detector('demo', 'Detector demo');
    log('info', 'Detector: DEMO (detecciones simuladas)');
  }
}

/** Carga un modelo en el worker; si falla, la estación sigue en modo demo. */
async function cargarModelo(buffer: ArrayBuffer, nombre: string, clases?: string[]) {
  panel.detector('demo', 'Cargando modelo…');
  log('info', `Cargando modelo ${nombre} (${(buffer.byteLength / 1e6).toFixed(1)} MB)…`);
  try {
    const nuevo = await DetectorOnnx.crear(buffer, nombre, clases);
    const anterior = detectorOnnx;
    detectorOnnx = nuevo;
    if (anterior && detector === anterior) detector = detectorDemo; // forzar el cambio
    anterior?.liberar();
    const opcion = selDetector.querySelector<HTMLOptionElement>('option[value=modelo]')!;
    opcion.disabled = false;
    opcion.textContent = 'Modelo ONNX';
    opcion.title = nombre;
    const i = nuevo.info;
    log('ok', `Modelo listo en ${(i.msCarga / 1000).toFixed(1)} s: ${nuevo.backend}, entrada de ${i.tamEntrada} px, ${i.numClases} clases`);
    if (i.aviso) log('advertencia', i.aviso);
    if (nuevo.advertenciaClases) log('advertencia', nuevo.advertenciaClases);
    usarDetector('modelo');
  } catch (err) {
    log('alarma', `No se pudo cargar el modelo: ${(err as Error).message}`);
    panel.detector(detector === detectorOnnx ? 'modelo' : 'demo', detector === detectorOnnx ? `Modelo ONNX, ${detector.backend}` : 'Detector demo');
  }
}

/** Si el sitio incluye public/modelo/modelo.onnx (generado por el notebook), se carga solo. */
async function cargarModeloIncluido() {
  try {
    const resp = await fetch('./modelo/modelo.onnx');
    // Si el archivo no existe, algunos servidores responden 200 con una página HTML: se descarta.
    if (!resp.ok || (resp.headers.get('content-type') ?? '').includes('text/html')) return;
    let clases: string[] | undefined;
    try {
      const meta = await (await fetch('./modelo/metadata.json')).json();
      clases = meta.clases;
      const m = meta.metricas_test;
      if (m) log('info', `Modelo incluido: mAP50 en test ${m.mAP50}, recall ${m.recall} (${meta.fecha ?? ''})`);
      if (meta.provisional) log('advertencia', meta.nota ?? 'Modelo provisional');
    } catch {
      /* metadata opcional */
    }
    await cargarModelo(await resp.arrayBuffer(), 'modelo.onnx', clases);
  } catch {
    /* sin modelo incluido: se queda en demo */
  }
}

selDetector.addEventListener('change', () => usarDetector(selDetector.value as 'demo' | 'modelo'));
$('btn-cargar-modelo').addEventListener('click', () => {
  archivoModelo.value = '';
  archivoModelo.click();
});
archivoModelo.addEventListener('change', async () => {
  const archivo = archivoModelo.files?.[0];
  if (archivo) await cargarModelo(await archivo.arrayBuffer(), archivo.name);
});

// ---------- Pestañas ----------
let vistaActiva = 'operacion';
for (const b of document.querySelectorAll<HTMLButtonElement>('.pestana')) {
  b.addEventListener('click', () => mostrarVista(b.dataset.vista!));
}
function mostrarVista(nombre: string) {
  vistaActiva = nombre;
  for (const b of document.querySelectorAll<HTMLButtonElement>('.pestana')) {
    b.setAttribute('aria-selected', String(b.dataset.vista === nombre));
  }
  for (const v of document.querySelectorAll<HTMLElement>('.vista')) v.hidden = v.id !== `vista-${nombre}`;
  dashboard.visible = nombre === 'dashboard';
  if (nombre === 'dashboard') dashboard.actualizar();
  if (nombre === 'base') consola.actualizarResumen();
}

// ---------- Base de datos ----------
/** KPIs del turno en curso y numeración, recuperados de la base al recargar. */
function restaurarDesdeBase() {
  const desde = fechaSql(inicioTurno(new Date()));
  const r = bd.objetos<{ n: number; rech: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(estado = 'rechazada'), 0) AS rech FROM piezas WHERE fecha_hora >= ?`, [desde])[0];
  const porTipo = bd.objetos<{ tipo: string; n: number }>(
    `SELECT tipo, COUNT(*) AS n FROM defectos WHERE fecha_hora >= ? GROUP BY tipo`, [desde]);
  const ultimas = bd.objetos<{ estado: string }>(
    `SELECT estado FROM (SELECT id, estado FROM piezas WHERE fecha_hora >= ? ORDER BY id DESC LIMIT 20) ORDER BY id`, [desde]);
  estadisticas.cargar({
    inspeccionadas: r.n,
    rechazadas: r.rech,
    porTipo: porTipo.map((f) => [f.tipo, f.n]),
    ultimas: ultimas.map((f) => f.estado === 'rechazada'),
  });
  const ultima = bd.objetos<{ num: number; lote: string }>(
    `SELECT CAST(substr(numero_pieza, 3) AS INTEGER) AS num, lote FROM piezas ORDER BY num DESC LIMIT 1`)[0];
  continuarDesde(ultima?.num ?? 0, ultima?.lote);
  return r.n;
}

// ---------- Arranque ----------
async function arrancar() {
  panel.tic();
  bd = await BaseDatos.abrir();
  const previas = restaurarDesdeBase();
  dashboard = new Dashboard(bd, CONFIG.alertas.porcentajeMaximo);
  consola = new ConsolaSql(bd, () => {
    estadisticas.cargar({ inspeccionadas: 0, rechazadas: 0, porTipo: [], ultimas: [] });
    panel.kpis(estadisticas);
    if (fuente) bd.abrirSesion(fuente.tipo, umbral);
    dashboard.actualizar();
  });
  panel.kpis(estadisticas);
  if (previas) log('info', `Base restaurada: ${previas} pieza(s) del turno en curso`);
  panel.detector('demo', 'Detector demo');
  log('info', `Estación ${CONFIG.estacion.id} iniciada. Detector en modo demo (detecciones simuladas)`);
  await usarFuente('simulador');
  actualizarEstadoSistema();
  requestAnimationFrame(bucle);
  void cargarModeloIncluido();
}

// Solo en desarrollo: acceso para pruebas automáticas (Playwright).
if (import.meta.env.DEV) Object.assign(window, { __estacion: { fuente: () => fuente, bus, bd: () => bd, detector: () => detector } });

void arrancar();
