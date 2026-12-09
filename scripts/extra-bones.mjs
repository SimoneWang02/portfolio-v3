// Adds the bones Mixamo's skeleton doesn't have, and hangs the mesh from them:
//  - four for the hair and one for the hood, which bounce (src/chibi/jiggle-parts.js lists them, src/chibi/jiggle.js
//    springs them);
//  - one for each eyebrow, which the face's expressions move (src/chibi/expressions.js).
//
// Hair: the dark paint that can be reached from the crown without crossing skin (the hoodie is as dark, and
// the hood's rim comes right up under the hair at the back, so colour and height can't tell the two apart;
// the neck between them can), with the skin-painted undersides of its locks. It is free to move:
//  - the further a strand has run from the crown, so the cap stays put on top and the fringe, the side locks
//    and the nape move most;
//  - the further, along the surface, it is from skin. Where hair lies flat on the head (the hairline, round
//    the ears, the nape) it is rooted and stays, and the skin next to it never moves; a lock that hangs clear
//    of the forehead is a long way round from the skin under it, and swings.
// Round the head the hair is shared between four bones (front, back, left, right), each taking cos² of the
// angle to its own direction: the shares always add up to 1, and no more than two are ever in play. All four
// turn about the middle of the head, so the hair slides over the skull and can't sink into it.
// Hood: the hoodie's cloth behind the neck, freer toward the rim and away from the neck's skin. It turns about
// the base of the neck.
// Drawstrings: scripts/blender/sculpt.py lifts each off the chest as a piece of its own; the two pieces on the
// front of the chest are found by that. Each hangs from its top, which stays with the chest, and swings
// more the further down it is. It turns about its top.
// Brows: the dark paint of each brow moves whole, and the skin round it follows less the further it is from
// the brow over the surface, reaching nothing well short of the eye below (the lids have their own shapes) and
// at the hair above. They too turn about the middle of the head, so a brow slides over the forehead.
// Each bone carries, in its extras, where its part's weight sits from it (`tip`): the point the spring moves,
// and the middle of a brow.
// usage: node scripts/extra-bones.mjs <in.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { JIGGLE } from "../src/chibi/jiggle-parts.js";
import { BROWS } from "../src/chibi/face-parts.js";

const [, , src, out] = process.argv;

// places are fractions of the bounding box (x screen left to right, y feet to top, z back to front), as in
// src/chibi/face-landmarks.json; distances are in mesh units (the chibi is about 1 tall)
const CROWN = [0.5, 0.99, 0.36];       // where the strands fan out from (looks.js: HAIR_CROWN)
const HEAD_MIDDLE = [0.5, 0.815, 0.5]; // the hair bones' pivot
const HAIR_FREE = [0.12, 0.32];        // distance from the crown: fixed up to the first, fully free by the second
const ROOTED = [0.003, 0.03];          // distance over the surface from skin: rooted up to the first, free by the second
const HAIR_DARK = 0.065;               // linear luminance under which paint on the head is hair
const HAIR_FROM = 0.596;               // no hair below this height
const LOBES = { hairFront: 0, hairR: Math.PI / 2, hairBack: Math.PI, hairL: -Math.PI / 2 }; // angle round the head, from the front toward screen right
const NECK_BASE = [0.5, 0.515, 0.42];  // the hood bone's pivot
const HOOD_Y = [0.515, 0.6];           // the hood is free from the first height up to the second (its rim)
const HOOD_BACK = [0.455, 0.31];       // and from the first depth back to the second (z fractions: behind the neck)
const HOOD_DARK = 0.12;
const STRING_FREE = [0.0, 0.35];       // share of a drawstring's length down from its top: fixed at the first, free by the second
// each brow's box on the front of the face (L / R: screen left / right), as looks.js boxes them, less the lash
// line under it
const BROW_BOX = { browL: [0.296, 0.456], browR: [0.535, 0.702], y: [0.754, 0.804], z: [0.69, 0.93] };
const BROW_DARK = 0.09;
const BROW_REACH = 0.03;               // how far over the skin a brow takes it along
const BROW_DOWN = 1.8;                 // and how many times shorter that is downward: it runs out at the lash line
const BROW_OFF_HAIR = [0.001, 0.01];   // skin this close to hair (over the surface) stays with the head

const doc = await new NodeIO().read(src);
const root = doc.getRoot();
const skin = root.listSkins()[0];
const joints = skin.listJoints(), names = joints.map((j) => j.getName());
const prim = root.listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute("POSITION").getArray(), N = prim.getAttribute("NORMAL").getArray(), UV = prim.getAttribute("TEXCOORD_0").getArray();
const J = prim.getAttribute("JOINTS_0").getArray(), W = prim.getAttribute("WEIGHTS_0").getArray();
const I = prim.getIndices().getArray();
const n = P.length / 3;

const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
const at = (f) => f.map((v, k) => lo[k] + v * (hi[k] - lo[k]));
const frac = (i, k) => (P[i * 3 + k] - lo[k]) / (hi[k] - lo[k]);
const sstep = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const ramp = (v, [a, b]) => sstep((v - a) / (b - a));

// ---- the painted colour at each vertex ----
const { data: T, info } = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = new Float32Array(n), skinPaint = new Uint8Array(n);
for (let i = 0; i < n; i++) {
  const x = Math.min(info.width - 1, Math.max(0, Math.floor(UV[i * 2] * info.width))), y = Math.min(info.height - 1, Math.max(0, Math.floor(UV[i * 2 + 1] * info.height)));
  const o = (y * info.width + x) * 3, r = lin(T[o]), g = lin(T[o + 1]), b = lin(T[o + 2]);
  lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  skinPaint[i] = (r - g) / Math.max(r, 1e-3) > 0.29 && lum[i] > 0.1 ? 1 : 0;   // (as looks.js tells skin)
}

// ---- points: vertices at the same place (the texture's seams double them) share one, so nothing tears ----
const point = new Uint32Array(n), seen = new Map();
for (let i = 0; i < n; i++) {
  const key = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  if (!seen.has(key)) seen.set(key, seen.size);
  point[i] = seen.get(key);
}
const np = seen.size, first = new Int32Array(np).fill(-1);
for (let i = n - 1; i >= 0; i--) first[point[i]] = i;
const near = Array.from({ length: np }, () => new Set());
for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
  const a = point[I[t + k]], b = point[I[t + (k + 1) % 3]];
  if (a !== b) { near[a].add(b); near[b].add(a); }
}
// a point is dark, or skin, if any of its vertices is painted so
const darkAt = (limit) => { const d = new Uint8Array(np); for (let i = 0; i < n; i++) if (lum[i] < limit) d[point[i]] = 1; return d; };
const skinAt = new Uint8Array(np);
for (let i = 0; i < n; i++) if (skinPaint[i]) skinAt[point[i]] = 1;

// the face's own dark paint (eyes, nostrils, mouth, brows), as looks.js boxes it
function faceFeature(i) {
  const x = frac(i, 0), y = frac(i, 1), z = frac(i, 2), ax = Math.abs(x - 0.5);
  if (z < 0.69) return false;
  if (y < 0.752 && ax < 0.215) return true;
  return y > 0.744 && y < 0.796 && z < 0.93 && ((x > 0.296 && x < 0.456) || (x > 0.535 && x < 0.702));
}

// the underside of a lock, which is painted as skin (face.js repaints it as hair by the same rule: hairUnderside)
function underside(i) {
  const x = frac(i, 0), y = frac(i, 1), z = frac(i, 2), side = Math.sign(x - 0.5);
  const fringe = Math.max(ramp(-N[i * 3 + 1], [0.25, 0.5]), ramp(-N[i * 3 + 2], [0.1, 0.35])) * ramp(y, [0.76, 0.775]);
  const temple = ramp(-N[i * 3] * side, [0.3, 0.55]) * ramp(Math.abs(x - 0.5), [0.19, 0.21]) * ramp(y, [0.66, 0.68]);
  return Math.max(fringe, temple) * ramp(z, [0.6137, 0.7175]) > 0.5;
}

// ---- hair: dark paint on the head (and the undersides of its locks), reachable from the crown ----
const crown = at(CROWN), dist = (i, p) => Math.hypot(P[i * 3] - p[0], P[i * 3 + 1] - p[1], P[i * 3 + 2] - p[2]);
const hairDark = darkAt(HAIR_DARK);
for (let i = 0; i < n; i++) if (underside(i)) hairDark[point[i]] = 1;
for (let i = 0; i < n; i++) if (frac(i, 1) < HAIR_FROM || faceFeature(i)) hairDark[point[i]] = 0;
let seed = -1;
for (let p = 0; p < np; p++) if (hairDark[p] && (seed < 0 || dist(first[p], crown) < dist(first[seed], crown))) seed = p;
const hair = new Float32Array(np);
{
  const queue = [seed]; hair[seed] = 1;
  for (let q = 0; q < queue.length; q++) for (const b of near[queue[q]]) if (hairDark[b] && !hair[b]) { hair[b] = 1; queue.push(b); }
  let low = Infinity;
  for (const p of queue) low = Math.min(low, frac(first[p], 1));
  console.log(`hair: ${queue.length} of ${np} points, down to ${low.toFixed(3)} of the height`);
}

// ---- hood: the hoodie's cloth behind the neck ----
const hood = new Float32Array(np), hoodDark = darkAt(HOOD_DARK);
let hoodCount = 0;
for (let p = 0; p < np; p++) {
  const i = first[p];
  if (!hoodDark[p] || skinAt[p] || hair[p] || frac(i, 1) < HOOD_Y[0] - 0.02 || frac(i, 1) > HOOD_Y[1] + 0.02 || frac(i, 2) > HOOD_BACK[0] + 0.03) continue;
  hood[p] = 1; hoodCount++;
}
console.log(`hood: ${hoodCount} points`);

// how far each point of a part is, over the surface, from the nearest point of `from` (Dijkstra along the edges).
// `down`: how many times longer a step counts for the part of it that goes downward.
function surfaceDistance(inPart, from, down = 1) {
  const d = new Float32Array(np).fill(Infinity), heap = [];
  const push = (p, v) => { let k = heap.push([v, p]) - 1; while (k > 0) { const up = (k - 1) >> 1; if (heap[up][0] <= v) break; [heap[k], heap[up]] = [heap[up], heap[k]]; k = up; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) { let m = k; for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === k) break; [heap[k], heap[m]] = [heap[m], heap[k]]; k = m; }
    }
    return top;
  };
  for (let p = 0; p < np; p++) if (from[p]) { d[p] = 0; push(p, 0); }
  while (heap.length) {
    const [v, p] = pop();
    if (v > d[p]) continue;
    for (const b of near[p]) {
      if (!inPart[b]) continue;
      const step = dist(first[b], [P[first[p] * 3], P[first[p] * 3 + 1], P[first[p] * 3 + 2]]);
      const w = v + step + (down - 1) * Math.max(0, P[first[p] * 3 + 1] - P[first[b] * 3 + 1]);
      if (w < d[b]) { d[b] = w; push(b, w); }
    }
  }
  return d;
}
const notHair = hair.map((v) => (v ? 0 : 1));
const hairRoot = surfaceDistance(hair, notHair);
const hoodRoot = surfaceDistance(hood, Uint8Array.from(hood, (v, p) => (!v && (skinAt[p] || hair[p]) ? 1 : 0)));

// ---- brows: each brow's dark paint, and the skin round it ----
const skinFromHair = surfaceDistance(notHair, hair);
const browDark = darkAt(BROW_DARK), browW = {};
for (const name of BROWS) {
  const core = new Uint8Array(np);
  let count = 0;
  for (let p = 0; p < np; p++) {
    const i = first[p], x = frac(i, 0), y = frac(i, 1), z = frac(i, 2);
    if (browDark[p] && !hair[p] && x > BROW_BOX[name][0] && x < BROW_BOX[name][1] && y > BROW_BOX.y[0] && y < BROW_BOX.y[1] && z > BROW_BOX.z[0] && z < BROW_BOX.z[1]) { core[p] = 1; count++; }
  }
  // the brow moves whole. Its painted edge runs between vertices (the mesh is coarse here: a vertex every
  // 0.005 or so), so the ring of points round the dark ones is part of it: otherwise the edge smears.
  const solid = Uint8Array.from(core);
  for (let p = 0; p < np; p++) if (core[p]) for (const b of near[p]) if (!hair[b]) solid[b] = 1;
  const d = surfaceDistance(notHair, solid, BROW_DOWN);
  // (where a brow's end runs in under a lock of hair it gives way to the hair smoothly, rather than tear from it)
  browW[name] = Float32Array.from(d, (v, p) => (solid[p] ? 1 : v < BROW_REACH ? 1 - sstep(v / BROW_REACH) : 0) * ramp(skinFromHair[p], BROW_OFF_HAIR));
  console.log(`${name}: ${count} points of brow`);
}

// ---- drawstrings: the pieces apart from the body, on the front of the chest ----
const piece = new Int32Array(np).fill(-1), pieces = [];
for (let p0 = 0; p0 < np; p0++) {
  if (piece[p0] >= 0) continue;
  const members = [p0]; piece[p0] = pieces.length;
  for (let q = 0; q < members.length; q++) for (const b of near[members[q]]) if (piece[b] < 0) { piece[b] = pieces.length; members.push(b); }
  pieces.push(members);
}
const strings = {};
for (const members of pieces) {
  const ys = members.map((p) => frac(first[p], 1)), zs = members.map((p) => frac(first[p], 2));
  const midY = ys.reduce((a, b) => a + b) / ys.length, midZ = zs.reduce((a, b) => a + b) / zs.length;
  if (members.length < 40 || midY < 0.35 || midY > 0.55 || midZ < 0.6) continue;   // (the body, and specks)
  const x = members.reduce((s, p) => s + P[first[p] * 3], 0) / members.length;
  const top = Math.max(...members.map((p) => P[first[p] * 3 + 1])), bottom = Math.min(...members.map((p) => P[first[p] * 3 + 1]));
  const rim = members.filter((p) => P[first[p] * 3 + 1] > top - 0.004);
  const pivot = [0, 1, 2].map((k) => rim.reduce((s, p) => s + P[first[p] * 3 + k], 0) / rim.length);
  strings[x < 0 ? "stringL" : "stringR"] = { members, top, bottom, pivot };
}
for (const name of ["stringL", "stringR"]) if (!strings[name]) throw new Error(`no ${name}: scripts/blender/sculpt.py lifts the drawstrings off the chest`);

// ---- how free each point is, and which bones it hangs from ----
const middle = at(HEAD_MIDDLE), neck = at(NECK_BASE);
const parts = [...JIGGLE, ...BROWS.map((name) => ({ name, parent: "Head" }))]
  .map((def) => ({ ...def, pivot: strings[def.name]?.pivot ?? (def.name === "hood" ? neck : middle), w: new Float32Array(np), sum: 0, tip: [0, 0, 0] }));
const part = Object.fromEntries(parts.map((p) => [p.name, p]));
for (let p = 0; p < np; p++) {
  const i = first[p];
  const free = hair[p] * ramp(dist(i, crown), HAIR_FREE) * ramp(hairRoot[p], ROOTED);
  if (free > 0) {
    const angle = Math.atan2(P[i * 3] - middle[0], P[i * 3 + 2] - middle[2]);
    for (const [name, a] of Object.entries(LOBES)) part[name].w[p] = free * Math.max(0, Math.cos(angle - a)) ** 2;
  }
  part.hood.w[p] = hood[p] * ramp(hoodRoot[p], ROOTED) * ramp(frac(i, 1), HOOD_Y) * ramp(-frac(i, 2), [-HOOD_BACK[0], -HOOD_BACK[1]]);
  for (const name of BROWS) part[name].w[p] = browW[name][p];
}
for (const [name, { members, top, bottom }] of Object.entries(strings))
  for (const p of members) part[name].w[p] = ramp((top - P[first[p] * 3 + 1]) / (top - bottom), STRING_FREE);
for (const b of parts) for (let p = 0; p < np; p++) if (b.w[p] > 0) {
  const i = first[p];
  b.sum += b.w[p];
  for (let k = 0; k < 3; k++) b.tip[k] += b.w[p] * P[i * 3 + k];
}
for (const b of parts) {
  if (!(b.sum > 0)) throw new Error(`nothing hangs from ${b.name}`);
  b.tip = b.tip.map((v) => v / b.sum);
}

// ---- the bones ----
// (matrices are column-major, as glTF stores them; every bone here is rigid: a turn and a move)
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const rigidInverse = (m) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1;
  return o;
};
const apply = (m, v, w) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + w * m[12 + r]);
const IBM = Array.from(skin.getInverseBindMatrices().getArray());
const jointOf = {};
for (const b of parts) {
  const pj = names.indexOf(`mixamorig:${b.parent}`);
  if (pj < 0) throw new Error(`no bone ${b.parent} to hang ${b.name} from`);
  const world = Array.from(joints[pj].getWorldMatrix());
  // the mesh must sit where its bones were bound: a bone's world matrix times its inverse bind matrix is 1
  const one = mul(world, IBM.slice(pj * 16, pj * 16 + 16));
  if (one.some((v, k) => Math.abs(v - (k % 5 === 0 ? 1 : 0)) > 1e-4)) throw new Error(`${b.parent} isn't in its bind pose`);
  const inv = rigidInverse(world);
  const node = doc.createNode(b.name).setTranslation(apply(inv, b.pivot, 1))
    .setExtras({ tip: apply(inv, b.tip.map((v, k) => v - b.pivot[k]), 0).map((v) => +v.toFixed(5)) });
  joints[pj].addChild(node);
  skin.addJoint(node);
  jointOf[b.name] = IBM.length / 16;
  IBM.push(...rigidInverse(Array.from(node.getWorldMatrix())));
  const reach = Math.hypot(...b.tip.map((v, k) => v - b.pivot[k]));
  console.log(`${b.name.padEnd(9)} under ${b.parent}: ${b.sum.toFixed(0).padStart(5)} points' worth, its weight ${reach.toFixed(3)} from the pivot`);
}
skin.getInverseBindMatrices().setArray(new Float32Array(IBM));

// ---- the weights: a part's share comes off the bones a vertex already had ----
let moved = 0, squeezed = 0;
for (let i = 0; i < n; i++) {
  const p = point[i], mine = parts.filter((b) => b.w[p] > 0.004).map((b) => [jointOf[b.name], b.w[p]]);
  if (!mine.length) continue;
  const free = Math.min(1, mine.reduce((s, [, w]) => s + w, 0));
  const all = mine.slice();
  for (let k = 0; k < 4; k++) if (W[i * 4 + k] > 0) all.push([J[i * 4 + k], W[i * 4 + k] * (1 - free)]);
  all.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  if (all.length > 4) squeezed++;
  const kept = all.slice(0, 4), sum = kept.reduce((s, [, w]) => s + w, 0);
  for (let k = 0; k < 4; k++) { J[i * 4 + k] = kept[k]?.[0] ?? 0; W[i * 4 + k] = kept[k] ? Math.min(1, kept[k][1] / sum) : 0; }
  moved++;
}
console.log(`${moved} vertices hang from the new bones (${squeezed} had to drop their lightest bone to fit 4)`);

prim.getAttribute("JOINTS_0").setArray(J);
prim.getAttribute("WEIGHTS_0").setArray(W);
mkdirSync(dirname(out), { recursive: true });
await new NodeIO().write(out, doc);
