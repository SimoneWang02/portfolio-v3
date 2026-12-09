// Gives the chibi's face parts that really move. Tripo's mesh is one closed skin with the eyes and mouth
// sculpted and painted on, and no face bones or blendshapes. This stage:
//  - refines the mesh around the eyes and the mouth, so it can bend smoothly there
//  - slits it just under each upper lash line, just above each lower lid, and along the lip crease
//  - adds the inside of the mouth (a roof and a floor, with the tongue) and two rows of teeth, all hidden
//    inside the head until the mouth opens
//  - adds the morph targets that move them (see TARGETS)
// The new parts are marked in a _PART attribute (id, across, depth) so the shader can colour them
// (src/chibi/face.js); the skin keeps its painted texture, stretched where a lid or lip moves.
// Where things sit comes from src/chibi/face-landmarks.json and src/chibi/face-parts.js (which the site reads
// too). Base positions never move, so the bounding box and every landmark stay as they were.
// usage: node scripts/face-rig.mjs <in.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import LM from "../src/chibi/face-landmarks.json" with { type: "json" };
import { TARGETS, sealOf, PART, PART_STEP, CLOSE_OVER, ARCH_UNDER, eyeShape, OPEN, LIP_LIFT, ROUND_PART, TOOTH, TOOTH_LOW, TOOTH_GAP, TOOTH_UP, TEETH, GUM, teethWeights } from "../src/chibi/face-parts.js";

// --- sizes (fractions of the bounding box's height unless noted) ---
const FINE = 0.0025;        // longest edge left around the eyes and lips (model units)
const HINGE_UP = 0.014, HINGE_LOW = 0.014;   // how far above / below a lid's edge its skin stretches
const BULGE = 0.012;        // how far a shut lid swells over the eyeball (fraction of the box's depth)
const SEAL = 0.0015;        // a shut upper lid's edge sits this far in front of the lower lid (fraction of the depth)
const LIFT = 0.003;         // a lash line that has come down stands this far off the lid under it (of the depth)
const RIDGE = 0.002;        // and is rounded, this much higher along its middle
const RIDE = 0.01;          // on its way down, before it seals, the lid rides this far off the eyeball (of the depth)
const LAP_FADE = 0.1;       // the upper lid's overlap fades out over this much of the eye's half width, at each end of the slit
const TUCK = 0.012;         // the edge is drawn in onto the lower lid over this much of the lid above it
const SMILE_UP = 0.0135;    // mouthSmile lifts the corners of the mouth this far,
const SMILE_OUT = 0.06;     // moves them out by this share of their distance from the middle,
const SMILE_BACK = 0.003;   // and back this far, round the cheek

const [, , src, out] = process.argv;
const doc = await new NodeIO().read(src);
const mesh = doc.getRoot().listMeshes()[0], prim = mesh.listPrimitives()[0];
if (prim.listTargets().length) throw new Error("face-rig: expected a mesh without morph targets");
const SEMS = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"];
const extra = prim.listSemantics().filter((s) => !SEMS.includes(s));
if (extra.length) throw new Error(`face-rig: unexpected attributes ${extra.join(", ")} (run before bake-ao)`);
const [P, N, UV, J, WT] = SEMS.map((s) => Array.from(prim.getAttribute(s).getArray()));
let T = Array.from(prim.getIndices().getArray());
const HEAD = doc.getRoot().listSkins()[0].listJoints().findIndex((j) => /Head$/.test(j.getName()));
const ON_HEAD = new Set(doc.getRoot().listSkins()[0].listJoints().map((j, i) => (i === HEAD || /Head$/.test(j.getParentNode()?.getName() ?? "") ? i : -1)));
const before = { vertices: P.length / 3, triangles: T.length / 3 };

const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i + k]); max[k] = Math.max(max[k], P[i + k]); }
const size = max.map((v, k) => v - min[k]);
// a vertex's place in bounding-box fractions (as in face.js): x screen left to right, y up, z back to front
const fx = (i) => (P[i * 3] - min[0]) / size[0], fy = (i) => (P[i * 3 + 1] - min[1]) / size[1], fz = (i) => (P[i * 3 + 2] - min[2]) / size[2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const poly = (c, u) => c[0] + u * (c[1] + u * (c[2] + u * (c[3] + u * c[4])));

// ---------- the mesh, editable ----------
// weld: vertices at the same place (the texture's seams double them) share an id, so an edge is cut the same
// way on both sides of a seam; the two sides of a slit get different ids
const weld = [];
{
  const ids = new Map();
  for (let i = 0; i < P.length; i += 3) {
    const key = `${Math.round(P[i] * 1e6)},${Math.round(P[i + 1] * 1e6)},${Math.round(P[i + 2] * 1e6)}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, id = ids.size);
    weld.push(id);
  }
}
let nextWeld = weld.reduce((m, v) => Math.max(m, v), 0) + 1;
const part = new Array(P.length).fill(0);   // id, across, depth per vertex
const count = () => P.length / 3;
function addVertex(p, n, uv, j, w, wid) {
  const i = count();
  P.push(...p); N.push(...n); UV.push(...uv); J.push(...j); WT.push(...w); weld.push(wid); part.push(0, 0, 0);
  return i;
}
const cloneVertex = (a, wid) => addVertex(P.slice(a * 3, a * 3 + 3), N.slice(a * 3, a * 3 + 3), UV.slice(a * 2, a * 2 + 2),
  J.slice(a * 4, a * 4 + 4), WT.slice(a * 4, a * 4 + 4), wid);
// a new vertex on edge a-b, a share t of the way from a
function splitVertex(a, b, t, wid) {
  const p = [0, 1, 2].map((k) => P[a * 3 + k] + (P[b * 3 + k] - P[a * 3 + k]) * t);
  const n = [0, 1, 2].map((k) => N[a * 3 + k] + (N[b * 3 + k] - N[a * 3 + k]) * t), l = Math.hypot(...n) || 1;
  const uv = [0, 1].map((k) => UV[a * 2 + k] + (UV[b * 2 + k] - UV[a * 2 + k]) * t);
  const m = new Map();
  for (let k = 0; k < 4; k++) {
    if (WT[a * 4 + k]) m.set(J[a * 4 + k], (m.get(J[a * 4 + k]) ?? 0) + WT[a * 4 + k] * (1 - t));
    if (WT[b * 4 + k]) m.set(J[b * 4 + k], (m.get(J[b * 4 + k]) ?? 0) + WT[b * 4 + k] * t);
  }
  const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0);
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach(([joint, weight], k) => { j[k] = joint; w[k] = weight / sum; });
  return addVertex(p, n.map((v) => v / l), uv, j, w, wid);
}
const VK = 4194304;
const pairKey = (a, b) => (a < b ? a * VK + b : b * VK + a);
const weldKey = (a, b) => pairKey(weld[a], weld[b]);
const dist = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
const center = (t, f) => (f(T[t]) + f(T[t + 1]) + f(T[t + 2])) / 3;

// triangle a b c with new vertices on some of its edges (-1: none): the pieces, same winding
function pieces(o, a, b, c, ab, bc, ca) {
  const k = (ab >= 0) + (bc >= 0) + (ca >= 0);
  if (k === 0) o.push(a, b, c);
  else if (k === 3) o.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  else if (k === 1) {
    if (ab >= 0) o.push(a, ab, c, ab, b, c); else if (bc >= 0) o.push(a, b, bc, a, bc, c); else o.push(a, b, ca, ca, b, c);
  } else if (ab < 0) pieces(o, b, c, a, bc, ca, ab);
  else if (bc < 0) pieces(o, c, a, b, ca, ab, bc);
  else {   // ab and bc are split: the corner at b, and the rest along its shorter diagonal
    o.push(ab, b, bc);
    if (dist(a, bc) <= dist(ab, c)) o.push(a, ab, bc, a, bc, c); else o.push(a, ab, c, ab, bc, c);
  }
}

// halve every edge longer than limitAt(x, y, z) says for the triangle's middle (0: leave alone), until none is
function refine(limitAt) {
  for (let pass = 0; pass < 8; pass++) {
    const marked = new Map();   // welded edge -> the weld id of its new middle
    for (let t = 0; t < T.length; t += 3) {
      const lim = limitAt(center(t, fx), center(t, fy), center(t, fz));
      if (!lim) continue;
      for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3]; if (dist(a, b) > lim) marked.set(weldKey(a, b), -1); }
    }
    if (!marked.size) return;
    const mids = new Map();
    const mid = (a, b) => {
      const wk = weldKey(a, b);
      let wid = marked.get(wk);
      if (wid === undefined) return -1;
      if (wid < 0) marked.set(wk, wid = nextWeld++);
      if (weld[a] > weld[b]) [a, b] = [b, a];   // the same arithmetic for both sides of a seam
      const k = pairKey(a, b);
      let m = mids.get(k);
      if (m === undefined) mids.set(k, m = splitVertex(a, b, 0.5, wid));
      return m;
    };
    const next = [];
    for (let t = 0; t < T.length; t += 3) pieces(next, T[t], T[t + 1], T[t + 2], mid(T[t], T[t + 1]), mid(T[t + 1], T[t + 2]), mid(T[t + 2], T[t]));
    T = next;
  }
}

// Slit the mesh along the curve y = h(x) between x0 and x1, in the triangles inRegion accepts. Edges the
// curve crosses get a vertex there (or, if it passes right by a vertex, that vertex is moved up or down onto
// it: a few thousandths of a millimetre at the model's scale); then every vertex on the curve is doubled, one
// for the triangles above and one for those below, except at the two ends, where the mesh stays joined.
// The cut follows the curve exactly, because face.js tells the two sides apart by the same formula.
// Returns side: vertex -> +1 / -1 for the doubled ones, and the curve's points in order of x.
function slit(name, h, x0, x1, inRegion) {
  const g = (x, y) => y - h(x);
  const onW = new Set();
  const gOf = (v) => (onW.has(weld[v]) ? 0 : g(fx(v), fy(v)));
  const crossing = (a, b) => {
    const ga = gOf(a), gb = gOf(b);
    if (ga * gb >= 0) return -1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2, gm = g(fx(a) + (fx(b) - fx(a)) * m, fy(a) + (fy(b) - fy(a)) * m);
      if ((gm > 0) === (ga > 0)) lo = m; else hi = m;
    }
    const t = (lo + hi) / 2, x = fx(a) + (fx(b) - fx(a)) * t;
    return x < x0 || x > x1 ? -1 : t;
  };
  const SNAP = 0.12;
  for (let round = 0, moved = 1; round < 6 && moved; round++) {
    moved = 0;
    for (let t = 0; t < T.length; t += 3) {
      if (!inRegion(t)) continue;
      for (let e = 0; e < 3; e++) {
        const a = T[t + e], b = T[t + (e + 1) % 3], s = crossing(a, b);
        if (s >= 0 && (s < SNAP || s > 1 - SNAP)) { onW.add(weld[s < SNAP ? a : b]); moved++; }
      }
    }
  }
  let shifted = 0, farthest = 0;
  for (let v = 0; v < count(); v++) {
    if (!onW.has(weld[v])) continue;
    const y = min[1] + h(fx(v)) * size[1];
    shifted++; farthest = Math.max(farthest, Math.abs(y - P[v * 3 + 1]));
    P[v * 3 + 1] = y;
  }
  const mids = new Map(), wids = new Map();
  const at = (a, b) => {
    if (weld[a] > weld[b]) [a, b] = [b, a];
    const s = crossing(a, b);
    if (s < 0) return -1;
    const k = pairKey(a, b);
    let m = mids.get(k);
    if (m === undefined) {
      const wk = weldKey(a, b);
      let wid = wids.get(wk);
      if (wid === undefined) wids.set(wk, wid = nextWeld++);
      mids.set(k, m = splitVertex(a, b, s, wid));
    }
    return m;
  };
  const next = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    if (inRegion(t)) pieces(next, a, b, c, at(a, b), at(b, c), at(c, a)); else next.push(a, b, c);
  }
  T = next;
  for (const wid of wids.values()) onW.add(wid);

  // which side each triangle touching the curve is on (0: it straddles the curve, past an end)
  const touching = new Map(), sideOf = new Map();
  for (let t = 0; t < T.length; t += 3) {
    let pos = 0, neg = 0, on = 0;
    for (let e = 0; e < 3; e++) {
      const v = T[t + e];
      if (onW.has(weld[v])) { on++; (touching.get(weld[v]) ?? touching.set(weld[v], []).get(weld[v])).push(t); }
      else if (g(fx(v), fy(v)) > 0) pos++; else neg++;
    }
    if (on) sideOf.set(t, pos && neg ? 0 : pos ? 1 : neg ? -1 : 0);
  }
  const side = new Map(), points = [];
  let ends = 0;
  for (const [w, ts] of touching) {
    const sides = ts.map((t) => sideOf.get(t));
    const any = T[ts[0] + [0, 1, 2].find((e) => weld[T[ts[0] + e]] === w)];
    if (sides.includes(0) || !sides.includes(1) || !sides.includes(-1)) { ends++; points.push({ x: fx(any), up: any, low: any }); continue; }
    const wLow = nextWeld++, copies = new Map();
    let up = -1;
    ts.forEach((t, i) => {
      for (let e = 0; e < 3; e++) {
        const v = T[t + e];
        if (weld[v] !== w) continue;
        if (sides[i] > 0) { side.set(v, 1); up = v; continue; }
        let copy = copies.get(v);
        if (copy === undefined) { copies.set(v, copy = cloneVertex(v, wLow)); side.set(copy, -1); }
        T[t + e] = copy;
      }
    });
    points.push({ x: fx(up), up, low: copies.values().next().value });
  }
  points.sort((a, b) => a.x - b.x);
  if (ends !== 2 || points[0].up !== points[0].low || points.at(-1).up !== points.at(-1).low) {
    throw new Error(`face-rig: the ${name} slit came out in pieces (${ends} joined points among ${points.length}; expected one at each end)`);
  }
  console.log(`  ${name}: ${points.length - 2} points doubled between x ${points[0].x.toFixed(4)} and ${points.at(-1).x.toFixed(4)}; ${shifted} vertices moved onto the line, by at most ${(farthest / size[1]).toFixed(5)} of the height`);
  return { g, side, points, x0: points[0].x, x1: points.at(-1).x };
}

// height of the face's front surface (z, bounding-box fractions) on a grid of bounding-box fractions
// (only: which triangles count; at: a vertex's place, [x, y, z] in those fractions, if not where it rests)
function depthGrid(x0, y0, W, H, cell, only, at) {
  const z = new Float64Array(W * H).fill(NaN);
  const place = at ?? ((v) => [fx(v), fy(v), fz(v)]);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    if (fz(a) < 0.6 || (only && !only(t))) continue;
    const [pax, pay, paz] = place(a), [pbx, pby, pbz] = place(b), [pcx, pcy, pcz] = place(c);
    const ax = (pax - x0) / cell, ay = (pay - y0) / cell, bx = (pbx - x0) / cell, by = (pby - y0) / cell, cx = (pcx - x0) / cell, cy = (pcy - y0) / cell;
    const lx = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), hx = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
    const ly = Math.max(0, Math.ceil(Math.min(ay, by, cy))), hy = Math.min(H - 1, Math.floor(Math.max(ay, by, cy)));
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (lx > hx || ly > hy || area <= 1e-12) continue;   // off the grid, or facing away
    for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++) {
      const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
      const zz = w0 * paz + w1 * pbz + w2 * pcz;
      if (!(z[y * W + x] >= zz)) z[y * W + x] = zz;
    }
  }
  return z;
}

// ---------- eyes ----------
const HW = LM.eyeHalfWidth;
const EYES = { L: eyeShape(LM.eyes.L, HW), R: eyeShape(LM.eyes.R, HW) };

// ---------- mouth ----------
const MO = LM.mouth, mx = MO.center[0], hw = MO.halfWidth;
const seam = (x) => MO.center[1] + MO.seam.c1 * (x - MO.seam.x0) + MO.seam.c2 * (x - MO.seam.x0) ** 2;

console.log("# refine");
refine((x, y, z) => {
  if (z < 0.72) return 0;
  for (const e of Object.values(EYES)) if (Math.abs(x - e.cx) < 0.072 && Math.abs(y - e.cy) < 0.042) return FINE;
  if (Math.abs(x - mx) < hw * 1.25 && Math.abs(y - seam(x)) < 0.02) return FINE;
  return 0;
});
console.log(`  ${before.triangles} -> ${T.length / 3} triangles`);

// cells nothing covered take their neighbours' height
function fillGaps(z, W, H) {
  for (let pass = 0; pass < 40 && z.some(Number.isNaN); pass++) {
    const prev = z.slice();
    for (let j = 0; j < W * H; j++) {
      if (!Number.isNaN(prev[j])) continue;
      const x = j % W, near = [x > 0 && prev[j - 1], x < W - 1 && prev[j + 1], prev[j - W], prev[j + W]].filter((v) => typeof v === "number" && !Number.isNaN(v));
      if (near.length) z[j] = near.reduce((s, v) => s + v, 0) / near.length;
    }
  }
  return z;
}
// a grid of heights as a function of place
const sampler = (z, x0, y0, W, H, CELL) => (x, y) => {
  const gx = clamp((x - x0) / CELL, 0, W - 1.001), gy = clamp((y - y0) / CELL, 0, H - 1.001), c = Math.floor(gx), r = Math.floor(gy), u = gx - c, v = gy - r;
  return (z[r * W + c] * (1 - u) + z[r * W + c + 1] * u) * (1 - v) + (z[(r + 1) * W + c] * (1 - u) + z[(r + 1) * W + c + 1] * u) * v;
};
// the face's surface around an eye as it is, finely
const FINE_CELL = 0.0005, fineBox = ({ cx, cy }) => [cx - 0.09, cy - 0.06, 361, 241];
function surface(e) {
  const [x0, y0, W, H] = fineBox(e);
  return sampler(fillGaps(depthGrid(x0, y0, W, H, FINE_CELL), W, H), x0, y0, W, H, FINE_CELL);
}

// the smooth skin over each eye socket, as if the eye weren't sculpted in: the face's surface around it,
// relaxed across it. Lids ride on this (plus a swelling over the eyeball) as they close.
function membrane({ cx, cy }) {
  const CELL = 0.002, x0 = cx - 0.1, y0 = cy - 0.066, W = 101, H = 67;
  const z = fillGaps(depthGrid(x0, y0, W, H, CELL), W, H);
  // (the oval ends just past the eye's corners, so there the lids stay on the surface as it is sculpted:
  // the inner corner sits deep beside the nose)
  const inside = Array.from({ length: W * H }, (_, j) => ((x0 + (j % W) * CELL - cx) / 0.068) ** 2 + ((y0 + Math.floor(j / W) * CELL - cy) / 0.0325) ** 2 < 1);
  for (let it = 0; it < 4000; it++) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const j = y * W + x;
    if (inside[j]) z[j] = (z[j - 1] + z[j + 1] + z[j - W] + z[j + W]) / 4;
  }
  return sampler(z, x0, y0, W, H, CELL);
}

console.log("# slits");
const frontBox = (cx, cy, rx, ry) => (t) => center(t, fz) > 0.72 && Math.abs(center(t, fx) - cx) < rx && Math.abs(center(t, fy) - cy) < ry;
for (const [name, e] of Object.entries(EYES)) {
  e.skin = membrane(e);
  e.surf = surface(e);
  const box = frontBox(e.cx, e.cy, 0.075, 0.05);
  e.up = slit(`eye ${name} upper lid`, (x) => e.upper(e.U(x)), e.cx + e.uA * HW, e.cx + e.uB * HW, box);
  e.low = slit(`eye ${name} lower lid`, (x) => e.lower(e.U(x)), e.cx + e.uA * HW, e.cx + e.uB * HW, box);
  // the upper lid's edge: how deep it sits at rest, across the eye
  const rim = e.up.points.map((p) => [p.x, fz(p.up)]);
  e.rimZ = (x) => {
    let i = 0; while (i + 2 < rim.length && rim[i + 1][0] < x) i++;
    const [xa, za] = rim[i], [xb, zb] = rim[i + 1];
    return za + (zb - za) * clamp((x - xa) / (xb - xa || 1), 0, 1);
  };
}
const lips = slit("lips", seam, mx - hw, mx + hw, frontBox(mx, MO.center[1] + 0.005, hw * 1.3, 0.03));

// ---------- how each target moves a point of the skin ----------
// A point of a lid at (x, y, z) that moves dy lands on the smooth skin there, swollen over the eyeball (k: how
// much of BULGE), and stands `relief` off it: its own sculpted relief is left behind, because stretched over
// a lid the lash line's little ridges and the folds around the eye turn into streaks. Returns how far it
// comes forward. Toward the eye's corners, where a lid hardly moves, all of this fades out.
function lidRide(e, x, y, z, dy, relief, k) {
  if (!dy) return 0;
  const u = (x - e.cx) / HW, ends = sstep((u - e.uK1) / 0.35) * sstep((e.uK2 - u) / 0.35);
  const r2 = ((x - e.cx) / 0.064) ** 2 + ((y + dy - e.cy + 0.002) / 0.031) ** 2, swell = r2 < 1 ? BULGE * (1 - r2) ** 2 : 0;
  const q = Math.min(1, Math.abs(dy) / 0.006) * ends;
  return e.skin(x, y + dy) - e.skin(x, y) + q * (k * swell + relief - (z - e.skin(x, y)));
}
// each returns { target: [dx, dy, dz] } in bounding-box fractions per axis, or null
function eyeMoves(e, v, x, y, z) {
  if (z < 0.72 || Math.abs(x - e.cx) > 0.09 || Math.abs(y - e.cy) > 0.07) return null;
  const u = (x - e.cx) / HW;
  if (u <= e.uK1 || u >= e.uK2) return null;   // past the corners nothing moves
  const yUp = e.upper(u), yLow = e.lower(u);
  // Where the lids meet: on the lower lid in a blink, on the arch when happy (which near the corners runs
  // between the two lids' edges). The upper lid closes a little over the lower one, but less toward the
  // slits' ends and not at all past them: there the lids are one skin, which can gather but not overlap.
  const lap = sstep((u - e.uA) / LAP_FADE) * sstep((e.uB - u) / LAP_FADE), meet = clamp(e.arch(u), yLow, yUp);
  const sUp = e.up.side.get(v) ?? Math.sign(y - yUp), sLow = e.low.side.get(v) ?? Math.sign(y - yLow);
  if (sUp > 0) {   // upper lid: rigid up to the top of the lash line, stretching from there to the hinge
    const yRim = yUp, yTop = e.top(u), w = 1 - sstep((y - yTop - 0.001) / HINGE_UP);
    if (w <= 0) return null;
    const travel = yLow - CLOSE_OVER * lap - yRim;   // the edge's way down in a blink
    const blink = w * travel, happy = w * (meet - ARCH_UNDER * lap - yRim);
    // the lash line as it lies on the shut lid: a low rounded ridge, level with the lid again just above it
    const across = clamp((y - yRim) / (yTop - yRim), 0, 1), ridge = RIDGE * Math.sin(Math.PI * across), fade = 1 - sstep((y - yTop) / 0.004);
    // In a blink the lower lid stays where it is, set back in its groove, so the upper lid's edge is drawn in
    // to land right on it: otherwise the eyeball would show between the two from below. That is the shut
    // lid's shape; eyesBlink alone leaves the lid riding proud of the eyeball, and eyesSeal is the rest of
    // the way from there (face-parts.js, sealOf).
    const zRim = e.rimZ(x);
    const short = e.surf(x, yRim + travel) + SEAL - (zRim + lidRide(e, x, yRim, zRim, travel, LIFT, 1));
    const tuck = w * (1 - sstep((y - yRim) / TUCK)) * Math.min(1, -travel / 0.004);
    const proud = lidRide(e, x, y, z, blink, (RIDE + ridge) * fade, 1), shut = lidRide(e, x, y, z, blink, (LIFT + ridge) * fade, 1) + short * tuck;
    // (when happy both lids ride the same swelling, the upper one a little proud of the lower)
    return { eyesBlink: [0, blink, proud], eyesSeal: [0, 0, shut - proud], eyesHappy: [0, happy, lidRide(e, x, y, z, happy, (SEAL + ridge) * fade, 0.8)] };
  }
  if (sLow < 0) {  // lower lid: it rises whole near its edge, the cheek under it stretches
    const w = 1 - sstep((yLow - 0.004 - y) / HINGE_LOW);
    if (w <= 0) return null;
    const happy = w * (meet - yLow);
    return { eyesHappy: [0, happy, lidRide(e, x, y, z, happy, 0, 0.8)] };
  }
  if (u < e.uA || u > e.uB) {   // the strip of skin between the lids in a corner, past the slits: it gathers onto the line they meet on
    const blink = Math.min(0, yLow - y), happy = meet - y;
    return { eyesBlink: [0, blink, lidRide(e, x, y, z, blink, 0, 1)], eyesHappy: [0, happy, lidRide(e, x, y, z, happy, 0, 0.8)] };
  }
  return null;   // the eyeball
}
// (the head's own weight and that of the bones hung from it: the hair's and the brows')
const headWeight = (v) => { let w = 0; for (let k = 0; k < 4; k++) if (ON_HEAD.has(J[v * 4 + k])) w += WT[v * 4 + k]; return w; };
// (side: +1 above the lip line, -1 below it)
function mouthMoves(v, x, y, z, side) {
  const u = (x - mx) / hw, a = Math.abs(u), d = y - seam(x);
  if (a > 2.3 || Math.abs(d) > 0.1 || z < 0.7) return null;
  const gate = sstep((z - 0.72) / 0.08) * Math.min(1, headWeight(v) / 0.9);   // the face only: not the collar under the chin
  if (gate <= 0) return null;
  const across = Math.max(0, 1 - u * u) ** 0.7;   // the opening's profile: nothing at the corners
  const o = {};
  if (side < 0) {
    // the jaw: the lower lip drops whole, the chin under it less, the jawline less again; wider lower down
    const dd = -d, jawline = 1 - sstep((a - 0.9) / 1.3), lat = across + (jawline - across) * sstep(dd / 0.03);
    const fall = dd < 0.006 ? 1 : dd < 0.045 ? 1 - 0.5 * sstep((dd - 0.006) / 0.039) : 0.5 * (1 - sstep((dd - 0.045) / 0.045));
    const dy = -OPEN * lat * fall * gate;
    o.jawOpen = [0, dy, 0.3 * dy * size[1] / size[2]];
  } else {
    o.jawOpen = [0, LIP_LIFT * OPEN * across * (1 - sstep((d - 0.002) / 0.022)) * gate, 0];
  }
  const near = 1 - sstep((Math.abs(d) - 0.012) / 0.035);
  // as the jaw drops the corners of the mouth come down and in with it, so the smile's upturned ends level
  // out and the opening is flat on top and round underneath (both lips move together here)
  const corner = Math.exp(-(((a - 1) / 0.5) ** 2)) * near * gate;
  o.jawOpen[0] -= 0.1 * (x - mx) * corner; o.jawOpen[1] -= 0.33 * OPEN * corner;
  const wr = (1 - sstep((a - 1) / 1.3)) * near * gate, ww = (1 - sstep((a - 1) / 1.2)) * near * gate, a2 = Math.min(1, a) ** 2;
  // rounded: squeezed toward the middle, the smile flattened, the lips a little apart and pushed forward
  o.mouthRound = [-0.42 * (x - mx) * wr, (-0.75 * (seam(x) - seam(mx)) + side * ROUND_PART * across) * wr, 0.008 * (1 - 0.4 * a2) * wr * size[1] / size[2]];
  o.mouthWide = [0.13 * (x - mx) * ww, 0.004 * a2 * ww, -0.004 * a2 * ww * size[1] / size[2]];
  // a smile: the corners go up and a little out, the cheeks beside them too, and the middle of the lips stays.
  // It undoes the levelling the jaw does (above) and then some, so that an open mouth can grin
  // (less a little, so that it comes to exactly nothing in the middle and out on the cheeks)
  const rise = Math.max(0, (a < 1 ? a * a : Math.exp(-(((a - 1) / 0.6) ** 2))) * (1 - sstep((Math.abs(d) - 0.012) / 0.05)) * gate - 0.05) / 0.95;
  o.mouthSmile = [SMILE_OUT * (x - mx) * rise, SMILE_UP * rise, -SMILE_BACK * rise * size[1] / size[2]];
  return o;
}

// ---------- the inside of the mouth ----------
// A pocket hanging back from the lips: a roof joined to the upper lip and a floor joined to the lower one,
// meeting at the back. At rest the two lie on each other (no room inside), so nothing shows and the mesh
// stays closed; jawOpen pulls the floor down with the lip, the tongue swelling up from it.
console.log("# inside of the mouth");
const moved = [];   // [vertex, { target: [dx, dy, dz] (bounding-box fractions) }] for the added parts
// how far back each ring sits (model units): the first stretch of the floor stays flat, a gutter between the
// lip and the tongue for the lower teeth to stand in
const RINGS = [0, 0.0045, 0.011, 0.019, 0.028];
const FLOOR_FOLLOWS = [1, 1, 0.95, 0.85], TONGUE = [0, 0, 0.3, 0.38];   // of the lower lip's drop, per ring
const skinSide = (v, x, y) => lips.side.get(v) ?? Math.sign(y - seam(x));   // which lip a point of the skin belongs to
const cols = lips.points.map((p) => {
  const x = fx(p.up), y = fy(p.up), z = fz(p.up), u = clamp((x - mx) / hw, -1, 1);
  // how each lip's edge moves; at the two ends, where the lips are one, everything hanging from that point
  // moves exactly as it does, so the pocket stays shut there
  const end = p.up === p.low, whole = end && mouthMoves(p.up, x, y, z, skinSide(p.up, x, y));
  return { ...p, x, y, z, u, end, above: whole || mouthMoves(p.up, x, y, z, 1), below: whole || mouthMoves(p.low, x, y, z, -1) };
});
const mixMoves = (a, b, k) => Object.fromEntries(Object.keys(a).map((n) => [n, a[n].map((v, i) => v + (b[n][i] - v) * k)]));
const scaleMove = (m, n, k, plusY = 0) => ({ ...m, [n]: [m[n][0] * k, m[n][1] * k + plusY, m[n][2] * k] });
function wall(isFloor) {
  const grid = cols.map((c) => RINGS.map((depth, j) => {
    const from = isFloor ? c.low : c.up, taper = Math.sqrt(Math.max(0, 1 - c.u * c.u));
    const v = cloneVertex(from, nextWeld++);
    P[v * 3 + 2] -= depth * taper;
    part[v * 3] = isFloor ? PART.floor : PART.roof; part[v * 3 + 1] = (c.u + 1) / 2; part[v * 3 + 2] = j / (RINGS.length - 1);
    const back = mixMoves(c.above, c.below, 0.5);
    let m = j === RINGS.length - 1 ? back : isFloor ? c.below : c.above;
    if (isFloor && j < RINGS.length - 1 && !c.end) {
      const tongue = Math.max(0, 1 - (c.u / 0.62) ** 2) ** 0.6 * TONGUE[j] * OPEN;
      m = scaleMove(m, "jawOpen", FLOOR_FOLLOWS[j], tongue);
    }
    moved.push([v, m]);
    return v;
  }));
  for (let i = 0; i + 1 < grid.length; i++) for (let j = 0; j + 1 < RINGS.length; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
    if (isFloor) T.push(a, b, c, a, c, d); else T.push(a, c, b, a, d, c);   // both face into the pocket
  }
  return grid;
}
const roof = wall(false), floor = wall(true);
console.log(`  ${cols.length} columns x ${RINGS.length} rings, twice`);

// The teeth: each row a thin closed shell behind its lip, bowed back toward the sides like the jaw. Every tooth
// is rounded across and down its front, with rounded corners and a rounded biting edge, and a groove between
// it and the next; above its neck the shell carries on as gum. face.js colours them by where a point is across the
// row and from gum to edge. Each row moves in one piece: the upper one is fixed to the skull, the lower one
// drops with the jaw (as far as the middle of the lower lip does), and the lips move over them.
{
  // rows, from the top of the gum to the biting edge (of 255): the gum, then the crown, closely spaced over
  // its last tenth, where the edge is rounded off
  const VS = [0, GUM, 147, 210, 237, 246, 253, 255], EDGE = 0.1;
  const ARC = [0, 0.134, 0.5, 1];   // a rounded corner, as steps along its radius: every 30 degrees of the quarter circle
  const THICK = 0.0016, ROUND = 0.0006;   // model units: a tooth's thickness at its sides, and how far its front swells out
  const lipAt = (x) => {   // the lip line at x: its depth (model units) and how each lip's edge moves there
    let i = 0; while (i + 2 < cols.length && cols[i + 1].x < x) i++;
    const a = cols[i], b = cols[i + 1], t = clamp((x - a.x) / (b.x - a.x || 1), 0, 1);
    return { z: P[a.up * 3 + 2] + (P[b.up * 3 + 2] - P[a.up * 3 + 2]) * t, above: mixMoves(a.above, b.above, t), below: mixMoves(a.below, b.below, t) };
  };
  const ref = cols[Math.floor(cols.length / 2)].up, jaw = lipAt(mx).below.jawOpen;
  function row({ edges, tall, span }, id, lower) {
    // How far behind the lip's edge the middle of a tooth's thickness sits, and how much further at the row's ends. Under the
    // lower lip this face falls straight back to a small chin (6 thousandths of its height within 2 hundredths
    // below the lip), so the lower teeth lean back toward their roots, as real ones do, and have next to no
    // gum; behind the upper lip there is room to spare.
    const BACK = lower ? 0.0032 : 0.0043, BOW = lower ? 0.005 : 0.007, LEAN = lower ? 0.45 : 0, GUM_TALL = lower ? 0.12 : 0.2;   // (gum: a share of the tallest tooth)
    const size0 = lower ? TOOTH_LOW : TOOTH, dir = lower ? 1 : -1;   // crowns stand up from the lower gum, hang down from the upper
    // each tooth: its length, its width (both as fractions of the model's height) and the radius of the two
    // rounded corners of its biting edge
    const teeth = tall.map((share, k) => { const long = share * size0, wide = (edges[k + 1] - edges[k]) / 127 * span * hw * size[0] / size[1]; return { long, wide, corner: Math.min(0.14 * wide, 0.12 * long) }; });
    const across = [];   // the columns of points: across each tooth, close together round its corners
    teeth.forEach((tooth, k) => {
      const turn = ARC.map((a) => a * tooth.corner / tooth.wide);
      for (const q of [...turn, 0.5, ...turn.slice(1).reverse().map((q) => 1 - q)]) across.push({ a: edges[k] + q * (edges[k + 1] - edges[k]), k, q });
    });
    across.push({ a: edges.at(-1), k: teeth.length - 1, q: 1 });
    const place = (c, r, back) => {
      const t = (c.a - 127) / 127, x = mx + t * span * hw, lip = lipAt(x), tooth = teeth[c.k];
      // How long the crown is here: the tooth's length, less where its corner is rounded off. Where two teeth
      // meet, the shorter one's side (so the longer one has a side of its own below that).
      let long = tooth.long, cut = tooth.corner;
      if (c.q === 0 && c.k > 0) { long = Math.min(long, teeth[c.k - 1].long); cut = Math.min(cut, teeth[c.k - 1].corner); }
      else if (c.q > 0 && c.q < 1) { const d = tooth.corner - Math.min(c.q, 1 - c.q) * tooth.wide; cut = d > 0 ? tooth.corner - Math.sqrt(tooth.corner ** 2 - d * d) : 0; }
      const crown = Math.max(0, (VS[r] - GUM) / (255 - GUM)), gum = 1 - Math.min(1, VS[r] / GUM);
      const neck = seam(x) - dir * (TOOTH_GAP + TOOTH_UP + size0);   // the gum line, at rest
      const y = neck + dir * crown * (long - cut) - dir * gum * GUM_TALL * size0;
      // front to back: swollen across and down its front, with a groove where it meets the next tooth, and
      // rounded off to nothing at the biting edge, where the front and the back of the shell meet
      const swell = Math.sin(Math.PI * c.q) ** 0.6 * (VS[r] > GUM ? Math.sin(Math.PI * (0.1 + 0.8 * crown)) ** 0.5 : 0.55 * (1 - gum));
      const edge = Math.sqrt(Math.max(0, 1 - Math.max(0, (crown - (1 - EDGE)) / EDGE) ** 2));
      const below = (1 - crown) * long + gum * GUM_TALL * size0;   // how far from the biting edge, toward the root
      const z = lip.z - BACK - BOW * t * t - LEAN * below * size[1] + (back ? -THICK / 2 : THICK / 2 + ROUND * swell) * edge;
      const v = cloneVertex(ref, nextWeld++);
      P[v * 3] = min[0] + x * size[0]; P[v * 3 + 1] = min[1] + y * size[1]; P[v * 3 + 2] = z;
      part[v * 3] = id; part[v * 3 + 1] = c.a / 255; part[v * 3 + 2] = VS[r] / 255;
      // (rounded lips squeeze in from the sides further than the face is deep there, so a row narrows with
      // them, or its ends would come through the cheeks)
      const squeeze = [(lower ? lip.below : lip.above).mouthRound[0], 0, 0];
      moved.push([v, lower ? { jawOpen: jaw, mouthRound: squeeze, teethLower: [0, TOOTH_LOW + TOOTH_UP, 0] } : { mouthRound: squeeze, teethShow: [0, -TOOTH - TOOTH_UP, 0] }]);
      return v;
    };
    const rim = (i, r) => i === 0 || i === across.length - 1 || r === 0 || r === VS.length - 1;
    const front = across.map((c) => VS.map((_, r) => place(c, r, false)));
    const rear = across.map((c, i) => VS.map((_, r) => (rim(i, r) ? front[i][r] : place(c, r, true))));   // the two sheets share their rim
    for (let i = 0; i + 1 < across.length; i++) for (let r = 0; r + 1 < VS.length; r++) {
      const quad = (g, flip) => { const a = g[i][r], b = g[i][r + 1], c = g[i + 1][r + 1], d = g[i + 1][r]; if (flip) T.push(a, c, b, a, d, c); else T.push(a, b, c, a, c, d); };
      quad(front, lower); quad(rear, !lower);   // (the front faces out of the mouth either way up)
    }
    console.log(`  ${lower ? "lower" : "upper"} teeth: ${edges.length - 1}, ${across.length} x ${VS.length} points a side`);
  }
  row(TEETH.upper, PART.teeth, false);
  row(TEETH.lower, PART.teethLow, true);
}

// ---------- the targets ----------
console.log("# targets");
const n = count();
const delta = Object.fromEntries(TARGETS.map((name) => [name, new Float64Array(n * 3)]));   // model units
const put = (v, moves) => { for (const [name, m] of Object.entries(moves)) for (let k = 0; k < 3; k++) delta[name][v * 3 + k] += m[k] * size[k]; };
for (let v = 0; v < n; v++) {
  if (part[v * 3]) continue;
  const x = fx(v), y = fy(v), z = fz(v);
  for (const e of Object.values(EYES)) { const m = eyeMoves(e, v, x, y, z); if (m) put(v, m); }
  const m = mouthMoves(v, x, y, z, skinSide(v, x, y));
  if (m) put(v, m);
}
for (const [v, m] of moved) put(v, m);

// How much of a lid part way down the eyeball may come through, as a share of the lid over it (the worst is
// at the very start, where the lid has hardly lifted off yet and what does come through is a hair's depth).
// A blink is held part way (thinking, looking down, falling asleep); the happy eyes only pass through.
const LID_THROUGH = { eyesBlink: 0.03, eyesHappy: 0.08 };
// With the lids shut, seen from straight ahead: how much of each eyeball still shows, through a lid or past
// its edge (there should be none), and how far in front of it the lids pass at their closest. (Between the
// slits' ends, that is: past them the eye's tips are one skin with the lids, and face.js paints them as lid.)
for (const [name, e] of Object.entries(EYES)) {
  const [x0, y0, W, H] = fineBox(e), near = frontBox(e.cx, e.cy, 0.085, 0.055);
  const xa = Math.max(e.up.x0, e.low.x0) + 0.002, xb = Math.min(e.up.x1, e.low.x1) - 0.002;
  const onBall = (t) => { const x = center(t, fx), u = e.U(x), y = center(t, fy); return near(t) && x > xa && x < xb && y < e.upper(u) && y > e.lower(u); };
  const ball = depthGrid(x0, y0, W, H, FINE_CELL, onBall);
  for (const target of ["eyesBlink", "eyesHappy"]) {
    // (a blink at k is k of eyesBlink with sealOf(k) of eyesSeal)
    const d = delta[target], seal = target === "eyesBlink" ? delta.eyesSeal : null;
    const lidsAt = (k) => { const ks = seal ? sealOf(k) : 0; return depthGrid(x0, y0, W, H, FINE_CELL, (t) => near(t) && !onBall(t), (v) => [0, 1, 2].map((i) => (P[v * 3 + i] + k * d[v * 3 + i] + (ks ? ks * seal[v * 3 + i] : 0) - min[i]) / size[i])); };
    const lids = lidsAt(1);
    let cells = 0, shows = 0, closest = Infinity;
    for (let j = 0; j < W * H; j++) {
      if (Number.isNaN(ball[j])) continue;
      cells++;
      if (!(lids[j] > ball[j])) shows++; else closest = Math.min(closest, lids[j] - ball[j]);
    }
    console.log(`  eye ${name}, ${target}: ${(100 * shows / cells).toFixed(2)}% of the eyeball shows; the lids clear the rest by at least ${closest.toFixed(4)} of the depth`);
    // and on the way there: a lid part way down must pass in front of the eyeball, not through it
    let worst = 0, deepest = 0;
    for (let k = 0.1; k < 0.96; k += 0.1) {
      const part = lidsAt(k);
      let over = 0, through = 0;
      for (let j = 0; j < W * H; j++) {
        if (Number.isNaN(ball[j]) || Number.isNaN(part[j])) continue;
        over++;
        if (part[j] < ball[j]) { through++; deepest = Math.max(deepest, ball[j] - part[j]); }
      }
      worst = Math.max(worst, through / Math.max(1, over));
    }
    console.log(`    part way: the eyeball comes through at most ${(100 * worst).toFixed(1)}% of the lid over it, by up to ${deepest.toFixed(4)} of the depth`);
    if (worst > LID_THROUGH[target]) throw new Error(`face-rig: eye ${name}, ${target}: the eyeball comes through ${(100 * worst).toFixed(1)}% of a lid part way down`);
    if (shows > 0.002 * cells) throw new Error(`face-rig: eye ${name} doesn't shut with ${target} (${shows} of ${cells} cells of the eyeball show)`);
  }
}

// The teeth stay inside the head: seen from straight ahead, in every shape the mouth makes, with each row as
// far out as the site ever puts it, no tooth may come in front of the skin (they show only through the
// opening between the lips).
{
  const x0 = mx - 1.5 * hw, y0 = seam(mx) - 0.07, W = Math.ceil(3 * hw / FINE_CELL), H = Math.ceil(0.12 / FINE_CELL);
  const isSkin = (t) => !part[T[t] * 3] && !part[T[t + 1] * 3] && !part[T[t + 2] * 3];
  const isTooth = (t) => part[T[t] * 3] >= PART.teeth;
  const shapes = { shut: {}, open: { jawOpen: 1 }, half: { jawOpen: 0.5 }, wide: { jawOpen: 0.4, mouthWide: 1 }, round: { jawOpen: 0.6, mouthRound: 1 }, smile: { mouthSmile: 1 }, grin: { jawOpen: 0.6, mouthSmile: 1 }, gape: { jawOpen: 1, mouthSmile: 1 }, laugh: { jawOpen: 1, mouthSmile: 1, mouthWide: 1 }, chat: { jawOpen: 0.8, mouthSmile: 0.6, mouthWide: 1 } };
  const CLEAR = 0.0008 / size[2];   // they keep this far behind it (0.0008 model units)
  let worst = 0;
  for (const [name, shape] of Object.entries(shapes)) for (const out of [0, 0.5, 1]) {
    // (each row as far out as the site puts it to cover that share of the opening: a row never comes further than the mouth is open)
    const [show, low] = teethWeights(shape.jawOpen ?? 0, shape.mouthRound ?? 0, out, out);
    const w = { ...shape, teethShow: show, teethLower: low };
    const at = (v) => { const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; for (const [t, k] of Object.entries(w)) for (let i = 0; i < 3; i++) p[i] += k * delta[t][v * 3 + i]; return p.map((c, i) => (c - min[i]) / size[i]); };
    const skin = depthGrid(x0, y0, W, H, FINE_CELL, isSkin, at), teeth = depthGrid(x0, y0, W, H, FINE_CELL, isTooth, at);
    let through = 0;
    for (let j = 0; j < W * H; j++) if (teeth[j] > skin[j] - CLEAR) through++;
    worst = Math.max(worst, through);
    if (through) console.log(`  teeth ${out ? (out < 1 ? "over half the opening" : "over all of it") : "in"}, mouth ${name}: ${through} cells come through the skin`);
  }
  if (worst) throw new Error("face-rig: the teeth come through the skin");
  console.log(`  teeth: behind the skin in all ${Object.keys(shapes).length} mouth shapes, in and out`);
}

// normals: per welded point, from the triangles around it
function normalsOf(pos) {
  const acc = new Float64Array(nextWeld * 3);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [T[t], T[t + 1], T[t + 2]]) { const w = weld[i] * 3; acc[w] += nx; acc[w + 1] += ny; acc[w + 2] += nz; }
  }
  for (let w = 0; w < acc.length; w += 3) { const l = Math.hypot(acc[w], acc[w + 1], acc[w + 2]); if (l > 1e-12) { acc[w] /= l; acc[w + 1] /= l; acc[w + 2] /= l; } }
  return acc;
}
// A target that only ever goes on top of another. Its normals are how the surface turns between that other
// shape and the two together, so that both at once give the surface's true direction. (Two targets that each
// carried the whole turn from rest would turn the same skin twice: the corners of a grin shaded in streaks.)
const CORRECTS = { eyesSeal: "eyesBlink", mouthSmile: "jawOpen" };
const posed = (name) => { const d = delta[name], p = new Float64Array(n * 3); for (let i = 0; i < p.length; i++) p[i] = P[i] + d[i]; return p; };
const atRest = normalsOf(P);
// the added parts have no shape at rest: the pocket takes its normals from the open mouth, the teeth from themselves
{
  const open = normalsOf(posed("jawOpen"));
  for (let v = 0; v < n; v++) {
    if (!part[v * 3]) continue;
    const from = part[v * 3] >= PART.teeth ? atRest : open, w = weld[v] * 3;
    const l = Math.hypot(from[w], from[w + 1], from[w + 2]);
    N[v * 3] = l ? from[w] : 0; N[v * 3 + 1] = l ? from[w + 1] : 0; N[v * 3 + 2] = l ? from[w + 2] : 1;
  }
}
const buf = doc.getRoot().listBuffers()[0];
const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buf);
const both = (a, b) => { const p = posed(a), d = delta[b]; for (let i = 0; i < p.length; i++) p[i] += d[i]; return p; };
for (const name of TARGETS) {
  // (a correction's normals: how the surface turns between the shape it corrects and the two together)
  const onto = CORRECTS[name], from = onto ? normalsOf(posed(onto)) : atRest;
  const d = delta[name], now = normalsOf(onto ? both(onto, name) : posed(name)), dn = new Float32Array(n * 3);
  let movedCount = 0, far = 0;
  for (let v = 0; v < n; v++) {
    const len = Math.hypot(d[v * 3], d[v * 3 + 1], d[v * 3 + 2]);
    if (len > 1e-7) { movedCount++; far = Math.max(far, len); }
    if (part[v * 3]) continue;
    const w = weld[v] * 3, c = [now[w] - from[w], now[w + 1] - from[w + 1], now[w + 2] - from[w + 2]];
    if (Math.hypot(...c) < 1e-5) continue;
    if (onto) { for (let k = 0; k < 3; k++) dn[v * 3 + k] = c[k]; continue; }
    // The model's own normal, turned as the surface around the vertex has turned. Where the vertex has gone
    // a long way (a lid), the posed surface's direction outright: the difference between the model's normal
    // and the flat-shaded one at rest is sculpted detail, which doesn't belong on a stretched lid.
    const gone = sstep(len / size[1] / 0.004);
    const m = [0, 1, 2].map((k) => (N[v * 3 + k] + c[k]) * (1 - gone) + now[w + k] * gone), l = Math.hypot(...m) || 1;
    for (let k = 0; k < 3; k++) dn[v * 3 + k] = m[k] / l - N[v * 3 + k];
  }
  prim.addTarget(doc.createPrimitiveTarget(name).setAttribute("POSITION", accessor("VEC3", Float32Array.from(d))).setAttribute("NORMAL", accessor("VEC3", dn)));
  console.log(`  ${name.padEnd(10)} moves ${String(movedCount).padStart(5)} vertices, at most ${(far / size[1]).toFixed(4)} of the height`);
}

// ---------- write ----------
prim.getAttribute("POSITION").setArray(Float32Array.from(P));
prim.getAttribute("NORMAL").setArray(Float32Array.from(N));
prim.getAttribute("TEXCOORD_0").setArray(Float32Array.from(UV));
prim.getAttribute("JOINTS_0").setArray(new (prim.getAttribute("JOINTS_0").getArray().constructor)(J));
prim.getAttribute("WEIGHTS_0").setArray(Float32Array.from(WT));
prim.setAttribute("_PART", accessor("VEC3", Uint8Array.from(part, (v, i) => (i % 3 ? Math.round(v * 255) : (v + 1) * PART_STEP))).setNormalized(true));
prim.getIndices().setArray(Uint32Array.from(T));
mesh.setWeights(TARGETS.map(() => 0)).setExtras({ ...mesh.getExtras(), targetNames: TARGETS });

mkdirSync(dirname(out), { recursive: true });
await new NodeIO().write(out, doc);
console.log(`${before.vertices} -> ${n} vertices, ${before.triangles} -> ${T.length / 3} triangles -> ${out}`);
