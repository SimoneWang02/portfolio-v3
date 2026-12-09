// Screenshot harness for the chibi: runs scripted, deterministic sequences on chibi-lab.html (fixed time steps,
// seeded randomness, auto blinks/fidgets/sleep off) in headless Chromium with software GL (SwiftShader, so the
// pixels don't depend on the GPU), and composes the shots into a labelled grid, diffed against a baseline.
//
// usage: node scripts/shots.mjs <list> [--baseline] [--tag name] [--against tag] [--only label,label]
//   <list>       scripts/shots/<list>.mjs (see baseline.mjs for the format)
//   --baseline   save this run as the list's baseline (what later runs are diffed against)
//   --tag        name for this run's folder (default: the git commit, "+" if the tree has changes)
//   --against    diff against that saved run instead of the baseline
// output: .cache/shots/<list>/<tag>/grid.png, and when there's a run to diff against: diff.png (what changed, in
// red), compare.png (before | after, for the shots that changed) and report.json
import sharp from "sharp";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { startLab } from "./lab.mjs";

const args = process.argv.slice(2);
const listName = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.match(/^--(tag|only|against)$/));
if (!listName) { console.error("usage: node scripts/shots.mjs <list> [--baseline] [--tag name] [--against tag] [--only a,b]"); process.exit(1); }
const opt = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const only = opt("only")?.split(",");
const list = (await import(pathToFileURL(resolve(`scripts/shots/${listName}.mjs`)))).default;

const git = (c) => { try { return execSync(`git ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } };
const tag = opt("tag") ?? (git("rev-parse --short HEAD") + (git("status --porcelain") ? "+" : ""));
const root = join(".cache/shots", listName), outDir = join(root, tag), baseDir = join(root, "baseline");
const against = opt("against") ?? "baseline", againstDir = join(root, against);
if (opt("against") && !existsSync(againstDir)) { console.error(`no saved run ${againstDir}`); process.exit(1); }
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "cells"), { recursive: true });

const [W, H] = list.size ?? [480, 600];
const lab = await startLab();
// one fresh page per shot, so no state leaks from one sequence into the next
async function openLab() {
  const page = await lab.open({ width: W, height: H, seed: list.seed ?? 1 });
  await page.evaluate(() => {
    const label = document.createElement("div");
    label.id = "shot-label";
    label.style.cssText = "position:fixed;left:8px;top:6px;z-index:99;font:12px/1.2 monospace;color:#475569";
    document.body.appendChild(label);
  });
  return page;
}

const cells = []; // { row, col, label, file }
let renderer = "";
const t0 = Date.now();
const shots = list.shots.map((s, idx) => ({ ...s, idx })).filter((s) => !only || only.includes(s.label));
// a shot runs `run` in the page (with __chibi as `c`), then is photographed from each of its views.
// If the page reloads meanwhile (Vite does that when it re-bundles dependencies after a change), the
// photos would show a fresh chibi, so the shot is taken again.
async function takeShot(row, shot) {
  for (let attempt = 1; ; attempt++) {
    const page = await openLab();
    let reloaded = false;
    page.on("framenavigated", (fr) => { if (fr === page.mainFrame()) reloaded = true; });
    if (!renderer) renderer = await page.evaluate(() => {
      const gl = window.__chibi.renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    const taken = [];
    try {
      await page.evaluate(`(${shot.run})(window.__chibi)`);
      for (const [col, viewName] of (shot.views ?? ["front"]).entries()) {
        const view = list.views[viewName];
        const label = `${shot.label} · ${viewName}`;
        await page.evaluate((l) => { document.getElementById("shot-label").textContent = l; }, label);
        await lab.view(page, view);
        const file = join(outDir, "cells", `${String(shot.idx).padStart(2, "0")}-${shot.label}-${viewName}.png`); // named by place in the full list
        await page.screenshot({ path: file, animations: "disabled" });
        taken.push({ row, col, label, file });
      }
    } catch (e) {
      if (!reloaded) throw e;
    }
    await page.close();
    if (!reloaded) return taken;
    if (attempt === 3) throw new Error(`${shot.label}: the page kept reloading`);
    console.warn(`\n${shot.label}: the page reloaded mid-shot, taking it again`);
  }
}
for (const [row, shot] of shots.entries()) {
  cells.push(...await takeShot(row, shot));
  process.stdout.write(".");
}
await lab.close();
console.log(`\n${cells.length} shots in ${((Date.now() - t0) / 1000).toFixed(1)} s (${renderer})`);
if (!/swiftshader/i.test(renderer)) console.warn("warning: not rendering with SwiftShader, so pixels may differ between machines");

// grid: one row per shot, one column per view
const cols = Math.max(...cells.map((c) => c.col)) + 1, rows = shots.length;
async function grid(images, file) {
  await sharp({ create: { width: cols * W, height: rows * H, channels: 3, background: "#ffffff" } })
    .composite(images.map(({ row, col, input }) => ({ input, left: col * W, top: row * H })))
    .png().toFile(file);
}
await grid(cells.map((c) => ({ ...c, input: c.file })), join(outDir, "grid.png"));
console.log(`grid: ${join(outDir, "grid.png")}`);

// diff against the baseline (or --against): per cell, how many pixels changed and by how much, plus a heatmap grid
if (args.includes("--baseline")) {
  rmSync(baseDir, { recursive: true, force: true });
  cpSync(outDir, baseDir, { recursive: true });
  console.log(`saved as the baseline: ${baseDir}`);
} else if (existsSync(againstDir) && againstDir !== outDir) {
  const report = [], heat = [], pairs = [];
  for (const c of cells) {
    const bf = join(againstDir, "cells", c.file.split("/").pop());
    if (!existsSync(bf)) { report.push({ cell: c.label, status: "new" }); continue; }
    const [a, b] = await Promise.all([c.file, bf].map((f) => sharp(f).removeAlpha().raw().toBuffer()));
    const out = Buffer.alloc(W * H * 3, 255);
    let changed = 0, max = 0;
    for (let i = 0; i < W * H; i++) {
      const d = Math.max(Math.abs(a[i * 3] - b[i * 3]), Math.abs(a[i * 3 + 1] - b[i * 3 + 1]), Math.abs(a[i * 3 + 2] - b[i * 3 + 2]));
      max = Math.max(max, d);
      if (d > 2) changed++;
      // faded current shot, changed pixels in red (brighter = bigger change)
      const g = 200 + (a[i * 3 + 1] >> 3);
      out[i * 3] = d > 2 ? 255 : g; out[i * 3 + 1] = d > 2 ? Math.max(0, 200 - d * 3) : g; out[i * 3 + 2] = d > 2 ? Math.max(0, 200 - d * 3) : g;
    }
    report.push({ cell: c.label, changedPx: changed, maxDiff: max });
    heat.push({ ...c, input: await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer() });
    if (changed) pairs.push({ before: bf, after: c.file });
  }
  await grid(heat, join(outDir, "diff.png"));
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  const moved = report.filter((r) => r.changedPx || r.status);
  console.log(moved.length ? `differs from ${against} in ${moved.length} of ${report.length} shots:` : `identical to ${against} (no pixel off by more than 2/255)`);
  for (const r of moved) console.log(`  ${r.cell}: ${r.status ?? `${r.changedPx} px changed, max ${r.maxDiff}/255`}`);
  console.log(`diff: ${join(outDir, "diff.png")}`);
  // compare.png: each changed shot as before | after, two pairs to a row
  if (pairs.length) {
    const PER_ROW = Math.min(2, pairs.length), GAP = 24, pairW = 2 * W + GAP;
    const tagSvg = (text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="22">
      <rect width="${text.length * 8 + 14}" height="22" fill="#1e1b4b"/><text x="7" y="15" font-family="monospace" font-size="13" fill="#fff">${text}</text></svg>`);
    const parts = pairs.flatMap((p, i) => {
      const left = (i % PER_ROW) * pairW, top = Math.floor(i / PER_ROW) * H;
      return [{ input: p.before, left, top }, { input: p.after, left: left + W, top },
        { input: tagSvg("before"), left, top: top + H - 22 }, { input: tagSvg("after"), left: left + W, top: top + H - 22 }];
    });
    await sharp({ create: { width: PER_ROW * pairW - GAP, height: Math.ceil(pairs.length / PER_ROW) * H, channels: 3, background: "#ffffff" } })
      .composite(parts).png().toFile(join(outDir, "compare.png"));
    console.log(`before | after: ${join(outDir, "compare.png")}`);
  }
}
