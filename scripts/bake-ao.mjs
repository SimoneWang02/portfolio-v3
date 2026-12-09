// Bakes soft contact shading (ambient occlusion) into the chibi, one value per vertex in the attribute _AO
// (1: open to the sky, 0: buried): how much of the half-space in front of each point the model itself blocks
// within RADIUS. The texture has no shading painted in, so this is what darkens the forehead under the fringe,
// the neck under the chin, the inside of the hood, between the fingers. src/chibi/face.js applies it.
// Everything here is deterministic (no random numbers), so the model rebuilds byte for byte.
// usage: node scripts/bake-ao.mjs <in.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PART_STEP } from "../src/chibi/face-parts.js";

const [, , src, out] = process.argv;
const RADIUS = 0.14;   // how far away something can be and still shade a point, as a fraction of the height
const RAYS = 160;      // directions tried per point
const SMOOTH = 2;      // passes of averaging with neighbouring vertices, to take the grain out
const LEAF = 4;

const doc = await new NodeIO().read(src);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute("POSITION").getArray(), N = prim.getAttribute("NORMAL").getArray();
// the parts scripts/face-rig.mjs adds inside the mouth are left out: they have no shape at rest, are shaded by
// face.js on its own terms, and mustn't shade the skin
const PART = prim.getAttribute("_PART")?.getArray(), added = (i) => !!PART && PART[i * 3] > 1.5 * PART_STEP;
// and the drawstrings (pieces of their own, which swing off the chest) mustn't leave their shadow on it
const loose = swinging(["stringL", "stringR"]);
const I = prim.getIndices().getArray().filter((_, k, all) => { const t = k - k % 3; return [all[t], all[t + 1], all[t + 2]].every((i) => !added(i) && !loose[i]); });
const n = P.length / 3, nt = I.length / 3;
let minY = Infinity, maxY = -Infinity;
for (let i = 0; i < n; i++) { minY = Math.min(minY, P[i * 3 + 1]); maxY = Math.max(maxY, P[i * 3 + 1]); }
const height = maxY - minY, D = RADIUS * height, EPS = 0.0015 * height;

// ---- a box tree over the triangles, for fast ray casts ----
const cen = new Float32Array(nt * 3), lo = new Float32Array(nt * 3), hi = new Float32Array(nt * 3);
for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
  const a = P[I[t * 3] * 3 + k], b = P[I[t * 3 + 1] * 3 + k], c = P[I[t * 3 + 2] * 3 + k];
  lo[t * 3 + k] = Math.min(a, b, c); hi[t * 3 + k] = Math.max(a, b, c); cen[t * 3 + k] = (a + b + c) / 3;
}
const order = new Uint32Array(nt).map((_, i) => i);
const bounds = new Float32Array(nt * 2 * 6), first = new Int32Array(nt * 2), count = new Int32Array(nt * 2), right = new Int32Array(nt * 2);
let nodes = 0;
function build(start, end) {
  const node = nodes++, b = node * 6;
  const cLo = [Infinity, Infinity, Infinity], cHi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 3; k++) { bounds[b + k] = Infinity; bounds[b + 3 + k] = -Infinity; }
  for (let i = start; i < end; i++) for (let k = 0; k < 3; k++) {
    const t = order[i] * 3 + k;
    if (lo[t] < bounds[b + k]) bounds[b + k] = lo[t];
    if (hi[t] > bounds[b + 3 + k]) bounds[b + 3 + k] = hi[t];
    if (cen[t] < cLo[k]) cLo[k] = cen[t];
    if (cen[t] > cHi[k]) cHi[k] = cen[t];
  }
  if (end - start <= LEAF) { first[node] = start; count[node] = end - start; return node; }
  const axis = cHi[0] - cLo[0] > cHi[1] - cLo[1] ? (cHi[0] - cLo[0] > cHi[2] - cLo[2] ? 0 : 2) : (cHi[1] - cLo[1] > cHi[2] - cLo[2] ? 1 : 2);
  order.subarray(start, end).sort((a, c) => cen[a * 3 + axis] - cen[c * 3 + axis] || a - c);
  const mid = (start + end) >> 1;
  build(start, mid);              // the left child is always the next node
  right[node] = build(mid, end);
  return node;
}
build(0, nt);
// the fingers move apart (scripts/blender/sculpt.py separates them), so one finger mustn't shade another: each
// point and triangle is tagged with the finger that mostly moves it (0: none)
const fingerOf = fingers();
const TF = new Int32Array(nt);
for (let i = 0; i < nt; i++) TF[i] = fingerOf[I[order[i] * 3]];
// triangles in tree order: a corner and two edges each
const T = new Float64Array(nt * 9);
for (let i = 0; i < nt; i++) {
  const t = order[i] * 3, a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
  for (let k = 0; k < 3; k++) { T[i * 9 + k] = P[a + k]; T[i * 9 + 3 + k] = P[b + k] - P[a + k]; T[i * 9 + 6 + k] = P[c + k] - P[a + k]; }
}
const stack = new Int32Array(128);
// distance to the nearest surface along a ray, or `far` if there is none that close
function cast(ox, oy, oz, dx, dy, dz, far, finger) {
  const ix = 1 / (Math.abs(dx) < 1e-12 ? 1e-12 : dx), iy = 1 / (Math.abs(dy) < 1e-12 ? 1e-12 : dy), iz = 1 / (Math.abs(dz) < 1e-12 ? 1e-12 : dz);
  let sp = 0, best = far;
  stack[sp++] = 0;
  while (sp) {
    const node = stack[--sp], b = node * 6;
    let t0 = (bounds[b] - ox) * ix, t1 = (bounds[b + 3] - ox) * ix, near = Math.min(t0, t1), exit = Math.max(t0, t1);
    t0 = (bounds[b + 1] - oy) * iy; t1 = (bounds[b + 4] - oy) * iy; near = Math.max(near, Math.min(t0, t1)); exit = Math.min(exit, Math.max(t0, t1));
    t0 = (bounds[b + 2] - oz) * iz; t1 = (bounds[b + 5] - oz) * iz; near = Math.max(near, Math.min(t0, t1)); exit = Math.min(exit, Math.max(t0, t1));
    if (exit < 0 || near > exit || near > best) continue;
    if (!count[node]) { stack[sp++] = right[node]; stack[sp++] = node + 1; continue; }
    for (let i = first[node], end = i + count[node]; i < end; i++) {
      if (finger && TF[i] && TF[i] !== finger) continue;
      const o = i * 9, e1x = T[o + 3], e1y = T[o + 4], e1z = T[o + 5], e2x = T[o + 6], e2y = T[o + 7], e2z = T[o + 8];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-14 && det < 1e-14) continue;   // either side of a triangle blocks
      const inv = 1 / det, sx = ox - T[o], sy = oy - T[o + 1], sz = oz - T[o + 2];
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-9 && t < best) best = t;
    }
  }
  return best;
}

// ---- one value per position: vertices split by UV seams share it, so no seam shows ----
const ids = new Map(), weld = new Uint32Array(n);
let nw = 0;
for (let i = 0; i < n; i++) {
  const key = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  let id = ids.get(key);
  if (id === undefined) ids.set(key, id = nw++);
  weld[i] = id;
}
const wp = new Float64Array(nw * 3), wn = new Float64Array(nw * 3), wf = new Int32Array(nw);
for (let i = 0; i < n; i++) wf[weld[i]] ||= fingerOf[i];
for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { wp[weld[i] * 3 + k] = P[i * 3 + k]; if (!added(i)) wn[weld[i] * 3 + k] += N[i * 3 + k]; }

// directions over a hemisphere, more of them near its pole (cosine-weighted), on a spiral
const dirs = new Float64Array(RAYS * 3);
for (let k = 0; k < RAYS; k++) {
  const u = (k + 0.5) / RAYS, r = Math.sqrt(u), phi = k * Math.PI * (3 - Math.sqrt(5));
  dirs[k * 3] = r * Math.cos(phi); dirs[k * 3 + 1] = r * Math.sin(phi); dirs[k * 3 + 2] = Math.sqrt(1 - u);
}
let ao = new Float64Array(nw);
for (let v = 0; v < nw; v++) {
  let nx = wn[v * 3], ny = wn[v * 3 + 1], nz = wn[v * 3 + 2];
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  // a frame around the normal, turned by a different angle at each vertex so the spiral's pattern doesn't repeat
  const s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
  const t1x = 1 + s * nx * nx * a, t1y = s * b, t1z = -s * nx, t2x = b, t2y = s + ny * ny * a, t2z = -ny;
  const turn = (v * 0.61803398875) % 1 * 2 * Math.PI, ct = Math.cos(turn), st = Math.sin(turn);
  const ox = wp[v * 3] + nx * EPS, oy = wp[v * 3 + 1] + ny * EPS, oz = wp[v * 3 + 2] + nz * EPS;
  let blocked = 0;
  for (let k = 0; k < RAYS; k++) {
    const lx = dirs[k * 3] * ct - dirs[k * 3 + 1] * st, ly = dirs[k * 3] * st + dirs[k * 3 + 1] * ct, lz = dirs[k * 3 + 2];
    const dx = t1x * lx + t2x * ly + nx * lz, dy = t1y * lx + t2y * ly + ny * lz, dz = t1z * lx + t2z * ly + nz * lz;
    const t = cast(ox, oy, oz, dx, dy, dz, D, wf[v]);
    blocked += 1 - t / D;   // nearer things shade more
  }
  ao[v] = 1 - blocked / RAYS;
}

// ---- smooth over the surface ----
const nbr = Array.from({ length: nw }, () => new Set());
for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
  const a = weld[I[t + e]], b = weld[I[t + (e + 1) % 3]];
  if (a !== b) { nbr[a].add(b); nbr[b].add(a); }
}
for (let pass = 0; pass < SMOOTH; pass++) {
  const next = new Float64Array(nw);
  for (let v = 0; v < nw; v++) {
    let sum = 0;
    for (const u of nbr[v]) sum += ao[u];
    next[v] = nbr[v].size ? 0.5 * ao[v] + 0.5 * sum / nbr[v].size : ao[v];
  }
  ao = next;
}

// the front of the neck, between the chin and the hood's V: the big head over it shades it so deeply that the
// skin, which keeps its warmth in the shade (src/chibi/looks.js), went orange. It keeps NECK.KEEP of its shading.
// Each range is [a, b, c, d] in glTF x, height and forward (as in scripts/blender/sculpt.py): none of it at a,
// all from b to c, none again at d.
const NECK = { X: [-0.05, -0.04, 0.04, 0.05], UP: [0.49, 0.5, 0.53, 0.545], FWD: [-0.03, 0.0, 0.045, 0.06], KEEP: 0.6 };
const band = (v, [a, b, c, d]) => {
  const t = v < b ? (v - a) / (b - a) : (d - v) / (d - c), s = Math.min(1, Math.max(0, t));
  return s * s * (3 - 2 * s);
};
for (let v = 0; v < nw; v++) {
  const k = band(wp[v * 3], NECK.X) * band(wp[v * 3 + 1], NECK.UP) * band(wp[v * 3 + 2], NECK.FWD);
  ao[v] = 1 - (1 - ao[v]) * (1 - (1 - NECK.KEEP) * k);
}

const bytes = new Uint8Array(n);
let dark = 0, sum = 0;
for (let i = 0; i < n; i++) { bytes[i] = added(i) ? 255 : Math.round(Math.min(1, Math.max(0, ao[weld[i]])) * 255); sum += bytes[i]; if (bytes[i] < 128) dark++; }
prim.setAttribute("_AO", doc.createAccessor("ao").setType("SCALAR").setNormalized(true).setArray(bytes).setBuffer(doc.getRoot().listBuffers()[0]));
console.log(`baked occlusion: ${nw} points, ${RAYS} rays each, reach ${D.toFixed(3)}; mean ${(sum / n / 255).toFixed(3)}, ${(100 * dark / n).toFixed(1)}% of vertices under half open`);

mkdirSync(dirname(out), { recursive: true });
await new NodeIO().write(out, doc);
console.log(`wrote ${out}`);

// the points of every piece of the mesh (points in the same place are one) that any of these bones moves
function swinging(names) {
  const joints = doc.getRoot().listSkins()[0]?.listJoints() ?? [];
  const want = new Set(names.map((name) => joints.findIndex((j) => j.getName() === name)).filter((j) => j >= 0));
  const n = P.length / 3, out = new Uint8Array(n);
  if (!want.size) return out;
  const J = prim.getAttribute("JOINTS_0").getArray(), W = prim.getAttribute("WEIGHTS_0").getArray();
  const root = new Int32Array(n).map((_, i) => i), find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const join = (a, b) => { root[find(a)] = find(b); };
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => Math.round(P[i * 3 + k] * 1e5)).join();
    if (at.has(key)) join(i, at.get(key)); else at.set(key, i);
  }
  const all = prim.getIndices().getArray();
  for (let t = 0; t < all.length; t += 3) { join(all[t], all[t + 1]); join(all[t], all[t + 2]); }
  const moved = new Set();
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) if (W[i * 4 + k] > 0 && want.has(J[i * 4 + k])) moved.add(find(i));
  for (let i = 0; i < n; i++) out[i] = moved.has(find(i)) ? 1 : 0;
  return out;
}

// for each point, which finger (1..8: index to pinky, left then right) moves it most, or 0
function fingers() {
  const joints = doc.getRoot().listSkins()[0]?.listJoints() ?? [];
  const which = joints.map((j) => {
    const m = /(Left|Right)Hand(Index|Middle|Ring|Pinky)\d$/.exec(j.getName());
    return m ? (m[1] === "Left" ? 0 : 4) + ["Index", "Middle", "Ring", "Pinky"].indexOf(m[2]) + 1 : 0;
  });
  const n = P.length / 3, out = new Int32Array(n);
  const J = prim.getAttribute("JOINTS_0")?.getArray(), W = prim.getAttribute("WEIGHTS_0")?.getArray();
  if (!J) return out;
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + best]) best = k;
    out[i] = which[J[i * 4 + best]] ?? 0;
  }
  return out;
}
