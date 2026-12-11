// Builds the headphones the chibi wears while a song is playing on Spotify (npm run headset):
// scripts/blender/headset.py models them round the chibi's head, and gltf-transform compresses the result into
// public/, as scripts/build-model.mjs does the chibi itself.
// usage: node scripts/headset.mjs [--preview]   (--preview: also renders them on the head, into .cache/blender/)
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { runBlender } from "./blender/run.mjs";

const RAW = ".cache/blender/headset.glb", OUT = "public/chibi-headset.glb";
const MAX_KB = 150;   // it is fetched while the chibi is already on the page: keep it a small fraction of the chibi

runBlender("scripts/blender/headset.py", [resolve(RAW), ...(process.argv.includes("--preview") ? [resolve(".cache/blender")] : [])]);
console.log(`\n# gltf-transform optimize -> ${OUT}`);
execFileSync("node_modules/.bin/gltf-transform", ["optimize", RAW, OUT, "--simplify", "false", "--compress", "meshopt"], { stdio: "inherit" });
const kB = statSync(OUT).size / 1e3;
console.log(`${OUT}: ${kB.toFixed(0)} kB`);
if (kB > MAX_KB) throw new Error(`${OUT} is over ${MAX_KB} kB`);
