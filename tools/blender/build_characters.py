"""Gegner (FSB Operator, jeandiz, CC-BY) und Spielerkoerper (S.W.A.T. Operator, jeandiz, CC-BY) aufbereiten.

- Waffe der Figur entfernen, lose Teile (Taschen, Abzeichen) fest an den naechsten Knochen haengen
- alle Teile zu einem Objekt zusammenfassen (weniger Zeichenaufrufe)
- Bewegungen aus der Quaternius Universal Animation Library 1 + 2 (CC0) uebertragen
- Texturen auf hoechstens 2048 px, Export als GLB mit WebP
Aufruf: blender -b -P build_characters.py -- enemy|player
"""
import bpy, sys, math
sys.path.insert(0, 'G:/Unredacted/tools/blender')
from common import *
from mathutils import Vector, Matrix, Quaternion

UAL1 = f'{DL}/Quaternius_UAL1/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb'
UAL2 = f'{DL}/Quaternius_UAL2/Universal Animation Library 2 [Standard]/Unreal-Godot/UAL2_Standard.glb'

# Ziel (Mixamo) -> (UAL1, UAL2), Richtungs-Kind (Ziel, UAL1, UAL2); None = eigene Knochenachse
CHAIN = [
    ('Hips', 'DEF-hips', 'pelvis', 'Spine', 'DEF-spine.001', 'spine_01'),
    ('Spine', 'DEF-spine.001', 'spine_01', 'Spine1', 'DEF-spine.002', 'spine_02'),
    ('Spine1', 'DEF-spine.002', 'spine_02', 'Spine2', 'DEF-spine.003', 'spine_03'),
    ('Spine2', 'DEF-spine.003', 'spine_03', 'Neck', 'DEF-neck', 'neck_01'),
    ('Neck', 'DEF-neck', 'neck_01', 'Head', 'DEF-head', 'Head'),
    ('Head', 'DEF-head', 'Head', None, None, None),
]
for S, s1, s2 in (('Left', 'L', 'l'), ('Right', 'R', 'r')):
    CHAIN += [
        (f'{S}Shoulder', f'DEF-shoulder.{s1}', f'clavicle_{s2}', f'{S}Arm', f'DEF-upper_arm.{s1}', f'upperarm_{s2}'),
        (f'{S}Arm', f'DEF-upper_arm.{s1}', f'upperarm_{s2}', f'{S}ForeArm', f'DEF-forearm.{s1}', f'lowerarm_{s2}'),
        (f'{S}ForeArm', f'DEF-forearm.{s1}', f'lowerarm_{s2}', f'{S}Hand', f'DEF-hand.{s1}', f'hand_{s2}'),
        (f'{S}Hand', f'DEF-hand.{s1}', f'hand_{s2}', f'{S}HandMiddle1', f'DEF-f_middle.01.{s1}', f'middle_01_{s2}'),
        (f'{S}UpLeg', f'DEF-thigh.{s1}', f'thigh_{s2}', f'{S}Leg', f'DEF-shin.{s1}', f'calf_{s2}'),
        (f'{S}Leg', f'DEF-shin.{s1}', f'calf_{s2}', f'{S}Foot', f'DEF-foot.{s1}', f'foot_{s2}'),
        (f'{S}Foot', f'DEF-foot.{s1}', f'foot_{s2}', f'{S}ToeBase', f'DEF-toe.{s1}', f'ball_{s2}'),
        (f'{S}ToeBase', f'DEF-toe.{s1}', f'ball_{s2}', None, None, None),
    ]
    for fin, f1, f2 in (('Index', 'f_index', 'index'), ('Middle', 'f_middle', 'middle'), ('Ring', 'f_ring', 'ring'), ('Pinky', 'f_pinky', 'pinky'), ('Thumb', 'thumb', 'thumb')):
        for i in (1, 2, 3):
            nxt = (f'{S}Hand{fin}{i + 1}', f'DEF-{f1}.0{i + 1}.{s1}' if i < 3 else None, f'{f2}_0{i + 1}_{s2}') if i < 3 else (None, None, None)
            CHAIN.append((f'{S}Hand{fin}{i}', f'DEF-{f1}.0{i}.{s1}', f'{f2}_0{i}_{s2}') + nxt)

# Seitenachse (links -> rechts) fuer Becken/Wirbelsaeule, damit die Drehung um die Laengsachse stimmt
SIDE = {'Hips': ('LeftUpLeg', 'RightUpLeg', 'DEF-thigh.L', 'DEF-thigh.R', 'thigh_l', 'thigh_r'),
        'Spine2': ('LeftArm', 'RightArm', 'DEF-upper_arm.L', 'DEF-upper_arm.R', 'upperarm_l', 'upperarm_r'),
        'LeftHand': ('LeftHandIndex1', 'LeftHandPinky1', 'DEF-f_index.01.L', 'DEF-f_pinky.01.L', 'index_01_l', 'pinky_01_l'),
        'RightHand': ('RightHandIndex1', 'RightHandPinky1', 'DEF-f_index.01.R', 'DEF-f_pinky.01.R', 'index_01_r', 'pinky_01_r')}

ENEMY_CLIPS = [
    (1, 'Idle_Loop', 'idle'), (1, 'Pistol_Idle_Loop', 'pistol_idle'), (1, 'Pistol_Aim_Neutral', 'aim'),
    (1, 'Pistol_Aim_Up', 'aim_up'), (1, 'Pistol_Aim_Down', 'aim_down'), (1, 'Pistol_Shoot', 'shoot'),
    (1, 'Pistol_Reload', 'reload'), (1, 'Walk_Loop', 'walk'), (1, 'Jog_Fwd_Loop', 'jog'), (1, 'Sprint_Loop', 'sprint'),
    (1, 'Crouch_Idle_Loop', 'crouch_idle'), (1, 'Crouch_Fwd_Loop', 'crouch_walk'), (1, 'Hit_Chest', 'hit_chest'),
    (1, 'Hit_Head', 'hit_head'), (1, 'Death01', 'death'), (1, 'Roll', 'roll'),
    (2, 'Hit_Knockback', 'knockback'), (2, 'OverhandThrow', 'throw'), (2, 'LayToIdle', 'getup'),
]
PLAYER_CLIPS = [
    (1, 'Idle_Loop', 'idle'), (1, 'Walk_Loop', 'walk'), (1, 'Jog_Fwd_Loop', 'jog'), (1, 'Sprint_Loop', 'sprint'),
    (1, 'Crouch_Idle_Loop', 'crouch_idle'), (1, 'Crouch_Fwd_Loop', 'crouch_walk'),
    (1, 'Jump_Start', 'jump_start'), (1, 'Jump_Loop', 'jump_loop'), (1, 'Jump_Land', 'jump_land'),
    (2, 'Slide_Start', 'slide_start'), (2, 'Slide_Loop', 'slide_loop'), (2, 'Slide_Exit', 'slide_exit'),
    (2, 'ClimbUp_1m_RM', 'vault'), (2, 'NinjaJump_Land', 'land_hard'),
]
INPLACE = ('vault',)

CONF = {
    # Gegner: schwarz gekleidete Einsatzkraefte (OPFOR), Spieler: Tarnfleck passend zu den olivfarbenen Ego-Armen
    'enemy': dict(src='SF_SWAT_Operator', out='enemy_operator.glb', clips=ENEMY_CLIPS,
                  drop_mats=('patch',), drop_parents=('part_2_low_101', 'Circle_102', 'Plane_103')),
    'player': dict(src='SF_FSB_Operator', out='player_body.glb', clips=PLAYER_CLIPS,
                   drop_mats=('Krinkov', 'Null.001', 'fsb_patch'), drop_parents=('Magazine_97', 'Gun_99', 'Stock_98')),
    # Team B im Mehrspieler: Tarnfleck-Operator mit den Gegner-Bewegungen
    'opfor': dict(src='SF_FSB_Operator', out='opfor_operator.glb', clips=ENEMY_CLIPS,
                  drop_mats=('Krinkov', 'Null.001', 'fsb_patch'), drop_parents=('Magazine_97', 'Gun_99', 'Stock_98')),
}


def q_of(m):
    return m.to_3x3().normalized().to_quaternion()


def align2(d_from, s_from, d_to, s_to):
    """Drehung, die Hauptrichtung d_from auf d_to bringt und die Nebenrichtung s_from moeglichst auf s_to."""
    q1 = d_from.rotation_difference(d_to)
    if s_from is None:
        return q1
    s1 = q1 @ s_from
    a = (s1 - d_to * s1.dot(d_to)).normalized()
    b = (s_to - d_to * s_to.dot(d_to)).normalized()
    if a.length < 1e-6 or b.length < 1e-6:
        return q1
    ang = math.atan2(a.cross(b).dot(d_to), a.dot(b))
    return Quaternion(d_to, ang) @ q1


def bone_map(arm):
    return {clean_name(b.name): b.name for b in arm.data.bones}


def head_w(arm, bname):
    return arm.matrix_world @ arm.data.bones[bname].head_local


def phead_w(arm, bname):
    return arm.matrix_world @ arm.pose.bones[bname].head


def retarget(tgt, sources, clips):
    sc = bpy.context.scene
    TB = bone_map(tgt)
    tq_obj = q_of(tgt.matrix_world)
    rows = [r for r in CHAIN if r[0] in TB]
    order = [b.name for b in tgt.data.bones]          # Eltern vor Kindern
    mapped = {TB[r[0]]: r for r in rows}
    # Bezug je Quelle vorbereiten
    prep = {}
    for idx, src in sources.items():
        SB = {b.name: b.name for b in src.data.bones}
        # Blickrichtung der Quelle auf die des Ziels drehen (Seitenachse links->rechts in der Ebene)
        def flat(v):
            v = Vector((v.x, v.y, 0))
            return v.normalized()
        th = ('DEF-thigh.L', 'DEF-thigh.R') if idx == 1 else ('thigh_l', 'thigh_r')
        side_s = flat(head_w(src, SB[th[1]]) - head_w(src, SB[th[0]]))
        side_t = flat(head_w(tgt, TB['RightUpLeg']) - head_w(tgt, TB['LeftUpLeg']))
        Z = Vector((0, 0, 1))
        G = align2(Z, side_s, Z, side_t)
        info = {}
        for r in rows:
            tb = TB[r[0]]
            sbn = r[idx]
            if sbn not in SB:
                continue
            sb = SB[sbn]
            t_rest_w = q_of(tgt.matrix_world @ tgt.data.bones[tb].matrix_local)
            s_rest_w = q_of(src.matrix_world @ src.data.bones[sb].matrix_local)
            # Hauptrichtungen
            tc, sc_ = r[3], r[3 + idx]
            if tc and tc in TB and sc_ and sc_ in SB:
                d_t = (head_w(tgt, TB[tc]) - head_w(tgt, tb)).normalized()
                d_s = (head_w(src, SB[sc_]) - head_w(src, sb)).normalized()
            else:
                d_t = (t_rest_w @ Vector((0, 1, 0))).normalized()
                d_s = (s_rest_w @ Vector((0, 1, 0))).normalized()
            s_t = s_s = None
            if r[0] in SIDE:
                sd = SIDE[r[0]]
                if sd[0] in TB and sd[1] in TB and sd[2 * idx] in SB and sd[2 * idx + 1] in SB:
                    s_t = (head_w(tgt, TB[sd[1]]) - head_w(tgt, TB[sd[0]])).normalized()
                    s_s = (head_w(src, SB[sd[2 * idx + 1]]) - head_w(src, SB[sd[2 * idx]])).normalized()
            ref = align2(d_t, s_t, G @ d_s, (G @ s_s) if s_s is not None else None) @ t_rest_w
            info[tb] = (sb, s_rest_w, ref)
        # Massstab ueber Beinlaenge
        def leg(a, th, sh, ft):
            return (head_w(a, sh) - head_w(a, th)).length + (head_w(a, ft) - head_w(a, sh)).length
        lt = leg(tgt, TB['LeftUpLeg'], TB['LeftLeg'], TB['LeftFoot'])
        ls = leg(src, SB['DEF-thigh.L' if idx == 1 else 'thigh_l'], SB['DEF-shin.L' if idx == 1 else 'calf_l'], SB['DEF-foot.L' if idx == 1 else 'foot_l'])
        hip_s = SB['DEF-hips' if idx == 1 else 'pelvis']
        prep[idx] = dict(info=info, k=lt / ls, hip_s=hip_s, hip_rest=head_w(src, hip_s), G=G)
    hips_t = TB['Hips']
    hips_rest_w = head_w(tgt, hips_t)
    for pb in tgt.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    if tgt.animation_data is None:
        tgt.animation_data_create()
    report = {}
    for idx, cname, name in clips:
        src = sources[idx]
        P = prep[idx]
        act = bpy.data.actions.get(src['acts'].get(cname, ''))
        if act is None:
            print('MISSING CLIP', cname)
            continue
        src.animation_data.action = act
        try:
            if act.slots:
                src.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
        new = bpy.data.actions.new(name)
        new.use_fake_user = True
        tgt.animation_data.action = new
        travel = None
        if name in INPLACE:
            sc.frame_set(f0); a0 = phead_w(src, P['hip_s'])
            sc.frame_set(f1); a1 = phead_w(src, P['hip_s'])
            travel = a1 - a0
            travel.z = 0
        last = {}
        for f in range(f0, f1 + 1):
            sc.frame_set(f)
            pose_arm = {}
            for bn in order:
                bone = tgt.data.bones[bn]
                rest_b = bone.matrix_local
                par = bone.parent
                if bn in P['info']:
                    sb, s_rest_w, ref = P['info'][bn]
                    s_pose_w = q_of(src.matrix_world @ src.pose.bones[sb].matrix)
                    G = P['G']
                    want_w = (G @ (s_pose_w @ s_rest_w.inverted()) @ G.inverted()) @ ref
                    q_arm = tq_obj.inverted() @ want_w
                    if par is not None:
                        pos = (pose_arm[par.name] @ par.matrix_local.inverted() @ rest_b).to_translation()
                    else:
                        pos = rest_b.to_translation()
                    if bn == hips_t:
                        disp = phead_w(src, P['hip_s']) - P['hip_rest']
                        if travel is not None:
                            disp = disp - travel * ((f - f0) / max(1, f1 - f0))
                        disp = P['G'] @ (disp * P['k'])
                        pos = tgt.matrix_world.inverted() @ (hips_rest_w + disp)
                    m = Matrix.Translation(pos) @ q_arm.to_matrix().to_4x4()
                else:
                    if par is not None:
                        m = pose_arm[par.name] @ par.matrix_local.inverted() @ rest_b
                    else:
                        m = rest_b.copy()
                pose_arm[bn] = m
                # lokale Basis
                if par is not None:
                    basis = (par.matrix_local.inverted() @ rest_b).inverted() @ pose_arm[par.name].inverted() @ m
                else:
                    basis = rest_b.inverted() @ m
                pb = tgt.pose.bones[bn]
                q = basis.to_quaternion()
                if bn in last and last[bn].dot(q) < 0:
                    q = -q
                last[bn] = q
                if bn in P['info'] or bn == hips_t:
                    pb.rotation_quaternion = q
                    pb.keyframe_insert('rotation_quaternion', frame=f - f0)
                if bn == hips_t:
                    pb.location = basis.to_translation()
                    pb.keyframe_insert('location', frame=f - f0)
        report[name] = round((f1 - f0) / sc.render.fps, 2)
        tgt.animation_data.action = None
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    sc.frame_set(0)
    return report


def load_src(path, tag):
    objs, acts = imp(path)
    arm = [o for o in objs if o.type == 'ARMATURE'][0]
    arm.name = tag
    arm['acts'] = {a.name.split('.')[0]: a.name for a in acts}
    for o in objs:
        if o.type == 'MESH':
            o.hide_render = True
    if arm.animation_data is None:
        arm.animation_data_create()
    return arm, objs, acts


def nearest_bone(arm, p, names):
    best, bd = None, 1e9
    for n in names:
        h = head_w(arm, n)
        d = (h - p).length
        if d < bd:
            best, bd = n, d
    return best


def nearest_bone_pose(arm, p, names):
    best, bd = None, 1e9
    for n in names:
        d = (phead_w(arm, n) - p).length
        if d < bd:
            best, bd = n, d
    return best


def build(kind):
    c = CONF[kind]
    reset()
    objs, acts = imp(f'{DL}/{c["src"]}/scene.gltf')
    for a in acts:
        bpy.data.actions.remove(a)
    tgt = [o for o in objs if o.type == 'ARMATURE'][0]
    tgt.name = 'Body_Rig'
    if tgt.animation_data:
        tgt.animation_data.action = None
    bpy.context.view_layer.update()
    TB = bone_map(tgt)
    # Waffe weg, lose Teile an Knochen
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
    # Zusammenfassen
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = 'Body'
    for m in body.modifiers:
        if m.type == 'ARMATURE':
            m.object = tgt
    # Quellen
    s1, o1, a1 = load_src(UAL1, 'UAL1')
    s2, o2, a2 = load_src(UAL2, 'UAL2')
    rep = retarget(tgt, {1: s1, 2: s2}, c['clips'])
    print('CLIPS', rep)
    for o in o1 + o2:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in a1 + a2:
        if a.name in bpy.data.actions:
            bpy.data.actions.remove(a)
    scale_images(2048)
    # nur Rig + Koerper exportieren
    keep = [tgt, body]
    p = tgt.parent
    while p is not None:
        keep.append(p); p = p.parent
    export_glb(f'{OUT}/{c["out"]}', keep)
    check(tgt, body, kind)


def check(tgt, body, kind):
    """Kontrollbild: einige Clips nebeneinander (nur zur Pruefung)."""
    sc = bpy.context.scene
    names = ['idle', 'walk', 'sprint', 'crouch_walk', 'aim', 'death'] if kind != 'player' else ['idle', 'walk', 'sprint', 'crouch_walk', 'slide_loop', 'vault']
    import os
    os.makedirs(SHOTS, exist_ok=True)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    hp = head_w(tgt, bone_map(tgt)['Hips'])
    cam.location = hp + Vector((2.0, -2.8, 0.4))
    d = (hp - cam.location).normalized()
    zc = -d; xc = Vector((0, 0, 1)).cross(zc).normalized(); yc = zc.cross(xc)
    cam.rotation_mode = 'QUATERNION'
    cam.rotation_quaternion = Matrix((xc, yc, zc)).transposed().to_quaternion()
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy = 4; sun.rotation_euler = (0.7, 0.2, 0.5)
    sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.45, 0.45, 0.5, 1)
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 480, 480
    for n in names:
        a = bpy.data.actions.get(n)
        if not a:
            continue
        tgt.animation_data.action = a
        try:
            if a.slots:
                tgt.animation_data.action_slot = a.slots[0]
        except Exception:
            pass
        sc.frame_set(int(a.frame_range[1] * 0.4))
        sc.render.filepath = f'{SHOTS}/chr_{kind}_{n}.png'
        bpy.ops.render.render(write_still=True)


if '--checkonly' in sys.argv:
    pass
kinds = [] if "check_glb" in " ".join(sys.argv) else sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['enemy', 'player']
for k in kinds:
    build(k)
