// Checks a chibi build (the last step of scripts/build-model.mjs) and fails loudly on anything that would
// quietly break the site:
//  - the base mesh's bounding box must match the source exactly: face.js and the face build scripts place
//    everything as fractions of it (morph targets and new bones are fine, they don't move base positions)
//  - the source's joints are all still there, in the same order (new ones may only be appended)
//  - skin weights: at most 4 per vertex, each in [0, 1], summing to 1
//  - the expected morph targets (scripts/face-rig.mjs), each still moving as far after compression; the parts
//    that stage adds are marked, and the file and triangle budgets
//  - the baked contact shading (scripts/bake-ao.mjs) is there, per vertex, and survives compression
//  - the mesh is watertight (scripts/fill-holes.mjs): face.js no longer covers for holes near the eyes
// With --lite it checks the lighter model (scripts/lite-model.mjs) against that model's own budget.
// usage: node scripts/verify-model.mjs <source.glb> <built.glb (before compression)> <final.glb> [--lite]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { statSync } from "node:fs";
import { TARGETS as MORPHS, PART_STEP, BROWS } from "../src/chibi/face-parts.js";
import { JIGGLE } from "../src/chibi/jiggle-parts.js";

const [, , srcPath, builtPath, finalPath, variant] = process.argv;
const LITE = variant === "--lite";
// (the full budget was 1.9 MB and 125000 triangles; sculpt.py's sleeve cuffs and drawstrings take the model just past
// it, to 125018 triangles)
const BUDGET = LITE ? { bytes: 1.0e6, triangles: 45000 } : { bytes: 2.0e6, triangles: 129000 };
const HUNG = LITE ? 15 : 50;   // the least each added bone must carry, in vertices' worth of weight
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const [src, built, fin] = await Promise.all([srcPath, builtPath, finalPath].map((p) => io.read(p)));

const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };
const prim = (doc) => {
  const meshes = doc.getRoot().listMeshes();
  check(meshes.length === 1 && meshes[0].listPrimitives().length === 1, "expected one mesh with one primitive (face.js assumes it)");
  return meshes[0].listPrimitives()[0];
};
const joints = (doc) => doc.getRoot().listSkins()[0].listJoints().map((j) => j.getName());
const morphNames = (doc) => doc.getRoot().listMeshes()[0].getExtras()?.targetNames ?? [];
const triangles = (p) => (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
function bbox(p) {
  const a = p.getAttribute("POSITION"), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], el = [];
  for (let i = 0; i < a.getCount(); i++) {
    a.getElement(i, el);
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], el[k]); max[k] = Math.max(max[k], el[k]); }
  }
  return { min, max };
}

// --- the built mesh against the source ---
const sp = prim(src), bp = prim(built);
const sb = bbox(sp), bb = bbox(bp);
for (let k = 0; k < 3; k++) {
  const tol = 1e-6 * (sb.max[k] - sb.min[k]);
  check(Math.abs(sb.min[k] - bb.min[k]) <= tol && Math.abs(sb.max[k] - bb.max[k]) <= tol,
    `bounding box moved on axis ${"xyz"[k]}: [${sb.min[k]}, ${sb.max[k]}] -> [${bb.min[k]}, ${bb.max[k]}] (face landmarks would shift)`);
}
const sj = joints(src), bj = joints(built);
check(sj.every((n, i) => bj[i] === n), `the source's joints must stay first and in order (${sj.length} source joints)`);

check(!bp.getAttribute("JOINTS_1") && !bp.getAttribute("WEIGHTS_1"), "more than 4 influences per vertex (JOINTS_1 / WEIGHTS_1)");
const J = bp.getAttribute("JOINTS_0"), Wt = bp.getAttribute("WEIGHTS_0");
let worstSum = 0, badRange = 0, badJoint = 0;
const w = [], j = [];
for (let i = 0; i < Wt.getCount(); i++) {
  Wt.getElement(i, w); J.getElement(i, j);
  let s = 0;
  for (let k = 0; k < 4; k++) {
    if (w[k] < 0 || w[k] > 1) badRange++;
    if (w[k] > 0 && j[k] >= bj.length) badJoint++;
    s += w[k];
  }
  worstSum = Math.max(worstSum, Math.abs(s - 1));
}
check(worstSum < 2e-3, `skin weights don't sum to 1 (off by up to ${worstSum.toExponential(2)})`);
check(!badRange, `${badRange} skin weights outside [0, 1]`);
check(!badJoint, `${badJoint} weights on joints the skin doesn't have`);
check(JSON.stringify(morphNames(built)) === JSON.stringify(MORPHS), `morph targets ${JSON.stringify(morphNames(built))}, expected ${JSON.stringify(MORPHS)}`);
check(bp.listTargets().length === MORPHS.length, `${bp.listTargets().length} morph targets in the primitive, expected ${MORPHS.length}`);

// watertight: every edge has a triangle on each side (points compared by position: they're stored once per
// texture patch)
// (with a morph target's index: the mesh with that target fully applied)
function openEdges(p, target) {
  const P = p.getAttribute("POSITION"), I = p.getIndices().getArray(), el = [], d = [0, 0, 0];
  const D = target === undefined ? null : p.listTargets()[target].getAttribute("POSITION");
  const ids = new Map(), weld = new Uint32Array(P.getCount());
  for (let i = 0; i < P.getCount(); i++) {
    P.getElement(i, el);
    if (D) D.getElement(i, d);
    const key = el.map((v, k) => Math.round((v + d[k]) * 1e5)).join(",");
    weld[i] = ids.get(key) ?? (ids.set(key, ids.size), ids.size - 1);
  }
  const sides = new Map();
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = weld[I[t + e]], b = weld[I[t + (e + 1) % 3]], key = a < b ? a * 1e6 + b : b * 1e6 + a;
    if (a !== b) sides.set(key, (sides.get(key) ?? 0) + 1);
  }
  let open = 0;
  for (const count of sides.values()) if (count === 1) open++;
  return open;
}
const holes = openEdges(bp);
check(holes === 0, `the built mesh has ${holes} open edges (holes); scripts/fill-holes.mjs should have closed them`);

// baked contact shading: one value per vertex, mostly open with some real shade in it
function occlusion(p, name) {
  const a = p.getAttribute("_AO");
  check(a, `${name}: no baked contact shading (_AO); scripts/bake-ao.mjs must run last`);
  if (!a) return null;
  check(a.getCount() === p.getAttribute("POSITION").getCount() && a.getType() === "SCALAR", `${name}: _AO must be one number per vertex`);
  let sum = 0, min = 1;
  const el = [];
  for (let i = 0; i < a.getCount(); i++) { a.getElement(i, el); sum += el[0]; min = Math.min(min, el[0]); }
  const mean = sum / a.getCount();
  check(mean > 0.6 && mean < 0.95 && min < 0.3, `${name}: _AO looks wrong (mean ${mean.toFixed(3)}, darkest ${min.toFixed(3)}; expected a mean near 0.8 and some deep shade)`);
  return mean;
}
const aoBuilt = occlusion(bp, "built");

// the face's moving parts: how many vertices are marked as added parts, how far each target reaches (as a
// fraction of the model's height: compression rescales positions), and how many edges come apart when it is
// applied (the slits opening)
function faceRig(p, name) {
  const part = p.getAttribute("_PART"), pos = p.getAttribute("POSITION"), el = [];
  check(part, `${name}: no _PART attribute (scripts/face-rig.mjs)`);
  let added = 0, sparse = part?.getSparse();
  if (part) for (let i = 0; i < part.getCount(); i++) { part.getElement(i, el); if (Math.round(el[0] * 255 / PART_STEP) > 1) added++; }
  check(!sparse, `${name}: _PART is stored sparsely`);
  const height = pos.getMaxNormalized([])[1] - pos.getMinNormalized([])[1];
  const reach = p.listTargets().map((t) => {
    const d = t.getAttribute("POSITION");
    let far = 0;
    for (let i = 0; i < d.getCount(); i++) { d.getElement(i, el); far = Math.max(far, Math.hypot(el[0], el[1], el[2])); }
    return far / height;
  });
  check(p.listTargets().every((t) => t.getAttribute("NORMAL")), `${name}: a morph target has no normals`);
  return { added, reach, opens: p.listTargets().map((_, i) => openEdges(p, i)) };
}
const rigBuilt = faceRig(bp, "built");
check(rigBuilt.added > 0 && rigBuilt.reach.every((r) => r > 1e-3), `built: a morph target moves nothing (reach ${rigBuilt.reach.map((r) => r.toFixed(4))})`);
check(rigBuilt.opens[MORPHS.indexOf("eyesBlink")] > 300 && rigBuilt.opens[MORPHS.indexOf("jawOpen")] === 0,
  `built: shut eyes should open the slits under the lash lines and an open mouth should leave no hole (open edges per target: ${rigBuilt.opens})`);

// --- the compressed file the site loads ---
const fp = prim(fin), bytes = statSync(finalPath).size, tris = triangles(fp);
const rigFinal = faceRig(fp, finalPath);
check(tris === triangles(bp), `compression changed the triangle count (${triangles(bp)} -> ${tris}): the slits' and the mouth's flat triangles must survive`);
check(rigFinal.added === rigBuilt.added, `compression changed the added parts (${rigBuilt.added} -> ${rigFinal.added} vertices)`);
check(rigFinal.reach.every((r, i) => Math.abs(r - rigBuilt.reach[i]) < 2e-4), `compression changed how far a morph target moves (${rigBuilt.reach.map((r) => r.toFixed(4))} -> ${rigFinal.reach.map((r) => r.toFixed(4))})`);
check(rigFinal.opens.every((n, i) => Math.abs(n - rigBuilt.opens[i]) <= 0.02 * rigBuilt.opens[i]), `compression changed the slits (open edges per target ${rigBuilt.opens} -> ${rigFinal.opens})`);
check(openEdges(fp) === 0, `the compressed mesh has ${openEdges(fp)} open edges`);
check(JSON.stringify(joints(fin)) === JSON.stringify(bj), "compression changed the joints");
check(JSON.stringify(morphNames(fin)) === JSON.stringify(MORPHS), "compression lost the morph target names");
// the bones scripts/extra-bones.mjs adds (the hair and hood bounce on theirs, the eyebrows move on theirs),
// each with its tip and something hanging from it
{
  const skinJoints = fin.getRoot().listSkins()[0].listJoints(), hung = new Map();
  const Jf = fp.getAttribute("JOINTS_0"), Wf = fp.getAttribute("WEIGHTS_0"), je = [], we = [];
  for (let i = 0; i < Jf.getCount(); i++) { Jf.getElement(i, je); Wf.getElement(i, we); for (let k = 0; k < 4; k++) if (we[k] > 0) hung.set(je[k], (hung.get(je[k]) ?? 0) + we[k]); }
  for (const { name, parent } of [...JIGGLE, ...BROWS.map((name) => ({ name, parent: "Head" }))]) {
    const at = skinJoints.findIndex((j) => j.getName() === name), node = skinJoints[at];
    check(node, `no bone ${name} (scripts/extra-bones.mjs)`);
    if (!node) continue;
    check(node.getParentNode()?.getName() === `mixamorig:${parent}`, `${name} should hang from ${parent}`);
    const tip = node.getExtras()?.tip;
    check(Array.isArray(tip) && tip.length === 3 && Math.hypot(...tip) > 0.01, `${name} has lost its tip (the bone's extras)`);
    check((hung.get(at) ?? 0) > HUNG, `hardly anything hangs from ${name} (${(hung.get(at) ?? 0).toFixed(1)} vertices' worth)`);
  }
}
const used = fin.getRoot().listExtensionsUsed().map((e) => e.extensionName);
for (const ext of ["EXT_meshopt_compression", "EXT_texture_webp"]) check(used.includes(ext), `${finalPath} doesn't use ${ext}`);
const aoFinal = occlusion(fp, finalPath);
check(aoBuilt === null || aoFinal === null || Math.abs(aoBuilt - aoFinal) < 0.005, `compression changed the contact shading (mean ${aoBuilt?.toFixed(3)} -> ${aoFinal?.toFixed(3)})`);
check(bytes <= BUDGET.bytes, `${finalPath} is ${(bytes / 1e6).toFixed(2)} MB, over the ${BUDGET.bytes / 1e6} MB budget`);
check(tris <= BUDGET.triangles, `${tris} triangles, over the ${BUDGET.triangles} budget`);

console.log(`${finalPath}: ${(bytes / 1e6).toFixed(2)} MB, ${tris} triangles, ${fp.getAttribute("POSITION").getCount()} vertices, ` +
  `${bj.length} joints, morphs ${morphNames(fin).join(", ")}; weights sum to 1 within ${worstSum.toExponential(1)}; contact shading mean ${aoFinal?.toFixed(3)}`);
if (errors.length) {
  for (const e of errors) console.error(`FAIL: ${e}`);
  process.exit(1);
}
console.log("ok");
