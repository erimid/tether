"""The replica's animation clips.

Two kinds:
- library clips (idle sway, the runs, hurt, death) start from Quaternius's Universal Animation
  Library (CC0), which shares the skeleton, and are re-timed and steadied for a heavy suit;
- custom clips (the three swings, dash, phase step, spawn) are keyed here, pose by pose.

Everything is worked out on a small copy of the skeleton in plain maths (`Skel`, `Pose`), so the
clips don't depend on Blender's own evaluation and always come out the same. `add_clips` then
writes each clip onto the rig as an action on its own NLA track, which is what the exporter turns
into a named clip in replica.glb.

Space, as in the rest of this folder: z up, metres, the character faces -Y, +X is his left.
Only bones move. Pistons are aimed by the game, and nothing else is animated.
"""
import math
import os

import bpy
from mathutils import Matrix, Quaternion, Vector

import body as B

FPS = 60
UAL_FILE = os.path.join(B.SRC, 'animations', 'UAL1_Standard.glb')

# directions in character space
FWD = Vector((0, -1, 0))
BACK = Vector((0, 1, 0))
LEFT = Vector((1, 0, 0))
RIGHT = Vector((-1, 0, 0))
UP = Vector((0, 0, 1))
DOWN = Vector((0, 0, -1))

FINGERS = ('index', 'middle', 'ring', 'pinky')


def V(x, y, z):
    return Vector((x, y, z))


def _rot_z(deg):
    return Quaternion((0, 0, 1), math.radians(deg))


# ---------------------------------------------------------------- the skeleton, in plain maths
class Skel:
    """A rig's rest pose: bone order (parents first), parents, rest rotations and head positions."""

    def __init__(self, rig):
        self.names, self.parent, self.rest, self.head, self.tail = [], {}, {}, {}, {}

        def walk(b):
            self.names.append(b.name)
            self.parent[b.name] = b.parent.name if b.parent else None
            self.rest[b.name] = b.matrix_local.to_quaternion()
            self.head[b.name] = b.matrix_local.translation.copy()
            self.tail[b.name] = b.tail_local.copy()
            for c in sorted(b.children, key=lambda c: c.name):
                walk(c)

        for b in sorted((b for b in rig.data.bones if not b.parent), key=lambda b: b.name):
            walk(b)
        self.rest_inv = {n: q.inverted() for n, q in self.rest.items()}
        # each bone's rest rotation and offset as seen from its parent
        self.rel, self.rel_pos = {}, {}
        for n in self.names:
            p = self.parent[n]
            if p is None:
                self.rel[n] = self.rest[n].copy()
                self.rel_pos[n] = self.head[n].copy()
            else:
                self.rel[n] = self.rest_inv[p] @ self.rest[n]
                self.rel_pos[n] = self.rest_inv[p] @ (self.head[n] - self.head[p])
        self.animated = [n for n in self.names if 'leaf' not in n]

    def length(self, a, b):
        return (self.head[b] - self.head[a]).length


class Pose:
    """One pose: each bone's turn from rest (in its own rest frame), plus where the pelvis is.

    `off` moves the pelvis (character space, metres). `yaw` turns the whole body about the vertical
    through the origin, in degrees, anticlockwise from above; it's kept as a plain number so a full
    spin can be keyed.
    """

    def __init__(self, sk, q=None, off=None, yaw=0.0):
        self.sk = sk
        self.q = {n: v.copy() for n, v in q.items()} if q else {}
        self.off = Vector(off) if off is not None else Vector((0, 0, 0))
        self.yaw = yaw
        self._w = None

    def copy(self):
        return Pose(self.sk, self.q, self.off, self.yaw)

    # ---- where things are
    def _fk(self):
        if self._w is None:
            sk, R, P = self.sk, {}, {}
            for n in sk.names:
                p = sk.parent[n]
                q = self.q.get(n)
                if p is None:
                    R[n] = _rot_z(self.yaw) @ sk.rel[n]
                    P[n] = _rot_z(self.yaw) @ sk.rel_pos[n]
                else:
                    R[n] = R[p] @ sk.rel[n]
                    P[n] = P[p] + R[p] @ sk.rel_pos[n]
                    if n == 'pelvis':
                        P[n] = P[n] + _rot_z(self.yaw) @ self.off
                if q is not None:
                    R[n] = R[n] @ q
            self._w = (R, P)
        return self._w

    def rot(self, n):
        return self._fk()[0][n]

    def pos(self, n):
        return self._fk()[1][n]

    def dir(self, n):
        """Which way the bone points (its +Y)."""
        return self.rot(n) @ Vector((0, 1, 0))

    def tip(self, n):
        sk = self.sk
        return self.pos(n) + self.rot(n) @ (sk.rest_inv[n] @ (sk.tail[n] - sk.head[n]))

    # ---- changing it
    def set_rot(self, n, world):
        """Give the bone this rotation in character space."""
        sk = self.sk
        p = sk.parent[n]
        base = (self.rot(p) if p else _rot_z(self.yaw)) @ sk.rel[n]
        self.q[n] = (base.inverted() @ world).normalized()
        self._w = None
        return self

    def aim(self, n, d):
        """Point the bone along `d`, by the smallest turn."""
        turn = self.dir(n).rotation_difference(Vector(d).normalized())
        return self.set_rot(n, turn @ self.rot(n))

    def turn(self, n, axis, deg):
        """Turn the bone about an axis (character space) through its head."""
        return self.set_rot(n, Quaternion(Vector(axis).normalized(), math.radians(deg)) @ self.rot(n))

    def frame(self, n, d, side, rest_side):
        """Point the bone along `d`, rolled so the rest-pose direction `rest_side` ends up towards `side`."""
        sk = self.sk
        d = Vector(d).normalized()
        s = Vector(side) - Vector(side).dot(d) * d
        if s.length < 1e-6:
            return self.aim(n, d)
        s.normalize()
        ly = Vector((0, 1, 0))
        ls = sk.rest_inv[n] @ Vector(rest_side)
        ls = (ls - ls.dot(ly) * ly).normalized()
        local = Matrix((ly, ls, ly.cross(ls))).transposed()
        world = Matrix((d, s, d.cross(s))).transposed()
        return self.set_rot(n, (world @ local.inverted()).to_quaternion())

    def move(self, x=0.0, y=0.0, z=0.0):
        self.off = self.off + Vector((x, y, z))
        self._w = None
        return self

    def limb(self, upper, lower, end, target, pole, rest_flex):
        """Two-bone reach: put `end`'s head at `target`, the middle joint pushed towards `pole`.

        `rest_flex` is the direction the lower bone folds towards in the rest pose (forward for an
        elbow, back for a knee), so the joint bends about its hinge.
        """
        sk = self.sk
        a, b = sk.length(upper, lower), sk.length(lower, end)
        root = self.pos(upper)
        to = Vector(target) - root
        dist = min(max(to.length, abs(a - b) + 1e-4), (a + b) * 0.999)
        axis = to.normalized()
        pole = Vector(pole) - Vector(pole).dot(axis) * axis
        pole = pole.normalized() if pole.length > 1e-6 else axis.orthogonal().normalized()
        along = (a * a - b * b + dist * dist) / (2 * dist)
        out = math.sqrt(max(a * a - along * along, 0.0))
        mid = root + axis * along + pole * out
        d1 = (mid - root).normalized()
        d2 = (root + axis * dist - mid).normalized()
        self.frame(upper, d1, d2, rest_flex)
        self.frame(lower, d2, -d1, [-c for c in rest_flex])
        return self

    def leg(self, s, ankle, knee=FWD, toe=None, flat=True):
        """Plant a leg: the ankle at `ankle`, the knee towards `knee`, the foot pointing along `toe`."""
        self.limb(f'thigh_{s}', f'calf_{s}', f'foot_{s}', ankle, knee, BACK)
        toe = Vector(toe if toe is not None else FWD).normalized()
        # the foot bone runs from the ankle down to the ball; the ball bone runs along the toes
        rest = (self.sk.head[f'ball_{s}'] - self.sk.head[f'foot_{s}'])
        drop = -rest.z / rest.length
        flat_toe = Vector((toe.x, toe.y, 0)).normalized()
        if flat:
            self.frame(f'foot_{s}', flat_toe * math.sqrt(1 - drop * drop) + DOWN * drop, UP, UP)
            self.frame(f'ball_{s}', flat_toe, UP, UP)
        else:
            self.frame(f'foot_{s}', toe, UP, UP)
            self.frame(f'ball_{s}', toe, UP, UP)
        return self

    def arm(self, s, wrist, elbow=None):
        """Reach an arm: the wrist at `wrist`, the elbow pushed towards `elbow` (default: down and back)."""
        elbow = elbow if elbow is not None else V(0.3 if s == 'l' else -0.3, 0.5, -1)
        return self.limb(f'upperarm_{s}', f'lowerarm_{s}', f'hand_{s}', wrist, elbow, FWD)

    def curl(self, s, deg):
        """Curl a hand's fingers about the knuckle line."""
        for f in FINGERS:
            for k in (1, 2, 3):
                self.q.pop(f'{f}_0{k}_{s}', None)
        self.q.pop(f'thumb_02_{s}', None)
        self._w = None
        axis = (self.pos(f'pinky_01_{s}') - self.pos(f'index_01_{s}')).normalized()
        if s == 'l':
            axis = -axis
        for f in FINGERS:
            for k in (1, 2, 3):
                self.turn(f'{f}_0{k}_{s}', axis, deg * 0.9)
        self.turn(f'thumb_02_{s}', axis, deg * 0.4)
        return self

    def basis(self):
        """What goes on the rig: each animated bone's turn from rest, and the pelvis's shift in its own rest frame."""
        sk = self.sk
        out = {n: self.q.get(n, Quaternion()) for n in sk.animated}
        root = sk.names[0]
        spin = sk.rest_inv[root] @ _rot_z(self.yaw) @ sk.rest[root]
        out[root] = (spin @ out[root]).normalized()
        return out, sk.rest_inv['pelvis'] @ self.off


def blend(a, b, t):
    """The pose a fraction `t` of the way from `a` to `b`."""
    out = Pose(a.sk, None, a.off.lerp(b.off, t), a.yaw + (b.yaw - a.yaw) * t)
    one = Quaternion()
    for n in a.sk.animated:
        qa, qb = a.q.get(n), b.q.get(n)
        if qa is None and qb is None:
            continue
        out.q[n] = (qa or one).slerp(qb or one, t)
    return out


EASE = {
    'lin': lambda u: u,
    'in': lambda u: u * u,                      # starts slow, arrives fast
    'out': lambda u: 1 - (1 - u) * (1 - u),     # leaves fast, settles
    'io': lambda u: u * u * (3 - 2 * u),
    'snap': lambda u: 1 - (1 - u) ** 3,         # leaves very fast, settles
    'hold': lambda u: 0.0,
}


def _feet(p):
    """Where a pose has its feet, ignoring any whole-body spin: {side: (ankle, foot rotation, toe rotation)}."""
    q = p.copy()
    q.yaw = 0.0
    return {s: (q.pos(f'foot_{s}'), q.rot(f'foot_{s}'), q.rot(f'ball_{s}')) for s in 'lr'}


class Clip:
    """Key poses on a timeline, in seconds. Each key says how the move arrives at it.

    Between keys every bone turns smoothly from one pose to the next, and the legs are then
    re-solved so each foot travels straight from where one key has it to where the next does:
    a planted foot stays planted.
    """

    def __init__(self):
        self.keys = []

    def key(self, t, pose, ease='io'):
        self.keys.append((t, pose, ease, _feet(pose)))
        return self

    @property
    def duration(self):
        return self.keys[-1][0]

    def at(self, t):
        ks = self.keys
        if t <= ks[0][0]:
            return ks[0][1]
        for (t0, p0, _, f0), (t1, p1, e, f1) in zip(ks, ks[1:]):
            if t <= t1:
                u = EASE[e]((t - t0) / (t1 - t0))
                p = blend(p0, p1, u)
                yaw, p.yaw = p.yaw, 0.0
                p._w = None
                for s in 'lr':
                    knee = p.pos(f'calf_{s}') - (p.pos(f'thigh_{s}') + p.pos(f'foot_{s}')) * 0.5
                    p.limb(f'thigh_{s}', f'calf_{s}', f'foot_{s}', f0[s][0].lerp(f1[s][0], u), knee, BACK)
                    p.set_rot(f'foot_{s}', f0[s][1].slerp(f1[s][1], u))
                    p.set_rot(f'ball_{s}', f0[s][2].slerp(f1[s][2], u))
                p.yaw = yaw
                p._w = None
                return p
        return ks[-1][1]

    def frames(self):
        """One pose per frame at FPS. The clip's length must be a whole number of frames."""
        n = max(1, round(self.duration * FPS))
        return [self.at(self.duration * i / n) for i in range(n + 1)]


class Sampled:
    """A clip given as evenly spaced poses (the library clips)."""

    def __init__(self, poses, duration):
        self.poses, self.duration = poses, duration

    def at(self, t):
        n = len(self.poses) - 1
        x = min(max(t / self.duration, 0.0), 1.0) * n
        i = min(int(x), n - 1)
        return blend(self.poses[i], self.poses[i + 1], x - i)

    def frames(self):
        n = max(1, round(self.duration * FPS))
        return [self.at(self.duration * i / n) for i in range(n + 1)]


# ---------------------------------------------------------------- the animation library
def read_library(names, path=UAL_FILE):
    """Reads library actions as plain data. Wipes the scene, so call it before the model is built.

    Returns {name: (frames, seconds)}. Each frame is ({bone: turn from rest, in character space},
    pelvis shift from rest, hip height at rest), sampled 30 times a second, which is the
    library's own rate.
    """
    from bpy_extras import anim_utils
    s = B.reset_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    rig = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    sk = Skel(rig)
    fps = s.render.fps / s.render.fps_base
    rest_m = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    out = {}
    for name in names:
        act = bpy.data.actions[name]
        bag = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
        curves = {}
        for fc in bag.fcurves:
            curves[(fc.data_path, fc.array_index)] = fc
        f0, f1 = act.frame_range
        seconds = (f1 - f0) / fps
        count = max(1, round(seconds * 30))
        frames = []
        for i in range(count + 1):
            f = f0 + (f1 - f0) * i / count
            M = {}
            for n in sk.names:
                path_q = f'pose.bones["{n}"].rotation_quaternion'
                path_l = f'pose.bones["{n}"].location'
                q = Quaternion([curves[(path_q, k)].evaluate(f) if (path_q, k) in curves else (1, 0, 0, 0)[k] for k in range(4)])
                q.normalize()
                loc = Vector([curves[(path_l, k)].evaluate(f) if (path_l, k) in curves else 0 for k in range(3)])
                basis = Matrix.Translation(loc) @ q.to_matrix().to_4x4()
                p = sk.parent[n]
                M[n] = (M[p] @ rest_m[p].inverted() @ rest_m[n] if p else rest_m[n]) @ basis
            turns = {n: (M[n].to_quaternion() @ sk.rest_inv[n]).normalized() for n in sk.names}
            frames.append((turns, M['pelvis'].translation - sk.head['pelvis']))
        out[name] = (frames, seconds, sk.head['thigh_l'].z - sk.head['foot_l'].z)
    return out


def retarget(sk, lib_clip):
    """A library clip on our skeleton: the same turns bone by bone, the pelvis shift scaled to our leg length."""
    frames, seconds, src_leg = lib_clip
    scale = (sk.head['thigh_l'].z - sk.head['foot_l'].z) / src_leg
    poses = []
    for turns, shift in frames:
        p = Pose(sk, off=shift * scale)
        for n in sk.animated:
            if n in turns and sk.parent[n] is not None:
                p.set_rot(n, turns[n] @ sk.rest[n])
        poses.append(p)
    return Sampled(poses, seconds)


# ---------------------------------------------------------------- writing clips onto the rig
def write_action(rig, name, poses):
    """One action, a key on every frame for every animated bone, on its own NLA track named `name`."""
    act = bpy.data.actions.new(name)
    slot = act.slots.new(id_type='OBJECT', name=rig.name)
    layer = act.layers.new('clip')
    strip = layer.strips.new(type='KEYFRAME')
    bag = strip.channelbag(slot, ensure=True)
    data = [p.basis() for p in poses]
    sk_names = list(data[0][0].keys())
    n = len(poses)

    def curve(path, index, group, values):
        fc = bag.fcurves.new(path, index=index, group_name=group)
        fc.keyframe_points.add(n)
        co = [0.0] * (2 * n)
        co[0::2] = [float(i) for i in range(n)]
        co[1::2] = values
        fc.keyframe_points.foreach_set('co', co)
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'
        fc.update()

    for bone in sk_names:
        qs = [d[0][bone] for d in data]
        # keep neighbouring keys on the same side of the quaternion sphere
        for i in range(1, n):
            if qs[i].dot(qs[i - 1]) < 0:
                qs[i] = -qs[i]
        for k in range(4):
            curve(f'pose.bones["{bone}"].rotation_quaternion', k, bone, [round(q[k], 6) for q in qs])
    for k in range(3):
        curve('pose.bones["pelvis"].location', k, 'pelvis', [round(d[1][k], 6) for d in data])

    if rig.animation_data is None:
        rig.animation_data_create()
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    s = track.strips.new(name, 0, act)
    s.action_slot = slot
    track.mute = True
    return act


# ---------------------------------------------------------------- the stances every clip shares
ANKLE = 0.086       # the ankle's height when the foot is flat (the rest pose's)
BLADE_REACH = 0.42  # grip to blade tip


def heading(deg, rise=0.0):
    """A direction round the body, seen from above: 180 is his right, 270 straight ahead, 0 or 360 his
    left. `rise` tips it up (or, negative, down)."""
    a = math.radians(deg)
    return V(math.cos(a), math.sin(a), rise).normalized()


def grip_frame(sk, blade, edge):
    """The right hand's rotation that holds the cutter with its blade along `blade` and its edge towards `edge`."""
    z = Vector(blade).normalized()
    x = Vector(edge) - Vector(edge).dot(z) * z
    x.normalize()
    cutter = Matrix((x, z.cross(x), z)).transposed().to_quaternion()
    return cutter @ sk.grip.inverted()


def hold(p, blade, edge, upper=None, fore=None, grip=None, cock=30, elbow=None):
    """Right arm and cutter: the blade along `blade`, its cutting edge towards `edge`.

    Either give the arm directly (`upper` and `fore`: which way the upper arm and forearm point), or
    give `grip`, where the cutter's grip should be, and the arm reaches for it (the forearm coming
    in behind the edge, cocked `cock` degrees towards the blade; `elbow` overrides where the elbow
    is pushed).

    The cutter is held like a hammer, edge on the knuckle side. The wrist is easy when the forearm
    points roughly where the edge does, so in a cut the hand leads and the blade trails it.
    """
    sk = p.sk
    hand = grip_frame(sk, blade, edge)
    if upper is not None:
        upper, fore = Vector(upper).normalized(), Vector(fore).normalized()
        p.frame('upperarm_r', upper, fore, FWD)
        p.frame('lowerarm_r', fore, -upper, BACK)
    else:
        wrist = Vector(grip) - hand @ sk.grip_pos
        if elbow is None:
            b, e = Vector(blade).normalized(), Vector(edge).normalized()
            along = (e * math.cos(math.radians(cock)) + b * math.sin(math.radians(cock))).normalized()
            elbow = (wrist - along * sk.length('lowerarm_r', 'hand_r')) - p.pos('upperarm_r') + DOWN * 0.12
        p.arm('r', wrist, elbow)
    # share the wrist's twist with the forearm, so the wrist doesn't wring
    lower = p.rot('lowerarm_r')
    rel = lower.inverted() @ hand
    twist = Quaternion((rel.w, 0, rel.y, 0))
    if twist.magnitude > 1e-6:
        twist.normalize()
        p.set_rot('lowerarm_r', lower @ Quaternion().slerp(twist, 0.5))
    p.set_rot('hand_r', hand)
    return p


def plant(p, ref, lift_l=0.0, lift_r=0.0):
    """Put both feet where `ref` has them (legs re-solved for wherever the pelvis now is)."""
    for s, lift in (('l', lift_l), ('r', lift_r)):
        ankle = ref.pos(f'foot_{s}') + UP * lift
        knee = ref.pos(f'calf_{s}') - (ref.pos(f'thigh_{s}') + ref.pos(f'foot_{s}')) * 0.5
        foot, ball = ref.rot(f'foot_{s}'), ref.rot(f'ball_{s}')
        p.limb(f'thigh_{s}', f'calf_{s}', f'foot_{s}', ankle, knee, BACK)
        p.set_rot(f'foot_{s}', foot)
        p.set_rot(f'ball_{s}', ball)
    return p


def ready(sk):
    """The concept sheet's ready stance (the same as pose_ready in build.py and stance.ts), feet on the deck."""
    p = Pose(sk)
    p.turn('spine_01', (1, 0, 0), 5)
    p.turn('spine_02', (0, 0, 1), -8)
    p.turn('neck_01', (0, 0, 1), 6)
    p.aim('thigh_l', (0.14, -0.45, -0.88)); p.aim('calf_l', (0.06, 0.12, -0.99))
    p.aim('thigh_r', (-0.16, 0.18, -0.97)); p.aim('calf_r', (-0.04, 0.6, -0.8))
    p.aim('foot_l', (0.1, -0.55, -0.83)); p.aim('foot_r', (-0.15, -0.5, -0.85))
    p.aim('ball_l', (0.12, -1, 0)); p.aim('ball_r', (-0.25, -1, 0))
    p.aim('upperarm_r', (-0.32, 0.02, -0.95)); p.aim('lowerarm_r', (-0.12, -0.88, -0.45))
    p.aim('upperarm_l', (0.34, -0.2, -0.92)); p.aim('lowerarm_l', (-0.02, -0.85, -0.45))
    p.aim('hand_r', (-0.05, -0.85, -0.5)); p.aim('hand_l', (0.0, -0.75, -0.3))
    p.curl('r', 80)
    p.curl('l', 50)
    # stance.ts leaves the pelvis at its rest height, which floats the back foot: sink a little and
    # stand on both, the front foot flat and the back one on its toes
    ref = p.copy()
    ball = sk.head['ball_l'].z
    p.move(z=-0.02)
    plant(p, ref, lift_l=ball - ref.pos('ball_l').z, lift_r=ball + 0.012 - ref.pos('ball_r').z)
    return p


def body(base, *, drop=0.0, shift=(0.0, 0.0), lean=0.0, hips=0.0, twist=0.0, bend=0.0, tilt=0.0,
         lf=None, rf=None, ltoe=None, rtoe=None, lheel=0.0, rheel=0.0, llift=0.0, rlift=0.0,
         grip=None, blade=None, edge=None, upper=None, fore=None, cock=30, elbow=None, lhand=None, lelbow=None,
         look=0.0, nod=0.0, lcurl=None):
    """A full-body pose, described the way a fight coach would, starting from `base` (the ready stance).

    Pelvis: `drop` lowers it, `shift` moves it (x, y), `lean` tips it forward, `hips` turns it (degrees
    to his left). Spine: `twist` turns the chest to his left, `bend` curls it forward, `tilt` leans it
    to his left. Feet: `lf`, `rf` are (x, y) of each ankle, `ltoe`, `rtoe` the toes' headings,
    `lheel`, `rheel` lift a heel onto the toes (metres), `llift`, `rlift` lift a whole foot.
    Right arm: see `hold`. Left arm: `lhand` is where the wrist goes. Head: it keeps looking where the
    hips face; `look` turns it further left, `nod` tips it down.
    """
    sk = base.sk
    p = base.copy()
    p.move(shift[0], shift[1], -drop)
    if hips:
        p.turn('pelvis', UP, hips)
    if lean:
        p.turn('pelvis', Quaternion(UP, math.radians(hips)) @ LEFT, lean)
    fwd = Quaternion(UP, math.radians(hips))
    for bone, share in (('spine_01', 0.2), ('spine_02', 0.4), ('spine_03', 0.4)):
        if twist:
            p.turn(bone, UP, twist * share)
        if bend:
            p.turn(bone, Quaternion(UP, math.radians(hips + twist)) @ LEFT, bend * share)
        if tilt:
            p.turn(bone, fwd @ BACK, tilt * share)
    # the head stays on the target while the body turns under it
    for bone in ('neck_01', 'Head'):
        p.turn(bone, UP, -twist * 0.45 + look * 0.5)
        p.turn(bone, fwd @ LEFT, -(lean + bend) * 0.4 + nod * 0.5)
    # feet
    for s, at, toe, heel, lift in (('l', lf, ltoe, lheel, llift), ('r', rf, rtoe, rheel, rlift)):
        foot = f'foot_{s}'
        if at is None and toe is None and not heel:
            ankle = base.pos(foot) + UP * lift
            knee = base.pos(f'calf_{s}') - (base.pos(f'thigh_{s}') + base.pos(foot)) * 0.5
            rots = base.rot(foot), base.rot(f'ball_{s}')
            p.limb(f'thigh_{s}', f'calf_{s}', foot, ankle, knee, BACK)
            p.set_rot(foot, rots[0])
            p.set_rot(f'ball_{s}', rots[1])
            continue
        xy = at if at is not None else base.pos(foot)[:2]
        td = heading(toe if toe is not None else 270)
        ankle = V(xy[0], xy[1], ANKLE + lift + heel)
        knee = td + V(0.25 if s == 'l' else -0.25, 0, 0)
        p.limb(f'thigh_{s}', f'calf_{s}', foot, ankle, knee, BACK)
        rest = sk.head[f'ball_{s}'] - sk.head[foot]
        run = math.hypot(rest.x, rest.y)
        # heel up: the foot pivots on its ball
        pitch = math.asin(min(heel / run, 0.95)) if heel else 0.0
        down = math.atan2(-rest.z, run) + pitch
        p.frame(foot, td * math.cos(down) + DOWN * math.sin(down), UP, UP)
        p.frame(f'ball_{s}', td, UP, UP)
    if blade is not None:
        hold(p, blade, edge, upper, fore, grip, cock, elbow)
    if lhand is not None:
        p.arm('l', lhand, lelbow)
        p.q.pop('hand_l', None)
        p._w = None
    if lcurl is not None:
        p.curl('l', lcurl)
    return p


# ---------------------------------------------------------------- library clips
def _grip_hands(p, base):
    """Fingers as in the ready stance: the right hand keeps hold of the cutter."""
    for n in p.sk.animated:
        if n.split('_')[0] in ('thumb',) + FINGERS:
            if n in base.q:
                p.q[n] = base.q[n].copy()
            else:
                p.q.pop(n, None)
    p._w = None
    return p


def layered(base, src, t, t0=0.0, amount=1.0, bones=None):
    """`base` plus what the library clip does between `t0` and `t`, bone by bone, scaled by `amount` (0 to 1)."""
    a, b = src.at(t0), src.at(t)
    p = base.copy()
    one = Quaternion()
    for n in (bones or base.sk.animated):
        qa, qb = a.q.get(n, one), b.q.get(n, one)
        delta = Quaternion().slerp(qa.inverted() @ qb, amount)
        p.q[n] = (p.q.get(n, one) @ delta).normalized()
    p.off = p.off + (b.off - a.off) * amount
    p._w = None
    return p


UPPER_SWAY = ('spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'clavicle_r',
              'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r')


def clip_idle(sk, lib):
    """The ready stance, breathing: the library idle's sway on the spine, shoulders and arms, damped.

    The feet stay planted and the pelvis only sinks and rises a little, so a heavy suit stands steady.
    """
    base = ready(sk)
    src = retarget(sk, lib['Idle_Loop'])
    n = 50
    poses = []
    for i in range(n):
        t = src.duration * i / n
        p = layered(base, src, t, amount=0.55, bones=UPPER_SWAY)
        p.off = base.off + V(0, 0, (src.at(t).off.z - src.at(0).off.z) * 0.5)
        p._w = None
        poses.append(plant(p, base))
    poses.append(poses[0])
    return Sampled(poses, IDLE_SECONDS)


def clip_hurt(sk, lib):
    """A flinch: the library's chest hit laid over the ready stance, feet planted.

    The library clip ends at the peak of its recoil. Here the recoil lands fast and the rest of
    the clip is the suit bracing back to the ready stance.
    """
    base = ready(sk)
    src = retarget(sk, lib['Hit_Chest'])
    c = Clip()
    c.key(0.0, base)
    steps = 6
    for i in range(1, steps + 1):
        u = i / steps
        p = layered(base, src, src.duration * EASE['out'](u), amount=HURT_AMOUNT)
        c.key(HURT_PEAK * u, _grip_hands(plant(p, base), base), 'lin')
    c.key(HURT_SECONDS, base, 'io')
    return c


def clip_death(sk, lib):
    """The library's fall onto his back, cut where the body comes to rest and played faster: a heavy drop."""
    base = ready(sk)
    src = retarget(sk, lib['Death01'])
    n = 60
    poses = []
    rest_z = sk.head['pelvis'].z
    for i in range(n + 1):
        p = src.at(DEATH_SOURCE_SECONDS * i / n).copy()
        # the suit's back (power core) is deeper than the library body: lie that much higher
        down = min(1.0, max(0.0, -p.off.z / rest_z))
        p.move(z=DEATH_LIFT * down * down)
        poses.append(_grip_hands(p, base))
    return Sampled(poses, DEATH_SECONDS)


IDLE_SECONDS = 2.5
HURT_SECONDS = 0.3
HURT_PEAK = 0.07     # when the recoil is at its furthest
HURT_AMOUNT = 0.85
DEATH_SOURCE_SECONDS = 1.5
DEATH_SECONDS = 1.2
DEATH_LIFT = 0.13

# ---- the runs
RUN_SECONDS = 0.5     # one full cycle (two steps)
RUN_STRIDE = 0.66     # the library sprint's stride, shortened: quicker, more grounded steps
RUN_BOUNCE = 0.6      # and its bounce, damped for the suit's weight
RUN_HIPS = {'fwd': 0, 'back': 0, 'left': 50, 'right': -50}     # how far the hips turn into the travel
RUN_TRAVEL = {'fwd': 0, 'back': 180, 'left': 90, 'right': -90}  # travel direction, degrees to his left
RUN_LEAN = {'fwd': 1.0, 'back': -0.25, 'left': 0.35, 'right': 0.35}


def clip_run(sk, lib, way):
    """A run cycle in one of four directions while the chest keeps facing forward.

    All four come from the library sprint: each foot's path is turned to the travel direction and
    the legs re-solved, the hips turn part of the way and the spine turns back. They share one
    length and one rhythm (left foot down at the same moment), so the game can blend between them.
    """
    base = ready(sk)
    src = retarget(sk, lib['Sprint_Loop'])
    n = len(src.poses) - 1
    hips, travel, lean = RUN_HIPS[way], RUN_TRAVEL[way], RUN_LEAN[way]
    q_hips, q_travel = _rot_z(hips), _rot_z(travel)
    mean_z = sum(p.off.z for p in src.poses[:n]) / n
    mean_y = {s: sum(p.pos(f'foot_{s}').y for p in src.poses[:n]) / n for s in 'lr'}
    one = Quaternion()
    poses = []
    for i in range(n):
        s0 = src.poses[i]
        p = s0.copy()
        # pelvis: the sprint's own tilt (damped when not running forward), turned with the hips
        tilt = s0.rot('pelvis') @ sk.rest_inv['pelvis']
        tilt = one.slerp(tilt, lean) if lean >= 0 else one.slerp(tilt.inverted(), -lean)
        p.off = V(0, 0, mean_z * 0.5 + (s0.off.z - mean_z) * RUN_BOUNCE)
        p._w = None
        p.set_rot('pelvis', q_hips @ tilt @ sk.rest['pelvis'])
        # spine: turn back so the chest faces forward; the library's own motion stays on top
        for bone, share in (('spine_01', 0.3), ('spine_02', 0.35), ('spine_03', 0.35)):
            p.q[bone] = s0.q.get(bone, one).copy()
            p._w = None
            p.turn(bone, UP, -hips * share)
            if lean < 1:
                p.turn(bone, LEFT, -14 * (1 - lean) * share)
        # legs: each foot's path turned to the travel direction
        for s in 'lr':
            a = s0.pos(f'foot_{s}')
            side = q_hips @ V(sk.head[f'foot_{s}'].x, 0, 0)
            step = q_travel @ V(0, (a.y - mean_y[s]) * RUN_STRIDE, 0)
            lift = (a.z - ANKLE) * (0.8 if way == 'fwd' else 0.65)
            ankle = side + step + V(0, 0.02, ANKLE + max(lift, 0.0))
            p.limb(f'thigh_{s}', f'calf_{s}', f'foot_{s}', ankle, q_hips @ FWD + UP * 0.2, BACK)
            foot = s0.rot(f'foot_{s}') @ sk.rest_inv[f'foot_{s}']
            ball = s0.rot(f'ball_{s}') @ sk.rest_inv[f'ball_{s}']
            pitch = 1.0 if way == 'fwd' else 0.45
            p.set_rot(f'foot_{s}', q_hips @ one.slerp(foot, pitch) @ sk.rest[f'foot_{s}'])
            p.set_rot(f'ball_{s}', q_hips @ one.slerp(ball, pitch) @ sk.rest[f'ball_{s}'])
        # arms: the sprint's pump, tighter (the cutter arm most of all), hands as in the ready stance
        for s, pump in (('l', 0.75), ('r', 0.5)):
            for bone in (f'upperarm_{s}', f'lowerarm_{s}'):
                rest = base.q.get(bone, one)
                p.q[bone] = rest.slerp(s0.q.get(bone, one), pump)
            p.q[f'hand_{s}'] = base.q.get(f'hand_{s}', one).copy()
        p._w = None
        poses.append(_grip_hands(p, base))
    poses.append(poses[0])
    return Sampled(poses, RUN_SECONDS)


# ---------------------------------------------------------------- custom clips
# The cutter is held like a hammer: the edge faces the way the knuckles do, so a cut is thrown like
# a punch that arrives edge first. Round-the-body angles: 180 his right, 270 straight ahead, 360 his left.
def _ccw(deg):
    """The edge direction that leads a cut travelling right to left (anticlockwise from above)."""
    return heading(deg + 90)


def _cw(deg):
    """The edge direction that leads a cut travelling left to right."""
    return heading(deg - 90)


def loaded_left(base):
    """Where swing 1 ends and swing 2 starts: the arm wrapped across the chest, the blade laid back
    over the left shoulder, wrist rolled over for the return."""
    return body(base, drop=0.03, twist=38, shift=(0.02, -0.03),
                upper=heading(286, -0.36), fore=heading(10, 0.2), blade=heading(40, 0.4), edge=_cw(40),
                lhand=V(0.4, 0.06, 1.06))


def loaded_right(base):
    """Where swing 2 ends and swing 3 starts: the arm out to his right, the blade rising."""
    return body(base, drop=0.03, twist=-40, shift=(-0.02, -0.02),
                upper=heading(196, -0.12), fore=heading(150, 0.5), blade=heading(170, 0.65), edge=_cw(170),
                lhand=V(0.16, -0.3, 1.2))


def clip_swing_1(sk):
    """A right-to-left horizontal cut. Ends wrapped round to the left, ready for the return."""
    base = ready(sk)
    c = Clip()
    c.key(0.0, base)
    # a flick back: the chest turns right and the blade lays out to the right
    c.key(0.04, body(base, twist=-28, drop=0.02,
                     upper=heading(172, -0.6), fore=heading(216, 0.1), blade=heading(168, 0.12), edge=_ccw(168),
                     lhand=V(0.2, -0.34, 1.18)), 'out')
    # the hit: the blade straight ahead, the hand already past it, weight onto the front foot
    c.key(SWING_HIT[0], body(base, twist=14, drop=0.05, shift=(0.0, -0.07), lean=6,
                             upper=heading(258, -0.42), fore=heading(316, 0.0), blade=heading(270, -0.04), edge=_ccw(270),
                             lhand=V(0.36, -0.1, 1.12)), 'in')
    c.key(0.13, body(base, twist=36, drop=0.05, shift=(0.02, -0.07), lean=6,
                     upper=heading(284, -0.45), fore=heading(12, 0.04), blade=heading(326, 0.0), edge=_ccw(326),
                     lhand=V(0.4, 0.02, 1.08)), 'lin')
    c.key(0.2, body(base, twist=46, drop=0.04, shift=(0.02, -0.05), lean=3,
                    upper=heading(294, -0.4), fore=heading(32, 0.1), blade=heading(350, 0.08), edge=_ccw(350),
                    lhand=V(0.4, 0.05, 1.07)), 'out')
    c.key(SWING_SECONDS[0], loaded_left(base), 'io')
    return c


def clip_swing_2(sk):
    """The backhand return cut, left to right. Ends with the arm out to the right and the blade rising."""
    base = ready(sk)
    c = Clip()
    c.key(0.0, loaded_left(base))
    c.key(0.035, body(base, twist=44, drop=0.03, shift=(0.02, -0.03),
                      upper=heading(288, -0.36), fore=heading(14, 0.2), blade=heading(48, 0.42), edge=_cw(48),
                      lhand=V(0.4, 0.07, 1.06)), 'out')
    # the hit: the elbow has led, the forearm whips out and the blade comes through straight ahead
    c.key(SWING_HIT[1], body(base, twist=-6, drop=0.05, shift=(0.0, -0.07), lean=6,
                             upper=heading(284, -0.45), fore=heading(224, 0.0), blade=heading(270, -0.04), edge=_cw(270),
                             lhand=V(0.3, -0.22, 1.14)), 'in')
    c.key(0.13, body(base, twist=-34, drop=0.05, shift=(-0.02, -0.07), lean=6,
                     upper=heading(218, -0.3), fore=heading(180, 0.0), blade=heading(198, 0.05), edge=_cw(198),
                     lhand=V(0.2, -0.3, 1.18)), 'lin')
    c.key(0.2, body(base, twist=-46, drop=0.04, shift=(-0.02, -0.04), lean=3,
                    upper=heading(200, -0.25), fore=heading(152, 0.15), blade=heading(174, 0.2), edge=_cw(174),
                    lhand=V(0.16, -0.3, 1.2)), 'out')
    c.key(SWING_SECONDS[1], loaded_right(base), 'io')
    return c


def _chop(deg):
    """Blade and edge for an overhead cut: 0 is straight up, 90 straight ahead, past 90 down in front."""
    a = math.radians(deg)
    return V(0, -math.sin(a), math.cos(a)), V(0, -math.cos(a), -math.sin(a))


def clip_swing_3(sk):
    """The finisher: the return cut's turn carries on into a full spin, the blade wheels overhead and
    comes down in front, and he ends planted low.

    The spin is on the root bone (a whole-body turn); everything from the hips up is keyed as if he
    weren't spinning, so the cut still reads if only the upper body is played.
    """
    base = ready(sk)
    wide = dict(lf=(0.19, -0.36), rf=(-0.23, 0.4), ltoe=262, rtoe=228)
    c = Clip()
    c.key(0.0, loaded_right(base))
    # mid-spin, back to the target: the arm lifts like a hammer, forearm upright, blade laid back
    b, e = _chop(-40)
    k = body(base, twist=-24, drop=-0.03, upper=heading(215, 0.3), fore=V(-0.15, 0.2, 1), blade=b + V(-0.25, 0, 0), edge=e,
             lhand=V(0.2, -0.28, 1.25), llift=0.05, rlift=0.07)
    k.yaw = -170
    c.key(0.055, k, 'out')
    # the top: facing the target again, blade overhead
    b, e = _chop(-15)
    k = body(base, twist=-8, drop=-0.05, bend=-6, upper=heading(250, 0.9), fore=V(0.05, 0.1, 1), blade=b, edge=e,
             lhand=V(0.22, -0.26, 1.3), llift=0.04, rlift=0.05)
    k.yaw = -305
    c.key(0.095, k, 'lin')
    # the hit: the blade level, straight ahead, still coming down
    b, e = _chop(90)
    k = body(base, twist=12, drop=0.1, lean=12, bend=10, shift=(0.0, -0.08), **wide,
             upper=heading(282, 0.15), fore=V(0, -0.77, -0.64), blade=b, edge=e, lhand=V(0.3, -0.2, 1.1))
    k.yaw = -360
    c.key(SWING_HIT[2], k, 'in')
    # buried: low, wide, the blade down in front
    b, e = _chop(128)
    low = dict(twist=10, drop=0.27, lean=20, bend=18, shift=(0.0, -0.12), **wide,
               upper=heading(280, -0.6), fore=V(0, -0.15, -1), blade=b, edge=e, lhand=V(0.34, -0.1, 0.86))
    k = body(base, **low)
    k.yaw = -360
    c.key(0.17, k, 'out')
    k = body(base, **{**low, 'drop': 0.24, 'bend': 15})
    k.yaw = -360
    c.key(0.31, k, 'io')
    # starting to rise
    b, e = _chop(100)
    k = body(base, twist=4, drop=0.13, lean=10, bend=8, shift=(0.0, -0.08), **wide,
             upper=heading(272, -0.8), fore=V(0, -0.6, -0.8), blade=b, edge=e, lhand=V(0.32, -0.14, 1.02))
    k.yaw = -360
    c.key(SWING_SECONDS[2], k, 'io')
    return c


def clip_dash(sk):
    """A low forward lunge with the arms swept back, as long as the dash itself."""
    base = ready(sk)
    lunge = dict(drop=0.3, lean=38, bend=14, shift=(0.0, -0.2), nod=-30,
                 lf=(0.12, -0.52), ltoe=268, rf=(-0.14, 0.72), rtoe=262, rheel=0.11,
                 upper=V(-0.4, 0.8, -0.45), fore=V(-0.25, 0.95, 0.05), blade=V(-0.8, 0.45, -0.35), edge=V(-0.2, 0.9, 0.1),
                 lhand=V(0.42, 0.46, 1.0), lelbow=V(0.5, 0.6, 0.4))
    full = body(base, **lunge)
    c = Clip()
    c.key(0.0, blend(base, full, 0.6))
    c.key(0.05, full, 'out')
    c.key(DASH_SECONDS, body(base, **{**lunge, 'shift': (0.0, -0.24), 'drop': 0.32}), 'lin')
    return c


def _tuck(base):
    return body(base, drop=0.36, lean=26, bend=30, nod=30, shift=(0.0, -0.02),
                grip=V(-0.14, -0.3, 0.88), blade=V(0.5, -0.3, 0.75), edge=V(0, -1, -0.2), cock=20,
                lhand=V(0.16, -0.3, 0.86))


def clip_phase_out(sk):
    """Phase step, leaving: he drops into a tight crouch, and the game hides him as he does."""
    base = ready(sk)
    c = Clip()
    c.key(0.0, base)
    c.key(PHASE_OUT_SECONDS, _tuck(base), 'in')
    return c


def clip_phase_in(sk):
    """Phase step, arriving: he lands low and wide, soaks it up and rises to the ready stance."""
    base = ready(sk)
    land = dict(lf=(0.24, -0.2), ltoe=285, rf=(-0.27, 0.34), rtoe=225,
                grip=V(-0.46, -0.16, 0.86), blade=V(-0.45, -0.75, 0.25), edge=V(0.2, -0.3, -0.9), cock=20,
                lhand=V(0.44, -0.2, 0.9))
    c = Clip()
    c.key(0.0, body(base, drop=0.26, lean=22, bend=18, nod=10, **land))
    c.key(0.07, body(base, drop=0.36, lean=26, bend=22, nod=4, **land), 'out')
    c.key(0.17, body(base, drop=0.3, lean=20, bend=14, **land), 'io')
    c.key(PHASE_IN_SECONDS, base, 'io')
    return c


def clip_spawn(sk):
    """Waking in the rig: he hangs slumped, stirs, then straightens and steps into the ready stance."""
    base = ready(sk)
    together = dict(lf=(0.13, 0.05), ltoe=276, rf=(-0.13, 0.05), rtoe=264)
    hang = dict(drop=0.07, lean=6, bend=40, nod=36, tilt=-4,
                grip=V(-0.27, -0.2, 0.78), blade=V(0.12, -0.9, -0.4), edge=V(0, -0.4, -1), cock=0,
                elbow=V(-0.2, 0.6, -0.3), lhand=V(0.27, -0.2, 0.84), lelbow=V(0.2, 0.6, -0.3), lcurl=20)
    slumped = body(base, **hang, **together)
    stir = body(base, **{**hang, 'nod': 26, 'bend': 37, 'tilt': -2, 'lcurl': 50}, **together)
    rising = dict(drop=0.03, lean=3, bend=10, nod=8,
                  grip=V(-0.3, -0.24, 0.98), blade=V(0.15, -0.6, 0.5), edge=V(0, -0.7, -0.6), cock=20,
                  lhand=V(0.3, -0.24, 1.0))
    lf, rf = tuple(base.pos('foot_l')[:2]), tuple(base.pos('foot_r')[:2])
    mid = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    c = Clip()
    c.key(0.0, slumped)
    c.key(0.22, slumped, 'hold')
    c.key(0.3, stir, 'out')
    c.key(0.42, body(base, **{**hang, 'nod': 31, 'lcurl': 50}, **together), 'io')
    # up: the spine straightens and the head lifts
    c.key(0.62, body(base, **rising, **together), 'io')
    # the left foot steps forward, then the right foot back
    c.key(0.69, body(base, **{**rising, 'drop': 0.02}, lf=mid(together['lf'], lf), ltoe=272, llift=0.07,
                     rf=together['rf'], rtoe=264), 'lin')
    c.key(0.76, body(base, **{**rising, 'drop': 0.03, 'bend': 6}, lf=lf, ltoe=280, rf=together['rf'], rtoe=264), 'lin')
    c.key(0.83, body(base, **{**rising, 'drop': 0.02, 'bend': 3, 'nod': 2}, lf=lf, ltoe=280,
                     rf=mid(together['rf'], rf), rtoe=255, rlift=0.07), 'lin')
    # settle: a touch tall, then down into the stance
    c.key(0.9, body(base, drop=-0.012, bend=-3), 'lin')
    c.key(SPAWN_SECONDS, base, 'io')
    return c


SWING_SECONDS = (20 / 60, 20 / 60, 27 / 60)
SWING_HIT = (0.08, 0.08, 0.12)
DASH_SECONDS = 0.15
PHASE_OUT_SECONDS = 0.1
PHASE_IN_SECONDS = 0.3
SPAWN_SECONDS = 1.0

# the moments the contact sheets show (seconds); other clips get six evenly spaced frames
SHEET_TIMES = {
    'swing_1': (0.0, 0.04, SWING_HIT[0], 0.13, 0.2, SWING_SECONDS[0]),
    'swing_2': (0.0, 0.04, SWING_HIT[1], 0.13, 0.2, SWING_SECONDS[1]),
    'swing_3': (0.0, 0.055, 0.095, SWING_HIT[2], 0.17, SWING_SECONDS[2]),
    'spawn': (0.0, 0.3, 0.62, 0.69, 0.83, SPAWN_SECONDS),
    'phase_in': (0.0, 0.07, 0.12, 0.17, 0.23, PHASE_IN_SECONDS),
    'death': (0.0, 0.25, 0.5, 0.75, 1.0, DEATH_SECONDS),
    'hurt': (0.0, 0.035, HURT_PEAK, 0.13, 0.2, HURT_SECONDS),
}
# how much of the scene a contact sheet frame shows (metres across)
SHEET_SPAN = {'death': 3.6, 'dash': 2.9}

LIBRARY = ('Idle_Loop', 'Sprint_Loop', 'Hit_Chest', 'Death01')


def make_clips(sk, lib):
    """Every clip, by the name it has in replica.glb, as one pose per frame."""
    clips = {
        'idle': clip_idle(sk, lib),
        'run_fwd': clip_run(sk, lib, 'fwd'),
        'run_back': clip_run(sk, lib, 'back'),
        'run_left': clip_run(sk, lib, 'left'),
        'run_right': clip_run(sk, lib, 'right'),
        'swing_1': clip_swing_1(sk),
        'swing_2': clip_swing_2(sk),
        'swing_3': clip_swing_3(sk),
        'dash': clip_dash(sk),
        'phase_out': clip_phase_out(sk),
        'phase_in': clip_phase_in(sk),
        'hurt': clip_hurt(sk, lib),
        'death': clip_death(sk, lib),
        'spawn': clip_spawn(sk),
    }
    return {name: c.frames() for name, c in clips.items()}


def skeleton(rig):
    """The rig's skeleton, with how the right hand holds the cutter."""
    sk = Skel(rig)
    cutter = bpy.data.objects['arc_cutter'].matrix_world
    sk.grip = sk.rest_inv['hand_r'] @ cutter.to_quaternion()
    sk.grip_pos = sk.rest_inv['hand_r'] @ (cutter.translation - sk.head['hand_r'])
    return sk


def blade_tip(p):
    """Where the cutter's grip and blade tip are in a pose, ignoring any whole-body spin."""
    q = p.copy()
    q.yaw = 0.0
    hand = q.rot('hand_r')
    grip = q.pos('hand_r') + hand @ p.sk.grip_pos
    return grip, grip + (hand @ p.sk.grip) @ V(0, 0, BLADE_REACH)


def measure(sk, frames, scale):
    """The numbers replica.json carries, measured from the finished clips.

    hitTime: for the two side cuts, when the blade points straight ahead (it crosses the aim line);
    for the finisher, when the falling blade passes level. runSpeed: how fast a planted foot travels back
    under the body in run_fwd, in game units per second (`scale` is game units per metre): the
    ground speed at which that foot doesn't slide.
    """
    out = {'hitTime': [], 'duration': {n: (len(f) - 1) / FPS for n, f in frames.items()}}
    for name, value in (('swing_1', lambda g, t: t.x - g.x), ('swing_2', lambda g, t: g.x - t.x), ('swing_3', lambda g, t: g.z - t.z)):
        vals = [value(*blade_tip(p)) for p in frames[name]]
        # the first time the blade crosses: a follow-through may swing back over the line later
        hit = None
        for i in range(1, len(vals)):
            if vals[i - 1] < 0 <= vals[i]:
                hit = (i - 1 + (0 - vals[i - 1]) / (vals[i] - vals[i - 1])) / FPS
                break
        if hit is None:
            raise ValueError(f'{name}: the blade never crosses its hit line, so the clip has no hit frame. '
                             f'Check its key poses in clips.py.')
        out['hitTime'].append(hit)
    # run_fwd only: the other three runs carry the very same stride, turned to their own direction
    f = frames['run_fwd']
    v = []
    for s in 'lr':
        z = [p.pos(f'ball_{s}').z for p in f]
        y = [p.pos(f'foot_{s}').y for p in f]
        low = min(z)
        v += [(y[i + 1] - y[i]) * FPS for i in range(len(f) - 1) if z[i] < low + 0.012 and z[i + 1] < low + 0.012]
    out['runSpeed'] = (sum(v) / len(v) * scale, min(v) * scale, max(v) * scale, len(v))
    return out


def add_clips(rig, lib):
    """Writes every clip onto the rig. Returns (skeleton, {name: frames})."""
    bpy.context.scene.render.fps = FPS
    sk = skeleton(rig)
    frames = make_clips(sk, lib)
    for name, poses in frames.items():
        write_action(rig, name, poses)
    return sk, frames
