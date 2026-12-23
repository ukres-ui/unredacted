import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { DRONE } from '../shared/drones.js';
import { G } from '../core/Physics.js';
import { newFlight, stepFlight, bounce } from './droneFlight.js';
import './drone.css';

// FPV-Drohne: Taste J startet sie, man sieht durch ihre Kamera und fliegt sie selbst. Aufprall oder Linksklick zuendet die Ladung.
// Der eigene Koerper steht waehrenddessen ungeschuetzt da. Andere hoeren und sehen die Drohne und koennen sie abschiessen.
// Der Server (src/shared/drones.js) prueft Tempo, Waende und Akku und rechnet den Schaden.

const FOV = 100;
const SIZE = 0.2;              // halbe Groesse der Drohne (Abstand zur Wand)
const FEEL = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]];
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
    el.innerHTML = `<div class="dr-noise"></div><div class="dr-frame"><i></i><i></i><i></i><i></i></div><div class="dr-hor"></div><div class="dr-cross"></div><div class="dr-lock"><span></span></div>
      <div class="dr-top"><b>FPV</b><span id="dr-sig"></span></div>
      <div class="dr-left"><span>TEMPO</span><b id="dr-spd">0</b><small>km/h</small></div>
      <div class="dr-right"><span>HÖHE</span><b id="dr-alt">0</b><small>m</small></div>
      <div class="dr-bat"><div id="dr-batbar"></div><span id="dr-sec"></span></div>
      <div class="dr-help"><kbd>Linksklick</kbd> zünden <kbd>WASD</kbd> fliegen <kbd>Leertaste</kbd> hoch <kbd>C</kbd> runter <kbd>Umschalt</kbd> Schub <kbd>J</kbd> abbrechen</div>`;
    document.body.appendChild(el);
    this.hor = el.querySelector('.dr-hor'); this.lock = el.querySelector('.dr-lock');
    this.lost = document.createElement('div'); this.lost.id = 'drone-lost'; document.body.appendChild(this.lost);
    const b = this.badge = document.createElement('div');
    b.id = 'drone-badge';
    b.innerHTML = '<kbd>J</kbd><span>Drohne</span><em></em>';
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
    const f = this.me.fl;
    f.yawT -= m.dx * s;
    f.pitchT = THREE.MathUtils.clamp(f.pitchT - m.dy * s, -1.35, 1.1);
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
        this.me = { pos: p, vel: V(), yaw: ev[5], pitch: 0, roll: 0, fl: newFlight(ev[5]), t: 0, cmd: { x: 0, y: 0, z: 0 }, sent: false, tone: this._tone(null) };
        this.fov = FOV; this.jolt = 0;
        this._rig(true);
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

  // was die Kamera von der eigenen Drohne sieht: zwei Propeller oben in den Ecken, unten die Spitze der Ladung
  _rig(on) {
    if (!this.rig) {
      this.rig = new THREE.Group(); this.rigProps = [];
      const thin = new THREE.MeshBasicMaterial({ color: 0xc4ccd4, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }), edge = new THREE.MeshBasicMaterial({ color: 0x3a4047, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
      const dark = new THREE.MeshBasicMaterial({ color: 0x1b1e21 }), rim = new THREE.MeshBasicMaterial({ color: 0xd8dee4, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
      const disc = new THREE.CircleGeometry(0.05, 28), ring = new THREE.RingGeometry(0.048, 0.05, 28), blade = new THREE.PlaneGeometry(0.096, 0.005), arm = new THREE.CylinderGeometry(0.0016, 0.0024, 0.07, 6), motor = new THREE.CylinderGeometry(0.0045, 0.0052, 0.009, 10);
      for (const s of [-1, 1]) {
        const hub = new THREE.Group(); hub.position.set(s * 0.13, 0.07, -0.1); hub.rotation.x = -1.34;
        // zwei verwischte Blaetter ueber der Scheibe: sieht nach Drehung aus statt nach stehendem Blatt
        const p = new THREE.Group(); for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(blade, edge); b.rotation.z = k * 0.14; b.position.z = k * 0.0002; p.add(b); }
        hub.add(new THREE.Mesh(disc, thin), new THREE.Mesh(ring, rim), p); this.rigProps.push(p);
        const m = new THREE.Mesh(motor, dark); m.position.set(s * 0.13, 0.064, -0.1);
        const from = new THREE.Vector3(s * 0.13, 0.062, -0.1), to = new THREE.Vector3(s * 0.09, 0.09, -0.045), a = new THREE.Mesh(arm, dark); a.position.copy(from).add(to).multiplyScalar(0.5); a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
        this.rig.add(hub, m, a);
      }
      // Ladung: schmaler Kegel mit heller Spitze, ragt nur knapp ins Bild
      const load = new THREE.Mesh(new THREE.ConeGeometry(0.0085, 0.036, 14), new THREE.MeshBasicMaterial({ color: 0x3c4234 })); load.rotation.x = -Math.PI / 2; load.position.set(0, -0.068, -0.078);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0026, 0.011, 10), new THREE.MeshBasicMaterial({ color: 0xa88a3c })); tip.rotation.x = -Math.PI / 2; tip.position.set(0, -0.068, -0.0905); this.rig.add(load, tip);
    }
    if (on) this.game.engine.camera.add(this.rig); else this.rig.removeFromParent();
  }

  // Zielrahmen: naechster Gegner, den die Drohne wirklich sieht (keine Waende dazwischen), mit Entfernung
  _target(cam) {
    const g = this.game, d = this.me; let best = null, bd = 34;
    if ((this.lockT = (this.lockT || 0) - 1) <= 0) {
      this.lockT = 6;
      for (const a of g.avatars.map.values()) {
        if (!a.alive || a.dead || (g.mode?.teams && a.team === g.myTeam)) continue;
        const l = _a.set(a.pos.x, a.pos.y + 1.1, a.pos.z).sub(d.pos).length();
        if (l < bd && !g.physics.ray(d.pos, _a.normalize(), l - 0.3, { filter: G.WORLD })) { bd = l; best = a; }
      }
      this.lockA = best;
    }
    const a = this.lockA; let on = false;
    if (a && a.alive && !a.dead) {
      const l = _a.set(a.pos.x, a.pos.y + 1.0, a.pos.z).distanceTo(d.pos);
      _a.project(cam);
      if (_a.z < 1 && Math.abs(_a.x) < 0.95 && Math.abs(_a.y) < 0.95) {
        on = true;
        this.lock.style.transform = `translate(${((_a.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((0.5 - _a.y * 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -50%) scale(${THREE.MathUtils.clamp(9 / l, 0.55, 3).toFixed(2)})`;
        const t = `${l.toFixed(0)} m`; if (t !== this.lockTx) { this.lockTx = t; this.lock.firstChild.textContent = t; }
      }
    }
    if (on !== this.lockOn) { this.lockOn = on; this.lock.classList.toggle('on', on); }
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
    this._rig(false);
    this.el.classList.remove('on');
    this.lost.classList.remove('on'); void this.lost.offsetWidth; this.lost.classList.add('on');       // kurzes Rauschen, wenn das Bild abreisst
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
    const c = d.cmd, f = d.fl;
    dt = Math.min(dt, 0.1);
    stepFlight(f, d.vel, c, dt);
    d.yaw = f.yaw; d.pitch = f.pitch; d.roll = f.roll;
    if (!d.sent) {
      // Tuerhilfe: knapp neben einer Wand drueckt sie sanft zur Mitte, dicht ueber dem Boden traegt das Luftpolster
      const speed = d.vel.length();
      for (const [x, y, z] of FEEL) {
        const n = g.physics.ray(d.pos, _b.set(x, y, z), 0.6, { filter: G.WORLD });
        if (!n) continue;
        const push = (0.6 - n.distance) * (y < 0 ? 16 : 5 + speed * 0.9) * dt;
        d.vel.x -= x * push; d.vel.y -= y * push; d.vel.z -= z * push;
        if (n.distance < SIZE) d.pos.addScaledVector(_b, n.distance - SIZE);
      }
      // Weg in kurzen Stuecken abfahren: Streifen prallt ab, nur ein harter Aufprall zuendet
      let left = d.vel.length() * dt;
      for (let k = 0; k < 3 && left > 1e-4 && !d.sent; k++) {
        _b.copy(d.vel).normalize();
        const h = g.physics.ray(d.pos, _b, left + SIZE, { filter: G.WORLD | G.DYNAMIC });
        if (!h) { d.pos.addScaledVector(_b, left); break; }
        const go = Math.max(0, h.distance - SIZE), v0 = d.vel.length();
        d.pos.addScaledVector(_b, Math.min(go, left));
        if (bounce(f, d.vel, h.normal)) { this._boom(); break; }
        this.jolt = Math.min(1, (this.jolt || 0) + 0.3);
        if (d.t - (d.hitT || 0) > 0.18) { d.hitT = d.t; g.audio.play('land_gear', { volume: 0.25 + v0 * 0.03, reverb: 0.1, rate: 1.5 }); g.fx.impact?.(h.point, h.normal, 'metal', _b, 0.25); }
        left = Math.max(0, left - go) * 0.5;
      }
      const M = g.level.M.MAP_SIZE;
      d.pos.x = THREE.MathUtils.clamp(d.pos.x, -M.w / 2 + 0.3, M.w / 2 - 0.3);
      d.pos.z = THREE.MathUtils.clamp(d.pos.z, -M.d / 2 + 0.3, M.d / 2 - 0.3);
      d.pos.y = THREE.MathUtils.clamp(d.pos.y, 0.15, DRONE.ceiling - 0.5);
      // Treffer: nah an einem Gegner von selbst zuenden
      for (const a of g.avatars.map.values()) {
        if (!a.alive || a.dead || (g.mode?.teams && a.team === g.myTeam)) continue;
        const s = net.latest(a.id);
        if (s && Math.hypot(s[1] - d.pos.x, s[3] - d.pos.z) < 1.0 && d.pos.y > s[2] - 0.2 && d.pos.y < s[2] + 2.2) { this._boom(); break; }
      }
    }
    this.sendT -= dt;
    if (this.sendT <= 0 && !d.sent) { this.sendT = 0.05; this._send('pos'); }
    // Kamera
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 3);
    const cam = g.engine.camera, sp = d.vel.length(), T = f.t;
    // Leben im Bild: feines Motorzittern, etwas Wind bei Tempo, Taumeln nach einem Rempler (Schwingungen statt Zufall, das flimmert nicht)
    const buzz = 0.0006 + f.thr * 0.0011, w = f.wob * f.wob * 0.16;
    cam.position.copy(d.pos); cam.position.y += Math.sin(T * 2.1) * 0.012 * Math.max(0, 1 - sp / 6);
    cam.quaternion.setFromEuler(_e.set(d.pitch + f.lean * 0.55 + Math.sin(T * 97) * buzz + Math.sin(T * 19) * w, d.yaw + Math.sin(T * 83 + 1) * buzz + Math.sin(T * 15 + 2) * w * 0.7, d.roll * 0.8 + Math.sin(T * 1.7) * 0.012 + Math.sin(T * 23 + 4) * w));
    this.fov = (this.fov || FOV) + (FOV + Math.max(0, sp - 9) * 1.1 - (this.fov || FOV)) * (1 - Math.exp(-dt * 5));
    g.engine.fovMult = this.fov / g.engine.baseFov;      // Player.update stellt das Sichtfeld danach jedes Bild wieder zurueck
    cam.updateMatrixWorld();
    this._pitch(d.tone, 0.86 + f.thr * 0.42 + sp * 0.012);
    this.rig.rotation.set(-f.lean * 0.12, 0, 0);
    for (const p of this.rigProps) p.rotation.z += dt * (55 + f.thr * 40);
    this._target(cam);
    this.hor.style.transform = `translate(-50%, -50%) rotate(${(d.roll * 0.8 * 57.3).toFixed(1)}deg) translateY(${(Math.tan(THREE.MathUtils.clamp(d.pitch + f.lean * 0.55, -1.2, 1.2)) * 62).toFixed(1)}vh)`;
    // Anzeige
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    const ft = g.player.renderFeet || g.player.feet, far = ft ? d.pos.distanceTo(ft) : 0;
    const sig = Math.max(0, 1 - far / 95), bat = Math.max(0, 1 - d.t / DRONE.battery);
    this.$('dr-spd').textContent = Math.round(d.vel.length() * 3.6);
    this.$('dr-alt').textContent = d.pos.y.toFixed(1);
    this.$('dr-sig').textContent = `SIGNAL ${Math.round(sig * 100)} %`;
    this.$('dr-sec').textContent = `${Math.max(0, DRONE.battery - d.t).toFixed(0)} s`;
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
    b.querySelector('em').textContent = key === 'go' ? 'bereit' : key === 'x' ? '' : `${key} s`;
    if (key === 'go') g.audio.play('cam_beep', { volume: 0.35, reverb: 0, rate: 1.7 });
  }
}
