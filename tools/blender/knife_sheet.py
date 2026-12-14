import bpy, sys, math
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
from mathutils import Vector, Matrix
reset()
objs, acts = imp(f'{DL}/SF_Knife_bumstrum/scene.gltf')
arm = [o for o in objs if o.type == 'ARMATURE'][0]
sc = bpy.context.scene
act = acts[0]
arm.animation_data.action = act
knife = [o for o in objs if o.type == 'MESH' and 'knife' in o.name][0]
print('knife parent', knife.parent.name if knife.parent else None, knife.parent_type, knife.parent_bone)
# speed of knife over time
prev = None
for f in range(0, 146):
    sc.frame_set(f)
    mn, mx = world_bounds([knife])
    c = (mn + mx) / 2
    sp = (c - prev).length if prev is not None else 0
    prev = c
    print('F', f, round(sp, 3), [round(x, 1) for x in c])
sc.frame_set(0)
mn, mx = world_bounds([o for o in objs if o.type == 'MESH'])
print('BOUNDS', mn, mx)
