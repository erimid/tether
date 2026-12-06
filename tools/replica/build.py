"""Builds the replica's model: Corin in the mech suit, with the arc cutter.

    /opt/bl/bin/python tools/replica/build.py             writes public/models/replica.glb
    /opt/bl/bin/python tools/replica/build.py --preview   also renders check views of that file
                                                          to screenshots/replica/

See README.md in this folder for what the file contains.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
import bmesh  # after bpy: it lives inside it
from mathutils import Matrix, Vector

import body as B
import parts as P
import suit as S

OUT = os.path.join(B.ROOT, 'public', 'models', 'replica.glb')
SHOTS = os.path.join(B.ROOT, 'screenshots', 'replica')
UNDERSUIT_TRIS = 5200
TRI_BUDGET = 40000


def build():
    rig, body, eyes, hair, brows = B.load()
    mats = S.materials()

    shell, plates = S.build_shell(body, mats)
    undersuit = S.build_undersuit(body, mats)
    seams = S.build_seam_lights(undersuit, mats)
    B.bake(undersuit, tris=UNDERSUIT_TRIS, sharp=None)
    B.limit_weights(undersuit)
    B.limit_weights(seams)
    breastplate, chest_slit = S.build_breastplate(body, rig, mats)
    helmet, visor, hc, hx = S.build_helmet(body, rig, mats)
    boots = S.build_boots(body, rig, mats)

    kit = P.Kit(rig, mats)
    kit.add(breastplate, 'spine_03', 'breastplate')
    kit.add(chest_slit, 'spine_03', 'relic_chest')
    kit.add(helmet, 'Head', 'helmet')
    kit.add(visor, 'Head', 'visor')
    for ob, bone in boots:
        kit.add(ob, bone, ob.name)
    P.build_joints(kit, rig)
    P.build_torso(kit, body)
    P.build_helmet_hardware(kit, hc, hx)
    kit.finish()
    P.build_arc_cutter(rig, mats)

    # the skin: only the head and neck stay (the undersuit replaces the rest), with the eyes
    B.delete_verts(body, lambda w, co: B.head_weight(w) <= 0.45)
    body = B.join([body, eyes], 'body')
    B.limit_weights(body)

    # only the skin and eyes are textured: nothing else needs texture coordinates
    for o in bpy.data.objects:
        if o.type == 'MESH' and o is not body:
            while o.data.uv_layers:
                o.data.uv_layers.remove(o.data.uv_layers[0])

    # triangulate here, and put vertices and triangles in a fixed order, so the same input always gives
    # the same file (Blender's boolean and n-gon triangulation return theirs in any order)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='FIXED', ngon_method='EAR_CLIP')
            bm.verts.index_update()
            order = sorted(bm.verts, key=lambda v: (round(v.co.x, 6), round(v.co.y, 6), round(v.co.z, 6), v.index))
            for i, v in enumerate(order):
                v.index = i
            bm.verts.sort()
            n = len(bm.verts)
            rank = lambda f, n=n: (lambda i: (i[0] * n + i[1]) * n + i[2])(sorted(v.index for v in f.verts))
            bm.faces.sort(key=rank)
            bm.to_mesh(o.data)
            bm.free()

    tris = {o.name: B.tri_count(o.data) for o in bpy.data.objects if o.type == 'MESH'}
    total = sum(tris.values())
    print(f'replica: {plates} plates, {len(tris)} meshes, {total} triangles')
    for k in sorted(tris, key=lambda k: -tris[k])[:12]:
        print(f'  {k}: {tris[k]}')
    if total > TRI_BUDGET:
        raise SystemExit(f'over the triangle budget: {total} > {TRI_BUDGET}')
    return total


def export(path=OUT):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB',
        export_draco_mesh_compression_enable=False,
        export_image_format='WEBP', export_image_quality=85,
        export_animations=False, export_skins=True, export_morph=False,
        export_cameras=False, export_lights=False, export_extras=False,
        export_tangents=False, export_vertex_color='NONE',
        export_apply=False, export_yup=True,
    )
    print(f'wrote {path}: {os.path.getsize(path) / 1024:.0f} kB')


# ---------------------------------------------------------------- check renders of the exported file
def _aim(rig, bone, world_dir):
    """Rotate a pose bone so it points along world_dir."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    cur = (pb.matrix.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = cur.rotation_difference(Vector(world_dir).normalized())
    new = q.to_matrix().to_4x4() @ pb.matrix.to_3x3().to_4x4()
    new.translation = pb.matrix.to_translation()
    pb.matrix = new
    bpy.context.view_layer.update()


def _turn(rig, bone, axis, deg):
    """Rotate a pose bone about a world axis through its head."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    new = Matrix.Rotation(math.radians(deg), 4, Vector(axis)) @ pb.matrix.to_3x3().to_4x4()
    new.translation = pb.matrix.to_translation()
    pb.matrix = new
    bpy.context.view_layer.update()


def pose_ready(rig):
    """The concept sheet's ready stance, so the check views compare like for like."""
    A = lambda n, d: _aim(rig, n, d)
    T = lambda n, ax, deg: _turn(rig, n, ax, deg)
    T('spine_01', (1, 0, 0), 5)
    T('spine_02', (0, 0, 1), -8)
    T('neck_01', (0, 0, 1), 6)
    A('thigh_l', (0.14, -0.45, -0.88)); A('calf_l', (0.06, 0.12, -0.99))
    A('thigh_r', (-0.16, 0.18, -0.97)); A('calf_r', (-0.04, 0.6, -0.8))
    A('foot_l', (0.1, -0.55, -0.83)); A('foot_r', (-0.15, -0.5, -0.85))
    A('ball_l', (0.12, -1, 0)); A('ball_r', (-0.25, -1, 0))
    A('upperarm_r', (-0.32, 0.02, -0.95)); A('lowerarm_r', (-0.12, -0.88, -0.45))
    A('upperarm_l', (0.34, -0.2, -0.92)); A('lowerarm_l', (-0.02, -0.85, -0.45))
    A('hand_r', (-0.05, -0.85, -0.5)); A('hand_l', (0.0, -0.75, -0.3))
    for s, curl in (('r', 80), ('l', 50)):
        bpy.context.view_layer.update()
        a = rig.pose.bones['index_01_' + s].head
        c = rig.pose.bones['pinky_01_' + s].head
        axis = (c - a).normalized()
        if s == 'l':
            axis = -axis
        for f in ('index', 'middle', 'ring', 'pinky'):
            for k in (1, 2, 3):
                T(f'{f}_0{k}_{s}', axis, curl * 0.9)
        T('thumb_02_' + s, axis, curl * 0.4)


def _light(name, loc, energy, color, size, target=(0, 0, 1)):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    ob = B.link(bpy.data.objects.new(name, ld))
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def _camera(loc, target, lens=50, ortho=None):
    cd = bpy.data.cameras.new('cam')
    cd.lens = lens
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    ob = B.link(bpy.data.objects.new('cam', cd))
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = ob


def _render(name, w, h, samples):
    s = bpy.context.scene
    s.render.resolution_x = w
    s.render.resolution_y = h
    s.render.resolution_percentage = 100
    s.cycles.samples = samples
    s.render.filepath = os.path.join(SHOTS, name)
    bpy.ops.render.render(write_still=True)
    print('rendered', s.render.filepath)


def preview(path=OUT, pose=True, tag=''):
    """Load the exported file into an empty scene, pose it and render the check views."""
    s = B.reset_scene()
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = True
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.014, 0.022, 1)
    s.world = w
    bpy.ops.import_scene.gltf(filepath=path)
    rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    # in the file the lights sit at strength 1 for the game to drive; show them lit, as in the concept
    for name, strength in (('light', 22), ('relic', 30)):
        bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = strength
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    if pose:
        pose_ready(rig)
    # keep each piston half aimed at its partner, as the game does every frame
    for o in bpy.data.objects:
        if o.name.startswith('piston_'):
            other = o.name[:-3] + ('rod' if o.name.endswith('cyl') else 'cyl')
            c = o.constraints.new('DAMPED_TRACK')
            c.target = bpy.data.objects[other]
            c.track_axis = 'TRACK_Z'
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    lowest = min((o.evaluated_get(dg).matrix_world @ v.co).z
                 for o in bpy.data.objects if o.type == 'MESH' and o.name in ('undersuit', 'toe_l', 'toe_r', 'boot_l', 'boot_r')
                 for v in o.evaluated_get(dg).data.vertices)
    rig.location.z -= lowest
    # the concept sheet's stage
    bpy.ops.mesh.primitive_plane_add(size=40)
    floor = bpy.context.active_object
    fm = bpy.data.materials.new('floor')
    fm.use_nodes = True
    fb = fm.node_tree.nodes['Principled BSDF']
    fb.inputs['Base Color'].default_value = (0.006, 0.007, 0.009, 1)
    fb.inputs['Roughness'].default_value = 0.85
    floor.data.materials.append(fm)
    _light('key', (-2.4, -2.6, 2.8), 170, (1.0, 0.78, 0.55), 1.6)
    _light('fill', (2.8, -2.0, 1.2), 50, (0.55, 0.6, 1.0), 2.5)
    _light('rim', (1.6, 2.4, 2.6), 520, (0.65, 0.72, 1.0), 1.0)
    _light('rim2', (-2.0, 2.2, 1.6), 220, (0.62, 0.48, 1.0), 1.0)
    _light('face', (-0.8, -2.2, 1.9), 35, (1.0, 0.85, 0.7), 0.6, target=(0, 0, 1.7))
    os.makedirs(SHOTS, exist_ok=True)
    _camera((-1.9, -4.2, 1.25), (0.05, 0, 0.98), lens=58)
    _render(f'{tag}front.png', 733, 1000, 48)
    _camera((2.6, 3.9, 1.5), (0, 0, 1.0), lens=58)
    _render(f'{tag}back.png', 733, 1000, 48)
    _camera((-0.55, -1.25, 1.78), (0.02, 0, 1.66), lens=85)
    _render(f'{tag}visor.png', 800, 800, 64)
    # the game's camera: orthographic, looking down from the game's fixed iso direction
    d = Vector((1, -1, 0.816)).normalized()
    _camera(tuple(Vector((0, 0, 0.95)) + d * 20), (0, 0, 0.95), ortho=2.6)
    _render(f'{tag}iso.png', 240, 240, 48)


if __name__ == '__main__':
    args = sys.argv[1:]
    if '--preview-only' not in args:
        build()
        export()
    if '--preview' in args or '--preview-only' in args:
        preview()
        if '--rest' in args:
            preview(pose=False, tag='rest-')
