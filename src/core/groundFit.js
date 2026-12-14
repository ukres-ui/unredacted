import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Reparatur der Hueft-Hoehe in den uebertragenen Animationen.
// Die Quaternius-Clips wurden auf Sketchfab-Skelette mit Zentimeter-Massstab (Armature 0.01) uebertragen; dabei landete
// die Hueft-Verschiebung in falschen Einheiten, die Figuren steckten fast einen Meter im Boden.
// Loesung: Hueftspur je Clip neu berechnen. Fuer jedes Bild wird die Figur so weit angehoben, dass der tiefste Koerperteil
// (mit seiner Dicke) gerade den Boden beruehrt. Das ergibt auch das natuerliche Auf und Ab beim Gehen.
// (UE: entspricht Root-Motion/Pelvis-Fix im IK Retargeter.)

export const short = (n) => n.replace(/_\d+$/, '').replace(/^mixamorig:?/, '');
export const clipName = (n) => n.split('|').pop();

// Dicke je Knochen (Abstand Gelenk -> Oberflaeche nach unten)
const RAD = {
  LeftToeBase: 0.035, RightToeBase: 0.035, LeftToe_End: 0.025, RightToe_End: 0.025, LeftFoot: 0.1, RightFoot: 0.1,
  LeftLeg: 0.07, RightLeg: 0.07, LeftUpLeg: 0.1, RightUpLeg: 0.1, Hips: 0.13, Spine: 0.13, Spine1: 0.13, Spine2: 0.14,
  LeftShoulder: 0.09, RightShoulder: 0.09, LeftArm: 0.07, RightArm: 0.07, LeftForeArm: 0.055, RightForeArm: 0.055,
  LeftHand: 0.04, RightHand: 0.04, Neck: 0.07, Head: 0.11, HeadTop_End: 0.06,
};

export function fixClips(scene, clips, { fps = 30 } = {}) {
  if (scene.userData.groundFixed) return scene.userData.groundFixed;
  const root = SkeletonUtils.clone(scene);
  root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  const bones = {};
  root.traverse((o) => { if (o.isBone) bones[short(o.name)] = o; });
  const hips = bones.Hips;
  if (!hips) return { fwd: new THREE.Vector3(0, 0, 1) };
  const par = hips.parent;
  par.updateWorldMatrix(true, false);
  const inv = par.matrixWorld.clone().invert();
  const base = new THREE.Vector3(0, 0, 0).applyMatrix4(inv);                     // Huefte genau ueber dem Ursprung
  const upL = new THREE.Vector3(0, 1, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(inv)); // 1 m nach oben, lokal
  const list = Object.entries(bones).filter(([n]) => RAD[n] !== undefined);
  const tmp = new THREE.Vector3();
  const mixer = new THREE.AnimationMixer(root);
  const posName = hips.name + '.position';

  const pose = (clip, t) => {
    const a = mixer.clipAction(clip);
    a.play(); a.time = t; a.setEffectiveWeight(1);
    mixer.update(0);
    hips.position.copy(base);
    root.updateMatrixWorld(true);
    return a;
  };
  const lowest = () => {
    let r = -1e9;
    for (const [n, b] of list) { b.getWorldPosition(tmp); r = Math.max(r, RAD[n] - tmp.y); }
    return r;
  };

  // Feinabgleich an der echten Haut: im Stand soll die Sohle genau auf 0 liegen
  let skinOff = 0;
  const idle = clips.find((c) => clipName(c.name) === 'idle') || clips[0];
  let fwd = new THREE.Vector3(0, 0, 1);
  if (idle) {
    idle.tracks = idle.tracks.filter((t) => t.name !== posName);
    const a = pose(idle, 0);
    const r = lowest();
    hips.position.copy(base).addScaledVector(upL, r);
    root.updateMatrixWorld(true);
    let minY = Infinity;
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      o.computeBoundingBox();
      const bb = o.boundingBox.clone().applyMatrix4(o.matrixWorld);
      minY = Math.min(minY, bb.min.y);
    });
    if (Number.isFinite(minY) && Math.abs(minY) < 0.12) skinOff = -minY;
    // Blickrichtung: Fuss -> Zehe beider Fuesse
    const d = new THREE.Vector3();
    for (const s of ['Left', 'Right']) {
      const f = bones[s + 'Foot'], t = bones[s + 'ToeBase'];
      if (f && t) d.add(t.getWorldPosition(new THREE.Vector3()).sub(f.getWorldPosition(new THREE.Vector3())));
    }
    d.y = 0;
    if (d.lengthSq() > 1e-6) fwd = d.normalize();
    a.stop();
  }

  for (const clip of clips) {
    clip.tracks = clip.tracks.filter((t) => t.name !== posName);
    const n = Math.max(2, Math.round(clip.duration * fps) + 1);
    const raise = new Float32Array(n);
    let a = null;
    for (let i = 0; i < n; i++) {
      a = pose(clip, clip.duration * i / (n - 1));
      raise[i] = lowest() + skinOff;
    }
    if (a) a.stop();
    mixer.uncacheAction(clip);
    mixer.uncacheClip(clip);
    const times = new Float32Array(n), vals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = (raise[Math.max(0, i - 1)] + 2 * raise[i] + raise[Math.min(n - 1, i + 1)]) / 4;
      times[i] = clip.duration * i / (n - 1);
      tmp.copy(base).addScaledVector(upL, r);
      vals[i * 3] = tmp.x; vals[i * 3 + 1] = tmp.y; vals[i * 3 + 2] = tmp.z;
    }
    clip.tracks.push(new THREE.VectorKeyframeTrack(posName, times, vals));
  }
  // Blickrichtung genauer: Beckenachse (links -> rechts) ueber einen Gehzyklus gemittelt
  const walk = clips.find((c) => clipName(c.name) === 'walk');
  if (walk && bones.LeftUpLeg && bones.RightUpLeg) {
    const side = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      pose(walk, walk.duration * i / 12);
      side.add(bones.RightUpLeg.getWorldPosition(new THREE.Vector3()).sub(bones.LeftUpLeg.getWorldPosition(new THREE.Vector3())));
    }
    mixer.clipAction(walk).stop();
    side.y = 0;
    if (side.lengthSq() > 1e-6) fwd = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), side.normalize()).normalize();
  }
  const out = { fwd, hipsName: hips.name };
  scene.userData.groundFixed = out;
  return out;
}

// Oberkoerper-Ausrichtung angleichen: Clips wie "Zielen" drehen oft die Huefte (seitliche Schiesshaltung) und gleichen
// das im Ruecken aus. Mischt man den Oberkoerper solcher Clips auf die Beine eines anderen Clips, verdreht er sich.
// Abhilfe (wie "Mesh Space Rotation Blend" in UE): die Drehung des ersten Oberkoerper-Knochens je Clip so korrigieren,
// dass er relativ zum Becken der Ruhe-Haltung genauso steht wie im Original-Clip.
export function alignUpperBody(scene, clips, { ref = 'idle', parent = 'Spine', child = 'Spine1' } = {}) {
  const root = SkeletonUtils.clone(scene);
  root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1);
  const bones = {};
  root.traverse((o) => { if (o.isBone) bones[short(o.name)] = o; });
  const P = bones[parent], C = bones[child];
  if (!P || !C) return;
  const mixer = new THREE.AnimationMixer(root);
  const parentQ = (clip) => {
    const a = mixer.clipAction(clip);
    a.play(); a.time = Math.min(0.05, clip.duration * 0.1); a.setEffectiveWeight(1);
    mixer.update(0);
    root.updateMatrixWorld(true);
    const q = P.getWorldQuaternion(new THREE.Quaternion());
    a.stop(); mixer.uncacheAction(clip);
    return q;
  };
  const refClip = clips.find((c) => clipName(c.name) === ref);
  if (!refClip) return;
  const qRef = parentQ(refClip);
  const childTrack = C.name + '.quaternion';
  for (const clip of clips) {
    if (clip === refClip) continue;
    const tr = clip.tracks.find((t) => t.name === childTrack);
    if (!tr) continue;
    const qc = parentQ(clip);
    const corr = qRef.clone().invert().multiply(qc);
    const q = new THREE.Quaternion();
    for (let i = 0; i < tr.values.length; i += 4) {
      q.fromArray(tr.values, i).premultiply(corr).normalize();
      q.toArray(tr.values, i);
    }
    clip.userData = clip.userData || {};
    clip.userData.upperCorr = corr;
  }
}

// Teilt einen Clip in Ober- und Unterkoerper (fuer Gehen + Zielen gleichzeitig). (UE: Layered Blend per Bone.)
// Achtung: vorher alignUpperBody auf eine KOPIE anwenden (die Korrektur gilt nur fuer den Oberkoerper-Teil).
const LOWER = new Set(['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'LeftToe_End', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase', 'RightToe_End']);
export function splitClips(clips, scene = null) {
  const upper = [], lower = [];
  // Oberkoerper aus korrigierten Kopien (siehe alignUpperBody), Unterkoerper aus den Originalen
  const up = clips.map((c) => c.clone());
  if (scene) alignUpperBody(scene, up);
  const isLower = (t) => LOWER.has(short(t.name.split('.')[0]));
  clips.forEach((c, i) => {
    const name = clipName(c.name);
    upper.push(new THREE.AnimationClip(name, c.duration, up[i].tracks.filter((t) => !isLower(t))));
    lower.push(new THREE.AnimationClip(name, c.duration, c.tracks.filter(isLower)));
  });
  return { upper, lower };
}
