import * as THREE from 'three';
import { G, groups } from '../core/Physics.js';
import { LifeSounds } from './LifeSound.js';
import * as LM from './LifeModels.js';

// Lebendige Welt: Tauben (Hauptstueck), Ratten, Katze, Kraehen, Motten, Blaetter im Wind, Fernseher, Radio, Autoalarm, Dampf,
// Tropfen, ferne Sirenen/Hubschrauber/Gewitter und Zerstoerbares (Flaschen, Glaeser, Kuerbisse, Fenster, Feuerloescher ...).
// Daten pro Karte stehen in maps/<karte>.js unter `export const LIFE` (Weltkoordinaten, Meter).
// Regeln: keine neuen three.js-Lichter, wenige Zeichenaufrufe (Instanzen), geringe Rechenzeit. Turbo (settings turbo): nur wenige Tauben + Klaenge.
// Jedes Teil laeuft in try/catch: ein Fehler schaltet nur dieses Teil ab, nie das Spiel.
//
// Schnittstelle zum Rest des Spiels:
//   level.noise(pos, radius)            Schuss/Explosion/Laerm (wird auch automatisch ueber AudioSystem.play erkannt)
//   level.onHit(info, point, dir)       Treffer auf info.kind === 'panel' (info.panel.life): gibt true zurueck, wenn das Objekt zerstoert wurde
//   level.panelHole(panel, point)       alte Schnittstelle, ruft dasselbe auf

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;
const TAU = Math.PI * 2;
const wrapPi = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// ====================================================================== Teilchen (ein Zeichenaufruf je Mischart)
const P_VERT = /* glsl */ `
  attribute float aSize; attribute vec4 aColor; attribute float aRot; attribute float aShape;
  uniform float uScale; varying vec4 vC; varying float vR; varying float vS;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(0.1, -mv.z);
    gl_PointSize = clamp(aSize * uScale / d, 1.0, 110.0);
    gl_Position = projectionMatrix * mv;
    vC = vec4(aColor.rgb, aColor.a * exp(-d * 0.018)); vR = aRot; vS = aShape;
  }`;
const P_FRAG = /* glsl */ `
  varying vec4 vC; varying float vR; varying float vS;
  void main(){
    vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float a;
    if (vS < 0.5) a = smoothstep(0.5, 0.05, length(p));                                  // weich (Dampf, Staub, Saft)
    else if (vS < 1.5) { float e = length(vec2(p.x * 3.4, p.y)); a = smoothstep(0.5, 0.36, e) * (1.0 - 0.3 * smoothstep(0.05, 0.0, abs(p.x))); } // Feder/Blatt
    else if (vS < 2.5) a = step(abs(p.x), 0.38) * step(abs(p.y), 0.26);                  // Papier/Brocken
    else a = step(abs(p.x) * 1.7 + p.y * 0.9, 0.34) * step(-0.4, p.y);                   // Splitter (Dreieck)
    gl_FragColor = vec4(vC.rgb, vC.a * a);
    if (gl_FragColor.a < 0.01) discard;
    #include <colorspace_fragment>
  }`;

class PSet {
  constructor(parent, max, additive) {
    this.max = max; this.n = 0;
    const f = (k) => new Float32Array(max * k);
    this.pos = f(3); this.col = f(4); this.size = f(1); this.rot = f(1); this.shape = f(1); this.vel = f(3); this.rgb = f(3);
    this.life = f(1); this.maxLife = f(1); this.s0 = f(1); this.s1 = f(1); this.a0 = f(1); this.grav = f(1); this.drag = f(1);
    this.floor = f(1); this.spin = f(1); this.sway = f(1); this.ph = f(1); this.env = f(1); this.settled = new Uint8Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
    this.aShape = new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aColor', this.aCol); g.setAttribute('aSize', this.aSize);
    g.setAttribute('aRot', this.aRot); g.setAttribute('aShape', this.aShape);
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({ vertexShader: P_VERT, fragmentShader: P_FRAG, uniforms: { uScale: { value: 600 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = additive ? 'life_fx_add' : 'life_fx';
    parent.add(this.points);
  }
  // env 0: sanft auf und ab (Dampf), 1: lange voll, am Ende aus (Federn, Splitter)
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, shape = 0, grav = 0, drag = 0, floor = -1e9, spin = 0, sway = 0, env = 1) {
    let i = this.n;
    if (i >= this.max) i = Math.floor(Math.random() * this.max); else this.n++;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.rgb[k] = r; this.rgb[k + 1] = g; this.rgb[k + 2] = b;
    this.life[i] = 0; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.shape[i] = shape;
    this.grav[i] = grav; this.drag[i] = drag; this.floor[i] = floor; this.spin[i] = spin; this.sway[i] = sway; this.ph[i] = Math.random() * TAU;
    this.env[i] = env; this.settled[i] = 0; this.rot[i] = Math.random() * TAU;
  }
  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (const [a, w] of [[this.pos, 3], [this.vel, 3], [this.rgb, 3]]) for (let c = 0; c < w; c++) a[i * w + c] = a[j * w + c];
    for (const a of [this.life, this.maxLife, this.s0, this.s1, this.a0, this.grav, this.drag, this.floor, this.spin, this.sway, this.ph, this.env, this.rot, this.shape, this.settled]) a[i] = a[j];
  }
  update(dt, scale) {
    this.mat.uniforms.uScale.value = scale;
    for (let i = 0; i < this.n;) {
      const L = (this.life[i] += dt), ML = this.maxLife[i];
      if (L >= ML) { this._kill(i); continue; }
      const k = L / ML, b = i * 3;
      if (!this.settled[i]) {
        const g = this.grav[i], f = Math.max(0, 1 - this.drag[i] * dt);
        this.vel[b + 1] -= g * dt;
        const sw = this.sway[i];
        if (sw) { this.vel[b] += Math.sin(L * 5 + this.ph[i]) * sw * dt; this.vel[b + 2] += Math.cos(L * 4.3 + this.ph[i]) * sw * dt; }
        this.vel[b] *= f; this.vel[b + 1] *= f; this.vel[b + 2] *= f;
        this.pos[b] += this.vel[b] * dt; this.pos[b + 1] += this.vel[b + 1] * dt; this.pos[b + 2] += this.vel[b + 2] * dt;
        this.rot[i] += this.spin[i] * dt;
        if (g > 0 && this.pos[b + 1] <= this.floor[i]) { this.pos[b + 1] = this.floor[i] + 0.006; this.settled[i] = 1; }
      }
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      const env = this.env[i] === 0 ? Math.pow(Math.sin(Math.PI * Math.min(1, k)), 0.7) : (k < 0.06 ? k / 0.06 : 1) * (k > 0.8 ? (1 - k) / 0.2 : 1);
      const c = i * 4;
      this.col[c] = this.rgb[b]; this.col[c + 1] = this.rgb[b + 1]; this.col[c + 2] = this.rgb[b + 2]; this.col[c + 3] = this.a0[i] * env;
      i++;
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aRot.needsUpdate = this.aShape.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.n);
  }
}

// ====================================================================== Life
export class Life {
  constructor(level, game) {
    this.level = level; this.game = game; this.M = level.M; this.cfg = this.M.LIFE || null;
    this.scene = game.engine.scene;
    this.turbo = !!game.settings.get('turbo');
    this.detail = game.settings.get('detail') ?? 2;
    this.parts = []; this.timers = []; this.t = 0; this.built = false;
    this.cam = new THREE.Vector3();
    this.group = new THREE.Group(); this.group.name = 'life';
    this.colliders = [];        // fuer dispose
    this.loops = new Map();
    this.threatT = 0; this.indoor = 0; this.indoorSm = 0;
    this.flashT = -1;
  }

  // Modelle, die Level._props zusaetzlich laden soll
  models() {
    const c = this.cfg, out = [];
    if (!c) return out;
    if (c.radio) out.push('ph_boombox');
    if ((c.extinguishers || []).length) out.push('ph_korean_fire_extinguisher_01');
    if ((c.barrels || []).length) out.push('ph_barrel_01');
    return out;
  }

  // Vor dem Kleinkram: Platz fuer Fernseher, Radio, Feuerloescher, Faesser freihalten
  reserve(details) {
    const c = this.cfg; if (!c || !details) return;
    const ko = (x, z, rx, rz, y0 = 0, y1 = 3) => details.keepOut.push([x - rx, z - rz, x + rx, z + rz, y0, y1]);
    if (c.tv) ko(c.tv.p[0], c.tv.p[2], 1.0, 1.0, c.tv.p[1] - 0.2, c.tv.p[1] + 1.5);
    if (c.radio) ko(c.radio.p[0], c.radio.p[2], 0.5, 0.5, c.radio.p[1] - 0.2, c.radio.p[1] + 0.6);
    for (const e of c.extinguishers || []) ko(e[0], e[1], 0.45, 0.45, e[2] - 0.2, e[2] + 1);
    for (const b of c.barrels || []) ko(b[0], b[1], 0.6, 0.6, b[2] - 0.2, b[2] + 1.3);
  }

  build() {
    const c = this.cfg;
    if (!c || !this.game.audio) return;
    this.scene.add(this.group);
    this.sounds = new LifeSounds(this.game.audio);
    this.mat = LM.creatureMaterial(this.level);
    this._lightUniforms();
    this._hookAudio();
    this._obstacles();
    this.boxCol = this.level.boxCol || new Map();
    const mk = (name, fn) => { try { const p = fn.call(this); if (p) { p.name = name; this.parts.push(p); } } catch (e) { console.warn('[Life] ' + name + ' fehlgeschlagen', e); } };
    // Rangfolge: Tauben zuerst (auch im Turbo), danach der Rest
    mk('fx', this._fx);
    mk('tauben', this._doves);
    mk('klaenge', this._ambientSounds);
    if (!this.turbo) {
      mk('kraehen', this._crows);
      mk('ratten', this._rats);
      mk('katze', this._cat);
      mk('motten', this._moths);
      mk('blaetter', this._leaves);
      mk('dampf', this._steam);
      mk('tropfen', this._drips);
      mk('himmel', this._sky);
    } else mk('himmel', this._skyTurbo);
    mk('fernseher', this._tv);
    mk('radio', this._radio);
    mk('dinge', this._items);
    mk('autos', this._cars);
    mk('fenster', this._panes);
    mk('feuerloescher', this._extinguishers);
    mk('faesser', this._barrels);
    this.built = true;
  }

  dispose() {
    if (this._origPlay && this.game.audio) { this.game.audio.play = this._origPlay; this.game.audio.__lifeHooked = false; }
    for (const [, l] of this.loops) try { l.src.stop(); } catch (e) { /* egal */ }
    this.loops.clear();
    const P = this.level.physics;
    for (const col of this.colliders) { try { P.colliderInfo.delete(col.handle); P.world.removeCollider(col, false); } catch (e) { /* egal */ } }
    this.colliders.length = 0;
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this._flashEnd();
    this.parts.length = 0; this.built = false;
  }

  // ---------------------------------------------------------------- Hilfen
  _lightUniforms() {
    const u = this.mat.uniforms, lv = this.level;
    if (lv.moon) { u.uMoonDir.value.copy(lv.moon.position).sub(lv.moon.target.position).normalize(); }
    if (this.scene.fog && this.scene.fog.density != null) { u.uFogC.value.copy(this.scene.fog.color); u.uFogD.value = this.scene.fog.density; } else u.uFogD.value = 0;
    u.uGain.value = this.turbo ? 1.5 : 1.0;
  }

  _ray(x, y, z, len, dy = -1) {
    _v.set(x, y, z); _p.set(0, dy, 0);
    return this.level.physics.ray(_v, _p, len, { filter: G.WORLD });
  }

  // Spot [x,y,z,r] oder [x,y,z,rx,rz] auf feste Flaeche einrasten (Strahl nach unten)
  _snap(s) {
    const x = s[0], z = s[2], tries = [[s[1] + 0.8, 2.0], [s[1] + 2.5, 4.0]];
    for (const [y0, len] of tries) { const h = this._ray(x, y0, z, len); if (h && Math.abs(h.normal.y) > 0.7) return { x, y: h.point.y, z, r: s[3] || 0.8, rx: s.length > 4 ? s[3] : 0, rz: s.length > 4 ? s[4] : 0, n: 0 }; }
    return null;
  }

  // grobe Hindernishoehe (3-m-Raster) fuer Tauben im Flug
  _obstacles() {
    const S = this.M.MAP_SIZE, C = 3;
    const nx = Math.ceil((S.w + 12) / C), nz = Math.ceil((S.d + 12) / C), ox = -S.w / 2 - 6, oz = -S.d / 2 - 6;
    const h = new Float32Array(nx * nz);
    for (const b of this.M.BOX_LIST) {
      if (!b.col || b.kind === 'bound' || b.kind === 'fence' || b.kind === 'rail' || b.min[1] < -0.5 && b.max[1] <= 0.1) continue;
      const x0 = Math.max(0, Math.floor((b.min[0] - ox) / C)), x1 = Math.min(nx - 1, Math.floor((b.max[0] - ox) / C));
      const z0 = Math.max(0, Math.floor((b.min[2] - oz) / C)), z1 = Math.min(nz - 1, Math.floor((b.max[2] - oz) / C));
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (b.max[1] > h[z * nx + x]) h[z * nx + x] = b.max[1];
    }
    this.obst = { h, nx, nz, ox, oz, C };
  }
  _obstH(x, z) {
    const o = this.obst, ix = Math.floor((x - o.ox) / o.C), iz = Math.floor((z - o.oz) / o.C);
    if (ix < 0 || iz < 0 || ix >= o.nx || iz >= o.nz) return 0;
    return o.h[iz * o.nx + ix];
  }

  _timer(t, fn) { this.timers.push({ t, fn }); }

  // Klang: kurz abspielen (Position optional)
  _snd(name, pos, volume = 1, maxDist = 40, extra = null) {
    if (!this.sounds) return null;
    const o = { volume, maxDist, ...(extra || {}) };
    if (pos) o.pos = pos.isVector3 ? pos : _v.set(pos.x, pos.y, pos.z).clone();
    return this.sounds.play(name, o);
  }

  // Schleife nur abspielen, solange man in Hoerweite ist
  _posLoop(key, name, pos, range, opts, want = true) {
    const l = this.loops.get(key);
    const d = this.cam.distanceTo(pos);
    if (want && !l && d < range) {
      const h = this.sounds.play(name, { pos, loop: true, delay: false, maxDist: range, ...opts });
      if (h) this.loops.set(key, h);
    } else if (l && (!want || d > range * 1.5)) {
      try { l.gain.gain.setTargetAtTime(0, this.game.audio.ctx.currentTime, 0.12); const s = l.src; setTimeout(() => { try { s.stop(); } catch (e) { /* egal */ } }, 600); } catch (e) { /* egal */ }
      this.loops.delete(key);
    }
  }

  _hookAudio() {
    const a = this.game.audio;
    if (!a || a.__lifeHooked || typeof a.play !== 'function') return;
    a.__lifeHooked = true;
    const orig = a.play.bind(a);
    this._origPlay = a.play;
    a.play = (name, opts = {}) => {
      try { if (typeof name === 'string' && !name.startsWith('life_')) this._heard(name, opts || {}); } catch (e) { /* egal */ }
      return orig(name, opts);
    };
  }
  _heard(name, opts) {
    if (name.startsWith('life_')) return;
    const at = opts.pos || this.cam;
    if (name === 'explosion') { this.explosion(at); return; }
    if (/shot|gunshot|_fire\b|blast/.test(name) && !/dry|empty|reload|casing|mag|slide|charge|click/.test(name)) this.noise(at, /sil|supp/.test(name) ? 14 : 42, 'shot');
  }

  // ---------------------------------------------------------------- Schnittstelle
  noise(pos, radius = 30, kind = 'shot') {
    if (!this.built) return;
    for (const p of this.parts) if (p.noise) { try { p.noise(pos, radius, kind); } catch (e) { p.noise = null; console.warn('[Life] Laerm', e); } }
  }
  explosion(pos) {
    if (!this.built) return;
    this.noise(pos, 90, 'boom');
    for (const p of this.parts) if (p.boom) { try { p.boom(pos); } catch (e) { p.boom = null; console.warn('[Life] Explosion', e); } }
  }
  hit(L, point, dir) {
    if (!L || !L.hit) return false;
    try { return !!L.hit(L, point, dir); } catch (e) { console.warn('[Life] Treffer', e); return false; }
  }

  // ---------------------------------------------------------------- pro Bild
  update(dt, cam) {
    if (!this.built) return;
    dt = Math.min(dt, 0.05);
    this.t += dt; this.cam.copy(cam);
    this.sounds.idle();
    this.indoor = this.level.isIndoor(cam) ? 1 : 0;
    this.indoorSm += (this.indoor - this.indoorSm) * Math.min(1, dt * 2);
    for (let i = this.timers.length - 1; i >= 0; i--) { const T = this.timers[i]; T.t -= dt; if (T.t <= 0) { this.timers.splice(i, 1); try { T.fn(); } catch (e) { console.warn('[Life] Zeitgeber', e); } } }
    this.threatT -= dt;
    this.threats = this.threatT <= 0 ? this._gatherThreats() : this.threats;
    if (this.threatT <= 0) this.threatT = 0.2; else this.threats = null;
    for (const p of this.parts) {
      if (!p.update) continue;
      try { p.update(dt, cam, this.threats); } catch (e) { console.warn('[Life] ' + p.name + ' abgeschaltet', e); p.update = null; }
    }
    this._flash(dt);
  }

  // Bedrohungen fuer Tiere: eigene Kamera (nur im Spiel) und lebende Figuren
  _gatherThreats() {
    const out = this._thr || (this._thr = []);
    out.length = 0;
    if (this.game.state === 'play' || this.game.state === 'dead') out.push({ x: this.cam.x, y: this.cam.y, z: this.cam.z, r: 4.6 });
    const av = this.game.avatars && this.game.avatars.list;
    if (av) for (const a of av) {
      if (!a || !a.pos || a.dead || !a.alive) continue;
      if (a.root && a.root.visible === false) continue;
      out.push({ x: a.pos.x, y: a.pos.y + 1, z: a.pos.z, r: 3.4 });
    }
    return out;
  }

  // ================================================================= Teilchen
  _fx() {
    this.fxN = new PSet(this.group, this.turbo ? 160 : 380, false);
    this.fxA = this.turbo ? null : new PSet(this.group, 120, true);
    const v = new THREE.Vector2();
    return {
      update: (dt) => {
        const r = this.game.engine.renderer, cam = this.game.engine.camera;
        r.getDrawingBufferSize(v);
        const scale = v.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
        this.fxN.update(dt, scale);
        if (this.fxA) this.fxA.update(dt, scale);
      },
    };
  }
  _feathers(x, y, z, n, big = 1, floor = 0) {
    for (let i = 0; i < n; i++) {
      const g = rnd(0.5, 0.8);
      this.fxN.emit(x + rnd(-0.1, 0.1), y + rnd(0, 0.15), z + rnd(-0.1, 0.1), rnd(-1.2, 1.2) * big, rnd(0.6, 2.4) * big, rnd(-1.2, 1.2) * big, rnd(5, 9) * (floor > -50 ? 1.6 : 1),
        rnd(0.05, 0.085), 0.05, g, g, g * 1.05, 0.95, 1, 0.9, 2.2, floor, rnd(-2, 2), 1.0, 1);
    }
  }
  _shards(x, y, z, n, rgb, speed = 2.5, floor = 0, a = 0.85) {
    for (let i = 0; i < n; i++) {
      const ang = rnd(0, TAU), sp = rnd(0.4, 1) * speed;
      this.fxN.emit(x + rnd(-0.04, 0.04), y + rnd(-0.03, 0.05), z + rnd(-0.04, 0.04), Math.cos(ang) * sp, rnd(0.2, 1.6) * speed * 0.6, Math.sin(ang) * sp, rnd(3.5, 7),
        rnd(0.02, 0.05), 0.02, rgb[0], rgb[1], rgb[2], a, 3, 9.5, 0.4, floor, rnd(-8, 8), 0, 1);
    }
  }
  _puff(x, y, z, vx, vy, vz, s0, s1, life, rgb, a) {
    this.fxN.emit(x, y, z, vx, vy, vz, life, s0, s1, rgb[0], rgb[1], rgb[2], a, 0, -0.02, 0.8, -1e9, 0, 0, 0);
  }

  // ================================================================= Tauben
  _doves() {
    const c = this.cfg;
    if (!c.doves || c.doves.length < 2) return null;
    const turbo = this.turbo;
    const spots = [];
    for (const d of c.doves) { const s = this._snap(d); if (s) spots.push(s); }
    if (spots.length < 2) { console.warn('[Life] Tauben: zu wenige feste Sitzplaetze', spots.length); return null; }
    this.doveSpots = spots;
    const flocks = Math.min(spots.length, turbo ? 2 : 6), per = turbo ? 3 : 4;
    const N = flocks * per;
    const mesh = LM.creatureMesh(LM.pigeonGeometry(), this.mat, N);
    mesh.name = 'tauben';
    this.group.add(mesh);
    const P = this.level.physics, R = P.R;
    const birds = [];
    const pickSpots = [];
    for (let i = 0; i < flocks; i++) pickSpots.push(spots[Math.floor((i + 0.5) * spots.length / flocks) % spots.length]);
    const tints = [[1, 1, 1], [0.7, 0.72, 0.8], [1.25, 1.2, 1.15], [0.55, 0.55, 0.6], [1.9, 1.9, 1.95], [1.3, 0.95, 0.75]];
    for (let i = 0; i < N; i++) {
      const sp = pickSpots[Math.floor(i / per)];
      const b = { i, st: 0, spot: sp, x: 0, y: sp.y, z: 0, yaw: rnd(0, TAU), tx: 0, tz: 0, mode: 'stand', t: rnd(0.2, 3), pk: 0, pkPh: 0, ph: rnd(0, 6), spread: 0, flapA: 0, leg: 0, hb: 0, hbPh: rnd(0, 6),
        vy: 0, sp: 0, alt: 0, flyT: 0, flyDur: 0, wp: { x: 0, z: 0 }, orbit: { x: 0, z: 0 }, roll: 0, pitch: 0, lit: 0, litT: rnd(0, 0.5), cooT: rnd(4, 20), respawn: 0, delay: 0, flee: 0,
        land: null, glide: 0, turn: 0, col: null, scale: rnd(0.95, 1.08), dead: false };
      sp.n++;
      this._doveHome(b, sp);
      b.x = b.tx; b.z = b.tz;
      const tint = Math.random() < 0.12 ? tints[4 + Math.floor(Math.random() * 2)] : tints[Math.floor(Math.random() * 4)];
      mesh.userData.col.setXYZ(i, tint[0], tint[1], tint[2]);
      const info = { surface: 'dirt', kind: 'panel', src: 'life', panel: { life: null } };
      b.L = { type: 'dove', b, hit: (L, pt, dir) => this._doveShot(b, pt, dir) };
      info.panel.life = b.L;
      const col = P.world.createCollider(R.ColliderDesc.cuboid(0.12, 0.09, 0.15).setCollisionGroups(groups(G.RAGDOLL, 0x8000)).setTranslation(b.x, b.y + 0.1, b.z));
      P.colliderInfo.set(col.handle, info);
      this.colliders.push(col); b.col = col;
      birds.push(b);
    }
    mesh.userData.col.needsUpdate = true;
    this.birds = birds; this.doveMesh = mesh;
    for (const b of birds) this._doveWrite(b);
    this.lamps = (this.M.LIGHTS || []).filter((l) => l.type !== 'fire').map((l) => ({ x: l.p[0], y: l.p[1], z: l.p[2], k: Math.sqrt(l.power || 60) }));
    this.flapT = 0;
    const alt = (c.fly && c.fly.alt) || 14;
    const S = this.M.MAP_SIZE;
    const part = {
      update: (dt, cam, threats) => {
        this.flapT -= dt;
        for (const b of birds) {
          if (threats && b.st === 0) for (const th of threats) {
            const dx = b.x - th.x, dz = b.z - th.z;
            if (dx * dx + dz * dz < th.r * th.r && Math.abs(b.y - th.y) < 3.2) { this._startleSpot(b.spot, th.x, th.z, 0); break; }
          }
          this._doveStep(b, dt, alt, S);
          this._doveWrite(b);
        }
        const u = mesh.userData;
        u.anim.needsUpdate = u.misc.needsUpdate = true;
        mesh.instanceMatrix.needsUpdate = true;
      },
      noise: (pos, radius, kind) => {
        for (const b of birds) {
          if (b.st !== 0 || b.dead) continue;
          const d = Math.hypot(b.x - pos.x, b.z - pos.z);
          if (d < radius && Math.random() < (kind === 'boom' ? 1 : 1 - d / radius * 0.7)) this._startleSpot(b.spot, pos.x, pos.z, rnd(0, 0.25));
        }
      },
    };
    return part;
  }

  _doveHome(b, sp) {
    if (sp.rx) { b.tx = sp.x + rnd(-sp.rx, sp.rx); b.tz = sp.z + rnd(-sp.rz, sp.rz); }
    else { const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * sp.r; b.tx = sp.x + Math.cos(a) * r; b.tz = sp.z + Math.sin(a) * r; }
  }

  // alle Tauben dieses Sitzplatzes (Schwarm) fliegen auf, weg von (ax, az)
  _startleSpot(sp, ax, az, extra) {
    let any = null;
    for (const b of this.birds) {
      if (b.spot !== sp || b.st !== 0 || b.dead) continue;
      b.st = 6; b.delay = extra + rnd(0.05, 0.4);
      let yaw = Math.atan2(b.x - ax, b.z - az) + rnd(-0.7, 0.7);
      if (!Number.isFinite(yaw)) yaw = rnd(0, TAU);
      b.flee = yaw; b.spread = Math.max(b.spread, 0.0);
      any = b;
    }
    if (any && this.flapT <= 0) { this.flapT = 0.4; this._snd('flap', { x: any.x, y: any.y + 0.3, z: any.z }, 0.9, 45); }
  }

  _doveShot(b, pt, dir) {
    if (b.dead) return false;
    b.dead = true; b.st = 4; b.respawn = rnd(40, 80);
    this._feathers(b.x, b.y + 0.15, b.z, 16, 1.6, b.st === 4 && b.y > 1.5 ? -1e9 : this._floorOf(b.x, b.y, b.z));
    this.fxN.emit(b.x, b.y + 0.12, b.z, 0, 0.1, 0, 0.7, 0.2, 0.7, 0.62, 0.62, 0.66, 0.35, 0, 0, 1.5, -1e9, 0, 0, 0);
    this._snd('squeak', { x: b.x, y: b.y, z: b.z }, 0.5, 20, { rate: 0.6 });
    this._snd('flap', { x: b.x, y: b.y, z: b.z }, 0.7, 35);
    this._startleSpot(b.spot, b.x, b.z, 0);
    this.doveMesh.setMatrixAt(b.i, ZERO);
    b.col.setTranslation({ x: 0, y: -50, z: 0 });
    return true;
  }
  _floorOf(x, y, z) { const h = this._ray(x, y + 0.3, z, 20); return h ? h.point.y : 0; }

  _doveStep(b, dt, ALT, S) {
    const sp = b.spot;
    switch (b.st) {
      case 0: this._doveGround(b, dt); break;
      case 6: {                      // aufgeschreckt: kurz erstarren, Fluegel auf
        b.delay -= dt; b.hb = 0; b.spread += (0.9 - b.spread) * Math.min(1, dt * 14); b.flapA = 0.5; b.ph += dt * 30;
        if (b.delay <= 0) {
          b.st = 1; b.vy = rnd(4.4, 6.2); b.sp = rnd(1.2, 2.5); b.yaw = b.flee; b.flyT = 0;
          b.alt = Math.max(ALT + rnd(-1.5, 2.5), b.y + 5);
          b.flyDur = rnd(7, 18); b.wp.x = b.x; b.wp.z = b.z; this._pickWp(b, S);
          this._feathers(b.x, b.y + 0.1, b.z, 2, 0.7, sp.y);
          sp.n = Math.max(0, sp.n - 1);
        }
        break;
      }
      case 1: {                      // Abflug: steil nach oben, Wand voraus -> senkrecht
        b.flyT += dt; b.ph += dt * 40; b.flapA = 1; b.spread += (1 - b.spread) * Math.min(1, dt * 10);
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
        const blocked = this._obstH(b.x + fx * 2.2, b.z + fz * 2.2) > b.y - 0.2 || this._obstH(b.x, b.z) > b.y + 0.2;
        b.sp += ((blocked ? 0.2 : 4) - b.sp) * Math.min(1, dt * 3);
        b.x += fx * b.sp * dt; b.z += fz * b.sp * dt; b.y += b.vy * dt;
        b.vy = Math.max(2.2, b.vy - 0.4 * dt);
        b.pitch += (-0.6 - b.pitch) * Math.min(1, dt * 4); b.roll *= 1 - Math.min(1, dt * 3);
        if (b.y > b.alt - 1 || b.flyT > 4) { b.st = 2; b.sp = Math.max(b.sp, 4); }
        break;
      }
      case 2: {                      // Reiseflug: im Kreis ueber den Daechern, abwechselnd Schlagen und Gleiten
        b.flyT += dt;
        b.glide -= dt;
        if (b.glide <= 0) b.glide = rnd(0.7, 1.8) * (b.flapA > 0.5 ? 0.55 : 1.8) * (Math.random() < 0.5 ? 1 : 1.3);
        const flapping = (Math.floor(b.flyT / 1.7 + b.i * 0.37) % 3) !== 2;
        b.flapA += ((flapping ? 1 : 0.0) - b.flapA) * Math.min(1, dt * 6);
        b.ph += dt * (flapping ? 26 : 5);
        b.spread += (1 - b.spread) * Math.min(1, dt * 8);
        const want = Math.atan2(b.wp.x - b.x, b.wp.z - b.z);
        const dd = wrapPi(want - b.yaw);
        const turn = clamp(dd * 2.2, -1.7, 1.7);
        b.yaw += turn * dt; b.roll += (clamp(-turn * 0.35, -0.5, 0.5) - b.roll) * Math.min(1, dt * 5);
        b.sp += (8.5 - b.sp) * Math.min(1, dt * 1.5);
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
        b.x += fx * b.sp * dt; b.z += fz * b.sp * dt;
        const need = Math.max(b.alt, this._obstH(b.x + fx * 6, b.z + fz * 6) + 2.5, this._obstH(b.x, b.z) + 2.2);
        const vy = clamp((need - b.y) * 0.8, -2.2, 3.2);
        b.vy += (vy - b.vy) * Math.min(1, dt * 3); b.y += b.vy * dt;
        b.pitch += (clamp(-b.vy * 0.07, -0.4, 0.4) - b.pitch) * Math.min(1, dt * 4);
        if (Math.hypot(b.wp.x - b.x, b.wp.z - b.z) < 5) this._pickWp(b, S);
        if (b.flyT > b.flyDur) this._doveLandStart(b);
        break;
      }
      case 3: this._doveLand(b, dt); break;
      case 4: {                      // erlegt: nach einer Weile kommt eine neue Taube von weit oben
        b.respawn -= dt;
        if (b.respawn <= 0 && this.cam.distanceTo(_v.set(b.spot.x, b.spot.y, b.spot.z)) > 14) {
          b.dead = false; b.st = 3; b.x = b.spot.x + rnd(-40, 40); b.z = b.spot.z + rnd(-40, 40); b.y = (this.cfg.fly && this.cfg.fly.alt || 14) + 8; b.yaw = rnd(0, TAU);
          b.spread = 1; b.flapA = 0.6; b.sp = 7; b.land = b.spot; b.tx = b.spot.x; b.tz = b.spot.z; b.flyT = 0; this._doveHome(b, b.spot); b.spot.n++;
        }
        break;
      }
    }
    // Lampenlicht grob schaetzen
    b.litT -= dt;
    if (b.litT <= 0 && b.st !== 4) {
      b.litT = 0.5; let l = 0;
      for (const L of this.lamps) { const dx = L.x - b.x, dz = L.z - b.z, dy = L.y - b.y; const d2 = dx * dx + dz * dz + dy * dy; if (d2 < 400) l += L.k / (1 + 0.12 * d2); }
      b.lit = Math.min(1.3, l * 0.035);
    }
  }

  _pickWp(b, S) {
    const hw = S.w / 2 - 3, hd = S.d / 2 - 3;
    for (let k = 0; k < 6; k++) {
      const a = rnd(0, TAU), r = rnd(10, 26);
      const x = clamp(b.x + Math.cos(a) * r, -hw, hw), z = clamp(b.z + Math.sin(a) * r, -hd, hd);
      if (Math.hypot(x - b.x, z - b.z) > 7) { b.wp.x = x; b.wp.z = z; return; }
    }
    b.wp.x = rnd(-hw, hw); b.wp.z = rnd(-hd, hd);
  }

  _doveLandStart(b) {
    // freien Sitzplatz waehlen: nicht voll, moeglichst weit vom Spieler
    let best = null, bs = -1e9;
    for (const s of this.doveSpots) {
      if (s.n >= 5) continue;
      const dp = Math.hypot(s.x - this.cam.x, s.z - this.cam.z), sc = Math.min(dp, 30) + rnd(0, 18) - s.n * 4;
      if (dp < 6) continue;
      if (sc > bs) { bs = sc; best = s; }
    }
    if (!best) best = b.spot;
    best.n++;
    b.spot = best; b.land = best; this._doveHome(b, best); b.st = 3; b.flyT = 0;
  }

  _doveLand(b, dt) {
    const sp = b.land;
    b.flyT += dt;
    const dx = b.tx - b.x, dz = b.tz - b.z, dist = Math.hypot(dx, dz);
    const final = dist < 4.5;
    const want = Math.atan2(dx, dz);
    const turn = clamp(wrapPi(want - b.yaw) * 3, -3, 3);
    b.yaw += turn * dt; b.roll += (clamp(-turn * 0.25, -0.5, 0.5) - b.roll) * Math.min(1, dt * 5);
    b.spread += (1 - b.spread) * Math.min(1, dt * 8);
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    if (!final) {
      b.sp += (8 - b.sp) * Math.min(1, dt * 2);
      b.x += fx * b.sp * dt; b.z += fz * b.sp * dt;
      const ydes = Math.max(sp.y + 5 + dist * 0.3, this._obstH(b.x + fx * 5, b.z + fz * 5) + 2.2, this._obstH(b.x, b.z) + 2);
      const vy = clamp((Math.min(ydes, b.alt || 99) - b.y) * 1.2, -4, 3);
      b.vy += (vy - b.vy) * Math.min(1, dt * 3); b.y += b.vy * dt;
      b.flapA += ((Math.floor(b.flyT * 0.8 + b.i) % 3 ? 1 : 0.1) - b.flapA) * Math.min(1, dt * 5);
      b.ph += dt * (b.flapA > 0.5 ? 26 : 5);
    } else {
      // Landeanflug: langsam, flatternd, steil nach unten
      b.sp += (clamp(dist * 0.9, 0.5, 3) - b.sp) * Math.min(1, dt * 4);
      b.x += fx * b.sp * dt; b.z += fz * b.sp * dt;
      const vy = -clamp((b.y - sp.y) * 1.1, 0.5, 4.5);
      b.vy += (vy - b.vy) * Math.min(1, dt * 5); b.y = Math.max(sp.y, b.y + b.vy * dt);
      b.flapA = 1; b.ph += dt * 38; b.pitch += (0.5 - b.pitch) * Math.min(1, dt * 5);
      if ((dist < 0.4 && b.y - sp.y < 0.3) || b.flyT > 45) {
        b.st = 0; b.x = b.tx; b.z = b.tz; b.y = sp.y; b.sp = 0; b.vy = 0; b.mode = 'stand'; b.t = rnd(0.6, 2.2); b.pitch = 0; b.roll = 0;
        this._snd('flap', { x: b.x, y: b.y, z: b.z }, 0.35, 22);
      }
    }
  }

  _doveGround(b, dt) {
    const sp = b.spot;
    b.spread += (0 - b.spread) * Math.min(1, dt * 9); b.flapA *= 0.9; b.pitch *= 0.8; b.roll *= 0.8;
    b.t -= dt; b.cooT -= dt;
    if (b.cooT <= 0) {
      b.cooT = rnd(7, 22);
      if (Math.hypot(b.x - this.cam.x, b.z - this.cam.z) < 26) this._snd('coo', { x: b.x, y: b.y + 0.15, z: b.z }, 0.55, 24);
    }
    if (b.mode === 'walk') {
      const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      b.yaw += clamp(wrapPi(want - b.yaw), -8 * dt, 8 * dt);
      const v = 0.42;
      if (d < 0.05 || b.t <= 0) { b.mode = 'stand'; b.t = rnd(0.4, 2.5); b.leg = 0; b.hb = 0; }
      else {
        const k = Math.min(d, v * dt) / d; b.x += dx * k; b.z += dz * k;
        b.leg += dt * 17; b.hbPh += dt * 17; b.hb = Math.max(0, Math.sin(b.hbPh)) * 0.9;
      }
    } else if (b.mode === 'peck') {
      b.pkPh += dt * 10; b.hb = -Math.max(0, Math.sin(b.pkPh));
      if (b.pkPh > b.pk * Math.PI) { b.mode = 'stand'; b.t = rnd(0.3, 1.8); b.hb = 0; }
    } else {
      b.hb += (0 - b.hb) * Math.min(1, dt * 12);
      b.yaw += Math.sin(this.t * 0.7 + b.i) * dt * 0.15;
      if (b.t <= 0) {
        const r = Math.random();
        if (r < 0.5 && sp.y < 4) { b.mode = 'peck'; b.pk = 3 + Math.floor(Math.random() * 5); b.pkPh = 0; }
        else if (r < 0.82) { this._doveHome(b, sp); b.mode = 'walk'; b.t = rnd(1.5, 4); }
        else b.t = rnd(1, 3);
      }
    }
  }

  _doveWrite(b) {
    const m = this.doveMesh, u = m.userData;
    if (b.dead) { m.setMatrixAt(b.i, ZERO); return; }
    _e.set(b.pitch, b.yaw, b.roll, 'YXZ'); _q.setFromEuler(_e);
    _m.compose(_p.set(b.x, b.y, b.z), _q, _s.setScalar(b.scale));
    m.setMatrixAt(b.i, _m);
    const i = b.i * 4;
    u.anim.array[i] = b.ph; u.anim.array[i + 1] = b.spread; u.anim.array[i + 2] = b.hb; u.anim.array[i + 3] = b.leg;
    u.misc.array[i] = b.lit; u.misc.array[i + 1] = Math.max(b.flapA, b.st === 0 ? 0 : 0.0);
    if (b.st === 0 && b.col) { b.col.setTranslation({ x: b.x, y: b.y + 0.1, z: b.z }); }
    else if (b.col && b.st !== 4) b.col.setTranslation({ x: b.x, y: b.y + 0.05, z: b.z });
  }

  // ================================================================= Klaenge (Kraehen, Gurren aus der Ferne, Wind)
  _ambientSounds() {
    let t = rnd(8, 20);
    return {
      update: (dt) => {
        t -= dt;
        if (t > 0 || this.game.state === 'menu') return;
        t = rnd(9, 26);
        const a = rnd(0, TAU), d = rnd(45, 90), p = { x: this.cam.x + Math.cos(a) * d, y: this.cam.y + rnd(8, 25), z: this.cam.z + Math.sin(a) * d };
        this._snd('caw', p, 0.8, 170, { reverb: 0.4 });
      },
      noise: (pos, radius, kind) => {
        if (kind === 'shot' && Math.random() < 0.35) {
          this._timer(rnd(0.6, 2.2), () => { const a = rnd(0, TAU), d = rnd(40, 80); this._snd('caw', { x: this.cam.x + Math.cos(a) * d, y: this.cam.y + 15, z: this.cam.z + Math.sin(a) * d }, 0.8, 170, { reverb: 0.4 }); });
        }
      },
    };
  }

  // ================================================================= Kraehen (nur Silhouetten hoch oben)
  _crows() {
    const N = 3, S = this.M.MAP_SIZE;
    const mesh = LM.creatureMesh(LM.pigeonGeometry(), this.mat, N);
    mesh.name = 'kraehen'; this.group.add(mesh);
    const cr = [];
    for (let i = 0; i < N; i++) { mesh.userData.col.setXYZ(i, 0.28, 0.28, 0.3); cr.push({ a: rnd(0, TAU), w: rnd(0.12, 0.2) * (i % 2 ? 1 : -1), R: rnd(32, 62), alt: ((this.cfg.fly && this.cfg.fly.alt) || 14) + rnd(14, 30), ph: rnd(0, 6), cx: rnd(-6, 6), cz: rnd(-6, 6), t: rnd(2, 8) }); }
    mesh.userData.col.needsUpdate = true;
    return {
      update: (dt) => {
        const u = mesh.userData;
        for (let i = 0; i < N; i++) {
          const c = cr[i];
          c.a += c.w * dt; c.ph += dt * (Math.sin(this.t * 0.4 + i * 2) > 0 ? 18 : 3);
          const x = c.cx + Math.cos(c.a) * c.R, z = c.cz + Math.sin(c.a) * c.R;
          const yaw = Math.atan2(-Math.sin(c.a) * c.w, Math.cos(c.a) * c.w);
          _e.set(0.05, yaw, c.w > 0 ? -0.35 : 0.35, 'YXZ'); _q.setFromEuler(_e);
          _m.compose(_p.set(x, c.alt + Math.sin(this.t * 0.5 + i) * 1.5, z), _q, _s.setScalar(1.7));
          mesh.setMatrixAt(i, _m);
          u.anim.array[i * 4] = c.ph; u.anim.array[i * 4 + 1] = 1; u.misc.array[i * 4 + 1] = 0.9;
          c.t -= dt;
          if (c.t <= 0) { c.t = rnd(10, 28); this._snd('caw', { x, y: c.alt, z }, 0.9, 200, { reverb: 0.35 }); }
        }
        u.anim.needsUpdate = u.misc.needsUpdate = true; mesh.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // ================================================================= Ratten
  _rats() {
    const paths = (this.cfg.rats || []).map((p) => p.map((q) => ({ x: q[0], z: q[1], y: this._floorOf(q[0], 0.6, q[1]) })));
    if (!paths.length) return null;
    const mesh = LM.creatureMesh(LM.ratGeometry(), this.mat, paths.length);
    mesh.name = 'ratten'; this.group.add(mesh);
    const rats = paths.map((path, i) => ({ i, path, s: 0, dir: 1, v: 0, st: 'hidden', t: rnd(4, 16), ph: rnd(0, 6), len: 0, x: 0, y: 0, z: 0, yaw: 0, stop: 0 }));
    for (const r of rats) { let L = 0; for (let k = 1; k < r.path.length; k++) L += Math.hypot(r.path[k].x - r.path[k - 1].x, r.path[k].z - r.path[k - 1].z); r.len = L; }
    const at = (r) => {
      let s = r.s;
      for (let k = 1; k < r.path.length; k++) {
        const a = r.path[k - 1], b = r.path[k], l = Math.hypot(b.x - a.x, b.z - a.z);
        if (s <= l || k === r.path.length - 1) { const f = clamp(s / (l || 1), 0, 1); r.x = a.x + (b.x - a.x) * f; r.z = a.z + (b.z - a.z) * f; r.y = a.y + (b.y - a.y) * f; r.yaw = Math.atan2(b.x - a.x, b.z - a.z) + (r.dir < 0 ? Math.PI : 0); return; }
        s -= l;
      }
    };
    const flee = (r, fromX, fromZ) => {
      if (r.st !== 'run' && r.st !== 'sniff') return;
      // zum weiter entfernten Ende laufen
      const a = r.path[0], b = r.path[r.path.length - 1];
      const da = Math.hypot(a.x - fromX, a.z - fromZ), db = Math.hypot(b.x - fromX, b.z - fromZ);
      r.dir = db > da ? 1 : -1; r.st = 'flee'; r.v = 5.2;
      if (Math.random() < 0.5) this._snd('squeak', { x: r.x, y: r.y + 0.05, z: r.z }, 0.5, 16);
    };
    return {
      update: (dt, cam, threats) => {
        const u = mesh.userData;
        for (const r of rats) {
          const i = r.i;
          if (r.st === 'hidden') {
            r.t -= dt;
            if (r.t <= 0 && this.cam.distanceTo(_v.set(r.path[0].x, r.path[0].y, r.path[0].z)) > 6) {
              r.st = 'run'; r.dir = Math.random() < 0.5 ? 1 : -1; r.s = r.dir > 0 ? 0 : r.len; r.v = 2.6; r.stop = rnd(1, 3);
            }
            mesh.setMatrixAt(i, ZERO); continue;
          }
          if (threats) for (const th of threats) if (Math.hypot(th.x - r.x, th.z - r.z) < 3 && Math.abs(th.y - r.y) < 3) flee(r, th.x, th.z);
          if (r.st === 'run') {
            r.stop -= dt;
            if (r.stop <= 0) { r.st = 'sniff'; r.t = rnd(0.4, 1.6); }
          } else if (r.st === 'sniff') { r.t -= dt; if (r.t <= 0) { r.st = 'run'; r.stop = rnd(1, 3.5); if (Math.random() < 0.3) r.dir = -r.dir; } }
          const sp = r.st === 'sniff' ? 0 : r.st === 'flee' ? 5.2 : 2.6;
          r.s += r.dir * sp * dt;
          if (r.s < 0 || r.s > r.len) { r.s = clamp(r.s, 0, r.len); if (r.st === 'flee') { r.st = 'hidden'; r.t = rnd(10, 30); continue; } r.dir = -r.dir; }
          at(r);
          r.ph += dt * (sp > 0 ? 24 : 6);
          _e.set(0, r.yaw, 0, 'YXZ'); _q.setFromEuler(_e);
          _m.compose(_p.set(r.x, r.y, r.z), _q, _s.setScalar(1.45));
          mesh.setMatrixAt(i, _m);
          const k = i * 4;
          u.anim.array[k] = r.ph; u.anim.array[k + 1] = sp > 0 ? 1 : 0; u.anim.array[k + 2] = sp > 0 ? Math.sin(r.ph * 0.6) * 0.3 : (r.st === 'sniff' ? -Math.max(0, Math.sin(this.t * 9 + i)) * 0.4 : 0);
          u.anim.array[k + 3] = r.ph * 0.5; u.misc.array[k + 2] = 1;
        }
        u.anim.needsUpdate = u.misc.needsUpdate = true; mesh.instanceMatrix.needsUpdate = true;
      },
      noise: (pos, radius) => { for (const r of rats) if (r.st !== 'hidden' && Math.hypot(r.x - pos.x, r.z - pos.z) < radius * 0.7) flee(r, pos.x, pos.z); },
    };
  }

  // ================================================================= Katze auf der Mauer
  _cat() {
    const sp = (this.cfg.cat || []).map((p) => ({ x: p[0], z: p[2], y: this._floorOf(p[0], p[1] + 0.8, p[2]) })).filter((p) => p);
    if (sp.length < 2) return null;
    const mesh = LM.creatureMesh(LM.catGeometry(), this.mat, 1);
    mesh.name = 'katze'; this.group.add(mesh);
    const cat = { st: 'wait', t: rnd(5, 20), x: sp[0].x, y: sp[0].y, z: sp[0].z, yaw: Math.atan2(sp[sp.length - 1].x - sp[0].x, sp[sp.length - 1].z - sp[0].z), seg: 0, f: 0, ph: 0, meow: rnd(8, 20), sit: 0 };
    const run = () => { if (cat.st === 'sit') { cat.st = 'run'; cat.seg = 0; cat.f = 0; } };
    const set = () => {
      const u = mesh.userData;
      if (cat.st === 'wait' || cat.st === 'gone') { mesh.setMatrixAt(0, ZERO); mesh.instanceMatrix.needsUpdate = true; return; }
      _e.set(0, cat.yaw, 0, 'YXZ'); _q.setFromEuler(_e);
      _m.compose(_p.set(cat.x, cat.y + (cat.st === 'run' ? Math.abs(Math.sin(cat.ph)) * 0.03 : 0), cat.z), _q, _s.setScalar(1));
      mesh.setMatrixAt(0, _m); mesh.instanceMatrix.needsUpdate = true;
      u.anim.array[0] = this.t * 1.7; u.anim.array[1] = cat.st === 'run' ? 1 : 0; u.anim.array[2] = 0; u.anim.array[3] = cat.ph; u.misc.array[2] = 1; u.misc.array[0] = 0.15;
      u.anim.needsUpdate = u.misc.needsUpdate = true;
    };
    return {
      update: (dt, cam, threats) => {
        if (cat.st === 'wait') {
          cat.t -= dt;
          if (cat.t <= 0 && this.cam.distanceTo(_v.set(sp[0].x, sp[0].y, sp[0].z)) > 12) { cat.st = 'sit'; cat.x = sp[0].x; cat.y = sp[0].y; cat.z = sp[0].z; cat.yaw = Math.atan2(sp[1].x - sp[0].x, sp[1].z - sp[0].z) + Math.PI * 0.5 * (Math.random() < 0.5 ? 1 : -1); }
        } else if (cat.st === 'sit') {
          if (threats) for (const th of threats) if (Math.hypot(th.x - cat.x, th.z - cat.z) < 7 && Math.abs(th.y - cat.y - 1) < 4) run();
          cat.meow -= dt;
          if (cat.meow <= 0) { cat.meow = rnd(12, 28); if (this.cam.distanceTo(_v.set(cat.x, cat.y, cat.z)) < 16) this._snd('meow', { x: cat.x, y: cat.y + 0.3, z: cat.z }, 0.6, 22); }
          cat.yaw += wrapPi(Math.atan2(this.cam.x - cat.x, this.cam.z - cat.z) - cat.yaw) * Math.min(1, dt * 1.5);
        } else if (cat.st === 'run') {
          // entlang der Wegpunkte weglaufen und hinter dem letzten verschwinden
          const a = sp[cat.seg], b = sp[cat.seg + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          cat.f += 4.6 * dt / l; cat.ph += dt * 16;
          cat.x = a.x + (b.x - a.x) * cat.f; cat.z = a.z + (b.z - a.z) * cat.f; cat.y = a.y + (b.y - a.y) * cat.f;
          cat.yaw += wrapPi(Math.atan2(b.x - a.x, b.z - a.z) - cat.yaw) * Math.min(1, dt * 10);
          if (cat.f >= 1) { cat.f = 0; cat.seg++; if (cat.seg >= sp.length - 1) { cat.st = 'wait'; cat.t = rnd(60, 120); } }
        }
        set();
      },
      noise: (pos, radius) => { if (cat.st === 'sit' && Math.hypot(cat.x - pos.x, cat.z - pos.z) < radius * 0.8) run(); },
    };
  }

  // ================================================================= Motten um Lampen
  _moths() {
    const heads = [];
    this.scene.traverse((o) => { if (o.isSpotLight && o.intensity > 300 && o.parent === this.scene) heads.push(o.position.clone()); });
    for (const l of this.M.LIGHTS || []) if (l.type === 'security') heads.push(new THREE.Vector3(l.p[0], l.p[1] - 0.15, l.p[2]));
    if (!heads.length) return null;
    const per = 12, n = heads.length * per;
    const pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
    heads.forEach((h, k) => { for (let i = 0; i < per; i++) { const j = k * per + i; pos.set([h.x, h.y, h.z], j * 3); seed.set([Math.random(), Math.random(), Math.random(), Math.random()], j * 4); } });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uCam: { value: new THREE.Vector3() } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform float uTime, uScale; uniform vec3 uCam; varying float vA;
        void main(){
          float t = uTime; float r = 0.22 + 0.4 * fract(aSeed.x * 7.3);
          vec3 off = vec3(sin(t * (1.7 + aSeed.y) + aSeed.z * 6.28) * r, sin(t * (2.3 + aSeed.x) + aSeed.w * 6.28) * r * 0.7, cos(t * (1.9 + aSeed.w) + aSeed.y * 6.28) * r);
          vec4 mv = modelViewMatrix * vec4(position + off, 1.0); float d = max(0.2, -mv.z);
          gl_PointSize = clamp(0.028 * uScale / d, 1.0, 5.0); gl_Position = projectionMatrix * mv;
          vA = (0.35 + 0.65 * abs(sin(t * 17.0 + aSeed.x * 40.0))) * (1.0 - smoothstep(18.0, 30.0, distance(position, uCam)));
        }`,
      fragmentShader: /* glsl */ `varying float vA; void main(){ float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vA * 0.8; gl_FragColor = vec4(1.0, 0.9, 0.7, a); if (a < 0.01) discard;
#include <colorspace_fragment>
}`,
    });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 7; pts.name = 'motten';
    this.group.add(pts);
    const v = new THREE.Vector2();
    return { update: () => {
      const r = this.game.engine.renderer, cam = this.game.engine.camera;
      r.getDrawingBufferSize(v);
      mat.uniforms.uScale.value = v.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
      mat.uniforms.uTime.value = this.t; mat.uniforms.uCam.value.copy(this.cam);
    } };
  }

  // ================================================================= Blaetter und Papier im Wind (komplett im Shader)
  _leaves() {
    const n = this.detail >= 2 ? 90 : 50;
    const seed = new Float32Array(n * 4), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uCam: { value: new THREE.Vector3() }, uOn: { value: 1 } },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform float uTime, uScale, uOn; uniform vec3 uCam; varying vec3 vC; varying float vA; varying float vR; varying float vS;
        void main(){
          vec3 box = vec3(30.0, 9.0, 30.0);
          float sp = 0.55 + 0.9 * fract(aSeed.w * 13.7);
          vec3 p = aSeed.xyz * box + vec3(1.0, 0.0, 0.5) * uTime * sp;
          p.x += sin(uTime * 1.3 + aSeed.x * 30.0) * 0.7; p.z += cos(uTime * 1.1 + aSeed.z * 30.0) * 0.7;
          p.y = mod(aSeed.y * box.y - uTime * (0.4 + 0.3 * fract(aSeed.w * 5.1)), box.y);
          p.xz = mod(p.xz - uCam.xz + box.xz * 0.5, box.xz) - box.xz * 0.5 + uCam.xz;
          bool paper = fract(aSeed.w * 7.7) > 0.7;
          vC = paper ? vec3(0.5, 0.49, 0.45) : mix(vec3(0.3, 0.22, 0.09), vec3(0.34, 0.3, 0.1), fract(aSeed.w * 3.3));
          vec4 mv = modelViewMatrix * vec4(p, 1.0); float d = max(0.2, -mv.z);
          gl_PointSize = clamp((paper ? 0.1 : 0.075) * uScale / d, 1.0, 60.0); gl_Position = projectionMatrix * mv;
          vA = uOn * (1.0 - smoothstep(14.0, 22.0, distance(p, uCam))) * smoothstep(0.02, 0.5, p.y);
          vR = uTime * (1.0 + aSeed.x * 3.0) + aSeed.z * 6.28; vS = paper ? 2.0 : 1.0;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC; varying float vA; varying float vR; varying float vS;
        void main(){ vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          float a = vS > 1.5 ? step(abs(p.x), 0.4) * step(abs(p.y), 0.28) : smoothstep(0.5, 0.36, length(vec2(p.x * 2.6, p.y)));
          a *= vA * 0.85; gl_FragColor = vec4(vC, a); if (a < 0.02) discard;
#include <colorspace_fragment>
}`,
    });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 6; pts.name = 'blaetter';
    this.group.add(pts);
    const v = new THREE.Vector2();
    return { update: () => {
      const r = this.game.engine.renderer, cam = this.game.engine.camera;
      r.getDrawingBufferSize(v);
      const u = mat.uniforms;
      u.uScale.value = v.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)); u.uTime.value = this.t; u.uCam.value.copy(this.cam); u.uOn.value = 1 - this.indoorSm;
      pts.visible = this.indoorSm < 0.97;
    } };
  }

  // ================================================================= Dampf aus dem Gully + Gitter
  _steam() {
    const list = (this.cfg.gullies || []).map((p) => ({ x: p[0], z: p[1], y: this._floorOf(p[0], 0.6, p[1]), t: rnd(0, 1) }));
    if (!list.length) return null;
    const geos = [];
    for (const s of list) { const g = new THREE.PlaneGeometry(0.62, 0.62); g.rotateX(-Math.PI / 2); g.translate(s.x, s.y + 0.016, s.z); geos.push(g); }
    let merged = null;
    for (const g of geos) { if (!merged) merged = g; else { const a = merged.attributes, b = g.attributes; for (const k of ['position', 'normal', 'uv']) { const arr = new Float32Array(a[k].array.length + b[k].array.length); arr.set(a[k].array); arr.set(b[k].array, a[k].array.length); a[k] = new THREE.BufferAttribute(arr, a[k].itemSize); } const idx = Array.from(merged.index.array), off = a.position.count - b.position.count; for (const i of g.index.array) idx.push(i + off); merged.setIndex(idx); } }
    const grate = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: 0x0a0a0b, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    grate.name = 'gully'; grate.matrixAutoUpdate = false; this.group.add(grate);
    return {
      update: (dt) => {
        for (const s of list) {
          if (Math.hypot(s.x - this.cam.x, s.z - this.cam.z) > 32) continue;
          s.t -= dt;
          while (s.t <= 0) { s.t += 0.28; this._puff(s.x + rnd(-0.12, 0.12), s.y + 0.05, s.z + rnd(-0.12, 0.12), rnd(-0.06, 0.1), rnd(0.35, 0.6), rnd(-0.06, 0.1), 0.25, 1.5, rnd(3, 4.5), [0.5, 0.52, 0.56], 0.16); }
        }
      },
    };
  }

  // ================================================================= Tropfen
  _drips() {
    const list = (this.cfg.drips || []).map((p) => ({ x: p[0], y: p[1], z: p[2], floor: this._floorOf(p[0], p[1] - 0.1, p[2]), t: rnd(0.5, 3), fall: null }));
    if (!list.length) return null;
    return {
      update: (dt) => {
        for (const d of list) {
          if (d.fall) {
            d.fall.v += 9.81 * dt; d.fall.y -= d.fall.v * dt;
            if (d.fall.y <= d.floor) {
              d.fall = null;
              if (this.cam.distanceTo(_v.set(d.x, d.floor, d.z)) < 16) this._snd('drip', { x: d.x, y: d.floor, z: d.z }, 0.7, 14, { reverb: 0.3 });
              for (let i = 0; i < 4; i++) this.fxN.emit(d.x, d.floor + 0.02, d.z, rnd(-0.4, 0.4), rnd(0.5, 1.1), rnd(-0.4, 0.4), 0.5, 0.012, 0.008, 0.6, 0.7, 0.78, 0.7, 0, 9.8, 0, d.floor, 0, 0, 1);
            } else if (this.cam.distanceTo(_v.set(d.x, d.fall.y, d.z)) < 14) this.fxN.emit(d.x, d.fall.y, d.z, 0, 0, 0, 0.05, 0.012, 0.012, 0.65, 0.72, 0.8, 0.9, 0, 0, 0, -1e9, 0, 0, 1);
            continue;
          }
          d.t -= dt;
          if (d.t <= 0) { d.t = rnd(1.6, 4.2); d.fall = { y: d.y, v: 0 }; }
        }
      },
    };
  }

  // ================================================================= Himmel: Sirenen, Hubschrauber, Gewitter mit Wetterleuchten
  _sky() {
    this.skyT = rnd(30, 70);
    this.scBg = this.scene.backgroundIntensity; this.scEnv = this.scene.environmentIntensity;
    return {
      update: (dt) => {
        this.skyT -= dt;
        if (this.skyT > 0 || this.game.state === 'menu') return;
        this.skyT = rnd(55, 130);
        const r = Math.random(), a = rnd(0, TAU), d = rnd(110, 170);
        const pos = { x: this.cam.x + Math.cos(a) * d, y: 14, z: this.cam.z + Math.sin(a) * d };
        const day = !!this.game.level?.mood?.bounce;        // tagsueber und abends kein Gewitter bei klarem Himmel
        if (r < 0.4) this._snd('siren', pos, 0.45, 420, { lowpass: 1800, reverb: 0.5, delay: true });
        else if (day || r < 0.62) this._snd('heli', pos, 0.6, 420, { lowpass: 2600, reverb: 0.4 });
        else this._lightning(pos);
      },
    };
  }
  _skyTurbo() {
    this.skyT = rnd(40, 90);
    return {
      update: (dt) => {
        this.skyT -= dt;
        if (this.skyT > 0 || this.game.state === 'menu') return;
        this.skyT = rnd(60, 140);
        const a = rnd(0, TAU), d = rnd(110, 170);
        this._snd(Math.random() < 0.5 || this.game.level?.mood?.bounce ? 'siren' : 'thunder', { x: this.cam.x + Math.cos(a) * d, y: 14, z: this.cam.z + Math.sin(a) * d }, 0.45, 420, { lowpass: 2200, reverb: 0.4 });
      },
    };
  }
  _lightning(pos) {
    const bg = this.scene.background;
    if (bg && bg.isTexture && this.scBg != null) this.flashT = 0;
    this._timer(rnd(0.8, 3.5), () => this._snd('thunder', pos, 0.9, 500, { reverb: 0.5 }));
  }
  _flash(dt) {
    if (this.flashT < 0) return;
    this.flashT += dt;
    const t = this.flashT;
    // zwei Aufblitzer kurz hintereinander, dann abklingen
    const f = Math.max(Math.exp(-t * 9), t > 0.16 ? 0.7 * Math.exp(-(t - 0.16) * 7) : 0);
    this.scene.backgroundIntensity = this.scBg + 0.95 * f;
    this.scene.environmentIntensity = this.scEnv + 0.4 * f;
    if (t > 1.3) this._flashEnd();
  }
  _flashEnd() {
    if (this.flashT < 0) return;
    this.flashT = -1;
    if (this.scBg != null) { this.scene.backgroundIntensity = this.scBg; this.scene.environmentIntensity = this.scEnv; }
  }

  // ================================================================= Fernseher mit Bildflackern (nur leuchtende Flaeche)
  _tv() {
    const c = this.cfg.tv; if (!c || this.turbo) return null;
    const { body, screen } = LM.tvGeometry();
    body.setAttribute('color', body.attributes.aCol);
    for (const k of ['aCol', 'aPart', 'aPivot', 'aSide']) body.deleteAttribute(k);
    const grp = new THREE.Group();
    const bm = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
    const U = { uTime: { value: 0 }, uOn: { value: 1 } };
    const sm = new THREE.Mesh(screen, new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uOn; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          float shot = floor(uTime * 0.35);
          vec3 base = mix(vec3(0.12, 0.28, 0.55), vec3(0.55, 0.32, 0.18), h(vec2(shot, 3.0)));
          float n = h(floor(vec2(vUv.x * 36.0, vUv.y * 26.0 + uTime * 9.0)));
          float blob = 0.5 + 0.5 * sin(uTime * 0.9 + vUv.x * 5.0 + shot) * sin(uTime * 0.6 + vUv.y * 4.0);
          float scan = 0.85 + 0.15 * sin(vUv.y * 220.0 + uTime * 14.0);
          float flick = 0.7 + 0.3 * sin(uTime * 37.0) * sin(uTime * 5.3 + 1.0) + 0.06 * n;
          vec3 col = mix(base * 0.5, vec3(0.9, 0.95, 1.0), blob * (0.25 + 0.5 * n)) * scan * flick * 1.1 * uOn;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    grp.add(bm, sm);
    grp.position.set(c.p[0], c.p[1], c.p[2]); grp.rotation.y = c.yaw || 0;
    grp.updateMatrixWorld(true);
    this.group.add(grp);
    sm.userData.tv = true;
    // Kollision (Treffer zerstoert das Bild)
    const L = { type: 'tv', on: true, hit: (self, pt) => { if (!self.on) return false; self.on = false; U.uOn.value = 0; this._sparks(pt.x, pt.y, pt.z, 22); this._snd('zap', pt, 0.9, 25); this._stopLoop('tv'); return false; } };
    this._addCol(new THREE.Vector3(c.p[0], c.p[1] + 0.47, c.p[2]), new THREE.Vector3(0.36, 0.47, 0.3), L, 'metal', grp.rotation.y);
    const pos = new THREE.Vector3(c.p[0], c.p[1] + 0.7, c.p[2]);
    return { update: () => { U.uTime.value = this.t; this._posLoop('tv', 'tv', pos, 11, { volume: 0.5, ref: 1.2, reverb: 0.2 }, L.on); } };
  }
  _stopLoop(key) { const l = this.loops.get(key); if (!l) return; try { l.src.stop(); } catch (e) { /* egal */ } this.loops.delete(key); }
  _sparks(x, y, z, n) {
    if (!this.fxA) return;
    for (let i = 0; i < n; i++) this.fxA.emit(x, y, z, rnd(-1.5, 1.5), rnd(0.5, 2.8), rnd(-1.5, 1.5), rnd(0.25, 0.7), 0.025, 0.008, 1, 0.75, 0.4, 1, 0, 9.8, 0.3, 0, 0, 0, 1);
  }

  // ---------------------------------------------------------------- kleine Kollisionskoerper (Treffer ueber info.kind === 'panel')
  _addCol(center, half, L, surface = 'concrete', rotY = 0, member = G.RAGDOLL) {
    const P = this.level.physics, R = P.R;
    const desc = R.ColliderDesc.cuboid(half.x, half.y, half.z).setCollisionGroups(groups(member, 0x8000)).setTranslation(center.x, center.y, center.z);
    if (rotY) { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY); desc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }); }
    const col = P.world.createCollider(desc);
    P.colliderInfo.set(col.handle, { surface, kind: 'panel', src: 'life', panel: { life: L } });
    this.colliders.push(col); L.col = col;
    return col;
  }
  _delCol(L) {
    if (!L.col) return;
    const P = this.level.physics;
    try { P.colliderInfo.delete(L.col.handle); P.world.removeCollider(L.col, false); } catch (e) { /* egal */ }
    const i = this.colliders.indexOf(L.col); if (i >= 0) this.colliders.splice(i, 1);
    L.col = null;
  }

  // ================================================================= Radio (leise Musik, kaputtschiessbar)
  _radio() {
    const c = this.cfg.radio, g = this.level.kit && this.level.kit.ph_boombox;
    if (!c) return null;
    if (g) this.level.place(g, { pos: c.p, rotY: c.yaw || 0, fit: { axis: 'maxXZ', size: 0.46 }, collider: 'none' });
    const L = { type: 'radio', on: true, hit: (self, pt) => { if (!self.on) return false; self.on = false; this._stopLoop('radio'); this._snd('zap', pt, 0.8, 25); this._sparks(pt.x, pt.y, pt.z, 14); this._timer(0.3, () => this._puff(pt.x, pt.y, pt.z, 0, 0.5, 0, 0.1, 0.6, 2.5, [0.3, 0.3, 0.32], 0.3)); return false; } };
    this._addCol(new THREE.Vector3(c.p[0], c.p[1] + 0.12, c.p[2]), new THREE.Vector3(0.23, 0.12, 0.1), L, 'metal', c.yaw || 0);
    const pos = new THREE.Vector3(c.p[0], c.p[1] + 0.15, c.p[2]);
    return { update: () => this._posLoop('radio', 'radio', pos, 15, { volume: 0.55, ref: 1.5, reverb: 0.15, rate: 1 }, L.on) };
  }

  // ================================================================= Autoalarm
  _cars() {
    const cars = [];
    for (const p of this.M.PROP_LIST) if (p.id === 'car') cars.push(p.box);
    if (!cars.length) return null;
    const list = [], blink = [];
    for (const b of cars) {
      const col = this.level.boxCol && this.level.boxCol.get(b);
      const L = { type: 'car', alarm: 0, box: b, hit: (self, pt) => { this._alarm(self); return false; } };
      list.push(L);
      const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2], cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, along = w >= d;
      const len = along ? w : d, wid = along ? d : w;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const g = new THREE.PlaneGeometry(0.2, 0.1);
        // Blinker an Front/Heck: Flaeche zeigt in Laengsrichtung
        if (along) { g.rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(cx + sx * (len / 2 + 0.012), b.min[1] + 0.62, cz + sy * (wid / 2 - 0.26)); }
        else { g.rotateY(sx > 0 ? 0 : Math.PI); g.translate(cx + sy * (wid / 2 - 0.26), b.min[1] + 0.62, cz + sx * (len / 2 + 0.012)); }
        const id = new Float32Array(g.attributes.position.count).fill(list.length - 1);
        g.setAttribute('aCar', new THREE.BufferAttribute(id, 1));
        blink.push(g);
      }
      // Treffer auf das Auto -> Alarm: den vorhandenen Quader umetikettieren
      if (col) { const P = this.level.physics, info = P.colliderInfo.get(col.handle); if (info) { info.kind = 'panel'; info.panel = { life: L }; info.surface = 'metal'; L.col = null; } }
    }
    const n = blink.reduce((a, g) => a + g.attributes.position.count, 0);
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'aCar']) { const w = blink[0].attributes[k].itemSize, arr = new Float32Array(n * w); let o = 0; for (const g of blink) { arr.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } geo.setAttribute(k, new THREE.BufferAttribute(arr, w)); }
    const on = new Float32Array(Math.max(4, list.length));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOn: { value: on } },
      vertexShader: 'attribute float aCar; uniform float uOn[' + Math.max(4, list.length) + ']; varying float vOn; void main(){ vOn = uOn[int(aCar + 0.5)]; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vOn; void main(){ if (vOn < 0.5) discard; gl_FragColor = vec4(1.6, 0.8, 0.12, 1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'blinker'; mesh.visible = false;
    if (!this.turbo) this.group.add(mesh);
    this.carList = list;
    return {
      update: (dt) => {
        let any = false;
        for (let i = 0; i < list.length; i++) {
          const L = list[i];
          if (L.alarm > 0) {
            L.alarm -= dt; any = true;
            on[i] = (Math.floor(this.t * 2.6) % 2) ? 1 : 0;
            const b = L.box, pos = _v.set((b.min[0] + b.max[0]) / 2, b.min[1] + 1, (b.min[2] + b.max[2]) / 2);
            this._posLoop('car' + i, 'alarm', pos.clone(), 70, { volume: 0.5, ref: 4, reverb: 0.35, maxDist: 70 }, true);
            if (L.alarm <= 0) { on[i] = 0; this._stopLoop('car' + i); }
          } else if (on[i]) on[i] = 0;
        }
        mesh.visible = any;
      },
      boom: (pos) => { for (const L of list) { const b = L.box; if (Math.hypot((b.min[0] + b.max[0]) / 2 - pos.x, (b.min[2] + b.max[2]) / 2 - pos.z) < 22) this._alarm(L); } },
    };
  }
  _alarm(L) { L.alarm = L.alarm <= 0 ? 16 : Math.max(L.alarm, 10); }

  // ================================================================= Dinge zum Zerschiessen (Flaschen, Glaeser, Dosen, Eimer, Kuerbisse, Melonen, Entchen ...)
  // Daten: LIFE.items = [Art, x, y, z] (y = Oberkante der Auflage, Weltmeter), optional [.., yaw]. Eine InstancedMesh je Art = ein Zeichenaufruf je Art.
  //   glas     zerspringt (Splitter + Klirren)            bottle bottle2 bottle3 glass jar
  //   keramik  zerspringt, heller Scherben                mug
  //   dose     fliegt vom Treffer weg und scheppert       can (Farbe je Instanz), bucket (Eimer: schwerer, dumpfer)
  //   frucht   platzt (Saft + Brocken)                    pumpkin melon
  _items() {
    const items = (this.cfg.items || []).concat(this.cfg.eggs || []);
    if (!items.length) return null;
    // half = Treffer-Kollisionskoerper (etwas dicker als das Ding, damit man es auch trifft), cy = Mitte ueber der Auflage
    const defs = {
      bottle: { geo: () => LM.bottleGeometry([0.08, 0.3, 0.14]), half: [0.05, 0.155, 0.05], cy: 0.15, kind: 'glas', rgb: [0.35, 0.8, 0.5] },
      bottle2: { geo: () => LM.bottleGeometry([0.32, 0.17, 0.06]), half: [0.05, 0.155, 0.05], cy: 0.15, kind: 'glas', rgb: [0.7, 0.45, 0.2] },
      bottle3: { geo: () => LM.bottleGeometry([0.62, 0.74, 0.82], 1.12, 0.95), half: [0.05, 0.17, 0.05], cy: 0.168, kind: 'glas', rgb: [0.75, 0.88, 0.95] },
      glass: { geo: () => LM.glassGeometry(), half: [0.045, 0.055, 0.045], cy: 0.05, kind: 'glas', rgb: [0.75, 0.85, 0.9] },
      jar: { geo: () => LM.jarGeometry(), half: [0.055, 0.078, 0.055], cy: 0.075, kind: 'glas', rgb: [0.7, 0.85, 0.8] },
      mug: { geo: () => LM.mugGeometry(), half: [0.055, 0.05, 0.05], cy: 0.045, kind: 'keramik', rgb: [0.93, 0.91, 0.86] },
      can: { geo: () => LM.canGeometry(), half: [0.045, 0.066, 0.045], cy: 0.062, kind: 'dose', rgb: [0.8, 0.82, 0.85], tint: true, r: 0.034 },
      bucket: { geo: () => LM.bucketGeometry(), half: [0.12, 0.125, 0.12], cy: 0.12, kind: 'eimer', rgb: [0.4, 0.44, 0.46], r: 0.11 },
      pumpkin: { geo: () => LM.pumpkinGeometry(), half: [0.17, 0.14, 0.17], cy: 0.14, kind: 'frucht', rgb: [0.9, 0.4, 0.05] },
      melon: { geo: () => LM.melonGeometry(), half: [0.15, 0.12, 0.19], cy: 0.12, kind: 'frucht', rgb: [0.85, 0.15, 0.2] },
      golden: { geo: () => LM.pumpkinGeometry([1.0, 0.72, 0.12], 8, 0.14, 0.8), half: [0.14, 0.12, 0.14], cy: 0.12, kind: 'gold', rgb: [1, 0.8, 0.2] },
      duck: { geo: () => duckGeo(), half: [0.05, 0.05, 0.06], cy: 0.05, kind: 'ente', rgb: [1, 0.85, 0.1] },
    };
    const CAN_COLORS = [[1.0, 0.25, 0.2], [0.25, 0.5, 1.0], [0.9, 0.9, 0.92], [0.3, 0.85, 0.35], [1.0, 0.8, 0.15], [0.7, 0.3, 0.9]];
    const by = {};
    for (const it of items) { if (!defs[it[0]]) continue; (by[it[0]] = by[it[0]] || []).push(it); }
    const all = [];
    for (const [type, list] of Object.entries(by)) {
      const def = defs[type];
      const glossy = def.kind === 'glas' || def.kind === 'keramik' || def.kind === 'dose' || def.kind === 'eimer';
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: def.kind === 'glas' ? 0.12 : glossy ? 0.35 : 0.6, metalness: def.kind === 'glas' || def.kind === 'dose' || def.kind === 'eimer' ? 0.35 : 0.0, envMapIntensity: glossy ? 1.6 : 0.5 });
      const mesh = new THREE.InstancedMesh(def.geo(), mat, list.length);
      mesh.castShadow = false; mesh.receiveShadow = true; mesh.name = 'ding_' + type;
      mesh.frustumCulled = !(def.kind === 'dose' || def.kind === 'eimer');          // fliegende Dosen verlassen die Huelle
      this.group.add(mesh);
      list.forEach((it, i) => {
        const x = it[1], y = it[2], z = it[3], yaw = typeof it[4] === 'number' ? it[4] : rnd(0, TAU);
        _q.setFromEuler(_e.set(0, yaw, 0)); _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
        mesh.setMatrixAt(i, _m);
        if (def.tint) { const c = CAN_COLORS[(((i * 5 + Math.floor(x * 7 + z * 3)) % CAN_COLORS.length) + CAN_COLORS.length) % CAN_COLORS.length]; mesh.setColorAt(i, new THREE.Color(c[0], c[1], c[2])); }
        const L = { type, kind: def.kind, def, i, mesh, dead: false, x, y, z, yaw, rgb: def.rgb, hit: (self, pt, dir) => this._itemHit(self, pt, dir) };
        this._addCol(new THREE.Vector3(x, y + def.cy, z), new THREE.Vector3(def.half[0], def.half[1], def.half[2]), L, def.kind === 'frucht' ? 'cardboard' : def.kind === 'dose' || def.kind === 'eimer' ? 'metal' : 'concrete');
        all.push(L);
      });
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    this.itemList = all;
    this.flying = [];
    return {
      update: (dt) => { if (this.flying.length) this._flyUpdate(dt); },
      boom: (pos) => {
        for (const L of all) if (!L.dead && Math.hypot(L.x - pos.x, L.z - pos.z) < 9 && Math.abs(L.y - pos.y) < 6) {
          const dx = L.x - pos.x, dz = L.z - pos.z, d = Math.hypot(dx, dz) || 1;
          this._itemHit(L, _v.set(L.x, L.y + 0.1, L.z), { x: dx / d, y: 0.4, z: dz / d, boom: true });
        }
      },
    };
  }
  _itemHit(L, pt, dir) {
    if (L.dead) return false;
    const floor = this._floorOf(L.x, L.y, L.z);
    const p = { x: L.x, y: L.y + 0.1, z: L.z };
    if (L.kind === 'ente') { this._snd('duck', p, 1, 30); return false; }       // Ente quietscht, bleibt heil
    L.dead = true;
    this._delCol(L);
    if (L.kind === 'dose' || L.kind === 'eimer') { this._launch(L, dir); this.noise(_v.set(p.x, p.y, p.z), 10, 'item'); return true; }
    L.mesh.setMatrixAt(L.i, ZERO); L.mesh.instanceMatrix.needsUpdate = true;
    if (L.kind === 'glas' || L.kind === 'keramik') {
      const big = L.type !== 'glass' && L.type !== 'mug';
      this._shards(p.x, p.y + 0.1, p.z, big ? 26 : 12, L.rgb, 2.6, floor);
      if (L.kind === 'keramik') this._snd('bottle', p, 0.9, 40, { rate: 1.35, reverb: 0.2 });
      else this._snd(L.type === 'glass' ? 'glass' : 'bottle', p, 1, 45, { reverb: 0.3 });
    } else if (L.kind === 'gold') {
      this._shards(p.x, p.y + 0.1, p.z, 30, [1, 0.8, 0.2], 3, floor, 1);
      this._sparks(p.x, p.y + 0.1, p.z, 40);
      this._snd('fanfare', null, 0.7, 0);
      if (this.game.hud && this.game.hud.feed) { try { this.game.hud.feed('GEHEIMNIS ENTDECKT · GOLDENER KÜRBIS'); } catch (e) { /* egal */ } }
    } else {
      // Brocken + Saft
      const col = L.type === 'melon' ? [[0.7, 0.1, 0.12], [0.2, 0.5, 0.2]] : [[0.9, 0.4, 0.05], [0.8, 0.55, 0.1]];
      for (let i = 0; i < 26; i++) {
        const c = col[i % 2], a = rnd(0, TAU), sp = rnd(0.6, 2.8);
        this.fxN.emit(p.x, p.y, p.z, Math.cos(a) * sp, rnd(0.8, 3), Math.sin(a) * sp, rnd(4, 8), rnd(0.03, 0.07), 0.03, c[0], c[1], c[2], 0.95, 2, 9.5, 0.4, floor, rnd(-6, 6), 0, 1);
      }
      for (let i = 0; i < 5; i++) this.fxN.emit(p.x, p.y, p.z, rnd(-0.5, 0.5), rnd(0.2, 0.8), rnd(-0.5, 0.5), 0.9, 0.1, 0.5, col[0][0], col[0][1], col[0][2], 0.35, 0, 0, 2, -1e9, 0, 0, 0);
      this._snd('splat', p, 1, 35);
    }
    this.noise(_v.set(p.x, p.y, p.z), 9, 'item');
    return true;
  }

  // Dose/Eimer: fliegt in Schussrichtung weg, hopst und scheppert, bleibt liegen (kein Kollisionskoerper mehr)
  _launch(L, dir) {
    const heavy = L.kind === 'eimer', cy = L.def.cy;
    const sp = heavy ? rnd(2.2, 3.4) : rnd(4.2, 6.8);
    let dx, dy, dz;
    if (dir) { dx = dir.x; dy = dir.y; dz = dir.z; } else { const a = rnd(0, TAU); dx = Math.cos(a); dy = 0; dz = Math.sin(a); }
    const hl = Math.hypot(dx, dz) || 1;
    L.f = { x: L.x, y: L.y + cy, z: L.z, vx: dx / hl * sp * (dir && dir.boom ? 1.5 : 1) + rnd(-0.5, 0.5), vz: dz / hl * sp * (dir && dir.boom ? 1.5 : 1) + rnd(-0.5, 0.5),
      vy: Math.max(0, dy) * sp * 0.4 + (heavy ? rnd(1.4, 2.2) : rnd(2.8, 4.4)) * (dir && dir.boom ? 1.6 : 1),
      ax: rnd(0, TAU), az: rnd(0, TAU), wx: rnd(-16, 16) * (heavy ? 0.35 : 1), wz: rnd(-16, 16) * (heavy ? 0.35 : 1), yaw: L.yaw, bounces: 0, t: 0 };
    this.flying.push(L);
    this._clang(L, 1);
    this._sparks(L.x, L.y + cy, L.z, 4);
  }
  _clang(L, v) {
    const f = L.f;
    this._snd('can', { x: f.x, y: f.y, z: f.z }, 0.55 * v + 0.3, 40, { rate: L.kind === 'eimer' ? rnd(0.5, 0.62) : rnd(0.92, 1.12), reverb: 0.22 });
  }
  _flyUpdate(dt) {
    const g = 9.8;
    for (let k = this.flying.length - 1; k >= 0; k--) {
      const L = this.flying[k], f = L.f, def = L.def, cy = def.cy;
      f.t += dt;
      f.vy -= g * dt;
      let nx = f.x + f.vx * dt, ny = f.y + f.vy * dt, nz = f.z + f.vz * dt;
      const sp = Math.hypot(f.vx, f.vz);
      if (sp > 0.3) {                                                    // gegen Waende pruefen
        _v.set(f.x, f.y, f.z); _p.set(f.vx / sp, 0, f.vz / sp);
        const h = this.level.physics.ray(_v, _p, sp * dt + def.r + 0.02, { filter: G.WORLD });
        if (h) { const d = f.vx * h.normal.x + f.vz * h.normal.z; f.vx = (f.vx - 1.6 * d * h.normal.x) * 0.55; f.vz = (f.vz - 1.6 * d * h.normal.z) * 0.55; nx = f.x; nz = f.z; this._clang(L, 0.6); f.wx *= -0.6; f.wz *= -0.6; }
      }
      const fl = this._floorOf(nx, f.y + 0.4, nz);
      let rest = false;
      if (ny - def.r <= fl) {
        ny = fl + def.r;
        if (-f.vy > 1.3 && f.bounces < 4) { f.vy = -f.vy * 0.38; f.vx *= 0.62; f.vz *= 0.62; f.wx *= 0.5; f.wz *= 0.5; f.bounces++; this._clang(L, Math.min(1, -f.vy / 3 + 0.4)); }
        else { f.vy = 0; f.vx *= Math.max(0, 1 - 5 * dt); f.vz *= Math.max(0, 1 - 5 * dt); f.wx *= 0.9; f.wz *= 0.9; if (Math.hypot(f.vx, f.vz) < 0.14) rest = true; }
      }
      f.x = nx; f.y = ny; f.z = nz; f.ax += f.wx * dt; f.az += f.wz * dt;
      if (f.t > 6) { rest = true; f.y = Math.max(fl + def.r, f.y); }
      if (rest) { f.ax = 0; f.az = Math.PI / 2; f.y = fl + def.r; }
      // Matrix: Mittelpunkt f, Drehung (ax, yaw, az); die Geometrie hat ihren Ursprung am Boden, also um cy verschieben
      _q.setFromEuler(_e.set(f.ax, f.yaw, f.az, 'YXZ')); _m.compose(_p.set(f.x, f.y, f.z), _q, _s.set(1, 1, 1));
      _m.multiply(_m2.makeTranslation(0, -cy, 0));
      L.mesh.setMatrixAt(L.i, _m); L.mesh.instanceMatrix.needsUpdate = true;
      if (rest) { this.flying.splice(k, 1); L.f = null; }
    }
  }

  // ================================================================= Fensterscheiben
  _panes() {
    const list = this.cfg.panes || [];
    if (!list.length || this.turbo || this.detail < 1) return null;
    const mat = new THREE.MeshStandardMaterial({ color: 0x9db4c2, transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0.8, envMapIntensity: 1.8, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, list.length);
    mesh.name = 'scheiben'; mesh.frustumCulled = true; mesh.renderOrder = 3;
    const ps = [];
    list.forEach((w, i) => {
      // w: { p:[x,y,z] Mitte, w, h, axis:'x'|'z' (Wand laeuft entlang) }
      _q.setFromEuler(_e.set(0, w.axis === 'x' ? 0 : Math.PI / 2, 0)); _m.compose(_p.set(w.p[0], w.p[1], w.p[2]), _q, _s.set(w.w, w.h, 1));
      mesh.setMatrixAt(i, _m);
      const L = { type: 'pane', i, dead: false, w, hit: (self, pt) => this._paneBreak(self, pt, mesh) };
      const half = w.axis === 'x' ? new THREE.Vector3(w.w / 2, w.h / 2, 0.02) : new THREE.Vector3(0.02, w.h / 2, w.w / 2);
      this._addCol(new THREE.Vector3(w.p[0], w.p[1], w.p[2]), half, L, 'concrete');
      ps.push(L);
    });
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
    this.group.add(mesh);
    this.paneList = ps;
    return {
      boom: (pos) => { for (const L of ps) if (!L.dead && Math.hypot(L.w.p[0] - pos.x, L.w.p[2] - pos.z) < 16 && Math.abs(L.w.p[1] - pos.y) < 8) this._paneBreak(L, null, mesh); },
    };
  }
  _paneBreak(L, pt, mesh) {
    if (L.dead) return false;
    L.dead = true;
    mesh.setMatrixAt(L.i, ZERO); mesh.instanceMatrix.needsUpdate = true;
    this._delCol(L);
    const w = L.w, floor = this._floorOf(w.p[0], w.p[1] - w.h / 2, w.p[2]);
    const n = 34;
    const out = w.axis === 'x' ? [0, 1] : [1, 0];
    for (let i = 0; i < n; i++) {
      const u = rnd(-0.5, 0.5) * w.w, v = rnd(-0.5, 0.5) * w.h, side = (Math.random() < 0.5 ? 1 : -1);
      const x = w.p[0] + (w.axis === 'x' ? u : 0), z = w.p[2] + (w.axis === 'x' ? 0 : u), y = w.p[1] + v, sp = rnd(0.4, 2.4) * side;
      this.fxN.emit(x, y, z, out[0] * sp + rnd(-0.3, 0.3), rnd(-0.2, 1), out[1] * sp + rnd(-0.3, 0.3), rnd(3.5, 7), rnd(0.025, 0.07), 0.025, 0.6, 0.78, 0.85, 0.85, 3, 9.5, 0.4, floor, rnd(-8, 8), 0, 1);
    }
    this._snd('glass', { x: w.p[0], y: w.p[1], z: w.p[2] }, 1, 60, { reverb: 0.35 });
    this.noise(_v.set(w.p[0], w.p[1], w.p[2]), 14, 'item');
    return true;
  }

  // ================================================================= Feuerloescher und Faesser
  _extinguishers() {
    const list = this.cfg.extinguishers || [], g = this.level.kit && this.level.kit.ph_korean_fire_extinguisher_01;
    if (!list.length) return null;
    const act = [];
    for (const e of list) {
      const [x, z, y, yaw] = [e[0], e[1], e[2] || 0, e[3] || 0];
      if (g) this.level.place(g, { pos: [x, y, z], rotY: yaw, fit: { axis: 'y', size: 0.52 }, collider: 'none' });
      const L = { type: 'extinguisher', t: 0, used: false, x, y, z, hit: (self, pt) => { if (!self.used) { self.used = true; self.t = 3.6; this._snd('hiss', { x, y: y + 0.5, z }, 0.9, 40); } return false; } };
      this._addCol(new THREE.Vector3(x, y + 0.27, z), new THREE.Vector3(0.1, 0.27, 0.1), L, 'metal');
      act.push(L);
    }
    return {
      update: (dt) => {
        for (const L of act) {
          if (L.t <= 0) continue;
          L.t -= dt;
          const dx = Math.sin(L.dirYaw ?? (L.dirYaw = rnd(0, TAU))), dz = Math.cos(L.dirYaw);
          for (let i = 0; i < 2; i++) this._puff(L.x, L.y + 0.5, L.z, dx * rnd(1.5, 3.2) + rnd(-0.4, 0.4), rnd(-0.1, 0.5), dz * rnd(1.5, 3.2) + rnd(-0.4, 0.4), 0.15, rnd(0.8, 1.6), rnd(1.4, 2.6), [0.78, 0.8, 0.84], 0.24);
        }
      },
      boom: (pos) => { for (const L of act) if (!L.used && Math.hypot(L.x - pos.x, L.z - pos.z) < 7) L.hit(L); },
    };
  }

  _barrels() {
    const list = this.cfg.barrels || [], g = this.level.kit && this.level.kit.ph_barrel_01;
    if (!list.length) return null;
    const act = [];
    for (const e of list) {
      const [x, z, y] = [e[0], e[1], e[2] || 0];
      if (g) this.level.place(g, { pos: [x, y, z], rotY: rnd(0, TAU), fit: { axis: 'y', size: 0.9 }, collider: 'none' });
      const L = { type: 'barrel', t: 0, x, y, z, hit: (self, pt) => { self.t = Math.min(4, self.t + 2.2); self.py = pt ? pt.y : y + 0.5; this._snd('hiss', { x, y: y + 0.5, z }, 0.35, 25, { rate: 0.8 }); return false; } };
      this._addCol(new THREE.Vector3(x, y + 0.45, z), new THREE.Vector3(0.3, 0.45, 0.3), L, 'metal');
      act.push(L);
    }
    return {
      update: (dt) => {
        for (const L of act) {
          if (L.t <= 0) continue;
          L.t -= dt;
          this._puff(L.x + rnd(-0.1, 0.1), L.py || L.y + 0.5, L.z + rnd(-0.1, 0.1), rnd(-0.2, 0.2), rnd(0.3, 0.8), rnd(-0.2, 0.2), 0.12, 0.7, rnd(1.5, 2.4), [0.42, 0.4, 0.38], 0.16);
        }
      },
    };
  }
}

// kleine gelbe Quietscheente (Easter Egg)
function duckGeo() {
  const m = new LM.Mesher(), y = [1, 0.82, 0.1], o = [1, 0.5, 0.05];
  m.ellipsoid(0, 0.04, 0, 0.042, 0.036, 0.058, y, 0, [0, 0, 0], 0, 8, 5);
  m.ellipsoid(0, 0.082, 0.038, 0.025, 0.026, 0.026, y, 0, [0, 0, 0], 0, 7, 4);
  m.coneZ(0, 0.08, 0.06, 0.012, 0.025, o, 0, [0, 0, 0], 0, 5);
  m.ellipsoid(0, 0.045, -0.058, 0.02, 0.02, 0.02, y, 0, [0, 0, 0], 0, 6, 3);
  const g = m.geometry();
  g.setAttribute('color', g.attributes.aCol);
  for (const k of ['aCol', 'aPart', 'aPivot', 'aSide']) g.deleteAttribute(k);
  return g;
}
