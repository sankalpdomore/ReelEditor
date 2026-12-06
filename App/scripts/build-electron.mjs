// Bundles the Electron main process, with the server inside it, into dist-electron, as Canvas Studio does.
// express stays in node_modules (packages external), which electron-builder copies into the app.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist-electron', { recursive: true });
copyFileSync('electron/preload.cjs', 'dist-electron/preload.cjs');
await build({
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
