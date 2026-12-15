"""Licht vorberechnen (Lightmap) fuer eine Karte, mit Blender Cycles im Hintergrund.

Ablauf:
  1. Im Spiel (Entwicklungsmodus, Konsole): await __exportBake()
     -> SourceArt/_tmp/bake/<map>_static.glb + <map>_lights.json
  2. "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --factory-startup -P tools/bake_lightmap.py -- hof 4096 128
  3. Ergebnis: public/assets/lightmaps/<map>.glb (Geometrie mit 2. UV-Satz) + <map>.jpg (indirektes Licht)

Gebacken wird nur das INDIREKTE Licht (Licht, das von Waenden, Boden, Decke zurueckprallt). Das direkte Licht
rechnen die Lampen im Spiel weiter selbst (mit Schatten und Flackern). Die PNG ist mit Gamma gespeichert,
der Helligkeitsfaktor steht in <map>.json.
"""
import bpy, json, math, os, sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MAP = argv[0] if argv else 'hof'
RES = int(argv[1]) if len(argv) > 1 else 2048
SAMPLES = int(argv[2]) if len(argv) > 2 else 128
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'SourceArt', '_tmp', 'bake')
OUT = os.path.join(ROOT, 'public', 'assets', 'lightmaps')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in (os.environ.get('BAKE_DEVICE', 'CUDA'),):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            sc.cycles.device = 'GPU'
            print('Geraet', kind, flush=True)
            break
    except Exception as e:
        print('kein', kind, e, flush=True)
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 4
sc.cycles.diffuse_bounces = 3
sc.cycles.glossy_bounces = 0
sc.cycles.transmission_bounces = 0
sc.cycles.caustics_reflective = False
sc.cycles.caustics_refractive = False

# Welt schwarz: der Nachthimmel kommt im Spiel aus der Umgebungskarte
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
sc.world = world

bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, f'{MAP}_static.glb'))
objs = [o for o in sc.objects if o.type == 'MESH']
print('Objekte', len(objs), flush=True)

# Materialien: einfache diffuse Farbe (aus dem Spiel gemittelt), keine Glanzlichter
for o in objs:
    for slot in o.material_slots:
        m = slot.material
        if not m or not m.use_nodes:
            continue
        b = m.node_tree.nodes.get('Principled BSDF')
        if b:
            b.inputs['Roughness'].default_value = 1.0
            if 'Specular IOR Level' in b.inputs:
                b.inputs['Specular IOR Level'].default_value = 0.0
            for t in ('Base Color',):
                for l in list(b.inputs[t].links):
                    m.node_tree.links.remove(l)

# Lampen aus dem Spiel. Einheiten: three.js Candela -> Blender Watt (P = 4*pi*I), Sonne: Bestrahlungsstaerke 1:1
lights = json.load(open(os.path.join(SRC, f'{MAP}_lights.json'), encoding='utf8'))
for i, L in enumerate(lights):
    p = L['p']
    loc = (p[0], -p[2], p[1])            # glTF (y oben) -> Blender (z oben)
    if L['type'] == 'sun':
        ld = bpy.data.lights.new(f'sun{i}', 'SUN')
        ld.energy = L['intensity']
        ld.angle = math.radians(1.0)
    elif L['type'] == 'spot':
        ld = bpy.data.lights.new(f'spot{i}', 'SPOT')
        ld.energy = 4 * math.pi * L['intensity']
        ld.spot_size = 2 * L.get('angle', 0.6)
        ld.spot_blend = L.get('penumbra', 0.5)
        ld.shadow_soft_size = 0.08
    else:
        ld = bpy.data.lights.new(f'pt{i}', 'POINT')
        ld.energy = 4 * math.pi * L['intensity']
        ld.shadow_soft_size = 0.06
    ld.color = L['color'][:3]
    ob = bpy.data.objects.new(ld.name, ld)
    ob.location = loc
    if 'dir' in L:
        d = L['dir']
        v = (d[0], -d[2], d[1])
        import mathutils
        ob.rotation_euler = mathutils.Vector(v).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(ob)
print('Lampen', len(lights), flush=True)

# zweiter UV-Satz fuer alle Objekte gemeinsam: eine Lightmap
for o in objs:
    me = o.data
    while len(me.uv_layers) < 2:
        me.uv_layers.new(name='lm')
    me.uv_layers[1].name = 'lm'
    me.uv_layers.active_index = 1
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
# Dreiecke wieder zu Flaechen verbinden (sonst hat jede Dreieckshaelfte ihre eigene Insel -> Naehte)
bpy.ops.mesh.remove_doubles(threshold=0.0005)
bpy.ops.mesh.tris_convert_to_quads(face_threshold=0.0175, shape_threshold=3.14, uvs=True, seam=False)
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, margin_method='FRACTION', margin=0.0016, shape_method='AABB')
bpy.ops.object.mode_set(mode='OBJECT')

img = bpy.data.images.new(f'{MAP}_lm', RES, RES, float_buffer=True)
for o in objs:
    for slot in o.material_slots:
        m = slot.material
        nt = m.node_tree
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = img
        uvn = nt.nodes.new('ShaderNodeUVMap')
        uvn.uv_map = 'lm'
        nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])
        nt.nodes.active = n

sc.render.bake.use_pass_direct = False
sc.render.bake.use_pass_indirect = True
sc.render.bake.use_pass_color = False
sc.render.bake.margin = 6
sc.render.bake.margin_type = 'EXTEND'
print('backe', RES, SAMPLES, flush=True)
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'}, use_clear=True, target='IMAGE_TEXTURES')

# entrauschen: kleiner Weichzeichner ueber die Pixel (Lightmap-Licht ist ohnehin weich), dann normieren + Gamma
import numpy as np
px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)
rgb = px[:, :, :3]
k = 3
acc = np.zeros_like(rgb); cnt = 0
for dy in range(-k, k + 1):
    for dx in range(-k, k + 1):
        w = 1.0 / (1 + dx * dx + dy * dy)
        acc += np.roll(np.roll(rgb, dy, 0), dx, 1) * w
        cnt += w
rgb = acc / cnt
peak = float(np.percentile(rgb[rgb > 0], 99.7)) if (rgb > 0).any() else 1.0
scale = 1.0 / max(peak, 1e-6)
enc = np.clip(rgb * scale, 0, 1) ** (1 / 2.2)
out = np.ones((RES, RES, 4), dtype=np.float32)
out[:, :, :3] = enc
png = bpy.data.images.new(f'{MAP}_lm_png', RES, RES)
png.pixels = out.ravel()
png.filepath_raw = os.path.join(OUT, f'{MAP}.jpg')
png.file_format = 'JPEG'
sc.render.image_settings.quality = 92
png.save()
json.dump({'scale': 1.0 / scale, 'gamma': 2.2, 'res': RES, 'samples': SAMPLES}, open(os.path.join(OUT, f'{MAP}.json'), 'w'))

# Geometrie mit beiden UV-Saetzen zurueck ins Spiel
for o in objs:
    o.data.uv_layers.active_index = 0
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{MAP}.glb'), export_format='GLB', export_materials='NONE',
                          export_texcoords=True, export_normals=True, export_yup=True, export_apply=False,
                          export_lights=False, export_cameras=False, use_selection=False)
print('FERTIG peak', peak, flush=True)
