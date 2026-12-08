// Checks the chibi's frame pacing (src/chibi/pacer.js) against simulated screens and devices.
// The simulated browser calls back once per screen refresh; when drawing a frame takes longer than a refresh,
// the refreshes it overruns are missed (no callback), as in a real browser.
// usage: node scripts/pacer-check.mjs
import { createPacer } from "../src/chibi/pacer.js";

function simulate({ hz, cost, seconds, jitter = 0, hiddenAt = null }) {
  let seed = 12345;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const P = 1000 / hz, pacer = createPacer();
  const draws = []; // { t, every }
  let t = 1000, hidden = false;
  while (t < 1000 + seconds * 1000) {
    if (hiddenAt !== null && !hidden && t > 1000 + hiddenAt * 1000) { hidden = true; t += 30000; } // tab hidden for 30 s
    const drew = pacer.frame(t + (rand() - 0.5) * 2 * jitter);
    if (drew) draws.push({ t, every: pacer.stats().drawEvery });
    const ms = drew ? cost((t - 1000) / 1000, rand) : 0.5;
    t += P * Math.max(1, Math.ceil(ms / P - 1e-9));
  }
  const fps = (from, to) => draws.filter((d) => d.t >= 1000 + from * 1000 && d.t < 1000 + to * 1000).length / (to - from);
  const halfShare = (from, to) => {
    const w = draws.filter((d) => d.t >= 1000 + from * 1000 && d.t < 1000 + to * 1000);
    return w.filter((d) => d.every > 1).length / Math.max(1, w.length);
  };
  return { fps, halfShare, stats: pacer.stats(), seconds };
}

const flat = (ms) => () => ms;
const between = (a, b) => (_t, rand) => a + (b - a) * rand();
const near = (x, want, tol) => Math.abs(x - want) <= tol;
const cases = [
  ["60 Hz screen", { hz: 60, cost: flat(6), seconds: 20 },
    (r) => near(r.fps(5, 20), 60, 1) && r.stats.slowdowns === 0],
  ["90 Hz phone", { hz: 90, cost: flat(5), seconds: 20 },
    (r) => near(r.fps(5, 20), 90, 1.5) && r.stats.slowdowns === 0],
  ["120 Hz screen, fast device: every refresh", { hz: 120, cost: flat(4), seconds: 20 },
    (r) => near(r.fps(5, 20), 120, 2) && r.stats.slowdowns === 0],
  ["120 Hz, timestamps jittering by 0.6 ms", { hz: 120, cost: flat(4), seconds: 20, jitter: 0.6 },
    (r) => near(r.fps(5, 20), 120, 2) && r.stats.slowdowns === 0],
  ["144 Hz screen", { hz: 144, cost: flat(4), seconds: 20 },
    (r) => near(r.fps(5, 20), 144, 2) && r.stats.slowdowns === 0],
  ["165 Hz screen", { hz: 165, cost: flat(4), seconds: 20 },
    (r) => near(r.fps(5, 20), 165, 3) && r.stats.slowdowns === 0],
  ["165 Hz, timestamps jittering by 0.6 ms", { hz: 165, cost: flat(4), seconds: 20, jitter: 0.6 },
    (r) => near(r.fps(5, 20), 165, 3) && r.stats.slowdowns === 0],
  ["240 Hz screen: every 2nd refresh", { hz: 240, cost: flat(3), seconds: 20 },
    (r) => near(r.fps(5, 20), 120, 2) && r.stats.drawEvery === 2],
  ["240 Hz, timestamps jittering by 0.6 ms", { hz: 240, cost: flat(3), seconds: 20, jitter: 0.6 },
    (r) => near(r.fps(5, 20), 120, 3) && r.stats.drawEvery === 2],
  ["360 Hz screen: every 3rd refresh", { hz: 360, cost: flat(2), seconds: 20 },
    (r) => near(r.fps(5, 20), 120, 2) && r.stats.drawEvery === 3],
  ["120 Hz, every frame takes 9-13 ms: a steady 60", { hz: 120, cost: between(9, 13), seconds: 30 },
    (r) => near(r.fps(5, 30), 60, 1.5)],
  ["120 Hz, 40% of frames overrun: settles at 60, few retries", { hz: 120, cost: (_t, rand) => (rand() < 0.4 ? 10 : 6), seconds: 300 },
    (r) => near(r.fps(240, 300), 60, 2) && r.halfShare(60, 300) > 0.93 && r.stats.slowdowns <= 5],
  ["120 Hz, a 6-frame hiccup: stays at 120", { hz: 120, cost: (t) => (t > 10 && t < 10.1 ? 12 : 4), seconds: 20 },
    (r) => r.stats.slowdowns === 0 && near(r.fps(12, 20), 120, 2)],
  ["120 Hz, tab hidden for 30 s: stays at 120", { hz: 120, cost: flat(4), seconds: 60, hiddenAt: 10 },
    (r) => r.stats.slowdowns === 0 && near(r.fps(45, 60), 120, 2)],
  ["120 Hz, busy for 20 s then free: drops to 60, then back to 120", { hz: 120, cost: (t) => (t > 10 && t < 30 ? 11 : 4), seconds: 90 },
    (r) => r.stats.slowdowns >= 1 && near(r.fps(70, 90), 120, 2) && !r.stats.overloaded],
  ["60 Hz, slow device (25 ms a frame): draws whenever it can", { hz: 60, cost: flat(25), seconds: 20 },
    (r) => near(r.fps(5, 20), 30, 1) && r.stats.slowdowns === 0],
];

let failed = 0;
for (const [name, setup, ok] of cases) {
  const r = simulate(setup), pass = ok(r);
  failed += !pass;
  console.log(`${pass ? "ok  " : "FAIL"} ${name}: ${r.fps(Math.max(0, r.seconds - 10), r.seconds).toFixed(1)} fps at the end, ` +
    `screen read as ${r.stats.screenHz} Hz, slowed down ${r.stats.slowdowns}x`);
}
if (failed) { console.error(`${failed} of ${cases.length} cases failed`); process.exit(1); }
console.log(`all ${cases.length} cases pass`);
