// Proves clips keyed in Blender play back exactly on the site's chibi: scripts/blender/clip_proof.py keys a test
// clip on every bone and records where each bone ends up; the lab plays the exported clip through clips.js on the
// real model, and every bone must land within 1e-4 of the skeleton's height of where Blender put it.
// It's played twice: as exported (the bones on the chibi's own local axes, so the conversion has nothing to do),
// and re-axed: every bone's local frame turned by a random rotation, with its rest pose, its children's offsets
// and its keys rewritten so the motion is unchanged, as a skeleton from elsewhere (Mixamo) would come.
// usage: node scripts/clip-proof.mjs   (needs Blender: see scripts/blender/run.mjs)
import { NodeIO } from "@gltf-transform/core";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { runBlender } from "./blender/run.mjs";
import { startLab } from "./lab.mjs";

const DIR = ".cache/blender";
runBlender("scripts/blender/clip_proof.py");
await reaxe(`${DIR}/clip-proof.glb`, `${DIR}/clip-proof-reaxed.glb`);
const expected = JSON.parse(readFileSync(`${DIR}/clip-proof.json`, "utf8"));
const keys = Object.keys(expected), times = keys.map(Number); // (keys as Python wrote them, e.g. "0.0")
const ys = Object.values(expected[keys[0]]).map((p) => p[1]), height = Math.max(...ys) - Math.min(...ys);

const lab = await startLab();
let failed = false;
try {
  for (const file of ["clip-proof.glb", "clip-proof-reaxed.glb"]) {
    const page = await lab.open();
    const got = await page.evaluate(([url, times]) => window.__chibi.testClip(url, times), [lab.fileUrl(`${DIR}/${file}`), times]);
    await page.close();
    let worst = { err: 0 }, compared = 0;
    for (const [i, t] of times.entries()) {
      for (const [bone, want] of Object.entries(expected[keys[i]])) {
        const have = got[t]?.[bone];
        if (!have) throw new Error(`bone ${bone} missing on the site's chibi`);
        const err = Math.hypot(have[0] - want[0], have[1] - want[1], have[2] - want[2]) / height;
        if (err > worst.err) worst = { err, bone, t };
        compared++;
      }
    }
    const ok = worst.err <= 1e-4;
    failed ||= !ok;
    console.log(`${ok ? "ok  " : "FAIL"} ${file}: ${compared} bone positions over ${times.length} keys; worst ` +
      `${worst.err.toExponential(2)} of the skeleton's height` + (worst.bone ? ` (${worst.bone} at ${worst.t.toFixed(3)} s)` : ""));
  }
} finally {
  await lab.close();
}
if (failed) { console.error("the clip doesn't land where Blender put it"); process.exit(1); }

// Turns every bone's local frame by a random rotation S (world' = world · S), keeping the motion: a node's local
// rotation becomes S_parent⁻¹ · q · S_self and its offset S_parent⁻¹ · t, at rest and in every key.
async function reaxe(src, out) {
  const io = new NodeIO(), doc = await io.read(src), root = doc.getRoot();
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const S = new Map(), I = new THREE.Quaternion(), parent = new Map();
  for (const n of root.listNodes()) {
    if (n.getName().startsWith("mixamorig")) S.set(n, new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3)));
    for (const c of n.listChildren()) parent.set(c, n);
  }
  const frames = (n) => [(S.get(parent.get(n)) ?? I).clone().invert(), S.get(n) ?? I];
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const n of root.listNodes()) {
    const [SaInv, Sb] = frames(n);
    n.setRotation(q.fromArray(n.getRotation()).premultiply(SaInv).multiply(Sb).toArray());
    n.setTranslation(v.fromArray(n.getTranslation()).applyQuaternion(SaInv).toArray());
  }
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const n = ch.getTargetNode(), path = ch.getTargetPath(), output = ch.getSampler().getOutput();
      const [SaInv, Sb] = frames(n), a = output.getArray().slice();
      if (path === "rotation") for (let i = 0; i < a.length; i += 4) q.fromArray(a, i).premultiply(SaInv).multiply(Sb).toArray(a, i);
      else if (path === "translation") for (let i = 0; i < a.length; i += 3) v.fromArray(a, i).applyQuaternion(SaInv).toArray(a, i);
      ch.getSampler().setOutput(doc.createAccessor().setType(output.getType()).setArray(a).setBuffer(output.getBuffer()));
    }
  }
  await io.write(out, doc);
}
