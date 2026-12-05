// Checks a chibi build (the last step of scripts/build-model.mjs) and fails loudly on anything that would
// quietly break the site:
//  - the base mesh's bounding box must match the source exactly: face.js and the face build scripts place
//    everything as fractions of it (morph targets and new bones are fine, they don't move base positions)
//  - the source's joints are all still there, in the same order (new ones may only be appended)
//  - skin weights: at most 4 per vertex, each in [0, 1], summing to 1
//  - the expected morph targets, and the file and triangle budgets
// usage: node scripts/verify-model.mjs <source.glb> <built.glb (before compression)> <final.glb>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { statSync } from "node:fs";

const MORPHS = ["eyesShut"];
const BUDGET = { bytes: 1.35e6, triangles: 95000 };

const [, , srcPath, builtPath, finalPath] = process.argv;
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

// --- the compressed file the site loads ---
const fp = prim(fin), bytes = statSync(finalPath).size, tris = triangles(fp);
check(JSON.stringify(joints(fin)) === JSON.stringify(bj), "compression changed the joints");
check(JSON.stringify(morphNames(fin)) === JSON.stringify(MORPHS), "compression lost the morph target names");
const used = fin.getRoot().listExtensionsUsed().map((e) => e.extensionName);
for (const ext of ["EXT_meshopt_compression", "EXT_texture_webp"]) check(used.includes(ext), `${finalPath} doesn't use ${ext}`);
check(bytes <= BUDGET.bytes, `${finalPath} is ${(bytes / 1e6).toFixed(2)} MB, over the ${BUDGET.bytes / 1e6} MB budget`);
check(tris <= BUDGET.triangles, `${tris} triangles, over the ${BUDGET.triangles} budget`);

console.log(`${finalPath}: ${(bytes / 1e6).toFixed(2)} MB, ${tris} triangles, ${fp.getAttribute("POSITION").getCount()} vertices, ` +
  `${bj.length} joints, morphs ${morphNames(fin).join(", ")}; weights sum to 1 within ${worstSum.toExponential(1)}`);
if (errors.length) {
  for (const e of errors) console.error(`FAIL: ${e}`);
  process.exit(1);
}
console.log("ok");
