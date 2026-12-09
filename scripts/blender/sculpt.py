"""Reshapes Tripo's chibi where it looked least natural. This is the first stage of scripts/build-model.mjs, run
through scripts/sculpt.mjs.

- Drawstrings. They were fused to the chest along their length. Each is lifted off as a closed piece of its own
  (scripts/extra-bones.mjs hangs it from a bone of its own, so it swings). The chest behind it is remade flat
  and plain (and so is any of it that kept the paint of a string's side), each hole is closed, and the patch
  is smoothed onto the chest round it.
- Sleeves. The hands ran straight out of the sleeves, so hand and sleeve read as one. Each sleeve is cut just
  past where its black ends and flared into a cuff, with the wrist going in under it.
  (The fingers are left as Tripo made them: cutting the gaps between them open left flat walls, which showed
  as pale blades between the fingers once the hand spread for a high five.)
- The hood's V. A pale patch was painted at the bottom of it, above the drawstrings, and read as a gap in the
  hoodie. It is repainted hoodie black. The neck flared out into a ledge inside it, with a roll that drew a line
  like a collarbone: it is shaded as the neck above it is, so the neck runs into the hood without one
  (painted black, it had read as a ragged hole).

Tripo's mesh is one closed shell (the hands run straight into the sleeves), so nothing is hidden under a cuff
to uncover: the new rings are the only new surface. They have no texture of their own. Each new (or
repainted) face's UVs are laid over a small even patch of the right colour (skin, hoodie black). The rings'
skin weights blend from the hand's to the sleeve's.
(The shoes are left as Tripo made them: a lifted pant hem over a white sock and a shoe collar didn't look right.)

The bounding box doesn't move, which verify-model.mjs checks: nothing goes below the soles or past the hands. Axes here are Blender's: z is up and -y is forward (glTF +z).

usage: node scripts/blender/run.mjs scripts/blender/sculpt.py <in.glb> <out.glb>
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402

src, out = common.args()

SPREAD = 0.01   # UV per unit of distance on the new faces (a leg's ~0.1 spans 0.001 of the texture: 4 texels)

# The sleeves: each is cut across the forearm just past where its black ends (measured per arm), and the cuff
# flares out and forward over the wrist, which goes back into it. A ring is (how far along the forearm from the
# hand's loop to the sleeve's, how far across, drawn in by, moved along it by, colour).
SLEEVES = dict(
    PAST=0.003,                       # the cut, this far past the furthest black along the forearm
    REACH=0.055,                      # only geometry this near the forearm's axis (the sleeve and wrist, not the hip)
    BACK=0.08, AHEAD=0.03,            # ... and this far behind the cut and ahead of it
    PUSH=0.006,                       # the cuff's rim, pushed out over the wrist this far
    FLARE=0.2,                        # ... and opened by this fraction
    FALL=0.03,                        # both fading out over this far up the sleeve
    RINGS=[
        (0.0, 0.0, 0.22, 0.007, "skin"),   # the wrist, going back into the sleeve, narrower (clear of the sleeve)
        (0.0, 1.0, 0.25, 0.007, "black"),  # the floor inside the cuff, out to its inner wall
    ],
    LAST="black",                     # the cuff's inner wall, out to its rim
)

# The drawstrings: Tripo fused them to the chest along their length. Each is lifted off as its own closed piece
# (src/chibi/jiggle-parts.js swings it from its top; scripts/extra-bones.mjs hangs it from its bone): the
# points standing clear of the chest (whose surface is fitted, slice by slice across the front, without them),
# below where they disappear into the hood's V. Measured: they stand up to ~0.015 out, from 0.41 up to the V.
STRINGS = dict(
    X=((-0.034, -0.012), (0.012, 0.034)),  # glTF x: each string's lane
    UP=(0.39, 0.486),                 # glTF height: from below their tips up to the cut under the V
    CLEAR=0.0015,                     # how far a point stands out of the chest to be string
    SLICE=0.003,                      # the chest is fitted in slices this high, across |x| < 0.075
    OFF=0.0006,                       # how far each string is moved forward, clear of the chest
    EVEN=0.0005,                      # behind a string, the chest further in or out than this is remade
    FACING=0.3,                       # ... and so is any of it facing less forward than this
    LIGHT=1.15,                       # ... and any painted lighter than the chest by this ratio (the strings' sides)
    PASSES=10,                        # the patches, then smoothed in and out onto the chest this many times
)

# the pale patch at the bottom of the hood's V (glTF x, height, fwd): the box it's in
V_PATCH = dict(X=0.02, UP=(0.495, 0.512), FWD=(0.035, 0.065))
# ... and the skin at the bottom of the neck, inside it: Tripo flared it out into a ledge, with a little roll where
# it leaves the neck. Lit from above, the ledge shone and the roll drew a line across the neck like a collarbone.
# Its points stay where they are (smoothed, the roll only folds further), but it is shaded as if it faced straight
# out from the neck, as the neck above it does: fully from the second height down, blending in from the first.
NECK_BASE = dict(X=0.05, UP=(0.50, 0.525), FWD=(-0.01, 0.05), BLEND=(0.525, 0.515))

common.reset_scene()
arm, mesh = common.import_chibi(src)
assert mesh.matrix_world.is_identity, "expected the mesh at the origin, unscaled"
me = mesh.data

# the base colour texture, to find patches of each colour in
img = next(n.image for n in me.materials[0].node_tree.nodes
           if n.type == "TEX_IMAGE" and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links))
W, H = img.size
px = np.empty(W * H * 4, np.float32)
img.pixels.foreach_get(px)
px = px.reshape(H, W, 4)[:, :, :3]

bm = bmesh.new()
bm.from_mesh(me)
uvl = bm.loops.layers.uv.active
dl = bm.verts.layers.deform.active
fwd = lambda co: -co.y
mid = lambda f: f.calc_center_median()


def colour(face):
    uv = sum((l[uvl].uv for l in face.loops), Vector((0, 0))) / len(face.loops)
    return px[min(H - 1, int(uv.y * H)), min(W - 1, int(uv.x * W))]


def kind(c):
    lum, sat = c.mean(), c.max() - c.min()
    if c[0] > 0.7 and c[0] > c[2] + 0.2:
        return "skin"
    if sat > 0.08 and c[0] > c[2] + 0.05 and lum > 0.15:
        return "khaki"
    if lum > 0.6 and sat < 0.12:
        return "white"
    if 0.12 < lum < 0.45 and sat < 0.06:
        return "grey"
    if lum < 0.1 and sat < 0.05:
        return "black"
    return None


def spot(faces, want, r=6):
    """The UV, among the faces of colour `want` (None: any), whose surroundings (r texels each way) average that
    colour too and are the most even: the new faces sample a little patch round it."""
    best, score = None, math.inf
    for f in faces:
        if want and kind(colour(f)) != want:
            continue
        uv = sum((l[uvl].uv for l in f.loops), Vector((0, 0))) / len(f.loops)
        x, y = int(uv.x * W), int(uv.y * H)
        if not (r <= x < W - r and r <= y < H - r):
            continue
        win = px[y - r:y + r + 1, x - r:x + r + 1].reshape(-1, 3)
        if want and kind(win.mean(0)) != want:
            continue
        sd = win.std(0).sum()
        if sd < score:
            best, score = uv.copy(), sd
    assert best is not None, f"no even patch of {want} found"
    return best


def paint(face, uv):
    """Points the face's corners at the patch round `uv`, laid out as the face lies (projected on its own plane):
    the shader takes the normal map's directions from how the UVs change across a face, so corners that share
    one UV, or that line up, shade as noise."""
    t = face.normal.orthogonal().normalized()
    b = face.normal.cross(t)
    c = mid(face)   # (from the face's centre: from the origin, a face out at the hands lands well off the patch)
    for l in face.loops:
        l[uvl].uv = uv + Vector(((l.vert.co - c).dot(t), (l.vert.co - c).dot(b))) * SPREAD


def weights(v):
    return {g: w for g, w in v[dl].items() if w > 0}


def blend(a, b, t):
    out = {g: a.get(g, 0) * (1 - t) + b.get(g, 0) * t for g in set(a) | set(b)}
    top = sorted(out.items(), key=lambda kv: -kv[1])[:4]
    s = sum(w for _, w in top)
    return {g: w / s for g, w in top}


def smooth(e0, e1, x):
    t = min(1, max(0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def cut_and_bridge(name, region, origin, normal, axis, rings_spec, last, move, uv_for):
    """Cuts the faces inside `region` along the plane through `origin` across `normal`, into one closed loop
    round the limb (the innermost, if the plane crosses more). The side `normal` points to moves, through
    move(vert, distance from the plane, loop's centre); the other stays. The gap is bridged with rings
    (rings_spec: (share of the way along `axis` from the loop that stays to the one that moved, share of the way
    across, drawn in toward the axis by, moved along it by, colour); `last`: the colour from the last ring on)."""
    dist = lambda co: (co - origin).dot(normal)   # > 0: the side that moves
    across = lambda d: d - axis * d.dot(axis)    # the part of a vector square to the limb's axis
    # the importer keeps a point once per texture patch it's on: welded here so the cut runs round unbroken
    # (the UVs stay per corner, so the seams survive; the exporter splits the points again)
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if region(v.co)], dist=1e-6)
    faces = [f for f in bm.faces if all(region(v.co) for v in f.verts)]
    edges = list({e for f in faces for e in f.edges})
    verts = list({v for f in faces for v in f.verts})
    res = bmesh.ops.bisect_plane(bm, geom=verts + edges + faces, plane_no=normal.normalized(), plane_co=origin, dist=2e-5)
    on = {v for v in res["geom_cut"] if isinstance(v, bmesh.types.BMVert)}
    cuts = {e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge) and all(v in on for v in e.verts)}

    # the cut's pieces; the limb's is the innermost that closes
    loops, seen = [], set()
    for v0 in on:
        if v0 in seen:
            continue
        comp, todo = [], [v0]
        while todo:
            v = todo.pop()
            if v in seen:
                continue
            seen.add(v)
            comp.append(v)
            todo += [e.other_vert(v) for e in v.link_edges if e in cuts]
        loops.append(comp)
    loops = [c for c in loops if all(sum(1 for e in v.link_edges if e in cuts) == 2 for v in c)]
    assert loops, f"{name}: the cut doesn't close round the limb"
    mean = sum((v.co for v in on), Vector()) / len(on)
    ring = min(loops, key=lambda c: sum(across(v.co - mean).length for v in c) / len(c))
    loop = [e for e in cuts if all(v in set(ring) for v in e.verts)]
    assert all(sum(1 for e in v.link_edges if e in set(loop)) == 2 for v in ring), f"{name}: the cut isn't a closed loop"

    # split along it: each point on the cut becomes two, one for each side
    bmesh.ops.split_edges(bm, edges=loop)
    key = lambda co: tuple(round(c, 7) for c in co)
    spots = {key(v.co) for v in ring}
    on = [v for v in bm.verts if key(v.co) in spots]
    moves = lambda v: sum(dist(mid(f)) for f in v.link_faces) > 0
    stay = [v for v in on if not moves(v)]
    other = {key(v.co): v for v in on if moves(v)}
    assert len(stay) == len(other), f"{name}: the split left {len(stay)} and {len(other)} points"

    # the loop that stays, in order, each point paired with the one that was in the same place
    boundary = lambda v: [e.other_vert(v) for e in v.link_edges if e.is_boundary]
    ring = [stay[0]]
    while True:
        nxt = [u for u in boundary(ring[-1]) if u not in ring[-2:]]
        if not nxt or nxt[0] is ring[0]:
            break
        ring.append(nxt[0])
    assert len(ring) == len(stay), f"{name}: the cut's staying side isn't one loop"
    far = [other[key(v.co)] for v in ring]
    centre = sum((v.co for v in ring), Vector()) / len(ring)

    fixed, moved = set(ring), set(far)   # (the cut snaps to points up to 2e-5 off the plane, either side)
    for v in bm.verts:
        if v in moved or (region(v.co) and v not in fixed and dist(v.co) > 2e-5):
            moved.add(v)
            move(v, max(0, dist(v.co)), centre)

    # the new rings, from the loop that stays to the one that moved
    rings = []
    for tz, txy, inward, up, _ in rings_spec:
        r = []
        for a, b in zip(ring, far):
            d = b.co - a.co
            co = a.co + axis * (d.dot(axis) * tz) + across(d) * txy
            co -= across(co - centre) * inward
            co += axis * up
            v = bm.verts.new(co)
            v[dl].clear()
            for g, w in blend(weights(a), weights(b), tz).items():
                v[dl][g] = w
            r.append(v)
        rings.append(r)
    chain = [ring] + rings + [far]
    colours = [k for *_, k in rings_spec] + [last]

    # the faces between them, wound against the staying side's own faces along its edge (so they face outward)
    e0 = next(e for e in ring[0].link_edges if e.other_vert(ring[0]) is ring[1])
    forward = next(iter(e0.link_loops)).vert is ring[0]
    n = len(ring)
    for lo, hi, k in zip(chain, chain[1:], colours):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new([lo[j], lo[i], hi[i], hi[j]] if forward else [lo[i], lo[j], hi[j], hi[i]])
            f.smooth = True
            f.normal_update()
            paint(f, uv_for[k])
    print(f"{name}: cut {n} points round, {len(chain) - 1} new bands")
    return moved


black = spot([f for f in bm.faces if 0.40 < mid(f).z < 0.48 and 0.06 < mid(f).xy.length < 0.14], "black")

# ---- drawstrings ----
T = STRINGS
fresh = bm.verts.layers.int.new("fresh normal")   # (first: adding a layer drops the points already in hand)
# the chest's own black, beside the strings (the hoodie's black elsewhere is painted darker or lighter)
chest = spot([f for f in bm.faces if 0.042 < abs(mid(f).x) < 0.06 and 0.42 < mid(f).z < 0.47 and fwd(mid(f)) > 0.05], None)
# (welded first, as for the cuts: otherwise the texture's seams are holes too)
near_strings = lambda co: abs(co.x) < 0.08 and fwd(co) > 0.0 and T["UP"][0] - 0.02 < co.z < T["UP"][1] + 0.02
bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if near_strings(v.co)], dist=1e-6)

def chest_clearance(skip=()):
    """How far each point on the front of the chest stands out of it (the chest across each slice: a parabola,
    refitted without whatever stands off it), leaving out the points in `skip`."""
    front = [v for v in bm.verts if v not in skip and abs(v.co.x) < 0.075 and fwd(v.co) > 0.03
             and T["UP"][0] - 0.01 < v.co.z < T["UP"][1] + 0.01]
    out, z0 = {}, T["UP"][0] - 0.01
    while z0 < T["UP"][1] + 0.01:
        sl = [v for v in front if z0 <= v.co.z < z0 + T["SLICE"]]
        if len(sl) > 8:
            x = np.array([v.co.x for v in sl]); f = np.array([fwd(v.co) for v in sl])
            keep = np.ones(len(sl), bool)
            for _ in range(6):
                c = np.polyfit(x[keep], f[keep], 2)
                keep = f - np.polyval(c, x) < T["CLEAR"]
            out.update(zip(sl, f - np.polyval(c, x)))
        z0 += T["SLICE"]
    return out


clear = chest_clearance()
lane = lambda co: any(a < co.x < b for a, b in T["X"]) and T["UP"][0] < co.z < T["UP"][1]
string = {v for v, r in clear.items() if r > T["CLEAR"] and lane(v.co)}
fs = {f for f in bm.faces if all(v in string for v in f.verts)}
rim_of = lambda fs: [e for e in {e for f in fs for e in f.edges} if sum(1 for g in e.link_faces if g in fs) == 1]
# where the outline touches itself (two faces meeting at a corner only), the faces round that point join in,
# until each string's outline is one simple loop that can be closed
for _ in range(20):
    count = {}
    for e in rim_of(fs):
        for v in e.verts:
            count[v] = count.get(v, 0) + 1
    pinches = [v for v, k in count.items() if k > 2]
    if not pinches:
        break
    fs |= {f for v in pinches for f in v.link_faces if all(lane(u.co) for u in f.verts)}
assert not pinches, f"{len(pinches)} pinches left in the drawstrings' outlines"
faces = list(fs)
rim = rim_of(fs)
bmesh.ops.split_edges(bm, edges=rim)
# each string stands off the chest by a hair, so that later stages, which take points in the same place for one
# point (the texture's seams), don't sew it back on
lifted = {v for f in faces for v in f.verts}
for v in lifted:
    v.co.y -= T["OFF"]
# what's left on the chest in the lanes where it is uneven (the edges where the strings met it, their tips, which
# taper down onto it, their undersides, folded into it) goes, to be closed with the hole behind each string
behind = chest_clearance(skip=lifted)
# (and what kept the paint of a string's side: flat enough to stay, but a light streak once the string swings away)
light = T["LIGHT"] * px[min(H - 1, int(chest.y * H)), min(W - 1, int(chest.x * W))].mean()
rough = {f for f in bm.faces if lane(mid(f)) and fwd(mid(f)) > 0.03 and not any(v in lifted for v in f.verts)
         and (fwd(f.normal) < T["FACING"] or any(abs(behind.get(v, 0)) > T["EVEN"] for v in f.verts)
              or colour(f).mean() > light)}
bmesh.ops.delete(bm, geom=list(rough), context="FACES")
# then, as for the strings' outlines, the hole's: faces round a point where it touches itself, or jutting into
# it (open on two sides), go too, until it's one simple loop
for _ in range(20):
    edge = [e for e in bm.edges if e.is_boundary and not any(v in lifted for v in e.verts) and all(near_strings(v.co) for v in e.verts)]
    bad = {f for v in {v for e in edge for v in e.verts} if sum(e.is_boundary for e in v.link_edges) > 2 for f in v.link_faces}
    bad |= {f for e in edge for f in e.link_faces if sum(g.is_boundary for g in f.edges) >= 2}
    if not bad:
        break
    rough |= bad
    bmesh.ops.delete(bm, geom=list(bad), context="FACES")
# each string and the chest behind it now have a hole each, round where they met: closed, and painted
holes = [e for e in bm.edges if e.is_boundary and all(near_strings(v.co) for v in e.verts)]
filled = bmesh.ops.holes_fill(bm, edges=holes, sides=0)["faces"]
tris = bmesh.ops.triangulate(bm, faces=filled, quad_method="BEAUTY", ngon_method="BEAUTY")["faces"]
for f in tris:
    f.normal_update()
    # (holes_fill winds them either way: the chest's patch faces out of it, a string's back into it)
    facing = -1 if any(v in lifted for v in f.verts) else 1
    if fwd(f.normal) * facing < 0:
        f.normal_flip()
    paint(f, chest)
assert not [e for e in bm.edges if e.is_boundary and all(near_strings(v.co) for v in e.verts)], "a drawstring's hole didn't close"
# a patch spans its hole with no points inside, so where the outline dips in and out of the chest it creases:
# its points, and the chest's round them, are evened out, in and out only (the outline and texture stay put)
patch = {v for f in tris if not any(u in lifted for u in f.verts) for v in f.verts}
patch |= {e.other_vert(v) for v in patch for e in v.link_edges} - lifted
for _ in range(T["PASSES"]):
    bmesh.ops.smooth_vert(bm, verts=list(patch), factor=0.5, use_axis_x=False, use_axis_y=True, use_axis_z=False)
# their normals, the mesh's own per corner, are still the importer's: a point that was on a string's side faces
# as the side did, and creases the patch. Tagged, and reset after bmesh (below)
for v in patch:
    v[fresh] = 1
print(f"drawstrings: {len(rough)} faces of uneven chest remade, {len(faces)} faces lifted off it, {len(holes)} edges round the holes, closed with {len(tris)} triangles, {len(patch)} points smoothed")

# ---- sleeves ----
S = SLEEVES
for side in ("Left", "Right"):
    elbow = arm.matrix_world @ arm.data.bones[f"mixamorig:{side}ForeArm"].head_local
    wrist = arm.matrix_world @ arm.data.bones[f"mixamorig:{side}Hand"].head_local
    up_arm = (elbow - wrist).normalized()   # along the forearm, toward the elbow: the side that moves
    along = lambda co: (co - wrist).dot(-up_arm)   # past the wrist, toward the fingers
    off_axis = lambda co: ((co - wrist) - up_arm * (co - wrist).dot(up_arm)).length
    near = [f for f in bm.faces if off_axis(mid(f)) < S["REACH"] and -S["BACK"] < along(mid(f)) < S["AHEAD"]]
    end = max(along(mid(f)) for f in near if colour(f).mean() < 0.15)
    at = end + S["PAST"]
    origin = wrist - up_arm * at
    region = lambda co: off_axis(co) < S["REACH"] and at - S["BACK"] < along(co) < at + S["AHEAD"]
    uv_for = {"skin": spot([f for f in near if along(mid(f)) > at + 0.01], "skin"), "black": black}

    def flare(v, d, centre):
        """the cuff's end opens and reaches out over the wrist"""
        k = 1 - smooth(0, S["FALL"], d)
        r = (v.co - centre) - up_arm * (v.co - centre).dot(up_arm)
        v.co += r * (S["FLARE"] * k) - up_arm * (S["PUSH"] * k)

    moved = cut_and_bridge(f"{side} cuff", region, origin, up_arm, up_arm, S["RINGS"], S["LAST"], flare, uv_for)
    # the skin (and the seam) left between the sleeve's black and the cut is sleeve now: repainted, after the cut
    # (so no face that straddled it keeps a sliver of skin on the cuff)
    warm = lambda c: c[0] > c[2] + 0.05 and c[0] > 0.12   # skin, and the seam (pale to rust): the sleeve is a neutral black
    corners = lambda f: [px[min(H - 1, int(l[uvl].uv.y * H)), min(W - 1, int(l[uvl].uv.x * W))] for l in f.loops]
    seam = {f for v in moved for f in v.link_faces
            if all(u in moved for u in f.verts) and any(warm(c) for c in [colour(f)] + corners(f))}
    for f in seam:
        paint(f, black)
    print(f"{side} sleeve: ended {end:.4f} past the wrist, {len(seam)} faces of seam repainted")

# ---- the hood's V ----
V = V_PATCH
in_v = lambda c: abs(c.x) < V["X"] and V["UP"][0] < c.z < V["UP"][1] and V["FWD"][0] < fwd(c) < V["FWD"][1]
pale = [f for f in bm.faces if in_v(mid(f)) and colour(f).mean() > 0.2 and kind(colour(f)) not in ("khaki", "skin")]
for f in pale:
    paint(f, black)
N = NECK_BASE
in_base = lambda co: abs(co.x) < N["X"] and N["UP"][0] < co.z < N["UP"][1] and N["FWD"][0] < fwd(co) < N["FWD"][1]
neck_skin = [f for f in bm.faces if in_base(mid(f)) and kind(colour(f)) == "skin"]
# (the pale patch ran on behind the V onto the skin, where it showed as a pale speck: it becomes the neck's skin)
speck = [f for f in bm.faces if in_base(mid(f)) and kind(colour(f)) == "khaki" and colour(f).mean() > 0.5]
neck_paint = spot(neck_skin, "skin")
for f in speck:
    paint(f, neck_paint)
neck_skin += speck
neck = arm.matrix_world @ arm.data.bones["mixamorig:Neck"].head_local   # (its axis: out from it is level, out of the neck)
print(f"hood's V: {len(pale)} pale faces repainted, {len(speck)} of the speck behind it, {len(neck_skin)} at the bottom of the neck shaded as the neck")

bad = [e for e in bm.edges if len(e.link_faces) > 2]
assert not bad, f"{len(bad)} edges with more than two faces"
bm.normal_update()
bm.faces.index_update()
base = {f.index for f in neck_skin}
bm.to_mesh(me)
bm.free()
me.update()
# the drawstring patches' corners (tagged above) face as the surface they're on now: (0, 0) is no custom normal
corner_vert = np.empty(len(me.loops), np.int32)
me.loops.foreach_get("vertex_index", corner_vert)
tagged = np.empty(len(me.vertices), np.int32)
me.attributes["fresh normal"].data.foreach_get("value", tagged)
custom = me.attributes["custom_normal"].data
for i in np.flatnonzero(tagged[corner_vert]):
    custom[i].value = (0, 0)
me.attributes.remove(me.attributes["fresh normal"])
me.update()
# (the normals are the mesh's own, set per corner, so they go after bmesh, which would recompute them)
normals = [c.vector for c in me.corner_normals]
for p in me.polygons:
    if p.index in base:
        for i in p.loop_indices:
            co = me.vertices[me.loops[i].vertex_index].co
            away = Vector((co.x - neck.x, co.y - neck.y, 0)).normalized()
            normals[i] = normals[i].lerp(away, smooth(*N["BLEND"], co.z)).normalized()
me.normals_split_custom_set(normals)

bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_skins=True,
                          export_animations=False, export_morph=True, export_attributes=True)
print(f"wrote {out}")
