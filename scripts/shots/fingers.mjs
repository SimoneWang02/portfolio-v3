// Every hand shape (HANDS in src/chibi/hands.js) on both hands, with the arms held straight out to the sides so
// the hands are clear of the body: seen from above (the back of the hand), from below (the palm) and from the
// front (edge-on, thumb side). Then all the fingers curling together, and fingers curled far from their
// neighbours (they share a little skin past the knuckles, which has to stretch cleanly).
const R = "mixamorigLeftHand", L = "mixamorigRightHand"; // the hand on the screen's right / left
const hand = (at, pitch) => ({ yaw: 0, dist: 0.8, at, pitch, noTag: true });
const T = { out: 1.5, fwd: 0.05, bend: 0.1 };
const shape = (v) => new Function("c", `c.setArm("left", ${JSON.stringify(T)}); c.setArm("right", ${JSON.stringify(T)});
  c.setFingers("left", ${JSON.stringify(v)}); c.setFingers("right", ${JSON.stringify(v)}); c.step(1.5);`);

const NAMES = ["relaxed", "offer", "open", "five", "flat", "chin", "fist", "point", "limp"];
const VIEWS = ["rBack", "rPalm", "rEdge", "lBack", "lPalm"];
export default {
  size: [360, 360],
  views: { rBack: hand(R, 1.25), rPalm: hand(R, -1.25), rEdge: hand(R, 0), lBack: hand(L, 1.25), lPalm: hand(L, -1.25) },
  shots: [
    ...NAMES.map((name) => ({ label: name, run: shape(name), views: VIEWS })),
    ...[0, 0.25, 0.5, 0.75, 1].map((k) => ({ label: `all-${k}`, run: shape({ thumb: k, index: k, middle: k, ring: k, pinky: k, opp: k * 0.7 }), views: VIEWS })),
    { label: "index-out", run: shape({ middle: 1, ring: 1, pinky: 1, thumb: 0.6, opp: 0.6 }), views: VIEWS },
    { label: "peace", run: shape({ ring: 1, pinky: 1, thumb: 0.6, opp: 0.6 }), views: VIEWS },
    { label: "middle-in", run: shape({ middle: 1 }), views: VIEWS },
    { label: "pinky-out", run: shape({ index: 1, middle: 1, ring: 1 }), views: VIEWS },
    ...[-1, 1].map((k) => ({ label: `spread${k}`, run: shape({ spread: k }), views: VIEWS })),
    ...[0.5, 1].map((k) => ({ label: `opp-${k}`, run: shape({ opp: k }), views: VIEWS })),
  ],
};
