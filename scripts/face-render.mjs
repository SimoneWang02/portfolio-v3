// Renders the chibi's painted texture as the face shader sees it: flat, from the front, in fractions of the
// bind-pose bounding box (x left to right, y feet to top; the front-most surface wins). This is what the numbers
// in src/chibi/face-landmarks.json are measured from.
// usage: node scripts/face-render.mjs <model.glb> <out.png> [x0 y0 x1 y1] [pixels per unit of y]
//   the rectangle is in bounding-box fractions (default: both eyes); pixels are square on the model
import { NodeIO } from "@gltf-transform/core";
import sharp from "sharp";

export async function renderFace(src, [x0, y0, x1, y1], scale) {
  const doc = await new NodeIO().read(src);
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute("POSITION").getArray(), UV = prim.getAttribute("TEXCOORD_0").getArray(), I = prim.getIndices().getArray();
  const n = P.length / 3, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i * 3 + k]); max[k] = Math.max(max[k], P[i * 3 + k]); }
  const size = max.map((v, k) => v - min[k]), aspect = size[0] / size[1];
  const tex = doc.getRoot().listMaterials()[0].getBaseColorTexture();
  const { data: T, info } = await sharp(tex.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = Math.round((x1 - x0) * aspect * scale), H = Math.round((y1 - y0) * scale);
  const rgb = new Float32Array(W * H * 3), depth = new Float32Array(W * H).fill(-Infinity);
  const px = (i) => ((P[i * 3] - min[0]) / size[0] - x0) * aspect * scale, py = (i) => (y1 - (P[i * 3 + 1] - min[1]) / size[1]) * scale;
  const pz = (i) => (P[i * 3 + 2] - min[2]) / size[2];
  const texel = (u, v, k) => {   // bilinear
    const x = Math.min(info.width - 1.001, Math.max(0, u * info.width - 0.5)), y = Math.min(info.height - 1.001, Math.max(0, v * info.height - 0.5));
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, o = (yi * info.width + xi) * 3 + k, row = info.width * 3;
    return (T[o] * (1 - fx) + T[o + 3] * fx) * (1 - fy) + (T[o + row] * (1 - fx) + T[o + row + 3] * fx) * fy;
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = px(a), ay = py(a), bx = px(b), by = py(b), cx = px(c), cy = py(c);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area >= 0) continue;   // facing away (y is flipped, so front faces wind clockwise here)
    const lx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), hx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const ly = Math.max(0, Math.floor(Math.min(ay, by, cy))), hy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const w0 = ((bx - X) * (cy - Y) - (by - Y) * (cx - X)) / area, w1 = ((cx - X) * (ay - Y) - (cy - Y) * (ax - X)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const z = w0 * pz(a) + w1 * pz(b) + w2 * pz(c), j = y * W + x;
      if (z <= depth[j]) continue;
      depth[j] = z;
      const u = w0 * UV[a * 2] + w1 * UV[b * 2] + w2 * UV[c * 2], v = w0 * UV[a * 2 + 1] + w1 * UV[b * 2 + 1] + w2 * UV[c * 2 + 1];
      for (let k = 0; k < 3; k++) rgb[j * 3 + k] = texel(u, v, k);
    }
  }
  // pixel -> bounding-box fractions, and back
  return { W, H, rgb, depth, aspect, at: (x, y) => [x0 + (x + 0.5) / (aspect * scale), y1 - (y + 0.5) / scale] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , src, out, ...rest] = process.argv;
  const rect = rest.length >= 4 ? rest.slice(0, 4).map(Number) : [0.29, 0.69, 0.71, 0.765];
  const img = await renderFace(src, rect, Number(rest[4] ?? 6000));
  await sharp(Buffer.from(Uint8Array.from(img.rgb, (v) => Math.round(v))), { raw: { width: img.W, height: img.H, channels: 3 } }).png().toFile(out);
  console.log(`${out}: ${img.W} x ${img.H} px, x ${rect[0]}-${rect[2]}, y ${rect[1]}-${rect[3]}`);
}
