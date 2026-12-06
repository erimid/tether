"""The suit's machinery and the arc cutter, ported from the round 3 concept (mechparts.py).

Everything is designed in the rest pose (a T-pose). Each part is rigid and rides exactly one bone.
A piston is two parts: the cylinder rides one bone and the rod rides the next, so the pair
telescopes when the joint between them bends.

Parts are collected in a Kit, which later merges them into one object per bone so the game
draws few meshes. Pistons stay separate: each half has its origin at its anchor and its local
+Z axis (which glTF calls +Y) pointing at its partner's anchor, so the game can keep them aimed.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import body as B

Z = Vector((0, 0, 1))


def _smooth(ob, ngon_flat=True):
    for p in ob.data.polygons:
        p.use_smooth = (len(p.vertices) == 4) if ngon_flat else True
    return ob


def box(loc, size, mat, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.data.transform(Matrix.Diagonal((*size, 1)))
    o.data.materials.append(mat)
    if bevel:
        m = o.modifiers.new('b', 'BEVEL')
        m.width = bevel
        m.segments = 1
        B.bake(o, sharp=None)
        for p in o.data.polygons:
            p.use_smooth = False
    return o


def cyl(loc, r, d, mat, rot=(0, 0, 0), v=12):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d, location=loc, rotation=rot, vertices=v)
    o = bpy.context.active_object
    o.data.materials.append(mat)
    return _smooth(o)


def cyl_along(p, axis, r, d, mat, v=12):
    """A cylinder centred on p with its axis along `axis`."""
    o = cyl(p, r, d, mat, v=v)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Z.rotation_difference(Vector(axis).normalized())
    return o


def cyl_between(a, b, r, mat, v=10):
    return cyl_along((a + b) / 2, b - a, r, (b - a).length, mat, v=v)


def sph(p, r, mat, seg=8, rings=5):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=p, segments=seg, ring_count=rings)
    o = bpy.context.active_object
    o.data.materials.append(mat)
    return _smooth(o, ngon_flat=False)


class Kit:
    """Collects rigid parts by bone, then merges and parents them."""

    def __init__(self, rig, mats):
        self.rig = rig
        self.mats = mats
        self.groups = {}        # (name, bone) -> [objects]
        self.order = []
        self.pistons = []

    def add(self, ob, bone, name=None):
        """Queue a part for `bone`. Parts sharing a name are merged into one object."""
        key = (name or f'mech_{bone}', bone)
        if key not in self.groups:
            self.groups[key] = []
            self.order.append(key)
        self.groups[key].append(ob)
        return ob

    def light(self, ob, bone, name=None):
        return self.add(ob, bone, name or f'light_act_{bone}')

    def piston(self, name, a, b, bone_a, bone_b, r=0.016):
        """Cylinder from a (on bone_a) toward b, rod from b (on bone_b) back into the cylinder."""
        M = self.mats
        d = (b - a)
        L = d.length
        for half, origin, aim, bone in (('cyl', a, d, bone_a), ('rod', b, -d, bone_b)):
            if half == 'cyl':
                body_ = cyl((0, 0, L * 0.29), r, L * 0.58, M['mech'])
            else:
                body_ = cyl((0, 0, L * 0.425), r * 0.55, L * 0.85, M['rod'], v=8)
            ball = sph((0, 0, 0), r * 1.35, M['mech'])
            ob = B.join([body_, ball], f'piston_{name}_{half}')
            q = Z.rotation_difference(aim.normalized())
            ob.matrix_world = Matrix.Translation(origin) @ q.to_matrix().to_4x4()
            B.to_bone(ob, self.rig, bone)
            self.pistons.append(ob)

    def drum(self, p, axis, r, d, bone, lit=True):
        """An actuator drum on a joint: dark body, bright collar, and a light or a steel cap."""
        M = self.mats
        ax = Vector(axis).normalized()
        self.add(cyl_along(p, ax, r, d, M['mech']), bone)
        self.add(cyl_along(p + ax * d * 0.45, ax, r * 0.8, d * 0.2, M['rod']), bone)
        cap = cyl_along(p + ax * d * 0.5, ax, r * 0.55, 0.004, M['light'] if lit else M['rod'])
        if lit:
            self.light(cap, bone)
        else:
            self.add(cap, bone)

    def finish(self):
        """Merge each group into one object and parent it to its bone. Returns the objects."""
        out = []
        for key in self.order:
            name, bone = key
            ob = B.join(self.groups[key], name)
            B.to_bone(ob, self.rig, bone)
            out.append(ob)
        return out + self.pistons


def build_joints(kit, rig):
    """Elbows, knees, ankles and wrists: actuator drums and pistons."""
    P = lambda bone, t: B.bone_point(rig, bone, t)
    back = Vector((0, 1, 0))      # behind the elbow and the calf
    front = Vector((0, -1, 0))
    for sx, s in ((1, 'l'), (-1, 'r')):
        side = Vector((sx, 0, 0))  # the outer side of this limb
        # elbow: in the T-pose it hinges about the vertical axis
        j = P('lowerarm_' + s, 0)
        kit.drum(j + Z * 0.062, Z, 0.03, 0.02, 'lowerarm_' + s)
        kit.drum(j - Z * 0.06, -Z, 0.026, 0.018, 'lowerarm_' + s, lit=False)
        kit.piston('elbow_' + s, P('upperarm_' + s, 0.35) + back * 0.085, P('lowerarm_' + s, 0.4) + back * 0.07,
                   'upperarm_' + s, 'lowerarm_' + s)
        # knee: actuators both sides, twin pistons
        k = P('calf_' + s, 0)
        kit.drum(k + side * 0.085, side, 0.04, 0.024, 'calf_' + s)
        kit.drum(k - side * 0.08, -side, 0.034, 0.02, 'calf_' + s, lit=False)
        for tag, h in (('out', side), ('in', -side)):
            kit.piston(f'knee_{s}_{tag}', P('thigh_' + s, 0.45) + h * 0.1 + front * 0.01, P('calf_' + s, 0.32) + h * 0.078,
                       'thigh_' + s, 'calf_' + s, 0.012)
        # ankle: one piston down the back of the calf
        kit.piston('ankle_' + s, P('calf_' + s, 0.3) + back * 0.085, P('foot_' + s, 0.15) + back * 0.06 + Z * 0.03,
                   'calf_' + s, 'foot_' + s, 0.012)
        # wrist: two small rods along the forearm
        for tag, h in (('front', front), ('back', back)):
            kit.piston(f'wrist_{s}_{tag}', P('lowerarm_' + s, 0.55) + h * 0.058, P('hand_' + s, 0.1) + h * 0.045,
                       'lowerarm_' + s, 'hand_' + s, 0.007)


def build_torso(kit, body):
    """Power core, vertebrae, collar, chest vents, hip and shoulder actuators."""
    M = kit.mats
    UV = np.array([tuple(v.co) for v in body.data.vertices])   # the whole body, before it is trimmed

    def back_y(z, x=0.0, w=0.035):
        m = (abs(UV[:, 0] - x) < w) & (abs(UV[:, 2] - z) < 0.02)
        return float(UV[m, 1].max())

    def front_y(z, x=0.0, w=0.025):
        m = (abs(UV[:, 0] - x) < w) & (abs(UV[:, 2] - z) < 0.02)
        return float(UV[m, 1].min())

    # finned power core on the back, with the relic's slit and two exhaust ports
    by = back_y(1.33)
    kit.add(box((0, by + 0.06, 1.33), (0.2, 0.075, 0.25), M['accent'], bevel=0.008), 'spine_03')
    for i in range(6):
        z = 1.24 + i * 0.035
        for sx in (1, -1):
            kit.add(box((sx * 0.058, by + 0.105, z), (0.07, 0.025, 0.008), M['mech']), 'spine_03')
    kit.add(box((0, by + 0.1, 1.33), (0.014, 0.02, 0.2), M['relic']), 'spine_03', 'relic_core')
    for sx in (1, -1):
        kit.add(cyl((sx * 0.065, by + 0.055, 1.19), 0.022, 0.05, M['mech']), 'spine_03')
        kit.light(cyl((sx * 0.065, by + 0.055, 1.163), 0.016, 0.006, M['light']), 'spine_03')
        # conduits from the core over the shoulders
        kit.add(cyl_between(Vector((sx * 0.09, by + 0.04, 1.44)), Vector((sx * 0.13, 0.0, 1.535)), 0.01, M['mech'], v=8),
                'spine_03')
    # vertebra segments down the lower back
    z = 1.17
    while z > 0.98:
        bone = 'spine_02' if z > 1.178 else ('spine_01' if z > 1.07 else 'pelvis')
        kit.add(box((0, back_y(z) + 0.014, z), (0.05, 0.026, 0.026), M['mech']), bone)
        z -= 0.042
    # collar ring
    bpy.ops.mesh.primitive_torus_add(major_radius=0.088, minor_radius=0.016, location=(0, 0.01, 1.505),
                                     major_segments=20, minor_segments=6)
    col = bpy.context.active_object
    col.scale = (1.0, 1.12, 1.0)
    col.data.materials.append(M['mech'])
    kit.add(_smooth(col, ngon_flat=False), 'spine_03')
    # chest vents
    for sx in (1, -1):
        for i in range(4):
            x = sx * (0.075 + i * 0.017)
            kit.add(box((x, front_y(1.405, x) - 0.03, 1.405), (0.009, 0.012, 0.045), M['mech']), 'spine_03')
    quarter = math.radians(90)
    for sx, s in ((1, 'l'), (-1, 'r')):
        # hip actuator
        hp = Vector((sx * 0.19, 0.03, 0.93))
        kit.add(cyl(hp, 0.045, 0.03, M['mech'], rot=(0, quarter, 0), v=14), 'pelvis')
        kit.add(cyl(hp + Vector((sx * 0.012, 0, 0)), 0.036, 0.008, M['rod'], rot=(0, quarter, 0), v=14), 'pelvis')
        kit.light(cyl(hp + Vector((sx * 0.016, 0, 0)), 0.024, 0.004, M['light'], rot=(0, quarter, 0)), 'pelvis')
        # shoulder actuator
        kit.add(cyl(Vector((sx * 0.215, 0.07, 1.47)), 0.034, 0.03, M['mech'], rot=(quarter, 0, 0)), 'upperarm_' + s)


def build_helmet_hardware(kit, hc, hx):
    """Ear modules with lights, side rails and jaw clamps."""
    M = kit.mats
    quarter = math.radians(90)
    for sx in (1, -1):
        kit.add(cyl((sx * hx, hc.y + 0.02, hc.z - 0.015), 0.034, 0.026, M['mech'], rot=(0, quarter, 0)), 'Head')
        kit.light(cyl((sx * (hx + 0.014), hc.y + 0.02, hc.z - 0.015), 0.02, 0.004, M['light'], rot=(0, quarter, 0)),
                  'Head', 'light_ears')
        kit.add(box((sx * (hx - 0.006), hc.y + 0.06, hc.z + 0.03), (0.012, 0.05, 0.012), M['mech'],
                    rot=(math.radians(25), 0, 0)), 'Head')
        kit.add(box((sx * 0.05, hc.y - 0.105, hc.z - 0.14), (0.06, 0.035, 0.03), M['accent'],
                    rot=(0, 0, math.radians(sx * 25)), bevel=0.006), 'Head')


def build_arc_cutter(rig, mats):
    """The arc cutter: a human-made cutting tool about half a metre long, held in the right hand.

    Local axes: +Z runs from the grip up the blade, +X is the cutting edge. Origin at the grip's middle.
    Returns (arc_cutter, arc_edge); arc_edge is the glowing strip on the cutting edge.
    """
    M = mats
    parts = [
        cyl((0, 0, 0), 0.015, 0.13, M['mech'], v=10),                              # grip
        cyl((0, 0, -0.072), 0.02, 0.018, M['accent'], v=10),                       # pommel
        box((0.006, 0, 0.078), (0.06, 0.03, 0.022), M['accent'], bevel=0.004),     # guard
        box((-0.012, 0, 0.135), (0.022, 0.024, 0.095), M['mech']),                 # emitter housing on the spine
        cyl((-0.012, 0.0125, 0.12), 0.007, 0.004, M['rod'], rot=(math.radians(90), 0, 0), v=8),
    ]
    # blade: a flat bar with a straight spine and a clipped tip
    me = bpy.data.meshes.new('blade')
    t = 0.004
    prof = [(-0.022, 0.089), (0.02, 0.089), (0.02, 0.33), (-0.004, 0.42), (-0.022, 0.42)]
    verts = [(x, sy * t, z) for sy in (1, -1) for x, z in prof]
    n = len(prof)
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me.from_pydata(verts, [], faces)
    me.materials.append(M['blade'])
    parts.append(B.link(bpy.data.objects.new('blade', me)))
    cutter = B.join(parts, 'arc_cutter')
    # the arc: a thin bright strip along the cutting edge and round the tip
    em = bpy.data.meshes.new('arc_edge')
    w, h = 0.0055, 0.006
    path = [(0.02, 0.095), (0.02, 0.33), (-0.004, 0.42)]
    ev, ef = [], []
    for i, (x, z) in enumerate(path):
        for dx, dy in ((0, h), (w, 0), (0, -h), (-w * 0.3, 0)):
            ev.append((x + dx, dy, z))
        if i:
            a, b = (i - 1) * 4, i * 4
            ef += [(a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k) for k in range(4)]
    ef += [(3, 2, 1, 0), tuple(range((len(path) - 1) * 4, len(path) * 4))]
    em.from_pydata(ev, [], ef)
    em.materials.append(M['light'])
    edge = B.link(bpy.data.objects.new('arc_edge', em))
    for ob in (cutter, edge):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(ob.data)
        bm.free()
    edge.parent = cutter
    # into the right fist: grip across the palm, blade out past the thumb (forward in the T-pose),
    # cutting edge toward the knuckles
    grip = B.bone_point(rig, 'hand_r', 0.0) + Vector((-0.085, -0.005, -0.036))
    rot = Matrix(((-1, 0, 0), (0, 0, -1), (0, -1, 0)))   # columns: local X -> -X, Y -> -Z, Z -> -Y
    cutter.matrix_world = Matrix.Translation(grip) @ rot.to_4x4()
    B.to_bone(cutter, rig, 'hand_r')
    return cutter, edge
