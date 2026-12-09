// The hands and shoulders up close, in the states that use them. Same format as baseline.mjs.
import { px } from "./baseline.mjs";

// the hand on the screen's right / left (the model's own left / right)
const R = "mixamorigLeftHand", L = "mixamorigRightHand";
const hand = (at, yaw) => ({ yaw, dist: 1.3, at, noTag: true });
const top = (yaw) => ({ yaw, dist: 2.6, y: 1.3, noTag: true }); // head and shoulders down to the waist

export default {
  size: [480, 600],
  views: {
    rFront: hand(R, 0), r34: hand(R, -0.6), rOut: hand(R, -1.25),  // rOut / lOut: the back of a hanging hand
    lFront: hand(L, 0), l34: hand(L, 0.6), lOut: hand(L, 1.25),
    top: top(0), topBack: top(Math.PI),
  },
  shots: [
    { label: "idle", run: (c) => { c.step(1); }, views: ["rFront", "rOut", "lFront", "lOut"] },
    { label: "thinking", run: (c) => { c.setLaptop(false); c.controls.think(); c.step(1.6); }, views: ["lFront", "l34", "top"] },   // (the hand at the chin: no laptop)
    { label: "wave", run: (c) => { c.wave(); c.step(0.95); }, views: ["rFront", "r34", "top"] },
    {
      label: "high-five",
      run: new Function("c", `const px = ${px}; c.view({ yaw: 0, dist: 5.2, y: 1.15 });
        const [x, y] = px(c, 0.62, 1.0, 0.35); if (!c.highFive(x, y)) throw new Error("high five out of reach");
        c.step(0.62);`),
      views: ["rFront", "rOut", "top"],
    },
    { label: "shrug", run: (c) => { c.gesture("shrug"); c.step(1.2); }, views: ["top", "topBack", "lFront", "rFront"] },
    { label: "open", run: (c) => { c.gesture("open"); c.step(1.2); }, views: ["top", "rFront"] },
    { label: "chest", run: (c) => { c.gesture("chest"); c.step(1.2); }, views: ["lFront", "l34"] },
    { label: "explain", run: (c) => { c.gesture("explainL"); c.step(1.2); }, views: ["lFront", "l34"] },
    { label: "sleep", run: (c) => { c.sleep(); c.step(4); }, views: ["rFront", "lFront"] },
    { label: "hop-apex", run: (c) => { c.hop(1); c.step(0.31); }, views: ["rFront", "top"] },
    // the laptop on one palm, the other hand on its keys
    { label: "laptop", run: (c) => { c.controls.think(); c.step(2.5); }, views: ["lFront", "rFront", "top"] },
  ],
};
