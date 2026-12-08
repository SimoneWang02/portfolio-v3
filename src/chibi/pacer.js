// Frame pacing: at each screen refresh, should the chibi be drawn?
// - Up to about 165 Hz: every refresh, so a 120 Hz screen shows 120 frames a second (spins and hops are
//   visibly smoother than at 60).
// - Faster screens: every 2nd or 3rd refresh, staying near 120 frames a second.
// - A fast screen on a device that can't keep up (refreshes get missed after frames are drawn): every other
//   refresh instead, which is steadier than a rate it keeps missing. The full rate is tried again now and
//   then, at longer and longer intervals while it keeps failing.
// The animation runs on elapsed time, so a skipped refresh just means a bigger step.
// (scripts/pacer-check.mjs runs this against simulated screens and devices.)

const FAST_MS = 9.5;        // a screen refreshing faster than this (over ~105 Hz) can fall back to half its rate
const LOOKBACK = 90;        // drawn frames looked back over for missed refreshes
const LATE_SHARE = 0.1;     // overloaded: more than this share of them were followed by a missed refresh
const RETRY_MS = 15000, RETRY_MAX_MS = 240000;

export function createPacer() {
  const gaps = new Float32Array(40), sorted = new Float32Array(40); // the last refresh intervals (ms)
  let nGaps = 0, gapAt = 0;
  let period = 0;            // the screen's refresh interval (ms), once measured
  let base = 1, half = false; // draw every `base`-th refresh; every (2 × base)-th while overloaded
  let last = -1, lastDraw = -Infinity, drewLast = false;
  const late = new Uint8Array(LOOKBACK); // per recent drawn frame: was the next refresh missed?
  let lateAt = 0, lateN = 0, lateSum = 0;
  let retryAt = 0, retryWait = RETRY_MS, onTrial = false, trialLeft = 0;
  const stat = { refreshes: 0, drawn: 0, late: 0, slowdowns: 0, ms: new Uint32Array(6) };
  const forget = () => { late.fill(0); lateAt = lateN = lateSum = 0; };

  function draw(ts) {
    if (lastDraw > -Infinity) { const d = ts - lastDraw; stat.ms[d < 7 ? 0 : d < 10 ? 1 : d < 14 ? 2 : d < 20 ? 3 : d < 40 ? 4 : 5]++; }
    lastDraw = ts; drewLast = true; stat.drawn++;
    return true;
  }

  // `ts`: this refresh's requestAnimationFrame timestamp (ms). True if the chibi should be drawn now.
  function frame(ts) {
    const gap = last < 0 ? 0 : ts - last;
    last = ts;
    stat.refreshes++;
    // the first refresh, or the first after a hidden tab or a long stall: nothing to learn from the gap
    if (gap <= 0 || gap > 250) { drewLast = false; lastDraw = -Infinity; return draw(ts); }

    // The screen's refresh interval: intervals come in whole numbers of refreshes, and unless nearly every
    // frame is late the short ones are single refreshes. So: a low percentile of the recent intervals, then the
    // average of those near it (timestamps can jitter, and a percentile alone would read low).
    gaps[gapAt] = gap; gapAt = (gapAt + 1) % gaps.length;
    if (nGaps < gaps.length) nGaps++;
    if (nGaps >= 10 && gapAt % 10 === 0) {
      sorted.set(gaps);
      const low = sorted.subarray(0, nGaps).sort()[Math.floor(nGaps * 0.2)];
      let sum = 0, n = 0;
      for (let i = 0; i < nGaps; i++) if (Math.abs(gaps[i] - low) < low * 0.25) { sum += gaps[i]; n++; }
      period = Math.min(50, Math.max(2, sum / n));
      base = 1000 / period > 170 ? Math.round(1000 / period / 120) : 1;
    }
    if (!period) return draw(ts); // not measured yet: draw everything

    if (period < FAST_MS && base === 1) {
      if (half) {
        if (ts >= retryAt) { half = false; onTrial = true; trialLeft = LOOKBACK * 2; forget(); } // try the full rate again
      } else if (drewLast) {
        const missed = gap > 1.5 * period ? 1 : 0;
        lateSum += missed - late[lateAt]; late[lateAt] = missed; lateAt = (lateAt + 1) % LOOKBACK;
        if (lateN < LOOKBACK) lateN++;
        stat.late += missed;
        if (lateN >= 30 && lateSum > lateN * LATE_SHARE) {
          // can't keep up: every other refresh for a while (longer each time a retry fails)
          if (onTrial) retryWait = Math.min(retryWait * 2, RETRY_MAX_MS);
          half = true; onTrial = false; retryAt = ts + retryWait; stat.slowdowns++; forget();
        } else if (onTrial && --trialLeft <= 0) { onTrial = false; retryWait = RETRY_MS; } // it held: start over
      }
    } else if (half) { half = false; onTrial = false; forget(); }

    const every = base * (half ? 2 : 1);
    if (ts - lastDraw < (every - 0.5) * period) { drewLast = false; return false; }
    return draw(ts);
  }

  return {
    frame,
    // for measuring smoothness (window.__chibi.stats() in dev): the screen's rate, how often it's drawn, and
    // how the drawn frames were spaced
    stats: () => ({
      screenHz: period ? Math.round(1000 / period) : null,
      drawEvery: base * (half ? 2 : 1),
      overloaded: half,
      refreshes: stat.refreshes, drawn: stat.drawn, missedAfterDraw: stat.late, slowdowns: stat.slowdowns,
      msBetweenDraws: { "<7": stat.ms[0], "7-10": stat.ms[1], "10-14": stat.ms[2], "14-20": stat.ms[3], "20-40": stat.ms[4], ">40": stat.ms[5] },
    }),
  };
}
