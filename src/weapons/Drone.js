import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { DRONE } from '../shared/drones.js';
import { G } from '../core/Physics.js';
import './drone.css';

// FPV-Drohne: Taste J startet sie, man sieht durch ihre Kamera und fliegt sie selbst. Aufprall oder Linksklick zuendet die Ladung.
// Der eigene Koerper steht waehrenddessen ungeschuetzt da. Andere hoeren und sehen die Drohne und koennen sie abschiessen.
// Der Server (src/shared/drones.js) prueft Tempo, Waende und Akku und rechnet den Schaden.

const FOV = 105;
const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const WHY = ['VERBINDUNG GETRENNT', 'AKKU LEER', 'PILOT AUSGESCHALTET', 'DROHNE ABGESCHOSSEN', ''];

// ------------------------------------------------------------------ Modell (selbst gebaut, zwei Meshes je Drohne)
let GEO = null;
function geometry() {
  if (GEO) return GEO;
  const body = [], props = [];
  const add = (g, x, y, z, ry = 0) => { const n = g.index ? g.toNonIndexed() : g; n.rotateY(ry); n.translate(x, y, z); body.push(n); };
  add(new THREE.BoxGeometry(0.075, 0.035, 0.15), 0, 0, 0);                    // Rumpf
  add(new THREE.BoxGeometry(0.045, 0.035, 0.09), 0, 0.035, 0.015);            // Akku
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.36, 0.012, 0.026), 0, 0.004, 0, s * Math.PI / 4);   // Arme als Kreuz
  const cam = new THREE.CylinderGeometry(0.014, 0.016, 0.03, 8); cam.rotateX(Math.PI / 2 - 0.4); add(cam, 0, 0.018, -0.085);
  const load = new THREE.CylinderGeometry(0.03, 0.03, 0.17, 10); load.rotateX(Math.PI / 2); add(load, 0, -0.05, 0);      // Ladung
  const tip = new THREE.ConeGeometry(0.03, 0.07, 10); tip.rotateX(-Math.PI / 2); add(tip, 0, -0.05, -0.12);
  const ant = new THREE.CylinderGeometry(0.003, 0.003, 0.11, 5); add(ant, 0.02, 0.09, 0.07);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 8), x * 0.127, 0.018, z * 0.127);
    const p = new THREE.CircleGeometry(0.075, 14).toNonIndexed(); p.rotateX(-Math.PI / 2); p.translate(x * 0.127, 0.038, z * 0.127); props.push(p);
  }
  GEO = { body: BufferGeometryUtils.mergeGeometries(body), props: BufferGeometryUtils.mergeGeometries(props) };
  return GEO;
}

export class DroneSystem {
  constructor(game) {
    this.game = game;
    this.others = new Map();     // Besitzer -> { group, props, tone }
    this.me = null;              // eigene fliegende Drohne
    this.readyAt = null;         // Serverzeit, ab der eine Drohne bereit ist
    this.sendT = 0;
    this.matBody = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.55, metalness: 0.35 });
    this.matProp = new THREE.MeshBasicMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    this.matLed = new THREE.MeshBasicMaterial({ color: 0xff3018 });
    this._ui();
  }

  _ui() {
    const el = this.el = document.createElement('div');
    el.id = 'drone-ui';
    el.innerHTML = `<div class="dr-noise"></div><div class="dr-frame"><i></i><i></i><i></i><i></i></div><div class="dr-cross"></div>
      <div class="dr-top"><b>FPV</b><span id="dr-sig"></span></div>
      <div class="dr-left"><span>TEMPO</span><b id="dr-spd">0</b><small>km/h</small></div>
      <div class="dr-right"><span>HÖHE</span><b id="dr-alt">0</b><small>m</small></div>
      <div class="dr-bat"><div id="dr-batbar"></div></div>
      <div class="dr-help"><kbd>Linksklick</kbd> zünden <kbd>WASD</kbd> fliegen <kbd>Leertaste</kbd> hoch <kbd>C</kbd> runter <kbd>J</kbd> abbrechen</div>`;
    document.body.appendChild(el);
    const b = this.badge = document.createElement('div');
    b.id = 'drone-badge';
    b.innerHTML = '<kbd>J</kbd><span>DROHNE</span><em></em>';
    document.body.appendChild(b);
    this.$ = (id) => el.querySelector('#' + id);
  }

  get active() { return !!this.me; }

  // ---------------------------------------------------------------- Eingabe: gibt true zurueck, wenn die Drohne die Steuerung hat
  input() {
    const g = this.game, i = g.input;
    if (i.hit('drone')) {
      if (this.me) g.net.send({ t: 'dr', a: 'off' });
      else if (this.ready() && !g.player.dead && !g.player.frozen && !g.mapView.open) g.net.send({ t: 'dr', a: 'go' });
      else if (!g.player.dead) g.audio.play('dryfire', { volume: 0.25, reverb: 0 });
    }
    if (!this.me) return false;
    const c = this.me.cmd, m = i.mouse, s = 0.0019 * (g.settings.get('sensitivity') || 1);
    this.me.yaw -= m.dx * s;
    this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - m.dy * s, -1.35, 1.1);
    const ax = i.axis();
    c.x = ax.x; c.z = ax.y;
    c.y = (i.is('jump') ? 1 : 0) - (i.is('crouch') || i.is('crouchHold') ? 1 : 0);
    c.fast = i.is('sprint');
    if (m.leftPressed) this._boom();
    // alles Uebrige gehoert waehrend des Flugs nicht der Figur (keine Schuesse, kein Waffenwechsel)
    i.pressed.clear();
    m.dx = m.dy = m.wheel = 0;
    m.left = m.right = m.leftPressed = m.rightPressed = false;
    g.player.moveInput.set(0, 0);
    return true;
  }

  ready() { return this.readyAt !== null && this.game.net.serverT >= this.readyAt; }

  // ---------------------------------------------------------------- Ereignisse vom Server
  event(ev) {
    const g = this.game, id = ev[1], mine = id === g.net.myId;
    if (ev[0] === 'dcd') { if (mine) this.readyAt = ev[2]; return true; }
    if (ev[0] === 'dgo') {
      const p = new THREE.Vector3(ev[2], ev[3], ev[4]);
      if (mine) {
        this.me = { pos: p, vel: V(), yaw: ev[5], pitch: 0, roll: 0, tilt: 0, t: 0, cmd: { x: 0, y: 0, z: 0 }, sent: false, tone: this._tone(null) };
        this.el.classList.add('on');
        document.body.classList.add('drone-fly');
        g.audio.play('cam_beep', { volume: 0.6, reverb: 0, rate: 1.5 });
      } else this._add(id, p);
      return true;
    }
    if (ev[0] === 'doff') {
      if (mine) this._leave(WHY[ev[5]] || '');
      const o = this.others.get(id);
      if (o) this._drop(id);
      if (ev[5] !== 4) {      // ohne Explosion: Funken und Klappern am Absturzort
        const at = new THREE.Vector3(ev[2], ev[3], ev[4]);
        g.fx.impact?.(at, new THREE.Vector3(0, 1, 0), 'metal', new THREE.Vector3(0, -1, 0), 0.6);
        g.audio.play('land_gear', { pos: at, volume: 0.6 });
      }
      return true;
    }
    if (ev[0] === 'dhit') { if (mine) this.jolt = 1; return true; }
    return false;
  }

  _add(id, p) {
    if (this.others.has(id)) return this.others.get(id);
    const geo = geometry(), grp = new THREE.Group();
    const body = new THREE.Mesh(geo.body, this.matBody), props = new THREE.Mesh(geo.props, this.matProp);
    const led = new THREE.Mesh(this.ledGeo || (this.ledGeo = new THREE.SphereGeometry(0.009, 6, 5)), this.matLed);
    led.position.set(0, 0.02, 0.09);
    grp.add(body, props, led);
    grp.scale.setScalar(1.15);
    grp.position.copy(p);
    this.game.engine.scene.add(grp);
    const o = { group: grp, props, led, tone: this._tone(p) };
    this.others.set(id, o);
    return o;
  }
  _drop(id) {
    const o = this.others.get(id);
    if (!o) return;
    o.group.removeFromParent();
    this._stop(o.tone);
    this.others.delete(id);
  }

  _leave(text) {
    if (!this.me) return;
    this._stop(this.me.tone);
    this.me = null;
    this.el.classList.remove('on');
    document.body.classList.remove('drone-fly');
    this.game.engine.camera.rotation.set(0, 0, 0);
    if (text) this.game.hud.feed(text);
  }

  clear() {
    this._leave('');
    for (const id of [...this.others.keys()]) this._drop(id);
    this.readyAt = null;
  }

  // ---------------------------------------------------------------- Surren (selbst erzeugter Ton: vier leicht verstimmte Motoren)
  _tone(pos) {
    const A = this.game.audio, ctx = A.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    const out = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = pos ? 3200 : 1500;
    out.gain.value = pos ? 0.16 : 0.045;
    const osc = [168, 173, 181, 339].map((f, k) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = k === 3 ? 0.12 : 0.3; o.connect(g); g.connect(lp); o.start(); return [o, f]; });
    lp.connect(out);
    let pan = null;
    if (pos) {
      pan = ctx.createPanner();
      pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 2.2; pan.rolloffFactor = 1.3;
      pan.positionX.value = pos.x; pan.positionY.value = pos.y; pan.positionZ.value = pos.z;
      out.connect(pan); pan.connect(A.sfx);
    } else out.connect(A.sfx);
    return { osc, out, pan, ctx };
  }
  _pitch(t, k, pos) {
    if (!t) return;
    const n = t.ctx.currentTime;
    for (const [o, f] of t.osc) o.frequency.setTargetAtTime(f * k, n, 0.06);
    if (pos && t.pan) { t.pan.positionX.setTargetAtTime(pos.x, n, 0.05); t.pan.positionY.setTargetAtTime(pos.y, n, 0.05); t.pan.positionZ.setTargetAtTime(pos.z, n, 0.05); }
  }
  _stop(t) {
    if (!t) return;
    t.out.gain.setTargetAtTime(0, t.ctx.currentTime, 0.04);
    for (const [o] of t.osc) o.stop(t.ctx.currentTime + 0.3);
    setTimeout(() => { t.out.disconnect(); if (t.pan) t.pan.disconnect(); }, 500);
  }

  _boom() {
    const d = this.me;
    if (!d || d.sent) return;
    d.sent = true;
    this._send('boom');
  }
  _send(a) {
    const d = this.me, r = (v) => +v.toFixed(2);
    this.game.net.send({ t: 'dr', a, p: [r(d.pos.x), r(d.pos.y), r(d.pos.z)], y: r(d.yaw), i: r(d.pitch), r: r(d.roll) });
  }

  // ---------------------------------------------------------------- eigener Flug (nach player.update aufrufen, setzt die Kamera)
  update(dt) {
    const g = this.game, net = g.net;
    this._others();
    this._badge();
    const d = this.me;
    if (!d) return;
    if (g.player.dead) { this._leave(''); return; }
    d.t += dt;
    const c = d.cmd, top = c.fast ? 17 : 12;
    // vor/zurueck folgt der Blickrichtung, damit man auf Ziele hinabstossen kann
    const cp = Math.cos(d.pitch), fx = -Math.sin(d.yaw), fz = -Math.cos(d.yaw);
    _a.set(fx * cp * c.z - fz * c.x * 0.8, Math.sin(d.pitch) * c.z + c.y * 0.6, fz * cp * c.z + fx * c.x * 0.8);
    if (_a.lengthSq() > 1) _a.normalize();
    _a.multiplyScalar(top);
    d.vel.lerp(_a, 1 - Math.exp(-dt * (c.z || c.x || c.y ? 3.4 : 2.2)));
    let left = d.vel.length() * dt;
    if (left > 1e-4 && !d.sent) {
      _b.copy(d.vel).normalize();
      const h = g.physics.ray(d.pos, _b, left + 0.2, { filter: G.WORLD | G.DYNAMIC });
      if (h) {
        const into = -d.vel.dot(h.normal);
        if (into > 4.5) { d.pos.addScaledVector(_b, Math.max(0, h.distance - 0.12)); this._boom(); left = 0; }
        else { d.vel.addScaledVector(h.normal, into * 1.3); left = 0; this.jolt = 0.35; }
      }
      if (left) d.pos.addScaledVector(d.vel, dt);
      // seitlich und nach unten Abstand halten, damit die Kamera nicht in die Wand schaut
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]]) {
        const n = g.physics.ray(d.pos, _b.set(x, y, z), 0.2, { filter: G.WORLD });
        if (n) d.pos.addScaledVector(_b, n.distance - 0.2);
      }
      const M = g.level.M.MAP_SIZE;
      d.pos.x = THREE.MathUtils.clamp(d.pos.x, -M.w / 2 + 0.3, M.w / 2 - 0.3);
      d.pos.z = THREE.MathUtils.clamp(d.pos.z, -M.d / 2 + 0.3, M.d / 2 - 0.3);
      d.pos.y = THREE.MathUtils.clamp(d.pos.y, 0.15, DRONE.ceiling - 0.5);
      // Treffer: nah an einem Gegner von selbst zuenden
      for (const a of g.avatars.map.values()) {
        if (!a.alive || a.dead || (g.mode?.teams && a.team === g.myTeam)) continue;
        const f = net.latest(a.id);
        if (f && Math.hypot(f[1] - d.pos.x, f[3] - d.pos.z) < 0.9 && d.pos.y > f[2] - 0.2 && d.pos.y < f[2] + 2.1) { this._boom(); break; }
      }
    }
    // Neigung in die Kurve
    const side = d.vel.x * -fz + d.vel.z * fx;
    d.roll += (THREE.MathUtils.clamp(-side * 0.035, -0.5, 0.5) - d.roll) * Math.min(1, dt * 6);
    this.sendT -= dt;
    if (this.sendT <= 0 && !d.sent) { this.sendT = 0.05; this._send('pos'); }
    // Kamera
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 3);
    const cam = g.engine.camera, j = this.jolt * 0.05 + d.vel.length() * 0.0004;
    cam.position.copy(d.pos);
    cam.quaternion.setFromEuler(_e.set(d.pitch + (Math.random() - 0.5) * j, d.yaw + (Math.random() - 0.5) * j, d.roll));
    g.engine.fovMult = FOV / g.engine.baseFov;      // Player.update stellt das Sichtfeld danach jedes Bild wieder zurueck
    cam.updateMatrixWorld();
    this._pitch(d.tone, 1 + d.vel.length() * 0.028 + (c.y > 0 ? 0.12 : 0));
    // Anzeige
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    const f = g.player.renderFeet || g.player.feet, far = f ? d.pos.distanceTo(f) : 0;
    const sig = Math.max(0, 1 - far / 95), bat = Math.max(0, 1 - d.t / DRONE.battery);
    this.$('dr-spd').textContent = Math.round(d.vel.length() * 3.6);
    this.$('dr-alt').textContent = d.pos.y.toFixed(1);
    this.$('dr-sig').textContent = `SIGNAL ${Math.round(sig * 100)} %`;
    const bar = this.$('dr-batbar');
    bar.style.transform = `scaleX(${bat.toFixed(3)})`;
    bar.classList.toggle('low', bat < 0.25);
    this.el.style.setProperty('--noise', (0.05 + (1 - sig) * 0.3 + (this.jolt || 0) * 0.4).toFixed(2));
  }

  // fremde Drohnen zwischen den Netz-Bildern weich bewegen
  _others() {
    const net = this.game.net;
    for (const [id, o] of this.others) {
      const s = net.sampleDrone(id);
      if (!s) continue;
      const { a, b, k } = s;
      o.group.position.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
      const v = Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) / 0.05;
      _q.setFromEuler(_e.set(-Math.min(0.55, v * 0.035), b[4], b[6]));
      o.group.quaternion.slerp(_q, 0.3);
      o.props.rotation.y += 1.7;
      o.led.visible = Math.floor(performance.now() / 160) % 2 === 0;
      this._pitch(o.tone, 1 + v * 0.028, o.group.position);
    }
    // wer spaeter beitritt, hat das Startereignis verpasst: Drohnen aus dem Bild uebernehmen
    for (const d of net.drones || []) if (d[0] !== net.myId && !this.others.has(d[0])) this._add(d[0], new THREE.Vector3(d[1], d[2], d[3]));
  }

  _badge() {
    const g = this.game, b = this.badge;
    const show = this.readyAt !== null && !this.me && !g.player.dead && g.state === 'play';
    const left = show ? Math.ceil(this.readyAt - g.net.serverT) : 0;
    const key = !show || left > 600 ? 'x' : left <= 0 ? 'go' : left;
    if (key === this.badgeKey) return;
    this.badgeKey = key;
    b.classList.toggle('on', key !== 'x');
    b.classList.toggle('ready', key === 'go');
    b.querySelector('em').textContent = key === 'go' ? 'BEREIT' : key === 'x' ? '' : `${key} s`;
    if (key === 'go') g.audio.play('cam_beep', { volume: 0.35, reverb: 0, rate: 1.7 });
  }
}
