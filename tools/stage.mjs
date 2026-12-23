// Fuehrt Schritt-Dateien im Testspiel aus (Chrome mit Grafik) und klebt die Bilder zu einem Kontaktbogen zusammen.
//   node tools/stage.mjs <schritte.json> <bild.jpg> [stufe] [karte] [adresse]     schritte.json: [["code oder @datei.js", ms], ...]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process'; import sharp from 'sharp';
const [file, out, preset = 'low', map = 'hof', url = 'http://localhost:4318/'] = process.argv.slice(2);
const S = JSON.parse(fs.readFileSync(file, 'utf8')).map(([c, t, zeigen]) => [c.startsWith('@') ? fs.readFileSync(c.slice(1), 'utf8').replace(/^\s*\/\/.*$/gm, '') : c, t, zeigen]);
for (let i = 1; i <= S.length; i++) fs.rmSync(out.replace('.jpg', `_${i}.jpg`), { force: true });
const r = spawnSync('node', ['tools/bench_weak_pc.mjs', `${url}?map=${map}`, preset, out, '1100', '700', '--gpu'], { env: { ...process.env, SCHRITTE: JSON.stringify(S) }, encoding: 'utf8' });
console.log((r.stdout + r.stderr).slice(0, 12000));
const F = S.map((s, i) => (s[2] === 0 ? null : out.replace('.jpg', `_${i + 1}.jpg`))).filter((f) => f && fs.existsSync(f)), n = Math.min(3, F.length), w = 720, h = 420;
if (F.length) await sharp({ create: { width: n * w, height: Math.ceil(F.length / n) * h, channels: 3, background: '#000' } }).composite(await Promise.all(F.map(async (f, i) => ({ input: await sharp(f).resize(w, h, { fit: 'inside' }).toBuffer(), left: (i % n) * w, top: Math.floor(i / n) * h })))).jpeg({ quality: 88 }).toFile(out);
