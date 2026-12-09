// Runs scripts/blender/sculpt.py (sleeve cuffs, loose drawstrings, the hood's V) as a stage of scripts/build-model.mjs.
// usage: node scripts/sculpt.mjs <in.glb> <out.glb>
import { resolve } from "node:path";
import { runBlender } from "./blender/run.mjs";

const [, , src, out] = process.argv;
runBlender("scripts/blender/sculpt.py", [resolve(src), resolve(out)]);
