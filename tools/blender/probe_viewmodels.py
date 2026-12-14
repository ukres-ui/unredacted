import bpy, sys
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *

reset()
for f in ['SF_AK74M_FPS', 'SF_PistolXD_FPS', 'SF_Knife_bumstrum']:
    reset()
    objs, acts = imp(f'{DL}/{f}/scene.gltf')
    arm = [o for o in objs if o.type == 'ARMATURE'][0]
    print('=====', f, 'arm', arm.name, 'scale', arm.matrix_world.to_scale(), 'acts', [(a.name, a.frame_range[:]) for a in acts])
    for o in objs:
        if o.type == 'MESH':
            mn, mx = world_bounds([o])
            print('MESH', o.name, [s.material.name for s in o.material_slots], len(o.data.vertices), 'dom', dominant_group(o), 'min', [round(x, 3) for x in mn], 'max', [round(x, 3) for x in mx])
    for b in arm.data.bones:
        if any(k in b.name for k in ['Root', 'Head_Cam', 'PBody', 'Rif', 'Trigger', 'mag', 'Mag', 'Safety', 'root', 'wrist', 'Hand_R', 'Hand_L']):
            h = arm.matrix_world @ b.head_local
            t = arm.matrix_world @ b.tail_local
            print('BONE', b.name, 'head', [round(x, 3) for x in h], 'dir', [round(x, 3) for x in (t - h).normalized()], 'parent', b.parent.name if b.parent else None)
