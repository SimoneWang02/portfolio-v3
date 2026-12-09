// The chibi's face. Its eyelids, lips and the inside of its mouth are real geometry, moved by morph targets
// (scripts/face-rig.mjs builds them, createChibi.js drives them). This shader paints what the texture can't:
// eyes whose irises move, the parts inside the mouth (which have no texture of their own), and the thin
// strips of painted eye that ride on the lids' edges.

import L from "./face-landmarks.json";
import { addLooks } from "./looks.js";
import { PART, PART_STEP, UP_INSET, LOW_INSET, CLOSE_OVER, ARCH, ARCH_UNDER, eyeShape, TEETH, GUM } from "./face-parts.js";

// Face landmarks (face-landmarks.json) are fractions of the mesh's bind-pose bounding box, from its base
// positions (x: screen left->right, y: feet->top, z: back->front); vFace below is a fragment's position in them.
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));      // a GLSL float literal
const v2 = ([x, y]) => `vec2(${f(x)}, ${f(y)})`;
const v3 = (c) => `vec3(${c.map(f).join(", ")})`;
const arr5 = (c) => `float[5](${c.map(f).join(", ")})`;
const { eyes: { L: EL, R: ER }, mouth: M } = L;
// each eye's corners, where its lid lines meet: (how far across the eye each is, the lines' height there)
const corners = (e) => { const k = eyeShape(e, L.eyeHalfWidth); return `vec4(${[k.uK1, k.uK2, k.y1, k.y2].map(f).join(", ")})`; };
// where each tooth of a row ends, across it (padded to the longer row's length)
const MOST_TEETH = Math.max(TEETH.upper.edges.length, TEETH.lower.edges.length);
const joins = ({ edges }) => `float[${MOST_TEETH}](${Array.from({ length: MOST_TEETH }, (_, i) => f(edges[Math.min(i, edges.length - 1)])).join(", ")})`;
const FACE_GLSL = `
  const vec2 EYE_L = ${v2(EL.center)};      // screen-left eye
  const vec2 EYE_R = ${v2(ER.center)};
  // painted eye outlines, measured by rendering the texture into these coordinates: each eye's x extent
  // (relative to its center) and quartic fits, in u = dx / EYE_HW, of the top edge of the upper lash line,
  // the bottom edge of the eye white, and the lash line's thickness. The lids are cut out along these.
  const float EYE_HW = ${f(L.eyeHalfWidth)};
  const vec2 EYE_XR_L = ${v2(EL.xRange)}, EYE_XR_R = ${v2(ER.xRange)};
  const float TOP_L[5] = ${arr5(EL.top)};
  const float TOP_R[5] = ${arr5(ER.top)};
  const float BOT_L[5] = ${arr5(EL.bottom)};
  const float BOT_R[5] = ${arr5(ER.bottom)};
  const float LASH_L[5] = ${arr5(EL.lash)};
  const float LASH_R[5] = ${arr5(ER.lash)};
  float poly(float c[5], float u) { return c[0] + u * (c[1] + u * (c[2] + u * (c[3] + u * c[4]))); }
  // the lids (face-parts.js): how far the slits sit inside the painted edges, how far a shut upper lid
  // overlaps the lower one, and the arch the lids meet on when happy, which spans each eye's corners
  const float UP_INSET = ${f(UP_INSET)}, LOW_INSET = ${f(LOW_INSET)}, CLOSE_OVER = ${f(CLOSE_OVER)};
  const float ARCH = ${f(ARCH)}, ARCH_UNDER = ${f(ARCH_UNDER)};
  const vec4 CORNERS_L = ${corners(EL)}, CORNERS_R = ${corners(ER)};
  // the painted irises (scripts/measure-eyes.mjs): where each one's center sits from its eye's center, their
  // radius (a fraction of the height), the pupil's share of it, the catchlight and the colours (linear).
  // The eyes are redrawn from these (see eyeball below), so the irises can move.
  const vec2 IRIS_L = ${v2(EL.iris)}, IRIS_R = ${v2(ER.iris)};
  const float IRIS_RADIUS = ${f(L.iris.radius)}, PUPIL = ${f(L.iris.pupil)};
  const vec2 SHINE_AT = ${v2(L.iris.shine.offset)};
  const float SHINE_RADIUS = ${f(L.iris.shine.radius)};
  const vec3 SCLERA = ${v3(L.iris.colors.sclera)}, IRIS_RING = ${v3(L.iris.colors.ring)};
  const vec3 IRIS_PUPIL = ${v3(L.iris.colors.pupil)}, SHINE_COLOR = ${v3(L.iris.colors.shine)};
  const vec3 LASH_COLOR = vec3(0.03, 0.02, 0.02);
  const vec2 MOUTH = ${v2(M.center)};       // seam corners at x 0.420 / 0.584; seam height at x = 0.5
  const float MOUTH_HALF_W = ${f(M.halfWidth)};             // half-width of the mouth (reaches the corners)
  // the skin's tone around the eyes (linear), and how rough it is painted there: measured from the textures.
  // A lid's skin is painted this once it stretches (the texture has a paler band along the lash line, and
  // shadows under the eye, which would smear).
  const vec3 LID_COLOR = vec3(0.80, 0.40, 0.25);
  const float SKIN_ROUGH = 0.45;
  // lip tone (linear), sampled from the painted lower lip
  const vec3 LIP_COLOR = vec3(0.77, 0.30, 0.21);
  const vec3 TEETH_COLOR = vec3(0.90, 0.89, 0.86);             // off-white: pure white glares under the key light
  const vec3 GUM_COLOR = vec3(0.62, 0.17, 0.19);
  // the teeth (face-parts.js): where each one ends across its row (of 254), and where the gum line is between
  // the top of the gum and the biting edge (of 255)
  const float TEETH_UP[${MOST_TEETH}] = ${joins(TEETH.upper)}, TEETH_LOW[${MOST_TEETH}] = ${joins(TEETH.lower)};
  const float GUM_LINE = ${f(GUM)};
  // for a place across a row of "count" teeth: how far across its own tooth it is (0 .. 1), and in "join"
  // how far from the nearest place two teeth meet
  float toothAt(float a, float ends[${MOST_TEETH}], int count, out float join) {
    float q = 0.0;
    join = 1e3;
    for (int k = 0; k < count; k++) {
      if (a >= ends[k] && a <= ends[k + 1]) q = (a - ends[k]) / (ends[k + 1] - ends[k]);
      if (k > 0) join = min(join, abs(a - ends[k]));
    }
    return q;
  }
  const vec3 MOUTH_DARK = vec3(0.13, 0.012, 0.025), MOUTH_DEEP = vec3(0.20, 0.03, 0.045);
  const vec3 TONGUE_TOP = vec3(0.62, 0.14, 0.16), TONGUE_BASE = vec3(0.36, 0.06, 0.08);
  // hair tone (linear). Tripo projected the texture from the front, so the hidden undersides of the
  // fringe (and the inner sides of the hair at the temples) got skin painted on them; those faces are
  // found by their bind-pose normal and repainted with this.
  const vec3 HAIR_COLOR = vec3(0.019, 0.015, 0.012);
  float hairUnderside(vec3 f, vec3 n) {
    float front = smoothstep(0.6137, 0.7175, f.z);
    // above the eyebrows, anything facing down or back toward the forehead is under a strand
    float fringe = max(smoothstep(-0.25, -0.5, n.y), smoothstep(-0.1, -0.35, n.z)) * smoothstep(0.76, 0.775, f.y);
    // beside the face, hair whose surface faces inward (toward the cheeks)
    float side = sign(f.x - 0.5);
    float temple = smoothstep(-0.3, -0.55, n.x * side) * smoothstep(0.19, 0.21, abs(f.x - 0.5)) * smoothstep(0.66, 0.68, f.y);
    return max(fringe, temple) * front;
  }
  float frontGate(float z) { return smoothstep(0.6345, 0.7383, z); }   // face surface is z > ~0.82
  // front of the head, chin to above the hairline. Tripo's normal map bakes a sharp bevel around every
  // painted feature there (brows, lash lines, hairline) that catches the light as a pale halo, so the
  // normal map is dropped in this region; the mesh itself carries the shape of the brows and fringe.
  float faceRegion(vec3 f) {
    return frontGate(f.z) * smoothstep(0.56, 0.60, f.y) * (1.0 - smoothstep(0.86, 0.90, f.y))
         * (1.0 - smoothstep(0.25, 0.29, abs(f.x - 0.5)));
  }
  // lip seam, least-squares fit to the darkest row of the painted smile (rms error 0.0004):
  // slightly tilted, lowest just right of center
  // (the lips are slit along this line)
  float mouthLine(float x) { float d = x - ${f(M.seam.x0)}; return MOUTH.y + ${f(M.seam.c1)} * d + ${f(M.seam.c2)} * d * d; }
`;

export function addFace(material, faceU) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, faceU);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform vec3 uBMin; uniform vec3 uBMax;
        varying vec3 vFace; varying vec3 vFaceN;
        #ifdef USE_FACE_PARTS
          attribute vec3 _part;   // which part a vertex belongs to, and where in it (face-parts.js)
          varying vec3 vPart;
        #endif`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFace = (position - uBMin) / (uBMax - uBMin);  // bind-pose coords, so neither skinning nor a morph target shifts them
        vFaceN = normal;                                // bind-pose normal
        #ifdef USE_FACE_PARTS
          vPart = _part;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uMouth, uBlink, uHappy;   // how far the jawOpen, eyesBlink and eyesHappy targets are applied
        uniform vec2 uGaze;
        uniform float uIris;
        uniform vec3 uBMin; uniform vec3 uBMax;
        varying vec3 vFace; varying vec3 vFaceN;
        #ifdef USE_FACE_PARTS
          varying vec3 vPart;
        #endif
        ${FACE_GLSL}
        // An eye. The eyeball is redrawn over the painted one so the iris can move (uGaze: how far, in
        // fractions of the height, + right and up): the white, the iris with its pupil and catchlight, clipped
        // to the opening between the lash line and the bottom of the white, as the painted iris is.
        // The lids are real: the skin is slit just inside that opening's top and bottom edges, and what is
        // outside the slits moves. So a thin strip of the opening rides on each lid's edge, and is painted as
        // part of the lid once it moves: lash line on the upper one, skin on the lower one.
        // returns (the eyeball's coverage, lash line, lid skin, the lash line of an upper lid that has moved);
        // the eyeball's colour comes back in col (texel: what the texture has here)
        vec4 eye(vec2 c, vec2 xr, float top[5], float bot[5], float lashT[5], vec2 irisAt, vec4 corners, float aa, vec3 texel, out vec3 col) {
          col = vec3(0.0);
          float dx = vFace.x - c.x, y = vFace.y;
          if (dx < xr.x - 0.012 || dx > xr.y + 0.012 || abs(y - c.y) > 0.045) return vec4(0.0);
          float uc = clamp(dx, xr.x, xr.y) / EYE_HW;
          float D = c.y + poly(bot, uc) - 0.0015;                                         // just into the white's soft lower fringe
          float B = c.y + poly(top, uc) - clamp(poly(lashT, uc), 0.003, 0.009);          // the lash line's lower edge
          float ends = smoothstep(xr.x - 0.002, xr.x + 0.002, dx) * (1.0 - smoothstep(xr.y - 0.002, xr.y + 0.002, dx));
          float open = smoothstep(D - aa, D + aa, y) * (1.0 - smoothstep(B - aa, B + aa, y)) * ends;
          // a sliver of lash line above the opening, in case the painted one starts a touch higher than the fit
          float lash = smoothstep(B - aa, B + aa, y) * (1.0 - smoothstep(B + 0.0015, B + 0.003, y)) * ends * step(D, B);

          // the slits (eyeShape in face-parts.js), and which side of them this fragment is on
          float us = clamp(dx / EYE_HW, -1.2, 1.2);
          float slitUp = c.y + poly(top, us) - clamp(poly(lashT, us), 0.003, 0.009) - UP_INSET;
          float slitLow = c.y + poly(bot, us) + LOW_INSET;
          float onUpper = step(slitUp, y), onLower = step(y, slitLow) * (1.0 - onUpper);
          float moved = smoothstep(0.0, 0.08, uBlink + uHappy), shut = smoothstep(0.6, 0.95, uBlink + uHappy);
          // The strip under the lash line goes down with the upper lid, as more lash line. Not at the eye's
          // two ends: the lid hardly moves there, and where the line turns steeply down round the outer
          // corner the strip would be a dark spike hanging from its end.
          float inward = smoothstep(xr.x + 0.003, xr.x + 0.010, dx) * (1.0 - smoothstep(xr.y - 0.010, xr.y - 0.003, dx));
          lash = min(1.0, lash + onUpper * (1.0 - smoothstep(B - aa, B + aa, y)) * inward * moved);
          // the strip along the bottom of the white is skin once the lower lid rises (happy) or the upper one
          // lands on it (a blink); so are the tips of the eye past the slits' ends, when the lids are shut
          float fringe = smoothstep(D - 0.004, D - 0.0015, y);
          float tips = 1.0 - smoothstep(0.002, 0.005, slitUp - slitLow);
          float wide = smoothstep(xr.x - 0.006, xr.x - 0.002, dx) * (1.0 - smoothstep(xr.y + 0.002, xr.y + 0.006, dx));
          float skin = fringe * (1.0 - onUpper) * max(onLower * max(smoothstep(0.0, 0.15, uHappy), shut), tips * shut) * wide;
          // and so is the skin that stretches behind each edge: above the lash line as the upper lid comes
          // down, under the eye as the lower lid rises (fading out to the painted skin where the stretch ends)
          float T = c.y + poly(top, us);
          float above = onUpper * smoothstep(T - 0.0005, T + 0.0015, y) * (1.0 - smoothstep(T + 0.006, T + 0.016, y)) * moved;
          float below = onLower * smoothstep(slitLow - 0.019, slitLow - 0.008, y) * smoothstep(0.0, 0.15, uHappy);
          float sides = smoothstep(xr.x - 0.012, xr.x - 0.002, dx) * (1.0 - smoothstep(xr.y + 0.002, xr.y + 0.012, dx));
          skin = max(skin, max(above, below) * sides);
          // and whatever white is still painted at the eye's two ends, when the lids are shut
          float atEnds = max(1.0 - smoothstep(xr.x + 0.004, xr.x + 0.012, dx), smoothstep(xr.y - 0.012, xr.y - 0.004, dx));
          skin = max(skin, atEnds * shut * smoothstep(0.4, 0.55, min(texel.r, min(texel.g, texel.b))) * wide);
          // (and the strip under the lash line there, which the lid takes with it: it is lid, not lash)
          skin = max(skin, onUpper * (1.0 - smoothstep(B - aa, B + aa, y)) * (1.0 - inward) * ends * moved);

          vec2 asp = vec2((uBMax.x - uBMin.x) / (uBMax.y - uBMin.y), 1.0);              // the iris is round on the model
          vec2 q = (vFace.xy - c - irisAt) * asp - uGaze;
          float d = length(q) / (IRIS_RADIUS * uIris), e = max(0.035, aa / (IRIS_RADIUS * uIris));
          // the iris: a dark pupil, a ring that glows a little toward the bottom (light through the cornea),
          // darker again at its rim
          vec3 ring = IRIS_RING * (1.0 + 2.2 * smoothstep(0.1, -1.0, q.y / IRIS_RADIUS));
          vec3 iris = mix(IRIS_PUPIL, ring, smoothstep(PUPIL - 0.12, PUPIL + 0.12, d)) * (1.0 - 0.4 * smoothstep(0.8, 1.0, d));
          float onIris = 1.0 - smoothstep(1.0 - e, 1.0 + e, d);
          // the catchlight sits on the surface: it moves much less than the iris under it
          vec2 sq = (q + 0.3 * uGaze - SHINE_AT) * vec2(1.0, 1.12);
          float shine = (1.0 - smoothstep(SHINE_RADIUS - 1.5 * aa - 0.00015, SHINE_RADIUS + 1.5 * aa + 0.00015, length(sq))) * onIris;
          col = mix(mix(SCLERA, iris, onIris), SHINE_COLOR, shine);
          // the upper lid's shadow, just under its edge wherever that is now (as the targets move it)
          float s = (us - corners.x) / (corners.y - corners.x);
          float archY = mix(corners.z, corners.w, s) + ARCH * (1.0 - (2.0 * s - 1.0) * (2.0 * s - 1.0));
          float edge = B + uBlink * (slitLow - CLOSE_OVER - slitUp) + uHappy * min(0.0, archY - ARCH_UNDER - slitUp);
          col *= mix(0.78, 1.0, smoothstep(0.0, 0.010, edge - y));
          return vec4(open, lash, skin, onUpper * moved * (1.0 - smoothstep(T, T + 0.002, y)));
        }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        float faceAA = fwidth(vFace.y) * 1.2;   // outside branches: derivatives need uniform control flow
        float gate = frontGate(vFace.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, HAIR_COLOR, hairUnderside(vFace, normalize(vFaceN)));
        vec2 lidMask = vec2(0.0);   // (painted as lid skin, the lash line of an upper lid that has moved)
        float mouthIn = 0.0;        // 1 inside the mouth
        float mouthRough = 1.0;     // nothing glints in there, but the wet tongue and the teeth
        float partId = 0.0;
        #ifdef USE_FACE_PARTS
          partId = floor(vPart.x * ${f(255 / PART_STEP)} + 0.5) - 1.0;
          vec2 partAA = fwidth(vPart.yz) * 255.0;   // a pixel's size across a part and along it, in bytes
        #endif
        if (partId > 0.5) {
          // the inside of the mouth has no texture: it is coloured by where a fragment is in its part
          #ifdef USE_FACE_PARTS
            float across = vPart.y * 2.0 - 1.0, depth = vPart.z;   // (the roof and floor: -1 .. 1 across, 0 .. 1 inward)
            vec3 c;
            if (partId < ${f(PART.roof + 0.5)}) {          // the roof: the back of the upper lip, darkening inward
              c = mix(MOUTH_DEEP, MOUTH_DARK, smoothstep(0.0, 0.5, depth));
            } else if (partId < ${f(PART.floor + 0.5)}) {   // the floor
              // the inside of the lower lip, falling away into the dark; behind it the tongue, a rounded
              // mound: it reaches the back of the mouth in the middle and less far toward the sides
              vec3 ground = mix(LIP_COLOR * 0.75, mix(MOUTH_DEEP, MOUTH_DARK, smoothstep(0.3, 0.7, depth)), smoothstep(0.08, 0.34, depth));
              float tu = across / 0.66;
              float reach = 0.36 + 0.64 * sqrt(max(1.0 - tu * tu, 0.0));
              float tongue = smoothstep(0.24, 0.36, depth) * (1.0 - smoothstep(reach - 0.08, reach, depth)) * step(abs(tu), 1.0);
              vec3 flesh = mix(TONGUE_BASE, TONGUE_TOP, smoothstep(0.0, 0.3, reach - depth) * smoothstep(0.3, 0.5, depth));   // darker round its rim, and down its front (what shows between two rows of teeth that meet)
              flesh *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.07, abs(across))) * smoothstep(0.4, 0.7, depth);   // the groove down its middle
              c = mix(ground, flesh, tongue);
              c *= mix(0.5, 1.0, smoothstep(0.0, 0.5, uMouth));   // a mouth barely open is dark inside
              mouthRough = mix(1.0, 0.62, tongue);
            } else {                                        // a row of teeth
              float a = vPart.y * 255.0, v = vPart.z * 255.0, join;
              float q = partId < ${f(PART.teeth + 0.5)} ? toothAt(a, TEETH_UP, ${TEETH.upper.edges.length - 1}, join) : toothAt(a, TEETH_LOW, ${TEETH.lower.edges.length - 1}, join);
              // the gum reaches further along between two teeth than over the middle of one
              float gumEnd = GUM_LINE * (1.0 - 0.3 * sin(PI * q));
              float gum = 1.0 - smoothstep(gumEnd - partAA.y, gumEnd + partAA.y, v);
              float crown = (v - GUM_LINE) / (255.0 - GUM_LINE);   // 0 at the gum line .. 1 at the biting edge
              // enamel: in the lip's shade near the gum, and a soft dark line where it meets the next tooth,
              // which fades toward the biting edge (there the two teeth's rounded corners part for real)
              vec3 enamel = TEETH_COLOR * mix(0.78, 1.0, smoothstep(0.05, 0.45, crown));
              float line = 1.0 - smoothstep(0.0, max(1.1, 1.2 * partAA.x), join);
              enamel *= 1.0 - mix(0.16, 0.07, saturate(crown)) * line;
              c = mix(enamel, GUM_COLOR * mix(0.75, 1.0, smoothstep(0.0, 0.8 * gumEnd, v)), gum);
              mouthRough = mix(0.22, 0.5, gum);
            }
            diffuseColor.rgb = c;
            mouthIn = 1.0;
          #endif
        } else if (gate > 0.0) {
          vec3 eyeL, eyeR;
          vec4 eL = eye(EYE_L, EYE_XR_L, TOP_L, BOT_L, LASH_L, IRIS_L, CORNERS_L, faceAA, diffuseColor.rgb, eyeL) * gate;
          vec4 eR = eye(EYE_R, EYE_XR_R, TOP_R, BOT_R, LASH_R, IRIS_R, CORNERS_R, faceAA, diffuseColor.rgb, eyeR) * gate;
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, eyeL, eL.x), eyeR, eR.x);
          lidMask = max(eL.zw, eR.zw);
          diffuseColor.rgb = mix(diffuseColor.rgb, LID_COLOR, lidMask.x);
          diffuseColor.rgb = mix(diffuseColor.rgb, LASH_COLOR, max(eL.y, eR.y));
          // The lips part along the painted smile, half of its dark line on each. Under the upper lip that
          // reads as shadow; along the top of the lower lip it is painted over as lip once the mouth opens.
          float under = mouthLine(vFace.x) - vFace.y;
          float lipEdge = step(0.0, under) * (1.0 - smoothstep(0.0012, 0.003, under))
                        * (1.0 - smoothstep(0.85, 1.0, abs(vFace.x - MOUTH.x) / MOUTH_HALF_W)) * smoothstep(0.0, 0.2, uMouth) * gate;
          diffuseColor.rgb = mix(diffuseColor.rgb, LIP_COLOR, lipEdge);
        }`)
      // a lid's painted skin is as rough as skin; its lash line, once it leaves the wet eye, is dull; inside the
      // mouth only the tongue and the teeth shine
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(mix(roughnessFactor, SKIN_ROUGH, lidMask.x), 0.75, lidMask.y), mouthRough, mouthIn);`)
      // drop the normal map on the face (see faceRegion)
      .replace("#include <normal_fragment_maps>", `
        vec3 geoNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, geoNormal, max(faceRegion(vFace), lidMask.x)));
`);
    addLooks(shader); // how each material catches the light (looks.js)
  };
  material.needsUpdate = true;
}
