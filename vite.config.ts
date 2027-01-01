import { defineConfig } from 'vite';

const basePath = process.env.VITE_BASE_PATH?.trim() || './';

export default defineConfig({
  base: basePath,
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
