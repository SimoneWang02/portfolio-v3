// Makes the chibi's mesh watertight. Tripo's mesh has three slivers missing along the upper lash lines (3 to 5
// edges round each), through which the inside of the head showed as dark ticks once the lids were painted
// shut, and two loose specks of a few triangles floating inside the head. This fills the slivers and drops
// the specks. No vertex is added, moved or removed: only triangles change.
// usage: node scripts/fill-holes.mjs <in.glb> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const [, , src, out] = process.argv;
const MAX_HOLE = 12;    // edges round a hole: anything bigger isn't one of these slivers, and fails the build
const SPECK = 40;       // a separate shell with fewer points than this is a loose speck

const doc = await new NodeIO().read(src);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute("POSITION").getArray(), UV = prim.getAttribute("TEXCOORD_0").getArray();
const index = prim.getIndices(), I = index.getArray(), n = P.length / 3;

// the same point is stored once per texture patch it's on: `weld` numbers the points themselves
const ids = new Map(), weld = new Uint32Array(n), copies = [];
for (let i = 0; i < n; i++) {
  const key = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  let id = ids.get(key);
  if (id === undefined) { ids.set(key, id = copies.length); copies.push([]); }
  weld[i] = id; copies[id].push(i);
}
const nw = copies.length;

// ---- loose specks: shells of a few points ----
const parent = new Uint32Array(nw).map((_, i) => i);
const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
for (let t = 0; t < I.length; t += 3) for (let e = 1; e < 3; e++) parent[find(weld[I[t + e]])] = find(weld[I[t]]);
const size = new Uint32Array(nw);
for (let v = 0; v < nw; v++) size[find(v)]++;
const kept = [], specks = new Set();
let dropped = 0;
for (let t = 0; t < I.length; t += 3) {
  const shell = find(weld[I[t]]);
  if (size[shell] < SPECK) { dropped++; specks.add(shell); }
  else kept.push(I[t], I[t + 1], I[t + 2]);
}

// ---- holes: loops of edges with a triangle on one side only ----
const edges = new Map();   // "a,b" (points, a < b) -> the triangles' directed edges
for (let t = 0; t < kept.length; t += 3) for (let e = 0; e < 3; e++) {
  const a = weld[kept[t + e]], b = weld[kept[t + (e + 1) % 3]], key = a < b ? `${a},${b}` : `${b},${a}`;
  (edges.get(key) ?? edges.set(key, []).get(key)).push([a, b]);
}
const next = new Map();
let openEdges = 0;
for (const sides of edges.values()) {
  if (sides.length > 2) throw new Error("an edge with more than two triangles: this mesh needs a closer look");
  if (sides.length === 1) { next.set(sides[0][0], sides[0][1]); openEdges++; }
}
const done = new Set(), added = [];
const at = (v) => [P[copies[v][0] * 3], P[copies[v][0] * 3 + 1], P[copies[v][0] * 3 + 2]];
const area = (a, b, c) => {
  const [ax, ay, az] = at(a), [bx, by, bz] = at(b), [cx, cy, cz] = at(c);
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
};
let holes = 0;
for (const start of next.keys()) {
  if (done.has(start)) continue;
  const loop = [];
  for (let v = start; !done.has(v); v = next.get(v)) {
    if (v === undefined) throw new Error("an open edge that doesn't close into a loop");
    done.add(v); loop.push(v);
  }
  if (loop.length > MAX_HOLE) throw new Error(`a hole with ${loop.length} edges: bigger than the slivers this script fills`);
  holes++;
  // the patch runs the other way round from the triangles outside it, so both face the same way
  loop.reverse();
  // one copy of each point, all from the same texture patch (else the fill would smear across the texture):
  // try each copy of the first point as the anchor, take the others' copies nearest to it in the texture
  const uvGap = (i, j) => Math.hypot(UV[i * 2] - UV[j * 2], UV[i * 2 + 1] - UV[j * 2 + 1]);
  let best = null;
  for (const v of loop) for (const anchor of copies[v]) {
    const pick = loop.map((w) => copies[w].reduce((a, b) => (uvGap(b, anchor) < uvGap(a, anchor) ? b : a)));
    const spread = Math.max(...pick.map((i) => uvGap(i, anchor)));
    if (!best || spread < best.spread) best = { pick, spread };
  }
  if (best.spread > 0.02) throw new Error(`a hole whose rim spans texture patches (${best.spread.toFixed(3)} apart): it needs new vertices`);
  // a fan from whichever corner gives the least surface (the flattest fill of a thin, bent sliver)
  let fan = null;
  for (let k = 0; k < loop.length; k++) {
    let sum = 0;
    for (let j = 1; j + 1 < loop.length; j++) sum += area(loop[k], loop[(k + j) % loop.length], loop[(k + j + 1) % loop.length]);
    if (!fan || sum < fan.sum) fan = { k, sum };
  }
  for (let j = 1; j + 1 < loop.length; j++) {
    added.push(best.pick[fan.k], best.pick[(fan.k + j) % loop.length], best.pick[(fan.k + j + 1) % loop.length]);
  }
}

index.setArray(new I.constructor([...kept, ...added]));
console.log(`dropped ${specks.size} loose specks (${dropped} triangles), filled ${holes} holes (${openEdges} open edges) with ${added.length / 3} triangles`);
mkdirSync(dirname(out), { recursive: true });
await new NodeIO().write(out, doc);
console.log(`wrote ${out}`);
