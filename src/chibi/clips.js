// Animation clips made outside the code (Blender scripts in scripts/blender/, Mixamo) play on the chibi's own
// skeleton by re-expressing each key as a rotation away from the rest pose in the model's frame, the same
// convention poseBone() uses in createChibi.js:
//   delta (model frame) = p_c · q · r_c⁻¹ · p_c⁻¹      q: the clip's local key, r_c: that bone's rest in the clip
//   local on the chibi  = p_m⁻¹ · delta · p_m · r_m    p: the parent's rest orientation in the model's frame
// so a clip lands right even when its skeleton's bones point along other local axes (Blender's, Mixamo's).
// three's AnimationMixer isn't used: blending a clip with the live procedural pose needs the pose as it is this
// frame, while the mixer blends partial weights against whatever the bones held when it first bound to them.
import * as THREE from "three";

// every named node's rest pose under `root` (call before anything poses it): local rotation r, and its parent's
// orientation p (and p⁻¹) in root's frame
export function restFrames(root) {
  root.updateMatrixWorld(true);
  const rootInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rest = new Map();
  root.traverse((o) => {
    if (o === root || !o.name) return;
    const p = rootInv.clone().multiply(o.parent.getWorldQuaternion(new THREE.Quaternion()));
    rest.set(o.name, { obj: o, r: o.quaternion.clone(), p, pInv: p.clone().invert() });
  });
  return rest;
}

const _q = new THREE.Quaternion(), _d = new THREE.Quaternion();
// `clip`'s rotation tracks, bound to the chibi's bones; clipRest from restFrames() of the clip's own scene
export function bindClip(clip, clipRest, mainRest) {
  const channels = [];
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    if (track.name.slice(dot + 1) !== "quaternion") continue;
    const name = track.name.slice(0, dot), c = clipRest.get(name), m = mainRest.get(name);
    if (!c || !m) continue;
    // local on the chibi = A · q · B, with the constant parts folded: A = p_m⁻¹ · p_c, B = r_c⁻¹ · p_c⁻¹ · p_m · r_m
    const A = m.pInv.clone().multiply(c.p);
    const B = c.r.clone().invert().multiply(c.pInv).multiply(m.p).multiply(m.r);
    channels.push({ bone: m.obj, interp: track.createInterpolant(), A, B });
  }
  return {
    duration: clip.duration,
    bones: channels.map((ch) => ch.bone),
    // the clip's pose at time t: each(bone, its local quaternion on the chibi) (the quaternion is reused: copy it)
    sample(t, each) {
      for (const ch of channels) {
        const v = ch.interp.evaluate(t);
        _q.set(v[0], v[1], v[2], v[3]);
        each(ch.bone, _d.copy(ch.A).multiply(_q).multiply(ch.B));
      }
    },
  };
}
