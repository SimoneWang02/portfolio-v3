// The face up close: where the eyes look, the lids shut, the mouth's shape for each sound and the teeth.
// Same format as baseline.mjs.
import { visemeFor } from "../../src/chibi/speech.js";

const face = (yaw) => ({ yaw, dist: 1.7, y: 1.5, noTag: true });
const views = {
  face: face(0), face34: face(0.6),
  eyes: { yaw: 0, dist: 1.0, y: 1.47, noTag: true },      // both eyes
  eyes34: { yaw: 0.6, dist: 1.0, y: 1.47, x: 0.2, noTag: true },
  eyesLow: { yaw: 0, pitch: -0.45, dist: 1.0, y: 1.47, noTag: true },   // from below: where a lid that doesn't shut shows
  eyesHigh: { yaw: 0, pitch: 0.45, dist: 1.0, y: 1.47, noTag: true },
  mouth: { yaw: 0, dist: 0.9, y: 1.3, noTag: true },
  mouth34: { yaw: 0.6, dist: 0.9, y: 1.3, x: 0.16, noTag: true },
  mouthSide: { yaw: 1.2, dist: 0.9, y: 1.3, x: 0.28, noTag: true },
  mouthLow: { yaw: 0, pitch: -0.4, dist: 0.9, y: 1.4, noTag: true },
  mouthHigh: { yaw: 0, pitch: 0.35, dist: 0.9, y: 1.18, noTag: true },
  bust34: { yaw: 0.65, dist: 2.3, y: 1.42, noTag: true },
};
// (functions are sent to the page as text, so anything they use is written into them)
const gaze = (x, y) => new Function("c", `c.setGaze([${x}, ${y}]); c.step(0.6);`);
const say = (ch, next) => {
  const v = visemeFor(ch, next);
  return new Function("c", `c.setFace({ mouth: ${v.open}, lips: ${v.lips}, teeth: ${v.teeth}, lower: ${v.lower} }); c.step(0.3);`);
};
const hold = (face) => new Function("c", `c.setFace(${JSON.stringify(face)}); c.step(0.3);`);
const ALL_TEETH = { mouth: 0.9, lips: 0.6, teeth: 0.5, lower: 0.45 };   // both rows out, as no one sound has them
const talk = (sec) => new Function("c", `c.controls.startTalking(); c.controls.speakChunk("So, what would you like to know? I build full-stack apps."); c.step(${sec});`);

export default {
  size: [400, 400],
  views,
  shots: [
    { label: "rest", run: (c) => { c.step(1); }, views: ["face", "face34", "eyes"] },
    ...[["left", -1, 0], ["right", 1, 0], ["up", 0, 1], ["down", 0, -1], ["up-left", -0.8, 1], ["down-right", 0.8, -1]]
      .map(([name, x, y]) => ({ label: `eyes-${name}`, run: gaze(x, y), views: ["face", "face34", "eyes"] })),
    // the pointer jumps to one side: the eyes get there first (0.15 s), then the head (2 s)
    { label: "glance-0.15s", run: (c) => { c.step(0.5); c.setPointer(1, 0.2); c.step(0.15); }, views: ["face", "bust34"] },
    { label: "glance-2s", run: (c) => { c.step(0.5); c.setPointer(1, 0.2); c.step(2); }, views: ["face", "bust34"] },
    { label: "look-down", run: (c) => { c.setPointer(0.2, -1); c.step(2); }, views: ["face", "bust34"] },
    { label: "thinking", run: (c) => { c.setLaptop(false); c.setMood("thinking"); c.step(2); }, views: ["face", "bust34"] },   // (pondering: no laptop)
    { label: "half-blink", run: hold({ blink: 0.5 }), views: ["face", "eyes", "eyes34"] },
    { label: "blink", run: hold({ blink: 1 }), views: ["face", "face34", "eyes", "eyes34", "eyesLow", "eyesHigh"] },
    { label: "grin", run: hold({ happy: 1 }), views: ["face", "face34", "eyes", "eyes34", "eyesLow", "mouth", "mouth34", "mouthSide", "mouthLow", "mouthHigh"] },
    { label: "asleep", run: (c) => { c.sleep(); c.step(6); }, views: ["face", "bust34"] },
    { label: "all-teeth", run: hold(ALL_TEETH), views: ["face", "mouth", "mouth34", "mouthSide", "mouthLow", "mouthHigh"] },
    ...[["a"], ["e"], ["i"], ["o"], ["u"], ["f"], ["s"], ["t"], ["m"], ["s", "h"]]
      .map(([ch, next]) => ({ label: `say-${ch}${next ?? ""}`, run: say(ch, next), views: ["mouth", "mouth34", "face"] })),
    ...[0.35, 0.6, 0.9, 1.3].map((sec) => ({ label: `talking-${sec}s`, run: talk(sec), views: ["mouth", "face"] })),
    // each expression held (expressions.js): the brows, the irises' size, the mouth. (New shots go last: the
    // files are numbered, and a shot is compared with the reference of the same number.)
    ...["surprised", "curious", "worried", "focused", "sleepy"].map((e) => ({ label: e, run: hold({ expression: e }), views: ["face", "face34", "eyes", "eyes34"] })),
  ],
};
