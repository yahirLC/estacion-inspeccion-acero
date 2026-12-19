/**
 * Copia los binarios WebAssembly de onnxruntime-web a public/ort/.
 *
 * Por qué: el runtime carga su .wasm en tiempo de ejecución desde una URL.
 * Servirlos como archivos estáticos (en lugar de que Vite los procese) hace que
 * funcione igual en desarrollo y en GitHub Pages bajo cualquier subruta.
 * Se ejecuta solo antes de `npm run dev` y `npm run build`.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const origen = join(raiz, 'node_modules', 'onnxruntime-web', 'dist');
const destino = join(raiz, 'public', 'ort');
mkdirSync(destino, { recursive: true });

// jsep = WASM con soporte WebGPU; asyncify = variante de respaldo.
// Cada .wasm va con su "pegamento" .mjs (el runtime puede pedir cualquiera de los dos).
const archivos = ['jsep', 'asyncify'].flatMap((v) => [`ort-wasm-simd-threaded.${v}.wasm`, `ort-wasm-simd-threaded.${v}.mjs`]);
for (const archivo of archivos) {
  copyFileSync(join(origen, archivo), join(destino, archivo));
  console.log(`onnxruntime-web: ${archivo} → public/ort/`);
}
