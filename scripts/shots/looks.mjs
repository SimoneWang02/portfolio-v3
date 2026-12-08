// How the chibi's surfaces look (hair, skin, cloth, eyes), standing still and in a few poses, from all round.
// Same format as baseline.mjs.
const body = (yaw) => ({ yaw, dist: 5.2, y: 1.15, noTag: true });
const bust = (yaw) => ({ yaw, dist: 2.3, y: 1.42, noTag: true });   // head and shoulders
const torso = (yaw) => ({ yaw, dist: 2.2, y: 0.75, noTag: true });  // hoodie, hands and pants
const face = (yaw) => ({ yaw, dist: 1.7, y: 1.5, noTag: true });
const feet = (yaw) => ({ yaw, dist: 1.6, y: 0.2, noTag: true });

export default {
  size: [480, 600],
  views: {
    front: body(0), q34: body(0.65), back: body(Math.PI), back34: body(2.5),
    bust: bust(0), bust34: bust(0.65), bustSide: bust(1.5), bustBack: bust(2.6),
    torso: torso(0), torso34: torso(-0.7), face: face(0), face34: face(0.55), feet: feet(0.5),
  },
  shots: [
    { label: "idle", run: (c) => { c.step(1); }, views: ["front", "q34", "back34", "bust", "bust34", "bustSide", "bustBack", "torso", "torso34", "face", "face34", "feet"] },
    { label: "happy", run: (c) => { c.setFace({ happy: 1, morph: 1 }); c.step(0.5); }, views: ["bust", "face34"] },
    { label: "shrug", run: (c) => { c.gesture("shrug"); c.step(1.2); }, views: ["front", "bust34"] },
    { label: "wave", run: (c) => { c.wave(); c.step(0.95); }, views: ["front", "bust"] },
    { label: "look-up", run: (c) => { c.setPointer(0.6, 1); c.step(1.5); }, views: ["bust", "bust34"] },
    { label: "look-down", run: (c) => { c.setPointer(-0.8, -1); c.step(1.5); }, views: ["bust", "bust34"] },
  ],
};
