import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const r = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1400,
    rollupOptions: { input: { main: r('./index.html'), admin: r('./admin.html') } },
  },
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': process.env.API_PROXY || 'http://localhost:4000', '/uploads': process.env.API_PROXY || 'http://localhost:4000' },
  },
});
