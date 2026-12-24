import * as THREE from 'three';
import { G, groups } from '../core/Physics.js';
import { KNIFE_CLIPS } from './Knife.js';
import { ThrowArms, PIN_T } from './HandPose.js';

// M67-Splittergranate: Splint ziehen (Taste halten), loslassen = werfen (rechte Taste = rollen).
// Die Granate ist ein echter Physik-Koerper (springt, rollt), der Buegel fliegt beim Wurf ab, nach 3,8 s Explosion.
// (UE: AGrenadeProjectile mit Chaos-Physik + Radial Force + Niagara.)

export class GrenadeModel {
  // baut aus m67.glb ein vollstaendiges Granatenmodell (erste von zwei Kopien in der Datei) in Metern
  static build(gltf) {
    const g = new THREE.Group();
    const parts = {};
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (/m67_.*001/.test(n) || /001_/.test(n)) return; // zweite Kopie
      const key = n.includes('spoon') ? 'spoon' : n.includes('ring') ? 'ring' : n.includes('pin') ? 'pin' : n.includes('striker') ? 'striker' : 'base';
      const m = new THREE.Mesh(o.geometry, o.material);
      m.applyMatrix4(o.matrixWorld);
      m.castShadow = true;
      g.add(m);
      parts[key] = m;
    });
    // auf 9 cm Hoehe bringen, Mitte in den Ursprung
    const bb = new THREE.Box3().setFromObject(g);
    const size = bb.getSize(new THREE.Vector3());
    const h = Math.max(size.x, size.y, size.z);
    const s = h > 0 ? 0.095 / h : 1;
    const c = bb.getCenter(new THREE.Vector3());
    for (const m of g.children) { m.position.sub(c).multiplyScalar(s); m.scale.multiplyScalar(s); }
    g.userData.parts = parts;
    return g;
  }
}

export class Grenade {
  constructor(mgr, vm, data, gltfM67) {
    this.mgr = mgr;
    this.game = mgr.game;
    this.vm = vm;
    this.data = data;
    this.count = data.count;
    this.state = 'ready';
    this.gltf = gltfM67;
    this.throwT = 0;
    // Granate in die rechte Hand: Finger liegen um den Koerper, Buegel zeigt zum Daumen (HandPose.js)
    vm.root.traverse((o) => { if (o.isMesh && /knife/i.test(o.name)) o.visible = false; });
    this.inHand = GrenadeModel.build(gltfM67);
    this.arms = new ThrowArms(vm);
    if (this.arms.ok) {
      const sp = this.inHand.userData.parts.spoon, c = new THREE.Vector3();
      if (sp) new THREE.Box3().setFromObject(sp).getCenter(c);
      const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(c.z, c.x));
      this.arms.hold(this.inHand, { r: 3.2, ball: true, along: 1.0, quat, at: new THREE.Vector3(0, -0.0155, 0) });
    }
    this.inHand.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    vm.postAnim = (dt) => this.arms.update(dt, this.state, this.state === 'armed' ? this.armT : this.throwT, this.under, true, this.state === 'throwing' && !this.inHand.visible);
  }

  get name() { return this.data.name; }
  get hud() { return `${this.count}x`; }
  get speedMult() { return this.data.moveSpeedMult ?? 1; }

  onEquip() {
    const [a, b] = KNIFE_CLIPS.draw;
    this.vm.anim.playOnce('anims', { start: a, end: b, fadeIn: 0, fadeOut: 0.12 });
    this.arms.drawn();
    this.state = this.count > 0 ? 'ready' : 'empty';
    this.inHand.visible = this.count > 0;
    this._parts(true);
  }
  onHolster() { if (this.state === 'armed') this.state = 'ready'; this._parts(true); }

  _parts(withPin) {
    const p = this.inHand.userData.parts;
    for (const k of ['ring', 'pin']) if (p[k]) p[k].visible = withPin;
    if (p.spoon) p.spoon.visible = true;
  }

  fireDown() { this._arm(false); }
  altDown() { this._arm(true); }
  fireUp() { if (this.state === 'armed' && !this.under) this._throw(); }
  altUp() { if (this.state === 'armed' && this.under) this._throw(); }
  reload() {} toggleMode() {}

  _arm(under) {
    if (this.state !== 'ready' || this.count <= 0) return;
    this.state = 'armed';
    this.under = under;
    this.armT = 0; this.letGo = false; this.pinned = true;
  }

  _throw() {
    if (this.armT < PIN_T + 0.03) { this.letGo = true; return; }      // erst den Splint ziehen, dann werfen
    this.state = 'throwing';
    this.throwT = 0;
    this.game.audio.play('knife_swing', { volume: 0.45, rate: 0.8 });
  }

  _release() {
    const g = this.game;
    if (g.player.dead) { this.inHand.visible = false; return; }
    const cam = g.engine.camera;
    const o = cam.getWorldPosition(new THREE.Vector3());
    const f = cam.getWorldDirection(new THREE.Vector3());
    const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const u = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const pos = o.clone().addScaledVector(f, 0.35).addScaledVector(r, 0.16).addScaledVector(u, this.under ? -0.35 : 0.05);
    // nicht in eine Wand werfen
    const hit = g.physics.ray(o, pos.clone().sub(o).normalize(), o.distanceTo(pos), { filter: G.WORLD | G.DYNAMIC });
    if (hit) pos.copy(hit.point).addScaledVector(f, -0.1);
    const speed = this.under ? this.data.tossSpeed : this.data.throwSpeed;
    const vel = f.clone().multiplyScalar(speed).addScaledVector(u, this.under ? 1.4 : 2.8).add(g.player.vel.clone().multiplyScalar(0.8));
    g.grenades.spawn(pos, vel, this.data, this.gltf, { local: true, owner: g.net?.myId || 0 });
    this.count--;
    this.inHand.visible = false;
  }

  update(dt, active) {
    if (!active) return;
    if (this.state === 'armed') {
      this.armT += dt;
      if (this.pinned && this.armT >= PIN_T * 0.62) { this.pinned = false; this._parts(false); this.game.audio.play('grenade_handle', { volume: 0.7, reverb: 0.05 }); }
      if (this.letGo && this.armT >= PIN_T + 0.03) this._throw();
    }
    if (this.state === 'throwing') {
      this.throwT += dt;
      if (this.inHand.visible && this.throwT >= (this.under ? 0.16 : 0.1)) this._release();
      if (this.throwT > 0.46) {
        if (this.count > 0) {
          this.state = 'ready';
          this.inHand.visible = true;
          this._parts(true);
          this.onEquip();
        } else {
          this.state = 'empty';
          this.mgr.afterGrenadeEmpty();
        }
      }
    }
    if (!this.vm.anim.busy) {
      const [s, e] = KNIFE_CLIPS.idle;
      this.vm.anim.setLoop('anims', { start: s, end: e, fade: 0.2 });
    }
    this.vm.lowerTarget = this.mgr.lowered() ? 1 : 0;
    this.mgr.fov = 1;
  }
}

// Fliegende Granaten (Physik) + Zuender
export class GrenadeSystem {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  spawn(pos, vel, data, gltf, { owner = 0, fuse = null, remote = false, local = false } = {}) {
    const g = this.game;
    const P = g.physics;
    const R = P.R;
    const model = GrenadeModel.build(gltf);
    const parts = model.userData.parts;
    for (const k of ['ring', 'pin']) if (parts[k]) parts[k].visible = false;
    const spoon = parts.spoon;
    if (spoon) model.remove(spoon);
    model.position.copy(pos);
    model.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    g.engine.scene.add(model);
    const desc = R.ColliderDesc.ball(data.radius);
    const { body, collider } = P.addDynamic(model, desc, {
      mass: data.mass, friction: data.friction, restitution: data.restitution, linDamp: 0.08, angDamp: 1.6,
      member: G.DYNAMIC, filter: G.WORLD | G.DYNAMIC | G.RAGDOLL, ccd: true, surface: 'metal',
    });
    body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 18, y: (Math.random() - 0.5) * 10, z: (Math.random() - 0.5) * 18 }, true);
    const item = { model, body, collider, t: 0, fuse: fuse ?? data.fuse + Math.random() * 0.4, data, lastBounce: 0, owner, remote, local };
    P.onContact(collider, (force) => {
      const now = performance.now();
      if (force < 2 || now - item.lastBounce < 90) return;
      item.lastBounce = now;
      const p = model.position;
      g.audio.play('grenade_bounce', { pos: p.clone(), volume: Math.min(1, 0.2 + force / 140), maxDist: 40, reverb: 0.2 });
    });
    this.list.push(item);
    if (local && g.net && g.net.connected) g.net.send({ t: 'nade', p: [pos.x, pos.y, pos.z].map((v) => +v.toFixed(2)), v: [vel.x, vel.y, vel.z].map((v) => +v.toFixed(2)), fu: +item.fuse.toFixed(2) });
    // Buegel fliegt ab (klein, eigene Physik)
    if (spoon) {
      const sp = new THREE.Group();
      spoon.position.set(0, 0, 0);
      sp.add(spoon);
      sp.position.copy(pos).add(new THREE.Vector3(0, 0.03, 0));
      g.engine.scene.add(sp);
      const s = P.addDynamic(sp, R.ColliderDesc.cuboid(0.01, 0.035, 0.004), { mass: 0.02, restitution: 0.4, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
      s.body.setLinvel({ x: vel.x * 0.5 + (Math.random() - 0.5) * 2, y: vel.y * 0.5 + 2.5, z: vel.z * 0.5 + (Math.random() - 0.5) * 2 }, true);
      s.body.setAngvel({ x: 25, y: 10, z: 18 }, true);
      g.audio.play('casing', { volume: 0.4, rate: 0.7 });
      setTimeout(() => { P.removeBody(s.body); g.engine.scene.remove(sp); }, 9000);
    }
  }

  update(dt) {
    for (const it of this.list) {
      it.t += dt;
      if (it.t >= it.fuse && !it.exploded) {
        it.exploded = true;
        const pos = it.model.position.clone();
        this.game.physics.removeBody(it.body);
        this.game.engine.scene.remove(it.model);
        this.game.explode(pos, it.data, it);
      }
    }
    this.list = this.list.filter((i) => !i.exploded);
  }

  // Werfer meldet die Explosion: passende fremde Granate dort hochgehen lassen
  remoteBoom(owner, pos) {
    let best = null, bd = 1e9;
    for (const it of this.list) if (it.remote && it.owner === owner && !it.exploded) { const d = it.model.position.distanceTo(pos); if (d < bd) { bd = d; best = it; } }
    const data = best ? best.data : this.game.weapons.list[3].data;
    if (best) { best.exploded = true; this.game.physics.removeBody(best.body); this.game.engine.scene.remove(best.model); }
    this.game.explode(pos, data, null);
  }

  // eigene, noch nicht explodierte Granaten nach dem Tod/Neustart entfernen
  clearLocal() {
    for (const it of this.list) if (it.local && !it.exploded) { it.exploded = true; this.game.physics.removeBody(it.body); this.game.engine.scene.remove(it.model); }
    this.list = this.list.filter((i) => !i.exploded);
  }

  clear() {
    for (const it of this.list) { this.game.physics.removeBody(it.body); this.game.engine.scene.remove(it.model); }
    this.list = [];
  }
}
