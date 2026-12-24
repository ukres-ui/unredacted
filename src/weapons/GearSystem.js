import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { G } from '../core/Physics.js';
import { Viewmodel } from './Viewmodel.js';
import { GearItem } from './GearItem.js';
import { GearHud } from './GearHud.js';
import { GearSounds } from './GearSound.js';
import { buildProp, buildWorld, glowMat } from './GearProps.js';
import { SmokeSystem } from '../fx/Smoke.js';
import { GEAR, DEFAULT_GEAR, GEAR_TUNE } from '../shared/gear.js';

// Zusatz-Gegenstaende, Seite des Spielers: Zaehler und Auswahl vom Server, Waffenplaetze (Wurf, Taktisch), fliegende Gegenstaende
// (Physik wie bei der Granate), abgelegte Dinge (Taschen, Schild, Melder, Leuchtstab, Koeder), Rauch, Toene, Bildstoerungen.
// Der Server entscheidet ueber alles (src/shared/gear.js); hier wird nur gezeigt, gehoert und angefragt.
// Nachrichten: Spieler -> Server {t:'gear', a:'lo'|'use'|'land'}; Server -> alle: Ereignisse gt/gx/gp/gend/gsnd/guse; privat: {t:'g', k:...}.

const KNIFE_CAM = { pos: [1, 25, -35], fwd: [0, -0.06, 1], scale: 0.01 };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const now = () => performance.now() / 1000;
const r2 = (v) => Math.round(v * 100) / 100;
const FRIEND = 0x6fb1ff, FOE = 0xff6a45;

let HALO = null;
function haloTex() {
  if (HALO) return HALO;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  HALO = new THREE.CanvasTexture(c);
  return HALO;
}

export class GearSystem {
  constructor(game) {
    this.game = game;
    this.sel = { ...DEFAULT_GEAR };
    this.next = null;
    this.counts = {};
    this.cdUntil = {};
    this.cdAll = 0;
    this.cid = 0;
    this.projs = [];
    this.objs = new Map();
    this.stuck = [];
    this.marks = [];
    this.pings = [];
    this.fl = null; this.st = null; this.adr = null;
    this.snd = new GearSounds(game.audio);
    this.smoke = new SmokeSystem(game);
    this.hud = new GearHud(game, this);
    this.throwItem = null; this.tacItem = null;
    this._noRoomT = 0; this._pingT = 0; this._beatT = 0; this._stunT = 0;
    this._decoyTimers = new Set();
  }

  // Waffenplaetze anlegen (nach WeaponManager.load): zwei eigene Arm-Rigs aus der Messer-Datei, damit Wurf und Taktisch nie dieselbe Hand teilen
  install(weapons) {
    this.weapons = weapons;
    const mk = () => {
      const vm = new Viewmodel(this.game, { scene: SkeletonUtils.clone(weapons.knifeG.scene), animations: weapons.knifeG.animations }, { gunBone: (n) => /^R_wrist/i.test(n), camFrame: KNIFE_CAM, rename: (n) => n.split('|').pop() });
      vm.calibrate('__none__');
      return vm;
    };
    this.throwItem = new GearItem(weapons, mk(), 'throw');
    this.tacItem = new GearItem(weapons, mk(), 'tac');
    weapons.list[4] = this.throwItem;
    weapons.list[5] = this.tacItem;
    this._applyItems();
    this.snd.warm();
  }

  usesGear() { return this.sel.throw !== 'm67'; }

  // ---------------------------------------------------------------- Auswahl und Zaehler
  sendLoadout() {
    const g = this.game, L = (g.progress && g.progress.loadout && g.progress.loadout.gear) || DEFAULT_GEAR;
    g.net.send({ t: 'gear', a: 'lo', th: L.throw, ta: L.tac, lvl: g.progress ? g.progress.level : 1 });
  }

  _applyItems() {
    if (!this.throwItem) return;
    const usesG = this.usesGear(), tk = this.sel.tac === 'none' ? null : this.sel.tac;
    this.throwItem.setKind(usesG ? this.sel.throw : null, usesG ? this.counts[this.sel.throw] | 0 : 0);
    this.tacItem.setKind(tk, tk ? this.counts[tk] | 0 : 0);
    this.syncGrenade();
  }
  // Splittergranate nur, wenn sie gewaehlt ist
  syncGrenade() {
    const gr = this.weapons && this.weapons.list[3];
    if (gr && this.usesGear() && gr.count) gr.count = 0;
  }
  onRefill() { this._applyItems(); }

  canUse(kind) {
    const g = this.game, t = now();
    return !!kind && (this.counts[kind] | 0) > 0 && t >= this.cdAll && t >= (this.cdUntil[kind] || 0) && !g.player.dead && g.state === 'play' && g.modeId !== 'gun';
  }
  denied(kind, why) { if (why === 'zeit') return; this._feed(why === 'leer' ? 'Leer' : 'Geht gerade nicht'); }
  _feed(t) { if (this.game.hud && this.game.hud.feed) this.game.hud.feed(t); }
  noRoom() { const t = now(); if (t - this._noRoomT > 0.8) { this._noRoomT = t; this._feed('Kein Platz'); } }

  _cool(kind) {
    const t = now(), d = GEAR[kind];
    this.cdAll = t + GEAR_TUNE.allCd;
    this.cdUntil[kind] = t + Math.max(GEAR_TUNE.allCd, d.cd || 1);
    this.counts[kind] = Math.max(0, (this.counts[kind] | 0) - 1);
  }

  moveMult() {
    const t = now();
    let m = 1;
    const a = this.adr;
    if (a) { const e = t - a.t0; if (e >= 0 && e < a.dur) m *= a.boost; else if (e >= a.dur && e < a.dur + a.after) { const k = (e - a.dur) / a.after; m *= a.crash + (1 - a.crash) * k * k; } }
    const s = this.st;
    if (s) { const e = t - s.t0; if (e >= 0 && e < s.dur) { const k = Math.min(1, (s.dur - e) / 1.0); m *= 1 - (1 - s.slow) * (k * k * (3 - 2 * k)); } }
    return m;
  }

  // ---------------------------------------------------------------- Werfen
  launch(kind, pos, vel) {
    const g = this.game, cid = ++this.cid;
    this._cool(kind);
    if (kind === 'tknife') this._spawnKnife(g.net.myId, pos, vel, 0, cid);
    else this._spawnProj(g.net.myId, kind, pos, vel, GEAR[kind].fuse || 2, 0, cid);
    g.net.send({ t: 'gear', a: 'use', k: kind, p: [pos.x, pos.y, pos.z].map(r2), v: [vel.x, vel.y, vel.z].map(r2), c: cid });
    this._applyItems();
  }

  useTac(kind, place) {
    const g = this.game, cid = ++this.cid;
    this._cool(kind);
    const m = { t: 'gear', a: 'use', k: kind, c: cid };
    if (place) { m.p = [place.p.x, place.p.y, place.p.z].map(r2); m.y = r2(place.yaw); }
    g.net.send(m);
    this._applyItems();
  }

  // Stelle zum Ablegen vor den Fuessen suchen: null, wenn kein Platz ist
  findPlace(kind) {
    const g = this.game, P = g.physics, p = g.player, cam = g.engine.camera;
    const eye = cam.getWorldPosition(new THREE.Vector3());
    const f = cam.getWorldDirection(new THREE.Vector3());
    const fh = new THREE.Vector3(f.x, 0, f.z);
    if (fh.lengthSq() < 1e-4) fh.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    fh.normalize();
    const dist = kind === 'shield' ? 1.5 : kind === 'glow' ? 1.1 : 1.0;
    const feet = p.feet;
    const top = new THREE.Vector3(feet.x + fh.x * dist, feet.y + 1.1, feet.z + fh.z * dist);
    const filt = { filter: G.WORLD | G.DYNAMIC };
    // freie Sicht vom Auge zur Stelle (keine Wand dazwischen)
    _v.copy(top).sub(eye);
    const L = _v.length();
    if (L > 0.05 && P.ray(eye, _v.clone().normalize(), L, filt)) return null;
    const down = P.ray(top, new THREE.Vector3(0, -1, 0), 2.4, filt);
    if (!down || down.normal.y < 0.7) return null;
    const pt = down.point.clone();
    if (Math.abs(pt.y - feet.y) > 1.1) return null;
    if (kind === 'shield') {
      // Platz entlang der Breite (0,7 m nach jeder Seite) auf zwei Hoehen
      const side = new THREE.Vector3(fh.z, 0, -fh.x);
      for (const h of [0.5, 1.0]) {
        const c = pt.clone().add(new THREE.Vector3(0, h, 0));
        for (const s of [-1, 1]) if (P.ray(c, side.clone().multiplyScalar(s), 0.74, filt)) return null;
      }
    }
    return { p: pt, yaw: p.yaw };
  }

  // ---------------------------------------------------------------- fliegende Dinge
  _spawnProj(owner, kind, pos, vel, fuse, tid, cid) {
    const g = this.game, P = g.physics, R = P.R;
    const model = buildProp(kind);
    model.position.copy(pos);
    model.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    g.engine.scene.add(model);
    if (g.turbo && !g.turbo.pbr && g.turbo.apply) g.turbo.apply(model, true);
    const { body, collider } = P.addDynamic(model, R.ColliderDesc.ball(0.034), {
      mass: 0.35, friction: 0.9, restitution: 0.28, linDamp: 0.08, angDamp: 1.6, member: G.DYNAMIC, filter: G.WORLD | G.DYNAMIC | G.RAGDOLL, ccd: true, surface: 'metal',
    });
    body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 16, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 16 }, true);
    const it = { kind, owner, model, body, collider, t: 0, fuse, tid, cid, mine: owner === g.net.myId, last: 0, landSent: false, hit: false };
    P.onContact(collider, (force) => {
      const t = performance.now();
      if (force < 2 || t - it.last < 90) return;
      it.last = t; it.hit = true;
      g.audio.play('grenade_bounce', { pos: model.position.clone(), volume: Math.min(0.8, 0.15 + force / 160), maxDist: 40, reverb: 0.2 });
    });
    this.projs.push(it);
    return it;
  }

  _spawnKnife(owner, pos, vel, tid, cid) {
    const g = this.game;
    const model = buildProp('tknife');
    model.position.copy(pos);
    g.engine.scene.add(model);
    if (g.turbo && !g.turbo.pbr && g.turbo.apply) g.turbo.apply(model, true);
    const it = { kind: 'tknife', owner, model, pos: pos.clone(), vel: vel.clone(), t: 0, tid, cid, mine: owner === g.net.myId, knife: true };
    this._orient(it);
    this.projs.push(it);
    return it;
  }
  _orient(it) { _v.copy(it.vel).normalize(); it.model.quaternion.setFromUnitVectors(UP, _v); }

  _dropProj(it, keep = false) {
    if (it.dead) return;
    it.dead = true;
    if (it.body) this.game.physics.removeBody(it.body);
    if (!keep) this.game.engine.scene.remove(it.model);
  }

  // ---------------------------------------------------------------- abgelegte Dinge
  _isFriend(owner) {
    const g = this.game;
    if (owner === g.net.myId) return true;
    if (!g.mode || !g.mode.teams) return false;
    const info = g.avatars && g.avatars.info && g.avatars.info.get(owner);
    return !!(info && info.team === g.myTeam);
  }

  _addObj(id, kind, pos, yaw, dur, owner) {
    if (this.objs.has(id)) return;
    const g = this.game, friend = this._isFriend(owner);
    const o = { id, kind, owner, friend, pos: new THREE.Vector3(pos[0], pos[1], pos[2]), until: now() + dur, t: 0 };
    const mesh = buildWorld(kind === 'decoy' ? 'decoy' : kind, { color: friend ? FRIEND : FOE });
    mesh.position.copy(o.pos);
    mesh.rotation.y = yaw || 0;
    g.engine.scene.add(mesh);
    if (g.turbo && !g.turbo.pbr && g.turbo.apply) g.turbo.apply(mesh, true);
    o.mesh = mesh;
    if (kind === 'glow') {
      const col = friend ? FRIEND : FOE;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9, fog: false }));
      sp.scale.setScalar(1.1); sp.position.set(0, 0.08, 0); mesh.add(sp);
      o.halo = sp;
    }
    if (kind === 'shield') {
      // fester Koerper: Kugeln prallen ab, man kann nicht hindurchlaufen (der Server blockt Treffer ohnehin)
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw || 0);
      o.col = g.physics.addStaticBox(new THREE.Vector3(pos[0], pos[1] + 0.55, pos[2]), new THREE.Vector3(GEAR_TUNE.shieldHW, 0.55, GEAR_TUNE.shieldD + 0.02), q, { surface: 'metal' });
      this.snd.play('clack', { pos: o.pos.clone(), volume: 0.7, maxDist: 50 });
    } else if (kind !== 'decoy') this.snd.play('thud', { pos: o.pos.clone(), volume: 0.5, maxDist: 30 });
    if (kind === 'glow') this.snd.play('crack', { pos: o.pos.clone(), volume: 0.4, maxDist: 25 });
    this.objs.set(id, o);
    return o;
  }

  _removeObj(id, why = 1) {
    const o = this.objs.get(id), g = this.game;
    if (!o) return;
    this.objs.delete(id);
    if (o.mesh) { g.engine.scene.remove(o.mesh); o.mesh.traverse((x) => { if (x.isSprite && x.material) x.material.dispose(); }); }
    if (o.col) {
      try { const b = o.col.parent(); g.physics.colliderInfo.delete(o.col.handle); g.physics.world.removeCollider(o.col, true); if (b) g.physics.world.removeRigidBody(b); } catch (e) { /* schon weg */ }
    }
    if (o.kind === 'shield' && why === 2) {
      this.snd.play('clack', { pos: o.pos.clone(), volume: 0.8, maxDist: 60, rate: 0.7 });
      for (let i = 0; i < 18; i++) g.fx.sparks.emit(o.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7), { life: 0.4 + Math.random() * 0.3, size0: 0.03, size1: 0.01, color: [1, 0.8, 0.5], alpha: 1 });
    }
  }

  // ---------------------------------------------------------------- Ereignisse des Servers (alle sehen und hoeren alles)
  event(ev) {
    const k = ev[0];
    if (k === 'gt') { this._evThrow(ev); return true; }
    if (k === 'gx') { this._evPop(ev); return true; }
    if (k === 'gp') { this._addObj(ev[3], ev[2], [ev[4], ev[5], ev[6]], ev[7], ev[8], ev[1]); return true; }
    if (k === 'gend') { this._evEnd(ev); return true; }
    if (k === 'gsnd') { this._evSound(ev); return true; }
    if (k === 'guse') { this._evUse(ev); return true; }
    return false;
  }

  _evThrow(ev) {
    const [, owner, kind, ox, oy, oz, vx, vy, vz, fuse, tid, cid] = ev;
    const g = this.game;
    if (owner === g.net.myId && cid) {
      const it = this.projs.find((p) => p.cid === cid && !p.tid);
      if (it) { it.tid = tid; return; }
    }
    const pos = new THREE.Vector3(ox, oy, oz), vel = new THREE.Vector3(vx, vy, vz);
    if (kind === 'tknife') this._spawnKnife(owner, pos, vel, tid, 0);
    else this._spawnProj(owner, kind, pos, vel, fuse, tid, 0);
    this.snd.play('whoosh', { pos, volume: 0.6, maxDist: 35, rate: kind === 'tknife' ? 1.2 : 0.8 });
  }

  _evPop(ev) {
    const [, tid, kind, x, y, z, extra] = ev;
    const pos = new THREE.Vector3(x, y, z), g = this.game;
    const ix = this.projs.findIndex((p) => p.tid === tid && !p.dead);
    if (ix >= 0) { const p = this.projs[ix]; if (p.knife && !extra) this._stick(p, pos); this._dropProj(p); }
    if (kind === 'tknife') {
      if (extra) this.game.audio.play('knife_stab', { pos, volume: 0.8, maxDist: 40 });
      else this.snd.play('stick', { pos, volume: 0.8, maxDist: 50 });
      return;
    }
    if (kind === 'smoke') {
      this.smoke.add(tid, pos, 0, extra || 14.5, GEAR.smoke.radius);
      this.snd.play('pop', { pos, volume: 0.8, maxDist: 70, reverb: 0.3 });
      this.snd.play('hiss', { pos, volume: 0.55, maxDist: 35, reverb: 0.1 });
    } else if (kind === 'flash') {
      this.snd.play('bang', { pos, volume: 1.0, maxDist: 140, reverb: 0.6, ref: 4 });
      this._puff(pos, [1, 1, 1], 7, 0.4, 1);
      this._puff(pos, [1, 0.95, 0.8], 2.2, 0.16, 1);
    } else if (kind === 'stun') {
      this.snd.play('zap', { pos, volume: 0.95, maxDist: 110, reverb: 0.4, ref: 3 });
      this._puff(pos, [0.5, 0.7, 1], 3.5, 0.3, 0.9);
      for (let i = 0; i < 36; i++) {
        const d = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 6);
        g.fx.sparks.emit(pos, d, { life: 0.25 + Math.random() * 0.45, size0: 0.05, size1: 0.01, color: [0.55, 0.75, 1], alpha: 1 });
      }
    } else if (kind === 'decoy') {
      this._addObj(tid, 'decoy', [x, y, z], 0, extra || 11, 0);
      this.snd.play('pop', { pos, volume: 0.35, maxDist: 30 });
    } else if (kind === 'paint') {
      this.snd.play('thud', { pos, volume: 0.8, maxDist: 60, rate: 0.8 });
      this._paintSplash(pos);
    }
  }

  // Wurfmesser bleibt in der Wand stecken (kurz)
  _stick(p, pos) {
    const g = this.game;
    const m = buildProp('tknife');
    m.position.copy(pos);
    m.quaternion.copy(p.model.quaternion);
    g.engine.scene.add(m);
    if (g.turbo && !g.turbo.pbr && g.turbo.apply) g.turbo.apply(m, true);
    this.stuck.push({ m, until: now() + 14 });
  }

  // weicher heller Fleck (additiv) kurz am Ort: Blitz der Blendgranate, Funkenwolke
  _puff(pos, col, size, life, alpha) {
    this.game.fx.sparks.emit(pos, new THREE.Vector3(0, 0.1, 0), { life, size0: size * 0.45, size1: size, color: col, alpha });
  }

  _paintSplash(pos) {
    const g = this.game;
    for (let i = 0; i < 26; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4.5, (Math.random() - 0.5) * 5);
      g.fx.dust.emit(pos, v, { life: 1.2 + Math.random() * 1.6, size0: 0.15, size1: 0.9 + Math.random() * 0.6, color: [0.95, 0.45, 0.1], alpha: 0.55 });
    }
    for (let i = 0; i < 14; i++) g.fx.chips.emit(pos, new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 3.5, (Math.random() - 0.5) * 6), { life: 0.8 + Math.random() * 0.5, size0: 0.05, size1: 0.04, color: [1, 0.5, 0.1], alpha: 1 });
  }

  _evEnd(ev) {
    const [, id, kind, why] = ev;
    if (kind === 'smoke') { this.smoke.remove(id); return; }
    this._removeObj(id, why);
  }

  // Koeder: Schuesse und Schritte (Klaenge wie bei echten Spielern)
  _evSound(ev) {
    const [, id, x, y, z, kind, cnt] = ev;
    const g = this.game, pos = new THREE.Vector3(x, y + 0.9, z);
    const a = g.audio;
    const n = Math.min(10, cnt | 0);
    for (let i = 0; i < n; i++) {
      const delay = kind === 0 ? i * 85 : kind === 2 ? i * 285 : kind === 3 ? i * 560 : 0;
      const tm = setTimeout(() => {
        this._decoyTimers.delete(tm);
        if (g.state === 'menu') return;
        if (kind <= 1) {
          const sn = a.buffers && a.buffers.has('ak74m_shot') ? 'ak74m_shot' : 'ak_shot';
          a.play(kind === 1 && a.buffers.has('g17_shot') ? 'g17_shot' : sn, { pos: pos.clone(), volume: 1.0, maxDist: 500, reverb: 0.6, ref: 4 });
        } else a.play('step_concrete', { pos: pos.clone().setY(y + 0.1), volume: kind === 2 ? 0.7 : 0.45, maxDist: kind === 2 ? 40 : 22, pitch: 0.08, reverb: 0.15 });
      }, delay);
      this._decoyTimers.add(tm);
    }
  }

  _evUse(ev) {
    const [, id, kind] = ev, g = this.game;
    if (id === g.net.myId) return;
    const av = g.avatars && g.avatars.list.find((a) => a.id === id);
    if (!av || !av.pos) return;
    const pos = av.pos.clone().setY(av.pos.y + 0.9);
    if (kind === 'adrenaline') g.audio.play('med_syringe', { pos, volume: 0.6, maxDist: 25 });
    else g.audio.play('cloth', { pos, volume: 0.45, maxDist: 20 });
  }

  // ---------------------------------------------------------------- private Nachrichten des Servers
  onMsg(m) {
    const g = this.game, t = now();
    switch (m.k) {
      case 'cnt':
        if (m.sel) this.sel = { throw: m.sel.throw, tac: m.sel.tac };
        if (m.next) this.next = m.next;
        this.counts = { ...m.c };
        this._applyItems();
        break;
      case 'no': {
        const it = this.projs.find((p) => p.cid === m.c && !p.tid && p.mine);
        if (it) { this._dropProj(it); }
        if (m.kind) { this.counts[m.kind] = m.left | 0; this.cdUntil[m.kind] = 0; this.cdAll = 0; }
        this._applyItems();
        if (m.why === 'ort' || m.why === 'wand' || m.why === 'platz') this.noRoom();
        else if (m.why === 'phase') this._feed('Jetzt noch nicht');
        break;
      }
      case 'fl': {
        this.fl = { t0: t, dur: m.dur, k: m.k0 };
        const a = Math.min(1, Math.max(0.3, m.k0 * 1.2));
        g.audio.stun(a, m.dur);
        this.snd.play('ring', { direct: true, volume: 0.45 * a, reverb: 0 });
        g.player.addShake(0.35 * a);
        break;
      }
      case 'st':
        this.st = { t0: t, dur: m.dur, slow: m.slow };
        this.snd.play('zap', { direct: true, volume: 0.55, reverb: 0 });
        g.player.addShake(0.4);
        break;
      case 'adr':
        this.adr = { t0: t, dur: m.dur, after: m.after, boost: m.boost, crash: m.crash };
        this._beatT = 0;
        if (g.medical) { g.medical.adrenalineT = Math.max(g.medical.adrenalineT, m.dur); g.player.stamina = 100; }
        g.audio.play('breath', { volume: 0.7, reverb: 0 });
        break;
      case 'ping': {
        let any = false;
        for (const p of m.l) { this.pings.push({ x: p[0], y: p[1], z: p[2], shot: p[3], t }); any = true; }
        if (any && t - this._pingT > 1.5) { this._pingT = t; this.snd.play('beep', { direct: true, volume: 0.35, reverb: 0 }); }
        break;
      }
      case 'mark':
        this.marks = m.l.map((p) => ({ id: p[0], x: p[1], y: p[2], z: p[3], until: t + p[4] }));
        break;
      case 'marked': this._feed('Markiert'); g.audio.play('cam_beep', { volume: 0.4, rate: 0.7, reverb: 0 }); break;
      case 'take':
        if (m.kind === 'ammo') { this.weapons.refillAmmo(); this._feed('Munition aufgefüllt'); g.audio.play('cloth', { volume: 0.6 }); }
        else { this._feed('Verband'); g.audio.play('med_bandage', { volume: 0.6 }); g.player.damageFlash = 0; }
        break;
      case 'sync':
        for (const o of m.l) {
          const [id, kind, x, y, z, yaw, left, owner] = o;
          if (kind === 'smoke') { if (!this.smoke.clouds.has(id)) this.smoke.add(id, new THREE.Vector3(x, y, z), Math.max(0, GEAR.smoke.dur - left), GEAR.smoke.dur, GEAR.smoke.radius); }
          else this._addObj(id, kind, [x, y, z], yaw, left, owner);
        }
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- jedes Bild
  update(dt) {
    const g = this.game, t = now();
    this.syncGrenade();
    if (g.player.dead !== this._wasDead) { this._wasDead = g.player.dead; if (g.player.dead) this.onDeath(); }
    // fliegende Dinge
    for (const it of this.projs) {
      it.t += dt;
      if (it.dead) continue;
      if (it.knife) {
        // wie der Server: Schwerkraft 4,5, nur zur Anzeige
        it.vel.y -= GEAR_TUNE.tknifeGrav * dt;
        it.pos.addScaledVector(it.vel, dt);
        it.model.position.copy(it.pos);
        this._orient(it);
        if (it.t > 1.6) this._dropProj(it);
        continue;
      }
      if (it.mine && !it.landSent && !it.dead) {
        const lim = it.kind === 'paint' ? Math.max(0.1, it.fuse - 0.1) : it.fuse - 0.25;
        if (it.t >= lim || (it.kind === 'paint' && it.hit)) {
          it.landSent = true;
          const p = it.model.position;
          g.net.send({ t: 'gear', a: 'land', c: it.cid, p: [p.x, p.y, p.z].map(r2) });
        }
      }
      if (it.t > it.fuse + 1.5) this._dropProj(it);      // der Server hat sich nicht gemeldet
    }
    if (this.projs.some((p) => p.dead)) this.projs = this.projs.filter((p) => !p.dead);
    // steckende Messer
    for (const s of this.stuck) if (t > s.until) { g.engine.scene.remove(s.m); s.dead = true; }
    if (this.stuck.some((s) => s.dead)) this.stuck = this.stuck.filter((s) => !s.dead);
    // abgelegte Dinge
    for (const o of [...this.objs.values()]) {
      o.t += dt;
      if (t > o.until + 1) { this._removeObj(o.id, 1); continue; }
      if (o.kind === 'sensor') { const led = o.mesh.userData.led; if (led) led.visible = (o.t * 1.5) % 1 < 0.14; }
      else if (o.kind === 'glow' && o.halo) o.halo.material.opacity = 0.7 + 0.2 * Math.sin(o.t * 2.1) - (t > o.until - 5 ? 0.3 : 0);
      else if (o.kind === 'decoy') o.mesh.rotation.y += 0.002;
    }
    // Mini-Karte: alte Meldungen weg
    if (this.pings.length) this.pings = this.pings.filter((p) => t - p.t < 1.4);
    // Herzschlag im Adrenalin
    const a = this.adr;
    if (a && !g.player.dead) {
      const e = t - a.t0;
      if (e < a.dur - 1) { this._beatT -= dt; if (this._beatT <= 0) { this._beatT = 0.57; g.audio.play('heartbeat', { volume: 0.55, reverb: 0, direct: true }); } }
    }
    this.smoke.update(dt);
    this.hud.update(dt, t);
  }

  drawMini(ctx, px, pz, S, rot, lim, tt) { this.hud.drawMini(ctx, px, pz, S, rot, lim, tt); }

  // Tod / Neustart: eigene Wirkungen aus
  onDeath() {
    this.fl = null; this.st = null; this.adr = null;
    this.hud.clear();
    for (const it of this.projs) if (it.mine) this._dropProj(it);
    this.projs = this.projs.filter((p) => !p.dead);
  }

  clear() {
    for (const it of this.projs) this._dropProj(it);
    this.projs = [];
    for (const id of [...this.objs.keys()]) this._removeObj(id, 1);
    for (const s of this.stuck) this.game.engine.scene.remove(s.m);
    this.stuck = [];
    this.smoke.clear();
    for (const tm of this._decoyTimers) clearTimeout(tm);
    this._decoyTimers.clear();
    this.fl = this.st = this.adr = null;
    this.marks = []; this.pings = []; this.counts = {};
    this.hud.clear();
  }
}
