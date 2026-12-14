"""Baut die Ego-Waffenmodelle (Arme + Waffe + Animationen) fuer UNREDACTED.

- Glock 17 Gen 5 (haoliu95, CC-BY) wird in das Pistolen-Rig von ccransh (CC-BY) eingesetzt:
  Rahmen + Olight an den Knochen PBody, Schlitten an Rif, Magazin an Pmag. Die alte XD-Pistole fliegt raus.
- AK-74M (ccransh, CC-BY) bleibt wie sie ist, bekommt aber Anschlusspunkte (Muendung, Auswurf).
- Beide bekommen dasselbe Arm-Material (4K, metallicRoughness aus dem AK-Paket).
Aufruf: blender -b -P build_viewmodels.py
"""
import bpy, sys, math
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
from mathutils import Vector, Matrix

G17_OVER_XD = 186.0 / 157.0   # Schlittenlaenge Glock 17 / Springfield XD Mod.2 Sub-Compact


def frame_of(slide_pts, mag_pts):
    """Achsen einer Pistole aus Schlitten- und Magazinpunkten: L = Laenge (zur Muendung), U = oben, R = rechts."""
    c_s = sum(slide_pts, Vector()) / len(slide_pts)
    c_m = sum(mag_pts, Vector()) / len(mag_pts)
    # Hauptachse des Schlittens per Kovarianz
    import numpy as np
    P = np.array([[p.x, p.y, p.z] for p in slide_pts]) - np.array(c_s)
    w, v = np.linalg.eigh(P.T @ P)
    L = Vector(v[:, 2].tolist()).normalized()
    # Muendung zeigt vom Magazin weg (Griff ist hinten)
    if (c_m - c_s).dot(L) > 0:
        L = -L
    U = (c_s - c_m)
    U = (U - L * U.dot(L)).normalized()
    R = L.cross(U).normalized()
    return L, U, R


def set_action(arm, act, frame):
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = act
    try:
        if act is not None and act.slots:
            arm.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    arm.data.pose_position = 'POSE'
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


def pose_to_rest(arm, bone):
    """Matrix, die Weltpunkte der aktuellen Pose in die Ruhelage des Knochens zurueckrechnet."""
    mw = arm.matrix_world
    return mw @ arm.data.bones[bone].matrix_local @ arm.pose.bones[bone].matrix.inverted() @ mw.inverted()


def proj(pts, a):
    vals = [p.dot(a) for p in pts]
    return min(vals), max(vals)


def anchor(slide_pts, L, U, R):
    l0, l1 = proj(slide_pts, L)
    u0, u1 = proj(slide_pts, U)
    r0, r1 = proj(slide_pts, R)
    return L * l0 + U * u1 + R * ((r0 + r1) / 2), (l1 - l0), (u1 - u0)


def basis(L, U, R):
    return Matrix((L, U, R)).transposed()   # Spalten = Achsen


def arms_material():
    """Arm-Material aus dem AK-Paket laden (4K, metallicRoughness)."""
    objs, acts = imp(f'{DL}/SF_AK74M_FPS/scene.gltf')
    mat = bpy.data.materials.get('arms')
    for a in acts:
        bpy.data.actions.remove(a)
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    mat.name = 'VM_Arms'
    mat.use_fake_user = True
    return mat


def build_g17():
    reset()
    arms_mat = arms_material()
    objs, acts = imp(f'{DL}/SF_PistolXD_FPS/scene.gltf')
    arm = [o for o in objs if o.type == 'ARMATURE'][0]
    arm.name = 'VM_G17_Rig'
    set_action(arm, [a for a in acts if a.name.endswith('FPS_Pistol_Idle')][0], 0)
    xd = {}
    for o in objs:
        if o.type == 'MESH':
            if o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name.startswith('arms'):
                o.material_slots[0].material = arms_mat
                o.name = 'VM_Arms'
            else:
                xd[clean_name(dominant_group(o))] = o
    print('XD parts', {k: v.name for k, v in xd.items()})
    xs = world_points(xd['Rif'])
    xm = world_points(xd['Pmag'])
    Lx, Ux, Rx = frame_of(xs, xm)
    ax, lenx, hx = anchor(xs, Lx, Ux, Rx)

    gobjs, _ = imp(f'{DL}/SF_G17Gen5_Olight/scene.gltf')
    empties = [o for o in gobjs if o.type == 'EMPTY']
    parts = {}
    for o in gobjs:
        if o.type != 'MESH':
            continue
        n = o.name
        if 'slide' in n:
            parts['slide'] = o
        elif 'frame' in n:
            parts['frame'] = o
        elif n.startswith('mag_full_'):
            parts['mag'] = o
        elif 'lens' in n:
            parts['lens'] = o
        elif 'olight' in n:
            parts['light'] = o
        else:
            bpy.data.objects.remove(o, do_unlink=True)
    for o in parts.values():
        bake_world(o)
    for o in empties:
        bpy.data.objects.remove(o, do_unlink=True)
    gs = [v.co.copy() for v in parts['slide'].data.vertices]
    gm = [v.co.copy() for v in parts['mag'].data.vertices]
    Lg, Ug, Rg = frame_of(gs, gm)
    ag, leng, hg = anchor(gs, Lg, Ug, Rg)
    s = (lenx * G17_OVER_XD) / leng
    rot = basis(Lx, Ux, Rx) @ basis(Lg, Ug, Rg).transposed()
    T = Matrix.Translation(ax) @ rot.to_4x4() @ Matrix.Scale(s, 4) @ Matrix.Translation(-ag)
    for o in parts.values():
        o.data.transform(T)
        o.data.update()
    print('G17 scale', s, 'xd slide len', lenx, 'g17 slide len', leng)

    # an die Knochen haengen (Geometrie liegt in der Pose; fuer die Bindung in die Ruhelage des Knochens zurueckrechnen)
    bones = {k: find_bone(arm, k) for k in ['PBody', 'Rif', 'Pmag', 'Head_Cam']}
    # Anschlusspunkte vorher in Posen-Koordinaten bestimmen
    sp = [v.co.copy() for v in parts['slide'].data.vertices]
    lp = [v.co.copy() for v in parts['lens'].data.vertices]
    for key, b in [('frame', 'PBody'), ('light', 'PBody'), ('lens', 'PBody'), ('slide', 'Rif'), ('mag', 'Pmag')]:
        parts[key].data.transform(pose_to_rest(arm, bones[b]))
        parts[key].data.update()
    skin_rigid(parts['frame'], arm, bones['PBody'])
    skin_rigid(parts['light'], arm, bones['PBody'])
    skin_rigid(parts['lens'], arm, bones['PBody'])
    skin_rigid(parts['slide'], arm, bones['Rif'])
    skin_rigid(parts['mag'], arm, bones['Pmag'])
    parts['frame'].name, parts['slide'].name, parts['mag'].name = 'G17_Frame', 'G17_Slide', 'G17_Mag'
    parts['light'].name, parts['lens'].name = 'G17_Olight', 'G17_OlightLens'
    for o in xd.values():
        bpy.data.objects.remove(o, do_unlink=True)

    # Anschlusspunkte: Muendung, Auswurffenster, Lampe
    l0, l1 = proj(sp, Lx); u0, u1 = proj(sp, Ux); r0, r1 = proj(sp, Rx)
    rc = (r0 + r1) / 2
    muzzle = Lx * (l1 + 0.002 * lenx) + Ux * (u0 + (u1 - u0) * 0.42) + Rx * rc
    eject = Lx * (l0 + (l1 - l0) * 0.55) + Ux * (u0 + (u1 - u0) * 0.8) + Rx * (r1)
    lc = sum(lp, Vector()) / len(lp)
    ll0, ll1 = proj(lp, Lx)
    lamp = lc + Lx * ((ll1 - lc.dot(Lx)) + 0.001)
    add_socket('Muzzle', arm, bones['PBody'], muzzle, Lx)
    add_socket('Eject', arm, bones['Rif'], eject, Rx + Ux * 0.6)
    add_socket('Lamp', arm, bones['PBody'], lamp, Lx)

    # Clips umbenennen
    ren = {'FPS_Pistol_Idle': 'idle', 'FPS_Pistol_Walk': 'walk', 'FPS_Pistol_Fire': 'fire',
           'FPS_Pistol_Reload_easy': 'reload', 'FPS_Pistol_Reload_full': 'reload_empty'}
    for a in bpy.data.actions:
        for k, v in ren.items():
            if a.name.endswith(k):
                a.name = v
    scale_images(4096)
    check_render(arm, 'g17', 'idle', 10)
    export_glb(f'{OUT}/vm_g17.glb')


def build_ak():
    reset()
    objs, acts = imp(f'{DL}/SF_AK74M_FPS/scene.gltf')
    arm = [o for o in objs if o.type == 'ARMATURE'][0]
    arm.name = 'VM_AK_Rig'
    set_action(arm, [a for a in acts if a.name.endswith('AK_Idle')][0], 0)
    body = None
    for o in objs:
        if o.type == 'MESH':
            m = o.material_slots[0].material
            if m.name.startswith('arms'):
                m.name = 'VM_Arms'
                o.name = 'VM_Arms'
            elif dominant_group(o) and clean_name(dominant_group(o)) == 'PBody':
                body = o
                o.name = 'AK_Body'
            else:
                o.name = 'AK_Mag'
    pts = world_points(body)
    import numpy as np
    c = sum(pts, Vector()) / len(pts)
    P = np.array([[p.x, p.y, p.z] for p in pts]) - np.array(c)
    w, v = np.linalg.eigh(P.T @ P)
    L = Vector(v[:, 2].tolist()).normalized()
    # Muendung: das Ende, das weiter von der Kamera (Ursprung) weg liegt
    l0, l1 = proj(pts, L)
    if abs(l0) > abs(l1):
        L = -L
        l0, l1 = -l1, -l0
    up = Vector((0, 0, 1))
    U = (up - L * up.dot(L)).normalized()
    R = L.cross(U).normalized()
    tip = [p for p in pts if p.dot(L) > l1 - (l1 - l0) * 0.01]
    muzzle = sum(tip, Vector()) / len(tip) + L * 0.3
    u0, u1 = proj(pts, U)
    r0, r1 = proj(pts, R)
    eject = L * (l0 + (l1 - l0) * 0.42) + U * (u0 + (u1 - u0) * 0.78) + R * (sum(p.dot(R) for p in pts) / len(pts) + (r1 - r0) * 0.12)
    pb = find_bone(arm, 'PBody')
    add_socket('Muzzle', arm, pb, muzzle, L)
    add_socket('Eject', arm, pb, eject, R + U * 0.5)
    ren = {'AK_Idle': 'idle', 'AK_Draw': 'draw', 'AK_Walk': 'walk', 'AK_Run': 'run', 'AK_Shot': 'fire',
           'AK_Reload_var2': 'reload_var2', 'AK_Reload_full': 'reload_empty', 'AK_Reload': 'reload'}
    for a in bpy.data.actions:
        for k, v in ren.items():
            if a.name.split('|')[-1] == k:
                a.name = v
    check_render(arm, 'ak74m', 'idle', 10)
    export_glb(f'{OUT}/vm_ak74m.glb')


def check_render(arm, tag, clip, frame):
    """Kontrollbild aus Sicht des Kamera-Knochens (nur fuer die Pruefung, nicht fuers Spiel)."""
    sc = bpy.context.scene
    act = bpy.data.actions.get(clip)
    if act:
        if arm.animation_data is None:
            arm.animation_data_create()
        arm.animation_data.action = act
        try:
            if act.slots:
                arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
    sc.frame_set(frame)
    hb = find_bone(arm, 'Head_Cam')
    pbn = arm.pose.bones[hb]
    m = arm.matrix_world @ pbn.matrix
    cam = bpy.data.objects.new('ChkCam', bpy.data.cameras.new('ChkCam'))
    sc.collection.objects.link(cam)
    cam.data.lens_unit = 'FOV'
    cam.data.angle = math.radians(70)
    cam.data.clip_start = 0.01
    cam.data.clip_end = 100
    loc = m.to_translation()
    m3 = m.to_3x3().normalized()
    fwd, up = (m3 @ Vector((0, 0, 1))).normalized(), (m3 @ Vector((0, 1, 0))).normalized()
    zc = -fwd; xc = up.cross(zc).normalized(); yc = zc.cross(xc)
    rot = Matrix((xc, yc, zc)).transposed().to_quaternion()
    cam.location = loc
    cam.rotation_mode = 'QUATERNION'
    cam.rotation_quaternion = rot
    print('CAM', loc, 'fwd', fwd, 'up', up)
    sc.camera = cam
    world = bpy.data.worlds.new('W'); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.5, 0.55, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(40), math.radians(20), math.radians(30))
    sc.collection.objects.link(sun)
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    os.makedirs(SHOTS, exist_ok=True)
    sc.render.filepath = f'{SHOTS}/vm_{tag}.png'
    bpy.ops.render.render(write_still=True)
    # Seitenansicht
    mn, mx = world_bounds([o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm and 'Arms' not in o.name])
    ctr = (mn + mx) / 2
    side = xc * (1.0 if tag == 'ak74m' else 0.45)
    cam.location = ctr + side + up * 0.05
    d = (ctr - cam.location).normalized()
    zc2 = -d; xc2 = up.cross(zc2).normalized(); yc2 = zc2.cross(xc2)
    cam.rotation_quaternion = Matrix((xc2, yc2, zc2)).transposed().to_quaternion()
    sc.render.filepath = f'{SHOTS}/vm_{tag}_side.png'
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)
    if arm.animation_data:
        arm.animation_data.action = None
    sc.frame_set(0)


which = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['g17', 'ak']
if 'g17' in which:
    build_g17()
if 'ak' in which:
    build_ak()
