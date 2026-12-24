import * as THREE from 'three';
import { weakGpu } from '../core/Quality.js';
import { G } from '../core/Physics.js';
import { moodOf } from '../world/Moods.js';
import { sunMap, distance } from './WorldShade.js';

// Turbo-Grafik fuer PCs ohne echte Grafikkarte. Statt 20 Lampen pro Bildpunkt zu rechnen, wird das Licht der Karte beim
// Laden EINMAL in ein grobes 3D-Raster geschrieben (Strahlen zu jeder Lampe, Waende werfen also Schatten). Jede Oberflaeche
// liest danach nur noch zwei Texturen. Taschenlampe und Muendungsfeuer kommen als kleine Rechnung dazu.
const DX = 0.8, DY = 1.1, Y0 = 0.5, NY = 8, MAXE = 14;   // Raster; MAXE = hoechste gespeicherte Helligkeit

const U = {
  tVol: { value: null }, uVMin: { value: new THREE.Vector3() }, uVInv: { value: new THREE.Vector3() },
  uExp: { value: 1 }, uFog: { value: new THREE.Vector4(0.04, 0.05, 0.07, 0.022) },
  uFlP: { value: new THREE.Vector3() }, uFlD: { value: new THREE.Vector3(0, 0, -1) }, uFl: { value: 0 },
  uMzP: { value: new THREE.Vector3() }, uMz: { value: 0 },
  // Stimmung der Karte (Moods.js) und die einmal gerechneten Schatten (WorldShade.js)
  uSky: { value: new THREE.Vector3(0.075, 0.095, 0.15) }, uBase: { value: new THREE.Vector3(0.035, 0.042, 0.058) },
  uSun: { value: new THREE.Vector3() }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, tSun: { value: null }, uSunM: { value: new THREE.Matrix4() },
  tDist: { value: null }, uDMin: { value: new THREE.Vector3() }, uDInv: { value: new THREE.Vector3() },
};
const SUN_GLSL = /* glsl */ `
uniform vec3 uSky, uBase;
uniform highp sampler2DShadow tSun; uniform mat4 uSunM; uniform vec3 uSun, uSunD;
float sunVis(vec3 w) {
  vec3 p = (uSunM * vec4(w, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  p.z -= 0.0007;
  #ifdef TURBO_LITE
    return texture(tSun, p);
  #else
    vec2 o = vec2(0.9 / 2048.0, 0.35 / 2048.0);
    return 0.25 * (texture(tSun, p + vec3(o.x, o.y, 0.0)) + texture(tSun, p + vec3(-o.y, o.x, 0.0)) + texture(tSun, p + vec3(-o.x, -o.y, 0.0)) + texture(tSun, p + vec3(o.y, -o.x, 0.0)));
  #endif
}
`;
const DIST_GLSL = /* glsl */ `
uniform highp sampler3D tDist; uniform vec3 uDMin, uDInv; uniform float uArch;
// dunkle Ecken: ist einen halben Meter vor der Flaeche schon wieder eine Wand oder ein Moebel, kommt dort weniger Licht hin
float corner(vec3 w, vec3 n) {
  vec2 d = min(texture(tDist, (w + n * 0.42 - uDMin) * uDInv).rg * 2.86, 1.0);
  d = d * (2.0 - d);
  return uArch > 0.75 ? mix(0.34, 1.0, d.r) * mix(0.42, 1.0, d.g) : mix(0.45, 1.0, d.r);
}
`;

const VERT_HEAD = /* glsl */ `
varying vec3 vTW; varying vec3 vTN; varying vec3 vTL;
#ifdef TURBO_DYN
varying vec4 vTF;
#endif
uniform highp sampler3D tVol; uniform vec3 uVMin, uVInv, uSky, uBase; uniform vec4 uFog; uniform vec3 uMzP; uniform float uMz, uTGain;
`;
const VERT = /* glsl */ `#include <project_vertex>
{
  vec4 tw = vec4(transformed, 1.0);
  #if defined(USE_SKINNING) || defined(USE_ENVMAP)
    vec3 tn = objectNormal;
  #else
    vec3 tn = normal;
  #endif
  #ifdef USE_BATCHING
    tw = batchingMatrix * tw; tn = mat3(batchingMatrix) * tn;
  #endif
  #ifdef USE_INSTANCING
    tw = instanceMatrix * tw; tn = mat3(instanceMatrix) * tn;
  #endif
  tw = modelMatrix * tw; tn = normalize(mat3(modelMatrix) * tn + vec3(1e-5));
  vTW = tw.xyz; vTN = tn;
  vTL = vec3(0.0);
  #ifdef TURBO_DYN
  vec3 toC = cameraPosition - tw.xyz; float dC = length(toC);
  float f = uFog.w * dC; f = 1.0 - exp(-f * f);
  vTF = vec4(uFog.rgb, f);
  if (uMz > 0.0) { vec3 m = uMzP - tw.xyz; float d2 = dot(m, m) + 0.15; vTL += vec3(1.0, 0.72, 0.42) * uMz * max(0.15, dot(m, tn) / sqrt(d2)) / d2; }
    // bewegliche Dinge: Licht am Punkt, Richtung aus dem Helligkeitsgefaelle, dazu ein weicher Glanz
    vec3 c = (tw.xyz - uVMin) * uVInv;
    vec4 a = textureLod(tVol, c, 0.0);
    vec3 e = uVInv * 0.9;
    float gx = textureLod(tVol, c + vec3(e.x, 0.0, 0.0), 0.0).g - textureLod(tVol, c - vec3(e.x, 0.0, 0.0), 0.0).g;
    float gz = textureLod(tVol, c + vec3(0.0, 0.0, e.z), 0.0).g - textureLod(tVol, c - vec3(0.0, 0.0, e.z), 0.0).g;
    vec3 kd = normalize(vec3(gx * 3.0, 0.42, gz * 3.0));
    float nl = dot(tn, kd) * 0.5 + 0.5;
    vec3 E = a.rgb * a.rgb * ${MAXE.toFixed(1)} + uBase * 1.45 + uSky * a.a;
    vec3 h = normalize(kd + toC / max(dC, 1e-3));
    float sp = max(dot(tn, h), 0.0); sp *= sp; sp *= sp; sp *= sp;
    vTL += E * (nl * nl * 1.15 + 0.16) * uTGain + E * sp * uTGain * 0.55;
  #endif
}`;
const FRAG_HEAD = /* glsl */ `
varying vec3 vTW; varying vec3 vTN; varying vec3 vTL;
#ifdef TURBO_DYN
varying vec4 vTF;
#endif
uniform highp sampler3D tVol; uniform vec3 uVMin, uVInv, uFlP, uFlD, emissive, uMzP; uniform vec4 uFog; uniform float uExp, uFl, uMz;
${SUN_GLSL}`;
const FRAG = /* glsl */ `
{
  vec3 E = vTL;
  #ifndef TURBO_DYN
    vec4 v = texture(tVol, (vTW + vTN * 0.4 - uVMin) * uVInv);
    E += v.rgb * v.rgb * ${MAXE.toFixed(1)} + uBase * 1.2 + uSky * v.a * (vTN.y * 0.35 + 0.65);
    E *= 0.86 + 0.14 * vTN.y + 0.07 * vTN.x;
    if (uMz > 0.0) { vec3 mz = uMzP - vTW; float m2 = dot(mz, mz) + 0.3; E += vec3(1.0, 0.72, 0.42) * (uMz * max(0.1, dot(mz, vTN) * inversesqrt(m2)) / m2); }
    // Nebel je Bildpunkt (grosse Flaechen), ohne exp(): schnelle Naeherung
    vec3 td = vTW - cameraPosition; float tf = uFog.w * uFog.w * dot(td, td); vec4 vTF = vec4(uFog.rgb, tf / (1.0 + tf));
  #endif
  { float sn = dot(vTN, uSunD); if (sn > 0.0) E += uSun * (sn * sunVis(vTW + vTN * 0.04)); }
  if (uFl > 0.0) {
    vec3 fd = vTW - uFlP; float d2 = dot(fd, fd) + 0.05; float il = inversesqrt(d2); fd *= il;
    float cone = clamp((dot(fd, uFlD) - 0.88) * 11.0, 0.0, 1.0);
    E += vec3(0.95, 0.98, 1.05) * (uFl * cone * cone * max(0.12, -dot(vTN, fd)) / (d2 + 1.5));
  }
  vec3 c = diffuseColor.rgb * E * uExp + emissive;
  c = mix(c, vTF.rgb * uExp * 1.6, vTF.a);
  c = c * (1.0 + c * 0.12) / (1.0 + c);
  gl_FragColor = vec4(sqrt(c), diffuseColor.a);
}`;

// Stufe "Niedrig": gleiche Technik, aber mit Oberflaechenrelief, Lichtrichtung, Glanz, Schmutz und Pfuetzen je Bildpunkt.
// Kostet auf einer einfachen Grafikkarte wenig und sieht deutlich besser aus als der Potato-Modus.
const FRAG_Q_HEAD = /* glsl */ `
#define TURBO_Q
uniform sampler2D tNor, tArm, tEmi; uniform float uHasE, uHasN, uHasA, uRough, uMetal, uWet;
${DIST_GLSL}
float tqh(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float tqn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tqh(i), tqh(i + vec2(1.0, 0.0)), f.x), mix(tqh(i + vec2(0.0, 1.0)), tqh(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const FRAG_Q = /* glsl */ `
{
  vec3 toC = cameraPosition - vTW; float dC = length(toC); vec3 V = toC / max(dC, 1e-3);
  vec3 gN = normalize(vTN) * (gl_FrontFacing ? 1.0 : -1.0), N = gN;
  float rough = uRough, metal = uMetal, occ = 1.0;
  #ifdef USE_MAP
    if (uHasA > 0.5) { vec3 arm = texture2D(tArm, vMapUv).rgb; occ = arm.r; rough *= arm.g; metal *= arm.b; }
    if (uHasN > 0.5) {
      vec3 dp1 = dFdx(vTW), dp2 = dFdy(vTW); vec2 du1 = dFdx(vMapUv), du2 = dFdy(vMapUv);
      vec3 p2 = cross(dp2, gN), p1 = cross(gN, dp1);
      vec3 T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
      float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
      vec3 t = texture2D(tNor, vMapUv).xyz * 2.0 - 1.0; t.xy *= 1.25;
      N = normalize(T * im * t.x + B * im * t.y + gN * t.z);
    }
  #endif
  vec3 alb = diffuseColor.rgb;
  #if defined(TURBO_DYN) && defined(USE_MAP)
    // sehr dunkle Teile (schwarzer Kunststoff, bruenierter Stahl): etwas aufhellen und leicht koernen, sonst wirken sie wie ein Loch im Bild
    { float dk = 1.0 - smoothstep(0.02, 0.12, max(alb.r, max(alb.g, alb.b))); alb += vec3(0.019, 0.02, 0.022) * dk * (0.65 + 0.7 * tqn(vMapUv * 420.0)); rough = mix(rough, max(rough, 0.5), dk); }
  #endif
  float pud = 0.0;
  #ifndef TURBO_DYN
    // grossflaechiger Schmutz und Pfuetzen gegen sichtbare Kachelmuster
    float mac = tqn(vTW.xz * 0.35 + vTW.y * 0.3) * 0.65 + tqn(vTW.xz * 0.9 - vTW.y * 0.5) * 0.35;
    alb *= mix(0.74, 1.12, mac);
    if (uWet > 0.0 && gN.y > 0.9) { float pf = tqn(vTW.xz * 0.21 + 11.0) * 0.7 + tqn(vTW.xz * 0.5) * 0.3; pud = smoothstep(0.55, 0.68, pf) * uWet; alb *= 1.0 - 0.45 * pud; rough = mix(rough, 0.06, pud); N = normalize(mix(N, gN, pud * 0.95)); }
    float off = 0.4;
  #else
    float off = 0.12;
  #endif
#ifdef TURBO_LITE
  // sparsam: ein Griff ins Lichtraster statt vier. Verschoben entlang der Relief-Normalen, so bleiben Fugen und Kanten sichtbar
  vec3 c0 = (vTW + gN * off * 0.6 + N * 0.5 - uVMin) * uVInv;
  vec4 v = texture(tVol, c0);
  vec3 E = v.rgb * v.rgb * ${MAXE.toFixed(1)};
  vec3 kd = normalize(gN * 0.8 + vec3(0.25, 0.75, 0.15));
  float nl = dot(N, kd) * 0.5 + 0.5; nl *= nl;
#else
  vec3 c0 = (vTW + gN * off - uVMin) * uVInv;
  vec4 v = texture(tVol, c0);
  vec3 e = uVInv * 0.8;
  vec3 E = v.rgb * v.rgb * ${MAXE.toFixed(1)};
  vec3 gd = vec3(texture(tVol, c0 + vec3(e.x, 0.0, 0.0)).g - v.g, 0.0, texture(tVol, c0 + vec3(0.0, 0.0, e.z)).g - v.g);
  vec3 kd = normalize(gd * 4.0 + vec3(0.0, 0.34, 0.0) + gN * 0.12);
  float nl = dot(N, kd) * 0.5 + 0.5; nl *= nl;
#endif
  E /= 1.0 + 0.11 * max(E.r, max(E.g, E.b));       // direkt unter Lampen nicht weiss ausbrennen
  vec3 sky = uSky * v.a, base = uBase;
  #ifndef TURBO_DYN
    float cor = uArch > 0.0 ? corner(vTW, gN) : 1.0;
  #else
    float cor = 1.0;
  #endif
  vec3 dif = E * (nl * 1.2 + 0.14) + (sky + base) * (N.y * 0.35 + 0.7);
  float gl = exp2(9.0 * (1.0 - rough) + 1.0);
  vec3 F0 = mix(vec3(0.04), alb, metal);
  float fr = 1.0 - max(dot(N, V), 0.0); fr *= fr; fr *= fr;
  vec3 F = F0 + (1.0 - rough) * fr * 0.5;
  float sp = pow(max(dot(N, normalize(kd + V)), 0.0), gl) * (gl * 0.05 + 0.12);
  // Spiegelung grob: Helligkeit dort, wohin der Blick abprallt
  vec3 rd = reflect(-V, N); vec3 refl = vec3(0.0);
  #ifdef TURBO_LITE
  refl = E * 0.35 + uSky * v.a * max(rd.y, 0.0);
  if (pud > 0.05)
  #endif
  {
  vec4 rv = texture(tVol, (vTW + rd * 2.6 - uVMin) * uVInv);
  // Der Blick prallt 2,6 m weit ab und landet drinnen leicht hinter der Wand oder ueber dem Dach: Himmel zaehlt nur, wenn die Stelle selbst Himmel sieht,
  // und Lampenlicht von dort hoechstens so hell wie die Umgebung (sonst helle graublaue Flecken auf Waffen)
  refl = min(rv.rgb * rv.rgb * ${MAXE.toFixed(1)}, E * 2.5 + 0.03) * 0.5 + uSky * min(rv.a, v.a) * max(rd.y, 0.0);
  }
  vec3 spec = E * sp + refl * (1.0 - rough * 0.75);
  dif *= cor; spec *= cor;
  // Sonne oder Mond: harte Richtung, Schatten aus dem einmal gerechneten Bild
  { float sg = dot(gN, uSunD), sn = max(dot(N, uSunD), 0.0);
    if (sg > 0.0) { float sv = sunVis(vTW + gN * 0.04) * min(1.0, sg * 8.0); dif += uSun * (sn * sv); spec += uSun * (sv * pow(max(dot(N, normalize(uSunD + V)), 0.0), gl) * (gl * 0.05 + 0.12)); } }
  if (uMz > 0.0) { vec3 mz = uMzP - vTW; float m2 = dot(mz, mz) + 0.3; dif += vec3(1.0, 0.72, 0.42) * (uMz * max(0.08, dot(mz, N) * inversesqrt(m2)) / m2); }
  if (uFl > 0.0) {
    vec3 fd = vTW - uFlP; float d2 = dot(fd, fd) + 0.05; float il = inversesqrt(d2); fd *= il;
    float ca = dot(fd, uFlD), cone = clamp((ca - 0.88) * 11.0, 0.0, 1.0), hal = clamp((ca - 0.55) * 2.2, 0.0, 1.0);
    float a = uFl * (cone * cone + hal * hal * 0.05) / (d2 + 1.5);
    dif += vec3(0.95, 0.98, 1.05) * (a * max(0.05, -dot(N, fd)));
    spec += vec3(0.95, 0.98, 1.05) * (a * pow(max(dot(N, normalize(V - fd)), 0.0), gl) * (gl * 0.05 + 0.1));
  }
  #ifdef TURBO_DYN
    // Waffen und Figuren: Metall spiegelt nur grob, sonst wirkt der Stahl weiss
    dif *= mix(1.2, 0.85, metal);
    // Waffe und Haende direkt vor der Kamera: in dunklen Raeumen ein Mindestlicht von vorn oben, sonst sind sie nur ein schwarzer Umriss
    { float nah = 1.0 - smoothstep(0.9, 1.5, dC);
      if (nah > 0.0) { float dark = max(0.0, 1.5 / uExp - max(dif.r, max(dif.g, dif.b))) * nah, top = max(dot(N, normalize(V + vec3(0.0, 0.9, 0.0))), 0.0);
        dif += vec3(0.95, 0.98, 1.0) * (dark * (0.3 + 0.7 * top)); spec += vec3(0.95, 0.98, 1.0) * (dark * 0.3 * pow(top, 10.0)); } }
    spec += (sky + base + E * 0.35) * fr * 0.3;      // weiche Lichtkante, hebt den Umriss ab
    spec = min(spec, vec3(0.8 / uExp)) * mix(1.0, 0.45 * (0.25 + 0.75 * smoothstep(-0.35, 0.8, rd.y)), metal);
  #endif
  vec3 glow = emissive;
  #ifdef USE_MAP
    if (uHasE > 0.5) glow *= texture2D(tEmi, vMapUv).rgb;
  #endif
  vec3 c = (alb * (1.0 - metal * 0.8) * dif * occ + F * spec * mix(1.0, occ, 0.6)) * uExp;
  #ifdef TURBO_DYN
    c /= 1.0 + 0.35 * max(0.0, max(c.r, max(c.g, c.b)) - 0.8);      // helle Kleidung direkt unter einer Lampe nicht ueberstrahlen
  #endif
  c += glow;
  float tf = uFog.w * dC; tf *= tf; tf = tf / (1.0 + tf);
  c = mix(c, (uFog.rgb + E * 0.012) * uExp * 1.6, tf);
  c = c * (1.0 + c * 0.12) / (1.0 + c);
  gl_FragColor = vec4(sqrt(c), diffuseColor.a);
}`;

function patchQ(m, dyn, x, pre) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { emissive: { value: new THREE.Color() }, uTGain: { value: 1 }, tNor: { value: x.nor }, tArm: { value: x.arm }, tEmi: { value: x.emi }, uHasE: { value: x.emi ? 1 : 0 },
      uHasN: { value: x.nor ? 1 : 0 }, uHasA: { value: x.arm ? 1 : 0 }, uRough: { value: x.rough }, uMetal: { value: x.metal }, uWet: { value: x.wet }, uArch: { value: x.arch } });
    if (pre) pre.f.call(m, sh);        // eigene Zusaetze (Tarnung, Einschussloecher, Graffiti) zuerst
    const D = (dyn ? '#define TURBO_DYN\n' : '') + (weakGpu() ? '#define TURBO_LITE\n' : '');
    // Eckpunkte: nur Lage und Normale weitergeben, gerechnet wird je Bildpunkt
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <project_vertex>', VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + D + FRAG_HEAD.replace('#ifdef TURBO_DYN\nvarying vec4 vTF;\n#endif', '') + FRAG_Q_HEAD)
      .replace('#include <opaque_fragment>', FRAG_Q)
      .replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '').replace('#include <fog_fragment>', '');
  };
  m.customProgramCacheKey = () => 'turbo-q' + (dyn ? 'd' : 's') + (pre ? pre.k : '');
}

function patch(m, dyn, gain, pre) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { emissive: { value: new THREE.Color() }, uTGain: { value: gain } });
    if (pre) pre.f.call(m, sh);        // eigene Zusaetze (Tarnung, Einschussloecher, Graffiti) zuerst
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + (dyn ? '#define TURBO_DYN\n' : '') + VERT_HEAD).replace('#include <project_vertex>', VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (dyn ? '#define TURBO_DYN\n' : '') + FRAG_HEAD)
      .replace('#include <opaque_fragment>', FRAG)
      .replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '').replace('#include <fog_fragment>', '');
  };
  m.customProgramCacheKey = () => 'turbo-' + (dyn ? 'd' : 's') + (pre ? pre.k : '');
}

// Stufe "Mittel": normale Materialien, aber das Licht der vielen Lampen kommt aus dem Raster statt aus 20 Rechnungen je Bildpunkt.
// Mond, Taschenlampe und Muendungsfeuer bleiben echte Lichter.
const patched = new WeakSet();
function patchPbr(m) {
  if (patched.has(m)) return;
  patched.add(m);
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  const hasPrev = prev && prev !== THREE.Material.prototype.onBeforeCompile;
  m.onBeforeCompile = function (sh, r) {
    if (hasPrev) prev.call(this, sh, r);
    sh.uniforms.tVol = U.tVol; sh.uniforms.uVMin = U.uVMin; sh.uniforms.uVInv = U.uVInv;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;').replace('#include <project_vertex>', `#include <project_vertex>
    { vec4 tw = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        tw = batchingMatrix * tw;
      #endif
      #ifdef USE_INSTANCING
        tw = instanceMatrix * tw;
      #endif
      vTW = (modelMatrix * tw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW; uniform highp sampler3D tVol; uniform vec3 uVMin, uVInv;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined(RE_IndirectDiffuse)
      { vec3 wN = inverseTransformDirection(normal, viewMatrix);
        vec3 c = (vTW + wN * 0.4 - uVMin) * uVInv;
        vec4 v = texture(tVol, c);
        vec3 e = uVInv * 0.7;
        // Richtung des Lichts aus dem Helligkeitsgefaelle: Normalenkarten bleiben sichtbar
        vec3 gd = vec3(texture(tVol, c + vec3(e.x, 0.0, 0.0)).g - v.g, 0.12, texture(tVol, c + vec3(0.0, 0.0, e.z)).g - v.g);
        float nl = 0.72 + 0.42 * dot(wN, normalize(gd));
        float open = mix(0.1, 1.0, smoothstep(0.02, 0.7, v.a));
        #if defined(USE_ENVMAP) && defined(STANDARD)
          iblIrradiance *= open; radiance *= open;
        #endif
        irradiance += v.rgb * v.rgb * ${(MAXE * Math.PI).toFixed(2)} * nl; }
      #endif`);
  };
  const base = key && key !== THREE.Material.prototype.customProgramCacheKey ? key.call(m) : hasPrev ? String(prev).length + '' : '';
  m.customProgramCacheKey = () => base + '-vol';
  m.needsUpdate = true;
}

const SKYDIR = [[0.7, 0.71, 0], [-0.7, 0.71, 0], [0, 0.71, 0.7], [0, 0.71, -0.7]];

export class Turbo {
  constructor(game) {
    this.game = game;
    this.pbr = !game.settings.get('turbo');
    this.fine = game.settings.get('preset') !== 'turbo';
    this.cache = new Map();
    this.exp = 1;
    this.vol = null;
  }

  // Material umwandeln (einmal je Quelle und Art)
  material(src, dyn) {
    if (!src || src.userData.turbo || !(src.isMeshStandardMaterial || src.isMeshLambertMaterial || src.isMeshPhongMaterial)) return src;
    const key = src.uuid + (dyn ? 'd' : 's');
    let m = this.cache.get(key);
    if (m) return m;
    m = new THREE.MeshBasicMaterial({ map: src.map, color: src.color.clone(), side: src.side, transparent: src.transparent, opacity: src.opacity,
      alphaTest: src.alphaTest, alphaMap: src.alphaMap, depthWrite: src.depthWrite, depthTest: src.depthTest, vertexColors: src.vertexColors, blending: src.blending });
    m.colorWrite = src.colorWrite; m.polygonOffset = src.polygonOffset; m.polygonOffsetFactor = src.polygonOffsetFactor; m.polygonOffsetUnits = src.polygonOffsetUnits;
    m.forceSinglePass = true;                              // beidseitig + durchsichtig sonst zwei Durchgaenge und zwei Shader
    m.name = src.name; m.visible = src.visible; m.fog = false; m.toneMapped = false;
    m.userData = { ...src.userData, turbo: true };
    // Felder, die der uebrige Code anfasst; three.js rechnet emissive * emissiveIntensity selbst in den Shader
    m.emissive = src.emissive ? src.emissive.clone() : new THREE.Color(0); m.emissiveIntensity = Math.min(2.2, src.emissiveIntensity || 0) * (src.emissiveMap && !(this.fine && src.map) ? (dyn ? 0 : 0.2) : 1);   // Leuchtkarte (Leuchtpunkte der Visierung): nur Niedrig kann sie lesen. Ohne Karte leuchtete der ganze Schlitten weiss.
    m.envMapIntensity = 0; m.roughness = src.roughness; m.metalness = src.metalness;
    const maps = { arch: src.userData.tile ? 1 : 0.5, nor: src.normalMap || null, emi: src.map && src.emissiveMap || null, arm: src.roughnessMap || null, rough: src.roughness ?? 0.9, metal: src.metalnessMap || !src.roughnessMap ? src.metalness || 0 : 0, wet: src.userData.wet || 0 };
    if (this.fine) { Object.defineProperty(m.userData, 'tn', { value: maps.nor, enumerable: false }); Object.defineProperty(m.userData, 'ta', { value: maps.arm, enumerable: false }); }
    const pre = src.userData.turboPre ? { f: src.onBeforeCompile, k: '-' + src.userData.turboPre } : null;
    if (src.userData.camo) maps.metal *= 0.35;
    const seal = (x) => {
      if (this.fine) patchQ(x, dyn, maps, pre); else patch(x, dyn, dyn ? 1.25 : 1, pre);
      // Kopien (z. B. eingefaerbte Figuren) muessen den Turbo-Shader behalten
      x.clone = () => { const c = THREE.MeshBasicMaterial.prototype.clone.call(x); c.emissive = x.emissive.clone(); c.emissiveIntensity = x.emissiveIntensity; c.envMapIntensity = 0; c.roughness = x.roughness; c.metalness = x.metalness; return seal(c); };
      return x;
    };
    seal(m);
    this.cache.set(key, m);
    return m;
  }

  // Relief- und Glanztexturen haengen am Shader, nicht am Material: eigens hochladen
  uploadExtra(r) { for (const m of this.cache.values()) for (const t of [m.userData.tn, m.userData.ta]) if (t) { try { r.initTexture(t); } catch (e) { /* egal */ } } }

  // ganzen Baum umwandeln. dyn: bewegt sich (Figuren, Waffen, Kisten)
  apply(root, dyn = true) {
    root.traverse((o) => { if (o.isMesh || o.isLight) this._one(o, dyn); });
  }

  // Welt fest umwandeln, danach findet rescan() alles, was spaeter dazukommt (Waffen, Figuren, Einschussloecher)
  setup(level, moving = []) {
    if (this.pbr) {
      this._pbrScan(true);
      // Neues sofort umstellen: sonst baut der Browser erst den Shader ohne und kurz darauf den mit Lampenlicht, und das Bild steht zweimal
      level.scene.addEventListener('childadded', (e) => this._pbrRoot(e.child));
      return;
    }
    const s = level.scene, skip = new Set(moving);
    try { const S = sunMap(this.game.engine.renderer, level, this.mood.dir, moving); U.tSun.value = S.tex; U.uSunM.value.copy(S.mat); } catch (e) { console.warn('[Sonnenbild]', e); }
    const walk = (o) => { if (skip.has(o)) return; if (o.isMesh || o.isLight) this._one(o, false); for (const c of o.children) walk(c); };
    walk(s);
    // Neues in der Szene (Beute, Granaten, Kisten) sofort umwandeln, noch vor dem ersten Bild: sonst baut der Browser fuer ein halbes Bild einen teuren Shader
    s.addEventListener('childadded', (e) => this.apply(e.child, true));
    for (const m of moving) this.apply(m, true);
    s.environment = null; s.fog = null;
    // Potato: einfarbiger Himmel. Niedrig behaelt den echten Nachthimmel (kostet nur eine Textur)
    if ((!this.fine && !this.mood.bounce) || !s.background || !s.background.isTexture)      // tagsueber gehoert der Himmel auch auf der untersten Stufe dazu
      s.background = new THREE.Color(0x0a0e18);
    for (const k of Object.keys(this.game.fx)) { const v = this.game.fx[k]; if (v && v.isMaterial) this.game.fx[k] = this.material(v, true); }
  }
  _pbrRoot(root) { root.traverse((o) => { if (o.isMesh && o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) patchPbr(m); }); }
  _pbrScan(first) {
    const g = this.game, keep = new Set([g.flashlight.spot, g.flashlight.spill, g.fx.muzzleLight, g.fx.boomLight, g.level.moon]);
    g.engine.scene.traverse((o) => {
      if (first && (o.isPointLight || o.isSpotLight) && !keep.has(o)) { o.visible = false; o.castShadow = false; }
      if (o.isMesh && o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) patchPbr(m);
    });
  }
  _one(o, dyn) {
    if (o.isLight) { o.visible = false; o.castShadow = false; return; }
    if (!o.material) return;
    // reine Schattenwerfer (z. B. der unsichtbare Koerper des Spielers) braucht es ohne Schatten nicht
    if (!Array.isArray(o.material) && o.material.colorWrite === false) { o.visible = false; return; }
    o.castShadow = false; o.receiveShadow = false;
    if (Array.isArray(o.material)) { if (o.material.some((x) => !x.userData.turbo)) o.material = o.material.map((x) => this.material(x, dyn)); } else o.material = this.material(o.material, dyn);
  }

  // Licht der Karte ins Raster rechnen
  bake(level) {
    const P = this.game.physics, W = P.world, R = P.R, S = level.M.MAP_SIZE;
    const x0 = -S.w / 2 - 1, z0 = -S.d / 2 - 1;
    const nx = Math.ceil((S.w + 2) / DX) + 1, nz = Math.ceil((S.d + 2) / DX) + 1, n = nx * NY * nz;
    const E = new Float32Array(n * 4), solid = new Uint8Array(n);
    const mood = this.mood = moodOf(level.M), day = mood.bounce > 0, sd = new THREE.Vector3(...mood.dir).normalize();
    const lamps = [];
    level.scene.updateMatrixWorld(true);
    level.scene.traverse((o) => {
      if (!(o.isPointLight || o.isSpotLight)) return;
      const f = this.game.flashlight, fx = this.game.fx;
      if (f && (o === f.spot || o === f.spill)) return;
      if (fx && (o === fx.muzzleLight || o === fx.boomLight)) return;
      const fl = (level.flicker || []).find((k) => k.pl === o);
      const I = fl ? fl.basePl * 0.75 : o.intensity;
      if (I <= 0) return;
      const p = o.getWorldPosition(new THREE.Vector3());
      const L = { p, r: o.distance || 25, c: [o.color.r * I, o.color.g * I, o.color.b * I], cos: -2 };
      if (o.isSpotLight) { L.d = o.target.getWorldPosition(new THREE.Vector3()).sub(p).normalize(); L.cos = Math.cos(o.angle); L.cosIn = Math.cos(o.angle * (1 - o.penumbra)); }
      lamps.push(L);
    });
    const mask = (0xffff << 16) | G.WORLD;
    const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    const at = (i, j, k) => (k * NY + j) * nx + i;
    for (let k = 0; k < nz; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * DX, y = Y0 + j * DY, z = z0 + k * DX, q = at(i, j, k), o = ray.origin, d = ray.dir;
      o.x = x; o.y = y; o.z = z;
      d.x = 0.08; d.y = 0.99; d.z = 0.05;
      const up = W.castRay(ray, 30, true, undefined, mask);
      if (up && up.timeOfImpact < 1e-4) { solid[q] = 1; continue; }
      let open = up ? 0 : 1;
      if (day) {
        // am Tag zaehlt, wie viel Himmel man sieht (Fenster, offene Tore), nicht nur senkrecht nach oben
        for (const [a, b, c] of SKYDIR) { d.x = a; d.y = b; d.z = c; if (!W.castRay(ray, 30, true, undefined, mask)) open++; }
        open /= SKYDIR.length + 1;
        d.x = sd.x; d.y = sd.y; d.z = sd.z;
        if (!W.castRay(ray, 80, true, undefined, mask)) for (let c = 0; c < 3; c++) E[q * 4 + c] += mood.sun[c] * mood.bounce;
      }
      E[q * 4 + 3] = open;
      for (const L of lamps) {
        const dx = L.p.x - x, dy = L.p.y - y, dz = L.p.z - z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > L.r * L.r) continue;
        const len = Math.sqrt(d2) || 1e-3;
        let s = 1;
        if (L.d) { const c = -(dx * L.d.x + dy * L.d.y + dz * L.d.z) / len; s = THREE.MathUtils.smoothstep(c, L.cos, L.cosIn); if (s <= 0) continue; }
        d.x = dx / len; d.y = dy / len; d.z = dz / len;
        if (len > 0.5 && W.castRay(ray, len - 0.4, true, undefined, mask)) continue;
        const w = Math.max(0, 1 - (d2 / (L.r * L.r)) ** 2), a = s * w * w * 0.21 / Math.max(0.6, d2);
        E[q * 4] += L.c[0] * a; E[q * 4 + 1] += L.c[1] * a; E[q * 4 + 2] += L.c[2] * a;
      }
    }
    // Streulicht: weich verteilen, Zellen in Waenden aus der Nachbarschaft fuellen
    const off = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
    let cur = E;
    const bounce = new Float32Array(n * 4);
    for (let pass = 0; pass < 5; pass++) {
      const next = new Float32Array(n * 4);
      for (let k = 0; k < nz; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < nx; i++) {
        const q = at(i, j, k);
        if (solid[q]) continue;
        let c = 1; for (let b = 0; b < 4; b++) next[q * 4 + b] = cur[q * 4 + b];
        for (const [a, b, e] of off) {
          const I = i + a, J = j + b, K = k + e;
          if (I < 0 || J < 0 || K < 0 || I >= nx || J >= NY || K >= nz) continue;
          const r = at(I, J, K); if (solid[r]) continue;
          c++; for (let f = 0; f < 4; f++) next[q * 4 + f] += cur[r * 4 + f];
        }
        for (let b = 0; b < 4; b++) next[q * 4 + b] /= c;
      }
      cur = next;
      if (pass === 0 || pass === 2 || pass === 4) for (let q = 0; q < n * 4; q++) bounce[q] += cur[q] * 0.14;
    }
    // Halbe Genauigkeit statt 8 Bit: sonst bleibt im Dunkeln nur die Rot-Stufe uebrig (rote Flecken auf Figuren und Waffen)
    const data = new Uint8Array(n * 4), half = new Uint16Array(n * 4), H = THREE.DataUtils.toHalfFloat;
    const put = (q, r, g, b, a) => { const e = (v) => Math.min(255, Math.round(Math.sqrt(Math.min(1, v / MAXE)) * 255)); data[q * 4] = e(r); data[q * 4 + 1] = e(g); data[q * 4 + 2] = e(b); data[q * 4 + 3] = Math.round(a * 255);
      const h = (v) => H(Math.sqrt(Math.min(1, Math.max(0, v) / MAXE))); half[q * 4] = h(r); half[q * 4 + 1] = h(g); half[q * 4 + 2] = h(b); half[q * 4 + 3] = H(Math.min(1, a)); };
    const F = new Float32Array(n * 4);
    for (let q = 0; q < n * 4; q++) F[q] = q % 4 === 3 ? E[q] * 0.7 + bounce[q] * 0.7 : E[q] + bounce[q];
    for (let k = 0; k < nz; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < nx; i++) {
      const q = at(i, j, k);
      if (!solid[q]) { put(q, F[q * 4], F[q * 4 + 1], F[q * 4 + 2], F[q * 4 + 3]); continue; }
      let c = 0; const s = [0, 0, 0, 0];
      for (let e = -1; e <= 1; e++) for (let a = -1; a <= 1; a++) {
        const I = i + a, K = k + e; if (I < 0 || K < 0 || I >= nx || K >= nz) continue;
        const r = at(I, j, K); if (solid[r]) continue; c++; for (let f = 0; f < 4; f++) s[f] += F[r * 4 + f];
      }
      if (c) put(q, s[0] / c * 0.7, s[1] / c * 0.7, s[2] / c * 0.7, s[3] / c * 0.7);
    }
    // Data3DTexture: Breite x, Hoehe y, Tiefe z -> Reihenfolge x, dann y, dann z (wie at())
    const t = new THREE.Data3DTexture(half, nx, NY, nz);
    t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    U.tVol.value = t;
    U.uVMin.value.set(x0 - DX / 2, Y0 - DY / 2, z0 - DX / 2);
    U.uVInv.value.set(1 / (nx * DX), 1 / (NY * DY), 1 / (nz * DX));
    this.vol = { data, nx, nz, x0, z0 };
    const f = level.scene.fog; if (f) U.uFog.value.set(mood.haze[0], mood.haze[1], mood.haze[2], (f.density || 0.02) * mood.hazeK);
    U.uSky.value.set(...mood.sky); U.uBase.value.set(...mood.base); U.uSun.value.set(...mood.sun); U.uSunD.value.copy(sd);
    this.skyL = mood.sky[1] + mood.sun[1] * 0.42; this.baseL = mood.base[1] + 0.008;
    try { const D = distance(level); U.tDist.value = D.tex; U.uDMin.value.copy(D.min); U.uDInv.value.copy(D.inv); } catch (e) { console.warn('[Abstand]', e); }
    return lamps.length;
  }

  // Helligkeit an einem Punkt (fuer die Belichtung)
  lum(p) {
    const V = this.vol; if (!V) return 0.3;
    const i = THREE.MathUtils.clamp(Math.round((p.x - V.x0) / DX), 0, V.nx - 1), k = THREE.MathUtils.clamp(Math.round((p.z - V.z0) / DX), 0, V.nz - 1), j = THREE.MathUtils.clamp(Math.round((p.y - Y0) / DY), 0, NY - 1);
    const q = ((k * NY + j) * V.nx + i) * 4, g = V.data[q + 1] / 255;
    return g * g * MAXE + V.data[q + 3] / 255 * this.skyL + this.baseL;
  }

  update(dt) {
    this.scanT = (this.scanT || 0) - dt;
    if (this.scanT <= 0) { this.scanT = this.pbr ? 0.5 : 2; if (this.pbr) this._pbrScan(false); else this.apply(this.game.engine.scene, true); }
    if (this.pbr) {
      for (const a of this.game.avatars.list) if (a.root.visible && a.root.userData.dirty !== false) { a.root.userData.dirty = false; this._pbrRoot(a.root); }
      this._pbrRoot(this.game.engine.camera);
      return;
    }
    // neue Waffen an Figuren und Haenden sofort umwandeln, sonst baut die Grafikkarte teure Shader fuer ein halbes Bild
    // (nur wenn sich dort etwas geaendert hat: den ganzen Baum mit allen Knochen jedes Bild abzulaufen kostete rund 3 ms)
    for (const a of this.game.avatars.list) if (a.root.visible && a.root.userData.dirty !== false) { a.root.userData.dirty = false; this.apply(a.root, true); }
    this.apply(this.game.engine.camera, true);
    const g = this.game, cam = g.engine.camera, fx = g.fx, f = g.flashlight;
    // drei Punkte vor der Kamera: Belichtung passt sich an, was man ansieht
    const d = this._d || (this._d = new THREE.Vector3()), p = this._p || (this._p = new THREE.Vector3());
    cam.getWorldDirection(d);
    const l = (this.lum(cam.position) + this.lum(p.copy(cam.position).addScaledVector(d, 4)) + this.lum(p.copy(cam.position).addScaledVector(d, 9))) / 3;
    const want = THREE.MathUtils.clamp(1.5 / (l + 0.22), 0.5, 4.2);
    this.exp += (want - this.exp) * Math.min(1, dt * 1.8);
    U.uExp.value = this.exp;
    const on = f && f.on && g.state !== 'menu';
    U.uFl.value = on ? 26 : 0;
    if (on) { U.uFlP.value.copy(cam.position); U.uFlP.value.y -= 0.12; U.uFlD.value.copy(d); }
    const ml = fx && fx.muzzleLight, bl = fx && fx.boomLight;
    const m = bl && bl.intensity > 1 ? bl : ml;
    U.uMz.value = m && m.intensity > 0.5 ? Math.min(60, m.intensity * 0.12) : 0;
    if (m) m.getWorldPosition(U.uMzP.value);
  }
}
