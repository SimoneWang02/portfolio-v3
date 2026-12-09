// Runs one of the Blender scripts in this folder headless, with the arguments after it.
// usage: node scripts/blender/run.mjs <script.py> [args...]
// Blender is found from $BLENDER, else the newest ~/opt/blender-*/blender (a blender.org tarball unpacked there).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const opt = join(homedir(), "opt");
  const dirs = existsSync(opt) ? readdirSync(opt).filter((d) => /^blender-\d/.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
  const bin = dirs.length && join(opt, dirs.pop(), "blender");
  if (!bin || !existsSync(bin)) {
    throw new Error("Blender not found: set $BLENDER, or unpack a Linux build from https://www.blender.org/download/ into ~/opt/");
  }
  return bin;
}

export function runBlender(script, args = []) {
  execFileSync(findBlender(), [
    "-b", "--factory-startup", "-noaudio", "--python-exit-code", "1",
    "--python", resolve(script), "--", ...args,
  ], { stdio: "inherit", env: { ...process.env, PYTHONUNBUFFERED: "1" } }); // prints survive a crash
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [script, ...args] = process.argv.slice(2);
  if (!script) { console.error("usage: node scripts/blender/run.mjs <script.py> [args...]"); process.exit(1); }
  runBlender(script, args);
}
