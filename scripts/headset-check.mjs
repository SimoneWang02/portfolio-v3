// Puts the chibi's headphones on and takes them off in the lab (npm run headset-check), frame by frame. They must
// end fully on (they once stopped just short of it, left pulled open) and fully away, and must not be in the air
// while the name tag is still out: they pass through where it sits. And with them on it nods along to the music
// (notes beside the head), but only while it has nothing else to do.
import { startLab } from "./lab.mjs";

const lab = await startLab();
const page = await lab.open();
const { runs, groove } = await page.evaluate(async () => {
  const c = window.__chibi, runs = [];
  await c.controls.setHeadset(true);   // (fetched: from here on it is only a matter of time)
  for (const on of [true, false, true]) {
    c.controls.setHeadset(on);
    let clash = 0;
    for (let f = 0; f < 3 * 60; f++) {
      c.step(1 / 60, 60, false);
      const s = c.state();
      if (s.headset > 0.05 && s.headset < 0.95 && s.tag > 0.5) clash++;
    }
    runs.push({ on, clash, ...c.state() });
  }
  // (they are on, from the last run)
  const groove = [], at = (when, want) => groove.push({ when, want, groove: c.state().groove, notes: document.querySelector(".notes").classList.contains("on") });
  c.step(3, 60, false); at("on, idle", true);
  c.controls.think(); c.step(3, 60, false); at("thinking", false);
  c.controls.done(); c.step(3, 60, false); at("idle again", true);
  c.controls.setHeadset(false); c.step(3, 60, false); at("off", false);
  return { runs, groove };
});
await lab.close();

let failed = false;
for (const { on, headset, tag, clash } of runs) {
  const ok = Math.abs(headset - (on ? 1 : 0)) < 0.002 && Math.abs(tag - 1) < 0.02 && clash === 0;
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${on ? "on" : "off"}: headset ${headset}, name tag ${tag}, ${clash} frames with both in the air`);
}
for (const g of groove) {
  const ok = Math.abs(g.groove - (g.want ? 1 : 0)) < 0.01 && g.notes === g.want;
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${g.when}: nodding along ${g.groove}, notes ${g.notes ? "out" : "away"}`);
}
process.exit(failed ? 1 : 0);
