// The chibi's fingers. A hand pose is these numbers:
//   thumb, index, middle, ring, pinky: how far each is curled (0: as modelled, open; 1: a fist)
//   spread: the four fingers fanned apart (+) or closed together (-); the model's hand is already a little spread
//   opp:    the thumb swung round in front of the palm (1: across it, as in a fist)
//   sway:   the four fingers leaning sideways together, toward the pinky's side (rad; optional), for fingers
//           that trail behind a moving hand
// Everything is measured from the rig's rest pose, per hand, so left and right can't come out mirrored wrongly.
// (Neighbouring fingers share a little skin past the knuckles, like webbing, but it stretches smoothly: any
// mix of curls holds up, see scripts/shots/fingers.mjs.)
import * as THREE from "three";
import { rigBone, poseBone } from "./rig.js";

export const HAND_KEYS = ["thumb", "index", "middle", "ring", "pinky", "spread", "opp", "sway"];
const FINGERS = ["Index", "Middle", "Ring", "Pinky"], FINGER_KEYS = ["index", "middle", "ring", "pinky"];
const CURL = [1.25, 1.35, 0.9];        // rad at curl 1: knuckle, middle joint, tip joint
const THUMB_CURL = [0.3, 0.75, 0.7];
const FAN = [-1, -0.3, 0.4, 1];        // how far each finger fans per unit of spread (+: toward the pinky side)
const SPREAD = 0.16, OPP = 1.0;        // rad at spread / opp = 1

export const HANDS = {
  relaxed: { thumb: 0.15, index: 0.1, middle: 0.15, ring: 0.2, pinky: 0.26, spread: -0.4, opp: 0.2 },   // hanging at the side
  offer: { thumb: 0.1, index: 0.08, middle: 0.14, ring: 0.2, pinky: 0.28, spread: 0, opp: 0.05 },        // a soft open hand, explaining
  open: { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0, spread: 0.4, opp: 0 },                        // waving, arms wide
  five: { thumb: -0.1, index: -0.04, middle: -0.04, ring: -0.04, pinky: -0.04, spread: 1, opp: -0.15 },   // flat out for a high five
  flat: { thumb: 0.15, index: 0.05, middle: 0.06, ring: 0.08, pinky: 0.12, spread: -0.9, opp: 0.15 },     // fingers together: hand on the chest
  grip: { thumb: 0.3, index: 0.12, middle: 0.15, ring: 0.18, pinky: 0.22, spread: 0.15, opp: 0.35 },    // laid over the stage's edge, the tips hooked a little (the peek)
  chin: { thumb: 0.3, index: 0.6, middle: 0.72, ring: 0.82, pinky: 0.9, spread: -0.5, opp: 0.3 },         // a loose fist under the chin
  fist: { thumb: 0.8, index: 0.95, middle: 1, ring: 1, pinky: 1, spread: -0.6, opp: 0.7 },
  point: { thumb: 0.6, index: 0.05, middle: 0.95, ring: 1, pinky: 1, spread: -0.3, opp: 0.6 },
  type: { thumb: 0.3, index: 0.3, middle: 0.36, ring: 0.44, pinky: 0.5, spread: 0.2, opp: 0.3 },        // over a keyboard (createChibi drums the fingers)
  limp: { thumb: 0.2, index: 0.2, middle: 0.26, ring: 0.32, pinky: 0.38, spread: -0.3, opp: 0.25 },       // asleep
};

// call while the model is in its rest pose and not yet turned (as loadModel does)
export function rigHand(model, side) {
  const at = (name) => model.getObjectByName(`mixamorig${side}Hand${name}`).getWorldPosition(new THREE.Vector3());
  const along = (name) => at(`${name}4`).sub(at(`${name}1`)).normalize(); // knuckle -> fingertip
  // the hand's own frame: `axis` wrist -> fingertips, `knuckles` index -> pinky, `palm` out of the palm
  const dirs = FINGERS.map(along);
  const axis = dirs.reduce((sum, d) => sum.add(d), new THREE.Vector3()).normalize();
  const knuckles = at("Pinky1").sub(at("Index1")).normalize();
  const palm = new THREE.Vector3().crossVectors(axis, knuckles).normalize();
  if (palm.dot(at("Thumb4").sub(at("Index1"))) < 0) palm.negate(); // the thumb sits on the palm's side of the hand
  const joints = (name) => [1, 2, 3].map((k) => rigBone(model, `mixamorig${side}Hand${name}${k}`));
  const thumbDir = along("Thumb");
  return {
    axis, palm,
    // turning about the palm's normal by a positive angle fans a finger toward the pinky side: +1, or -1 if reversed
    fanSign: Math.sign(new THREE.Vector3().crossVectors(palm, axis).dot(knuckles)),
    // each finger curls toward the palm, about its own hinge (its direction x the palm's normal)
    fingers: FINGERS.map((name, i) => ({ joints: joints(name), bend: new THREE.Vector3().crossVectors(dirs[i], palm).normalize() })),
    // the thumb lies in the palm's plane and curls across it, toward the pinky side; `opp` swings it about the
    // hand's axis, round to the front of the palm
    thumb: {
      joints: joints("Thumb"),
      bend: new THREE.Vector3().crossVectors(thumbDir, knuckles).normalize(),
      oppSign: Math.sign(new THREE.Vector3().crossVectors(axis, thumbDir).dot(palm)),
    },
  };
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// pose a hand's fingers: `v` has HAND_KEYS (see the top of the file)
export function poseHand(hand, v) {
  hand.fingers.forEach((f, i) => {
    const curl = v[FINGER_KEYS[i]];
    _q.setFromAxisAngle(hand.palm, (v.spread * SPREAD * FAN[i] + (v.sway ?? 0)) * hand.fanSign)
      .multiply(_q2.setFromAxisAngle(f.bend, curl * CURL[0]));
    poseBone(f.joints[0], _q);
    poseBone(f.joints[1], _q.setFromAxisAngle(f.bend, curl * CURL[1]));
    poseBone(f.joints[2], _q.setFromAxisAngle(f.bend, curl * CURL[2]));
  });
  const t = hand.thumb;
  _q.setFromAxisAngle(hand.axis, v.opp * OPP * t.oppSign).multiply(_q2.setFromAxisAngle(t.bend, v.thumb * THUMB_CURL[0]));
  poseBone(t.joints[0], _q);
  poseBone(t.joints[1], _q.setFromAxisAngle(t.bend, v.thumb * THUMB_CURL[1]));
  poseBone(t.joints[2], _q.setFromAxisAngle(t.bend, v.thumb * THUMB_CURL[2]));
}
