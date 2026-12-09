import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The interface on 5180 (Canvas Studio's Vite is on 5173), its /api calls going to the server on 4600.
const SERVER = `http://127.0.0.1:${process.env.REEL_WEB_PORT ?? 4600}`;

export default defineConfig({
  plugins: [react()],
  base: '/', // absolute, so a page at /reel/<name> finds its files (Sankalp, 9 Dec 2026)
  // The Mac app's Swift sources and build live in MacApp inside this folder: not watched, they are not the interface.
  server: { port: 5180, strictPort: true, host: '127.0.0.1', proxy: { '/api': SERVER }, watch: { ignored: ['**/MacApp/**'] } },
  build: { outDir: 'dist' },
});
