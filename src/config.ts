/**
 * Configuración central de la estación.
 * Todo lo que un ingeniero de planta querría ajustar vive aquí.
 */

/** Clases del dataset NEU-DET, en el MISMO orden que usa el modelo entrenado. */
export const CLASES = [
  'crazing',
  'inclusion',
  'patches',
  'pitted_surface',
  'rolled-in_scale',
  'scratches',
] as const;

export type ClaseDefecto = (typeof CLASES)[number];

/**
 * Etiqueta en español, abreviatura y color por tipo de defecto.
 * Paleta categórica validada (orden fijo) para fondo oscuro: separación suficiente
 * para daltonismo (protan/deutan/tritan) y sin reutilizar los colores de estado
 * (verde/ámbar/rojo), que quedan reservados para OK / advertencia / rechazo.
 */
export const INFO_CLASE: Record<ClaseDefecto, { etiqueta: string; abrev: string; color: string }> = {
  crazing: { etiqueta: 'Agrietamiento', abrev: 'AGR', color: '#338ced' },
  inclusion: { etiqueta: 'Inclusión', abrev: 'INC', color: '#e76624' },
  patches: { etiqueta: 'Manchas', abrev: 'MAN', color: '#00a888' },
  pitted_surface: { etiqueta: 'Picaduras', abrev: 'PIC', color: '#d28e05' },
  'rolled-in_scale': { etiqueta: 'Cascarilla laminada', abrev: 'CAS', color: '#e24d8b' },
  scratches: { etiqueta: 'Rayones', abrev: 'RAY', color: '#9887ef' },
};

export const infoClase = (indice: number) => INFO_CLASE[CLASES[indice]];

/**
 * Tipografía para lo que se dibuja en canvas (banda, recuadros, gráficas).
 * Es la misma pila de fuentes del sistema que usa Blueprint en la interfaz.
 */
export const FUENTE = {
  ui: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  mono: 'ui-monospace, "SF Mono", "Cascadia Mono", "Roboto Mono", Consolas, monospace',
};

export const CONFIG = {
  /** Tamaño de entrada del modelo (lado del cuadrado, px). */
  tamEntrada: 640,
  /** Umbral de confianza inicial (ajustable con el slider). */
  umbralConfianza: 0.4,
  /** Umbral IoU para la supresión de no-máximos (NMS). */
  iouNms: 0.45,

  tracker: {
    /** IoU mínimo para asociar una detección con un track existente. */
    iouMinimo: 0.15,
    /** Segundos sin ver un track antes de darlo por perdido. */
    segundosSinVer: 0.8,
  },

  alertas: {
    /** Piezas rechazadas consecutivas que disparan alerta. */
    rechazosSeguidos: 3,
    /** Ventana móvil (piezas) para el % de rechazo. */
    ventana: 20,
    /** % de rechazo en la ventana que dispara alerta. */
    porcentajeMaximo: 30,
  },

  simulador: {
    ancho: 1280,
    alto: 480,
    /** Lado en pantalla de cada pieza (las imágenes NEU-DET son 200x200). */
    ladoPieza: 320,
    /** Separación entre piezas sobre la banda (px). */
    separacion: 90,
    /** Velocidad inicial de la banda (px/s). */
    velocidad: 160,
    /** Posición horizontal de la línea de inspección (fracción del ancho). */
    lineaX: 0.62,
    /** Piezas por lote. */
    piezasPorLote: 25,
  },

  /** Para video y cámara: duración por defecto de cada "pieza" (s). */
  segundosPorPieza: 4,

  /** Identificación de la estación (aparece en encabezado y exportaciones). */
  estacion: { linea: 'línea 3 de acabado', id: 'EI-01' },
};
