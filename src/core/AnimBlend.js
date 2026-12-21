import * as THREE from 'three';

// Kleine Mischpult-Klasse fuer three.js-Animationen (UE: Anim Graph mit Slot fuer Montages).
// - eine Grundschleife (Idle/Gehen/Rennen) mit weicher Ueberblendung
// - Einmal-Clips (Schuss, Nachladen, Treffer) legen sich darueber und blenden wieder aus
// - Teilstuecke eines langen Clips (Messer) ueber start/end in Sekunden
export class AnimBlend {
  constructor(root, clips, { rename = null } = {}) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = new Map();
    for (const c of clips) {
      const name = rename ? rename(c.name) : c.name;
      this.clips.set(name, c);
    }
    this.loops = [];      // { action, weight, target, fade, name, start, end }
    this.once = null;     // { action, weight, fadeIn, fadeOut, end, start, hold, dying, name, onEnd }
    this.dyingOnce = [];
    this.cache = new Map();
  }

  has(name) { return this.clips.has(name); }
  duration(name) { const c = this.clips.get(name); return c ? c.duration : 0; }

  _action(name, start = 0, end = -1) {
    const key = `${name}|${start}|${end}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let clip = this.clips.get(name);
    if (!clip) return null;
    if (start > 0 || end > 0) {
      // Teilstueck als eigener Clip (Zeiten verschieben)
      const e = end > 0 ? end : clip.duration;
      clip = clip.clone();
      for (const t of clip.tracks) {
        const times = [], vals = [];
        const size = t.getValueSize();
        for (let i = 0; i < t.times.length; i++) {
          const tt = t.times[i];
          if (tt >= start - 1e-4 && tt <= e + 1e-4) {
            times.push(tt - start);
            for (let k = 0; k < size; k++) vals.push(t.values[i * size + k]);
          }
        }
        if (times.length === 0) { times.push(0); for (let k = 0; k < size; k++) vals.push(t.values[k]); }
        t.times = new Float32Array(times);
        t.values = new Float32Array(vals);
      }
      clip.duration = e - start;
      clip.name = key;
    }
    const a = this.mixer.clipAction(clip);
    a.enabled = true;
    this.cache.set(key, a);
    return a;
  }

  setLoop(name, { fade = 0.25, rate = 1, start = 0, end = -1, sync = false } = {}) {
    const cur = this.loops.find((l) => l.target > 0);
    if (cur && !cur.mixed && cur.name === name && cur.start === start) { cur.action.timeScale = rate; return; }
    const a = this._action(name, start, end);
    if (!a) return;
    for (const l of this.loops) { l.target = 0; l.fade = fade; }
    let l = this.loops.find((x) => x.action === a);
    if (!l) {
      l = { action: a, weight: this.loops.length ? 0 : 1, target: 1, fade, name, start };
      this.loops.push(l);
      a.reset();
      a.setLoop(THREE.LoopRepeat, Infinity);
      // Gangart-Wechsel: Phase uebernehmen, damit die Fuesse nicht springen
      if (sync && cur) a.time = (cur.action.time / Math.max(cur.action.getClip().duration, 1e-3)) * a.getClip().duration;
      a.play();
    } else {
      l.target = 1; l.fade = fade; l.mixed = false;
      if (!a.isRunning()) a.play();
    }
    a.timeScale = rate;
  }

  // Gangart-Mischung mit gemeinsamer Phase (0..1): items = [{ name, w, off, free }].
  // Phasen-Clips laufen nicht selbst, ihre Zeit wird aus der Phase gesetzt (Schrittlaenge passt so exakt zur Geschwindigkeit,
  // die Beine laufen beim Mischen im Gleichschritt). free = laeuft frei (Stand/Idle). Weiche Gewichte rechnet der Aufrufer.
  setMix(items, phase, fade = 0.2) {
    this.phase = phase;
    this.mixItems = items;
    for (const l of this.loops) if (!l.mixed || !items.some((i) => i.name === l.name)) { l.target = 0; l.fade = fade; }
    for (const it of items) {
      if (it.w <= 0.002 && !this.loops.some((l) => l.mixed && l.name === it.name)) continue;
      const a = this._action(it.name);
      if (!a) continue;
      let l = this.loops.find((x) => x.action === a);
      if (!l) {
        l = { action: a, weight: 0, target: it.w, fade, name: it.name, start: 0, mixed: true, off: it.off || 0, free: !!it.free };
        this.loops.push(l);
        a.reset();
        a.setLoop(THREE.LoopRepeat, Infinity);
        a.timeScale = l.free ? 1 : 0;
        a.play();
        if (!this.loops.some((x) => x !== l && x.weight > 0)) l.weight = it.w;   // erste Schleife: sofort da
      }
      l.mixed = true; l.off = it.off || 0; l.free = !!it.free; l.target = it.w; l.fade = fade;
      a.timeScale = l.free ? 1 : 0;
    }
  }

  setRate(rate) { const cur = this.loops.find((l) => l.target > 0); if (cur) cur.action.timeScale = rate; }
  // Phase (0..1) der aktuellen Schleife, z. B. fuer Humpeln
  get loopPhase() {
    const cur = this.loops.find((l) => l.target > 0);
    if (!cur) return 0;
    const d = cur.action.getClip().duration;
    return d > 0 ? (cur.action.time % d) / d : 0;
  }
  get loopName() { const cur = this.loops.find((l) => l.target > 0); return cur ? cur.name : null; }

  playOnce(name, { fadeIn = 0.06, fadeOut = 0.15, rate = 1, start = 0, end = -1, hold = false, onEnd = null } = {}) {
    const a = this._action(name, start, end);
    if (!a) return null;
    // gleicher Clip nochmal (z. B. Dauerfeuer): die alte Ausblend-Kopie darf die neu gestartete Action nicht abwuergen
    this.dyingOnce = this.dyingOnce.filter((o) => o.action !== a);
    if (this.once && this.once.action === a) this.once = null;
    if (this.once) { this.once.dying = true; this.once.fadeOut = Math.max(0.04, fadeIn); this.dyingOnce.push(this.once); }
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = rate;
    a.play();
    this.once = { action: a, weight: fadeIn <= 0.001 ? 1 : 0, fadeIn, fadeOut, hold, dying: false, name, onEnd };
    return this.once;
  }

  stopOnce(fadeOut = 0.15) { if (this.once) { this.once.dying = true; this.once.fadeOut = fadeOut; this.dyingOnce.push(this.once); this.once = null; } }

  get onceProgress() {
    if (!this.once) return -1;
    const d = this.once.action.getClip().duration;
    return d > 0 ? Math.min(1, this.once.action.time / d) : 1;
  }
  get onceName() { return this.once ? this.once.name : null; }
  get busy() { return !!this.once && !this.once.dying; }

  update(dt) {
    // Einmal-Clip
    let ow = 0;
    if (this.once) {
      const o = this.once;
      const d = o.action.getClip().duration;
      const left = d - o.action.time;
      if (!o.hold && (left <= o.fadeOut * Math.max(o.action.timeScale, 0.01) || !o.action.isRunning())) {
        o.dying = true;
        this.dyingOnce.push(o);
        this.once = null;
        if (o.onEnd) o.onEnd();
      } else {
        o.weight = o.fadeIn > 0.001 ? Math.min(1, o.weight + dt / o.fadeIn) : 1;
        ow = o.weight;
      }
    }
    for (const o of this.dyingOnce) {
      o.weight -= dt / Math.max(o.fadeOut, 0.01);
      if (o.weight <= 0) { o.weight = 0; o.action.stop(); }
      ow = Math.max(ow, o.weight * (this.once ? 0 : 1));
    }
    this.dyingOnce = this.dyingOnce.filter((o) => o.weight > 0);
    // Gewichte: Einmal-Clips oben, Schleifen teilen sich den Rest
    let onceSum = 0;
    if (this.once) { this.once.action.setEffectiveWeight(this.once.weight); onceSum += this.once.weight; }
    for (const o of this.dyingOnce) { o.action.setEffectiveWeight(o.weight); onceSum += o.weight; }
    onceSum = Math.min(1, onceSum);
    for (const l of this.loops) {
      if (l.target > l.weight) l.weight = Math.min(l.target, l.weight + dt / Math.max(l.fade, 0.01));
      else l.weight = Math.max(l.target, l.weight - dt / Math.max(l.fade, 0.01));
    }
    const sum = this.loops.reduce((s, l) => s + l.weight, 0) || 1;
    for (const l of this.loops) l.action.setEffectiveWeight((l.weight / sum) * (1 - onceSum));
    this.loops = this.loops.filter((l) => { if (l.weight <= 0 && l.target === 0) { l.action.stop(); return false; } return true; });
    // Phasen-Schleifen: Zeit aus der gemeinsamen Phase setzen (timeScale ist 0)
    for (const l of this.loops) {
      if (l.mixed && !l.free) {
        const d = l.action.getClip().duration;
        let ph = (this.phase + l.off) % 1;
        if (ph < 0) ph += 1;
        l.action.time = ph * d;
      }
    }
    this.mixer.update(dt);
  }
}
