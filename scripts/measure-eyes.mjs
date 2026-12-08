// Measures the painted irises (for src/chibi/face-landmarks.json, "iris" under each eye, and the eye colours):
// where each iris and pupil sits and how big it is, the catchlight, and the colours. The face shader redraws
// the eyes from these numbers so the irises can move.
// usage: node scripts/measure-eyes.mjs [model.glb]   (default: the source model)
import { readFileSync } from "node:fs";
import { renderFace } from "./face-render.mjs";

const L = JSON.parse(readFileSync(new URL("../src/chibi/face-landmarks.json", import.meta.url)));
const SCALE = 8000;
const poly = (c, u) => c[0] + u * (c[1] + u * (c[2] + u * (c[3] + u * c[4])));
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
// least-squares circle through points [[x, y], ...]
function circle(pts) {
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  for (const [x, y] of pts) { const z = x * x + y * y; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z; }
  const n = pts.length, A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], B = [sxz, syz, sz];
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k < 3; k++) A[j][k] -= f * A[i][k]; B[j] -= f * B[i]; }
  const s = [0, 0, 0];
  for (let i = 2; i >= 0; i--) s[i] = (B[i] - A[i].slice(i + 1).reduce((t, v, k) => t + v * s[i + 1 + k], 0)) / A[i][i];
  const cx = s[0] / 2, cy = s[1] / 2;
  return { cx, cy, r: Math.sqrt(s[2] + cx * cx + cy * cy) };
}

const out = {};
for (const side of ["L", "R"]) {
  const eye = L.eyes[side], [ex, ey] = eye.center;
  const img = await renderFace(process.argv[2] ?? "models-src/chibi-rigged-source.glb", [ex - 0.075, ey - 0.032, ex + 0.075, ey + 0.036], SCALE);
  const { W, H, rgb } = img, lum = new Float32Array(W * H);
  for (let j = 0; j < W * H; j++) lum[j] = 0.2126 * rgb[j * 3] + 0.7152 * rgb[j * 3 + 1] + 0.0722 * rgb[j * 3 + 2];
  // inside the opening: under the lash line, above the bottom of the white
  const inside = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [fx, fy] = img.at(x, y), dx = fx - ex;
    if (dx < eye.xRange[0] || dx > eye.xRange[1]) continue;
    const u = dx / L.eyeHalfWidth, top = ey + poly(eye.top, u) - poly(eye.lash, u), bot = ey + poly(eye.bottom, u);
    if (fy < top - 0.0025 && fy > bot + 0.0015) inside[y * W + x] = 1;
  }
  const white = (j) => lum[j] > 170;
  // the iris's edge: where dark meets light inside the opening (half way up the blur between them). The
  // catchlight has such an edge too, so fit once, drop what's far from that circle, and fit again.
  let edge = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const j = y * W + x;
    if (!inside[j] || lum[j] >= 120) continue;
    if ([j - 1, j + 1, j - W, j + W].some((k) => inside[k] && lum[k] >= 120)) edge.push([x, y]);
  }
  let iris = circle(edge);
  for (let pass = 0; pass < 3; pass++) {
    edge = edge.filter(([x, y]) => Math.abs(Math.hypot(x - iris.cx, y - iris.cy) / iris.r - 1) < (pass ? 0.06 : 0.2));
    iris = circle(edge);
  }
  // within the iris: the catchlight (bright), the pupil (darkest), the ring between
  const disc = [], shine = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const j = y * W + x, d = Math.hypot(x - iris.cx, y - iris.cy) / iris.r;
    if (!inside[j] || d > 0.9) continue;
    (lum[j] > 110 ? shine : disc).push([x, y, j, d]);
  }
  const lums = disc.map((p) => lum[p[2]]), cut = (median(lums.filter((v) => v < 34)) + median(lums.filter((v) => v >= 34))) / 2;
  const pupilEdge = disc.filter(([x, y, j]) => lum[j] < cut && [j - 2, j + 2, j - 2 * W, j + 2 * W].some((k) => lum[k] >= cut && lum[k] < 110)).map(([x, y]) => [x, y]);
  const pupil = circle(pupilEdge);
  const colour = (pts) => [0, 1, 2].map((k) => +lin(median(pts.map((p) => rgb[p[2] * 3 + k]))).toFixed(4));
  const sclera = [];
  for (let j = 0; j < W * H; j++) if (inside[j] && white(j)) sclera.push([0, 0, j]);
  const sx = shine.map((p) => p[0]), sy = shine.map((p) => p[1]);
  const frac = (x, y) => { const [fx, fy] = img.at(x - 0.5, y - 0.5); return [+(fx - ex).toFixed(4), +(fy - ey).toFixed(4)]; };
  const perX = 1 / (img.aspect * SCALE), perY = 1 / SCALE;
  out[side] = {
    iris: { center: frac(iris.cx, iris.cy), radius: +(iris.r * perY).toFixed(4), edgePoints: edge.length },
    pupil: { center: frac(pupil.cx, pupil.cy), radius: +(pupil.r * perY).toFixed(4), edgePoints: pupilEdge.length, lumCut: +cut.toFixed(1) },
    shine: { center: frac((Math.min(...sx) + Math.max(...sx)) / 2, (Math.min(...sy) + Math.max(...sy)) / 2),
      halfSize: [+((Math.max(...sx) - Math.min(...sx)) / 2 * perX).toFixed(4), +((Math.max(...sy) - Math.min(...sy)) / 2 * perY).toFixed(4)], pixels: shine.length, colour: colour(shine) },
    colours: { sclera: colour(sclera), ring: colour(disc.filter((p) => lum[p[2]] >= cut)), pupil: colour(disc.filter((p) => lum[p[2]] < cut)) },
  };
}
console.log("offsets are from each eye's center; x in fractions of the box's width, y and radii in fractions of its height; colours are linear");
console.log(JSON.stringify(out, null, 1).replace(/\n\s+(-?[\d.]+,?)/g, " $1").replace(/\n\s+\]/g, " ]"));
