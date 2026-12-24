import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app lives in web/ and builds to web/dist, which the Node server serves.
// In development, API calls are proxied to the server on port 8080.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  // Without this, Vite walks up the disk and may load some other project's PostCSS config.
  css: { postcss: {} },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080', '/health': 'http://localhost:8080' } },
});
