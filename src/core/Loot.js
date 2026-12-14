import * as THREE from 'three';
import { G } from './Physics.js';
import { GrenadeModel } from '../weapons/Grenade.js';

// Beute und Munitionskiste (UE: Pickup-Actors mit Overlap-Sphere).
// Gefallene Gegner verlieren Magazine, manchmal Verband, Schmerzmittel oder Granate. Die Teile fallen mit Physik zu Boden
// und werden im Vorbeigehen automatisch aufgehoben. Am Start steht eine Munitionskiste zum Auffuellen.

const TABLE = [
  { kind: 'mag9', p: 0.55 }, { kind: 'mag545', p: 0.45 }, { kind: 'bandage', p: 0.28 }, { kind: 'grenade', p: 0.14 }, { kind: 'painkiller', p: 0.12 }, { kind: 'adrenaline', p: 0.05 },
];

export class Loot {
  constructor(game) {
    this.game = game;
    this.items = [];
    this.crateCool = 0;
  }

  async load() {
    const A = this.game.assets;
    const [band, pills, inj, m67, crate] = await Promise.all(['med_bandage', 'med_pills', 'med_injector', 'm67', 'ph_wooden_military_crate'].map((n) => A.gltf(`assets/models/${n}.glb`)));
    const norm = (g, size) => {
      const o = g.scene.clone(true);
      const bb = new THREE.Box3().setFromObject(o);
      const s = size / Math.max(...bb.getSize(new THREE.Vector3()).toArray(), 1e-4);
      const c = bb.getCenter(new THREE.Vector3());
      o.position.sub(c).multiplyScalar(s); o.scale.multiplyScalar(s);
      const w = new THREE.Group(); w.add(o);
      w.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      return w;
    };
    const magMat = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.6, metalness: 0.4 });
    const akMat = new THREE.MeshStandardMaterial({ color: 0x2b211a, roughness: 0.7, metalness: 0.1 });
    const mag = (w, h, d, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.castShadow = true; const g = new THREE.Group(); g.add(m); return g; };
    this.proto = {
      mag9: () => mag(0.022, 0.13, 0.034, magMat),
      mag545: () => { const g = mag(0.026, 0.19, 0.06, akMat); g.children[0].rotation.z = 0.25; return g; },
      bandage: () => norm(band, 0.09),
      painkiller: () => norm(pills, 0.08),
      adrenaline: () => norm(inj, 0.15),
      grenade: () => { const g = GrenadeModel.build(m67); g.traverse((m) => { if (m.isMesh) m.castShadow = true; }); return g; },
    };
    // Munitionskiste am Start
    const box = this.game.level.place(crate, { pos: [3.2, 0, 36.5], rotY: 0.2, fit: { axis: 'maxXZ', size: 1.1 }, collider: 'box', surface: 'crate' });
    this.cratePos = new THREE.Vector3(3.2, 0, 36.5);
    // dezentes Licht ueber der Kiste, damit man sie findet
    const l = new THREE.PointLight(0xffd7a0, 2.5, 3.5, 2);
    l.position.set(3.2, 1.3, 36.5);
    this.game.engine.scene.add(l);
    this.crateLight = l;
    return box;
  }

  prewarm(group) { if (this.proto) for (const k of Object.keys(this.proto)) group.add(this.proto[k]()); }

  drop(pos) {
    if (!this.proto) return;
    const kinds = TABLE.filter((t) => Math.random() < t.p).map((t) => t.kind).slice(0, 2);
    for (const kind of kinds) this._spawn(kind, pos);
  }

  _spawn(kind, pos) {
    const g = this.game, P = g.physics;
    if (this.items.length > 24) this._remove(this.items[0]);
    const obj = this.proto[kind]();
    obj.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.4));
    g.engine.scene.add(obj);
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const { body } = P.addDynamic(obj, P.R.ColliderDesc.cuboid(Math.max(0.01, size.x / 2), Math.max(0.01, size.y / 2), Math.max(0.01, size.z / 2)),
      { mass: 0.4, restitution: 0.2, friction: 0.8, angDamp: 0.5, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
    body.setLinvel({ x: (Math.random() - 0.5) * 2, y: 1.5 + Math.random(), z: (Math.random() - 0.5) * 2 }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
    this.items.push({ kind, obj, body, t: 0 });
  }

  _remove(it) {
    this.game.physics.removeBody(it.body);
    it.obj.removeFromParent();
    this.items = this.items.filter((x) => x !== it);
  }

  clear() { for (const it of [...this.items]) this._remove(it); }

  _give(kind) {
    const w = this.game.weapons;
    const fa = (id) => w.list.find((x) => x.id === id);
    const med = (type) => w.list.find((x) => x.type === type);
    if (kind === 'mag9') { const f = fa('g17'); f.reserve = Math.min(f.data.reserve * 2, f.reserve + 17); return '+17 9 MM'; }
    if (kind === 'mag545') { const f = fa('ak74m'); f.reserve = Math.min(f.data.reserve * 2, f.reserve + 30); return '+30 5,45 MM'; }
    if (kind === 'grenade') { const gr = w.list[3]; gr.count = Math.min(5, gr.count + 1); if (gr.state === 'empty') gr.state = 'ready'; gr.inHand.visible = true; return '+1 GRANATE'; }
    const m = med(kind);
    if (m) { m.count = Math.min(m.def.count + 2, m.count + 1); return `+1 ${m.def.short}`; }
    return '';
  }

  update(dt) {
    const g = this.game, p = g.player;
    if (p.dead) return;
    const feet = p.feet;
    for (const it of [...this.items]) {
      it.t += dt;
      if (it.t > 90) { this._remove(it); continue; }
      if (it.t < 0.6) continue;
      const pos = it.obj.position;
      if (Math.abs(pos.x - feet.x) < 1.3 && Math.abs(pos.z - feet.z) < 1.3 && pos.distanceTo(feet) < 1.6) {
        const txt = this._give(it.kind);
        g.audio.play('cloth', { volume: 0.5, reverb: 0.02, rate: 1.2 });
        if (it.kind.startsWith('mag')) g.audio.play('g17_magout', { volume: 0.35, reverb: 0.02 });
        g.hud.feed(txt);
        g.weapons.showHud();
        this._remove(it);
      }
    }
    // Munitionskiste: daneben stehen fuellt auf (alle 20 s)
    this.crateCool = Math.max(0, this.crateCool - dt);
    if (this.cratePos && feet.distanceTo(this.cratePos) < 1.8 && this.crateCool <= 0) {
      g.weapons.refillAmmo();
      this.crateCool = 20;
      g.audio.play('ak_reload', { volume: 0.4, reverb: 0.05 });
      g.hud.feed('MUNITION AUFGEFÜLLT');
    }
    if (this.crateLight) this.crateLight.intensity = this.crateCool > 0 ? 0.6 : 2.5;
  }
}
