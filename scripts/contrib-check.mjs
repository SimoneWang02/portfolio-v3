// Checks which days the GitHub heatmap card shows, and where (src/contributionWeeks.js).
// usage: node scripts/contrib-check.mjs
import assert from "node:assert/strict";
import { latestWeeks } from "../src/contributionWeeks.js";

// n days starting on `from`
const run = (from, n) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10) }));
const weekday = (day) => new Date(day.date).getUTCDay();

// a year as GitHub sends it: from a Sunday, 52 full weeks and four days (2025-12-07 .. 2026-12-09)
const year = run("2025-12-07", 52 * 7 + 4);
for (const columns of [1, 2, 34, 52, 53, 80]) {
  const shown = latestWeeks(year, columns);
  const weeks = Math.min(columns, 53);
  assert.equal(shown.length, (weeks - 1) * 7 + 4, `${columns} columns: the latest ${weeks} weeks`);
  assert.equal(shown.at(-1).date, "2026-12-09", "ends on the last day");
  assert.equal(shown[0].column, 1, "starts in the first column");
  assert.equal(shown.at(-1).column, weeks, "ends in the last column");
  for (const day of shown) assert.equal(day.row, weekday(day) + 1, `${day.date} is in its weekday's row`);
}

// a run that starts on a Wednesday: its first column is short when it is shown, and dropped whole when it is not
const midweek = run("2026-01-07", 4 + 7 + 2);
assert.deepEqual(latestWeeks(midweek, 3).slice(0, 5).map((d) => [d.column, d.row]), [[1, 4], [1, 5], [1, 6], [1, 7], [2, 1]]);
assert.equal(latestWeeks(midweek, 2)[0].date, "2026-01-11", "the short first week is dropped whole");
assert.deepEqual(latestWeeks(midweek, 1).map((d) => [d.column, d.row]), [[1, 1], [1, 2]]);

assert.deepEqual(latestWeeks([], 10), []);
assert.deepEqual(latestWeeks(year, 0), []);
console.log("contrib-check: ok");
