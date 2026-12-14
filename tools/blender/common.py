"""Gemeinsame Helfer fuer die Blender-Skripte von UNREDACTED (Blender 5.2, Hintergrundmodus)."""
import bpy, re, os
from mathutils import Vector, Matrix

ROOT = 'G:/Unredacted'
DL = ROOT + '/SourceArt/_Downloads'
OUT = ROOT + '/public/assets/models'
SHOTS = ROOT + '/SourceArt/_Checks'


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30


def imp(path):
    """glTF/GLB importieren, neue Objekte zurueckgeben."""
    before = set(bpy.data.objects)
    acts_before = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    acts = [a for a in bpy.data.actions if a not in acts_before]
    keep = []
    for o in new:
        if o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            keep.append(o)
    return keep, acts


def clean_name(n):
    """'mixamorig:LeftArm_25' -> 'LeftArm', 'Rif_059' -> 'Rif'."""
    n = n.split(':')[-1]
    return re.sub(r'_\d+$', '', n)


def bake_world(o):
    """Weltlage in die Geometrie schreiben und Eltern loesen."""
    mw = o.matrix_world.copy()
    o.parent = None
    if o.type == 'MESH':
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
    else:
        o.matrix_world = mw


def world_points(o):
    """Weltpunkte des ausgewerteten (verformten) Meshes."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [ev.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    return pts


def world_bounds(objs):
    pts = []
    for o in objs:
        if o.type == 'MESH':
            pts += world_points(o)
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def dominant_group(o):
    """Knochen mit der groessten Gewichtssumme eines gehauteten Meshes."""
    sums = {}
    for v in o.data.vertices:
        for g in v.groups:
            sums[g.group] = sums.get(g.group, 0) + g.weight
    if not sums:
        return None
    gi = max(sums, key=sums.get)
    return o.vertex_groups[gi].name


def skin_rigid(o, arm, bone):
    """Mesh fest an einen Knochen haengen (alle Punkte Gewicht 1), Weltlage bleibt."""
    mw = o.matrix_world.copy()
    o.parent = arm
    o.matrix_parent_inverse = arm.matrix_world.inverted()
    o.matrix_world = mw
    o.vertex_groups.clear()
    vg = o.vertex_groups.new(name=bone)
    vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    mod = o.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm


def add_socket(name, arm, bone, world_pos, world_dir=None):
    """Leeres Objekt als Anschlusspunkt (Muendung, Auswurf, Licht) an einen Knochen haengen."""
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.empty_display_size = 0.02
    m = Matrix.Translation(world_pos)
    if world_dir is not None:
        q = Vector((0, 0, -1)).rotation_difference(world_dir.normalized())  # -Z zeigt in Schussrichtung (wie Kamera/Licht in three.js)
        m = m @ q.to_matrix().to_4x4()
    e.parent = arm
    e.parent_type = 'BONE'
    e.parent_bone = bone
    bpy.context.view_layer.update()
    e.matrix_world = m
    return e


def find_bone(arm, short):
    for b in arm.data.bones:
        if clean_name(b.name) == short:
            return b.name
    return None


def scale_images(maxsize, keep=()):
    """Alle Bilder auf hoechstens maxsize verkleinern (ausser Namen in keep)."""
    for img in bpy.data.images:
        if img.size[0] == 0 or any(k in img.name for k in keep):
            continue
        w, h = img.size
        if max(w, h) > maxsize:
            f = maxsize / max(w, h)
            img.scale(max(1, int(w * f)), max(1, int(h * f)))


def export_glb(path, objs=None, anim=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if objs is not None:
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=objs is not None,
              export_animations=anim, export_image_format='WEBP', export_image_quality=92,
              export_yup=True, export_apply=False)
    if anim:
        kw.update(export_animation_mode='ACTIONS', export_force_sampling=True, export_optimize_animation_size=True,
                  export_anim_single_armature=True, export_reset_pose_bones=True)
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', path, round(os.path.getsize(path) / 1e6, 1), 'MB')
