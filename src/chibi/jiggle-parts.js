// The parts of the chibi that bounce after it: the hair, in four lobes, the back of the hood, and the two
// drawstrings. Each is a
// bone that scripts/extra-bones.mjs adds to the model, with the skin weights that hang the part from it, and
// that src/chibi/jiggle.js swings on a spring every frame, once the pose is set. Shared by the two.
//
// Each lobe of hair turns about the middle of the head, so it slides over the skull like a loose cap and
// never sinks into it; the hood turns about the base of the neck; a drawstring about its top.
//  parent: the Mixamo bone it hangs from
//  freq (Hz), zeta: the spring (zeta 1 doesn't overshoot, 0.3 wobbles)
//  follow: the share of its parent's movement the part goes along with at once; the rest it catches up with
//          on the spring (0: it lags every movement, 1: rigid)
//  up, down, side: how far it may swing from rest (rad). Down is kept short: the fringe stays off the brows,
//          the side locks off the jaw, the back off the hood.
export const JIGGLE = [
  { name: "hairFront", parent: "Head", freq: 3.4, zeta: 0.3, follow: 0.6, up: 0.11, down: 0.035, side: 0.09 },
  { name: "hairL", parent: "Head", freq: 3.0, zeta: 0.3, follow: 0.6, up: 0.11, down: 0.035, side: 0.09 },
  { name: "hairR", parent: "Head", freq: 3.1, zeta: 0.3, follow: 0.6, up: 0.11, down: 0.035, side: 0.09 },
  { name: "hairBack", parent: "Head", freq: 2.7, zeta: 0.32, follow: 0.6, up: 0.11, down: 0.03, side: 0.09 },
  { name: "hood", parent: "Spine2", freq: 3.6, zeta: 0.35, follow: 0.6, up: 0.1, down: 0.06, side: 0.1 },
  // (a drawstring hangs: its "up" swings it out from the chest, "down" in against it, which it lies on already)
  { name: "stringL", parent: "Spine2", freq: 2.2, zeta: 0.25, follow: 0.4, up: 0.35, down: 0.02, side: 0.3 },
  { name: "stringR", parent: "Spine2", freq: 2.3, zeta: 0.25, follow: 0.4, up: 0.35, down: 0.02, side: 0.3 },
];
