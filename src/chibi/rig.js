// Bones are posed with rotations expressed in the model's own frame (x: screen right, y: up, z: toward
// the camera), so the code doesn't depend on each Mixamo bone's local axes.
// bone.quaternion = parent⁻¹ · q · parent · rest, where `parent` is the parent's rest orientation in model space.
import * as THREE from "three";

// call while the model is in its rest pose and not yet turned (as loadModel does)
export function rigBone(model, name) {
  const bone = model.getObjectByName(name);
  if (!bone) throw new Error(`model is missing bone ${name}`);
  const p = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  return { bone, rest: bone.quaternion.clone(), p, pInv: p.clone().invert() };
}
export function poseBone(r, q) { r.bone.quaternion.copy(r.pInv).multiply(q).multiply(r.p).multiply(r.rest); }
