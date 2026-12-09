// The moving parts scripts/face-rig.mjs builds into the chibi's face: what they're called and where they sit,
// shared by the build scripts and the site (face.js, createChibi.js).

// the eyebrows' bones (scripts/extra-bones.mjs adds them under the head; expressions.js moves them): screen
// left, screen right
export const BROWS = ["browL", "browR"];

// morph targets, in the model's order
export const TARGETS = [
  "eyesBlink",   // the upper lids come down onto the lower ones, riding clear of the eyeballs
  "eyesSeal",    // the edge of a lid that is down, drawn in onto the lower lid (a correction to eyesBlink: see sealOf)
  "eyesHappy",   // both lids meet in an upward arch (^ ^)
  "jawOpen",     // the lower lip and chin drop, the inside of the mouth opens up
  "mouthRound",  // lips drawn in toward the middle and pushed forward ("oo")
  "mouthWide",   // corners pulled out and back ("ee")
  "mouthSmile",  // corners up and a little out, the cheeks with them: what turns an open mouth into a grin
  "teethShow",   // the upper teeth slide down from behind the lip
  "teethLower",  // the lower teeth slide up from behind theirs
];

// How much of eyesSeal goes with a given eyesBlink. A morph target moves each point in a straight line, and the
// straight line from a lid's open edge to where it seals against the lower lid cuts through the eyeball, which
// bulges between the two. So eyesBlink alone takes the lid down in front of the eye, a little proud of it,
// and the seal only comes in over the last of the way.
export const sealOf = (blink) => { const k = Math.min(1, Math.max(0, (blink - 0.6) / 0.4)); return k * k * (3 - 2 * k); };

// What a vertex belongs to: the first number of its _PART attribute. The other two say where it is in its
// part, each a byte: how far across (left to right), and how far in from the lips (roof and floor) or from
// the top of the gum to the biting edge (teeth).
export const PART = { skin: 0, roof: 1, floor: 2, teeth: 3, teethLow: 4 };
// The id is stored in a byte as (id + 1) * PART_STEP: never zero, because a model compressor stores an
// attribute that is mostly zeros as a short list of exceptions (a sparse accessor), which doesn't survive
// meshopt compression here.
export const PART_STEP = 50;

// --- the eyelids (sizes are fractions of the model's height) ---
// The skin is slit twice at each eye: just under the painted lash line (the upper lid's edge) and just above
// the bottom of the eye white (the lower lid's). Between the two is the eyeball, which stays put.
export const UP_INSET = 0.0015;    // the upper slit runs this far under the lash line, on the eyeball proper
export const LOW_INSET = 0.001;    // the lower slit runs this far above the bottom of the white, clear of the lid's ledge
export const SLIT_GAP = 0.002;     // the slits stop where they come this close to each other (the eye's corners)
export const CLOSE_OVER = 0.0012;  // a shut upper lid overlaps the lower one by this much
export const ARCH = 0.011;         // height of the happy arch above the line between the eye's corners
export const ARCH_UNDER = 0.001;   // there the upper lid overlaps the lower one by this much

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const poly = (c, u) => c[0] + u * (c[1] + u * (c[2] + u * (c[3] + u * c[4])));
// An eye's lines, from its landmarks (face-landmarks.json: `e` is eyes.L or eyes.R, `hw` is eyeHalfWidth).
// Heights are fractions of the bounding box; u is how far across the eye, (x - cx) / hw.
export function eyeShape(e, hw) {
  const [cx, cy] = e.center;
  // (the fits are followed a little past the painted eye's ends, to where the two lines actually meet: the
  // painted inner corner is blunt)
  const U = (x) => clamp((x - cx) / hw, -1.2, 1.2);
  const top = (u) => cy + poly(e.top, u);                                          // top of the painted lash line
  const upper = (u) => top(u) - clamp(poly(e.lash, u), 0.003, 0.009) - UP_INSET;   // the slit under it
  const lower = (u) => cy + poly(e.bottom, u) + LOW_INSET;                         // the slit above the lower lid
  // from the middle outward: where the slits stop, and where the two lines meet (the eye's corners)
  const reach = (dir, gap) => { let u = 0; while (Math.abs(u) < 1.2 && upper(u + 0.002 * dir) - lower(u + 0.002 * dir) > gap) u += 0.002 * dir; return u; };
  const uK1 = reach(-1, 0), uK2 = reach(1, 0), y1 = upper(uK1), y2 = upper(uK2);
  // the line the lids meet on when happy: an arch from corner to corner
  const arch = (u) => { const s = (u - uK1) / (uK2 - uK1); return y1 + (y2 - y1) * s + ARCH * (1 - (2 * s - 1) ** 2); };
  return { cx, cy, U, top, upper, lower, arch, uA: reach(-1, SLIT_GAP), uB: reach(1, SLIT_GAP), uK1, uK2, y1, y2 };
}

// --- the mouth (sizes are fractions of the model's height) ---
export const OPEN = 0.027;        // how far the lower lip drops at jawOpen 1
export const LIP_LIFT = 0.1;      // the upper lip rises by this share of that
export const ROUND_PART = 0.0035; // at mouthRound 1 each lip moves this far from the other
// The teeth: two rows of separate teeth, each row tucked behind its lip (the upper one above the lip's edge,
// the lower one below) until its target slides it out into the opening.
export const TOOTH = 0.015;       // the tallest upper tooth, gum line to biting edge (long enough to fill 4 tenths of a grin)
export const TOOTH_LOW = 0.009;   // the tallest lower tooth
export const TOOTH_GAP = 0.0012;  // a row fully out has its gum line this far behind its lip's edge
export const BITE_LINE = 0.0003;  // the dark line left between the two rows when they meet
export const TOOTH_UP = 0.004;    // at rest a row's biting edge sits this much further in still, clear of a lip that moves
// Each row, left to right: where one tooth ends and the next begins (in 254ths of the row's width: whole
// numbers, because that is how exactly a vertex can store its place across), and each tooth's height as a
// share of the tallest. Second premolar, first premolar, canine, lateral incisor, central incisor, and back.
export const TEETH = {
  upper: { edges: [0, 21, 45, 71, 96, 127, 158, 183, 209, 233, 254], tall: [0.86, 0.93, 0.98, 1, 1, 1, 1, 0.98, 0.93, 0.86], span: 0.84 },
  lower: { edges: [0, 32, 67, 98, 127, 156, 187, 222, 254], tall: [0.9, 0.98, 1, 1, 1, 1, 0.98, 0.9], span: 0.8 },
};
export const GUM = 75;            // of the way from the top of the gum (0) to the biting edge (255): where the gum line is

// How far a row of teeth comes out from behind its lip (its target's weight) to cover `share` of an opening
// `gap` high, measured from that lip's resting edge. `tall`: its longest tooth; `lipMoved`: how far its own
// lip has pulled away from it. A row comes no further than its gum line staying behind the lip allows.
function teethOut(share, gap, tall, lipMoved) {
  const reach = Math.max(0, Math.min(share * gap, tall - TOOTH_GAP - lipMoved - 0.0008));
  const k = clamp(share / 0.15, 0, 1);
  return k * k * (3 - 2 * k) * (TOOTH_GAP + TOOTH_UP + reach) / (tall + TOOTH_UP);
}
// For a mouth open by jawOpen at `jaw` alone: the shares of the opening at which the two rows meet (a smile
// full of teeth). The lower row comes as far up as it can, the upper one down to a hairline short of it.
export function teethMeeting(jaw) {
  const drop = jaw * OPEN, low = Math.min(TOOTH_LOW - TOOTH_GAP - 0.0008, drop / 2);
  return { upper: (drop - low - BITE_LINE) / drop, lower: 1 };
}
// The weights of teethShow and teethLower for a mouth with jawOpen at `jaw` and mouthRound at `round`, where
// the upper row should cover `upper` of the opening and the lower row `lower` of it. The upper row is fixed
// to the skull and the lower one to the jaw, so each lip's own movement (lifting as the jaw opens, parting
// when rounded) bares more of its row. The site and the build's checks both go through this.
export function teethWeights(jaw, round, upper, lower) {
  const drop = jaw * OPEN, lift = drop * LIP_LIFT + round * ROUND_PART, part = round * ROUND_PART;
  return [teethOut(upper, drop + part, TOOTH, lift), teethOut(lower, drop + lift, TOOTH_LOW, part)];
}
