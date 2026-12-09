// Makes the lighter chibi that touch screens load (public/chibi-rigged-lite.glb): the same model with about a
// third of the triangles. It only takes edges away (meshoptimizer's simplifier keeps a subset of the
// vertices and never moves one), so every vertex left keeps its skin weights, its morph targets, its part
// mark and its place on the texture as they were.
//  - Where the face folds, nothing is touched: the rims of the slits the lids shut over, the lids and lips
//    near their edges (wherever a morph target stretches or squeezes the surface by more than FOLD),
//    everything scripts/face-rig.mjs added (the inside of the mouth, the teeth) and the brows. Their shape at
//    rest says nothing of how far they travel: simplified, they would crease or tear when they move.
//  - Everywhere else the simplifier weighs, besides the shape at rest, how each vertex moves: what each morph
//    target does to it, and how it bends with the skeleton (the middle of the bones it hangs from). So the
//    cheeks and chin keep the edges the jaw and the smile need, the knuckles, elbows and knees the ones they
//    bend along, and the hair the ones its locks swing on.
//  - The roughness and normal textures are halved (the colour, which has the face painted in it, is not).
// scripts/bake-ao.mjs runs again on the result (its values are smoothed between neighbouring vertices).
// usage: node scripts/lite-model.mjs <in.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PART_STEP, BROWS } from "../src/chibi/face-parts.js";

const [, , src, out] = process.argv;
const TRIANGLES = 40000;   // what to aim for, the untouched parts included
// how much each of these counts against a change of shape (a change of 1 / weight over a distance d counts as
// moving the surface by d; positions are in units of the model's size)
const WEIGHTS = { normal: 0.5, uv: 1, bones: 2, shade: 0.2, morph: 2 };
// a fold: a morph target moves two neighbouring vertices apart or together by this much of the distance
// between them
const FOLD = 1;
const BROW = 0.5;        // a vertex is part of a brow from this much of its weight
const TEXTURE = 1024;    // the size of the textures other than the colour

await MeshoptSimplifier.ready;
const doc = await new NodeIO().read(src);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const get = (s) => prim.getAttribute(s).getArray();
const P = get("POSITION"), N = get("NORMAL"), UV = get("TEXCOORD_0"), J = get("JOINTS_0"), W = get("WEIGHTS_0"), PART = get("_PART"), AO = get("_AO");
const I = Uint32Array.from(prim.getIndices().getArray());
const n = P.length / 3;

const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
const height = hi[1] - lo[1];
const skin = doc.getRoot().listSkins()[0].listJoints();
const added = (i) => PART[i * 3] > 1.5 * PART_STEP;
// the morph targets that move the skin (the others only move parts that are kept whole anyway)
const morphs = prim.listTargets().map((t) => t.getAttribute("POSITION").getArray())
  .filter((d) => { for (let i = 0; i < n; i++) if (!added(i) && (d[i * 3] || d[i * 3 + 1] || d[i * 3 + 2])) return true; return false; });

// --- what must stay as it is ---
const lock = new Uint8Array(n);
const count = { rim: 0, fold: 0, mouth: 0, brow: 0 };
// the rims of the slits: the edges left with a triangle on one side only once a target has moved the mesh
// (points compared by where they are: a vertex is stored once per patch of the texture)
for (const d of morphs) {
  const ids = new Map(), weld = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = [0, 1, 2].map((c) => Math.round((P[i * 3 + c] + d[i * 3 + c]) * 1e5)).join(",");
    weld[i] = ids.get(k) ?? (ids.set(k, ids.size), ids.size - 1);
  }
  const sides = new Map();
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t + e], b = I[t + (e + 1) % 3], wa = weld[a], wb = weld[b];
    if (wa === wb) continue;
    const k = wa < wb ? wa * 1e6 + wb : wb * 1e6 + wa, seen = sides.get(k);
    if (seen) seen.n++; else sides.set(k, { n: 1, a, b });
  }
  for (const { n: times, a, b } of sides.values()) if (times === 1) lock[a] = lock[b] = 1;
}
for (let i = 0; i < n; i++) if (lock[i]) count.rim++;
for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
  const a = I[t + e], b = I[t + (e + 1) % 3];
  if (added(a) || added(b)) continue;
  const apart = Math.max(Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), 1e-5 * height);
  if (morphs.some((d) => Math.hypot(d[a * 3] - d[b * 3], d[a * 3 + 1] - d[b * 3 + 1], d[a * 3 + 2] - d[b * 3 + 2]) > FOLD * apart)) lock[a] = lock[b] = 1;
}
const brow = new Set(skin.map((j, i) => (BROWS.includes(j.getName()) ? i : -1)));
const onBrow = (i) => [0, 1, 2, 3].reduce((w, k) => w + (brow.has(J[i * 4 + k]) ? W[i * 4 + k] : 0), 0) > BROW;
// (and the outermost vertex each way: face.js places the face as fractions of the bounding box)
const outermost = (i) => [0, 1, 2].some((k) => P[i * 3 + k] === lo[k] || P[i * 3 + k] === hi[k]);
for (let i = 0; i < n; i++) {
  if (lock[i]) count.fold++;
  else if (added(i)) { lock[i] = 1; count.mouth++; }
  else if (onBrow(i)) { lock[i] = 1; count.brow++; }
  else if (outermost(i)) lock[i] = 1;
}
// a vertex stored twice in one place (a seam of the texture, the two sides of a slit) is one point to the
// simplifier: kept, all of its copies are
const at = new Map(), key = (i) => `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]}`;
for (let i = 0; i < n; i++) if (lock[i]) at.set(key(i), 1);
for (let i = 0; i < n; i++) if (!lock[i] && at.has(key(i))) lock[i] = 1;

// --- what the simplifier weighs besides the shape ---
// the middle of the bones a vertex hangs from: two vertices that bend differently are far apart in this. (A
// bone scripts/extra-bones.mjs added sits in the middle of the head with the others: its part is out at its tip.)
const joints = skin.map((j) => {
  const tip = j.getExtras().tip;
  if (!tip) return j.getWorldMatrix().slice(12, 15);
  const m = j.getParentNode().getWorldMatrix(), [x, y, z] = j.getTranslation().map((v, k) => v + tip[k]);
  return [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
});
const STRIDE = 9 + morphs.length * 3, A = new Float32Array(n * STRIDE);
if (STRIDE > 32) throw new Error(`${STRIDE} values per vertex for the simplifier to weigh, and it takes 32`);
for (let i = 0; i < n; i++) {
  const a = i * STRIDE;
  A.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2], UV[i * 2], UV[i * 2 + 1]], a);
  for (let k = 0; k < 4; k++) { const w = W[i * 4 + k], at = joints[J[i * 4 + k]]; for (let c = 0; c < 3; c++) A[a + 5 + c] += w * at[c]; }
  A[a + 8] = AO[i] / 255;
  for (const [k, d] of morphs.entries()) for (let c = 0; c < 3; c++) A[a + 9 + k * 3 + c] = d[i * 3 + c];
}
const weights = [...Array(3).fill(WEIGHTS.normal), ...Array(2).fill(WEIGHTS.uv), ...Array(3).fill(WEIGHTS.bones), WEIGHTS.shade, ...Array(morphs.length * 3).fill(WEIGHTS.morph)];

const [kept, error] = MeshoptSimplifier.simplifyWithAttributes(I, Float32Array.from(P), 3, A, STRIDE, weights, lock, TRIANGLES * 3, 1);

// --- drop the vertices nothing uses any more, keeping the order they were in ---
const used = new Uint8Array(n); for (const i of kept) used[i] = 1;
const to = new Int32Array(n).fill(-1); let m = 0;
for (let i = 0; i < n; i++) if (used[i]) to[i] = m++;
const shrink = (accessor) => {
  const from = accessor.getArray(), size = accessor.getElementSize(), next = new from.constructor(m * size);
  for (let i = 0; i < n; i++) if (to[i] >= 0) for (let k = 0; k < size; k++) next[to[i] * size + k] = from[i * size + k];
  accessor.setArray(next);
};
for (const s of prim.listSemantics()) shrink(prim.getAttribute(s));
for (const target of prim.listTargets()) for (const s of target.listSemantics()) shrink(target.getAttribute(s));
prim.getIndices().setArray(Uint32Array.from(kept, (i) => to[i]));

console.log(`${I.length / 3} -> ${kept.length / 3} triangles, ${n} -> ${m} vertices (kept as they were: ${count.rim} on the rims of the slits, ${count.fold - count.rim} more where the face folds, ${count.mouth} inside the mouth, ${count.brow} in the brows); the simplifier's error: ${(error * MeshoptSimplifier.getScale(Float32Array.from(P), 3) / height).toFixed(4)} of the height`);
// --- smaller textures, all but the colour ---
const colour = prim.getMaterial().getBaseColorTexture();
for (const texture of doc.getRoot().listTextures()) {
  if (texture === colour) continue;
  texture.setImage(await sharp(texture.getImage()).resize(TEXTURE, TEXTURE).png().toBuffer()).setMimeType("image/png");
}

mkdirSync(dirname(out), { recursive: true });
await new NodeIO().write(out, doc);
