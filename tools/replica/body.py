"""The base character: imports the Quaternius CC0 Superhero male with buzzed hair and eyebrows.

Also holds the small rig and mesh helpers the suit and machinery share.
Blender space: z up, metres, the character faces -Y, +X is his left, rest pose is a T-pose.
"""
import math
import os

import bmesh
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'assets-src', 'quaternius')
BODY_FILE = os.path.join(SRC, 'base-characters', 'Superhero_Male_FullBody.gltf')
HAIR_FILE = os.path.join(SRC, 'hair', 'Hair_Buzzed.gltf')
BROWS_FILE = os.path.join(SRC, 'hair', 'Eyebrows_Regular.gltf')

HAIR_BROWN = (0.09, 0.06, 0.045)
TEXTURE_MAX = 1024


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _drop_strays():
    # every Quaternius file carries a stray 'Icosphere' bone-shape object
    for o in list(bpy.data.objects):
        if o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o)


def _flat_material(mat, colour=None, image=None, rough=0.6):
    """Rebuild a material as plain base colour (texture or flat), which is all the game's toon shader reads."""
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = 0.0
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    if image is not None:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    else:
        b.inputs['Base Color'].default_value = (*colour, 1)


def _strip_extras(ob):
    """Drop vertex colours and the second UV map: nothing in the game uses them."""
    me = ob.data
    for a in [a for a in me.color_attributes]:
        me.color_attributes.remove(a)
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(me.uv_layers[-1])


def _import(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return set(bpy.data.objects) - before


def load():
    """Returns (rig, body, eyes, hair, brows). The body is still whole: the suit is cut from it."""
    reset_scene()
    _import(BODY_FILE)
    rig = bpy.data.objects['Armature']
    body = bpy.data.objects['SuperHero_Male']
    eyes = bpy.data.objects['Eyes']
    # the body file has its own copy of the regular eyebrows; the separate file is the one we keep
    bpy.data.objects.remove(bpy.data.objects['Eyebrows'])
    extra = {}
    for key, path in (('hair', HAIR_FILE), ('brows', BROWS_FILE)):
        new = _import(path)
        for o in new:
            if o.type == 'MESH' and not o.name.startswith('Icosphere'):
                o.parent = rig
                for m in o.modifiers:
                    if m.type == 'ARMATURE':
                        m.object = rig
                extra[key] = o
        for o in new:
            if o.type == 'ARMATURE':
                bpy.data.objects.remove(o)
    _drop_strays()
    hair, brows = extra['hair'], extra['brows']

    # materials: keep the body's own names, plain colour only
    images = {os.path.basename(i.filepath): i for i in bpy.data.images}
    skin = images['T_Superhero_Male_Dark.png']
    if max(skin.size) > TEXTURE_MAX:
        skin.scale(TEXTURE_MAX, TEXTURE_MAX)
    mats = {}
    for m in list(bpy.data.materials):
        base = m.name.split('.')[0]
        if base in mats:
            continue
        m.name = base
        mats[base] = m
    _flat_material(mats['MI_Superhero_Male'], image=skin, rough=0.55)
    _flat_material(mats['MI_Eyes'], image=images['T_Eye_Brown.png'], rough=0.25)
    _flat_material(mats['MI_Hair_1'], colour=HAIR_BROWN, rough=0.7)
    for o in (body, eyes, hair, brows):
        base = o.data.materials[0].name.split('.')[0]
        o.data.materials[0] = mats[base]
        _strip_extras(o)
    hair.name = hair.data.name = 'hair'
    brows.name = brows.data.name = 'brows'
    bpy.context.view_layer.update()
    return rig, body, eyes, hair, brows


# ---------------------------------------------------------------- rig and mesh helpers
def wmap(ob):
    """Per vertex: {bone name: weight}."""
    names = {g.index: g.name for g in ob.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups} for v in ob.data.vertices]


def pts(ob, W, bones, thr=0.5, test=None):
    """Rest positions of the vertices mostly weighted to `bones`."""
    out = []
    for i, v in enumerate(ob.data.vertices):
        w = sum(W[i].get(b, 0) for b in bones)
        if w >= thr and (test is None or test(v.co)):
            out.append(v.co.copy())
    return out


def bone_ends(rig, name):
    b = rig.data.bones[name]
    return rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local


def bone_point(rig, name, t):
    a, b = bone_ends(rig, name)
    return a.lerp(b, t)


def to_bone(ob, rig, bone):
    """Parent a rigid part to one bone, keeping it where it is."""
    bpy.context.view_layer.update()
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = mw
    bpy.context.view_layer.update()
    return ob


def delete_verts(ob, rig_test):
    """Delete the vertices for which rig_test({bone: weight}, co) is true."""
    W = wmap(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    kill = [v for v in bm.verts if rig_test(W[v.index], v.co)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()


def weld(ob, dist=1e-5):
    """Join the vertices the file keeps split along texture seams, so the surface is one skin."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(ob.data)
    bm.free()


def head_weight(w):
    return w.get('Head', 0) + 0.5 * w.get('neck_01', 0)


def limit_weights(ob, most=4):
    """glTF carries four bone weights per vertex: keep the strongest and renormalise."""
    for v in ob.data.vertices:
        gs = sorted(((g.group, g.weight) for g in v.groups), key=lambda g: (-g[1], g[0]))
        keep = [g for g in gs[:most] if g[1] > 1e-4] or gs[:1]
        total = sum(w for _, w in keep) or 1.0
        for gi, _ in gs:
            ob.vertex_groups[gi].remove([v.index])
        for gi, w in keep:
            ob.vertex_groups[gi].add([v.index], w / total, 'REPLACE')


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def bake(ob, tris=None, sharp=40.0, beauty=False):
    """Apply every modifier except the armature (glTF can't carry them), then thin to `tris` triangles.

    `beauty` triangulates by shape. Use it after a boolean, whose cut faces come back with a different
    starting corner from run to run, which would otherwise change how they are split.
    """
    for m in ob.modifiers:
        if m.type == 'ARMATURE':
            m.show_viewport = False
    for _ in range(2):
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        old = ob.data
        me.name = ob.name
        ob.data = me
        if old.users == 0:
            bpy.data.meshes.remove(old)
        for m in [m for m in ob.modifiers if m.type != 'ARMATURE']:
            ob.modifiers.remove(m)
        n = tri_count(me)
        if not tris or n <= tris:
            break
        d = ob.modifiers.new('thin', 'DECIMATE')
        d.ratio = tris / n
        tris = None
    for m in ob.modifiers:
        if m.type == 'ARMATURE':
            m.show_viewport = True
    me = ob.data
    if beauty:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
        bm.to_mesh(me)
        bm.free()
    for p in me.polygons:
        p.use_smooth = True
    if sharp is not None:
        me.set_sharp_from_angle(angle=math.radians(sharp))
    return ob


def join(obs, name):
    """Merge objects (already in world space) into one, named `name`."""
    obs = [o for o in obs if o is not None]
    bpy.context.view_layer.update()
    for o in obs:
        o.data.transform(o.matrix_world)
        o.matrix_world.identity()
    first = obs[0]
    if len(obs) > 1:
        with bpy.context.temp_override(active_object=first, object=first, selected_objects=obs,
                                       selected_editable_objects=obs):
            bpy.ops.object.join()
    first.name = first.data.name = name
    bpy.context.view_layer.update()
    return first
