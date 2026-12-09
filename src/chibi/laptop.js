// The laptop the chibi opens when an answer takes some thinking (createChibi.js shows it, holds it and types
// on it). Built here from a few shapes rather than loaded: two rounded slabs, a keyboard, a lit screen and a
// mark on the lid. About 700 triangles.
// Its own frame: the hinge runs along x at the far edge (z = -DEPTH / 2), whoever types sits at +z, and y = 0
// is the top of the keyboard.
import * as THREE from "three";

export const LAPTOP = { width: 0.5, depth: 0.33, base: 0.026, lid: 0.016, open: 2.1 };   // world units; rad
const CORNER = 0.028, BEZEL = 0.02;

// a slab WIDTH x DEPTH lying flat, `thick` tall, its top at y = `top`, spanning z from `z0` to z0 + DEPTH
function slab(thick, top, z0) {
  const w = LAPTOP.width / 2 - CORNER, d = LAPTOP.depth / 2 - CORNER, shape = new THREE.Shape();
  shape.moveTo(-w, -LAPTOP.depth / 2);
  shape.lineTo(w, -LAPTOP.depth / 2); shape.absarc(w, -d, CORNER, -Math.PI / 2, 0, false);
  shape.lineTo(LAPTOP.width / 2, d); shape.absarc(w, d, CORNER, 0, Math.PI / 2, false);
  shape.lineTo(-w, LAPTOP.depth / 2); shape.absarc(-w, d, CORNER, Math.PI / 2, Math.PI, false);
  shape.lineTo(-LAPTOP.width / 2, -d); shape.absarc(-w, -d, CORNER, Math.PI, Math.PI * 1.5, false);
  const BEVEL = 0.004;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * BEVEL, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 2, curveSegments: 5 });
  // (the shape is drawn in x and y and pushed out along z: lay it down, its top face up)
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, top - thick + BEVEL, z0 + LAPTOP.depth / 2);
  return geo;
}

function canvasTexture(w, h, draw, maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext("2d"), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
// a filled box with rounded corners (square ones where the browser can't draw them round)
const box = (ctx, x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); ctx.fill(); };

export function makeLaptop(maxAnisotropy = 1) {
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent2").trim() || "#3b82f6";
  const shell = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.42, metalness: 0.1 });
  const made = [shell];
  const keep = (x) => { made.push(x); return x; };

  // the keys: rows of dark caps and a trackpad, printed on the deck
  const keys = keep(canvasTexture(512, 344, (ctx, w, h) => {
    ctx.fillStyle = "#dfe3ea"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#3a3f4b";
    const rows = 5, cols = 13, x0 = 34, y0 = 26, kw = (w - 2 * x0) / cols, kh = 34;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (r === rows - 1 && c >= 3 && c <= 8) { if (c === 3) box(ctx, x0 + c * kw + 2, y0 + r * kh + 2, 6 * kw - 4, kh - 4, 5); continue; }   // the space bar
      box(ctx, x0 + c * kw + 2, y0 + r * kh + 2, kw - 4, kh - 4, 5);
    }
    ctx.fillStyle = "#cfd4dc"; box(ctx, w / 2 - 80, y0 + rows * kh + 16, 160, 100, 10);   // trackpad
  }, maxAnisotropy));
  // the screen: a dark editor with a few lines of "code"
  const code = keep(canvasTexture(256, 160, (ctx, w, h) => {
    ctx.fillStyle = "#101626"; ctx.fillRect(0, 0, w, h);
    const colors = [accent, "#f472b6", "#a3e635", "#e2e8f0", "#fbbf24"];
    const lines = [[0, 70, 0], [1, 110, 3], [1, 60, 1], [2, 90, 2], [2, 50, 3], [1, 40, 4], [0, 30, 0], [0, 95, 3], [1, 75, 2]];
    lines.forEach(([indent, len, c], i) => { ctx.fillStyle = colors[c]; box(ctx, 16 + indent * 18, 14 + i * 15, len, 7, 3.5); });
  }, maxAnisotropy));
  // the mark on the lid
  const mark = keep(canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = accent; ctx.font = "700 62px Fredoka, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("</>", w / 2, h / 2 + 4);
  }, maxAnisotropy));

  const group = new THREE.Group();
  const add = (parent, geo, mat) => { const m = new THREE.Mesh(keep(geo), mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  add(group, slab(LAPTOP.base, 0, -LAPTOP.depth / 2), shell);
  const deck = add(group, new THREE.PlaneGeometry(LAPTOP.width - 2 * BEZEL, LAPTOP.depth - 2 * BEZEL).rotateX(-Math.PI / 2), keep(new THREE.MeshStandardMaterial({ map: keys, roughness: 0.6 })));
  deck.position.y = 0.0012; deck.castShadow = false;

  // the lid turns on the hinge; closed it would lie on the keys
  const lid = new THREE.Group();
  lid.position.set(0, 0.003, -LAPTOP.depth / 2);
  lid.rotation.x = -LAPTOP.open;
  group.add(lid);
  add(lid, slab(LAPTOP.lid, LAPTOP.lid, 0), shell);
  const inner = new THREE.PlaneGeometry(LAPTOP.width - 0.012, LAPTOP.depth - 0.012).rotateX(Math.PI / 2);
  const frame = add(lid, inner, keep(new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.5 })));   // the dark surround
  frame.position.set(0, -0.0006, LAPTOP.depth / 2); frame.castShadow = false;
  const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(LAPTOP.width - 2 * BEZEL, LAPTOP.depth - 2 * BEZEL).rotateX(Math.PI / 2)),
    keep(new THREE.MeshBasicMaterial({ map: code, toneMapped: false })));
  screen.position.set(0, -0.0014, LAPTOP.depth / 2);
  lid.add(screen);
  const logo = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.13, 0.13).rotateX(-Math.PI / 2).rotateY(Math.PI)),
    keep(new THREE.MeshBasicMaterial({ map: mark, transparent: true, toneMapped: false })));
  logo.position.set(0, LAPTOP.lid + 0.0008, LAPTOP.depth / 2);
  lid.add(logo);
  // the mark is printed once the web font is in
  document.fonts?.load("700 62px Fredoka").then(() => {
    const ctx = mark.image.getContext("2d");
    ctx.clearRect(0, 0, 128, 128); ctx.fillText("</>", 64, 68); mark.needsUpdate = true;
  }, () => {});

  return { group, lid, dispose: () => made.forEach((x) => x.dispose()) };
}
