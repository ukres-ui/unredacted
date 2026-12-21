import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Nur beim Entwickeln: Testbilder aus dem Spiel speichern (POST /__shot?name=x, Inhalt = JPEG-Daten-URL)
const shots = {
  name: 'unredacted-shots',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'shot').replace(/[^a-z0-9_-]/gi, '');
        const dir = path.resolve('SourceArt/_tmp/shots');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name + '.jpg'), Buffer.from(body.split(',')[1] || '', 'base64'));
        res.end('ok');
      });
    });
    // Binaerdaten speichern (Licht-Backen: Geometrie + Lampen aus dem laufenden Spiel nach SourceArt/_tmp/bake)
    server.middlewares.use('/__save', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'out.bin').replace(/[^a-z0-9_.-]/gi, '');
        const dir = path.resolve('SourceArt/_tmp/bake');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name), Buffer.concat(chunks));
        res.end('ok');
      });
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [shots],
  // PORT kommt von der Vorschau der Claude-App; sonst der feste Standard-Port
  server: { port: Number(process.env.PORT) || 4317, strictPort: true, host: 'localhost', hmr: process.env.NOHMR ? false : undefined },
  preview: { port: 4317, strictPort: true, host: 'localhost' },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000, assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
