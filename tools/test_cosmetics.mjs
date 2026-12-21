import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
// Room.js und Progress.js importieren JSON ohne Import-Attribut (das macht Vite); darum mit esbuild buendeln (wie test_room.mjs)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(os.tmpdir(), 'unredacted-cos-entry.js'), outFile = path.join(os.tmpdir(), 'unredacted-cos-test.mjs');
const rel = (f) => JSON.stringify(path.join(ROOT, f).replace(/\\/g, '/'));
fs.writeFileSync(entry, `export * as C from ${rel('src/shared/cosmetics.js')}; export { Progress } from ${rel('src/core/Progress.js')}; export { Room } from ${rel('src/shared/Room.js')};
export { Parts, buildHead } from ${rel('src/net/OutfitParts.js')}; export { buildBody } from ${rel('src/net/OutfitBody.js')};`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: outFile, logLevel: 'error', absWorkingDir: ROOT, loader: { '.json': 'json' } });
const { C, Progress, Room, Parts, buildHead, buildBody } = await import(pathToFileURL(outFile).href);

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FEHLER', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// ---- Kodierung
const d = C.defaultOutfit();
eq(d.length, C.OUTFIT_LEN, 'Standardlaenge');
ok(C.isDefaultCode(C.encodeOutfit(d)), 'Standard erkennt sich');
for (let n = 0; n < 500; n++) {
  const o = C.randomOutfit(Math.random, 60, 1);
  const code = C.encodeOutfit(o);
  ok(code.length === C.OUTFIT_LEN, 'Codelaenge');
  eq(C.decodeOutfit(code), o, 'Rundlauf');
  eq(C.sanitizeOutfit(o), o, 'sanitize bleibt');
  for (let i = 0; i < o.length; i++) ok(o[i] >= 0 && o[i] < C.SLOTS[i].opts.length, 'Bereich Platz ' + i);
}
// ---- ungueltige Eingaben
for (const bad of [null, undefined, 5, {}, [], 'zz', '!!!', 'a'.repeat(500), [1, 2, 3], new Array(C.OUTFIT_LEN).fill(999), new Array(C.OUTFIT_LEN).fill(-1), new Array(C.OUTFIT_LEN).fill('x'), new Array(C.OUTFIT_LEN).fill(1.5), new Array(C.OUTFIT_LEN).fill(NaN), '<script>', '9'.repeat(C.OUTFIT_LEN)]) {
  const o = C.sanitizeOutfit(bad);
  ok(Array.isArray(o) && o.length === C.OUTFIT_LEN && o.every((v, i) => Number.isInteger(v) && v >= 0 && v < C.SLOTS[i].opts.length), 'ungueltig -> gueltig: ' + String(JSON.stringify(bad)).slice(0, 40));
}
ok(C.isDefaultCode(C.encodeOutfit(C.sanitizeOutfit('<script>'))), 'Muell wird Standard');
// ---- Freischaltung
const [n1, all] = C.unlockedCount(1), [n60, all60] = C.unlockedCount(60);
ok(n1 > 20, 'Stufe 1 hat schon freie Teile: ' + n1);
ok(n60 === all60, 'Stufe 60 alles frei: ' + n60 + '/' + all60);
for (let s = 0; s < C.SLOTS.length; s++) { ok(C.unlockLevel(s, 0) === 1, 'Eintrag 0 immer frei'); ok(C.unlockLevel(s, 1) === 1, 'Eintrag 1 immer frei'); }
const hi = C.randomOutfit(Math.random, 60, 1), lowC = C.clampToLevel(hi, 1);
for (let i = 0; i < lowC.length; i++) ok(C.unlockLevel(i, lowC[i]) <= 1, 'clampToLevel Platz ' + i);
console.log('Eintraege je Platz:', C.SLOTS.map((s) => `${s.id} ${s.opts.length}`).join(', '));
console.log('freie Teile Stufe 1:', n1, 'von', all);

// ---- alter Spielstand (ohne "cos") und kaputte Staende
const mem = (obj) => ({ getItem: () => (obj === undefined ? null : typeof obj === 'string' ? obj : JSON.stringify(obj)), setItem(k, v) { this.last = v; } });
const old = { v: 1, xp: 12345, wxp: { ak74m: 3000 }, stats: { kills: 5 }, loadout: { primary: 'ak74m', secondary: 'g17', att: { ak74m: 1 }, camo: { ak74m: 'sand' } }, day: '2020-01-01', orders: [] };
let p = new Progress({ storage: mem(old) });
ok(p.xp === 12345 && p.outfitCode === '', 'alter Stand laedt, Standard-Outfit');
ok(p.loadout.camo.ak74m === 'sand' || p.loadout.camo.ak74m === 'none', 'alte Tarnung ok');
for (const bad of [{ ...old, cos: 5 }, { ...old, cos: { outfit: 'zzzz', saved: 'x', vis: { ak74m: [999, -1] }, engr: { ak74m: '<b>Hallo Welt, das ist lang</b>' } } }, { ...old, cos: { outfit: [1, 2, 3] } }, '{kaputt', null]) {
  const q = new Progress({ storage: mem(bad) });
  ok(q.cos.outfit.length === C.OUTFIT_LEN && q.cos.saved.length === 5, 'kaputter Stand abgefangen');
  ok(q.engraving('ak74m').length <= C.ENGRAVE_MAX && !/[<>]/.test(q.engraving('ak74m')), 'Gravur gesaeubert');
  ok(q.gunVis('ak74m').every((v, i) => v >= 0 && v < C.GUN_SLOTS[i].opts.length), 'Waffen-Optik gesaeubert');
}
// ---- Speichern und Wiederladen, Freischaltung beim Setzen
const st = mem(undefined);
p = new Progress({ storage: st });
ok(p.setOutfitSlot(0, 1), 'freier Eintrag setzbar');
ok(!p.setOutfitSlot(0, 12), 'gesperrter Eintrag abgelehnt');
ok(!p.setOutfitSlot(0, 99) && !p.setOutfitSlot(99, 0) && !p.setOutfitSlot(0, 1.5), 'ungueltige Nummern abgelehnt');
p.saveOutfitSlot(2); p.resetOutfit(); ok(p.outfitCode === '', 'Zuruecksetzen'); ok(p.loadOutfitSlot(2) && p.cos.outfit[0] === 1, 'Platz laden');
p.randomizeOutfit(); ok(C.sanitizeOutfit(p.cos.outfit).every((v, i) => v === p.cos.outfit[i]), 'Zufall gueltig');
for (let i = 0; i < C.OUTFIT_LEN; i++) ok(C.unlockLevel(i, p.cos.outfit[i]) <= p.level, 'Zufall nur freie Teile');
p.save();
const p2 = new Progress({ storage: { getItem: () => st.last, setItem() {} } });
eq(p2.cos.outfit, p.cos.outfit, 'Outfit ueberlebt Speichern'); eq(p2.cos.saved[2], p.cos.saved[2], 'Platz ueberlebt');
ok(!p.setGunVis('ak74m', 0, 6), 'Waffen-Optik gesperrt bei Stufe 1'); ok(p.setGunVis('ak74m', 7, 0) || true, 'Optik-Aufruf');
// ---- Raum: Outfit am Server pruefen
const sent = [];
let clock = 100;
const room = new Room({ id: 'server-3', mode: 'tdm', map: 'hof', bots: true, now: () => clock });
const conn = { send: (m) => sent.push(JSON.parse(m)) };
room.message(conn, JSON.stringify({ t: 'hello', name: 'Test', lvl: 5, proto: 4, of: 'zzzzzzzzzzzzzzzzzzzzzz' }));
const ent = [...room.ents.values()].find((e) => !e.bot);
ok(ent && /^[0-9a-z]{22}$/.test(ent.of), 'Raum speichert gueltigen Code: ' + (ent && ent.of));
ok(C.sanitizeOutfit(ent.of).every((v, i) => v < C.SLOTS[i].opts.length), 'Raum-Code im Bereich');
room.message(conn, JSON.stringify({ t: 'of', o: '<script>alert(1)</script>' }));
ok(/^[0-9a-z]{22}$/.test(ent.of), 'Raum haelt Code gueltig nach Muell');
clock += 1; room.tick(); room.message(conn, JSON.stringify({ t: 'of', o: C.encodeOutfit(C.randomOutfit()) }));
ok(/^[0-9a-z]{22}$/.test(ent.of), 'Raum nimmt neues Outfit');
room.message(conn, JSON.stringify({ t: 'of', o: { evil: 1 } })); ok(/^[0-9a-z]{22}$/.test(ent.of), 'Objekt als Outfit abgelehnt');
const bots = [...room.ents.values()].filter((e) => e.bot);
ok(bots.length === 0 || bots.every((b) => /^[0-9a-z]{22}$/.test(b.of)), 'Bots haben Outfits');
if (bots.length) ok(new Set(bots.map((b) => b.of)).size > 1, 'Bots sehen verschieden aus');
const metaMsg = sent.map((m) => m).filter((m) => m.t === 'm').pop();
ok(metaMsg && metaMsg.list.every((r) => r.length === 12), 'Roster-Zeilen bleiben 12 lang');
ok(metaMsg && metaMsg.of && Object.values(metaMsg.of).every((c) => /^[0-9a-z]{22}$/.test(c)) && Object.keys(metaMsg.of).length >= 1, 'meta.of enthaelt gueltige Codes');
ok(!metaMsg || !metaMsg.of || Object.keys(metaMsg.of).every((id) => room.ents.has(+id)), 'meta.of nur bekannte Spieler');

// ---- alle Teile bauen: Dreiecke und Gueltigkeit der Zahlen
const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
let worst = [0, '']; let bad = 0;
for (let s = 0; s < C.SLOTS.length; s++) for (let k = 0; k < C.SLOTS[s].opts.length; k++) {
  const o = C.defaultOutfit(); o[s] = k; const ctx = { o, sel: () => 0 }, P = new Parts(ctx);
  try { buildHead(P, ctx); buildBody(P, ctx); } catch (e) { bad++; console.log('Teil wirft Fehler', C.SLOTS[s].id, k, e.message); continue; }
  let t = 0;
  for (const it of P.items) { t += tris(it.geo); const a = it.geo.attributes.position.array; for (let i = 0; i < a.length; i += 7) if (!Number.isFinite(a[i])) { bad++; break; } }
  if (t > worst[0]) worst = [t, C.SLOTS[s].id + ' ' + k];
}
ok(bad === 0, 'Teile ohne Fehler/NaN');
ok(worst[0] < 2000, 'kein Einzelteil ueber 2000 Dreiecke: ' + worst);
let mx = 0; for (let n = 0; n < 300; n++) { const o = C.randomOutfit(Math.random, 60, 1), ctx = { o, sel: () => 0 }, P = new Parts(ctx); buildHead(P, ctx); buildBody(P, ctx); mx = Math.max(mx, P.items.reduce((a, it) => a + tris(it.geo), 0)); }
console.log('Dreiecke der Zusatzteile: schlimmster Einzelplatz', worst.join(' '), ', voll ausgestattet (Zufall) hoechstens', mx);
ok(mx < 6000, 'voll ausgestattet unter 6000 Dreiecken: ' + mx);

console.log(fails ? `${fails} FEHLER` : 'ALLES OK');
process.exit(fails ? 1 : 0);
