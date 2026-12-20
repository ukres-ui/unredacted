import * as THREE from 'three';

// Tonanlage (UE: MetaSounds + Submixe + Convolution Reverb + Attenuation mit Luftdaempfung).
// - echte Aufnahmen (Freesound, CC0), je Ereignis mehrere Varianten mit leichter Tonhoehen-Streuung
// - 3D-Ton mit HRTF, Entfernungsdaempfung, Luftdaempfung (Hoehen weg) und Schallverzoegerung (343 m/s)
// - Faltungshall mit echten Raumimpulsantworten: Halle innen / Hof aussen, je nach Spielerposition
// - Betaeubung nach Explosionen: Tiefpass + Tinnitus
const SPEED_OF_SOUND = 343;
const _v = new THREE.Vector3();

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();   // name -> [AudioBuffer]
    this.manifest = null;
    this.listener = new THREE.Object3D();
    this.indoor = 0;            // 0 = draussen, 1 = in der Halle
    this.loops = {};
    this.volume = 0.85;
    this.lastPlay = new Map();
  }

  async load(baseUrl, onEach) {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    // Signalweg
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -10; this.comp.knee.value = 8; this.comp.ratio.value = 6;
    this.comp.attack.value = 0.002; this.comp.release.value = 0.18;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000; this.muffle.Q.value = 0.5;
    this.muffle.connect(this.comp); this.comp.connect(this.master); this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.muffle);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.55; this.amb.connect(this.muffle);
    this.verbIn = ctx.createGain(); this.verbOut = ctx.createGain(); this.verbOut.gain.value = 0.9;
    this.verbIndoor = ctx.createConvolver(); this.verbOutdoor = ctx.createConvolver();
    this.gIndoor = ctx.createGain(); this.gOutdoor = ctx.createGain();
    this.verbIn.connect(this.verbIndoor); this.verbIn.connect(this.verbOutdoor);
    this.verbIndoor.connect(this.gIndoor); this.verbOutdoor.connect(this.gOutdoor);
    this.gIndoor.connect(this.verbOut); this.gOutdoor.connect(this.verbOut);
    this.verbOut.connect(this.muffle);

    const mres = await fetch(baseUrl + 'manifest.json');
    this.manifest = await mres.json();
    const jobs = [];
    const all = Object.entries(this.manifest);
    for (const [name, files] of all) {
      for (const f of files) {
        jobs.push(fetch(baseUrl + f).then((r) => r.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab)).then((buf) => {
          if (!this.buffers.has(name)) this.buffers.set(name, []);
          this.buffers.get(name).push(buf);
          if (onEach) onEach();
        }).catch((e) => console.warn('Ton fehlt', f, e)));
      }
    }
    const irs = ['ir_indoor', 'ir_outdoor'].map((n) => fetch(baseUrl + n + '.ogg').then((r) => r.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab)).catch((e) => { console.warn('Hall fehlt', n, e); return null; }));
    const [irIn, irOut] = await Promise.all(irs);
    if (irIn) this.verbIndoor.buffer = irIn;
    if (irOut) this.verbOutdoor.buffer = irOut;
    await Promise.all(jobs);
    this.setIndoor(0, true);
  }

  count() { let n = 0; for (const f of Object.values(this.manifest || {})) n += f.length; return n + 2; }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setIndoor(x, instant = false) {
    this.indoor = x;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const tc = instant ? 0.001 : 0.4;
    this.gIndoor.gain.setTargetAtTime(0.75 * x, t, tc);
    this.gOutdoor.gain.setTargetAtTime(0.5 * (1 - x), t, tc);
  }

  updateListener(camera) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    camera.getWorldPosition(_v);
    this.listener.position.copy(_v);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(_v.x, t); l.positionY.setValueAtTime(_v.y, t); l.positionZ.setValueAtTime(_v.z, t);
      l.forwardX.setValueAtTime(f.x, t); l.forwardY.setValueAtTime(f.y, t); l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(u.x, t); l.upY.setValueAtTime(u.y, t); l.upZ.setValueAtTime(u.z, t);
    } else {
      l.setPosition(_v.x, _v.y, _v.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  // Zusaetzliche Toene, die es nicht als Aufnahme gibt: Glasscherben unter den Schuhen (knirschen + klirren)
  synthExtras() {
    if (!this.ctx) return;
    const ctx = this.ctx, sr = ctx.sampleRate;
    const list = [];
    for (let v = 0; v < 5; v++) {
      const len = Math.floor(sr * (0.16 + Math.random() * 0.08));
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      // viele kurze, helle Knackser (Splitter brechen) mit leisem Rauschteppich
      let lp = 0;
      for (let i = 0; i < len; i++) { const n = Math.random() * 2 - 1; lp += (n - lp) * 0.6; d[i] = (n - lp) * 0.05 * Math.exp(-i / (sr * 0.06)); }
      const clicks = 18 + Math.floor(Math.random() * 14);
      for (let c = 0; c < clicks; c++) {
        const at = Math.floor(Math.pow(Math.random(), 1.6) * len * 0.85);
        const f = 2500 + Math.random() * 6500, amp = 0.15 + Math.random() * 0.45, dec = sr * (0.002 + Math.random() * 0.01);
        for (let i = 0; i < dec * 5 && at + i < len; i++) d[at + i] += Math.sin((i / sr) * f * Math.PI * 2) * amp * Math.exp(-i / dec);
      }
      let mx = 0;
      for (let i = 0; i < len; i++) mx = Math.max(mx, Math.abs(d[i]));
      for (let i = 0; i < len; i++) d[i] *= 0.85 / (mx || 1);
      list.push(buf);
    }
    this.buffers.set('glass_step', list);
  }

  pick(name) {
    const list = this.buffers.get(name);
    if (!list || !list.length) return null;
    // nicht zweimal hintereinander dieselbe Variante
    let i = Math.floor(Math.random() * list.length);
    const last = this.lastPlay.get(name);
    if (list.length > 1 && i === last) i = (i + 1) % list.length;
    this.lastPlay.set(name, i);
    return list[i];
  }

  /**
   * Ton abspielen.
   * opts: pos (Vector3, sonst 2D), volume, pitch (Streuung +-), rate, reverb (Anteil Hall), delay (Schall laeuft),
   *       maxDist, lowpass (Hz), bus ('sfx'|'amb')
   */
  play(name, opts = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const buf = opts.buffer || this.pick(name);
    if (!buf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const spread = opts.pitch ?? 0.06;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * spread);
    const g = ctx.createGain();
    let vol = opts.volume ?? 1;
    let node = src;
    let delay = 0;
    let dist = 0;
    if (opts.pos) {
      dist = this.listener.position.distanceTo(opts.pos);
      const maxD = opts.maxDist ?? 60;
      if (dist > maxD * 1.6) return null;
      // Luftdaempfung: hohe Frequenzen verschwinden mit der Entfernung
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.max(900, Math.min(opts.lowpass ?? 20000, 20000 / (1 + dist * 0.045)));
      node.connect(lp); node = lp;
      const p = ctx.createPanner();
      p.panningModel = dist < 25 ? 'HRTF' : 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = opts.ref ?? 2.0;
      p.rolloffFactor = opts.rolloff ?? 1.0;
      p.maxDistance = 10000;
      p.positionX.value = opts.pos.x; p.positionY.value = opts.pos.y; p.positionZ.value = opts.pos.z;
      node.connect(p); node = p;
      if (opts.delay !== false) delay = Math.min(0.6, dist / SPEED_OF_SOUND);
    } else if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = opts.lowpass;
      node.connect(lp); node = lp;
    }
    g.gain.value = vol;
    node.connect(g);
    g.connect(opts.direct ? this.comp : (opts.bus === 'amb' ? this.amb : this.sfx));
    const rv = opts.reverb ?? 0.12;
    if (rv > 0) {
      const sg = ctx.createGain();
      // entfernte Quellen sind relativ halliger
      sg.gain.value = rv * vol * (opts.pos ? Math.min(2.0, 0.6 + dist * 0.03) : 1);
      g.connect(sg); sg.connect(this.verbIn);
      // Hallanteil nimmt mit der Lautstaerke nicht so stark ab wie der Direktschall
      if (opts.pos) sg.gain.value *= 1 + Math.min(3, dist / 25);
    }
    src.start(ctx.currentTime + delay + (opts.offset ?? 0));
    if (opts.loop) src.loop = true;
    return { src, gain: g };
  }

  // Dauerschleife (Ambiente, Atmen, Ausruestung)
  loop(key, name, volume, bus = 'sfx') {
    if (!this.ctx) return;
    if (this.loops[key]) return this.loops[key];
    const buf = this.pick(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = volume;
    src.connect(g); g.connect(bus === 'amb' ? this.amb : this.sfx);
    src.start();
    this.loops[key] = { src, gain: g };
    return this.loops[key];
  }
  setLoopVolume(key, v, tc = 0.15) {
    const l = this.loops[key];
    if (l) l.gain.gain.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  // Explosion in der Naehe: Gehoer weg, Pfeifen
  stun(amount, seconds) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.muffle.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(250, 900 - amount * 650), t);
    f.setTargetAtTime(20000, t + seconds * 0.45, seconds * 0.35);
    this.sfx.gain.cancelScheduledValues(t);
    this.sfx.gain.setValueAtTime(0.35, t);
    this.sfx.gain.setTargetAtTime(1.0, t + seconds * 0.3, seconds * 0.3);
    const r = this.play('tinnitus', { volume: 0.22 * amount, pitch: 0, reverb: 0, direct: true });
    if (r) {
      r.gain.gain.setValueAtTime(0.22 * amount, t);
      r.gain.gain.setTargetAtTime(0.0001, t + seconds * 0.5, seconds * 0.3);
    }
  }
}
