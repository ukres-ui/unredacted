import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Physik mit Rapier (UE: Chaos Physics). Kollisionsgruppen wie UE-Collision-Channels.
export const G = {
  WORLD: 0x0001,     // statische Welt
  PLAYER: 0x0002,
  DYNAMIC: 0x0004,   // bewegliche Requisiten, Granaten
  DEBRIS: 0x0008,    // Huelsen, kleine Teile
  RAGDOLL: 0x0010,
  ENEMY: 0x0020,     // Gegner-Kapseln (nur damit der Spieler nicht durchlaeuft)
  BLOCK: 0x0040,     // Zaun, Gelaender, Kartengrenze: nur der Spieler stoesst dagegen
};
export const groups = (member, filter) => (member << 16) | filter;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Physics {
  async init() {
    await RAPIER.init();
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.events = new RAPIER.EventQueue(true);
    this.synced = [];          // { body, obj, offset }
    this.contactHandlers = new Map(); // collider handle -> fn(force, otherCollider)
    this.acc = 0;
    this.colliderInfo = new Map(); // collider handle -> { surface, obj, kind }
  }

  // ---- statische Formen ----
  addStaticBox(center, half, quat = null, info = {}) {
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z)
      .setRotation(quat ? { x: quat.x, y: quat.y, z: quat.z, w: quat.w } : { x: 0, y: 0, z: 0, w: 1 }));
    const c = this.world.createCollider(this.R.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setCollisionGroups(groups(G.WORLD, 0xffff)).setFriction(0.9), body);
    this.colliderInfo.set(c.handle, { surface: info.surface || 'concrete', kind: 'world' });
    return c;
  }

  addStaticTrimesh(mesh, info = {}) {
    mesh.updateWorldMatrix(true, true);
    const pos = [], idx = [];
    let base = 0;
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry;
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        _v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        pos.push(_v.x, _v.y, _v.z);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
      else for (let i = 0; i < p.count; i++) idx.push(i + base);
      base += p.count;
    });
    const body = this.world.createRigidBody(this.R.RigidBodyDesc.fixed());
    const c = this.world.createCollider(this.R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx))
      .setCollisionGroups(groups(G.WORLD, 0xffff)).setFriction(0.9), body);
    this.colliderInfo.set(c.handle, { surface: info.surface || 'concrete', kind: 'world' });
    return c;
  }

  // ---- dynamische Koerper, die einem Mesh folgen ----
  addDynamic(obj, colliderDesc, { mass = 10, friction = 0.7, restitution = 0.2, linDamp = 0.05, angDamp = 0.15, member = G.DYNAMIC, filter = 0xffff, ccd = false, surface = 'wood', offset = null } = {}) {
    obj.updateWorldMatrix(true, false);
    obj.getWorldPosition(_v);
    obj.getWorldQuaternion(_q);
    const desc = this.R.RigidBodyDesc.dynamic().setTranslation(_v.x, _v.y, _v.z)
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setLinearDamping(linDamp).setAngularDamping(angDamp).setCcdEnabled(ccd);
    const body = this.world.createRigidBody(desc);
    colliderDesc.setCollisionGroups(groups(member, filter)).setFriction(friction).setRestitution(restitution)
      .setActiveEvents(this.R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(5);
    if (offset) colliderDesc.setTranslation(offset.x, offset.y, offset.z);
    const c = this.world.createCollider(colliderDesc, body);
    // Masse ueber Dichte einstellen
    const vol = Math.max(1e-6, c.volume());
    c.setDensity(mass / vol);
    this.synced.push({ body, obj });
    this.colliderInfo.set(c.handle, { surface, kind: 'dynamic', obj, body });
    return { body, collider: c };
  }

  removeBody(body) {
    this.synced = this.synced.filter((s) => s.body !== body);
    for (let i = 0; i < body.numColliders(); i++) {
      const c = body.collider(i);
      this.colliderInfo.delete(c.handle);
      this.contactHandlers.delete(c.handle);
    }
    this.world.removeRigidBody(body);
  }

  onContact(collider, fn) { this.contactHandlers.set(collider.handle, fn); }

  // Feste Schritte mit 60 Hz. beforeStep(h) laeuft vor jedem Schritt (Spielerbewegung). Gibt den Rest-Anteil fuer
  // die Glaettung zurueck.
  step(dt, beforeStep = null) {
    this.acc += Math.min(dt, 0.2);   // auch bei 5 Bildern pro Sekunde in echter Geschwindigkeit
    const h = this.world.timestep;
    let n = 0;
    while (this.acc >= h && n < 12) {
      if (beforeStep) beforeStep(h);
      this.world.step(this.events);
      this.acc -= h;
      n++;
      this.events.drainContactForceEvents((e) => {
        const f = e.totalForceMagnitude();
        const a = this.contactHandlers.get(e.collider1());
        const b = this.contactHandlers.get(e.collider2());
        if (a) a(f, e.collider2());
        if (b) b(f, e.collider1());
      });
      this.events.drainCollisionEvents(() => {});
    }
    if (n === 12) this.acc = 0;
    for (const s of this.synced) {
      const t = s.body.translation();
      const r = s.body.rotation();
      if (s.obj.parent && s.obj.parent.isScene !== true && s.obj.parent.type !== 'Scene') {
        // Eltern ist nicht die Szene: in lokale Lage umrechnen
        _v.set(t.x, t.y, t.z);
        s.obj.parent.worldToLocal(_v);
        s.obj.position.copy(_v);
      } else {
        s.obj.position.set(t.x, t.y, t.z);
      }
      s.obj.quaternion.set(r.x, r.y, r.z, r.w);
    }
    return this.acc / h;
  }

  // Strahl in die Welt (trifft Welt, Requisiten, Ragdolls; nicht Spieler/Huelsen)
  ray(origin, dir, maxDist, { filter = G.WORLD | G.DYNAMIC | G.RAGDOLL, excludeBody = null } = {}) {
    const ray = new this.R.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, groups(0xffff, filter), undefined, excludeBody || undefined);
    if (!hit) return null;
    const d = hit.timeOfImpact;
    return {
      distance: d,
      point: new THREE.Vector3(origin.x + dir.x * d, origin.y + dir.y * d, origin.z + dir.z * d),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      collider: hit.collider,
      info: this.colliderInfo.get(hit.collider.handle) || { surface: 'concrete', kind: 'world' },
    };
  }

  // freie Sicht zwischen zwei Punkten?
  lineOfSight(a, b, filter = G.WORLD | G.DYNAMIC) {
    _v.subVectors(b, a);
    const len = _v.length();
    if (len < 1e-4) return true;
    _v.divideScalar(len);
    const h = this.ray(a, _v, len - 0.05, { filter });
    return !h;
  }
}
