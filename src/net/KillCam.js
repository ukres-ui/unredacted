import * as THREE from 'three';
import { WEAPON_IDS } from '../shared/Room.js';

// Kill-Cam: nach dem Tod laufen die letzten Sekunden noch einmal ab, gesehen mit den Augen des Gegners.
// Quelle sind die Bilder vom Server (net.snaps, 5 s Vorrat) und die gemeldeten Schuesse. Nur Anzeige: am Spiel aendert sich nichts,
// der Wiedereinstieg kommt wie immer vom Server und beendet die Aufnahme sofort.
const VOR = 0.9;                       // erst faellt man um, dann beginnt die Aufnahme (s)
const NACH = 0.35;                     // so viel nach dem Treffer ist noch zu sehen (Serverzeit)
const EYE = [1.6, 1.08, 0.36];         // Augenhoehe: stehen, hocken, liegen
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const V = () => new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class KillCam {
  constructor(game) {
    this.game = game;
    this.shots = [];                   // { T, ev }
    this.on = false; this.plan = null;
    const el = this.el = document.createElement('div');
    el.id = 'killcam';
    el.innerHTML = '<div class="kb top"><b>Kill-Cam</b></div><div class="kb bot"><div class="who"></div><div class="skip"><kbd>Linksklick</kbd> überspringen</div></div>';
    document.body.appendChild(el);
  }

  // Schuss merken (auch der eigene, dann sieht man sich selbst schiessen)
  shot(ev) {
    const T = this.game.net.serverT;
    this.shots.push({ T, ev });
    while (this.shots.length && T - this.shots[0].T > 6) this.shots.shift();
  }

  // eigener Tod: Aufnahme planen. info: { killer, name, farbe, waffe, head, hp }
  death(info) {
    this.stop();
    const g = this.game, id = info.killer;
    if (g.settings.get('killcam') === false || !id || id === g.net.myId || info.waffe === 'm67' || info.drone || !WEAPON_IDS.includes(info.waffe)) return;
    const resp = g.mode && g.mode.respawn ? g.mode.respawn : 6;
    const len = Math.min(3.4, resp - VOR - 0.15);
    if (len < 1.2) return;
    this.plan = { ...info, Td: g.net.serverT, at: performance.now() / 1000 + VOR, len };
    // Waffe des Gegners schon jetzt bereitstellen (Ego-Fassung mit Armen)
    this.fire = null;
    const wid = info.waffe === 'knife' ? null : info.waffe;
    if (wid) g.weapons.getFirearm(wid).then((f) => { if (this.plan && this.plan.waffe === wid) this.fire = f; }).catch(() => {});
  }
  get pending() { return !!this.plan; }

  _start() {
    const g = this.game, P = this.plan, net = g.net;
    this.snaps = net.snaps.slice();
    const t1 = P.Td + NACH;
    // Zeitlupe zum Schluss: die letzten 0,3 s vor dem Treffer und der Nachlauf mit halbem Tempo
    const slow = (0.3 + NACH) / 0.5;
    this.t = Math.max(this.snaps.length ? this.snaps[0].T : t1 - 1, P.Td - 0.3 - Math.max(0.4, P.len - slow));
    this.t1 = t1; this.end = P.at + P.len + 0.4;
    if (!this.snaps.length || !this.sample(P.killer)) { this.plan = null; return; }
    this.on = true; this.died = false;
    this.shotI = this.shots.findIndex((s) => s.T > this.t); if (this.shotI < 0) this.shotI = this.shots.length;
    const k = g.avatars.map.get(P.killer);
    if (k) k.hiddenForSpectate = true;
    // eigene Figur: der Gegner muss uns ja sehen
    const s = this.sample(net.myId);
    this.me = null;
    if (s) { const a = this.me = g.avatars.get(net.myId); a.hasTgt = false; a.applySample(s, 0); }
    this.yaw = null; this.ads = 0; this.kick = 0;
    this.el.querySelector('.who').innerHTML = '';
    const b = document.createElement('b'); b.textContent = P.name || '?'; b.style.color = P.col || '#fff';
    const w = document.createElement('span'); w.textContent = `${P.wname || ''}${P.hp ? `, noch ${Math.max(1, Math.round(P.hp))} Leben` : ''}`;
    this.el.querySelector('.who').append(b, w);
    this.el.classList.add('show');
    document.body.classList.add('killcam');
    if (g.engine.bodycam.lens) g.engine.bodycam.lens.amount = 0;     // Aufnahme des Gegners: kein Blut auf seiner Linse
  }

  // wie net.sample, aber zur Zeit der Aufnahme
  sample(id) {
    const s = this.snaps, T = this.t;
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i - 1].T > T) continue;
      const A = s[i - 1].map.get(id), B = s[i].map.get(id);
      if (!A && !B) return null;
      if (!A || !B) return { a: A || B, b: A || B, k: 0 };
      return { a: A, b: B, k: Math.min(1, (T - s[i - 1].T) / Math.max(1e-3, s[i].T - s[i - 1].T)) };
    }
    const e = s[0] && s[0].map.get(id);
    return e ? { a: e, b: e, k: 0 } : null;
  }

  stop() {
    this.plan = null;
    if (!this.on) return;
    this.on = false;
    const g = this.game;
    for (const a of g.avatars.list) a.hiddenForSpectate = false;
    if (this.me) { g.avatars.remove(g.net.myId); this.me = null; }
    if (this.vmF) { const vm = this.vmF.vm; vm.setVisible(false); vm.ads = this.old.ads; vm.lowerTarget = 0; vm.equipT = this.old.equipT; this.vmF = null; }
    this.el.classList.remove('show');
    document.body.classList.remove('killcam');
    g.engine.fovMult = 1;
  }

  // jedes Bild; true = die Kill-Cam hat die Kamera
  update(dt) {
    if (!this.plan) return false;
    const g = this.game, now = performance.now() / 1000, P = this.plan;
    if (!g.player.dead) { this.stop(); return false; }
    if (!this.on) { if (now < P.at) return false; this._start(); if (!this.on) return false; }
    if ((g.input.mouse.leftPressed && now > P.at + 0.25) || now > this.end) { this.stop(); return false; }
    g.engine.bodycam.u.uDamage.value = 0;
    const rate = this.t > P.Td - 0.3 ? 0.5 : 1;
    this.t = Math.min(this.t1, this.t + dt * rate);
    const s = this.sample(P.killer);
    if (!s) { this.stop(); return false; }
    const { a, b, k } = s, L = (i) => a[i] + (b[i] - a[i]) * k;
    const f = 1 - Math.exp(-22 * dt);
    const ty = a[4] + wrap(b[4] - a[4]) * k, tp = L(5), th = EYE[b[6]] || 1.6;
    if (this.yaw === null) { this.yaw = ty; this.pitch = tp; this.eye = th; this.p = V().set(L(1), L(2), L(3)); }
    const old = this._o ? this._o.copy(this.p) : (this._o = this.p.clone());
    this.yaw = wrap(this.yaw + wrap(ty - this.yaw) * f); this.pitch += (tp - this.pitch) * f; this.eye += (th - this.eye) * (1 - Math.exp(-9 * dt));
    this.p.lerp(_v.set(L(1), L(2), L(3)), f);
    const sp = Math.min(6, Math.hypot(this.p.x - old.x, this.p.z - old.z) / Math.max(dt, 0.004));
    this.sp = (this.sp || 0) + (sp - (this.sp || 0)) * Math.min(1, dt * 8);
    this.bobT = (this.bobT || 0) + dt * (4 + this.sp * 1.6);
    const cam = g.engine.camera, bk = Math.min(1, this.sp / 4);
    this.kick *= Math.exp(-14 * dt);
    cam.position.set(this.p.x, this.p.y + this.eye + Math.abs(Math.sin(this.bobT)) * 0.035 * bk, this.p.z);
    _e.set(this.pitch + this.kick, this.yaw, -L(7) * 0.16 + Math.sin(this.bobT) * 0.006 * bk, 'YXZ');
    cam.quaternion.setFromEuler(_e);
    cam.updateMatrixWorld(true);
    const fl = b[9];
    this.ads += (((fl & 1) ? 1 : 0) - this.ads) * (1 - Math.exp(-11 * dt));
    g.engine.fovMult = 1 - 0.2 * this.ads;
    this._gun(dt, fl);
    // eigene Figur und die Schuesse von damals
    if (this.me && !this.died) { const m = this.sample(g.net.myId); if (m) this.me.applySample(m, dt); }
    if (this.me) this.me.update(dt);
    while (this.shotI < this.shots.length && this.shots[this.shotI].T <= this.t) this._replay(this.shots[this.shotI++].ev);
    if (!this.died && this.t >= P.Td) {
      this.died = true;
      if (this.me && this.me.alive) {
        const d = this.me.pos.clone().sub(this.p);
        g.fx.blood(P.head ? this.me.head() : this.me.pos.clone().add(_v.set(0, 1.2, 0)), d.clone().normalize(), P.head ? 1.4 : 0.9);
        this.me.die(d, P.waffe, !!P.head);
      }
    }
    return true;
  }

  // Ego-Waffe des Gegners (gleiche Modelle wie die eigenen)
  _gun(dt, fl) {
    const F = this.fire;
    if (!F || !F.vm) return;
    const vm = F.vm, an = F.anims || {};
    if (this.vmF !== F) {
      this.vmF = F; this.old = { ads: vm.ads, equipT: vm.equipT };
      vm.equipT = 1; vm.lower = 0; vm.extraRot.set(0, 0, 0); vm.extraPos.set(0, 0, 0);
      if (vm.anim.reset) try { vm.anim.reset(); } catch (e) { /* egal */ }
      F.reloading = null; this.rl = false;
    }
    vm.setVisible(true);
    vm.ads = this.ads;
    vm.lowerTarget = (fl & 2) && !an.run ? 1 : 0;
    if ((fl & 8) && !this.rl && an.reload) vm.anim.playOnce(an.reload, { fadeIn: 0.08, fadeOut: 0.2 });
    this.rl = !!(fl & 8);
    if (!vm.anim.busy) {
      const n = (fl & 2) && an.run ? an.run : this.sp > 0.4 && this.ads < 0.5 && an.walk ? an.walk : an.idle;
      if (n) vm.anim.setLoop(n, { fade: 0.25, rate: n === an.walk ? Math.max(0.5, Math.min(1.6, this.sp / 2.4)) : 1 });
    }
    vm.update(dt, { lookDelta: { x: 0, y: 0 }, lean: 0 });
  }

  _replay(ev) {
    const g = this.game, [, id, w, ox, oy, oz, ex, ey, ez] = ev, P = this.plan;
    if (id === P.killer) {
      const F = this.vmF, wid = WEAPON_IDS[w] || 'ak74m', mz = V(), quiet = !!ev[10];
      if (F) {
        const an = F.anims || {};
        if (an.fire) F.vm.anim.playOnce(an.fire, { fadeIn: 0, fadeOut: 0.1, rate: 1.2 });
        F.vm.kick(0.02, 0.03, (Math.random() - 0.5) * 0.02);
        F.vm.socketWorld('muzzle', mz);
      } else mz.copy(g.engine.camera.position);
      this.kick += 0.008;
      if (!quiet) g.fx.muzzleFlashWorld(mz);
      const n = wid + '_shot';
      g.audio.play(g.audio.buffers && g.audio.buffers.has(n) ? n : 'ak_shot', { volume: quiet ? 0.4 : 0.8, reverb: 0.5 });
    } else {
      const a = id === g.net.myId ? this.me : g.avatars.map.get(id);
      if (a && a.alive) a.onShot(w, V().set(ox, oy, oz), V().set(ex, ey, ez));
    }
  }
}
const _v = new THREE.Vector3();
