// The headphones the chibi wears while a song is playing (scripts/blender/headset.py; createChibi.js puts them on):
// from every side, going on, and through what moves the head, the hands and the hair round them.
// Same format as baseline.mjs. (CHIBI_LITE=1 node scripts/shots.mjs headset: on the lighter model.)
const body = (yaw) => ({ yaw, dist: 5.2, y: 1.15 });
const head = (yaw, pitch = 0) => ({ yaw, pitch, dist: 2.3, y: 1.6 });

export default {
  size: [480, 600],
  views: {
    front: body(0), q34: body(0.65), back: body(2.6),
    head: head(0), head34: head(0.6), side: head(1.5), behind: head(2.6), above: head(0.3, 0.9),
  },
  shots: [
    { label: "on", run: async (c) => { await c.controls.setHeadset(true); c.step(2); }, views: ["front", "head", "head34", "side", "behind", "above"] },
    // going on: the name tag ducks away, they appear over the head, pass the hair pulled wide, and land
    ...[0.15, 0.3, 0.45, 0.6, 0.8, 1.2].map((t) => ({
      label: `going-on-${t}`,
      run: new Function("c", `return c.controls.setHeadset(true).then(() => { c.step(${t}); })`),
      views: ["front", "head", "side"],
    })),
    // listening: it nods along. A quarter of a beat apart, so the head is seen near the bottom and the top of its nod
    ...[3, 3.15, 3.3, 3.45].map((t) => ({
      label: `listening-${t}`,
      run: new Function("c", `return c.controls.setHeadset(true).then(() => { c.step(${t}); })`),
      views: ["front", "head", "side"],
    })),
    { label: "coming-off", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.controls.setHeadset(false); c.step(0.4); }, views: ["front", "head"] },
    // (the hand at the chin: the laptop, which would be out by now, is held away)
    { label: "thinking", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.setLaptop(false); c.controls.think(); c.step(1.6); }, views: ["front", "head", "head34"] },
    { label: "laptop", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.controls.think(); c.step(2.5); }, views: ["front", "head"] },
    {
      label: "talking",
      run: async (c) => {
        await c.controls.setHeadset(true); c.step(2);
        c.controls.startTalking();
        c.controls.speakChunk("Hey there! I'm mini-Simone, and I build things people use. Ask me anything?");
        c.step(1.3);
      },
      views: ["front", "head"],
    },
    { label: "wave", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.wave(); c.step(0.95); }, views: ["front", "head"] },
    { label: "shrug", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.gesture("shrug"); c.step(1.2); }, views: ["front", "head"] },
    { label: "hop-apex", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.hop(1); c.step(0.31); }, views: ["front", "head", "side"] },
    { label: "spin", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.spin(); c.step(0.55); }, views: ["front"] },
    { label: "sleep", run: async (c) => { await c.controls.setHeadset(true); c.step(2); c.sleep(); c.step(4); }, views: ["front", "head34"] },
    // the hair at the ends of its bounce, under the band and against the cups
    {
      label: "hair-up",
      run: async (c) => { await c.controls.setHeadset(true); c.setJiggle({ hold: Object.fromEntries(c.jiggle.map((p) => [p.name, [0, p.up]])) }); c.step(2); },
      views: ["head", "side", "behind", "above"],
    },
    {
      label: "hair-aside",
      run: async (c) => { await c.controls.setHeadset(true); c.setJiggle({ hold: Object.fromEntries(c.jiggle.map((p) => [p.name, [p.side, 0]])) }); c.step(2); },
      views: ["head", "side", "behind", "above"],
    },
  ],
};
