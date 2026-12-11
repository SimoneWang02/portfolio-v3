import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The chibi's models keep their names in public/, so a cache in front of the site (Cloudflare's, a browser's)
// goes on serving an old model for hours after a deploy, to code that expects the new one: with a model from
// before the face rig, the chibi has no eyelids, lips or grin to move. So each model's address carries the hash
// of its contents: /chibi-rigged.glb?v=1a2b3c4d5e, the same in the code (createChibi.js) and in index.html's
// preloads (they must match to the letter, or the model is downloaded twice).
const MODELS = { __CHIBI_MODEL_URL__: "chibi-rigged.glb", __CHIBI_LITE_URL__: "chibi-rigged-lite.glb", __CHIBI_HEADSET_URL__: "chibi-headset.glb" };
function versionedModels() {
  const urls = Object.fromEntries(Object.entries(MODELS).map(([key, name]) => {
    const file = readFileSync(fileURLToPath(new URL(`./public/${name}`, import.meta.url)));
    return [key, `/${name}?v=${createHash("sha256").update(file).digest("hex").slice(0, 10)}`];
  }));
  return {
    name: "chibi-versioned-models",
    config: () => ({ define: Object.fromEntries(Object.entries(urls).map(([key, url]) => [key, JSON.stringify(url)])) }),
    transformIndexHtml(html) {
      for (const [key, name] of Object.entries(MODELS)) {
        if (!html.includes(`href="/${name}"`)) continue;   // (a page without the preloads: the lab's)
        html = html.replace(`href="/${name}"`, `href="${urls[key]}"`);
      }
      return html;
    },
  };
}

// /api is served by the Laravel backend (backend/, php artisan serve on :8000), which keeps the DeepSeek key off the browser
export default defineConfig({
  plugins: [react(), versionedModels()],
  server: {
    port: 4200,
    proxy: { "/api": "http://localhost:8000" },
  },
});
