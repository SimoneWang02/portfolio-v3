// The face's expressions: what the brows, the irises, the lids and the mouth do on top of blinking, looking
// and speaking. createChibi.js picks one each frame (by mood, or one held for a moment: the "!" of an answer,
// a question mark, an apology) and eases the face toward it.
// The brows are two bones that scripts/extra-bones.mjs adds under the head. Each turns about the middle of
// the head, so a brow slides over the forehead instead of lifting off it.
import * as THREE from "three";
import { BROWS } from "./face-parts.js";
import { spring, stepSpring } from "./spring.js";

// lift: how far each brow slides up the forehead (rad; [screen left, screen right])
// tilt: each brow's inner end up (+, as in worry) or down (-, as in a frown) (rad)
// iris: the iris's size (1: as painted)
// lids: the upper lids part-way down (0 .. 1, as a blink)
// smile: the corners of the mouth up (+) or down (-), on top of a grin's own
// o: the mouth rounded open (0 .. 1)
export const EXPRESSIONS = {
  neutral: { lift: [0, 0], tilt: [0, 0], iris: 1, lids: 0, smile: 0, o: 0 },
  surprised: { lift: [0.11, 0.11], tilt: [0.06, 0.06], iris: 0.8, lids: 0, smile: 0, o: 1 },
  curious: { lift: [0.1, -0.02], tilt: [-0.04, -0.1], iris: 1.04, lids: 0, smile: 0.25, o: 0 },   // one brow up
  worried: { lift: [0.03, 0.03], tilt: [0.3, 0.3], iris: 1, lids: 0, smile: -1, o: 0 },   // (the mouth at rest is a smile: -1 flattens it)
  focused: { lift: [-0.045, -0.045], tilt: [-0.14, -0.14], iris: 1, lids: 0.3, smile: 0, o: 0 },   // (thinking: the lids half down)
  happy: { lift: [0.06, 0.06], tilt: [0.05, 0.05], iris: 1, lids: 0, smile: 0, o: 0 },
  sleepy: { lift: [-0.03, -0.03], tilt: [0.16, 0.16], iris: 1, lids: 0, smile: 0, o: 0 },
};

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3(), _q = new THREE.Quaternion();

// call while the model is in its rest pose and not yet turned (as loadModel does)
export function rigBrows(model) {
  return BROWS.map((name, i) => {
    const bone = model.getObjectByName(name);
    if (!bone?.userData.tip) return null;   // a model built without them: the brows stay put
    const dir = new THREE.Vector3().fromArray(bone.userData.tip).normalize();   // from the middle of the head out through the brow
    const up = UP.clone().applyQuaternion(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    const side = new THREE.Vector3().crossVectors(up, dir).normalize();
    return { bone, dir, rise: new THREE.Vector3().crossVectors(dir, side).normalize(), inner: i === 0 ? 1 : -1 };
  });
}

// the face as it is now: the brows on springs (they overshoot a little), the rest eased
export const newLook = () => ({ lift: [spring(), spring()], tilt: [spring(), spring()], iris: 1, lids: 0, smile: 0, o: 0 });

// ease `look` toward `to` (one of EXPRESSIONS); `raise` lifts both brows a little more (they follow an upward glance)
export function stepLook(look, to, raise, dt) {
  for (let i = 0; i < 2; i++) {
    stepSpring(look.lift[i], to.lift[i] + raise, 4.5, 0.5, dt);
    stepSpring(look.tilt[i], to.tilt[i], 4.5, 0.6, dt);
  }
  const k = 1 - Math.exp(-dt * 14);
  for (const key of ["iris", "lids", "smile", "o"]) look[key] += (to[key] - look[key]) * k;
}

export function poseBrows(brows, look) {
  brows.forEach((b, i) => {
    if (!b) return;
    const lift = look.lift[i].x;
    _dir.copy(b.dir).multiplyScalar(Math.cos(lift)).addScaledVector(b.rise, Math.sin(lift));
    b.bone.quaternion.setFromAxisAngle(_dir, b.inner * look.tilt[i].x).multiply(_q.setFromUnitVectors(b.dir, _dir));
  });
}
