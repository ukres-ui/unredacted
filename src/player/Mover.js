// Bewegung der Spielerkapsel. Rapiers eingebaute Stufenhilfe blieb an Bordsteinen haengen (tools/test_mover.mjs zeigt es),
// deshalb "schwebt" die Kapsel ueber dem Boden: alles bis STEP Hoehe stoesst nicht an, die Fusshoehe kommt aus einem
// Zylinder, der nach unten getastet wird. Keine three.js-Abhaengigkeit (laeuft auch im Node-Test).
const ID = { x: 0, y: 0, z: 0, w: 1 };
const DOWN = { x: 0, y: -1, z: 0 };

export class Mover {
  constructor(R, world, body, filterGroups, groundGroups) {
    this.R = R; this.world = world; this.body = body;
    this.groups = filterGroups; this.groundGroups = groundGroups;
    this.flags = R.QueryFilterFlags.EXCLUDE_SENSORS;
    const cc = world.createCharacterController(0.015);
    cc.setUp({ x: 0, y: 1, z: 0 });
    cc.disableAutostep(); cc.disableSnapToGround();
    cc.setMaxSlopeClimbAngle(0.05); cc.setMinSlopeSlideAngle(Math.PI / 2 - 0.02);
    cc.setApplyImpulsesToDynamicBodies(true);
    if (cc.setCharacterMass) cc.setCharacterMass(85);
    this.cc = cc;
    this.out = { x: 0, y: 0, z: 0, grounded: true, stepped: 0, headHit: false };
    this._p = { x: 0, y: 0, z: 0 };
    this._d = { x: 0, y: 0, z: 0 };
  }

  // Koerperform: Gesamthoehe und Radius; unten bleibt step frei
  setShape(height, radius, collisionGroups) {
    if (this.collider) this.world.removeCollider(this.collider, false);
    this.step = Math.min(0.36, height * 0.3);
    const r = Math.min(radius, (height - this.step) / 2 - 0.005);
    const hh = Math.max(0.001, (height - this.step) / 2 - r);
    this.height = height;
    this.mid = this.step + hh + r;                         // Mitte der Kapsel ueber den Fuessen
    this.shape = new this.R.Capsule(hh, r * 0.97);
    this.foot = new this.R.Cylinder(0.03, Math.min(0.2, r * 0.75));
    this.collider = this.world.createCollider(this.R.ColliderDesc.capsule(hh, r).setCollisionGroups(collisionGroups).setFriction(0), this.body);
  }

  // Bodenhoehe unter (x, z), gesucht von y + step bis depth unter y; -Infinity = nichts
  ground(x, y, z, depth) {
    const p = this._p; p.x = x; p.y = y + this.step + 0.03; p.z = z;
    const hit = this.world.castShape(p, ID, DOWN, this.foot, 0, this.step + depth, true, this.flags, this.groundGroups, this.collider);
if (!hit) return -Infinity;
    // Taster steckt gleich fest: das Hindernis ist hoeher als eine Stufe
    return hit.time_of_impact < 0.002 ? Infinity : p.y - 0.03 - hit.time_of_impact;
  }

  free(x, y, z) {
    const p = this._p; p.x = x; p.y = y + this.mid; p.z = z;
    return !this.world.intersectionWithShape(p, ID, this.shape, this.flags, this.groundGroups, this.collider);
  }

  // feet {x,y,z} wird veraendert. vy = senkrechte Geschwindigkeit (m/s), wasGrounded = stand vorher auf dem Boden
  move(feet, dx, dy, dz, wasGrounded) {
    const o = this.out, d = this._d;
    o.stepped = 0; o.headHit = false;
    // 1) waagerecht (und nach oben) mit Entlanggleiten an Waenden
    d.x = dx; d.y = dy > 0 ? dy : 0; d.z = dz;
    this.cc.computeColliderMovement(this.collider, d, this.flags, this.groups);
    const m = this.cc.computedMovement();
    const x0 = feet.x, y0 = feet.y, z0 = feet.z;
    let mx = m.x, mz = m.z, my = dy > 0 ? m.y : 0;
    if (dy > 0 && m.y < dy * 0.5) o.headHit = true;
    let nx = x0 + mx, nz = z0 + mz, ny = y0 + my;
    // 2) Boden
    if (dy <= 0) {
      const depth = Math.max(-dy, wasGrounded ? 0.32 : 0) + 0.02;
      // geht die neue Stelle? sonst nur eine Richtung (gleiten), sonst stehen bleiben
      let g = -Infinity, done = false;
      for (let k = 0; k < 4 && !done; k++) {
        const tx = k === 0 || k === 1 ? x0 + mx : x0, tz = k === 0 || k === 2 ? z0 + mz : z0;
        g = this.ground(tx, y0, tz, depth);
        if (g === Infinity) { if (k < 3) continue; g = y0; }
        const ty = g > -Infinity ? g : y0;
        if (k < 3 && !this.free(tx, ty + 0.012, tz) && this.free(x0, y0 + 0.012, z0)) continue;
        nx = tx; nz = tz; done = true;
      }
      if (g > -Infinity && (wasGrounded || y0 + dy <= g)) { ny = g; o.grounded = true; o.stepped = g - y0; }
      else { ny = y0 + dy; o.grounded = false; }
    } else o.grounded = false;
    feet.x = nx; feet.y = ny; feet.z = nz;
    o.x = nx - x0; o.y = ny - y0; o.z = nz - z0;
    return o;
  }
}
