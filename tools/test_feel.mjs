// Test fuer das Bewegungs- und Schussgefuehl OHNE Browser: node tools/test_feel.mjs   (unter einer Minute)
// Nimmt die echte Player.js (mit Rapier-Welt und echtem Mover) und spielt Tastenfolgen mit 20, 60 und 144 Bildern je Sekunde ab.
// Gemessen wird: Anlaufzeit, Bremszeit, Richtungswechsel, Rutschweite und -dauer, Sprunghoehe und -zeit, Schwung beim Rutsch-Sprung,
// Abklingzeit des Rutschens. Dann: gleiche Werte bei allen Bildraten? Und: der Server (Room.js) setzt den Weg nicht zurueck.
// Danach (Waffen): Schussfolge und Rueckstoss-Muster der Firearm.js bei den drei Bildraten, Zeiten bis zum Ausschalten.
import * as THREE from 'three';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { Physics } from '../src/core/Physics.js';
import { Input } from '../src/core/Input.js';
import { Player } from '../src/player/Player.js';
import M from '../src/data/movement.json' with { type: 'json' };
import WD from '../src/data/weapons.json' with { type: 'json' };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.now();
let bad = 0;
const ok = (name, c, info = '') => { if (!c) bad++; console.log((c ? 'ok     ' : 'FEHLER ') + name + (info ? '   ' + info : '')); };
const f2 = (v) => (+v).toFixed(2);

// ---------------------------------------------------------------- Welt und Spieler
const physics = new Physics();
await physics.init();
// Boden und eine Rampe (fuer "bergab rutschen"), Bodenoberkante y = 0
physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });

const noop = () => {};
const audioStub = new Proxy({ log: [] }, { get: (t, k) => (k === 'play' ? (n) => { t.log.push(n); return null; } : noop) });
function makeGame() {
  const input = Object.create(Input.prototype);
  input.down = new Set(); input.pressed = new Set(); input.released = new Set();
  input.mouse = { dx: 0, dy: 0, left: false, right: false };
  const settings = { get: (k) => ({ sensitivity: 1, invertY: false, freeAim: false, adsSensitivity: 1 })[k] };
  const game = {
    engine: { camera: new THREE.PerspectiveCamera(68, 16 / 9, 0.01, 500), fovMult: 1, bodycam: { u: { uDamage: { value: 0 }, uLow: { value: 0 }, uPulse: { value: 0 } }, updateBlood: noop } },
    physics, input, audio: audioStub, settings, net: null, ai: null, medical: null, body: null, weapons: null,
    level: { spawn: { pos: new THREE.Vector3(0, 0, 0), yaw: 0 }, isIndoor: () => false, onGlass: () => false },
    fx: { dust: { emit: noop } },
  };
  return game;
}
let game, player;
function fresh(start = [0, 0, 0]) {
  game = makeGame();
  player = new Player(game);
  player.init();
  player.yaw = 0;                 // Blick nach -z: vorwaerts = -z
  player.feet.set(start[0], start[1], start[2]); player.prevFeet.copy(player.feet); player.renderFeet.copy(player.feet);
  player.body.setTranslation(player.center(), true);
  physics.acc = 0;
}

// Tastenskript: [Zeit s, 'down'|'up', Code]. Alle Zeiten sind Vielfache von 1/20, 1/60 und 1/144 s (0,5 s), dann sind die Bedingungen
// bei allen Bildraten gleich. Gemessen wird in den festen Schritten (so wie das Spiel rechnet).
function run(script, seconds, fps, onStep, start) {
  fresh(start);
  const ev = script.map((e) => ({ ...e })).sort((a, b) => a.t - b.t);
  let t = 0, ei = 0, fixedT = 0;
  const wrapFixed = player.fixed.bind(player);
  player.fixed = (h) => { wrapFixed(h); fixedT += h; if (onStep) onStep(fixedT, player); };
  const dt = 1 / fps, frames = Math.round(seconds * fps);
  for (let f = 0; f < frames; f++) {
    // Ereignisse, die in diesem Bild faellig sind (t ist die Bildzeit)
    while (ei < ev.length && ev[ei].t <= t + 1e-9) {
      const e = ev[ei++];
      if (e.k === 'down') { if (!game.input.down.has(e.c)) game.input.pressed.add(e.c); game.input.down.add(e.c); }
      else { game.input.down.delete(e.c); game.input.released.add(e.c); }
    }
    player.readInput();
    const alpha = physics.step(dt, (h) => player.fixed(h));
    player.update(Math.min(0.05, dt), alpha);
    game.input.pressed.clear(); game.input.released.clear();
    t += dt;
  }
  return player;
}
const D = (t, c) => ({ t, k: 'down', c }), U = (t, c) => ({ t, k: 'up', c });
const W = 'KeyW', A = 'KeyA', S_ = 'KeyD', SH = 'ShiftLeft', CT = 'ControlLeft', SP = 'Space';
const FPS = [20, 25, 60, 144];     // 25: Philipp spielt teils mit nur 25 Bildern je Sekunde
const spd = (p) => Math.hypot(p.vel.x, p.vel.z);

// ---------------------------------------------------------------- 1. Anlaufen, Bremsen, Richtungswechsel
console.log('--- Anlaufen und Bremsen');
const acc = {};
for (const fps of FPS) {
  let tStart = 0.5, t95 = null, tStop = null, tRev = null, tSprint95 = null;
  // Gehen: W ab 0,5 s, loslassen bei 1,5 s
  run([D(0.5, W), U(1.5, W)], 2.5, fps, (t, p) => {
    if (t >= 0.5 && t95 === null && spd(p) >= 0.95 * M.walkSpeed) t95 = t - 0.5;
    if (t >= 1.5 && tStop === null && spd(p) < 0.05) tStop = t - 1.5;
  });
  // Sprint: W + Shift ab 0,5 s, loslassen bei 2 s
  let tStopS = null;
  run([D(0.5, W), D(0.5, SH), U(2, W), U(2, SH)], 3, fps, (t, p) => {
    if (t >= 0.5 && tSprint95 === null && spd(p) >= 0.95 * M.sprintSpeed) tSprint95 = t - 0.5;
    if (t >= 2 && tStopS === null && spd(p) < 0.05) tStopS = t - 2;
  });
  // Richtungswechsel: nach rechts (D) laufen, bei 1,5 s auf links (A): Zeit bis Gegenrichtung >= 90 % Tempo
  run([D(0.5, S_), U(1.5, S_), D(1.5, A)], 2.8, fps, (t, p) => {
    if (t >= 1.5 && tRev === null && p.vel.x <= -0.9 * M.walkSpeed * M.strafeMult) tRev = t - 1.5;
  });
  acc[fps] = { t95, tStop, tSprint95, tStopS, tRev };
  console.log(`  ${String(fps).padStart(3)} fps: Gehen 95 % nach ${f2(t95)} s, Stopp ${f2(tStop)} s, Sprint 95 % nach ${f2(tSprint95)} s, Sprint-Stopp ${f2(tStopS)} s, Umkehr ${f2(tRev)} s`);
}
ok('Anlaufen Gehen in 0,08 bis 0,16 s', acc[60].t95 >= 0.08 && acc[60].t95 <= 0.16, f2(acc[60].t95));
ok('Anlaufen Sprint in 0,1 bis 0,2 s', acc[60].tSprint95 >= 0.1 && acc[60].tSprint95 <= 0.2, f2(acc[60].tSprint95));
ok('Bremsen aus dem Gehen in unter 0,15 s', acc[60].tStop <= 0.15, f2(acc[60].tStop));
ok('Bremsen aus dem Sprint in unter 0,2 s', acc[60].tStopS <= 0.2, f2(acc[60].tStopS));
ok('Richtungswechsel (Umkehr) unter 0,2 s', acc[60].tRev <= 0.2, f2(acc[60].tRev));
const same = (key, tol) => FPS.every((f) => Math.abs(acc[f][key] - acc[60][key]) <= tol);   // 25 fps: Tastendruck bei 0,5 s faellt auf ein Bild bei 0,52 s: bis zu ein Bild Messfehler
ok('Anlaufzeit bei 20/25/60/144 Bildern gleich (+-0,045 s, ein Bild Messfehler)', same('t95', 0.045) && same('tSprint95', 0.045) && same('tStop', 0.045) && same('tStopS', 0.045) && same('tRev', 0.045), JSON.stringify(acc));

// ---------------------------------------------------------------- 2. Rutschen
console.log('--- Rutschen (Strg im Sprint)');
const sl = {};
for (const fps of FPS) {
  let st = null, en = null, peak = 0, slideDist = 0, startPos = null, ended = null, endSpeed = 0, crouchedAfter = null, minEye = 9;
  let cdSlide = false, wasSliding = false;
  // Sprint ab 0,5 s, Strg bei 2 s (Sprint steht), Strg wieder loslassen bei 3,5 s; zweiter Druck bei 4 s (Abklingzeit pruefen: kurz nach dem Ende)
  run([D(0.5, W), D(0.5, SH), D(2, CT), U(3.5, CT), D(3.6, CT)], 5, fps, (t, p) => {
    if (p.sliding && !wasSliding) { wasSliding = true; if (st === null) { st = t; startPos = p.feet.clone(); } else cdSlide = true; }
    if (p.sliding) { peak = Math.max(peak, spd(p)); minEye = Math.min(minEye, p.eyeH); }
    if (!p.sliding && wasSliding && ended === null && st !== null) { ended = t; endSpeed = spd(p); slideDist = p.feet.distanceTo(startPos); crouchedAfter = p.stance; }
    if (!p.sliding) wasSliding = wasSliding && false;
  });
  sl[fps] = { dur: ended === null ? NaN : ended - st, dist: slideDist, peak, endSpeed, st, cdSlide };
  console.log(`  ${String(fps).padStart(3)} fps: Rutschen ${f2(sl[fps].dur)} s, Weite ${f2(slideDist)} m, Spitze ${f2(peak)} m/s, Ende ${f2(endSpeed)} m/s, Strg bei ${st}`);
}
ok('Rutschen startet', sl[60].st !== null && isFinite(sl[60].dur));
ok('Rutschdauer 0,6 bis 1,0 s', sl[60].dur >= 0.6 && sl[60].dur <= 1.0, f2(sl[60].dur));
ok('Spitzentempo = Sprint + Schub (>= 8,5 m/s)', sl[60].peak >= 8.5, f2(sl[60].peak));
ok('Rutschweite 4 bis 8 m', sl[60].dist >= 4 && sl[60].dist <= 8, f2(sl[60].dist));
ok('Rutschweite bei 20/60/144 Bildern gleich (+-0,25 m)', FPS.every((f) => Math.abs(sl[f].dist - sl[60].dist) < 0.25) && FPS.every((f) => Math.abs(sl[f].dur - sl[60].dur) < 0.05), JSON.stringify(sl));
{
  // Strg im Stand und Gehen: nur ducken, kein Rutschen
  let slid = false, crouched = false;
  run([D(0.5, W), D(1.5, CT)], 2.5, 60, (t, p) => { if (p.sliding) slid = true; if (p.stance === 'crouch') crouched = true; });
  ok('Strg beim Gehen: duckt, rutscht nicht', !slid && crouched);
  slid = false; crouched = false;
  run([D(0.5, CT)], 1.5, 60, (t, p) => { if (p.sliding) slid = true; if (p.stance === 'crouch') crouched = true; });
  ok('Strg im Stand: duckt', !slid && crouched);
}
{
  // Abklingzeit direkt: Rutschen, Strg loslassen und sofort wieder druecken (Sprint bleibt)
  let starts = 0, was = false;
  run([D(0.5, W), D(0.5, SH), D(2, CT), U(2.5, CT), D(2.6, CT)], 3.5, 60, (t, p) => { if (p.sliding && !was) starts++; was = !!p.sliding; });
  ok('Abklingzeit: zweiter Druck gleich nach dem Ende rutscht nicht', starts === 1, 'Starts ' + starts);
  starts = 0; was = false;
  run([D(0.5, W), D(0.5, SH), D(2, CT), U(2.5, CT), D(4, CT)], 5, 60, (t, p) => { if (p.sliding && !was) starts++; was = !!p.sliding; });
  ok('nach der Abklingzeit rutscht es wieder', starts === 2, 'Starts ' + starts);
}
{
  // Schiessen/Zielen im Rutschen: der Spieler rutscht unabhaengig (kein Abbruch durch aiming/fireHold)
  let st = false, ended = 0;
  const p = run([D(0.5, W), D(0.5, SH), D(2, CT)], 3.2, 60, (t, pl) => { pl.aiming = t > 2; pl.fireHold = t > 2 ? 0.3 : 0; if (pl.sliding) st = true; else if (st && !ended) ended = t; });
  ok('Rutschen laeuft weiter mit Zielen und Schiessen', st && ended - 2 > 0.6, 'Ende ' + f2(ended - 2));
}

// ---------------------------------------------------------------- 3. Sprung
console.log('--- Sprung');
const jp = {};
for (const fps of FPS) {
  let maxY = 0, tUp = null, tLand = null, fell = false, tJump = 0.5;
  run([D(tJump, SP), U(tJump + 0.1, SP)], 2, fps, (t, p) => {
    maxY = Math.max(maxY, p.feet.y);
    if (p.feet.y > 0.02 && tUp === null && t > tJump) tUp = t;
    if (tUp !== null && p.vel.y < 0) fell = true;
    if (tUp !== null && tLand === null && p.grounded && t > tUp + 0.1) tLand = t;
  });
  jp[fps] = { maxY, air: tLand - tUp };
  console.log(`  ${String(fps).padStart(3)} fps: Hoehe ${f2(maxY)} m, Flugzeit ${f2(tLand - tUp)} s`);
}
ok('Sprunghoehe 0,75 bis 0,95 m', jp[60].maxY >= 0.75 && jp[60].maxY <= 0.95, f2(jp[60].maxY));
ok('Flugzeit kurz (0,4 bis 0,65 s)', jp[60].air >= 0.4 && jp[60].air <= 0.65, f2(jp[60].air));
ok('Sprung bei 20/60/144 Bildern gleich (+-0,03 m, +-0,05 s)', FPS.every((f) => Math.abs(jp[f].maxY - jp[60].maxY) < 0.03 && Math.abs(jp[f].air - jp[60].air) < 0.05), JSON.stringify(jp));
{
  // Nachlauf an Kanten (coyote): von einer 2 m hohen Plattform laufen; 0,07 s nach dem Verlassen springen klappt, 0,17 s danach nicht
  physics.addStaticBox({ x: 30, y: 1, z: 8 }, { x: 4, y: 1, z: 12 });      // Plattform x 26..34, z -4..20, Oberkante y = 2
  const start = [30, 2, 0];
  let tEdge = null;
  run([D(0.5, W)], 3, 60, (t, p) => { if (tEdge === null && t > 0.6 && !p.grounded) tEdge = t; }, start);
  const tryLate = (late) => { let jumped = false; run([D(0.5, W), D(tEdge + late, SP), U(tEdge + late + 0.1, SP)], 3, 60, (t, p) => { if (t > tEdge && p.vel.y > 2) jumped = true; }, start); return jumped; };
  const early = tryLate(0.07), lateJ = tryLate(0.17);
  ok('Nachlauf an der Kante: Sprung 0,07 s nach dem Verlassen klappt', early);
  ok('Nachlauf ist kurz: Sprung 0,17 s danach klappt nicht', !lateJ);
}
{
  // Ueberklettern: 1 m hohe Mauer (dick 0,8 m); Weg soll ruckfrei sein (kleine Spruenge der Geschwindigkeit) und oben/dahinter enden
  physics.addStaticBox({ x: -30, y: 0.5, z: -8 }, { x: 4, y: 0.5, z: 0.4 });
  const pts = []; let did = false, endY = null, endG = null;
  run([D(0.5, W), D(2.1, SP), U(2.25, SP)], 4, 60, (t, p) => { if (p.mantle) { did = true; pts.push(p.feet.clone()); } else if (did && endY === null) { endY = p.feet.y; endG = p.grounded; } }, [-30, 0, 0]);
  let maxStep = 0, maxJerk = 0;
  for (let i = 1; i < pts.length; i++) maxStep = Math.max(maxStep, pts[i].distanceTo(pts[i - 1]) * 60);
  for (let i = 2; i < pts.length; i++) { const a = pts[i].clone().sub(pts[i - 1]), b = pts[i - 1].clone().sub(pts[i - 2]); maxJerk = Math.max(maxJerk, a.sub(b).length() * 3600); }
  console.log(`  Ueberklettern: ${pts.length} Schritte (${f2(pts.length / 60)} s), hoechstes Tempo ${f2(maxStep)} m/s, groesster Ruck ${f2(maxJerk)} m/s2`);
  ok('Ueberklettern klappt und endet oben oder dahinter', did && endY !== null && endY >= -0.01, `Ende y ${endY && f2(endY)}`);
  ok('Ueberklettern dauert 0,3 bis 0,6 s', pts.length / 60 >= 0.3 && pts.length / 60 <= 0.6, f2(pts.length / 60));
  ok('Ueberklettern weich: Tempo unter 7,5 m/s, kein harter Ruck (< 80 m/s2)', maxStep < 7.5 && maxJerk < 80, `${f2(maxStep)} m/s, ${f2(maxJerk)} m/s2`);
}
{
  // Vorgemerkter Sprung: kurz vor der Landung druecken -> springt beim Aufkommen; Landeverlust entfaellt
  let jumps = 0, wasAir = false, secondTakeoff = null, tLand = null;
  run([D(0.5, SP), U(0.55, SP), D(0.5 + 0.5, SP), U(1.05, SP)], 2.2, 60, (t, p) => {
    if (!p.grounded && !wasAir) { jumps++; if (jumps === 2) secondTakeoff = t; }
    if (p.grounded && wasAir && tLand === null) tLand = t;
    wasAir = !p.grounded;
  });
  // erster Sprung dauert ca. 0,5 s: Druck bei 1,0 s liegt nahe der Landung (ca. 0,5+0,5=1,0)
  ok('Vorgemerkter Sprung: zweiter Sprung folgt direkt der Landung', jumps === 2 && secondTakeoff - tLand < 0.1, `Spruenge ${jumps}, Start ${secondTakeoff && f2(secondTakeoff - tLand)} s nach Landung`);
}

// ---------------------------------------------------------------- 4. Rutsch-Sprung (Schwung)
console.log('--- Rutsch-Sprung');
{
  let vJump = 0, vAir = 0, vLand = 0, was = true;
  run([D(0.5, W), D(0.5, SH), D(2, CT), D(2.1, SP), U(2.2, SP)], 4.5, 60, (t, p) => {
    if (t > 2.1 && vJump === 0 && !p.grounded) vJump = spd(p);
    if (t > 2.1 && !p.grounded) vAir = Math.max(vAir, spd(p));
    if (t > 2.2 && p.grounded && vLand === 0) vLand = spd(p);
  });
  ok('Sprung aus dem Rutschen nimmt Schwung mit (>= 8 m/s in der Luft)', vJump >= 8, f2(vJump) + ' m/s');
  ok('Schwung bleibt unter der Server-Grenze (< 10 m/s)', vAir < 10, f2(vAir) + ' m/s');
  console.log(`  Luft-Tempo ${f2(vAir)} m/s, nach Landung ${f2(vLand)} m/s`);
}

// ---------------------------------------------------------------- 4b. Blick folgt exakt der Maus (auch im Sprint, Rutschen, Sprung)
console.log('--- Blick und Maus');
for (const fps of FPS) {
  let yawSum = 0, pitchSum = 0, maxDev = 0, rollMax = 0, n = 0, bobX = 0;
  const E = new THREE.Euler(0, 0, 0, 'YXZ');
  fresh();
  const ev = [D(0.5, W), D(0.5, SH), D(2, CT), D(2.5, SP), U(2.6, SP)];
  let t = 0, ei = 0; const dt = 1 / fps;
  const px = 3;                                     // 3 Mauseinheiten je 1/60 s, gleichmaessig auf die Bilder verteilt
  const y0 = player.yaw, p0 = player.pitch;
  for (let f = 0; f < Math.round(4 * fps); f++) {
    while (ei < ev.length && ev[ei].t <= t + 1e-9) { const e = ev[ei++]; if (e.k === 'down') { if (!game.input.down.has(e.c)) game.input.pressed.add(e.c); game.input.down.add(e.c); } else { game.input.down.delete(e.c); } }
    const dx = px * 60 / fps, dy = (Math.sin(t * 3) * 2) * 60 / fps;
    // Effekte, die den Blick stoeren koennten, laufend anschalten: Schuss-Rueckstoss, Stoss, Erschuetterung, Nachladeblick
    if (f % Math.max(1, Math.round(fps / 10)) === 0) { player.addRecoil(0, 0, 8); player.addPunch(6, 6, 6); player.addShake(1.4); }
    player.reloadLook = 1;
    player.look(dx, dy); yawSum += dx; pitchSum += dy;
    player.readInput();
    const alpha = physics.step(dt, (h) => player.fixed(h));
    player.update(Math.min(0.05, dt), alpha);
    E.setFromQuaternion(game.engine.camera.quaternion, 'YXZ');
    const dy2 = Math.abs(E.y - (player.yaw + player.recoilYaw)), dx2 = Math.abs(E.x - (player.pitch + player.recoilPitch));
    maxDev = Math.max(maxDev, dy2, dx2); rollMax = Math.max(rollMax, Math.abs(E.z));
    bobX = Math.max(bobX, Math.abs(player.bob.x));
    game.input.pressed.clear(); t += dt; n++;
  }
  const wantYaw = y0 - yawSum * 0.0021, wantPitch = Math.max(-86 * Math.PI / 180, Math.min(86 * Math.PI / 180, p0 - pitchSum * 0.0021));
  console.log(`  ${String(fps).padStart(3)} fps: Seitenwippen ${(bobX * 1000).toFixed(2)} mm, Yaw-Fehler ${Math.abs(player.yaw - wantYaw).toExponential(1)} rad, Kamera-Abweichung von Yaw/Pitch ${maxDev.toExponential(1)} rad, groesste Kamera-Rollung ${(rollMax * 57.3).toFixed(1)} Grad`);
  ok('Blick bei ' + fps + ' fps: Drehung = Maus mal Empfindlichkeit (+-1e-6 rad)', Math.abs(player.yaw - wantYaw) < 1e-6 && Math.abs(player.pitch - wantPitch) < 1e-6);
  ok('Blick bei ' + fps + ' fps: Kamera = Maus + Rueckstoss, Stoss/Zittern/Nachladeblick hoechstens 0,35 Grad', maxDev * 57.3 <= 0.36, (maxDev * 57.3).toFixed(3) + ' Grad');
  ok('Kamera-Rollung (Sprint, Rutschen, Sprung, Stoesse) hoechstens 0,3 Grad', rollMax * 57.3 <= 0.31, (rollMax * 57.3).toFixed(3) + ' Grad');
  ok('seitliches Kamerawippen fast null (< 1 mm)', bobX < 0.001, (bobX * 1000).toFixed(2) + ' mm');
}

// ---------------------------------------------------------------- 5. Server prueft den Weg: kein Zuruecksetzen
console.log('--- Server (Room.js)');
{
  const entry = path.join(os.tmpdir(), 'unredacted-feel-room-entry.js'), out = path.join(os.tmpdir(), 'unredacted-feel-room.mjs');
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/shared/Room.js').replace(/\\/g, '/'))};\n`);
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
  const { Room, PROTOCOL } = await import(pathToFileURL(out).href + '?' + Date.now());
  // Weg des Spielers mit 60 fps aufzeichnen: Sprint -> Rutschen -> Rutsch-Sprung -> Landung -> Sprint
  const path20 = [];
  let next = 0;
  run([D(0.5, W), D(0.5, SH), D(2, CT), D(2.6, SP), U(2.7, SP), U(2.7, CT), D(4.5, CT), U(5, CT), D(6, SP), U(6.1, SP)], 8, 60, (t, p) => {
    if (t >= next) { path20.push([t, p.feet.x, p.feet.y, p.feet.z, p.sliding ? 1 : 0]); next += 0.05; }
  });
  const total = Math.hypot(path20.at(-1)[1] - path20[0][1], path20.at(-1)[3] - path20[0][3]);
  let clock = 1000;
  const room = new Room({ id: 'feel', mode: 'tdm', map: 'hof', bots: false, now: () => clock });
  const conn = { send: () => {} };
  room.message(conn, JSON.stringify({ t: 'hello', name: 'Test', lvl: 5, proto: PROTOCOL }));
  const ent = room.conns.get(conn);
  for (let i = 0; i < 160 && !ent.alive; i++) { clock += 0.05; room.tick(); }
  const sp = ent.sp; const oy = ent.pos[1];
  // Start im Raum: Weg an den Anfang der Karte schieben (x von -14), z in der Mitte
  const OX = 0 - path20[0][1], OZ = 25.4 - path20[0][3];   // Spieler laeuft nach -z, die Karte ist dort 53 m lang
  ent.pos = [path20[0][1] + OX, oy, path20[0][3] + OZ]; ent.hist = []; ent.lastStT = null;
  let maxStep = 0, maxV = 0, last = null;
  for (const [t, x, y, z, s] of path20) {
    clock += 0.05; room.tick();
    room.message(conn, JSON.stringify({ t: 'st', sp, p: [x + OX, oy + y, z + OZ].map((v) => +v.toFixed(3)), y: 0, pi: 0, s: s ? 1 : 0, l: 0, w: ent.w, f: 0 }));
    if (last) { maxV = Math.max(maxV, Math.hypot(x - last[1], z - last[3]) / 0.05); }
    last = [t, x, y, z];
  }
  const f = path20.at(-1);
  const err = Math.hypot(ent.pos[0] - (f[1] + OX), ent.pos[2] - (f[3] + OZ));
  console.log(`  Weg ${f2(total)} m, Spitzentempo ${f2(maxV)} m/s, Tempo-Bremsungen ${ent.speedFlags}, Abweichung am Ende ${f2(err)} m`);
  ok('Server: Rutschen, Rutsch-Sprung und Sprint werden nie gebremst (0 Tempo-Flags)', ent.speedFlags === 0, ent.speedFlags + 'x');
  ok('Server: Position stimmt am Ende (< 0,1 m)', err < 0.1, f2(err));
  ok('Server: Spieler lebt', ent.alive);
  // Schummeln bleibt zu: 14 m/s dauerhaft wird gebremst
  let x = ent.pos[0], flagsBefore = ent.speedFlags;
  for (let i = 0; i < 100; i++) {
    x += 14 * 0.05; clock += 0.05; room.tick();
    room.message(conn, JSON.stringify({ t: 'st', sp, p: [Math.min(x, 25), oy, ent.pos[2]], y: 0, pi: 0, s: 0, l: 0, w: ent.w, f: 0 }));
    if (x > 25) { x = -20; ent.pos[0] = -20; }
  }
  ok('Server: dauerhaftes Tempo 14 m/s wird weiter begrenzt', ent.speedFlags > flagsBefore, `${ent.speedFlags - flagsBefore} Bremsungen`);
}

// ---------------------------------------------------------------- 6. Waffe: Schussfolge, Muster, Zeiten bis zum Ausschalten
console.log('--- Waffen');
{
  // Zeit bis zum Ausschalten (100 Leben): Schuesse - 1 mal Schussabstand (erster Schuss zaehlt bei 0)
  const rows = [];
  for (const [id, w] of Object.entries(WD)) {
    if (!w.rpm) continue;
    const iv = 60 / w.rpm, shots = (d) => Math.ceil(100 / d - 1e-9), ttk = (d) => (shots(d) - 1) * iv;
    const pel = w.pellets ? 1 : 1;
    const ch = w.damage * w.armorMult * pel, bd = w.damage * pel, hd = w.damage * w.headMult * pel;
    rows.push({ id, rpm: w.rpm, brust: shots(ch), ttkBrust: ttk(ch), koerper: shots(bd), ttkKoerper: ttk(bd), kopf: shots(hd), ttkKopf: ttk(hd), ads: w.adsTime, zieh: w.drawTime });
  }
  for (const r of rows) console.log(`  ${r.id.padEnd(7)} ${String(r.rpm).padStart(3)} U/min  Brust ${r.brust} Sch ${f2(r.ttkBrust)} s | Koerper ${r.koerper} Sch ${f2(r.ttkKoerper)} s | Kopf ${r.kopf} Sch | Anlegen ${f2(r.ads)} s, Ziehen ${f2(r.zieh)} s`);
  const g17 = rows.find((r) => r.id === 'g17'), ak = rows.find((r) => r.id === 'ak74m');
  ok('Pistole zieht in etwa 0,15 bis 0,25 s', g17.zieh >= 0.12 && g17.zieh <= 0.25, f2(g17.zieh));
  ok('Gewehr zieht in etwa 0,2 bis 0,35 s', ak.zieh >= 0.2 && ak.zieh <= 0.35, f2(ak.zieh));
  ok('Pistole legt in etwa 0,15 s an (0,12 bis 0,18)', g17.ads >= 0.12 && g17.ads <= 0.18, f2(g17.ads));
  ok('Gewehr legt in 0,2 bis 0,25 s an', ak.ads >= 0.19 && ak.ads <= 0.26, f2(ak.ads));
  ok('Ausgewogen: Gewehr-Ausschalten (Brust) unter 0,35 s, Pistole nicht laenger als 0,7 s', ak.ttkBrust < 0.35 && g17.ttkBrust <= 0.7, `AK ${f2(ak.ttkBrust)} s, Glock ${f2(g17.ttkBrust)} s`);
}
{
  // Schussfolge von Firearm.js bei 20/60/144 Bildern: Einzelschuss-Abstand und Rate bei gehaltenem Abzug
  const entry = path.join(os.tmpdir(), 'unredacted-feel-fire-entry.js'), out = path.join(os.tmpdir(), 'unredacted-feel-fire.mjs');
  fs.writeFileSync(entry, `export { Firearm } from ${JSON.stringify(path.join(ROOT, 'src/weapons/Firearm.js').replace(/\\/g, '/'))};\n`);
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
  const { Firearm } = await import(pathToFileURL(out).href + '?' + Date.now());
  // Uhr, die die Firearm als performance.now() sieht, laeuft in Spielzeit
  let clockMs = 0; const realNow = performance.now.bind(performance); performance.now = () => clockMs;
  const mk = (id, realPlayer = null) => {
    const kicks = [];
    const pl = realPlayer || { sprinting: false, speedH: 0, grounded: true, fireHold: 0, vel: new THREE.Vector3(), indoor: 0, lastDamage: -99, aimOff: { x: 0, y: 0 }, camFollow: { x: 0, y: 0 }, aiming: false,
      addRecoil: (p, y) => kicks.push([p, y]), addPunch: noop, addShake: noop };
    if (realPlayer) { const ar = realPlayer.addRecoil.bind(realPlayer); realPlayer.addRecoil = (a, b, c) => { kicks.push([a, b]); ar(a, b, c); }; }
    const fired = [];
    const cam = new THREE.PerspectiveCamera();
    const vm = { adsDist: 0.24, anim: { has: () => false, playOnce: () => ({}), stopOnce: noop, setLoop: noop, busy: false, onceName: null, onceProgress: 0 }, kick: noop, socketWorld: () => false, sockets: {}, root: { visible: true }, extraRot: new THREE.Euler(), extraPos: new THREE.Vector3(), ads: 0, lowerTarget: 0, setVisible: noop };
    const mgr = { game: null, lowered: () => false, fire: (o, d) => fired.push(clockMs), showHud: noop, fov: 1 };
    const g = { player: pl, audio: audioStub, engine: { camera: cam, bodycam: { u: { uKick: { value: 0 } } } }, fx: { muzzleFlash: noop, casing: noop }, dust: null, physics: null, settings: { get: () => 1 }, hud: { feed: noop } };
    mgr.game = g;
    const fa = new Firearm(mgr, id, vm, { ...WD[id], sounds: { ...WD[id].sounds, dry: 'dryfire' } }, { idle: 'idle', walk: 'walk', fire: 'fire', reload: 'reload', reloadEmpty: 'reload_empty' });
    return { fa, fired, kicks, pl, cam };
  };
  const res = {};
  for (const fps of FPS) {
    const { fa, fired, kicks } = mk('ak74m');
    clockMs = 10000; const dt = 1 / fps;
    fa.trigger = true; fa.fireDown();
    for (let f = 0; f < fps; f++) { clockMs += dt * 1000; fa.update(Math.min(0.05, dt), true); }
    fa.fireUp(); fa.trigger = false;
    res[fps] = { n: fired.length, first: kicks[0] && kicks[0][0], kicks: kicks.slice(0, 6).map((k) => +k[0].toFixed(2)) };
  }
  console.log('  AK 1 s Dauerfeuer: ' + FPS.map((f) => `${f} fps -> ${res[f].n} Schuss`).join(', ') + `  (Soll ${Math.round(WD.ak74m.rpm / 60)} je Sekunde)`);
  const want = WD.ak74m.rpm / 60;
  ok('Schussfolge bei 20/60/144 Bildern nahe der Soll-Rate (+-1 Schuss)', FPS.every((f) => Math.abs(res[f].n - want) <= 1.6), JSON.stringify(res));
  // Schiessen aus dem Sprint: Zeit vom Klick bis zum ersten Schuss (echter Spieler im Sprint, Firearm.js mit echter Uhr in Spielzeit)
  const sp = {};
  for (const id of ['g17', 'ak74m']) {
    for (const fps of FPS) {
      fresh(); clockMs = 10000;
      const { fa, fired } = mk(id, player);
      game.input.down.add(W); game.input.down.add(SH); game.input.pressed.add(W); game.input.pressed.add(SH);
      const dt = 1 / fps; let tt = 0, tClick = null, tShot = null, sprintedAtClick = false;
      for (let f = 0; f < Math.round(4 * fps); f++) {
        clockMs = 10000 + tt * 1000;
        if (tClick === null && tt >= 2.5 - 1e-9) { tClick = tt; sprintedAtClick = player.sprinting; fa.trigger = true; fa.fireDown(); }
        player.readInput();
        const al = physics.step(dt, (h) => player.fixed(h));
        player.update(Math.min(0.05, dt), al);
        fa.update(Math.min(0.05, dt), true);
        game.input.pressed.clear();
        if (tShot === null && fired.length) tShot = tt - tClick;
        tt += dt;
      }
      sp[id + fps] = { tShot, sprintedAtClick };
    }
    console.log(`  ${id}: Klick im Sprint -> erster Schuss nach ${FPS.map((f) => f + ' fps: ' + f2(sp[id + f].tShot) + ' s').join(', ')}  (Soll sprintToFire ${WD[id].sprintToFire} s)`);
    ok(id + ': Schiessen aus dem Sprint in 0,05 bis 0,3 s, bei allen Bildraten gleich (+-0,1 s, ein Bild Messfehler)', FPS.every((f) => sp[id + f].tShot >= 0.04 && sp[id + f].tShot <= 0.3 && Math.abs(sp[id + f].tShot - sp[id + 60].tShot) < 0.1 && sp[id + f].sprintedAtClick), JSON.stringify(sp));
  }
  performance.now = realNow;
}

console.log(`${bad ? bad + ' FEHLER' : 'ALLES GUT'}  (${((Date.now() - T0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
