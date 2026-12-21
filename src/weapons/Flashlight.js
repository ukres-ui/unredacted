import * as THREE from 'three';

// Taschenlampe: an der Glock die Olight-Waffenlampe (folgt jeder Waffenbewegung), sonst Helm-/Schulterlampe,
// die der Kamera leicht nachschwingt. Lichtbild mit hellem Kern, Streulicht-Ring und Reflektor-Unregelmaessigkeiten,
// echte Schatten, dezenter Lichtkegel im Staub. (UE: SpotLight mit IES-Profil + Light Function + Volumetric Fog.)

function beamTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (x + 0.5) / s * 2 - 1, dy = (y + 0.5) / s * 2 - 1;
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.atan2(dy, dx);
      // Kern + weicher Hof + Streulicht + leichte Ringe des Reflektors
      let v = Math.exp(-r * r * 22) * 1.0 + Math.exp(-r * r * 4.5) * 0.42 + Math.max(0, 1 - r) * 0.14;
      v *= 1 + 0.06 * Math.sin(r * 46) * Math.exp(-r * 2) + 0.035 * Math.sin(a * 7 + r * 9);
      v *= r < 0.98 ? 1 : Math.max(0, (1 - r) / 0.02);
      const k = Math.min(255, Math.max(0, v * 255));
      const i = (y * s + x) * 4;
      // Rand leicht kuehler, Kern neutral (LED)
      img.data[i] = k * (0.97 + 0.03 * (1 - r));
      img.data[i + 1] = k * 0.99;
      img.data[i + 2] = k * (1.0 + 0.02 * r);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Flashlight {
  constructor(game) {
    this.game = game;
    this.on = false;
    const s = game.engine.scene;
    this.spot = new THREE.SpotLight(0xf4f6ff, 0, 75, 0.42, 0.85, 2);   // Penumbra 0.85: weicher Kegelrand statt harter Kante
    this.spot.map = beamTexture();
    this.spot.castShadow = true;
    const fs = game.settings.get('preset') === 'low' ? 512 : 1024;
    this.spot.shadow.mapSize.set(fs, fs);
    this.spot.shadow.bias = -0.0003;
    this.spot.shadow.normalBias = 0.02;
    this.spot.shadow.camera.near = 0.08;
    this.spot.shadow.focus = 1;
    s.add(this.spot, this.spot.target);
    // breites, schwaches Streulicht (ohne Schatten)
    this.spill = new THREE.SpotLight(0xe8eeff, 0, 18, 1.05, 1, 2);
    s.add(this.spill, this.spill.target);
    // Lichtkegel im Staub
    const geo = new THREE.ConeGeometry(1, 1, 32, 1, true);
    geo.translate(0, -0.5, 0);
    geo.rotateX(Math.PI / 2);
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying float vZ; varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vZ = -position.z; vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      // Streuung im Staub: nimmt nach vorn weich ab (Quadratgesetz-aehnlich), leichte wandernde Dichteschwankung
      fragmentShader: 'uniform float uOpacity, uTime; varying float vZ; varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 2.0); float fall = pow(1.0 - smoothstep(0.0, 1.0, vZ), 1.7) * smoothstep(0.0, 0.06, vZ); float nz = 0.88 + 0.12 * sin(vP.x * 5.0 + vZ * 6.0 + uTime * 0.6) * sin(vP.y * 4.0 - vZ * 4.0 - uTime * 0.45); gl_FragColor = vec4(vec3(0.85,0.88,1.0) * uOpacity * edge * fall * nz, 1.0); }',
    });
    this.cone = new THREE.Mesh(geo, this.coneMat);
    this.cone.frustumCulled = false;
    this.cone.renderOrder = 5;
    s.add(this.cone);
    this.dir = new THREE.Vector3(0, 0, -1);
    this.pos = new THREE.Vector3();
    this.intensity = 0;
  }

  toggle() {
    this.on = !this.on;
    this.game.audio.play('flashlight', { volume: 0.6, reverb: 0 });
  }

  update(dt) {
    const g = this.game;
    const cam = g.engine.camera;
    const target = this.on && !g.player.dead ? 1 : 0;
    // LED geht praktisch sofort an, leichtes Nachgluehen beim Ausschalten
    this.intensity += (target - this.intensity) * Math.min(1, dt * (target ? 40 : 18));
    const pos = new THREE.Vector3(), dir = new THREE.Vector3();
    const w = g.weapons?.current;
    let mounted = false;
    if (w && w.vm && w.vm.sockets.lamp && w.vm.group.visible) {
      mounted = w.vm.socketWorld('lamp', pos, dir);
    }
    if (!mounted) {
      // Helmlampe: rechts oben am Kopf, schwingt leicht nach
      cam.getWorldPosition(pos);
      const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const u = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const f = cam.getWorldDirection(new THREE.Vector3());
      pos.addScaledVector(r, 0.13).addScaledVector(u, 0.09).addScaledVector(f, 0.04);
      dir.copy(f);
      this.dir.lerp(dir, 1 - Math.exp(-14 * dt)).normalize();
      dir.copy(this.dir);
    } else {
      this.dir.copy(dir);
    }
    this.pos.copy(pos);
    const I = this.intensity;
    this.spot.intensity = 1900 * I;   // cd; bei 2200 brannten nahe Waende aus
    // Lampe bleibt immer in der Szene (nur dunkel): Ein- und Ausschalten der Sichtbarkeit wuerde alle Shader neu bauen (Ruckler)
    this.spot.shadow.autoUpdate = I > 0.01;
    this.spot.position.copy(pos);
    this.spot.target.position.copy(pos).addScaledVector(dir, 10);
    this.spill.intensity = 120 * I;
    this.spill.position.copy(pos);
    this.spill.target.position.copy(pos).addScaledVector(dir, 10);
    // Kegel: 14 m lang, Oeffnung passend zum Licht
    const len = 14;
    const rad = Math.tan(this.spot.angle) * len * 0.7;
    this.cone.position.copy(pos).addScaledVector(dir, 0.05);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    this.cone.scale.set(rad, rad, len);
    // drinnen mehr Staub sichtbar
    this.coneMat.uniforms.uOpacity.value = I * (0.035 + g.player.indoor * 0.03);
    this.coneMat.uniforms.uTime.value += dt;
    this.cone.visible = I > 0.01 && !g.settings.get('turbo');
  }
}
