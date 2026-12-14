import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // PORT kommt von der Vorschau der Claude-App; sonst der feste Standard-Port
  server: { port: Number(process.env.PORT) || 4317, strictPort: true, host: 'localhost' },
  preview: { port: 4317, strictPort: true, host: 'localhost' },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000, assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
