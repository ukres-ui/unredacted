import bpy, sys
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
reset()
objs, acts = imp(f'{DL}/SF_PistolXD_FPS/scene.gltf')
arm = [o for o in objs if o.type == 'ARMATURE'][0]
print('ARM mw', [round(x,4) for x in arm.matrix_world.to_translation()], arm.matrix_world.to_scale(), arm.matrix_world.to_euler())
for mode in ['REST', 'POSE']:
    arm.data.pose_position = mode
    bpy.context.view_layer.update()
    for o in objs:
        if o.type == 'MESH':
            mn, mx = world_bounds([o])
            print(mode, 'MESH', o.name, [round(x, 3) for x in mn], [round(x, 3) for x in mx], 'mw scale', [round(x,4) for x in o.matrix_world.to_scale()])
    for bn in ['Head_Cam_014', 'Hand_R_038', 'PBody_058']:
        pb = arm.pose.bones[bn]
        m = arm.matrix_world @ pb.matrix
        print(mode, 'BONE', bn, [round(x, 3) for x in m.to_translation()], 'Y', [round(x, 3) for x in (m.to_3x3().normalized() @ Vector((0,1,0)))], 'Z', [round(x, 3) for x in (m.to_3x3().normalized() @ Vector((0,0,1)))])
