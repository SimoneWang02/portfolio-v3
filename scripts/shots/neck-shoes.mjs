// The neck (scripts/blender/sculpt.py reshapes it) and the shoes up close, and at site size.
// Same format as baseline.mjs.
const neck = (yaw) => ({ yaw, dist: 1.3, y: 1.12, noTag: true });
const shoes = (yaw) => ({ yaw, dist: 1.4, y: 0.15, noTag: true });

export default {
  size: [480, 600],
  views: {
    front: { yaw: 0, dist: 5.2, y: 1.15, noTag: true }, side: { yaw: 1.5, dist: 5.2, y: 1.15, noTag: true },
    neck: neck(0), neck34: neck(0.7), neckSide: neck(1.5), neckBack: neck(2.8),
    shoes: shoes(0), shoes34: shoes(0.7), shoesSide: shoes(1.5), shoesBack: shoes(2.8),
  },
  shots: [
    { label: "idle", run: (c) => { c.step(1); }, views: ["front", "side", "neck", "neck34", "neckSide", "neckBack", "shoes", "shoes34", "shoesSide", "shoesBack"] },
    { label: "look-up", run: (c) => { c.setPointer(0.6, 1); c.step(1.5); }, views: ["neck", "neck34"] },
  ],
};
