# Estación de Inspección de Acero

Sistema de **inspección visual de defectos superficiales en acero** que corre 100 % en el navegador:
detección con YOLO en tiempo real, conteo por línea de inspección, base de datos SQL local, alertas de
proceso y dashboard de calidad. Interfaz de operador estilo HMI, en español, usable desde una PC de
planta o desde el celular (con la cámara).

![Vista de operación](docs/capturas/operacion.png)

> **English summary.** A browser-only visual inspection station for steel surface defects. A YOLO11n
> model trained on NEU-DET (6 defect classes) runs client-side with onnxruntime-web (WebGPU, WASM
> fallback) inside a Web Worker. An IoU tracker plus a virtual inspection line counts each defect
> exactly once and accepts/rejects every part. Results are stored in SQLite (sql.js, persisted to
> IndexedDB) with a read-only SQL console, CSV/SQLite export for Power BI, shift KPIs, process alerts
> and a Chart.js dashboard. Sources: a conveyor-belt simulator fed with the held-out test split, a local
> video file or the device camera. No backend; deployable as a static site on GitHub Pages.
> See [Limitations](#limitaciones-honestas) for what this is (a portfolio prototype on a lab dataset) and
> what it is not.

---

## Problema que resuelve

En una línea de acabado de tubo, la inspección superficial suele ser visual y manual: depende del
operador, del turno y del cansancio, y casi nunca deja un registro consultable. Esta estación muestra
cómo se vería una inspección automatizada de punta a punta:

1. **Detecta** el defecto y su tipo (agrietamiento, inclusión, manchas, picaduras, cascarilla laminada, rayones).
2. **Cuenta bien**: cada defecto se registra **una sola vez** aunque aparezca en 30 cuadros seguidos.
3. **Decide** por pieza: aceptada o rechazada, con número de pieza, lote y turno.
4. **Registra** todo en SQL, listo para Power BI o para subirlo a un servidor de planta.
5. **Avisa** cuando el proceso se desvía (rachas de rechazo o % de rechazo alto), no solo cuando una pieza sale mal.

## Arquitectura

```mermaid
flowchart LR
    subgraph Fuente["Fuente de imagen"]
        CAM["Cámara<br/>getUserMedia"]
        VID["Video local<br/>.mp4 / .webm"]
        SIM["Simulador de banda<br/>imágenes de test"]
    end
    subgraph Worker["Web Worker"]
        PRE["Letterbox 640×640"] --> ONNX["YOLO11n · ONNX<br/>WebGPU / WASM"] --> NMS["Umbral + NMS<br/>(JavaScript)"]
    end
    Fuente -->|"ROI como ImageBitmap<br/>(se saltan cuadros si va lento)"| PRE
    NMS --> TRK["Tracker IoU<br/>+ velocidad"]
    TRK --> LIN{"¿El centro cruzó<br/>la línea de inspección?"}
    LIN -->|"sí, 1 sola vez"| GES["Gestor de producción<br/>defecto → pieza → aceptada/rechazada"]
    GES --> DB[("SQLite · sql.js<br/>persistido en IndexedDB")]
    GES --> ALR["Alertas de proceso<br/>3 rechazos seguidos · >30 % en 20 piezas"]
    DB --> DASH["Dashboard · Chart.js"]
    DB --> SQL["Consola SQL<br/>solo lectura"]
    DB --> EXP["Exportar .sqlite / CSV<br/>→ Power BI"]
```

### Decisiones de diseño (y por qué)

| Decisión | Motivo |
|---|---|
| **Inferencia en un Web Worker** | La interfaz se mantiene a 60 FPS aunque el modelo tarde. Solo hay una inferencia en vuelo: si el modelo va lento se **saltan cuadros** en vez de encolarlos, así la latencia nunca crece. |
| **ROI cuadrada alrededor de la línea** | NEU-DET son imágenes de 200×200 entrenadas a 640. Mandar al modelo solo la región de inspección mantiene la escala parecida a la del entrenamiento (como haría una cámara de línea bien encuadrada). |
| **NMS en JavaScript (modelo exportado sin NMS)** | El umbral de confianza se puede mover en vivo con un slider sin re-exportar el modelo. El posproceso del navegador se verificó contra onnxruntime en Python: mismas detecciones (dif. ≤ 0.05 px). |
| **Tracker IoU con modelo de velocidad constante** | Asocia detecciones entre cuadros aunque se salten varios. El defecto se registra cuando el **centro de su track cruza la línea**, en cualquier sentido, una sola vez. |
| **Pieza rechazada = ≥ 1 defecto registrado** | Regla simple y auditable. En video/cámara la pieza se delimita por tiempo o con el botón *Cerrar pieza* (equivale a la señal de una fotocelda vía PLC). |
| **SQLite en el navegador** | Base SQL real (no un arreglo en memoria): consultas, transacciones, llaves foráneas, `CHECK`s e índices. Se exporta tal cual como archivo `.sqlite`. |
| **Esquema estrella** | `piezas` y `defectos` son hechos; `tipos_defecto` es una dimensión (clave del modelo → nombre en español → color). Encaja directo en Power BI. |
| **Consola SQL de solo lectura con doble barrera** | Validación de la sentencia (una sola, `SELECT`/`WITH`) **y** `PRAGMA query_only = ON` durante la ejecución: incluso un `WITH … DELETE` es rechazado por SQLite. |
| **Interfaz con Blueprint (tema oscuro)** | Se usa solo el CSS y los íconos de [Blueprint](https://blueprintjs.com/) (el sistema de diseño de Palantir para aplicaciones de datos densos), sin React: el HTML lleva sus clases y el bundle sigue siendo TypeScript plano. |
| **Criterio de color ISA-101 / ISA-18.2** | Los grises son el fondo y el color se reserva para estados: la pieza buena va en neutro, el rechazo en rojo, la advertencia en naranja. La alarma vive en una franja fija bajo la barra (nunca sobre el video) y se reconoce con un botón. La paleta de defectos se validó para daltonismo y no reutiliza los colores de estado. |

### Estructura del proyecto

```
├── index.html                 Interfaz (3 pestañas: Operación, Dashboard, Base de datos)
├── src/
│   ├── main.ts                Bucle principal: fuente → detector → tracker → producción
│   ├── config.ts              Clases, colores, umbrales, parámetros de alertas y simulador
│   ├── fuentes/               Simulador de banda, video local, cámara (interfaz común)
│   ├── inferencia/            Detector demo, detector ONNX, Web Worker, pre/posproceso + NMS
│   ├── seguimiento/           Tracker por IoU y cruce de línea
│   ├── produccion/            Turnos, numeración pieza/lote, gestor de piezas, alertas, KPIs
│   ├── db/                    SQLite (sql.js), esquema, persistencia en IndexedDB
│   ├── dashboard/             Gráficas con Chart.js
│   ├── render/                Anotaciones sobre el video (cajas, línea, ROI)
│   ├── ui/                    Panel lateral, consola SQL, íconos de Blueprint
│   └── grabacion/             "Grabar demo" (MediaRecorder → .webm)
├── public/
│   ├── modelo/                modelo.onnx + metadata.json (los genera el notebook)
│   └── simulador/             Imágenes del split de TEST + manifest.json (los genera el notebook)
├── training/
│   └── entrenar_modelo.ipynb  Notebook de Google Colab: datos → entrenamiento → ONNX
├── scripts/preparar-ort.mjs   Copia los .wasm de onnxruntime-web a public/ort/
└── .github/workflows/         Despliegue automático a GitHub Pages
```

## Métricas del modelo

YOLO11n (2.6 M parámetros), entrada 640×640, evaluado sobre el **split de test** (15 %, 270 imágenes
que el modelo nunca vio durante el entrenamiento).

> **Métricas provisionales.** Son del modelo de verificación que viene en `public/modelo/`: se entrenó
> con el mismo notebook, pero solo **25 épocas en CPU**. Con las 80 épocas en GPU de Colab se esperan
> valores más altos. Para actualizarlas, reemplaza `public/modelo/` con el que genera el notebook y
> copia aquí `metricas_test` de su `metadata.json`.

| Clase | Precisión | Recall | mAP50 | mAP50-95 |
|---|---:|---:|---:|---:|
| Agrietamiento (crazing) | 0.597 | 0.373 | 0.469 | 0.188 |
| Inclusión (inclusion) | 0.662 | 0.793 | 0.831 | 0.457 |
| Manchas (patches) | 0.753 | 0.935 | 0.892 | 0.583 |
| Picaduras (pitted_surface) | 0.858 | 0.716 | 0.824 | 0.515 |
| Cascarilla laminada (rolled-in_scale) | 0.522 | 0.600 | 0.525 | 0.253 |
| Rayones (scratches) | 0.706 | 0.953 | 0.922 | 0.586 |
| **Todas** | **0.683** | **0.728** | **0.744** | **0.430** |

La matriz de confusión y las curvas de entrenamiento se generan en el notebook. Como referencia, en
NEU-DET los detectores pequeños suelen tener más dificultad con *crazing* y *rolled-in_scale* (texturas
difusas, sin bordes claros) y mejor desempeño con *patches* y *scratches*.

**Rendimiento en navegador** (YOLO11n, 640×640): la app muestra en vivo FPS, latencia y % de cuadros
saltados; el desglose preproceso / modelo / NMS aparece al pasar el cursor sobre la latencia.
WebGPU es del orden de decenas de ms por cuadro en una laptop reciente; en WASM (CPU, un hilo) es
varias veces más lento, y la app lo compensa saltando cuadros.

## Cómo correrlo

Requisitos: Node.js 20 o superior.

```bash
npm install
```

```bash
npm run dev
```

Abre la URL que imprime Vite. Sin modelo, la estación arranca en **modo DEMO**: detecciones simuladas
a partir de las anotaciones reales, para probar la interfaz, el conteo, la base de datos y el dashboard
desde el primer día. Si existe `public/modelo/modelo.onnx`, lo carga solo y cambia a **Modelo ONNX**.
También puedes cargar cualquier `.onnx` desde el botón *Cargar .onnx…*.

Build de producción (sitio estático en `dist/`):

```bash
npm run build
```

```bash
npm run preview
```

> La cámara requiere HTTPS o `localhost`. Para probar en el celular usa la versión publicada en
> GitHub Pages (HTTPS) y activa la casilla *Trasera*.

### Desplegar en GitHub Pages

1. Sube el repositorio a GitHub (rama `main`).
2. En *Settings → Pages → Source* elige **GitHub Actions**.
3. Cada push a `main` compila y publica con `.github/workflows/desplegar.yml`.

Todas las rutas son relativas (`base: './'`), así que funciona bajo cualquier subruta
(`https://usuario.github.io/repositorio/`).

## Cómo entrenar el modelo

1. Abre `training/entrenar_modelo.ipynb` en [Google Colab](https://colab.research.google.com/)
   (*Archivo → Subir notebook*).
2. *Entorno de ejecución → Cambiar tipo → GPU T4* y luego *Ejecutar todas* (≈ 20–30 min).
3. Descomprime el `para_la_app.zip` resultante dentro de `public/`.
4. Copia las métricas de `public/modelo/metadata.json` a la tabla de arriba.

El notebook explica cada paso en lenguaje sencillo:

| Paso | Qué hace |
|---|---|
| Datos | Descarga NEU-DET (espejo de Hugging Face sin cuenta; Kaggle como alternativa) |
| Conversión | Anotaciones Pascal VOC (XML, esquinas en px) → YOLO (centro y tamaño normalizados) |
| Split | 70 / 15 / 15 estratificado por clase, semilla fija (42). La lista de test se guarda aparte |
| Entrenamiento | YOLO11n preentrenado en COCO, 640 px, 80 épocas, *early stopping* |
| Evaluación | Precisión, recall, mAP50 y mAP50-95 por clase en test + matriz de confusión |
| Exportación | ONNX opset 12, entrada fija, **sin NMS** (la NMS se hace en JS) |
| Verificación | Compara el ONNX (onnxruntime) contra Ultralytics en una imagen de test |
| Empaquetado | `modelo/` + `simulador/` (solo imágenes de test, con su `manifest.json`) |

## Base de datos

```sql
piezas        (id, numero_pieza, lote, turno, fecha_hora, fuente, estado)
defectos      (id, pieza_id → piezas.id, tipo → tipos_defecto.clave, confianza, x, y, ancho, alto, fecha_hora)
sesiones      (id, inicio, fin, fuente, umbral_confianza)
tipos_defecto (clave, nombre, color)
```

- **Turno** por hora local: T1 06–14, T2 14–22, T3 22–06 (de 00:00 a 05:59 sigue siendo el T3 del día anterior).
- **Sesión** nueva al cambiar de fuente o de umbral, para que cada sesión tenga un único umbral.
- **Fechas** como texto `AAAA-MM-DD HH:MM:SS` (compatibles con funciones de fecha de SQLite y con Power BI).
- La pestaña *Base de datos* trae 4 consultas de ejemplo (top defectos, rechazo por turno, defectos por
  lote, confianza promedio por tipo) y exporta la base completa o un CSV por tabla (UTF-8 con BOM).

## Limitaciones honestas

- **Dataset de laboratorio.** NEU-DET son 1,800 imágenes de 200×200 en escala de grises de lámina
  laminada en caliente, con iluminación controlada y casi siempre un solo tipo de defecto por imagen.
  Un tubo real tiene curvatura, reflejos, aceite, marcas de identificación y otra textura. Este modelo
  **no** debe usarse en una línea real sin capturar y etiquetar imágenes propias de la cámara de planta.
- **No hay piezas "buenas" reales.** NEU-DET solo contiene imágenes con defecto. Para que el simulador
  tenga piezas aceptadas, intercala láminas **sintéticas** sin defecto; el modelo podría marcar falsos
  positivos en ellas porque no se parecen al dominio de entrenamiento.
- **El simulador usa imágenes de test**, que el modelo no vio al entrenar, pero sigue siendo el mismo
  dominio que el entrenamiento: las métricas en una línea real serían menores.
- **Latencia:** en CPU (WASM) el modelo corre a pocos cuadros por segundo; GitHub Pages no permite los
  encabezados COOP/COEP necesarios para WASM multihilo. WebGPU lo resuelve en navegadores compatibles.
- **La pieza en video/cámara se define por tiempo** (o por botón), no por un sensor real.
- **Persistencia local:** la base vive en el navegador de cada equipo (IndexedDB). No hay sincronización
  entre estaciones ni respaldo automático; un cierre brusco puede perder los últimos ~2 s.
- **Licencia del modelo:** Ultralytics YOLO se distribuye bajo **AGPL-3.0**; los modelos entrenados con
  esa librería heredan esas condiciones. Para un portafolio abierto no es problema, pero para un uso
  comercial en planta habría que adquirir la licencia empresarial de Ultralytics o cambiar a una
  arquitectura con licencia permisiva (por ejemplo, YOLOX o RT-DETR bajo Apache-2.0).
- **Miniaturas** de la tabla del dashboard solo en memoria (no se guardan en la base para no inflarla).

## Siguientes pasos

- **Conectar a SQL Server**: un servicio pequeño (por ejemplo, .NET o Python) que reciba las piezas por
  HTTP/MQTT y las inserte en SQL Server con el mismo esquema; la base local quedaría como búfer
  *store-and-forward* si se cae la red.
- **Integración con MES**: publicar cada pieza inspeccionada (número, lote, estado, defectos) hacia el
  MES para trazabilidad y desvío automático de piezas rechazadas; recibir del MES la orden y el lote
  activos en lugar de generarlos aquí.
- **Señales de PLC**: usar la fotocelda/encoder de la línea (vía OPC UA) para delimitar piezas y
  sincronizar la posición en lugar de hacerlo por tiempo.
- **Datos propios**: capturar imágenes de la línea, etiquetarlas (incluyendo piezas buenas) y reentrenar;
  agregar *active learning* con las detecciones de baja confianza.
- **Despliegue en borde**: el mismo modelo ONNX corre en una PC industrial o en un Jetson con
  TensorRT, con cámara industrial e iluminación controlada.

## Créditos

- Dataset: **NEU Surface Defect Database (NEU-DET)** — K. Song, Y. Yan, *"A noise robust method based
  on completed local binary patterns for hot-rolled steel strip surface defects"*, Applied Surface
  Science 285 (2013) 858–864. Versión depurada: [KeenForgeAI/NEU-DET-corrected](https://huggingface.co/datasets/KeenForgeAI/NEU-DET-corrected).
  El dataset original no declara licencia; se usa con fines académicos y de demostración.
- Modelo: [Ultralytics YOLO11](https://github.com/ultralytics/ultralytics) · Inferencia:
  [onnxruntime-web](https://onnxruntime.ai/) · Base de datos: [sql.js](https://sql.js.org/) ·
  Gráficas: [Chart.js](https://www.chartjs.org/) · Interfaz: [Blueprint](https://github.com/palantir/blueprint)
  (CSS e íconos, Apache-2.0).

## Licencia

Código bajo **AGPL-3.0** (ver [LICENSE](LICENSE)), la misma licencia de Ultralytics YOLO con la que se
entrena el modelo. Las imágenes de `public/simulador/` pertenecen al dataset NEU-DET (ver *Créditos*).
