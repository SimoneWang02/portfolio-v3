// Builds the headphones the chibi wears while a song is playing on Spotify (npm run headset):
// scripts/blender/headset.py models them round the chibi's head, and gltf-transform compresses the result into
// public/, as scripts/build-model.mjs does the chibi itself.
// usage: node scripts/headset.mjs [--preview]   (--preview: also renders them on the head, into .cache/blender/)
import { execFileSync } from "node:child_process";
import { renameSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { runBlender } from "./blender/run.mjs";

const RAW = ".cache/blender/headset.glb", OUT = "public/chibi-headset.glb";
const MAX_KB = 150;   // it is fetched while the chibi is already on the page: keep it a small fraction of the chibi

runBlender("scripts/blender/headset.py", [resolve(RAW), ...(process.argv.includes("--preview") ? [resolve(".cache/blender")] : [])]);
console.log(`\n# gltf-transform optimize -> ${OUT}`);
const PACKED = ".cache/blender/headset-packed.glb";
execFileSync("node_modules/.bin/gltf-transform", ["optimize", RAW, PACKED, "--simplify", "false", "--compress", "meshopt"], { stdio: "inherit" });
const kB = statSync(PACKED).size / 1e3;
console.log(`${OUT}: ${kB.toFixed(0)} kB`);
if (kB > MAX_KB) throw new Error(`${OUT} would be over ${MAX_KB} kB`); // (the one in public/ is left as it was)
renameSync(PACKED, OUT);
