// The bounce of the hair, the hood and the drawstrings (the parts in jiggle-parts.js; scripts/extra-bones.mjs adds their bones).
// Each part's weight is a point on a spring: it is pulled toward where the part would sit if it were rigid,
// so when the head hops, spins or turns it lags, overshoots and settles. The bone is then turned so that the
// part points at it. The point lives in world space, which is what makes every kind of movement swing it.
import * as THREE from "three";
import { JIGGLE } from "./jiggle-parts.js";

const UP = new THREE.Vector3(0, 1, 0), FORWARD = new THREE.Vector3(0, 0, 1);
const MAX_LAG = 2.5;
// x, eased toward -lo and hi (1 for 1 near nothing)
const ease = (x, lo, hi) => (x > 0 ? hi * Math.tanh(x / hi) : lo * Math.tanh(x / lo));
const _to = new THREE.Vector3(), _d = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Quaternion();

// call while the model is in its rest pose and not yet turned (as loadModel does)
export function rigJiggle(model) {
  return JIGGLE.map((def) => {
    const bone = model.getObjectByName(def.name);
    if (!bone?.userData.tip) return null;   // a model built without the bones: nothing bounces
    const tip = new THREE.Vector3().fromArray(bone.userData.tip);   // where the part's weight sits from the bone, in the parent's frame
    const dir = tip.clone().normalize();
    // the two ways it swings: sideways round the head, and up over it
    const toParent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    // (a part that hangs straight down, a drawstring, has no "round" about the vertical: it swings out from
    // the chest, so its sideways axis comes from the forward one instead)
    const up = UP.clone().applyQuaternion(toParent);
    const ref = Math.abs(up.dot(dir)) > 0.9 ? FORWARD.clone().applyQuaternion(toParent) : up;
    const side = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const rise = new THREE.Vector3().crossVectors(dir, side).normalize();
    return { def, bone, tip, dir, side, rise, p: new THREE.Vector3(), v: new THREE.Vector3(), last: new THREE.Vector3(), live: false, swing: [0, 0] };
  }).filter(Boolean);
}

// `amount`: 1 as tuned, 0 rigid. `hold`: { name: [side, up] } pins a part at that swing (rad), for the lab.
export function stepJiggle(parts, dt, amount = 1, hold = null) {
  for (const s of parts) {
    const { def, bone } = s, parent = bone.parent;
    parent.updateWorldMatrix(true, false);
    _to.copy(s.tip).add(bone.position).applyMatrix4(parent.matrixWorld);   // where the weight would be, rigid
    // first frame, or it has been moved somewhere else entirely: start from rest
    if (!s.live || s.p.distanceToSquared(_to) > 1) { s.p.copy(_to); s.last.copy(_to); s.v.set(0, 0, 0); s.live = true; }
    s.p.addScaledVector(_d.subVectors(_to, s.last), def.follow);
    s.last.copy(_to);
    const w = 2 * Math.PI * def.freq, n = Math.ceil(dt * 240), h = dt / n;   // (substeps: see spring.js)
    for (let i = 0; i < n; i++) {
      s.v.addScaledVector(_d.subVectors(_to, s.p), w * w * h).addScaledVector(s.v, -2 * def.zeta * w * h);
      s.p.addScaledVector(s.v, h);
    }
    // it can't get further behind than a few times its reach: after a long spin it is back at once
    const lag = _d.subVectors(s.p, _to), most = MAX_LAG * Math.max(def.up, def.side) * s.tip.length() * parent.matrixWorld.getMaxScaleOnAxis();
    if (lag.lengthSq() > most * most) {
      const out = lag.normalize().dot(s.v);
      if (out > 0) s.v.addScaledVector(lag, -out);
      s.p.copy(_to).addScaledVector(lag, most);
    }
    // which way the weight is from the bone, in the parent's frame, as a swing to the side and up; each way
    // has a stop that it eases up to and never reaches
    _l.copy(s.p).applyMatrix4(_m.copy(parent.matrixWorld).invert()).sub(bone.position).normalize();
    let a = ease(_l.dot(s.side) * amount, def.side, def.side), b = ease(_l.dot(s.rise) * amount, def.down, def.up);
    if (hold?.[def.name]) [a, b] = hold[def.name];
    s.swing[0] = a; s.swing[1] = b;
    _l.copy(s.dir).multiplyScalar(Math.sqrt(Math.max(0, 1 - a * a - b * b))).addScaledVector(s.side, a).addScaledVector(s.rise, b);
    bone.quaternion.copy(_q.setFromUnitVectors(s.dir, _l));
  }
}
const _m = new THREE.Matrix4();
