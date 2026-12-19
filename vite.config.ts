import { defineConfig, defaultClientConditions } from 'vite';

// base: './' => rutas relativas, para que el build funcione en GitHub Pages
// bajo cualquier subruta (https://usuario.github.io/repositorio/).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  // onnxruntime-web carga su propio .wasm: no debe pre-empaquetarse en desarrollo.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  // Usar la variante de onnxruntime-web que NO incrusta su .wasm: lo servimos una sola vez desde public/ort/.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
});
