import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The interface on 5180 (Canvas Studio's Vite is on 5173), its /api calls going to the server on 4600.
const SERVER = `http://127.0.0.1:${process.env.REEL_WEB_PORT ?? 4600}`;

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5180, strictPort: true, host: '127.0.0.1', proxy: { '/api': SERVER } },
  build: { outDir: 'dist' },
});
