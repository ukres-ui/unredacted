"""Listet Objekte einer glTF-Datei (Blender, Hintergrund). Aufruf: blender -b -P inspect.py -- <datei>"""
import bpy, sys
from mathutils import Vector
path = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
bpy.context.view_layer.update()
for o in bpy.data.objects:
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box] if o.type == 'MESH' else []
    mn = [round(min(v[i] for v in bb), 4) for i in range(3)] if bb else ''
    mx = [round(max(v[i] for v in bb), 4) for i in range(3)] if bb else ''
    mats = [s.material.name for s in o.material_slots if s.material] if o.type == 'MESH' else ''
    vg = len(o.vertex_groups) if o.type == 'MESH' else ''
    mods = [m.type for m in o.modifiers]
    print(f"OBJ {o.name!r} {o.type} parent={o.parent.name if o.parent else None} ptype={o.parent_type} pbone={o.parent_bone!r} mats={mats} vg={vg} mods={mods} min={mn} max={mx} verts={len(o.data.vertices) if o.type=='MESH' else ''}")
for a in bpy.data.actions:
    print('ACT', a.name, a.frame_range[:])
