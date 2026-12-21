import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Dezenter Bodycam-Look (UE: Post Process Volume mit Lens Distortion, Chromatic Aberration, Film Grain, Vignette)
// + Spieleffekte: Druckwelle, Schaden, Betaeubung nach Explosionen.
const BodycamShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1.7778 },
    uRes: { value: new THREE.Vector2(1920, 1080) },
    uLook: { value: 1.0 },          // 0 = aus, 1 = Bodycam-Look an
    uDistort: { value: 0.07 },
    uChroma: { value: 0.0022 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.035 },
    uGain: { value: 1.0 },          // Belichtungsverstaerkung: dunkle Szenen rauschen staerker (wie ein echter Sensor)
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockTime: { value: 10.0 },
    uShockStrength: { value: 0.0 },
    uDamage: { value: 0.0 },
    uStun: { value: 0.0 },
    uFlash: { value: 0.0 },
    tBlood: { value: null },
    uBlood: { value: 0.0 },          // Blut auf der Linse (0..1)
    uLow: { value: 0.0 },            // wenig Leben: Farbe raus, Puls
    uPulse: { value: 0.0 },
    uKick: { value: 0.0 },           // Rueckstoss: kurzer radialer Verwischer (wie eine echte Brustkamera)
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uAspect, uLook, uDistort, uChroma, uVignette, uGrain, uGain;
    uniform vec2 uRes, uShockCenter;
    uniform float uShockTime, uShockStrength, uDamage, uStun, uFlash, uBlood, uLow, uPulse, uKick;
    uniform sampler2D tBlood;
    varying vec2 vUv;

    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

    vec2 distortUv(vec2 uv, float k) {
      vec2 c = uv - 0.5; c.x *= uAspect;
      float r2 = dot(c, c);
      float f = 1.0 + k * r2 + k * 0.6 * r2 * r2;
      // leicht hineinzoomen, damit keine schwarzen Raender entstehen
      float z = 1.0 / (1.0 + k * 0.32 * (1.0 + uAspect * uAspect));
      c *= f * z; c.x /= uAspect;
      return c + 0.5;
    }

    void main() {
      vec2 uv = vUv;
      // Druckwelle einer Explosion (Ring, der nach aussen laeuft)
      if (uShockStrength > 0.0) {
        vec2 d = uv - uShockCenter; d.x *= uAspect;
        float dist = length(d);
        float ring = uShockTime * 1.15;
        float w = 0.09;
        float x = (dist - ring) / w;
        float amt = exp(-x * x) * uShockStrength * (1.0 - smoothstep(0.0, 1.2, uShockTime));
        uv += normalize(d + 1e-5) * amt * 0.035 * vec2(1.0 / uAspect, 1.0);
      }
      // Blut auf der Linse bricht das Licht ein wenig (dicke Tropfen verziehen das Bild)
      float bm = 0.0;
      if (uBlood > 0.001) {
        vec4 bl = texture2D(tBlood, vUv);
        bm = bl.r * uBlood;
        uv += (bl.gb - 0.5) * 0.02 * bm;
      }
      // sehr wenig Leben: leichtes Doppelbild im Herzschlag
      if (uLow > 0.5) uv.x += sin(uTime * 2.0) * 0.0015 * (uLow - 0.5) * uPulse;
      vec2 duv = uLook > 0.5 ? distortUv(uv, uDistort) : uv;
      vec2 cdir = (duv - 0.5);
      float ca = uLook * uChroma * (1.0 + 2.0 * dot(cdir, cdir)) + uStun * 0.006;
      vec3 col;
      col.r = texture2D(tDiffuse, duv + cdir * ca).r;
      col.g = texture2D(tDiffuse, duv).g;
      col.b = texture2D(tDiffuse, duv - cdir * ca).b;
      // Rueckstoss: das Bild verwischt fuer einen Moment strahlenfoermig (Kamera wird durchgeschuettelt)
      if (uKick > 0.01) {
        vec3 acc = col;
        for (int i = 1; i <= 5; i++) acc += texture2D(tDiffuse, duv - cdir * float(i) * 0.006 * uKick).rgb;
        col = acc / 6.0;
      }

      // Betaeubung: weich zeichnen
      if (uStun > 0.01) {
        vec3 b = vec3(0.0);
        float r = 0.006 * uStun;
        b += texture2D(tDiffuse, duv + vec2(r, 0.0)).rgb;
        b += texture2D(tDiffuse, duv - vec2(r, 0.0)).rgb;
        b += texture2D(tDiffuse, duv + vec2(0.0, r * uAspect)).rgb;
        b += texture2D(tDiffuse, duv - vec2(0.0, r * uAspect)).rgb;
        col = mix(col, b * 0.25, clamp(uStun, 0.0, 1.0) * 0.8);
      }

      // Kamera-Nachschaerfung (wie echte Bodycams/Handys): feine Kanten, Putz, Stoff wirken schaerfer
      if (uLook > 0.5) {
        vec2 px = 1.0 / uRes;
        vec3 nb = texture2D(tDiffuse, duv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, duv - vec2(px.x, 0.0)).rgb
                + texture2D(tDiffuse, duv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, duv - vec2(0.0, px.y)).rgb;
        vec3 sharp = col + (col - nb * 0.25) * 0.55;
        col = max(mix(col, sharp, 1.0 - smoothstep(0.0, 1.0, uKick)), 0.0);
      }
      // Linsen-Glimmen (Halation): sehr helle Stellen streuen leicht ins Umfeld, wie in einer billigen Bodycam-Optik
      if (uLook > 0.5) {
        float ex = max(uGain * 2.0, 0.2);
        float thr = 1.3 / ex;
        vec3 hz = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float a = float(i) * 1.0472 + 0.3;
          vec2 o = vec2(cos(a), sin(a) * uAspect) * 0.016;
          hz += max(texture2D(tDiffuse, duv + o).rgb - thr, 0.0);
          hz += max(texture2D(tDiffuse, duv + o * 2.2).rgb - thr, 0.0) * 0.6;
        }
        col += hz * (1.0 / 9.6) * 0.16 * vec3(1.0, 0.93, 0.85);
      }
      // fotografische Farbe: leicht gedaempfte Saettigung, Schatten etwas kuehl/gruenlich, Lichter warm (Sensor-Look)
      {
        float l0 = dot(col, vec3(0.2126, 0.7152, 0.0722)) * uGain * 2.0;   // nach Belichtung bewerten
        col = mix(vec3(l0 / max(uGain * 2.0, 1e-3)), col, 0.86);
        float sh = 1.0 - smoothstep(0.0, 0.25, l0), hi = smoothstep(0.35, 1.0, l0);
        col *= mix(vec3(1.0), vec3(0.95, 1.01, 1.02), sh * uLook);
        col *= mix(vec3(1.0), vec3(1.03, 1.0, 0.96), hi * uLook);
      }
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Videokompression (H.264-Gefuehl): die Farbe wird in 8x8-Bloecken gemittelt, die Helligkeit bleibt scharf.
      // Wirkt nur in dunklen, farbarmen Flaechen und ganz leicht, sonst sieht es nach Pixelfehler aus.
      if (uLook > 0.5) {
        vec2 bp = (floor(gl_FragCoord.xy / 8.0) * 8.0 + 4.0) / uRes;
        vec3 bc = texture2D(tDiffuse, bp).rgb;
        float bl = dot(bc, vec3(0.2126, 0.7152, 0.0722));
        // Farbe des Blocks passend zur eigenen Helligkeit: sonst laufen helle Orangetoene als rote Kloetzchen in dunkle Stellen
        vec3 chromaBlock = (bc - vec3(bl)) * min(1.0, lum / max(float(bl), 1e-3));
        float kd = 0.16 * (1.0 - smoothstep(0.02, 0.3, lum)) * (1.0 - clamp(uKick * 2.0, 0.0, 1.0));
        col = mix(col, vec3(lum) + chromaBlock, kd);
      }
      // Sensorrauschen: in dunklen Bildteilen und bei hoher Verstaerkung staerker
      float n = hash(vUv * uRes + fract(uTime * 17.0) * 100.0) - 0.5;
      float n2 = hash(vUv * uRes * 0.5 + fract(uTime * 13.0) * 50.0) - 0.5;
      float dark = 1.0 - smoothstep(0.0, 0.35, lum);
      float g = uGrain * uLook * (0.6 + 1.6 * dark) * clamp(uGain, 0.6, 3.0);
      col += (n * 0.75 + n2 * 0.25) * g * (col + 0.025);
      // feines Dithering gegen Banding in dunklen Verlaeufen (8-Bit-Ausgabe)
      col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.0035 * uLook;
      col = max(col, 0.0);

      // dunkle Bodycam-Sensoren ziehen leicht ins Kuehle
      col = mix(col, col * vec3(0.94, 1.0, 1.05), uLook * dark * 0.5);

      // Vignette
      vec2 vc = (vUv - 0.5); vc.x *= uAspect * 0.85;
      float v = smoothstep(1.05, 0.28, length(vc));
      col *= mix(1.0, v, uVignette * uLook + uDamage * 0.4);

      // Schaden: Raender dunkelrot, Farbe raus
      if (uDamage > 0.0) {
        float edge = smoothstep(0.35, 0.95, length(vc));
        col = mix(col, vec3(lum) * vec3(0.9, 0.82, 0.8), uDamage * 0.55);
        col = mix(col, col * vec3(0.55, 0.08, 0.06), edge * uDamage * 0.85);
      }
      // wenig Leben: Farbe weg, Rand dunkel, pulsiert mit dem Herzschlag
      if (uLow > 0.0) {
        float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, vec3(l2) * vec3(1.0, 0.92, 0.9), uLow * 0.65);
        float e2 = smoothstep(0.25, 0.9, length(vc));
        col *= 1.0 - e2 * uLow * (0.45 + 0.35 * uPulse);
      }
      // Blut auf der Linse: dunkelrot, Tropfenmitte fast deckend
      if (bm > 0.001) {
        // nur abdunkeln und roetlich filtern (keine eigene Helligkeit: die Belichtung kommt erst danach)
        vec3 blood = col * vec3(0.22, 0.025, 0.02);
        col = mix(col, blood, smoothstep(0.08, 0.85, bm) * 0.9);
      }
      // Blitz der Explosion
      col += uFlash * vec3(1.0, 0.92, 0.82) * 2.5;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// Blut auf der Linse: eine Leinwand mit Spritzern (R = Dicke, G/B = Richtung fuer die Lichtbrechung)
class BloodLens {
  constructor() {
    this.c = document.createElement('canvas');
    this.c.width = 512; this.c.height = 256;
    this.g = this.c.getContext('2d');
    this.g.fillStyle = 'rgb(0,128,128)'; this.g.fillRect(0, 0, 512, 256);
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.NoColorSpace;
    this.amount = 0;
  }
  splat(strength = 0.5, side = 0) {
    const g = this.g, W = 512, H = 256;
    if (this.amount < 0.08) { g.fillStyle = 'rgb(0,128,128)'; g.fillRect(0, 0, W, H); }
    const n = 1 + Math.round(strength * 3);
    for (let i = 0; i < n; i++) {
      // eher am Rand, auf der Seite des Treffers
      const ex = side !== 0 ? (side > 0 ? 0.66 + Math.random() * 0.34 : Math.random() * 0.34) : (Math.random() < 0.5 ? Math.random() * 0.3 : 0.7 + Math.random() * 0.3);
      const x = ex * W, y = (Math.random() < 0.6 ? Math.random() * 0.4 + 0.6 : Math.random() * 0.35) * H;
      const r = (5 + Math.random() * 14) * (0.6 + strength);
      // unregelmaessiger Fleck aus mehreren Tropfen
      for (let k = 0; k < 5; k++) this._drop(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r * 0.7, r * (0.35 + Math.random() * 0.5));
      // feine Spritzer drumherum, in eine Richtung gezogen
      const dir = Math.random() * 6.28;
      for (let k = 0; k < 14; k++) { const a = dir + (Math.random() - 0.5) * 1.6, d = r * (1.1 + Math.random() * 3.2); this._drop(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, r * (0.05 + Math.random() * 0.12)); }
      // duenne Laufspur nach unten, spitz zulaufend
      if (Math.random() < 0.5) {
        const len = r * (2 + Math.random() * 3), w0 = r * 0.16;
        g.fillStyle = 'rgba(170,128,112,0.85)';
        g.beginPath(); g.moveTo(x - w0, y); g.lineTo(x + w0, y); g.lineTo(x + w0 * 0.3, y + len); g.lineTo(x - w0 * 0.3, y + len); g.closePath(); g.fill();
      }
    }
    this.tex.needsUpdate = true;
    this.amount = Math.min(1, this.amount + 0.35 + strength * 0.5);
  }
  _drop(x, y, r) {
    const g = this.g;
    const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.1, x, y, r);
    // R = Dicke, G/B = schraege Flaeche (fuer die Verzerrung)
    gr.addColorStop(0, 'rgba(235,150,150,0.95)'); gr.addColorStop(0.6, 'rgba(190,120,120,0.8)'); gr.addColorStop(1, 'rgba(60,128,128,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(x, y, r, r * (0.8 + Math.random() * 0.3), Math.random() * 3, 0, Math.PI * 2); g.fill();
  }
}

export class BodycamPass extends Pass {
  constructor() {
    super();
    this.lens = new BloodLens();
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(BodycamShader.uniforms),
      vertexShader: BodycamShader.vertexShader,
      fragmentShader: BodycamShader.fragmentShader,
      depthTest: false, depthWrite: false,
    });
    this.u = this.material.uniforms;
    this.u.tBlood.value = this.lens.tex;
    this.quad = new FullScreenQuad(this.material);
  }
  bloodSplat(strength, side) { this.lens.splat(strength, side); }
  // Blut trocknet/verlaeuft langsam (ca. 8 s)
  updateBlood(dt) {
    this.lens.amount = Math.max(0, this.lens.amount - dt * 0.12);
    this.u.uBlood.value = Math.min(1, this.lens.amount * 1.2);
  }
  setSize(w, h) {
    this.u.uRes.value.set(w, h);
    this.u.uAspect.value = w / h;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.u.tDiffuse.value = readBuffer.texture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}

// Misst alle paar Bilder die mittlere Helligkeit und regelt die Belichtung nach (Augenanpassung / Auto-Belichtung
// einer Kamera). Schreibt nichts ins Bild.
export class AutoExposurePass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.size = 16;
    this.rt = new THREE.WebGLRenderTarget(this.size, this.size, { type: THREE.UnsignedByteType });
    this.buf = new Uint8Array(this.size * this.size * 4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){
          // Mitte zaehlt mehr (Spotmessung wie bei Kameras)
          // Pro Probe wird die Helligkeit gedeckelt (Lampenflaechen/Himmel zaehlen nicht uebermaessig), dann log-gemittelt
          float acc = 0.0;
          for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) {
            vec2 o = (vec2(float(i), float(j)) - 1.5) / 64.0;
            vec3 c = texture2D(tDiffuse, vUv + o).rgb;
            float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
            acc += log2(min(l, 1.2) + 1e-4);
          }
          float e = clamp((acc / 16.0 + 12.0) / 16.0, 0.0, 1.0);
          gl_FragColor = vec4(e, e, e, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.timer = 0;
    this.avgLog = -4;     // log2 der mittleren Leuchtdichte
    this.exposure = 1.0;
    this.target = 1.0;
    this.minExp = 0.35;
    this.maxExp = 2.4;    // Nacht bleibt Nacht (vorher 7: alles wirkte wie verwaschener Tag)
    this.key = 0.11;      // Zielhelligkeit
  }
  render(renderer, writeBuffer, readBuffer) {
    this.timer++;
    if (this.timer % 6 !== 0) return;
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    renderer.setRenderTarget(prev);
    // asynchron zuruecklesen: kein Warten auf die Grafikkarte (vorher ein Ruckler alle 6 Bilder)
    if (this.pending) return;
    this.pending = true;
    renderer.readRenderTargetPixelsAsync(this.rt, 0, 0, this.size, this.size, this.buf)
      .then(() => { this.pending = false; this._evaluate(); })
      .catch(() => { this.pending = false; });
  }
  _evaluate() {
    // Mess-Mittelwert statt Spitzen: die hellsten ~12 % der Messfelder (Lampen, Himmel) werden verworfen
    const items = [];
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) {
      const i = (y * this.size + x) * 4;
      const cx = (x + 0.5) / this.size - 0.5, cy = (y + 0.5) / this.size - 0.5;
      const w = 1.0 + 1.5 * Math.exp(-(cx * cx + cy * cy) * 12);
      items.push([this.buf[i] / 255 * 16 - 12, w]);
    }
    items.sort((a, b) => a[0] - b[0]);
    const keep = Math.ceil(items.length * 0.88);
    let s = 0, wsum = 0;
    for (let k = 0; k < keep; k++) { s += items[k][0] * items[k][1]; wsum += items[k][1]; }
    const meas = s / wsum;
    // Messwert glaetten (kein Zucken bei kurzem Lampen-Blick)
    this.avgLog = this._m === undefined ? meas : this._m + (meas - this._m) * 0.5;
    this._m = this.avgLog;
    const avg = Math.pow(2, this.avgLog);
    this.target = Math.min(this.maxExp, Math.max(this.minExp, this.key / Math.max(avg, 1e-4)));
  }
  update(dt) {
    // heller werden langsam, dunkler werden schneller (wie Kamera-Automatik), weich begrenzt
    const up = this.target > this.exposure;
    const rate = up ? 0.7 : 2.0;
    this.exposure += (this.target - this.exposure) * (1 - Math.exp(-rate * dt));
    return this.exposure;
  }
}
