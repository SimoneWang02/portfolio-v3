// The face up close: where the eyes look, and the mouth's shape for each sound. Same format as baseline.mjs.
import { visemeFor } from "../../src/chibi/speech.js";

const face = (yaw) => ({ yaw, dist: 1.7, y: 1.5, noTag: true });
const views = {
  face: face(0), face34: face(0.6),
  eyes: { yaw: 0, dist: 1.0, y: 1.47, noTag: true },      // both eyes
  mouth: { yaw: 0, dist: 0.9, y: 1.3, noTag: true },
  bust34: { yaw: 0.65, dist: 2.3, y: 1.42, noTag: true },
};
// (functions are sent to the page as text, so anything they use is written into them)
const gaze = (x, y) => new Function("c", `c.setGaze([${x}, ${y}]); c.step(0.6);`);
const say = (ch, next) => {
  const v = visemeFor(ch, next);
  return new Function("c", `c.setFace({ mouth: ${v.open}, lips: ${v.lips}, teeth: ${v.teeth} }); c.step(0.3);`);
};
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
    { label: "thinking", run: (c) => { c.setMood("thinking"); c.step(2); }, views: ["face", "bust34"] },
    { label: "half-blink", run: (c) => { c.setFace({ blink: 0.5, morph: 0.5 }); c.step(0.3); }, views: ["face", "eyes"] },
    ...[["a"], ["e"], ["i"], ["o"], ["u"], ["f"], ["s"], ["m"], ["s", "h"]]
      .map(([ch, next]) => ({ label: `say-${ch}${next ?? ""}`, run: say(ch, next), views: ["mouth", "face"] })),
    ...[0.35, 0.6, 0.9, 1.3].map((sec) => ({ label: `talking-${sec}s`, run: talk(sec), views: ["mouth", "face"] })),
  ],
};
