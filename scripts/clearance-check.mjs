// Plays each act that raises the hands (npm run clearance-check) and measures, every frame, how near the hands
// come to the head (src/chibi/clearance.js). Fails if a hand's joint goes into the head at the laptop.
// The chin tap and the wave are measured too, for comparison: they were placed by eye.
import { startLab } from "./lab.mjs";

const LIMIT = 0.02;   // a joint may come this near the head's surface (world units; the chibi is 2 tall): the skin is about that thick round it
// [name, how it starts, the seconds measured (from, to), whether it must pass]
const ACTS = [
  ["laptop (once the hand has left the chin)", "c.controls.think()", 0.85, 4.5, true],
  ["laptop put away for an answer", "c.controls.think(); c.step(3, 60, false); c.controls.startTalking(); c.controls.speakChunk('Here it is.'); c.controls.done()", 0, 1.5, true],
  ["peek (the hand on the stage's edge, under the head)", "c.enter()", 0, 3, true],
  ["wave", "c.wave()", 0, 2.8, false],
  ["chin (thinking, before the laptop)", "c.setLaptop(false); c.controls.think()", 0, 3, false],
];
const TRACE = process.argv.includes("--trace");   // also print the nearest every tenth of a second

const lab = await startLab();
let failed = false;
for (const [name, start, from, to, must] of ACTS) {
  const page = await lab.open();
  const { worst, trace } = await page.evaluate(([start, from, to]) => {
    const c = window.__chibi;
    new Function("c", start)(c);
    let worst = { least: Infinity }, tenth = Infinity;
    const trace = [];
    for (let f = 1; f <= to * 60; f++) {
      c.step(1 / 60, 60, false);   // (no need to draw it)
      if (f < from * 60) continue;
      for (const [side, r] of Object.entries(c.clearance())) {
        if (r.least < worst.least) worst = { ...r, side, t: +(f / 60).toFixed(2) };
        tenth = Math.min(tenth, r.least);
      }
      if (f % 6 === 0) { trace.push(tenth.toFixed(3)); tenth = Infinity; }
    }
    return { worst, trace };
  }, [start, from, to]);
  await page.close();
  if (TRACE) console.log(`     ${name}, from ${from} s: ${trace.join(" ")}`);
  const ok = worst.least >= LIMIT;
  if (must && !ok) failed = true;
  console.log(`${ok ? "ok  " : must ? "FAIL" : "note"} ${name}: nearest ${worst.least.toFixed(3)} (${worst.side} ${worst.joint} at ${worst.t} s)${ok ? "" : must ? `, under the ${LIMIT} limit` : " (touching by design)"}`);
}
await lab.close();
process.exit(failed ? 1 : 0);
