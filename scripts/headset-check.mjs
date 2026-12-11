// Puts the chibi's headphones on and takes them off in the lab (npm run headset-check), frame by frame. They must
// end fully on (they once stopped just short of it, left pulled open) and fully away, and must not be in the air
// while the name tag is still out: they pass through where it sits.
import { startLab } from "./lab.mjs";

const lab = await startLab();
const page = await lab.open();
const runs = await page.evaluate(async () => {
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
  return runs;
});
await lab.close();

let failed = false;
for (const { on, headset, tag, clash } of runs) {
  const ok = Math.abs(headset - (on ? 1 : 0)) < 0.002 && Math.abs(tag - 1) < 0.02 && clash === 0;
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${on ? "on" : "off"}: headset ${headset}, name tag ${tag}, ${clash} frames with both in the air`);
}
process.exit(failed ? 1 : 0);
