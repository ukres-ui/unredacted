import * as THREE from 'three';
import { Navigation } from './Navigation.js';
import { Enemy } from './Enemy.js';
import { pistolFrame, project, centroid, meshPoints } from '../core/geom.js';
import { fixClips, splitClips } from '../core/groundFit.js';

// Verwaltet alle Gegner: Navigation, Geraeusche (Hoeren), Trefferpruefung, Explosionen. (UE: GameMode + AI-Subsystem.)
export class Enemies {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  async load() {
    const g = this.game;
    const nav = new Navigation();
    await nav.build(g.level.navPos, g.level.navIdx);
    g.nav = nav;
    this.nav = nav;
    const [gltf, g17] = await Promise.all([g.assets.gltf('assets/models/enemy_operator.glb'), g.assets.gltf('assets/models/g17_lod.glb')]);
    const pistol = this._pistolParts(g17);
    const fit = fixClips(gltf.scene, gltf.animations);
    const layers = splitClips(gltf.animations);
    g.level.enemySpots.forEach((spot, i) => this.list.push(new Enemy(g, gltf, layers, fit, pistol, spot, i)));
    // Vorrat fuer Nachschub (Wellen/Training): angelegt, aber noch nicht im Spiel
    for (let i = 0; i < 8; i++) {
      const e = new Enemy(g, gltf, layers, fit, pistol, g.level.enemySpots[0], this.list.length);
      e.deactivate();
      this.list.push(e);
    }
    this.grenadeCool = 0;
    this.allowGrenades = true;
  }

  get alive() { return this.list.filter((e) => e.active && !e.dead); }

  // freien Gegner aus dem Vorrat holen (notfalls die aelteste Leiche aufraeumen)
  spawn(pos, opts) {
    let e = this.list.find((x) => !x.active);
    if (!e) {
      const corpses = this.list.filter((x) => x.active && x.dead && x.deadT > 4).sort((a, b) => b.deadT - a.deadT);
      e = corpses[0];
      if (e) e.deactivate();
    }
    if (!e) return null;
    e.spawnAt(pos, opts);
    return e;
  }

  deactivateAll() { for (const e of this.list) e.deactivate(); }

  // Funk: Kameraden im Umkreis bekommen die Position gemeldet
  alertNearby(src, pos) {
    for (const e of this.list) {
      if (e === src || !e.active || e.dead || e.mode === 'combat') continue;
      if (e.pos.distanceTo(src.pos) > 38) continue;
      e.suspect = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5));
      e.alert = Math.max(e.alert, 0.6);
      if (e.mode === 'patrol' || e.mode === 'search') e.brain.changeTo('investigate');
    }
  }

  // Glock 17 in echter Groesse, Ursprung im Griff
  _pistolParts(g17) {
    g17.scene.updateMatrixWorld(true);
    const parts = {};
    g17.scene.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (n.includes('slide')) parts.slide = o;
      else if (n.includes('frame')) parts.frame = o;
      else if (n.startsWith('mag_full_')) parts.mag = o;
      else if (n.includes('lens')) parts.lens = o;
      else if (n.includes('olight')) parts.light = o;
    });
    const sp = meshPoints(parts.slide, 3), mp = meshPoints(parts.mag, 4);
    const fr = pistolFrame(sp, mp);
    const [l0, l1] = project(sp, fr.L), [u0, u1] = project(sp, fr.U), [r0, r1] = project(sp, fr.R);
    const s = 0.186 / (l1 - l0);
    const grip = centroid(mp);
    const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const meshes = [];
    for (const k of ['frame', 'slide', 'mag', 'light', 'lens']) {
      const m = parts[k];
      if (!m) continue;
      meshes.push({ geometry: m.geometry, material: m.material, matrix: new THREE.Matrix4().multiplyMatrices(M, m.matrixWorld) });
    }
    const muzzle = fr.L.clone().multiplyScalar(l1).addScaledVector(fr.U, u0 + (u1 - u0) * 0.42).addScaledVector(fr.R, (r0 + r1) / 2).applyMatrix4(M);
    return { meshes, frame: fr, grip: new THREE.Vector3(), muzzle };
  }

  noise(pos, radius, kind = 'step') {
    for (const e of this.list) e.hear(pos, radius, kind);
  }

  raycast(o, d, maxDist) {
    let best = null;
    for (const e of this.list) {
      const h = e.raycast(o, d, maxDist);
      if (h && (!best || h.distance < best.distance)) best = h;
    }
    return best;
  }

  explosion(pos, data) {
    for (const e of this.list) {
      if (!e.active) continue;
      const c = e.dead && e.ragdoll && e.ragdoll.bodies.chest ? new THREE.Vector3().copy(e.ragdoll.bodies.chest.translation()) : e.pos.clone().add(new THREE.Vector3(0, 1, 0));
      const d = c.distanceTo(pos);
      if (d > data.damageRadius) continue;
      const los = this.game.physics.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), c);
      const k = Math.max(0, 1 - Math.max(0, d - data.lethalRadius) / (data.damageRadius - data.lethalRadius));
      const dmg = (d < data.lethalRadius ? data.maxDamage : data.maxDamage * 0.6 * k) * (los ? 1 : 0.25);
      const push = c.clone().sub(pos).normalize().add(new THREE.Vector3(0, 0.5, 0)).normalize().multiplyScalar((los ? 1 : 0.3) * 12 / (1 + d * 0.35));
      if (e.dead) { if (e.ragdoll) e.ragdoll.impulseAll(push.clone().multiplyScalar(0.6)); continue; }
      e.health -= dmg;
      if (e.health <= 0) e.die(null, null, 'grenade', push);
      else e.damage(0, 'body', push.clone().normalize(), c, 'grenade');
    }
  }

  update(dt) {
    this.nav.update(dt);
    this.grenadeCool = Math.max(0, this.grenadeCool - dt);
    // vor scharfen Granaten weglaufen
    const live = this.game.grenades ? this.game.grenades.list : [];
    for (const gr of live) {
      if (gr.t < 0.6) continue;
      const gp = gr.model.position;
      for (const e of this.list) {
        if (!e.active || e.dead || e.flee > 0) continue;
        const d = e.pos.distanceTo(gp);
        if (d < 7) {
          const away = e.pos.clone().sub(gp).setY(0);
          if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
          e.flee = 2.5; e.speed = 3.8; e.cover = null;
          e.goTo(e.pos.clone().addScaledVector(away.normalize(), 8));
        }
      }
    }
    for (const e of this.list) { if (e.flee > 0) e.flee -= dt; e.update(dt); }
  }
  postPhysics() { for (const e of this.list) e.postPhysics(); }
  reset() { this.game.director ? this.game.director.restart() : this.list.forEach((e, i) => (i < this.game.level.enemySpots.length ? e.reset() : e.deactivate())); }
}
