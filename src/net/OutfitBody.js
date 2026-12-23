// Koerper-Teile der Charakter-Cosmetics: Weste, Taschen, Rucksack, Abzeichen, Guertel, Handschuhe, Knieschoner.
// Masse im Figuren-Rahmen (x links, y oben, z vorn), siehe OutfitParts.js.
import * as THREE from 'three';
import { SLOT_INDEX as S, PATCH_COL } from '../shared/cosmetics.js';
import { COLORS as K } from './OutfitParts.js';

const CH = 'Spine2', HIP = 'Hips';
const TORSO = { cx: 0, cz: -0.005, hw: 0.232, hd: 0.21, y0: 1.04, y1: 1.64 };

// ------------------------------------------------------------------ Westen
function vest(P, id) {
  const { hw, hd, cz } = TORSO;
  const plate = (w, h, y, c = '#2e3338', d = 0.042) => {
    P.box(CH, 'fab', [w, h, d], [0, y, cz + hd + 0.004], c, { role: 2, sh: 1 });
    P.box(CH, 'fab', [w, h, d], [0, y, cz - hd - 0.004], c, { role: 2, sh: 1 });
  };
  const webbing = (y, w = 0.27, n = 3) => { for (let i = 0; i < n; i++) P.box(CH, 'fab', [w, 0.012, 0.007], [0, y - i * 0.036, cz + hd + 0.028], '#1a1d1f', { role: 2, sh: 0.55 }); };
  const straps = (w = 0.075) => { for (const sx of [-1, 1]) { P.box(CH, 'fab', [w, 0.026, 0.5], [sx * 0.105, 1.625, cz], '#22262a', { role: 2, sh: 0.8, r: [0, 0, sx * -0.12] }); } };
  const sides = (h = 0.34) => { for (const sx of [-1, 1]) P.box(CH, 'fab', [0.034, h, hd * 2 - 0.02], [sx * (hw - 0.006), 1.36, cz], '#2a2e32', { role: 2, sh: 0.9 }); };
  switch (id) {
    case 1: // Jacke ohne Weste
      P.cyl(CH, 'fab', 1, 1, 0.6, [0, 1.335, cz], '#2f353a', { s: [hw + 0.006, 0.6, hd + 0.006], seg: 18, role: 2, sh: 1 });
      P.sph(CH, 'fab', [hw - 0.01, 0.07, hd - 0.01], [0, 1.64, cz], '#2f353a', { role: 2, sh: 1 });
      P.tube(CH, 'fab', 0.072, 0.07, 0.07, [0, 1.69, cz - 0.01], '#2f353a', { s: [1, 0.09, 1], role: 2, sh: 0.9, seg: 12 });
      P.box(CH, 'fab', [0.012, 0.52, 0.008], [0, 1.36, cz + hd + 0.01], '#161819', { role: 2, sh: 0.5 });
      break;
    case 2: plate(0.3, 0.33, 1.4); straps(); webbing(1.5); sides(0.22); break;
    case 3: // voll
      plate(0.34, 0.4, 1.38, '#2b3034', 0.05); straps(0.085); webbing(1.52, 0.3, 4); sides(0.36);
      P.box(CH, 'fab', [hw * 2 + 0.035, 0.1, hd * 2 + 0.035], [0, 1.1, cz], '#252a2e', { role: 2, sh: 0.9 });
      for (const sx of [-1, 1]) P.box(CH, 'fab', [0.11, 0.2, 0.014], [sx * 0.15, 1.42, cz + hd + 0.032], '#1e2225', { role: 2, sh: 0.6 });
      break;
    case 4: // Chest-Rig
      for (const sx of [-1, 1]) { P.box(CH, 'fab', [0.045, 0.025, 0.46], [sx * 0.1, 1.64, cz], '#202428', { role: 2, sh: 0.8, r: [0, 0, sx * -0.1] }); P.box(CH, 'fab', [0.035, 0.55, 0.012], [sx * 0.11, 1.38, cz - hd - 0.006], '#202428', { role: 2, sh: 0.8 }); }
      P.box(CH, 'fab', [0.36, 0.17, 0.04], [0, 1.44, cz + hd + 0.01], '#2d3236', { role: 2, sh: 1 });
      for (const x of [-0.11, 0, 0.11]) { P.box(CH, 'fab', [0.09, 0.13, 0.03], [x, 1.43, cz + hd + 0.04], '#262a2e', { role: 2, sh: 0.9 }); P.box(CH, 'fab', [0.09, 0.025, 0.034], [x, 1.5, cz + hd + 0.044], '#1b1e20', { role: 2, sh: 0.6 }); }
      break;
    case 5: { // Warnweste
      P.cyl(CH, 'fab', 1, 1, 0.5, [0, 1.36, cz], '#d6e41c', { s: [hw + 0.01, 0.5, hd + 0.01], seg: 18, role: 2, sh: 1 });
      for (const y of [1.2, 1.48]) P.cyl(CH, 'fab', 1, 1, 0.045, [0, y, cz], '#e8ecee', { s: [hw + 0.014, 0.045, hd + 0.014], seg: 18 });
      for (const sx of [-1, 1]) P.box(CH, 'fab', [0.045, 0.3, 0.012], [sx * 0.09, 1.52, cz + hd + 0.02], '#e8ecee', { r: [0, 0, sx * -0.1] });
      break;
    }
    case 6: // schwere Weste
      plate(0.36, 0.44, 1.37, '#2a2f33', 0.055); straps(0.095); webbing(1.52, 0.32, 4); sides(0.4);
      for (const sx of [-1, 1]) {
        P.sph(CH, 'fab', [0.085, 0.05, 0.1], [sx * 0.2, 1.63, cz], '#2b3034', { role: 2, sh: 1, r: [0, 0, sx * -0.35] });
        P.box(CH, 'fab', [0.1, 0.16, 0.02], [sx * 0.08, 1.0, cz + hd + 0.02], '#2b3034', { role: 2, sh: 0.9 });
      }
      P.tube(CH, 'fab', 0.082, 0.085, 0.06, [0, 1.7, cz - 0.01], '#2b3034', { s: [1, 0.08, 1], role: 2, sh: 0.9, seg: 12 });
      P.box(CH, 'fab', [0.22, 0.16, 0.03], [0, 1.0, cz + hd + 0.02], '#2b3034', { role: 2, sh: 0.9 });
      break;
    case 7: // Fischerweste
      P.cyl(CH, 'fab', 1, 1, 0.5, [0, 1.35, cz], '#8a7a52', { s: [hw + 0.008, 0.52, hd + 0.008], seg: 18, role: 2, sh: 1 });
      for (const sx of [-1, 1]) { P.box(CH, 'fab', [0.085, 0.085, 0.034], [sx * 0.12, 1.5, cz + hd + 0.02], '#7a6c48', { role: 2, sh: 0.85 }); P.box(CH, 'fab', [0.095, 0.1, 0.036], [sx * 0.12, 1.24, cz + hd + 0.022], '#7a6c48', { role: 2, sh: 0.85 }); P.box(CH, 'fab', [0.095, 0.022, 0.04], [sx * 0.12, 1.5, cz + hd + 0.032], '#6a5d3d', { role: 2, sh: 0.7 }); }
      P.tube(CH, 'fab', 0.075, 0.08, 0.06, [0, 1.69, cz - 0.01], '#8a7a52', { s: [1, 0.08, 1], role: 2, sh: 0.95, seg: 12 });
      break;
    case 8: // Sani-Weste
      P.cyl(CH, 'fab', 1, 1, 0.5, [0, 1.36, cz], '#2e5c3a', { s: [hw + 0.01, 0.5, hd + 0.01], seg: 18, role: 2, sh: 1 });
      P.box(CH, 'fab', [0.12, 0.12, 0.01], [0, 1.45, cz + hd + 0.014], '#e4e7e8');
      P.box(CH, 'fab', [0.12, 0.12, 0.01], [0, 1.45, cz - hd - 0.014], '#e4e7e8');
      P.box(CH, 'fab', [0.07, 0.07, 0.012], [0, 1.45, cz + hd + 0.018], '#2a6ab0');
      for (const sx of [-1, 1]) P.box(CH, 'fab', [0.07, 0.12, 0.05], [sx * 0.14, 1.16, cz + hd + 0.02], '#27503a', { role: 2, sh: 0.8 });
      break;
    case 9: // Softshell
      P.cyl(CH, 'fab', 1, 1, 0.55, [0, 1.34, cz], '#1d2227', { s: [hw + 0.008, 0.56, hd + 0.008], seg: 18, role: 2, sh: 1 });
      P.tube(CH, 'fab', 0.074, 0.08, 0.06, [0, 1.7, cz - 0.01], '#1d2227', { s: [1, 0.09, 1], role: 2, sh: 0.9, seg: 12 });
      P.box(CH, 'fab', [0.01, 0.55, 0.008], [0, 1.35, cz + hd + 0.014], '#8a9096');
      for (const sx of [-1, 1]) P.box(CH, 'fab', [0.07, 0.01, 0.008], [sx * 0.11, 1.18, cz + hd + 0.014], '#8a9096');
      break;
    case 10: // Zweilagen: Jacke und Plattentraeger
      P.cyl(CH, 'fab', 1, 1, 0.58, [0, 1.34, cz], '#4a5233', { s: [hw + 0.006, 0.58, hd + 0.006], seg: 18, role: 2, sh: 1 });
      plate(0.3, 0.34, 1.4, '#22262a', 0.045); straps(); webbing(1.5); sides(0.2);
      break;
    default: break;
  }
}

// ------------------------------------------------------------------ Taschen
function pouches(P, id) {
  const { hd, cz } = TORSO, fz = cz + hd + 0.03;
  const pouch = (x, y, w, h, d, z = fz, c = '#3a3f34', o = {}) => { P.box(CH, 'fab', [w, h, d], [x, y, z], c, { role: 3, sh: 1, ...o }); P.box(CH, 'fab', [w, 0.028, d + 0.008], [x, y + h / 2 - 0.012, z + 0.002], '#1d2022', { role: 3, sh: 0.6 }); };
  switch (id) {
    case 2: for (const x of [-0.09, 0, 0.09]) pouch(x, 1.22, 0.075, 0.13, 0.045); break;
    case 3: for (const x of [-0.115, -0.04, 0.04, 0.115]) { pouch(x, 1.27, 0.072, 0.12, 0.045); pouch(x, 1.14, 0.072, 0.12, 0.045); } break;
    case 4: for (const sx of [-1, 1]) { P.rod(CH, 'fab', 'y', 0.036, 0.11, [sx * 0.12, 1.2, fz], '#3a4034', { seg: 10, role: 3, sh: 1 }); P.rod(CH, 'fab', 'y', 0.036, 0.11, [sx * 0.19, 1.2, fz - 0.03], '#3a4034', { seg: 10, role: 3, sh: 1 }); P.cone(CH, 'metal', [0.03, 0.025, 0.03], [sx * 0.12, 1.27, fz], '#6b7177'); } break;
    case 5: pouch(0.13, 1.46, 0.07, 0.14, 0.045); P.rod(CH, 'hard', 'y', 0.006, 0.12, [0.15, 1.58, fz - 0.015], '#141516', { seg: 6, r: [0, 0, -0.08] }); break;
    case 6: pouch(-0.12, 1.22, 0.11, 0.09, 0.055, fz, '#5e7a52'); P.box(CH, 'fab', [0.07, 0.016, 0.012], [-0.12, 1.22, fz + 0.034], '#e4e7e8'); P.box(CH, 'fab', [0.016, 0.07, 0.012], [-0.12, 1.22, fz + 0.034], '#e4e7e8'); break;
    case 7: P.box(CH, 'fab', [0.22, 0.1, 0.02], [0, 1.53, fz - 0.002], '#2d3236', { role: 3, sh: 1 }); for (const x of [-0.07, 0, 0.07]) P.box(CH, 'fab', [0.05, 0.03, 0.026], [x, 1.51, fz + 0.016], '#1c1f21', { role: 3, sh: 0.6 }); break;
    case 8: for (const x of [-0.17, -0.1]) pouch(x, 1.22, 0.065, 0.12, 0.045); pouch(0.14, 1.22, 0.11, 0.1, 0.05, fz, '#3b4137'); break;
    case 9: P.box(HIP, 'fab', [0.17, 0.17, 0.085], [-0.15, 1.0, -0.225], '#3a3f34', { role: 3, sh: 1 }); P.box(HIP, 'fab', [0.175, 0.04, 0.09], [-0.15, 1.075, -0.225], '#1d2022', { role: 3, sh: 0.6 }); break;
    case 10: P.box(CH, 'hard', [0.06, 0.2, 0.09], [0.14, 1.28, fz + 0.01], '#1a1c1e', { r: [0, 0, 0.08] }); P.box(CH, 'hard', [0.05, 0.1, 0.05], [0.14, 1.4, fz + 0.01], '#222', { r: [0, 0, 0.08] }); P.box(CH, 'fab', [0.066, 0.016, 0.095], [0.14, 1.36, fz + 0.01], '#2b2f33'); break;
    case 11: for (let i = 0; i < 6; i++) { const a = (i - 2.5) * 0.52, x = Math.sin(a) * 0.225, z = cz + Math.cos(a) * 0.205; P.box(HIP, 'fab', [0.07, 0.11, 0.05], [x, 1.07, z + (z > 0 ? 0.015 : -0.015)], '#3a3f34', { role: 3, sh: 1, r: [0, a, 0] }); } break;
    default: break;
  }
}

// ------------------------------------------------------------------ Rucksaecke
function pack(P, id) {
  const { hd, cz } = TORSO, bz = cz - hd;
  const strap = () => { for (const sx of [-1, 1]) P.box(CH, 'fab', [0.05, 0.02, 0.5], [sx * 0.11, 1.625, cz], '#1d2023', { role: 3, sh: 0.7, r: [0, 0, sx * -0.12] });
    for (const sx of [-1, 1]) P.box(CH, 'fab', [0.05, 0.26, 0.014], [sx * 0.145, 1.48, cz + hd + 0.016], '#1d2023', { role: 3, sh: 0.7 }); };     // Traeger auch vorn
  const body = (w, h, d, y, c = '#3d4435', o = {}) => {
    P.box(CH, 'fab', [w, h, d], [0, y, bz - d / 2 - 0.006], c, { role: 3, sh: 1, ...o });
    for (const sx of [-1, 1]) { P.box(CH, 'fab', [0.022, h * 0.92, 0.008], [sx * w * 0.27, y, bz - d - 0.026], '#16181a', { role: 3, sh: 0.5 }); P.box(CH, 'hard', [0.034, 0.024, 0.012], [sx * w * 0.27, y - h * 0.1, bz - d - 0.03], '#101112'); }   // Gurte mit Schnallen
  };
  const flap = (w, y, d, h = 0.1) => P.box(CH, 'fab', [w + 0.01, h, 0.02], [0, y, bz - d - 0.012], '#2a2f2b', { role: 3, sh: 0.75 });
  switch (id) {
    case 1: P.box(CH, 'fab', [0.2, 0.15, 0.08], [0, 1.28, bz - 0.04], '#3d4435', { role: 3, sh: 1 }); P.box(CH, 'fab', [0.205, 0.04, 0.085], [0, 1.34, bz - 0.04], '#242823', { role: 3, sh: 0.6 }); break;
    case 2: body(0.31, 0.38, 0.15, 1.4); flap(0.31, 1.5, 0.15, 0.16); strap(); for (const sx of [-1, 1]) P.box(CH, 'fab', [0.03, 0.2, 0.08], [sx * 0.17, 1.32, bz - 0.06], '#2a2f2b', { role: 3, sh: 0.8 }); break;
    case 3: body(0.34, 0.48, 0.2, 1.38); flap(0.34, 1.54, 0.2, 0.2); strap(); for (const sx of [-1, 1]) P.box(CH, 'fab', [0.07, 0.24, 0.1], [sx * 0.2, 1.28, bz - 0.07], '#33392d', { role: 3, sh: 0.9 }); P.box(CH, 'fab', [0.24, 0.1, 0.06], [0, 1.36, bz - 0.23], '#2a2f2b', { role: 3, sh: 0.8 }); break;
    case 4: body(0.42, 0.62, 0.26, 1.34); flap(0.42, 1.6, 0.26, 0.2); strap(); for (const sx of [-1, 1]) P.box(CH, 'fab', [0.08, 0.3, 0.12], [sx * 0.25, 1.2, bz - 0.09], '#33392d', { role: 3, sh: 0.9 }); P.rod(CH, 'fab', 'x', 0.075, 0.38, [0, 1.0, bz - 0.12], '#4a4f3a', { seg: 12, role: 3, sh: 1.1 }); break;
    case 5: P.box(CH, 'hard', [0.24, 0.3, 0.1], [0, 1.4, bz - 0.056], '#2c3128'); P.box(CH, 'metal', [0.2, 0.04, 0.012], [0, 1.52, bz - 0.11], '#8a9096'); for (const x of [-0.06, 0.06]) P.rod(CH, 'hard', 'z', 0.015, 0.012, [x, 1.4, bz - 0.114], '#16181a', { seg: 10 }); P.rod(CH, 'hard', 'y', 0.007, 0.8, [-0.08, 1.88, bz - 0.07], '#141516', { seg: 6, r: [-0.08, 0, 0.1] }); P.rod(CH, 'hard', 'y', 0.02, 0.04, [-0.08, 1.58, bz - 0.07], '#1a1c1e', { seg: 8 }); strap(); break;
    case 6: body(0.34, 0.34, 0.14, 1.38, '#5e7a52'); for (const x of [-0.1, 0.1]) P.box(CH, 'fab', [0.1, 0.18, 0.012], [x, 1.38, bz - 0.158], '#e4e7e8'); P.box(CH, 'fab', [0.018, 0.2, 0.012], [0.0, 1.38, bz - 0.16], '#2a6ab0'); P.box(CH, 'fab', [0.12, 0.05, 0.012], [0, 1.58, bz - 0.14], '#2a2f2b'); strap(); break;
    case 7: body(0.26, 0.32, 0.12, 1.36); P.rod(CH, 'fab', 'x', 0.082, 0.4, [0, 1.62, bz - 0.09], '#6b6a4a', { seg: 12, role: 3, sh: 1.2 }); for (const x of [-0.12, 0.12]) P.box(CH, 'fab', [0.016, 0.17, 0.015], [x, 1.62, bz - 0.09], '#1d2023'); strap(); break;
    case 8: body(0.28, 0.46, 0.065, 1.4, '#2b3036'); P.rod(CH, 'hard', 'y', 0.008, 0.6, [0.12, 1.5, bz - 0.04], '#1a1c1e', { seg: 6, r: [0, 0, 0.5] }); P.box(CH, 'hard', [0.07, 0.03, 0.02], [0.1, 1.64, bz - 0.04], '#c6ced4'); strap(); break;
    case 9: P.rod(CH, 'fab', 'y', 0.12, 0.62, [0.02, 1.22, bz - 0.14], '#4b5232', { seg: 12, r: [0.2, 0, 1.0], role: 3, sh: 1 }); P.box(CH, 'fab', [0.04, 0.16, 0.012], [0.15, 1.12, bz - 0.2], '#1d2023', { r: [0, 0, 1.0] }); strap(); break;
    case 10: P.box(CH, 'metal', [0.3, 0.2, 0.15], [0, 1.37, bz - 0.09], '#4b5232', { role: 3, sh: 1 }); P.box(CH, 'metal', [0.3, 0.018, 0.16], [0, 1.47, bz - 0.09], '#3a4029'); P.box(CH, 'metal', [0.12, 0.012, 0.02], [0, 1.5, bz - 0.09], '#6b7177'); P.box(CH, 'fab', [0.26, 0.03, 0.02], [0, 1.4, bz - 0.01], '#1d2023'); P.box(CH, 'fab', [0.26, 0.4, 0.016], [0, 1.4, bz - 0.01], '#2a2f2b'); strap(); break;
    default: break;
  }
}

// ------------------------------------------------------------------ Abzeichen (Oberarm aussen, beide Seiten) und Schulterteile
function badges(P, id, ctx) {
  if (id === 0) return;
  const pc = PATCH_COL[ctx.o[S.abzF]].c;
  const dark = '#16181a';
  if (id === 9) { // Epauletten
    for (const sx of [-1, 1]) { P.box(CH, 'fab', [0.065, 0.012, 0.13], [sx * 0.185, 1.655, -0.01], '#232629', { role: 2, sh: 0.8, r: [0, 0, sx * -0.28] }); for (const dz of [-0.03, 0.01]) P.box(CH, 'fab', [0.05, 0.004, 0.014], [sx * 0.186, 1.663, dz], pc, { r: [0, 0, sx * -0.28] }); }
    return;
  }
  if (id === 10) { // Schulterpolster
    for (const sx of [-1, 1]) { P.sph(CH, 'hard', [0.085, 0.05, 0.1], [sx * 0.215, 1.63, -0.01], '#2a2d30', { r: [0, 0, sx * -0.4], role: 2, sh: 0.8 }); P.box(CH, 'hard', [0.03, 0.012, 0.11], [sx * 0.21, 1.665, -0.01], pc, { r: [0, 0, sx * -0.4] }); }
    return;
  }
  for (const side of ['Left', 'Right']) {
    const sx = side === 'Left' ? 1 : -1, bone = side + 'Arm', t = 0.42, ct = Math.cos(t), st = Math.sin(t);
    // Mitte des Flecks am Oberarm aussen; u = nach vorn, v = am Arm entlang nach oben, n = nach aussen (der Arm haengt schraeg nach aussen unten)
    const c = [sx * 0.322, 1.405, -0.032];
    const at = (u, v, n = 0) => [c[0] + sx * (n * ct - v * st), c[1] + n * st + v * ct, c[2] + u];
    const B = (w, h, x, y, col, rot = 0, th = 0.006) => P.box(bone, 'fab', [th, h, w], at(x, y, 0.0), col, { r: [rot, 0, sx * t], ord: 'ZXY' });
    B(0.1, 0.115, 0, 0, dark, 0, 0.007);
    switch (id) {
      case 1: B(0.085, 0.022, 0, 0.034, pc); B(0.085, 0.022, 0, 0, '#e4e7e8'); B(0.085, 0.022, 0, -0.034, pc); break;
      case 2: B(0.06, 0.016, -0.026, 0.01, pc, 0.7); B(0.06, 0.016, 0.026, 0.01, pc, -0.7); B(0.06, 0.016, -0.026, -0.025, '#e4e7e8', 0.7); B(0.06, 0.016, 0.026, -0.025, '#e4e7e8', -0.7); break;
      case 3: P.put(bone, 'fab', RING(), { s: [0.036, 0.036, 0.036], p: at(0, 0, 0.004), c: pc, r: [0, Math.PI / 2, sx * t], ord: 'ZYX' }); B(0.02, 0.02, 0, 0, '#e4e7e8', 0.78); break;
      case 4: for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; B(0.016, 0.05, Math.sin(a) * 0.02, Math.cos(a) * 0.02, pc, -a, 0.008); } B(0.03, 0.03, 0, 0, '#e4e7e8', 0.78); break;
      case 5: B(0.022, 0.07, 0, -0.012, pc); B(0.04, 0.02, -0.02, 0.026, pc, 0.8); B(0.04, 0.02, 0.02, 0.026, pc, -0.8); break;
      case 6: B(0.03, 0.06, -0.012, 0.02, pc, 0.45); B(0.03, 0.06, 0.012, -0.02, pc, 0.45); B(0.05, 0.016, 0, 0, '#e4e7e8', 0); break;
      case 7: B(0.06, 0.06, 0, 0, pc, 0.785); B(0.03, 0.03, 0, 0, '#e4e7e8', 0.785); break;
      case 8: for (const y of [0.026, -0.018]) { B(0.055, 0.014, -0.022, y, pc, 0.7); B(0.055, 0.014, 0.022, y, pc, -0.7); } break;
      case 11: for (const [x, y, cc] of [[-0.02, 0.02, pc], [0.02, 0.02, '#e4e7e8'], [-0.02, -0.02, '#e4e7e8'], [0.02, -0.02, pc]]) B(0.04, 0.04, x, y, cc, 0, 0.008); break;
      default: break;
    }
  }
}
let _rg = null;
const RING = () => _rg || (_rg = new THREE.TorusGeometry(1, 0.22, 6, 14));

// ------------------------------------------------------------------ Guertel
function belt(P, id, ctx) {
  if (id === 0) return;
  const y = 1.02, rx = 0.236, rz = 0.205, cz = -0.005, w = id === 2 || id >= 5 ? 0.07 : 0.045;
  const bc = '#1d2022';
  if (id !== 6) {
    P.tube(HIP, 'fab', rx, rx, w, [0, y, cz], bc, { s: [1, w, rz / rx * 1.0], seg: 20, role: 3, sh: 0.45 });
    P.box(HIP, 'metal', [0.05, w + 0.01, 0.014], [0, y, cz + rz + 0.006], '#6b7177');
  }
  const pch = (x, z, w2, h, d, rot = 0, c = '#3a3f34') => P.box(HIP, 'fab', [w2, h, d], [x, y - 0.0, z], c, { r: [0, rot, 0], role: 3, sh: 1 });
  switch (id) {
    case 2: pch(0.085, cz + rz + 0.035, 0.07, 0.12, 0.05); pch(-0.085, cz + rz + 0.035, 0.07, 0.12, 0.05); pch(0.225, cz + 0.02, 0.05, 0.11, 0.09, 1.57); pch(0, cz - rz - 0.04, 0.16, 0.1, 0.07); break;
    case 3: P.box('RightUpLeg', 'hard', [0.05, 0.22, 0.1], [-0.215, 0.82, 0.015], '#16181a'); P.box('RightUpLeg', 'hard', [0.045, 0.09, 0.07], [-0.215, 0.7, 0.02], '#101112'); P.box('RightUpLeg', 'fab', [0.04, 0.012, 0.11], [-0.215, 0.92, 0.015], '#1d2022'); P.box('RightUpLeg', 'fab', [0.04, 0.012, 0.11], [-0.215, 0.75, 0.015], '#1d2022'); break;
    case 4: P.box(HIP, 'hard', [0.05, 0.13, 0.085], [0.235, y - 0.02, cz], '#16181a', { r: [0, 0, -0.1] }); P.rod(HIP, 'hard', 'y', 0.006, 0.26, [0.235, y + 0.19, cz - 0.02], '#141516', { seg: 6 }); break;
    case 5: for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.58, x = Math.sin(a) * rx, z = cz + Math.cos(a) * rz; pch(x * 1.01 + Math.sin(a) * 0.03, z + Math.cos(a) * 0.03, 0.06, 0.1, 0.045, a); } break;
    case 6: for (const sx of [-1, 1]) { P.box(CH, 'fab', [0.04, 0.62, 0.012], [sx * 0.1, 1.33, 0.221], '#c4402a', { role: 3, sh: 1 }); P.box(CH, 'fab', [0.04, 0.62, 0.012], [sx * 0.1, 1.33, -0.231], '#c4402a', { role: 3, sh: 1 }); } P.tube(HIP, 'fab', rx, rx, 0.04, [0, y, cz], bc, { s: [1, 0.04, rz / rx], seg: 20 }); break;
    case 7: for (const [a, c] of [[0.9, '#c9ced1'], [1.15, '#c9ced1'], [-0.9, '#d6b81c']]) { const x = Math.sin(a) * rx * 1.03, z = cz + Math.cos(a) * rz * 1.03; P.put(HIP, 'metal', RING(), { s: [0.026, 0.026, 0.026], p: [x, y - 0.045, z], c, r: [0, a, 0] }); } P.rod(HIP, 'fab', 'x', 0.05, 0.05, [-0.235, y - 0.01, cz], '#5a5f48', { seg: 10 }); break;
    case 8: pch(0.11, cz + rz + 0.035, 0.1, 0.1, 0.05, 0, '#5e7a52'); P.box(HIP, 'fab', [0.06, 0.012, 0.012], [0.11, y, cz + rz + 0.062], '#e4e7e8'); P.box(HIP, 'fab', [0.012, 0.06, 0.012], [0.11, y, cz + rz + 0.062], '#e4e7e8'); pch(0.225, cz, 0.05, 0.1, 0.08, 1.57); break;
    default: break;
  }
}

// ------------------------------------------------------------------ Handschuhe (Zusatzteile; die Farbe setzt Outfit.js am Originalmaterial)
function gloves(P, id, ctx) {
  const dark = '#141516';
  for (const side of ['Left', 'Right']) {
    const sx = side === 'Left' ? 1 : -1, hand = side + 'Hand', fore = side + 'ForeArm';
    if (id === 6) { P.box(hand, 'hard', [0.03, 0.05, 0.085], [sx * 0.372, 1.03, 0.04], '#1a1c1e', { r: [0, 0, sx * -0.2] }); for (const dz of [-0.025, 0, 0.025]) P.sph(hand, 'hard', [0.016, 0.02, 0.012], [sx * 0.376, 1.0, 0.04 + dz], '#2a2d30', { low: true }); }
    if (id === 7) { P.tube(fore, 'fab', 0.052, 0.058, 0.13, [sx * 0.334, 1.135, 0.03], dark, { s: [1, 0.13, 1], seg: 12, r: [0, 0, sx * -0.3] }); P.box(fore, 'fab', [0.012, 0.02, 0.09], [sx * 0.318, 1.17, 0.03], '#2a2d30', { r: [0, 0, sx * -0.3] }); }
    if (id === 8) P.tube(fore, 'fab', 0.05, 0.054, 0.06, [sx * 0.338, 1.115, 0.03], '#d6b81c', { s: [1, 0.06, 1], seg: 12, r: [0, 0, sx * -0.3] });
  }
}

// ------------------------------------------------------------------ Knieschoner
function knees(P, id) {
  if (id === 0) return;
  for (const side of ['Left', 'Right']) {
    const sx = side === 'Left' ? 1 : -1, leg = side + 'Leg', arm = side + 'ForeArm';
    const kx = sx * 0.158, ky = 0.51, kz = 0.075;
    const pad = (w, h, d, y, c, o = {}) => P.box(leg, 'hard', [w, h, d], [kx, y, kz], c, o);
    switch (id) {
      case 1: pad(0.1, 0.12, 0.04, ky, '#1c1e20'); pad(0.1, 0.02, 0.052, ky, '#101112'); break;
      case 2: pad(0.13, 0.16, 0.055, ky, '#1c1e20'); pad(0.12, 0.03, 0.062, ky + 0.04, '#2a2d30'); pad(0.12, 0.03, 0.062, ky - 0.04, '#2a2d30'); break;
      case 3: P.sph(leg, 'hard', [0.062, 0.08, 0.04], [kx, ky, kz + 0.005], '#16181a'); P.box(leg, 'fab', [0.12, 0.014, 0.02], [kx, ky + 0.05, kz - 0.03], '#2a2d30'); P.box(leg, 'fab', [0.12, 0.014, 0.02], [kx, ky - 0.05, kz - 0.03], '#2a2d30'); break;
      case 4: P.sph(leg, 'fab', [0.07, 0.085, 0.04], [kx, ky, kz], '#26292c', { low: true }); break;
      case 5: pad(0.1, 0.12, 0.045, ky, '#1c1e20'); P.box(leg, 'hard', [0.075, 0.3, 0.03], [kx, ky - 0.2, kz - 0.02], '#16181a', { r: [-0.04, 0, 0] }); break;
      case 6: pad(0.1, 0.12, 0.045, ky, '#1c1e20'); P.sph(arm, 'hard', [0.05, 0.06, 0.04], [sx * 0.31, 1.24, -0.03], '#1c1e20', { low: true, r: [0, 0, sx * -0.42] }); break;
      case 7: pad(0.085, 0.1, 0.035, ky, '#d6b81c'); pad(0.075, 0.02, 0.045, ky, '#16181a'); break;
      case 8: pad(0.12, 0.2, 0.06, ky, '#2a2d30'); pad(0.1, 0.04, 0.07, ky + 0.08, '#16181a'); P.box(leg, 'hard', [0.11, 0.26, 0.04], [kx, ky - 0.22, kz - 0.005], '#2a2d30'); break;
      default: break;
    }
  }
}

export function buildBody(P, ctx) {
  const o = ctx.o;
  vest(P, o[S.weste]);
  pouches(P, o[S.taschen]);
  pack(P, o[S.rucksack]);
  badges(P, o[S.abzeichen], ctx);
  belt(P, o[S.guertel], ctx);
  gloves(P, o[S.handschuhe], ctx);
  knees(P, o[S.knie]);
  return { origPouches: o[S.taschen] === 0 };
}
