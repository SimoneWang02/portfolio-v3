// Builds the chibi the site loads (npm run optimize-model): models-src/chibi-rigged-source.glb (Tripo's export)
// goes through each stage below in turn, each reading the previous stage's GLB and writing its own into
// .cache/model/, then gltf-transform compresses it into public/, and verify-model.mjs checks the result.
// The lighter model that touch screens load is made from the last stage's, the same way.
// usage: node scripts/build-model.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "models-src/chibi-rigged-source.glb";
const OUT = "public/chibi-rigged.glb";
const STAGES = [
  "scripts/sculpt.mjs",        // sleeve cuffs, loose drawstrings, the hood's V (Blender: scripts/blender/sculpt.py)
  "scripts/cuff-weights.mjs",  // pin the hoodie cuffs to the forearms
  "scripts/extra-bones.mjs",   // bones for the hair and hood to bounce on and for the eyebrows, and the weights that hang the mesh from them
  "scripts/fill-holes.mjs",    // close the slivers at the lash lines, drop loose specks
  "scripts/face-rig.mjs",      // eyelids, lips, the inside of the mouth and the teeth as real geometry, with their morph targets
  "scripts/bake-ao.mjs",       // contact shading, per vertex (last: after anything that changes the mesh)
];

// the lighter model, from the full one's last stage
const LITE_OUT = "public/chibi-rigged-lite.glb";
const LITE_STAGES = [
  "scripts/lite-model.mjs",    // about a third of the triangles, the face's folds left alone
  "scripts/bake-ao.mjs",       // contact shading again: its values are smoothed between the vertices there are
];

// MODEL_CACHE: another folder for the stages' files, so two builds at once don't delete each other's
const dir = process.env.MODEL_CACHE || ".cache/model";
mkdirSync(dir, { recursive: true });
// (a stage that has been renamed or moved would otherwise leave its old file behind for other scripts to find)
for (const f of readdirSync(dir)) if (f.endsWith(".glb")) rmSync(join(dir, f));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

// runs the stages from `input` on, compresses the last one's GLB and checks it, and only then puts it at `out`:
// a build that fails leaves the model the site loads as it was
function build(stages, input, out, prefix, ...verify) {
  for (const [i, script] of stages.entries()) {
    const next = join(dir, `${prefix}${i + 1}-${script.split("/").pop().replace(/\.mjs$/, "")}.glb`);
    console.log(`\n# ${script}`);
    run(process.execPath, [script, input, next]);
    input = next;
  }
  console.log(`\n# gltf-transform optimize -> ${out}`);
  const packed = join(dir, `${prefix}packed.glb`);
  run("node_modules/.bin/gltf-transform", ["optimize", input, packed,
    "--simplify", "false", "--texture-compress", "webp", "--texture-size", "2048", "--compress", "meshopt"]);
  console.log("\n# verify");
  run(process.execPath, ["scripts/verify-model.mjs", SOURCE, input, packed, ...verify]);
  renameSync(packed, out);
  return input;
}

const full = build(STAGES, SOURCE, OUT, "");
build(LITE_STAGES, full, LITE_OUT, "lite-", "--lite");
