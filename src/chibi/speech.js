// Lip sync from text: the reply is "said" letter by letter at a speaking pace, and each letter gives the
// mouth a shape. Punctuation holds it shut for a beat; markdown symbols are skipped over.

// A mouth shape:
//   open:  how far the jaw drops (0 closed .. 1 wide open)
//   lips:  -1 rounded and narrow ("oo") .. 0 relaxed .. +1 spread wide ("ee")
//   teeth: how much the upper teeth show (0 .. 1; at 1 they rest on the lower lip, as for "f")
const V = (open, lips = 0, teeth = 0) => ({ open, lips, teeth });
const SHAPES = {
  a: V(1, 0.15), e: V(0.6, 0.55, 0.3), i: V(0.4, 0.9, 0.55), y: V(0.4, 0.8, 0.5),
  o: V(0.85, -0.75), u: V(0.45, -1), w: V(0.35, -1), q: V(0.4, -0.8), r: V(0.35, -0.45),
  f: V(0.22, 0.1, 1), v: V(0.22, 0.1, 1),
  m: V(0), b: V(0), p: V(0),
  s: V(0.22, 0.5, 0.85), z: V(0.22, 0.5, 0.85), c: V(0.25, 0.4, 0.7), x: V(0.25, 0.4, 0.7), j: V(0.3, -0.4, 0.6),
  t: V(0.3, 0.3, 0.5), d: V(0.3, 0.3, 0.5), n: V(0.3, 0.2, 0.3), l: V(0.4, 0.2, 0.2),
  h: V(0.5), g: V(0.4, 0, 0.1), k: V(0.4, 0.1, 0.1),
};
// two letters said as one sound
const PAIRS = {
  sh: V(0.3, -0.6, 0.6), ch: V(0.3, -0.6, 0.6), th: V(0.3, 0.2, 0.7), ph: V(0.22, 0.1, 1),
  oo: V(0.4, -1), ou: V(0.5, -0.9), ow: V(0.5, -0.9), ee: V(0.4, 0.9, 0.55), ea: V(0.45, 0.8, 0.5),
};
const OTHER = V(0.3, 0.1, 0.2), DIGIT = V(0.55, 0.2, 0.2), SHUT = V(0.05);
const letter = (ch) => (ch ? ch.normalize("NFD")[0].toLowerCase() : ""); // à -> a

// the mouth shape for a character, given the one after it
export function visemeFor(ch, next) {
  const c = letter(ch);
  return PAIRS[c + letter(next)] ?? SHAPES[c] ?? (/[a-z]/.test(c) ? OTHER : /[0-9]/.test(c) ? DIGIT : SHUT);
}

// how many letters' worth of time a character takes to say
export function durationOf(ch) {
  if (/[.!?\n]/.test(ch)) return 5;
  if (/[,;:]/.test(ch)) return 2.5;
  if (/[*#_`>~|[\]()]/.test(ch)) return 0.2;
  return 1;
}

// speaking pace in letters per second: catches up when the reply streams in faster than it's said
export const paceFor = (backlog) => Math.min(45, Math.max(14, 14 + (backlog - 30) * 0.3));

// words that refer to the speaker, for a hand-on-chest gesture
export const isSelfWord = (word) => /^(i|i'm|i've|i'd|i'll|me|my|mine|myself)$/i.test(word);
