// Schneller Zwischenbau nur fuer Tests: baut den Code neu nach dist/, laesst die grossen Dateien aus public/ liegen (vorher einmal "npm run build").
// Vor dem Hochladen immer den richtigen Bau nehmen: npm run build
import { build } from 'vite';
await build({ logLevel: 'warn', build: { emptyOutDir: false, copyPublicDir: false, reportCompressedSize: false } });
// neue oder geaenderte Dateien aus public/ nachreichen (der volle Bau kopiert sonst alles, das dauert)
{ const fs = await import('node:fs'); const path = await import('node:path'); let n = 0;
  const go = (d) => { for (const e of fs.readdirSync(path.join('public', d), { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { go(f); continue; }
    const a = fs.statSync(path.join('public', f)); let b = null; try { b = fs.statSync(path.join('dist', f)); } catch { /* neu */ }
    if (!b || b.size !== a.size || b.mtimeMs < a.mtimeMs - 2000) { fs.mkdirSync(path.dirname(path.join('dist', f)), { recursive: true }); fs.copyFileSync(path.join('public', f), path.join('dist', f)); n++; } } };
  go('.'); console.log('nachgereicht:', n, 'Dateien'); }
console.log('Zwischenbau fertig');
