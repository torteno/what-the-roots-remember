// Dev server for the Silver Festival work (src/festival), port 5193.
// HMR is off: other sessions save files all the time, and every save would reload the test page mid-scene.
// Code changes are still picked up on a manual reload.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root,
  server: { port: 5193, strictPort: true, host: true, hmr: false },
  assetsInclude: ['**/*.glsl'],
});
