"""Models the headphones the chibi wears while a song is playing on Spotify (src/chibi/createChibi.js puts
them on), fitted to its own head: scripts/headset.mjs runs this and compresses the result into
public/chibi-headset.glb.

Over-ear, chunky and rounded like the chibi, in the colours of its other props (the laptop, the name tag):
- two cups, each a lathed profile: a plump cushion against the head (the ear goes inside it), a rounded shell,
  and on the outer face a ring of the page's blue round a shallow dome;
- a band over the hair, a rounded strip swept along one arc from cup to cup, with a pad under its top, and
  at each end a sleeve and the stem that slides out of it into the cup.

Nothing about the fit is typed in. The ears are found (what stands proud of the head, below the hair). Each cup
is centred on its ear, leans the way the head round it does, and sits as near as keeps the head out of its
cushion's flank. The band is, of the arcs from cup to cup that clear the hair, the one that stays nearest it
(over a strip wider than itself by how far the hair slides when it bounces: src/chibi/jiggle-parts.js), and its
pad comes down to the hair wherever the band stands off it. The two sides are averaged, so the headphones are
symmetric on a head that isn't quite.

Contact shading is baked into the vertex colours, with the head in the way, as scripts/bake-ao.mjs does for
the chibi: three.js multiplies COLOR_0 in on its own.

The model stays in the chibi's own space (the GLB's), where the head is at rest. Axes here are Blender's: z is
up and -y is forward (glTF +z). Lengths are the source model's (the chibi is 0.98 tall; the site doubles it).

usage: node scripts/blender/run.mjs scripts/blender/headset.py <out.glb> [folder for preview renders]
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402

out, *rest = common.args()
preview_dir = rest[0] if rest else None

# Tripo's export: tracked and never rebuilt, and no build stage reshapes the head (so a build running in
# another terminal can't change it under this script)
SOURCE = os.path.join(common.REPO, "models-src", "chibi-rigged-source.glb")

# colour (sRGB), roughness. Matte and without metal, as the chibi is.
LOOK = dict(
    shell=("#dfe3ea", 0.42),    # the laptop's soft white (src/chibi/laptop.js)
    pad=("#29292c", 0.85),      # the hoodie's charcoal: cushions, the band's pad, the stems
    accent=("#3b82f6", 0.36),   # --accent2 in src/styles.css
)

EAR = dict(
    Z=(0.60, 0.73),             # the height the ears are in (below the hair, above the jaw)
    RIM=0.012,                  # an ear's rim: its points this near the furthest out
    PROUD=0.012,                # the ear is what stands this far off the head round it
)
CUP = dict(
    R=0.077,                    # the shell's radius
    CUSHION=0.026, SHELL=0.033, # how thick each is, out from the head
    FIT=(0.05, 0.075),          # the head round the ear that the cup's plane is fitted to: this far from its middle
    TILT=0.2,                   # the most a cup leans to follow the head (slope)
    FLANK=0.5,                  # the cushion's widest part, this far through it: the head stays out of it
    AROUND=32,                  # segments round a cup
)
BAND = dict(
    WIDE=(0.036, 0.062),        # front to back: at the ends, over the top
    THICK=0.018,
    PAD=(0.24, 0.76),           # the pad under it: from and to (along the band, 0 .. 1)
    PAD_DEEP=(0.006, 0.024, 0.004),  # ... how far it stands down, at least and at most, and how far it presses into the hair
    ROOM=0.004,                 # the band itself stays this far off the hair over the pad
    CLEAR=0.004,                # how far the band's sides stay off the hair
    EVEN=0.01,                  # several shapes stay as near the hair: this favours the one that curves most evenly
    SLIDE=0.02,                 # the hair slides this far under it when it bounces (0.11 rad, 0.2 from the head's middle)
    SLEEVE=(0.035, 0.115),      # the sleeve at each end: from and to (along the band)
    STEM=(0.01, 0.0055),        # the stem out of it: half its width and thickness
    STEPS=26,                   # rings along each half
)
MAX_TRIANGLES = 10000

common.reset_scene()
arm, head = common.import_chibi(SOURCE)
assert arm.matrix_world.is_identity and head.matrix_world.is_identity, "the chibi isn't where its points say"
P = np.array([v.co for v in head.data.vertices])
bvh = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(f.vertices) for f in head.data.polygons])


def depth(p):
    """How far `p` is outside the head (-: inside it)."""
    co, normal, _i, dist = bvh.find_nearest(Vector(p))
    return dist if (Vector(p) - co).dot(normal) >= 0 else -dist


# ---------- the ears, and the plane each cup lies on ----------
def fit_side(sign):
    """The ear on the +x or -x side: its middle (y, z) and how far its points are from there, and which way the
    head round it faces, as the slopes of the plane |x| = a + b (y - y0) + c (z - z0) fitted to it."""
    band = (P[:, 2] > EAR["Z"][0]) & (P[:, 2] < EAR["Z"][1])
    rim = P[band & (sign * P[:, 0] > (sign * P[band, 0]).max() - EAR["RIM"])]
    y0, z0 = rim[:, 1].mean(), rim[:, 2].mean()
    for _ in range(2):   # (the rim is the back of the ear: fit round it, find the whole ear, and fit round that)
        rows = []
        for r in np.linspace(*CUP["FIT"], 5):
            for a in np.linspace(0, 2 * math.pi, 36, endpoint=False):
                y, z = y0 + r * math.cos(a), z0 + r * math.sin(a)
                hit = bvh.ray_cast(Vector((sign * 0.6, y, z)), Vector((-sign, 0, 0)))[0]
                if hit:
                    rows.append((y - y0, z - z0, sign * hit.x))
        rows = np.array(rows)
        keep = np.ones(len(rows), bool)
        for _ in range(3):  # least squares, twice more without what stands furthest off it (a lock of hair, the lobe)
            A = np.c_[np.ones(keep.sum()), rows[keep, :2]]
            (a, b, c), *_ = np.linalg.lstsq(A, rows[keep, 2], rcond=None)
            off = rows[:, 2] - (a + b * rows[:, 0] + c * rows[:, 1])
            keep = np.abs(off) < 1.5 * off[keep].std()
        # the ear: what stands proud of that plane, near it
        proud = sign * P[:, 0] - (a + b * (P[:, 1] - y0) + c * (P[:, 2] - z0))
        ear = P[(proud > EAR["PROUD"]) & (np.hypot(P[:, 1] - y0, P[:, 2] - z0) < CUP["FIT"][1]) & (sign * P[:, 0] > 0)]
        y0, z0 = (ear[:, 1].min() + ear[:, 1].max()) / 2, (ear[:, 2].min() + ear[:, 2].max()) / 2
    return dict(y=y0, z=z0, b=b, c=c, ear=ear)


sides = {s: fit_side(s) for s in (1, -1)}
for s, f in sides.items():
    e = f["ear"]
    print(f"ear {'+x' if s > 0 else '-x'}: {len(e)} points, y {e[:, 1].min():.3f} .. {e[:, 1].max():.3f}, z {e[:, 2].min():.3f} .. "
          f"{e[:, 2].max():.3f}, out to {np.abs(e[:, 0]).max():.4f}; the head round it slopes {f['b']:+.3f} back, {f['c']:+.3f} up")
assert abs(sides[1]["y"] - sides[-1]["y"]) < 0.02 and abs(sides[1]["z"] - sides[-1]["z"]) < 0.02, "the ears don't match"
mean = lambda k: (sides[1][k] + sides[-1][k]) / 2  # noqa: E731
X_MID = (sides[1]["ear"][:, 0].max() + sides[-1]["ear"][:, 0].min()) / 2
EAR_Y, EAR_Z = mean("y"), mean("z")
# (the head falls away to the neck under the ear faster than a cup can lean)
B_, C_ = (max(-CUP["TILT"], min(CUP["TILT"], mean(k))) for k in ("b", "c"))


def cup_frame(sign, a=None):
    """A cup's frame: where its cushion meets the head (the middle of that face), its axis out from the head,
    and the two directions across it (up the cup, and round to its front)."""
    n = Vector((sign, -B_, -C_)).normalized()
    up = (Vector((0, 0, 1)) - n * n.z).normalized()
    fore = n.cross(up) * sign
    return Vector((X_MID + sign * (A_ if a is None else a), EAR_Y, EAR_Z)), n, up, fore


def flank_clear(a):
    """With the cups `a` out from the middle: how far the head is from the widest part of either cushion (-: into it)."""
    worst = 1.0
    for sign in (1, -1):
        origin, axis, up, fore = cup_frame(sign, a)
        for k in range(48):
            t = 2 * math.pi * k / 48
            worst = min(worst, depth(origin + axis * CUP["CUSHION"] * CUP["FLANK"] + (up * math.cos(t) + fore * math.sin(t)) * (CUP["R"] - 0.002)))
    return worst


# the cups sit as near the head as leaves their cushions' flanks clear of it all the way round
A_ = next(a for a in np.arange(0.1, 0.25, 0.001) if flank_clear(a) >= 0)
print(f"cups: {A_:.3f} out from the middle, leaning {B_:+.3f} back and {C_:+.3f} up")


# ---------- building ----------
verts, faces, mats = [], [], []
MAT = {name: i for i, name in enumerate(LOOK)}


def rounded(ctrl, step=0.007, turn_step=0.5):
    """A polyline with its corners rounded. ctrl: [(x, y, corner radius, material of the stretch from here on)].
    Returns its points, and the material of the stretch after each."""
    pts, mat = [], []
    for i, (x, y, rad, m) in enumerate(ctrl):
        p = np.array([x, y])
        if rad <= 0 or i in (0, len(ctrl) - 1):
            pts.append(p); mat.append(m)
            continue
        u, v = np.array(ctrl[i - 1][:2]) - p, np.array(ctrl[i + 1][:2]) - p
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        half = math.acos(max(-1, min(1, u @ v))) / 2
        t = min(rad / math.tan(half), 0.49 * lu, 0.49 * lv)   # from the corner to where the arc starts
        rad = t * math.tan(half)
        mid = (u + v) / np.linalg.norm(u + v)
        centre = p + mid * rad / math.sin(half)
        a0, a1 = (math.atan2(*(q - centre)[::-1]) for q in (p + u * t, p + v * t))
        turn = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        n = max(1 if rad < 0.002 else 2, math.ceil(abs(turn) * rad / step), math.ceil(abs(turn) / turn_step))   # (a small corner: one cut)
        for k in range(n + 1):
            a = a0 + turn * k / n
            pts.append(centre + rad * np.array([math.cos(a), math.sin(a)])); mat.append(m)
    return pts, mat


def lathe(profile, mat, origin, axis, up, fore, around):
    """Turns a profile [(radius, distance along the axis)] round the axis. A point on the axis is one vertex."""
    rings = []
    for r, d in profile:
        base = len(verts)
        if r < 1e-6:
            verts.append(origin + axis * d)
            rings.append([base])
        else:
            for k in range(around):
                a = 2 * math.pi * k / around
                verts.append(origin + axis * d + (up * math.cos(a) + fore * math.sin(a)) * r)
            rings.append(list(range(base, base + around)))
    for (lo, hi), m in zip(zip(rings, rings[1:]), mat):
        for k in range(around):
            j = (k + 1) % around
            if len(lo) == 1 and len(hi) == 1:
                continue
            face = [lo[0], hi[j], hi[k]] if len(lo) == 1 else [lo[k], lo[j], hi[0]] if len(hi) == 1 else [lo[k], lo[j], hi[j], hi[k]]
            faces.append(face); mats.append(MAT[m])


def section(a, b, n=12, power=3.2):
    """A rounded rectangle 2a wide and 2b thick, as n points (a squircle)."""
    out_ = []
    for k in range(n):
        t = 2 * math.pi * (k + 0.5) / n
        c, s = math.cos(t), math.sin(t)
        out_.append((a * math.copysign(abs(c) ** (2 / power), c), b * math.copysign(abs(s) ** (2 / power), s)))
    return out_


def sweep(path, size, mat, cap=0.5, n=12, power=3.2):
    """A rounded strip along `path` [(point, tangent, inward)]: at each point its section is size(i) = (half width
    front to back, half thickness, how far its middle sits inward of the path). Both ends are domed over `cap`
    of their thickness' worth of length."""
    rings = []

    def ring(at, inward, a, b, shift):
        base = len(verts)
        for w, t in section(a, b, n, power):
            verts.append(at + Vector((0, 1, 0)) * w - inward * (t - shift))
        rings.append(list(range(base, base + n)))

    def dome(i, sign):
        at, tangent, inward = path[i]
        a, b, shift = size(i)
        steps = [math.radians(v) for v in ((75, 50, 25) if sign < 0 else (25, 50, 75))]
        for phi in steps:
            ring(at + tangent * sign * b * 2 * cap * math.sin(phi), inward, a * math.cos(phi) ** 0.6, b * math.cos(phi) ** 0.6, shift)
        return at + tangent * sign * b * 2 * cap + inward * shift

    tip0 = dome(0, -1)
    for i, (at, _tangent, inward) in enumerate(path):
        ring(at, inward, *size(i))
    tip1 = dome(len(path) - 1, 1)
    for lo, hi in zip(rings, rings[1:]):
        for k in range(n):
            j = (k + 1) % n
            faces.append([lo[k], hi[k], hi[j], lo[j]]); mats.append(MAT[mat])
    for tip, ring_, flip in ((tip0, rings[0], False), (tip1, rings[-1], True)):
        verts.append(tip)
        for k in range(n):
            j = (k + 1) % n
            faces.append([len(verts) - 1, ring_[j], ring_[k]] if flip else [len(verts) - 1, ring_[k], ring_[j]]); mats.append(MAT[mat])


# ---------- the cups ----------
R, CU, SH = CUP["R"], CUP["CUSHION"], CUP["SHELL"]
FACE = CU + SH   # the outer face
cup_profile, cup_mats = rounded([
    # the hollow the ear sits in, and the cushion round it: a fat ring, its crown against the head
    (0.0, 0.016, 0, "pad"),
    (0.036, 0.016, 0, "pad"),
    (0.036, 0.0, 0.013, "pad"),
    (R - 0.002, 0.0, 0.013, "pad"),
    (R - 0.002, CU - 0.001, 0.004, "pad"),
    # the crease where the cushion meets the shell
    (R - 0.008, CU, 0.0012, "shell"),
    (R, CU + 0.006, 0.005, "shell"),
    # the shell: round the shoulder onto the outer face
    (R, FACE, 0.017, "shell"),
    (R - 0.021, FACE + 0.0015, 0.0015, "shell"),
    # the ring: a bead standing off the face
    (R - 0.0225, FACE + 0.0005, 0.0012, "accent"),
    (R - 0.0235, FACE + 0.0048, 0.0035, "accent"),
    (R - 0.0345, FACE + 0.0048, 0.0035, "accent"),
    (R - 0.0355, FACE + 0.0005, 0.0012, "shell"),
    # the dome inside it
    *[(r, FACE + 0.0015 + 0.0045 * (1 - (r / (R - 0.037)) ** 2), 0, "shell") for r in np.linspace(R - 0.037, 0, 5)],
])
for sign in (1, -1):
    origin, axis, up, fore = cup_frame(sign)
    start = len(faces)
    lathe([tuple(p) for p in cup_profile], cup_mats, origin, axis, up, fore, CUP["AROUND"])
    if sign < 0:  # mirrored: turned inside out, so turn its faces back
        faces[start:] = [f[::-1] for f in faces[start:]]

# ---------- the band ----------
# It leaves the top of each cup's shell along the cup's own "up", and comes over the head as two mirrored
# curves (cubic Béziers) meeting level at the top. Of those that clear the hair, the one that stays nearest it is
# used (and of those about as near, the most evenly curved).
JOIN = CU + SH * 0.5      # how far out from the head the band enters the shell
origin, axis, up, fore = cup_frame(1)
J = origin + axis * JOIN + up * (R - 0.012)
BAND_Y = J.y
HALF = BAND["STEPS"]


def band_path(top, lean, flat):
    """The band's middle line, from the +x cup over to the -x one: [(point, tangent, inward)]."""
    apex = Vector((X_MID, BAND_Y, top))
    chord = (apex - J).length
    p0, p1, p2, p3 = J, J + up * chord * lean, apex + Vector((1, 0, 0)) * chord * flat, apex
    half = []
    for k in range(HALF + 1):
        t = k / HALF
        at = p0 * (1 - t) ** 3 + p1 * 3 * t * (1 - t) ** 2 + p2 * 3 * t * t * (1 - t) + p3 * t ** 3
        tan = ((p1 - p0) * (1 - t) ** 2 + (p2 - p1) * 2 * t * (1 - t) + (p3 - p2) * t * t).normalized()
        half.append((at, tan))
    line = half + [(Vector((2 * X_MID - at.x, at.y, at.z)), Vector((tan.x, tan.y, -tan.z))) for at, tan in reversed(half[:-1])]
    return [(at, tan, tan.cross(Vector((0, 1, 0)))) for at, tan in line]   # (inward: toward the head)


def along(i):
    return i / (2 * HALF)


def band_size(i):
    s = along(i)
    return BAND["WIDE"][0] + (BAND["WIDE"][1] - BAND["WIDE"][0]) * math.sin(math.pi * s) ** 0.8, BAND["THICK"]


def in_pad(i):
    return BAND["PAD"][0] < along(i) < BAND["PAD"][1]


def band_fit(path):
    """How far the band's underside is off the hair: (the least over the pad's stretch, the least along the sides,
    the mean of both)."""
    pad, side = [], []
    for i, (at, _tan, inward) in enumerate(path):
        wide, thick = band_size(i)
        for y in (-1, -0.5, 0, 0.5, 1):
            d = depth(at + inward * thick / 2 + Vector((0, y * (wide / 2 * 0.8 + BAND["SLIDE"]), 0)))
            (pad if in_pad(i) else side).append(d)
    return min(pad), min(side), float(np.mean(pad + side))


best = None
hair_top = P[:, 2].max()
for lean in (0.2, 0.3, 0.4, 0.5, 0.6, 0.7):
    for flat in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8):
        for top in np.arange(hair_top - 0.01, hair_top + 0.05, 0.002):   # the first (lowest) that clears, for this shape
            pad, side, gap = band_fit(band_path(top, lean, flat))
            if pad >= BAND["ROOM"] and side >= BAND["CLEAR"]:
                cost = gap + BAND["EVEN"] * abs(lean - flat)
                if best is None or cost < best[0]:
                    best = (cost, top, lean, flat, pad, side, gap)
                break
assert best, "no band clears the hair"
_cost, top, lean, flat, pad, side, gap = best
print(f"band: top {top:.4f} (hair {hair_top:.4f}), lean {lean}, flat {flat}; off the hair by {pad:.4f} at least over the pad's stretch, "
      f"{side:.4f} along the sides, {gap:.4f} on average")
path = band_path(top, lean, flat)

# The pad is soft: under each stretch of the band it comes down as far as the hair there, and presses into it a
# little. (The hair is higher on one side of the parting than the other, the band is the same both sides: the
# pad takes up the difference, charcoal on black hair.)
PAD_LO, PAD_HI, PAD_PRESS = BAND["PAD_DEEP"]
drops = []
for i, (at, _tan, inward) in enumerate(path):
    wide, thick = band_size(i)
    reach = [bvh.ray_cast(at + inward * thick / 2 + Vector((0, y * wide / 2 * 0.7, 0)), inward)[3] for y in (-1, -0.5, 0, 0.5, 1)]
    drops.append(min(PAD_HI, max(PAD_LO, min(d if d is not None else PAD_HI for d in reach) + PAD_PRESS)) if in_pad(i) else 0.0)
drops = np.convolve(np.pad(drops, 2, mode="edge"), np.ones(5) / 5, mode="valid")   # no steps in it


def pad_drop(i):
    """How far the pad stands down from the band there: thinning out to nothing at its two ends."""
    lo, hi = BAND["PAD"]
    s = (along(i) - lo) / (hi - lo)
    return float(drops[i]) * math.sin(math.pi * s) ** 0.3 if 0 < s < 1 else 0.0


at_ = lambda s: round(s * 2 * HALF)  # noqa: E731
lo = at_(BAND["SLEEVE"][0]) + 1          # (the band ends inside each sleeve; below it, only the stem goes on into the cup)
sweep(path[lo:len(path) - lo], lambda i: (band_size(i + lo)[0] / 2, BAND["THICK"] / 2, 0.0), "shell")
lo, hi = (at_(v) for v in BAND["PAD"])
sweep(path[lo:hi + 1], lambda i: (band_size(i + lo)[0] / 2 * 0.86, pad_drop(i + lo) / 2 + 0.003, BAND["THICK"] / 2 + pad_drop(i + lo) / 2 - 0.003), "pad",
      cap=1.5)
for a, b in (BAND["SLEEVE"], tuple(1 - v for v in BAND["SLEEVE"][::-1])):
    lo, hi = at_(a), at_(b)
    sweep(path[lo:hi + 1], lambda i: (band_size(i + lo)[0] / 2 + 0.004, BAND["THICK"] / 2 + 0.0035, 0.0), "shell", cap=0.35)
    lo, hi = (0, lo + 1) if a < 0.5 else (hi - 1, len(path) - 1)
    sweep(path[lo:hi + 1], lambda i: BAND["STEM"] + (0.0,), "pad", power=2)

# ---------- the mesh ----------
mesh = bpy.data.meshes.new("headset")
mesh.from_pydata([tuple(v) for v in verts], [], faces)
mesh.validate()
for name, (colour, rough) in LOOK.items():
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes["Principled BSDF"]   # (a new material comes with its nodes)
    rgb = [int(colour[k:k + 2], 16) / 255 for k in (1, 3, 5)]
    bsdf.inputs["Base Color"].default_value = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb] + [1]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0
    m.use_backface_culling = True   # every part is closed: one side to draw
    mesh.materials.append(m)
mesh.polygons.foreach_set("material_index", mats)
mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
mesh.update()
headset = bpy.data.objects.new("headset", mesh)
bpy.context.scene.collection.objects.link(headset)
triangles = sum(len(f.vertices) - 2 for f in mesh.polygons)
print(f"headset: {len(mesh.vertices)} points, {triangles} triangles")

# ---------- checks ----------
V = np.array(verts)
mat_of = np.full(len(V), -1)
for f, m in zip(faces, mats):
    mat_of[f] = np.maximum(mat_of[f], m)   # (a point on a seam counts as the later material: shell or accent over pad)
assert triangles <= MAX_TRIANGLES, f"{triangles} triangles: over the budget of {MAX_TRIANGLES}"
# 1. nothing white or blue is inside the head
hard = [i for i in range(len(V)) if mat_of[i] != MAT["pad"]]
worst = min(depth(V[i]) for i in hard)
assert worst >= 0, f"the shell is {-worst:.4f} inside the head"
# 2. each ear is inside its cup, well within the rim and short of the outer face
for sign in (1, -1):
    origin, axis, up, fore = cup_frame(sign)
    rel = sides[sign]["ear"] - np.array(origin)
    out_ = rel @ np.array(axis)
    across = np.linalg.norm(rel - np.outer(out_, np.array(axis)), axis=1)
    print(f"cup {'+x' if sign > 0 else '-x'}: the ear stands {out_.max():.4f} into it (of {FACE:.3f}), out to {across.max():.4f} from its axis "
          f"(of {R - 0.002:.3f})")
    assert across.max() < R - 0.008 and out_.max() < FACE - 0.012, "an ear shows past its cup"
print(f"checks passed: shell clear of the head by {worst:.4f}")

# ---------- contact shading, into the vertex colours ----------
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
scene.world = bpy.data.worlds.new("bake")
scene.world.light_settings.distance = 0.07
attr = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
mesh.color_attributes.active_color = attr
scene.render.bake.target = "VERTEX_COLORS"
bpy.context.view_layer.objects.active = headset
for o in scene.objects:
    o.select_set(o is headset)
bpy.ops.object.bake(type="AO")
col = np.zeros(len(mesh.vertices) * 4, np.float32)
attr.data.foreach_get("color", col)
ao = col.reshape(-1, 4)[:, 0]
print(f"baked shading: {ao.min():.2f} .. {ao.max():.2f}, mean {ao.mean():.2f}")
# (softened: three.js multiplies it into direct light too, where the chibi's own takes about half)
shade = 1 - 0.6 * (1 - np.clip(ao, 0, 1))
attr.data.foreach_set("color", np.c_[shade, shade, shade, np.ones_like(shade)].astype(np.float32).ravel())

# ---------- out ----------
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False,
                          export_animations=False, export_skins=False, export_morph=False)
print(f"exported {out} ({os.path.getsize(out) / 1e3:.0f} kB)")

if preview_dir:
    cam, _center, _height = common.setup_preview(arm, head, size=(700, 700))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 0.68
    aim = Vector((0.0, 0.0, 0.78))
    for name, d in [("front", (0, -1, 0)), ("q34", (0.6, -0.8, 0.15)), ("side", (1, 0, 0)), ("back", (0.35, 1, 0.2)), ("top", (0, -0.35, 1))]:
        cam.location = aim + Vector(d).normalized() * 3
        common.look_at(cam, aim)
        common.render(os.path.join(preview_dir, f"headset-{name}.png"))
