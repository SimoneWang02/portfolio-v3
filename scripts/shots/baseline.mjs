// The chibi's existing repertoire, from fixed angles: the reference every change is diffed against.
// A shot's `run` executes in the page with c = window.__chibi, starting from the settled rest pose
// (seeded, auto blinks/fidgets/sleep off; see scripts/shots.mjs); `views` name entries of `views` below.
const body = (yaw) => ({ yaw, dist: 5.2, y: 1.15 });
const face = (yaw) => ({ yaw, dist: 2, y: 1.45, noTag: true });

// stage pixel of model-space point (x, y, z), for aiming a high five (c.camera.position is just a handy Vector3)
export const px = `(c, x, y, z) => { const v = c.camera.position.clone().set(x, y, z).project(c.camera);
  return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }`;

export default {
  size: [480, 600],
  views: {
    front: body(0), q34: body(0.65), profile: body(1.5),
    face: face(0), face34: face(0.55),
  },
  shots: [
    { label: "idle", run: (c) => { c.step(1); }, views: ["front", "q34", "profile", "face"] },
    { label: "blink", run: (c) => { c.setFace({ blink: 1 }); c.step(0.1); }, views: ["face", "face34"] },
    { label: "happy", run: (c) => { c.setFace({ happy: 1 }); c.step(0.1); }, views: ["front", "face", "face34"] },
    { label: "mouth-open", run: (c) => { c.setFace({ mouth: 0.9 }); c.step(0.1); }, views: ["face", "face34"] },
    {
      label: "talking",
      run: (c) => {
        c.controls.startTalking();
        c.controls.speakChunk("Hey there! I'm mini-Simone, and I build things people use. Ask me anything?");
        c.step(1.3);
      },
      views: ["front", "q34", "face"],
    },
    // (the hand at the chin: the laptop, which would be out by now, is held away. It has its own shots below.)
    { label: "thinking", run: (c) => { c.setLaptop(false); c.controls.think(); c.step(1.6); }, views: ["front", "q34", "face"] },
    { label: "wave", run: (c) => { c.wave(); c.step(0.95); }, views: ["front", "q34"] },
    {
      label: "high-five",
      run: new Function("c", `const px = ${px}; c.view({ yaw: 0, dist: 5.2, y: 1.15 });
        const [x, y] = px(c, 0.62, 1.0, 0.35); if (!c.highFive(x, y)) throw new Error("high five out of reach");
        c.step(0.62);`),
      views: ["front", "q34"],
    },
    { label: "hop-crouch", run: (c) => { c.hop(1); c.step(0.08); }, views: ["front", "profile"] },
    { label: "hop-apex", run: (c) => { c.hop(1); c.step(0.31); }, views: ["front", "profile"] },
    { label: "spin", run: (c) => { c.spin(); c.step(0.55); }, views: ["front"] },
    { label: "sleep", run: (c) => { c.sleep(); c.step(4); }, views: ["front", "q34"] },
    { label: "explain", run: (c) => { c.gesture("explainL"); c.step(1.2); }, views: ["front", "q34"] },
    { label: "shrug", run: (c) => { c.gesture("shrug"); c.step(1.2); }, views: ["front", "q34"] },
    { label: "chest", run: (c) => { c.gesture("chest"); c.step(1.2); }, views: ["front", "q34"] },
    // the laptop, out once a question has been pondered for a moment, and gone again as the answer starts
    { label: "laptop", run: (c) => { c.controls.think(); c.step(2.5); }, views: ["front", "q34", "face"] },
    { label: "laptop-away", run: (c) => { c.controls.think(); c.step(2.5); c.controls.startTalking(); c.controls.speakChunk("Good question! Here it is."); c.step(0.25); }, views: ["front"] },
  ],
};
