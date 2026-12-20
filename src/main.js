import './style.css';
import { Game } from './core/Game.js';

// UNREDACTED - Browser-Prototyp eines realistischen Bodycam-Shooters.
let game;
try {
  game = new Game();
  window.__game = game; // zum Nachsehen in der Browser-Konsole
  game.load();
} catch (e) {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000;color:#e8e4da;font:15px Consolas,monospace;padding:24px;text-align:center;z-index:99">Das Spiel konnte nicht starten: ${String(e.message || e).replace(/[<>&]/g, '')}<br>Bitte Chrome oder Edge mit eingeschalteter Hardwarebeschleunigung benutzen.</div>`);
}

// Nur beim Entwickeln: Testbild speichern (landet in SourceArt/_tmp/shots/<name>.jpg)
if (import.meta.env.DEV) {
  window.__shot = async (name, frames = 3) => {
    for (let i = 0; i < frames; i++) game.frame();
    const url = game.engine.renderer.domElement.toDataURL('image/jpeg', 0.85);
    return (await fetch('/__shot?name=' + encodeURIComponent(name), { method: 'POST', body: url })).status;
  };
  // Licht-Backen vorbereiten: statische Geometrie (static_*, detail_*) als GLB + Lampenliste als JSON speichern
  window.__exportBake = async () => {
    const THREE = await import('three');
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const lv = game.level, scene = game.engine.scene;
    if (lv.staticCells > 0 && !/[?&]nosplit\b/.test(location.search)) throw new Error('Welt ist in Zellen geteilt: Seite mit ?nosplit neu laden, dann __exportBake()');
    const out = new THREE.Scene();
    const avg = (tex) => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 8;
        const g = c.getContext('2d'); g.drawImage(tex.image, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4 * 255; return new THREE.Color().setRGB(r / n, gg / n, b / n, THREE.SRGBColorSpace);
      } catch { return new THREE.Color(0.5, 0.5, 0.5); }
    };
    scene.traverse((o) => {
      if (!o.isMesh || !/^(static|detail)_/.test(o.name)) return;
      const col = o.material.map ? avg(o.material.map).multiply(o.material.color) : o.material.color.clone();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', o.geometry.attributes.position);
      g.setAttribute('normal', o.geometry.attributes.normal);
      if (o.geometry.attributes.uv) g.setAttribute('uv', o.geometry.attributes.uv);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col, roughness: 1, name: o.name }));
      m.name = o.name;
      out.add(m);
    });
    const glb = await new GLTFExporter().parseAsync(out, { binary: true });
    await fetch('/__save?name=' + lv.mapId + '_static.glb', { method: 'POST', body: glb });
    const S = lv.shadowLamp;
    const lights = [];
    scene.traverse((o) => {
      if (!(o.isPointLight || o.isSpotLight || o.isDirectionalLight)) return;
      if (o === game.fx?.muzzleLight || o === game.fx?.boomLight || (S && o === S.light)) return;
      if (game.flashlight && (o === game.flashlight.spot || o === game.flashlight.spill)) return;
      let I = o.intensity;
      if (S && o === S.cur) I = S.want;
      if (I <= 0 && !(lv.flicker || []).some((f) => f.pl === o)) return;
      if (I <= 0) I = (lv.flicker.find((f) => f.pl === o) || {}).basePl || 0;
      const p = o.getWorldPosition(new THREE.Vector3());
      const L = { type: o.isPointLight ? 'point' : o.isSpotLight ? 'spot' : 'sun', p: p.toArray(), color: o.color.toArray(), intensity: I, distance: o.distance || 0 };
      if (!o.isPointLight) { const t = o.target.getWorldPosition(new THREE.Vector3()); L.dir = t.sub(p).normalize().toArray(); }
      if (o.isSpotLight) { L.angle = o.angle; L.penumbra = o.penumbra; }
      lights.push(L);
    });
    await fetch('/__save?name=' + lv.mapId + '_lights.json', { method: 'POST', body: JSON.stringify(lights) });
    return { meshes: out.children.length, lights: lights.length, bytes: glb.byteLength };
  };
}
