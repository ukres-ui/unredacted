"""Kontrollbilder einer fertigen Figur-GLB (Clips nebeneinander)."""
import bpy, sys
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
import build_characters as bc
args = sys.argv[sys.argv.index('--') + 1:]
reset()
objs, acts = imp(args[0])
arm = [o for o in objs if o.type == 'ARMATURE'][0]
body = [o for o in objs if o.type == 'MESH'][0]
if arm.animation_data is None: arm.animation_data_create()
bc.check(arm, body, args[1])
