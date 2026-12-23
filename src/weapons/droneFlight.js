// Fluggefuehl der FPV-Drohne als reine Rechnung (ohne three.js, darum einzeln pruefbar: tools/test_flight.mjs).
// Spielerisch gemischt: Steuerung wie gehabt (WASD, Leertaste, C, Maus), aber mit Masse. Sie braucht einen Moment zum
// Beschleunigen, zieht in Kurven nach aussen, neigt sich in jede Bewegung und gleitet beim Loslassen aus.
export const FLIGHT = {
  top: 13, boost: 18.5,        // m/s (Server erlaubt 21)
  accel: 21, boostAccel: 27,   // m/s2: so stark ziehen die Motoren
  brake: 13,                   // m/s2 beim Loslassen (schwebt aus, bleibt dann stehen)
  crash: 8.5,                  // m/s senkrecht auf eine Flaeche: ab hier zuendet der Aufprall, darunter prallt sie ab
};
export const newFlight = (yaw) => ({ yaw, pitch: 0, yawT: yaw, pitchT: 0, yawV: 0, lean: 0, roll: 0, thr: 0, wob: 0, t: 0 });
const cl = (v, a, b) => Math.min(b, Math.max(a, v));

// f: Flugzustand, v: Tempo {x,y,z}, c: Eingabe {x,y,z,fast}
export function stepFlight(f, v, c, dt) {
  f.t += dt;
  // Blick folgt der Maus mit einem Hauch Traegheit: ruhige Schwenks, trotzdem direkt
  const e = 1 - Math.exp(-dt * 20), y0 = f.yaw;
  f.yaw += (f.yawT - f.yaw) * e; f.pitch += (f.pitchT - f.pitch) * e;
  f.yawV += ((f.yaw - y0) / Math.max(dt, 1e-3) - f.yawV) * (1 - Math.exp(-dt * 9));
  const cp = Math.cos(f.pitch), fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
  let wx = fx * cp * c.z - fz * c.x * 0.85, wy = Math.sin(f.pitch) * c.z + c.y * 0.65, wz = fz * cp * c.z + fx * c.x * 0.85;
  const l = Math.hypot(wx, wy, wz), top = c.fast ? FLIGHT.boost : FLIGHT.top;
  if (l > 1) { wx /= l; wy /= l; wz /= l; }
  // gewuenschtes Tempo ansteuern, aber nur so schnell, wie die Motoren ziehen
  let ax = (wx * top - v.x) * 3.2, ay = (wy * top - v.y) * 4.2, az = (wz * top - v.z) * 3.2;
  const a = Math.hypot(ax, ay, az), max = l > 0.05 ? (c.fast ? FLIGHT.boostAccel : FLIGHT.accel) : FLIGHT.brake;
  if (a > max) { const k = max / a; ax *= k; ay *= k; az *= k; }
  v.x += ax * dt; v.y += ay * dt; v.z += az * dt;
  // Neigung aus dem, was die Drohne wirklich tut: Nase runter beim Anziehen, hoch beim Bremsen, Schraeglage in der Kurve
  const af = ax * fx + az * fz, as = -ax * fz + az * fx, vf = v.x * fx + v.z * fz, vs = -v.x * fz + v.z * fx, s = 1 - Math.exp(-dt * 7);
  f.lean += (cl(-af * 0.0085 - vf * 0.0055, -0.3, 0.26) - f.lean) * s;
  f.roll += (cl(-as * 0.014 - vs * 0.017 + f.yawV * 0.085, -0.62, 0.62) - f.roll) * s;
  f.thr += (cl(0.35 + Math.hypot(ax, ay + 5, az) / 34 + (c.fast ? 0.15 : 0), 0, 1.3) - f.thr) * (1 - Math.exp(-dt * 12));
  f.wob = Math.max(0, f.wob - dt * 2.4);
  return Math.hypot(v.x, v.y, v.z);
}

// Beruehrung: n = Flaechennormale. true = harter Aufprall (zuenden), sonst abprallen und weiterfliegen
export function bounce(f, v, n) {
  const into = -(v.x * n.x + v.y * n.y + v.z * n.z);
  if (into <= 0) return false;
  if (into > FLIGHT.crash) return true;
  const k = into * 1.38;
  v.x = (v.x + n.x * k) * 0.86; v.y = (v.y + n.y * k) * 0.86; v.z = (v.z + n.z * k) * 0.86;
  f.wob = Math.min(1, f.wob + 0.25 + into * 0.09);
  return false;
}
