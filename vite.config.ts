import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Puts a packed copy (.br) beside every script and style. Our server sends that one, a third of the size, and packs nothing itself. */
const packed: Plugin = {
  name: 'packed',
  apply: 'build',
  closeBundle() {
    for (const name of readdirSync('web/dist', { recursive: true }) as string[]) {
      const file = join('web/dist', name);
      if (/\.(js|css|html)$/.test(name) && statSync(file).size > 1400) writeFileSync(file + '.br', brotliCompressSync(readFileSync(file)));
    }
  },
};

// The web app lives in web/ and builds to web/dist, which the Node server serves.
// In development, API calls are proxied to the server on port 8080.
export default defineConfig({
  root: 'web',
  plugins: [react(), packed],
  // Without this, Vite walks up the disk and may load some other project's PostCSS config.
  css: { postcss: {} },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080', '/health': 'http://localhost:8080' } },
});
