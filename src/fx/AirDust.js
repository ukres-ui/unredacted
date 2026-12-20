import * as THREE from 'three';

// Schwebstaub in der Luft (wie in Bodycam/Unrecord): tausende winzige Teilchen um die Kamera herum.
// Sichtbar werden sie fast nur dort, wo Licht hinfaellt: im Kegel der Taschenlampe, um Gluehbirnen,
// beim Muendungsblitz. Schuesse und Einschlaege druecken den Staub weg, danach treibt er langsam zurueck.
const N = 2600;
const HX = 8, HY = 3.4, HZ = 8;          // halbe Kantenlaenge des Staubwuerfels um die Kamera
const MAXL = 4;                           // so viele Lampen beleuchten den Staub gleichzeitig

export class AirDust {
  constructor(game) {
    this.game = game;
    this.pos = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.seed = new Float32Array(N);
    const c = game.engine.camera.position;
    for (let i = 0; i < N; i++) {
      this.pos[i * 3] = c.x + (Math.random() * 2 - 1) * HX;
      this.pos[i * 3 + 1] = c.y + (Math.random() * 2 - 1) * HY;
      this.pos[i * 3 + 2] = c.z + (Math.random() * 2 - 1) * HZ;
      this.seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('seed', new THREE.BufferAttribute(this.seed, 1));
    const lp = [], lc = [];
    for (let i = 0; i < MAXL; i++) { lp.push(new THREE.Vector4(0, -999, 0, 1)); lc.push(new THREE.Vector3()); }
    this.u = {
      uTime: { value: 0 },
      uScale: { value: 500 },
      uFlashPos: { value: new THREE.Vector3() },
      uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
      uFlashCos: { value: Math.cos(0.42) },
      uFlashOn: { value: 0 },
      uLightPos: { value: lp },        // xyz = Ort, w = Reichweite
      uLightCol: { value: lc },
      uDensity: { value: 1 },
      uGain: { value: 1 },
    };
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: /* glsl */ `
        attribute float seed;
        uniform float uTime, uScale, uFlashCos, uFlashOn, uDensity, uGain;
        uniform vec3 uFlashPos, uFlashDir;
        uniform vec4 uLightPos[${MAXL}];
        uniform vec3 uLightCol[${MAXL}];
        varying vec3 vCol;
        void main() {
          vec3 p = position;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          // Licht am Teilchen: Taschenlampenkegel (hell, mit weichem Rand) + nahe Lampen
          vec3 tl = p - uFlashPos;
          float dl = length(tl);
          float cone = smoothstep(uFlashCos, mix(uFlashCos, 1.0, 0.7), dot(tl / max(dl, 1e-3), uFlashDir));
          cone *= cone * (3.0 - 2.0 * cone) * 0.5 + cone * 0.5;   // weicherer Kegelrand
          vec3 light = vec3(1.0, 0.98, 0.94) * cone * uFlashOn * 2.2 / (1.0 + dl * dl * 0.06);
          for (int i = 0; i < ${MAXL}; i++) {
            vec3 q = p - uLightPos[i].xyz;
            float r = uLightPos[i].w;
            float a = clamp(1.0 - length(q) / r, 0.0, 1.0);
            light += uLightCol[i] * a * a;
          }
          // Funkeln: Staubkoerner drehen sich und blitzen kurz auf, wenn sie das Licht spiegeln
          float tw = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (0.7 + seed * 2.3) + seed * 40.0), 6.0);
          float fade = smoothstep(0.12, 0.6, d) * (1.0 - smoothstep(6.0, 9.0, d));
          vCol = min(light, vec3(2.5)) * tw * fade * uDensity * (0.55 + seed * 0.9);
          gl_PointSize = clamp((0.004 + seed * 0.006) * uScale / max(d, 0.05), 1.0, 4.0);
          gl_Position = projectionMatrix * mv;
          if (dot(vCol, vec3(1.0)) < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // unsichtbare nicht zeichnen
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(q));
          gl_FragColor = vec4(vCol * a * 0.06, 1.0);   // sehr dezent: einzelne Koernchen, kein Nebel
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    game.engine.scene.add(this.points);
    this.lamps = [];
    this.lampT = 0;
    this._v = new THREE.Vector3();
    this.t = 0;
  }

  // Lampen der Karte einsammeln (einmal nach dem Laden)
  collectLights() {
    this.lamps = [];
    this.game.engine.scene.traverse((o) => {
      if ((o.isPointLight || o.isSpotLight) && o !== this.game.fx?.muzzleLight && o !== this.game.fx?.boomLight && !o.userData.noDust) this.lamps.push(o);
    });
  }

  // Schuss: Staub vor der Muendung wird nach vorn und zur Seite gedrueckt (Druckwelle)
  blast(origin, dir, strength = 1) {
    const P = this.pos, V = this.vel;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    for (let i = 0; i < N; i++) {
      const b = i * 3;
      const x = P[b] - ox, y = P[b + 1] - oy, z = P[b + 2] - oz;
      const along = x * dir.x + y * dir.y + z * dir.z;
      if (along < -0.6 || along > 5) continue;
      const rx = x - dir.x * along, ry = y - dir.y * along, rz = z - dir.z * along;
      const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const reach = 0.35 + Math.max(0, along) * 0.28;      // Kegel weitet sich nach vorn
      if (r > reach * 2.2) continue;
      const f = strength * Math.exp(-r / reach) * Math.exp(-Math.max(0, along) * 0.45);
      const inv = 1 / Math.max(r, 0.02);
      V[b] += (rx * inv * 2.2 + dir.x * 3.2) * f;
      V[b + 1] += (ry * inv * 2.2 + dir.y * 3.2) * f;
      V[b + 2] += (rz * inv * 2.2 + dir.z * 3.2) * f;
    }
  }

  // Einschlag/Explosion: Staub weicht kugelfoermig aus
  push(point, radius = 1.2, strength = 1) {
    const P = this.pos, V = this.vel, r2 = radius * radius;
    for (let i = 0; i < N; i++) {
      const b = i * 3;
      const x = P[b] - point.x, y = P[b + 1] - point.y, z = P[b + 2] - point.z;
      const d2 = x * x + y * y + z * z;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2) + 0.02, f = strength * (1 - d / radius) * 2.5 / d;
      V[b] += x * f; V[b + 1] += y * f; V[b + 2] += z * f;
    }
  }

  update(dt) {
    const g = this.game, cam = g.engine.camera;
    this.t += dt;
    const c = cam.position;
    const P = this.pos, V = this.vel, S = this.seed;
    const damp = Math.exp(-1.6 * dt);
    const t = this.t;
    for (let i = 0; i < N; i++) {
      const b = i * 3, s = S[i];
      // langsames Treiben (Luftzug) + leichtes Absinken
      V[b] += Math.sin(t * 0.31 + s * 17.0) * 0.012 * dt;
      V[b + 1] += (Math.sin(t * 0.23 + s * 29.0) * 0.008 - 0.004) * dt;
      V[b + 2] += Math.cos(t * 0.27 + s * 11.0) * 0.012 * dt;
      V[b] *= damp; V[b + 1] *= damp; V[b + 2] *= damp;
      P[b] += (V[b] + Math.sin(t * 0.5 + s * 6.28) * 0.012) * dt;
      P[b + 1] += V[b + 1] * dt;
      P[b + 2] += (V[b + 2] + Math.cos(t * 0.43 + s * 6.28) * 0.012) * dt;
      // im Wuerfel um die Kamera halten (was hinten rausfaellt, kommt vorn wieder rein)
      const dx = P[b] - c.x, dy = P[b + 1] - c.y, dz = P[b + 2] - c.z;
      if (dx > HX) P[b] -= 2 * HX; else if (dx < -HX) P[b] += 2 * HX;
      if (dy > HY) P[b + 1] -= 2 * HY; else if (dy < -HY) P[b + 1] += 2 * HY;
      if (dz > HZ) P[b + 2] -= 2 * HZ; else if (dz < -HZ) P[b + 2] += 2 * HZ;
    }
    this.aPos.needsUpdate = true;
    const u = this.u;
    u.uTime.value = t;
    const r = g.engine.renderer;
    u.uScale.value = (r.domElement.height) / 2 / Math.tan(cam.fov * Math.PI / 360);
    // drinnen deutlich mehr Staub als draussen
    const indoor = g.player ? (g.player.indoor || 0) : 0;
    u.uDensity.value += ((0.35 + indoor * 0.65) - u.uDensity.value) * Math.min(1, dt * 1.5);
    // Taschenlampe
    const fl = g.flashlight && g.flashlight.spot;
    if (fl && fl.intensity > 0) {
      fl.getWorldPosition(u.uFlashPos.value);
      fl.target.getWorldPosition(this._v);
      u.uFlashDir.value.copy(this._v).sub(u.uFlashPos.value).normalize();
      u.uFlashCos.value = Math.cos(fl.angle);
      u.uFlashOn.value = Math.min(1.5, fl.intensity / 40);
    } else u.uFlashOn.value = 0;
    // naechste Lampen (alle 0.25 s neu waehlen) + Muendungsblitz
    this.lampT -= dt;
    if (this.lampT <= 0) {
      this.lampT = 0.25;
      this.near = this.lamps.filter((l) => l.visible).map((l) => ({ l, d: l.getWorldPosition(this._v).distanceToSquared(c) }))
        .filter((o) => o.d < 22 * 22 && o.l.intensity > 0).sort((a, b) => a.d - b.d).slice(0, MAXL - 1).map((o) => o.l);
    }
    const list = (this.near || []).slice();
    const ml = g.fx && g.fx.muzzleLight;
    if (ml && ml.intensity > 1) list.unshift(ml);
    for (let i = 0; i < MAXL; i++) {
      const l = list[i];
      if (!l || l.intensity <= 0) { u.uLightPos.value[i].set(0, -999, 0, 1); u.uLightCol.value[i].set(0, 0, 0); continue; }
      l.getWorldPosition(this._v);
      const range = l === ml ? 4.5 : Math.min(7, Math.max(2.5, Math.sqrt(l.intensity) * 0.45));
      u.uLightPos.value[i].set(this._v.x, this._v.y, this._v.z, range);
      const k = Math.min(2.5, l.intensity / (l === ml ? 60 : 90));
      u.uLightCol.value[i].set(l.color.r * k, l.color.g * k, l.color.b * k);
    }
  }
}
