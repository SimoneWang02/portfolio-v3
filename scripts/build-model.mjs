// Builds the chibi the site loads (npm run optimize-model): models-src/chibi-rigged-source.glb (Tripo's export)
// goes through each stage below in turn, each reading the previous stage's GLB and writing its own into
// .cache/model/, then gltf-transform compresses it into public/, and verify-model.mjs checks the result.
// usage: node scripts/build-model.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "models-src/chibi-rigged-source.glb";
const OUT = "public/chibi-rigged.glb";
const STAGES = [
  "scripts/cuff-weights.mjs",  // pin the hoodie cuffs to the forearms
  "scripts/extra-bones.mjs",   // bones for the hair and hood to bounce on and for the eyebrows, and the weights that hang the mesh from them
  "scripts/fill-holes.mjs",    // close the slivers at the lash lines, drop loose specks
  "scripts/face-rig.mjs",      // eyelids, lips, the inside of the mouth and the teeth as real geometry, with their morph targets
  "scripts/bake-ao.mjs",       // contact shading, per vertex (last: after anything that changes the mesh)
];

const dir = ".cache/model";
mkdirSync(dir, { recursive: true });
// (a stage that has been renamed or moved would otherwise leave its old file behind for other scripts to find)
for (const f of readdirSync(dir)) if (f.endsWith(".glb")) rmSync(join(dir, f));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

let input = SOURCE;
for (const [i, script] of STAGES.entries()) {
  const out = join(dir, `${i + 1}-${script.split("/").pop().replace(/\.mjs$/, "")}.glb`);
  console.log(`\n# ${script}`);
  run(process.execPath, [script, input, out]);
  input = out;
}

console.log(`\n# gltf-transform optimize -> ${OUT}`);
run("node_modules/.bin/gltf-transform", ["optimize", input, OUT,
  "--simplify", "false", "--texture-compress", "webp", "--texture-size", "2048", "--compress", "meshopt"]);

console.log("\n# verify");
run(process.execPath, ["scripts/verify-model.mjs", SOURCE, input, OUT]);
