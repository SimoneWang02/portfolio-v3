// Opens chibi-lab.html in headless Chromium for the dev scripts (shots.mjs, clip-proof.mjs): Vite's dev server
// in-process, and Playwright's Chromium with software GL (SwiftShader), so pixels don't depend on the machine's GPU.
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FONT_CACHE = fileURLToPath(new URL("../.cache/lab-fonts/", import.meta.url));

// the headless Chromium matching playwright-core (npx playwright-core install chromium-headless-shell), or $CHROMIUM
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = join(homedir(), ".cache/ms-playwright");
  let dir;
  try { dir = readdirSync(base).filter((d) => d.startsWith("chromium_headless_shell-")).sort().pop(); } catch {}
  if (!dir) throw new Error(`no Chromium in ${base}: run npx playwright-core install chromium-headless-shell`);
  return join(base, dir, "chrome-headless-shell-linux64/chrome-headless-shell");
}

// Google Fonts, frozen: the first copy of each file fetched is kept in .cache/lab-fonts and served from there after.
// Google's CDN serves Fredoka in two builds whose glyph advances differ slightly (the name tag's "Simone Wang" is
// 925.25 px wide in one and 925.56 in the other), which shifted the tag's letters from run to run.
async function frozenFont(route) {
  const url = route.request().url(), file = join(FONT_CACHE, createHash("sha1").update(url).digest("hex"));
  if (!existsSync(file)) {
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    // (the body comes back decoded, so drop the headers that describe the encoded one)
    const headers = Object.fromEntries(Object.entries(res.headers())
      .filter(([k]) => !["content-encoding", "content-length", "transfer-encoding"].includes(k)));
    mkdirSync(FONT_CACHE, { recursive: true });
    writeFileSync(`${file}.json`, JSON.stringify({ url, status: res.status(), headers }));
    writeFileSync(file, await res.body());
  }
  const { status, headers } = JSON.parse(readFileSync(`${file}.json`, "utf8"));
  await route.fulfill({ status, headers, body: readFileSync(file) });
}

export async function startLab() {
  const server = await createServer({ logLevel: "warn", server: { port: 4310, hmr: false } });
  await server.listen();
  // CHIBI_LITE=1: the lighter model that touch screens get
  const url = new URL(`chibi-lab.html${process.env.CHIBI_LITE ? "?model=lite" : ""}`, server.resolvedUrls.local[0]).href;
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
      "--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text"],
  });
  return {
    browser,
    // a fresh lab page, the chibi loaded and settled at rest (seeded, auto blinks/fidgets/sleep off)
    async open({ width = 480, height = 600, seed = 1 } = {}) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
      await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, frozenFont);
      page.on("pageerror", (e) => console.error("page error:", e.message));
      page.on("console", (m) => { if (m.type() === "error") console.error("console:", m.text()); });
      await page.goto(url);
      await page.evaluate(async ([seed, rigid]) => {
        await window.__chibiReady;
        await document.fonts.load("700 40px Fredoka").catch(() => {});
        await document.fonts.ready;
        const c = window.__chibi;
        if (rigid) c.setJiggle({ amount: 0 });  // CHIBI_RIGID=1: the hair and hood don't bounce (to compare with shots from before they did)
        c.seed(seed); c.auto(false); c.skipEntrance(); c.step(0.5); // settle into the rest pose
      }, [seed, !!process.env.CHIBI_RIGID]);
      return page;
    },
    // pose the camera (see __chibi.view) and redraw, ready for a screenshot
    view: (page, v) => page.evaluate((v) => window.__chibi.view(v), v),
    // a file in the repo, as a URL the lab page can fetch
    fileUrl: (path) => `/@fs${join(process.cwd(), path)}`,
    async close() { await browser.close(); await server.close(); },
  };
}
