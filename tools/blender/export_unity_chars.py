"""Figuren fuer Unity: SWAT (Gegner) und FSB (Spieler) als FBX mit sauberem Mixamo-Skelett (Humanoid in Unity).
- Waffe entfernen, lose Teile fest an Knochen, alles zu einem Mesh
- Knochennamen: 'mixamorigHips_64' -> 'mixamorig:Hips'
- Ruhepose bleibt (T-Pose aus dem Download), Animationen kommen in Unity per Humanoid-Retarget (Quaternius UAL)
Aufruf: blender -b -P export_unity_chars.py
"""
import bpy, sys, os
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
from mathutils import Vector, Quaternion

OUTDIR = 'C:/UnredactedUnity/Assets/Unredacted/Characters'
os.makedirs(OUTDIR, exist_ok=True)
CONF = {
    'Enemy_SWAT': dict(src='SF_SWAT_Operator', drop_mats=('patch',), drop_parents=('part_2_low_101', 'Circle_102', 'Plane_103')),
    'Player_FSB': dict(src='SF_FSB_Operator', drop_mats=('Krinkov', 'Null.001', 'fsb_patch'), drop_parents=('Magazine_97', 'Gun_99', 'Stock_98')),
}


def nearest_bone_pose(arm, p, names):
    best, bd = None, 1e9
    for n in names:
        d = ((arm.matrix_world @ arm.pose.bones[n].head) - p).length
        if d < bd:
            best, bd = n, d
    return best


def build(name, c):
    reset()
    objs, acts = imp(f'{DL}/{c["src"]}/scene.gltf')
    for a in acts:
        bpy.data.actions.remove(a)
    tgt = [o for o in objs if o.type == 'ARMATURE'][0]
    if tgt.animation_data:
        tgt.animation_data.action = None
    bpy.context.view_layer.update()
    TB = {clean_name(b.name): b.name for b in tgt.data.bones}
    attach = [TB[n] for n in ('Spine2', 'Spine1', 'Spine', 'Hips', 'Head', 'LeftUpLeg', 'RightUpLeg', 'LeftArm', 'RightArm') if n in TB]
    meshes = []
    for o in list(objs):
        if o.name not in bpy.data.objects or o.type != 'MESH':
            continue
        mats = [s.material.name for s in o.material_slots if s.material]
        chain = []
        p = o.parent
        while p is not None:
            chain.append(p.name); p = p.parent
        if any(m in c['drop_mats'] for m in mats) or any(n in c['drop_parents'] for n in chain):
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            mn, mx = world_bounds([o])
            bake_world(o)
            nb = nearest_bone_pose(tgt, (mn + mx) / 2, attach)
            mw = tgt.matrix_world
            corr = mw @ tgt.data.bones[nb].matrix_local @ tgt.pose.bones[nb].matrix.inverted() @ mw.inverted()
            o.data.transform(corr)
            skin_rigid(o, tgt, nb)
        meshes.append(o)
    for pb in tgt.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion(); pb.location = Vector(); pb.scale = Vector((1, 1, 1))
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = name + '_Body'
    for m in body.modifiers:
        if m.type == 'ARMATURE':
            m.object = tgt
    # Knochen umbenennen (Vertexgruppen werden von Blender mitgezogen)
    for b in tgt.data.bones:
        b.name = 'mixamorig:' + clean_name(b.name)
    tgt.name = name
    # Eltern (Sketchfab-Knoten) loesen, Transformation einbacken
    bpy.ops.object.select_all(action='DESELECT')
    for o in (tgt, body):
        o.select_set(True)
        mw = o.matrix_world.copy()
        o.parent = None if o is tgt else tgt
        if o is tgt:
            o.matrix_world = mw
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    scale_images(2048)
    bpy.ops.object.select_all(action='DESELECT')
    tgt.select_set(True); body.select_set(True)
    bpy.ops.export_scene.fbx(filepath=f'{OUTDIR}/{name}.fbx', use_selection=True, add_leaf_bones=False, bake_anim=False,
                             path_mode='COPY', embed_textures=True, axis_forward='-Z', axis_up='Y', apply_scale_options='FBX_SCALE_UNITS',
                             armature_nodetype='NULL', primary_bone_axis='Y', secondary_bone_axis='X', mesh_smooth_type='FACE')
    print('EXPORTIERT', name, len(tgt.data.bones), 'Knochen')


for n, c in CONF.items():
    build(n, c)
