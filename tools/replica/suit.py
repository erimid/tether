"""The mech suit: materials, the banded shell, the undersuit and its seam lights, the breastplate,
the helmet with its visor, and the boots. Ported from the approved round 3 concept (mech4.py),
colour scheme Industrial. Everything is built in the rest pose.
"""
import math

import bmesh
import bpy
from mathutils import Vector

import body as B

LIGHT = (0.72, 0.86, 1.0)    # the suit lights in the file and the previews; the game colours them itself, from fx.json
RELIC = (0.62, 0.45, 1.0)    # the relic's violet
PLATE = (0.07, 0.072, 0.078)
ACCENT = (0.72, 0.42, 0.06)  # heavy-machinery yellow

SEAM_HALF_WIDTH = 0.009


# ---------------------------------------------------------------- materials
def _mat(name, base, rough, metal=0.0, emit=None, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 1.0   # the game drives the brightness from the link
    if alpha is not None:
        b.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND'
    return m


def materials():
    """The named materials the game looks up. Flat values: the game applies its own toon shading."""
    return {
        'plate': _mat('plate', PLATE, 0.52, 0.85),
        'accent': _mat('accent', ACCENT, 0.53, 0.8),
        'mech': _mat('mech', (0.03, 0.032, 0.036), 0.32, 0.95),
        'rod': _mat('rod', (0.75, 0.74, 0.72), 0.12, 1.0),
        'undersuit': _mat('undersuit', (0.035, 0.037, 0.042), 0.4, 0.9),
        'visor': _mat('visor', (0.25, 0.31, 0.38), 0.03, 0.0, alpha=0.12),
        'light': _mat('light', (0.05, 0.05, 0.06), 0.3, emit=LIGHT),
        'relic': _mat('relic', (0.05, 0.05, 0.06), 0.3, emit=RELIC),
        'blade': _mat('blade', (0.42, 0.44, 0.47), 0.22, 1.0),
    }


# ---------------------------------------------------------------- the cuts that split the shell into bands
def _nrm(*v):
    return Vector(v).normalized()


def cuts():
    """(point, normal, face filter on the face centre, glows?) for every seam. Values from the concept."""
    out = []

    def cut(p, n, f, glow=False):
        out.append((Vector(p), _nrm(*n), f, glow))

    cut((0, 0, 1.505), (0, 0, 1), lambda c: abs(c.x) < 0.14 and c.z > 1.42)          # neckline
    for sx in (1, -1):
        X = lambda c, a, b, sx=sx: a < sx * c.x < b
        # arm: shoulder cap, upper arm, elbow, forearm, wrist
        cut((sx * 0.205, 0, 1.46), (sx, 0, -0.35), lambda c, sx=sx, X=X: X(c, 0.15, 0.27) and c.z > 1.34)
        cut((sx * 0.33, 0, 1.46), (sx, 0, 0.25), lambda c, sx=sx, X=X: X(c, 0.25, 0.42))
        cut((sx * 0.43, 0, 1.46), (sx, 0, 0), lambda c, sx=sx, X=X: X(c, 0.38, 0.47))
        cut((sx * 0.50, 0, 1.46), (sx, 0, 0), lambda c, sx=sx, X=X: X(c, 0.47, 0.55))
        cut((sx * 0.685, 0, 1.46), (sx, 0, 0), lambda c, sx=sx, X=X: X(c, 0.64, 0.72))
        cut((sx * 0.58, 0, 1.40), (0, 0.3, 1), lambda c, sx=sx, X=X: X(c, 0.51, 0.67), True)     # forearm light seam
        # leg: hip line (angled), thigh side seam, knee, shin, ankle, toe
        cut((sx * 0.1, 0, 0.90), (-sx * 0.55, 0, 1), lambda c, sx=sx, X=X: X(c, -0.03, 0.26) and 0.74 < c.z < 1.0)
        cut((sx * 0.11, 0, 0.82), (0, 0, 1), lambda c, sx=sx, X=X: X(c, -0.03, 0.3) and 0.7 < c.z < 0.9)
        cut((sx * 0.17, 0, 0.7), (sx, 0, 0), lambda c, sx=sx, X=X: X(c, 0.12, 0.25) and 0.6 < c.z < 0.86, True)
        cut((sx * 0.114, 0, 0.60), (0, 0.25, 1), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and 0.54 < c.z < 0.66)
        cut((sx * 0.114, 0, 0.465), (0, -0.3, 1), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and 0.4 < c.z < 0.53)
        cut((sx * 0.114, 0, 0.14), (0, -0.4, 1), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and c.z < 0.22)
        cut((sx * 0.114, -0.05, 0.05), (0, -1, 0.6), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and c.z < 0.12)
        cut((sx * 0.114, -0.12, 0.3), (0, -1, 0), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and 0.16 < c.z < 0.44, True)  # shin light seam
        # chest: lower edge of the pectoral plate rising outward in a V
        cut((0, 0, 1.2), (-sx * 0.45, 0, 1), lambda c, sx=sx, X=X: X(c, 0.0, 0.2) and c.y < 0.0 and 1.1 < c.z < 1.36)
    for sx in (1, -1):
        X = lambda c, a, b, sx=sx: a < sx * c.x < b
        cut((sx * 0.39, 0, 1.46), (sx, 0, 0.1), lambda c, sx=sx, X=X: X(c, 0.34, 0.43))
        cut((sx * 0.6, 0, 1.46), (sx, 0, 0), lambda c, sx=sx, X=X: X(c, 0.55, 0.66))
        cut((sx * 0.114, 0, 0.72), (0, 0.15, 1), lambda c, sx=sx, X=X: X(c, -0.03, 0.27) and 0.66 < c.z < 0.8)
        cut((sx * 0.114, 0, 0.3), (0, -0.2, 1), lambda c, sx=sx, X=X: X(c, 0.0, 0.25) and 0.24 < c.z < 0.36)
    cut((0, 0, 1.05), (0, 0, 1), lambda c: c.y < 0.02 and abs(c.x) < 0.19 and 1.0 < c.z < 1.1)
    cut((0, 0, 1.16), (0, 0, 1), lambda c: c.y < 0.02 and abs(c.x) < 0.19 and 1.11 < c.z < 1.2)
    cut((0, 0.1, 1.05), (0, 0, 1), lambda c: c.y > 0.03 and 1.0 < c.z < 1.12)
    cut((0, 0, 1.11), (0, 0, 1), lambda c: c.y < 0.02 and abs(c.x) < 0.19 and 1.0 < c.z < 1.2)   # abs
    cut((0, 0, 1.0), (0, -0.2, 1), lambda c: abs(c.x) < 0.2 and 0.92 < c.z < 1.08)        # belt top
    cut((0, 0, 1.1), (1, 0, 0), lambda c: c.y < 0 and 1.0 < c.z < 1.2)                    # abs centre
    cut((0, 0.03, 1.2), (0, 1, 0), lambda c: abs(c.x) > 0.11 and 0.95 < c.z < 1.42 and abs(c.x) < 0.24)   # side seam
    cut((0, 0.1, 1.3), (1, 0, 0), lambda c: c.y > 0.03 and 0.95 < c.z < 1.52)             # spine
    cut((0, 0.1, 1.2), (0, 0.3, 1), lambda c: c.y > 0.03 and 1.12 < c.z < 1.28)            # back plates
    return out


def _islands(bm):
    """Connected groups of faces: each one is a plate."""
    seen = set()
    out = []
    for fa in bm.faces:
        if fa in seen:
            continue
        isl = []
        stack = [fa]
        seen.add(fa)
        while stack:
            x = stack.pop()
            isl.append(x)
            for e in x.edges:
                for y in e.link_faces:
                    if y not in seen:
                        seen.add(y)
                        stack.append(y)
        out.append(isl)
    return out


def _is_accent(c):
    """Which plates get the yellow paint, by plate centre: shoulders, elbows, knees, belt, toes, lower back."""
    return (0.2 < abs(c.x) < 0.34 and c.z > 1.36) or (0.43 < abs(c.x) < 0.5) or (0.46 < c.z < 0.6) \
        or (0.9 < c.z < 1.02 and abs(c.x) < 0.2) or (c.y < -0.06 and c.z < 0.06) or (c.y > 0.03 and 0.95 < c.z < 1.2)


def build_shell(body, mats):
    """A close shell copied from the body, relaxed, cut into bands that overlap like shingles."""
    sh = body.copy()
    sh.data = body.data.copy()
    sh.name = sh.data.name = 'shell'
    B.link(sh)
    bm = bmesh.new()
    bm.from_mesh(sh.data)
    # armour, not skin: relax the surface so muscle detail softens into shells, but never sink below the body
    orig = {v: (v.co.copy(), v.normal.copy()) for v in bm.verts}
    for _ in range(12):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        for v in bm.verts:
            o, n = orig[v]
            d = (o - v.co).dot(n)
            if d > 0:
                v.co += n * d
    bm.normal_update()
    cut_edges = set()
    for p, n, f, _g in cuts():
        faces = [fa for fa in bm.faces if f(fa.calc_center_median())]
        if not faces:
            continue
        geom = list({e for fa in faces for e in fa.edges}) + faces + list({v for fa in faces for v in fa.verts})
        r = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p, plane_no=n, dist=0.0005)
        for e in r['geom_cut']:
            if isinstance(e, bmesh.types.BMEdge):
                cut_edges.add(e)
    # drop the neck and head, the hands (gloves are undersuit), the soles and the chest under the breastplate
    def gone(c):
        return (abs(c.x) < 0.14 and c.z > 1.505) or c.z > 1.56 or abs(c.x) > 0.685 or c.z < 0.135 \
            or (c.y < -0.02 and 1.16 < c.z < 1.49 and abs(c.x) < 0.16)
    bmesh.ops.delete(bm, geom=[fa for fa in bm.faces if gone(fa.calc_center_median())], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    ce = [e for e in cut_edges if e.is_valid and not e.is_boundary]
    bmesh.ops.split_edges(bm, edges=ce)
    bmesh.ops.dissolve_degenerate(bm, dist=0.0008, edges=bm.edges)
    bm.normal_update()
    # pull plate edges in to open the seams (about 4 mm)
    moves = {}
    for v in bm.verts:
        if v.is_boundary:
            inner = [e.other_vert(v) for e in v.link_edges if not e.other_vert(v).is_boundary]
            if not inner:
                inner = [e.other_vert(v) for e in v.link_edges]
            c = sum((u.co for u in inner), Vector()) / len(inner)
            d = c - v.co
            moves[v] = v.co + d * min(0.6, 0.004 / max(d.length, 1e-6))
    for v, c in moves.items():
        v.co = c
    # straighten the plate edges: without this they zigzag along the body's triangles
    for _ in range(4):
        moves = {}
        for v in bm.verts:
            if v.is_boundary:
                nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                if len(nb) == 2:
                    moves[v] = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
        for v, c in moves.items():
            v.co = c
    # shingle lift: each plate rises toward one edge so it overlaps its neighbour
    plates = _islands(bm)
    lift = {}
    for isl in plates:
        grp = list({v for fa in isl for v in fa.verts})
        cx = sum((x.co for x in grp), Vector()) / len(grp)
        arm = abs(cx.x) > 0.2 and cx.z > 1.3
        key = (lambda p: -abs(p.x)) if arm else (lambda p: p.z)
        ks = [key(x.co) for x in grp]
        lo, hi = min(ks), max(ks)
        for x, k in zip(grp, ks):
            lift[x] = 0.007 * ((k - lo) / (hi - lo + 1e-6))
    for v in bm.verts:
        c = v.co
        o = 0.008 + lift[v]
        if 1.36 < c.z and 0.2 < abs(c.x) < 0.34:
            o += 0.006           # shoulders
        elif c.y < 0 and 1.2 < c.z < 1.5 and abs(c.x) < 0.2:
            o += 0.004           # chest
        elif 0.46 < c.z < 0.6:
            o += 0.005           # knees
        v.co = c + v.normal * o
    # paint, and one set of bone weights per plate so a plate moves as one piece and never stretches
    dfl = bm.verts.layers.deform.active
    for isl in plates:
        c = sum((x.calc_center_median() for x in isl), Vector()) / len(isl)
        acc = _is_accent(c)
        total = {}
        grp = list({v for fa in isl for v in fa.verts})
        for v in grp:
            for g, w in v[dfl].items():
                total[g] = total.get(g, 0.0) + w
        top = sorted(total.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        sharp = [(g, w * w) for g, w in top]            # lean toward the bone the plate mostly covers
        s = sum(w for _, w in sharp)
        for v in grp:
            v[dfl].clear()
            for g, w in sharp:
                if w / s > 0.02:
                    v[dfl][g] = w / s
        for x in isl:
            x.material_index = 1 if acc else 0
            x.smooth = True
    sh.data.materials.clear()
    bm.to_mesh(sh.data)
    bm.free()
    sh.data.materials.append(mats['plate'])
    sh.data.materials.append(mats['accent'])
    # thickness: outer face plus an edge rim. The inner face is never seen, so it is left out.
    so = sh.modifiers.new('solid', 'SOLIDIFY')
    so.thickness = 0.013
    so.offset = 1
    so.use_even_offset = False
    so.use_rim_only = True
    B.bake(sh, sharp=50)
    B.limit_weights(sh)
    return sh, len(plates)


def build_undersuit(body, mats):
    """The dark flexible suit under the plates: the body below the neck, hands included."""
    us = body.copy()
    us.data = body.data.copy()
    us.name = us.data.name = 'undersuit'
    B.link(us)
    B.delete_verts(us, lambda w, co: B.head_weight(w) > 0.6)
    B.weld(us)
    for v in us.data.vertices:
        v.co += v.normal * 0.0015
    us.data.materials.clear()
    us.data.materials.append(mats['undersuit'])
    return us


def build_seam_lights(us, mats):
    """Thin strips of light that show through the seams on the forearms, thighs and shins."""
    ob = us.copy()
    ob.data = us.data.copy()
    ob.name = ob.data.name = 'light_seams'
    B.link(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    planes = [(p, n, f) for p, n, f, g in cuts() if g]
    for p, n, f in planes:
        for side in (1, -1):
            faces = [fa for fa in bm.faces if f(fa.calc_center_median())]
            geom = list({e for fa in faces for e in fa.edges}) + faces + list({v for fa in faces for v in fa.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p + n * side * SEAM_HALF_WIDTH, plane_no=n, dist=0.0003)

    def on_seam(c):
        return any(f(c) and abs(n.dot(c - p)) < SEAM_HALF_WIDTH for p, n, f in planes)
    bmesh.ops.delete(bm, geom=[fa for fa in bm.faces if not on_seam(fa.calc_center_median())], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.006      # just under the plates' inner face
    for fa in bm.faces:
        fa.smooth = True
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.materials.clear()
    ob.data.materials.append(mats['light'])
    return ob


# ---------------------------------------------------------------- rigid hull pieces
def hull_piece(name, P, axis_a, axis_b, mat, pad=0.02, scale=(1, 1, 1), planar=0.05, bevel=0.006, sub=2):
    """Convex hull of body points, pushed away from the bone line by `pad`, bevelled and smoothed."""
    a = Vector(axis_a)
    ax = (Vector(axis_b) - a).normalized()
    bm = bmesh.new()
    vs = []
    ctr = sum(P, Vector()) / len(P)
    for p in P:
        c = a + ax * (p - a).dot(ax)
        r = p - c
        if r.length > 1e-6:
            p = c + r * (1 + pad / max(r.length, 0.02))
        d = p - ctr
        vs.append(bm.verts.new(ctr + Vector((d.x * scale[0], d.y * scale[1], d.z * scale[2]))))
    bmesh.ops.convex_hull(bm, input=vs)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(planar * 100), verts=bm.verts, edges=bm.edges)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = B.link(bpy.data.objects.new(name, me))
    me.materials.append(mat)
    bv = ob.modifiers.new('bev', 'BEVEL')
    bv.width = bevel
    bv.segments = 2
    bv.limit_method = 'ANGLE'
    bv.angle_limit = math.radians(30)
    s = ob.modifiers.new('sub', 'SUBSURF')
    s.levels = s.render_levels = sub
    return ob


def build_breastplate(body, rig, mats):
    """One hard convex plate over the chest, with the relic's violet slit down the middle."""
    W = B.wmap(body)
    BP = B.pts(body, W, ['spine_03', 'spine_02', 'clavicle_l', 'clavicle_r'], 0.3,
               test=lambda p: p.y < -0.0 and 1.19 < p.z < 1.5 and abs(p.x) < 0.18)
    a, b = B.bone_ends(rig, 'spine_03')
    plate = hull_piece('breastplate', BP, a - Vector((0, 0, 0.15)), b, mats['plate'], pad=0.022, planar=0.02)
    B.bake(plate, tris=520)
    fy = min(p.y for p in BP) - 0.024
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, fy, 1.36))
    slit = bpy.context.active_object
    slit.scale = (0.008, 0.012, 0.17)
    slit.name = slit.data.name = 'relic_chest'
    slit.data.materials.append(mats['relic'])
    return plate, slit


def build_helmet(body, rig, mats):
    """A rounded shell around the head with a wide clear visor from brow to chin."""
    W = B.wmap(body)
    H = B.pts(body, W, ['Head', 'neck_01'], 0.5, test=lambda p: p.z > 1.55)
    ha, hb = B.bone_ends(rig, 'Head')
    helm = hull_piece('helmet', H, ha, hb, mats['plate'], pad=0.028, scale=(1.04, 1.1, 1.0), planar=0.0, bevel=0.004)
    hc = sum(H, Vector()) / len(H)
    B.bake(helm, tris=1500)
    # the visor opening: a big ellipsoid scooped out of the front
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(hc.x, hc.y - 0.15, hc.z - 0.012), segments=40, ring_count=20)
    cu = bpy.context.active_object
    cu.scale = (0.15, 0.13, 0.112)
    glass = helm.copy()
    glass.data = helm.data.copy()
    glass.name = glass.data.name = 'visor'
    B.link(glass)
    glass.data.materials.clear()
    glass.data.materials.append(mats['visor'])
    for ob, op in ((helm, 'DIFFERENCE'), (glass, 'INTERSECT')):
        bo = ob.modifiers.new('visorcut', 'BOOLEAN')
        bo.operation = op
        bo.object = cu
        bo.solver = 'EXACT'
    B.bake(helm, beauty=True)
    B.bake(glass, sharp=None, beauty=True)
    # the glass is only the outer face of that plug: drop the faces that lie on the scoop
    inv = cu.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(glass.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (inv @ f.calc_center_median()).length > 0.985], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(glass.data)
    bm.free()
    bpy.data.objects.remove(cu)
    hx = max(abs(p.x) for p in H) * 1.04 + 0.026
    return helm, glass, hc, hx


def build_boots(body, rig, mats):
    """Boot and toe-cap hulls: (object, bone) pairs."""
    W = B.wmap(body)
    out = []
    for sx, s in ((1, 'l'), (-1, 'r')):
        for nm, bone, bones, test, mat, pad, tris in (
                ('boot', 'foot_' + s, ['foot_' + s, 'ball_' + s, 'calf_' + s],
                 lambda p: p.z < 0.15 and p.y > -0.07, mats['accent'], 0.016, 320),
                ('toe', 'ball_' + s, ['ball_' + s, 'foot_' + s],
                 lambda p: p.y < -0.05 and p.z < 0.08, mats['plate'], 0.02, 220)):
            PP = B.pts(body, W, bones, 0.3, test)
            a, b = B.bone_ends(rig, bone)
            ob = hull_piece(f'{nm}_{s}', PP, a, b, mat, pad=pad, planar=0.0)
            B.bake(ob, tris=tris)
            out.append((ob, bone))
    return out
