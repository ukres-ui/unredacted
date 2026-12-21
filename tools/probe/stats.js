const r = game.engine.renderer, gl = r.getContext();
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const out = { gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', preset: game.settings.get('preset'), detail: game.settings.get('detail') };
// pro Objektart zaehlen
const scene = game.engine.scene;
let meshes = 0, inst = 0, points = 0, sprites = 0, lights = 0, tri = 0, groups = {};
scene.traverse((o) => {
  if (o.isLight) lights++;
  if (o.isInstancedMesh) { inst++; }
  if (o.isPoints) points++;
  if (o.isSprite) sprites++;
  if (o.isMesh) {
    meshes++;
    const g = o.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    tri += n;
    const key = o.name ? o.name.replace(/[0-9]+$/, '') : (o.parent && o.parent.name) || 'anon';
    groups[key] = groups[key] || { n: 0, tri: 0 }; groups[key].n++; groups[key].tri += n;
  }
});
out.scene = { meshes, inst, points, sprites, lights, tri };
r.info.autoReset = false; r.info.reset();
game.engine.render(0.016, game.time);
out.render = { calls: r.info.render.calls, tris: r.info.render.triangles };
r.info.autoReset = true;
out.top = Object.entries(groups).sort((a, b) => b[1].tri - a[1].tri).slice(0, 12).map(([k, v]) => k + ':' + v.n + '/' + Math.round(v.tri));
out.many = Object.entries(groups).sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([k, v]) => k + ':' + v.n + '/' + Math.round(v.tri));
cam(0, 9, 24, 0, 1, 0); shot('probe_hof_overview');
return out;
