// A check, not part of the show: how close the hands are to the head right now (scripts/clearance-check.mjs runs
// it over every frame of each emote). The head here is every triangle with a corner that hangs mostly from
// the head's bone or one under it (the hair, the brows), where the skeleton and the face's morph targets
// have put it this frame. (A corner, not all three: the skin under the jaw is shared with the neck, and left
// out it would leave the head open from below.)
import * as THREE from "three";

const HAND_JOINT = /Hand((Thumb|Index|Middle|Ring|Pinky)[1-4])?$/;
const NEAR = 0.15;   // only a joint this near the head is tested for being inside it (world units)

export function rigClearance(model) {
  let mesh = null;
  model.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const bones = mesh.skeleton.bones, onHead = bones.map((b) => /Head$/.test(b.name) || /Head$/.test(b.parent?.name ?? ""));
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const head = new Uint8Array(skinIndex.count);
  for (let i = 0; i < skinIndex.count; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    if (onHead[skinIndex.getComponent(i, best)]) head[i] = 1;
  }
  const index = mesh.geometry.index.array, slot = new Int32Array(skinIndex.count).fill(-1), verts = [], tris = [];
  const use = (i) => (slot[i] >= 0 ? slot[i] : (verts.push(i), slot[i] = verts.length - 1));
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (head[a] || head[b] || head[c]) tris.push(use(a), use(b), use(c));
  }
  const hands = { left: [], right: [] };   // by the model's own sides
  for (const b of bones) if (HAND_JOINT.test(b.name)) hands[/Left/.test(b.name) ? "left" : "right"].push(b);
  return { mesh, verts, tris: Uint32Array.from(tris), hands, at: new Float32Array(verts.length * 3) };
}

// How many of the head's triangles a ray from (ox, oy, oz) crosses: odd from inside the head. One ray can be
// wrong (from under the chin a ray going up enters through the open neck and counts one crossing; a lock of
// hair that is a single sheet adds one), so three are cast, each a touch off its axis so as not to run along
// an edge, and the point is inside if at least two say so.
const DIRS = [[0.0713, 0.9962, 0.0497], [0.9952, 0.0831, 0.0522], [0.0611, 0.0934, 0.9938]];   // up, aside, forward
const inside = (at, tris, x, y, z) => DIRS.reduce((n, dir) => n + (crossings(at, tris, x, y, z, dir) % 2), 0) >= 2;
function crossings(at, tris, ox, oy, oz, [dx, dy, dz]) {
  let n = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const e1x = at[b] - at[a], e1y = at[b + 1] - at[a + 1], e1z = at[b + 2] - at[a + 2];
    const e2x = at[c] - at[a], e2y = at[c + 1] - at[a + 1], e2z = at[c + 2] - at[a + 2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const tx = ox - at[a], ty = oy - at[a + 1], tz = oz - at[a + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    if ((e2x * qx + e2y * qy + e2z * qz) / det > 0) n++;
  }
  return n;
}

const _v = new THREE.Vector3(), _j = new THREE.Vector3();
// { left, right }: for each of the model's hands, the least distance from any of its joints to the head, in
// world units, and that joint's name. Negative: the joint is inside the head, that far from its surface.
// (A joint is the middle of a finger or the wrist: the skin is about 0.02 further out.)
// The scene's world matrices must be up to date (a draw does that, or scene.updateMatrixWorld).
export function handClearance(rig) {
  const { mesh, verts, tris, hands, at } = rig;
  verts.forEach((i, n) => {
    mesh.getVertexPosition(i, _v).applyMatrix4(mesh.matrixWorld);
    at[n * 3] = _v.x; at[n * 3 + 1] = _v.y; at[n * 3 + 2] = _v.z;
  });
  const out = {};
  for (const [side, joints] of Object.entries(hands)) {
    let least = Infinity, name = "";
    for (const bone of joints) {
      _j.setFromMatrixPosition(bone.matrixWorld);
      let d2 = Infinity;
      for (let n = 0; n < at.length; n += 3) {
        const dx = at[n] - _j.x, dy = at[n + 1] - _j.y, dz = at[n + 2] - _j.z, d = dx * dx + dy * dy + dz * dz;
        if (d < d2) d2 = d;
      }
      let d = Math.sqrt(d2);
      if (d < NEAR && inside(at, tris, _j.x, _j.y, _j.z)) d = -d;
      if (d < least) { least = d; name = bone.name.replace("mixamorig", ""); }
    }
    out[side] = { least: +least.toFixed(4), joint: name };
  }
  return out;
}
