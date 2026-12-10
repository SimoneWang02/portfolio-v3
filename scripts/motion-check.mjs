// Plays the entrance in the lab (npm run motion-check) at 120 steps a second and measures how smoothly it moves:
// - how far the ball of each planted foot slides over the floor during a step (it should stay put);
// - the sharpest jolts: the biggest changes in any bone's velocity from one step to the next;
// - the fastest any bone moves in one step (a pose that snaps shows up as a speed no limb could reach);
// - while the hand holds the stage's edge (the peek): how far its knuckles are from where they're held;
// - how sharply the body bounces as it walks: the hips' up-and-down (jolts there shake the whole figure, name tag and all).
// Fails if a planted foot slides more than SLIDE, the knuckles are more than HOLD off, or the hips' rise or fall
// changes by more than BOUNCE in one step. --trace also prints every step taken.
import { startLab } from "./lab.mjs";

const FPS = 120, MAX_S = 12;
const SLIDE = 0.01, HOLD = 0.015;   // world units (the chibi is 2 tall)
const BOUNCE = 0.5;                 // units/s
const KNUCKLE = "mixamorigLeftHandMiddle1";   // of the screen-right hand: the one that holds the edge
const BALLS = ["mixamorigLeftToeBase", "mixamorigRightToeBase"]; // as rig.legs: [left, right]
const TRACE = process.argv.includes("--trace");

const lab = await startLab();
const page = await lab.open({ width: 960, height: 600 });
const frames = await page.evaluate(([FPS, MAX_S]) => {
  const c = window.__chibi, frames = [];
  c.enter();
  for (let f = 0; f < MAX_S * FPS; f++) {
    c.step(1 / FPS, FPS, false);   // (no need to draw it)
    const s = c.state();
    frames.push({ phase: s.enter, planted: s.gait.planted, grip: s.grip, bones: c.probe() });
    if (!s.enter) break;
  }
  return frames;
}, [FPS, MAX_S]);
await lab.close();

const time = (f) => ((f + 1) / FPS).toFixed(2);
const phases = frames.map((fr, f) => [fr.phase, f]).filter(([p], i, all) => i === 0 || p !== all[i - 1][0]);
console.log(`entrance: ${phases.map(([p, f]) => `${p ?? "done"} at ${time(f)} s`).join(", ")}`);

// each stretch a foot is planted: how far its ball moved over the floor (the span of its x, and of its depth)
const steps = [];
for (const [leg, name] of BALLS.entries()) {
  let step = null;
  for (const [f, fr] of frames.entries()) {
    const [x, , z] = fr.bones[name];
    if (fr.planted[leg]) {
      step ??= { leg, from: f, phase: fr.phase, x: [x, x], z: [z, z] };
      step.x = [Math.min(step.x[0], x), Math.max(step.x[1], x)];
      step.z = [Math.min(step.z[0], z), Math.max(step.z[1], z)];
      step.to = f;
    } else if (step) { steps.push(step); step = null; }
  }
  if (step) steps.push(step);
}
steps.sort((a, b) => a.from - b.from);
let worstSlide = 0;
for (const s of steps) {
  s.slide = Math.hypot(s.x[1] - s.x[0], s.z[1] - s.z[0]);
  worstSlide = Math.max(worstSlide, s.slide);
  if (TRACE) console.log(`     ${time(s.from)}-${time(s.to)} s ${s.phase} ${s.leg ? "right" : "left"} foot: ${(s.x[1] - s.x[0]).toFixed(3)} sideways, ${(s.z[1] - s.z[0]).toFixed(3)} in depth`);
}
const total = steps.reduce((sum, s) => sum + s.slide, 0);
const ok = worstSlide <= SLIDE;
console.log(`${ok ? "ok  " : "FAIL"} planted feet: ${steps.length} steps, the worst slides ${worstSlide.toFixed(3)}, ${total.toFixed(2)} in all${ok ? "" : ` (limit ${SLIDE})`}`);

// the hand on the edge
const held = frames.filter((fr) => fr.grip);
const off = Math.max(0, ...held.map((fr) => Math.hypot(...fr.grip.map((x, k) => x - fr.bones[KNUCKLE][k]))));
const okHold = held.length > 0 && off <= HOLD;
console.log(`${okHold ? "ok  " : "FAIL"} hand on the edge: held for ${(held.length / FPS).toFixed(2)} s, the knuckles at most ${off.toFixed(3)} from their place${okHold ? "" : ` (limit ${HOLD})`}`);

// the body's bounce through the walk
const hipY = frames.filter((fr) => fr.phase === "walk").map((fr) => fr.bones.mixamorigHips[1]);
const rise = hipY.slice(1).map((y, k) => (y - hipY[k]) * FPS);
const jolt = Math.max(0, ...rise.slice(1).map((v, k) => Math.abs(v - rise[k])));
const okBounce = jolt <= BOUNCE;
console.log(`${okBounce ? "ok  " : "FAIL"} the body's bounce walking: the hips go up and down at ${Math.max(0, ...rise.map(Math.abs)).toFixed(2)} units/s at most, changing by ${jolt.toFixed(2)} in one step at the sharpest${okBounce ? "" : ` (limit ${BOUNCE})`}`);

// per step of time: the bone whose velocity changed most, and the fastest bone
const names = Object.keys(frames[0].bones);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const moments = [];
for (let f = 2; f < frames.length; f++) {
  const m = { f, phase: frames[f - 1].phase, jolt: 0, speed: 0 };
  for (const n of names) {
    const v0 = sub(frames[f - 1].bones[n], frames[f - 2].bones[n]), v1 = sub(frames[f].bones[n], frames[f - 1].bones[n]);
    const jolt = Math.hypot(...sub(v1, v0)) * FPS, speed = Math.hypot(...v1) * FPS;
    if (jolt > m.jolt) { m.jolt = jolt; m.joltBone = n; }
    if (speed > m.speed) { m.speed = speed; m.speedBone = n; }
  }
  moments.push(m);
}
// the biggest few, at least a tenth of a second apart
const top = (key, n) => {
  const picked = [];
  for (const m of [...moments].sort((a, b) => b[key] - a[key])) {
    if (picked.length < n && picked.every((p) => Math.abs(p.f - m.f) > FPS / 10)) picked.push(m);
  }
  return picked;
};
const bone = (n) => n.replace("mixamorig", "");
console.log("sharpest jolts (change of velocity in one step, units/s):");
for (const m of top("jolt", 6)) console.log(`     ${m.jolt.toFixed(2)} at ${time(m.f)} s (${m.phase}): ${bone(m.joltBone)}`);
console.log("fastest moves (units/s):");
for (const m of top("speed", 3)) console.log(`     ${m.speed.toFixed(2)} at ${time(m.f)} s (${m.phase}): ${bone(m.speedBone)}`);
process.exit(ok && okHold && okBounce ? 0 : 1);
