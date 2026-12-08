// Blinking and talking for a face with no blendshapes or face bones: both are painted in the fragment
// shader over the texture, so they work at any mesh density and follow the head bone through skinning.
// (Sliding the texture itself for a jaw drop doesn't work here: the chin's UVs are split into islands.)

import L from "./face-landmarks.json";
import { addLooks } from "./looks.js";

// Face landmarks (face-landmarks.json) are fractions of the mesh's bind-pose bounding box, from its base
// positions (x: screen left->right, y: feet->top, z: back->front); vFace below is a fragment's position in them.
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));      // a GLSL float literal
const v2 = ([x, y]) => `vec2(${f(x)}, ${f(y)})`;
const v3 = (c) => `vec3(${c.map(f).join(", ")})`;
const arr5 = (c) => `float[5](${c.map(f).join(", ")})`;
const { eyes: { L: EL, R: ER }, mouth: M } = L;
const FACE_GLSL = `
  const vec2 EYE_L = ${v2(EL.center)};      // screen-left eye
  const vec2 EYE_R = ${v2(ER.center)};
  // painted eye outlines, measured by rendering the texture into these coordinates: each eye's x extent
  // (relative to its center) and quartic fits, in u = dx / EYE_HW, of the top edge of the upper lash line,
  // the bottom edge of the eye white, and the lash line's thickness. The lids rest exactly on these, so
  // they open onto the painted eye without a seam.
  const float EYE_HW = ${f(L.eyeHalfWidth)};
  const vec2 EYE_XR_L = ${v2(EL.xRange)}, EYE_XR_R = ${v2(ER.xRange)};
  const float TOP_L[5] = ${arr5(EL.top)};
  const float TOP_R[5] = ${arr5(ER.top)};
  const float BOT_L[5] = ${arr5(EL.bottom)};
  const float BOT_R[5] = ${arr5(ER.bottom)};
  const float LASH_L[5] = ${arr5(EL.lash)};
  const float LASH_R[5] = ${arr5(ER.lash)};
  float poly(float c[5], float u) { return c[0] + u * (c[1] + u * (c[2] + u * (c[3] + u * c[4]))); }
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
  const float MOUTH_HALF_W = ${f(M.halfWidth)};             // half-width of the opening (reaches the corners)
  const float MOUTH_DROP = ${f(M.drop)};                // opening height when fully open
  const float LIP_T = ${f(M.lipThickness)};                    // lower-lip thickness (painted lip spans ~0.610-0.618)
  // skin tone for the eyelids (linear), sampled from the texture just under the eyes
  const vec3 LID_COLOR = vec3(0.80, 0.40, 0.27);
  // lip tone (linear), sampled from the painted lower lip
  const vec3 LIP_COLOR = vec3(0.77, 0.30, 0.21);
  const vec3 TEETH_COLOR = vec3(0.82, 0.80, 0.76);             // off-white: pure white glares under the key light
  const vec3 MOUTH_DARK = vec3(0.05, 0.008, 0.012), MOUTH_DEEP = vec3(0.16, 0.025, 0.035);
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
  float mouthLine(float x) { float d = x - ${f(M.seam.x0)}; return MOUTH.y + ${f(M.seam.c1)} * d + ${f(M.seam.c2)} * d * d; }
  // opening height profile across the mouth: rounded ends, zero at +/- MOUTH_HALF_W; smaller k is fuller
  // (hw: the opening's half-width)
  float mouthProfile(float x, float k, float hw) { float u = (x - MOUTH.x) / hw; return pow(max(1.0 - u * u, 0.0), k); }
`;

export function addFace(material, faceU) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, faceU);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform vec3 uBMin; uniform vec3 uBMax;
        varying vec3 vFace; varying vec3 vFaceN;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFace = (position - uBMin) / (uBMax - uBMin);  // bind-pose coords, so skinning doesn't shift them
        vFaceN = normal;                                // bind-pose normal`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uMouth, uBlink, uHappy, uLid, uLips, uTeeth;
        uniform vec2 uGaze;
        uniform vec3 uBMin; uniform vec3 uBMax;
        varying vec3 vFace; varying vec3 vFaceN;
        ${FACE_GLSL}
        // The eyes, redrawn over the painted ones so the irises can move (uGaze: how far, in fractions of the
        // height, + right and up): the white, the iris with its pupil and catchlight, all clipped to the
        // opening between the lash line and the bottom of the white, as the painted iris is.
        // returns (the eye's coverage, a thin band of lash line just above it); the colour comes back in col
        vec2 eyeball(vec2 c, vec2 xr, float top[5], float bot[5], float lashT[5], vec2 irisAt, float aa, out vec3 col) {
          col = vec3(0.0);
          float dx = vFace.x - c.x, y = vFace.y;
          if (dx < xr.x - 0.004 || dx > xr.y + 0.004 || abs(y - c.y) > 0.03) return vec2(0.0);
          float uc = clamp(dx, xr.x, xr.y) / EYE_HW;
          float D = c.y + poly(bot, uc) - 0.0015;                                         // just into the white's soft lower fringe
          float B = c.y + poly(top, uc) - clamp(poly(lashT, uc), 0.003, 0.009);          // the lash line's lower edge
          float ends = smoothstep(xr.x - 0.002, xr.x + 0.002, dx) * (1.0 - smoothstep(xr.y - 0.002, xr.y + 0.002, dx));
          float open = smoothstep(D - aa, D + aa, y) * (1.0 - smoothstep(B - aa, B + aa, y)) * ends;
          // a sliver of lash line above the opening, in case the painted one starts a touch higher than the fit
          float lash = smoothstep(B - aa, B + aa, y) * (1.0 - smoothstep(B + 0.0015, B + 0.003, y)) * ends * step(D, B);
          vec2 asp = vec2((uBMax.x - uBMin.x) / (uBMax.y - uBMin.y), 1.0);              // the iris is round on the model
          vec2 q = (vFace.xy - c - irisAt) * asp - uGaze;
          float d = length(q) / IRIS_RADIUS, e = max(0.035, aa / IRIS_RADIUS);
          // the iris: a dark pupil, a ring that glows a little toward the bottom (light through the cornea),
          // darker again at its rim
          vec3 ring = IRIS_RING * (1.0 + 2.2 * smoothstep(0.1, -1.0, q.y / IRIS_RADIUS));
          vec3 iris = mix(IRIS_PUPIL, ring, smoothstep(PUPIL - 0.12, PUPIL + 0.12, d)) * (1.0 - 0.4 * smoothstep(0.8, 1.0, d));
          float onIris = 1.0 - smoothstep(1.0 - e, 1.0 + e, d);
          // the catchlight sits on the surface: it moves much less than the iris under it
          vec2 sq = (q + 0.3 * uGaze - SHINE_AT) * vec2(1.0, 1.12);
          float shine = (1.0 - smoothstep(SHINE_RADIUS - 1.5 * aa - 0.00015, SHINE_RADIUS + 1.5 * aa + 0.00015, length(sq))) * onIris;
          col = mix(mix(SCLERA, iris, onIris), SHINE_COLOR, shine);
          col *= mix(0.78, 1.0, smoothstep(0.0, 0.010, B - y));                           // the upper lid's shadow
          return vec2(open, lash);
        }
        // eyelids: the upper lid slides down from the top of the painted lash line, carrying a lash line of
        // the same thickness, and the lower lid rises from the bottom of the eye white; they meet at the close
        // line: a gentle downward curve for a blink, an upward arch for happy closed eyes (^ ^).
        // returns (lid coverage, lash-line coverage)
        vec2 eyelid(vec2 c, vec2 xr, float top[5], float bot[5], float lashT[5], float aa) {
          // happy: the lids shut first (uHappy 0 .. 0.35), then the closed line bends up into an arch
          // (0.35 .. 1), so on the way back the eyes stay shut until the arch has flattened out
          float arch = smoothstep(0.35, 1.0, uHappy);
          float shut = max(uBlink, smoothstep(0.0, 0.35, uHappy));   // keep in sync with eyesShut in createChibi.js
          float drop = max(shut, uLid);                               // the upper lid alone also follows a downward look
          float dx = vFace.x - c.x;
          if (drop < 0.01 || dx < xr.x - 0.008 || dx > xr.y + 0.008 || abs(vFace.y - c.y) > 0.03) return vec2(0.0);
          float u = dx / EYE_HW, y = vFace.y;
          float uc = clamp(dx, xr.x, xr.y) / EYE_HW;                     // the fits only hold over the eye
          float U = c.y + poly(top, uc), D = min(c.y + poly(bot, uc), U);
          // once the lids move, they also cover the painted lash's soft top edge, the eye white's bottom
          // fringe and the lash tips flicking out at the corners
          // (a lid that's only part-way down leaves the corners alone, and the painted lash tips there)
          float corner = smoothstep(0.3, 1.0, abs(u)), far = smoothstep(0.3, 0.7, drop);
          float Um = U + (0.0015 + 0.011 * corner * far) * smoothstep(0.0, 0.2, drop), Dm = D - (0.0025 + 0.003 * corner * far) * smoothstep(0.0, 0.2, shut);
          float closeY = mix(mix(U, D, 0.62), c.y + 0.026 * (0.85 * (1.0 - u * u) - 0.4), arch);
          float e = mix(U, closeY, drop);                                // upper lid edge: top of its lash line
          float f = mix(D, closeY, shut);                                // lower lid edge
          float ends = smoothstep(xr.x - mix(0.002, 0.008, far), xr.x - mix(-0.002, 0.004, far), dx)
                     * (1.0 - smoothstep(xr.y + mix(-0.002, 0.004, far), xr.y + mix(0.002, 0.008, far), dx));
          float lid = max(smoothstep(e - aa, e + aa, y) * (1.0 - smoothstep(Um - aa, Um + aa, y)),
                          smoothstep(Dm - aa, Dm + aa, y) * (1.0 - smoothstep(f - aa, f + aa, y)));
          // the lash line keeps the painted thickness as it comes down, thinning to the closed line (bold arches when happy)
          float th = mix(clamp(poly(lashT, uc), 0.003, 0.009), mix(0.0026, 0.0042, arch) * (1.0 - 0.6 * u * u), drop);
          float lash = smoothstep(e - th - aa, e - th + aa, y) * (1.0 - smoothstep(e - aa, e + aa, y));
          return vec2(lid, lash) * ends;
        }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        float faceAA = fwidth(vFace.y) * 1.2;   // outside branches: derivatives need uniform control flow
        float gate = frontGate(vFace.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, HAIR_COLOR, hairUnderside(vFace, normalize(vFaceN)));
        vec2 lidMask = vec2(0.0);
        float mouthIn = 0.0;
        if (gate > 0.0) {
          // (the mesh used to have slivers missing along the lash lines, which showed the inside of the head
          // once the lids were painted shut; scripts/fill-holes.mjs closes them in the model)
          vec3 eyeL, eyeR;
          vec2 eL = eyeball(EYE_L, EYE_XR_L, TOP_L, BOT_L, LASH_L, IRIS_L, faceAA, eyeL) * gate;
          vec2 eR = eyeball(EYE_R, EYE_XR_R, TOP_R, BOT_R, LASH_R, IRIS_R, faceAA, eyeR) * gate;
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, eyeL, eL.x), eyeR, eR.x);
          diffuseColor.rgb = mix(diffuseColor.rgb, LASH_COLOR, max(eL.y, eR.y));
          vec2 l = max(eyelid(EYE_L, EYE_XR_L, TOP_L, BOT_L, LASH_L, faceAA),
                       eyelid(EYE_R, EYE_XR_R, TOP_R, BOT_R, LASH_R, faceAA)) * gate;
          lidMask = l;
          diffuseColor.rgb = mix(diffuseColor.rgb, LID_COLOR, l.x);
          diffuseColor.rgb = mix(diffuseColor.rgb, LASH_COLOR, l.y);
          // mouth: the lips part at the seam; the cavity opens below it and the lower lip is redrawn
          // under the opening (covering the painted one), so it reads as the jaw dropping
          // a happy grin opens wider and fuller, with the top teeth showing
          // speech shapes it too (uLips): rounded lips make it narrower, fuller and open a little above the
          // seam as well ("oo"); spread lips make it wider and flatter ("ee")
          float rounded = max(-uLips, 0.0) * (1.0 - uHappy), spread = max(uLips, 0.0) * (1.0 - uHappy);
          float k = mix(0.6, 0.35, uHappy) - 0.25 * rounded + 0.2 * spread;
          float hw = MOUTH_HALF_W * (1.0 - 0.45 * rounded + 0.1 * spread);
          float shape = mouthProfile(vFace.x, k, hw);
          float jawH = max(uMouth, uHappy) * MOUTH_DROP * (1.0 + 0.9 * uHappy) * shape;
          float riseH = 0.6 * rounded * uMouth * MOUTH_DROP * shape;      // the upper lip's share of a rounded opening
          float below = mouthLine(vFace.x) - vFace.y;                  // > 0 under the seam
          if (jawH > 0.0) {
            float u = (vFace.x - MOUTH.x) / hw;
            // lower lip: redrawn under the opening; slimmer and closer to the skin tone in a grin
            float lipT = LIP_T * (0.5 + 0.5 * shape) * mix(1.0, 0.6, uHappy); // thinner toward the corners
            float lip = smoothstep(-faceAA, faceAA, below - jawH)
                      * (1.0 - smoothstep(lipT * 0.6, lipT + faceAA, below - jawH))
                      * smoothstep(0.0, 0.003, jawH) * gate;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(LIP_COLOR, LID_COLOR, 0.3 * uHappy), lip);
            float inside = smoothstep(-faceAA, faceAA, below + riseH) * smoothstep(-faceAA, faceAA, jawH - below)
                         * smoothstep(0.0, 0.0015, jawH) * gate;
            mouthIn = inside;
            float t = (below + riseH) / max(jawH + riseH, 1e-4);         // 0 at the top of the opening .. 1 at the lower lip
            vec3 cavity = mix(MOUTH_DARK, MOUTH_DEEP, t);
            // tongue: a rounded mound rising from the bottom, lit from above
            float tu = u / 0.6;
            float tongueTop = 1.0 - 0.45 * sqrt(max(1.0 - tu * tu, 0.0));
            float tongue = smoothstep(tongueTop - 0.08, tongueTop + 0.08, t) * step(abs(tu), 1.0);
            cavity = mix(cavity, mix(TONGUE_TOP, TONGUE_BASE, smoothstep(tongueTop, 1.0, t)), tongue);
            diffuseColor.rgb = mix(diffuseColor.rgb, cavity, inside);
            // upper teeth: tucked under the lip (shadowed at the top), rounded ends short of the corners,
            // and a faint split between the front two
            // (in speech they show for "s" and "ee", and come down onto the lower lip for "f": uTeeth)
            float teethH = (jawH + riseH) * max(0.36 * smoothstep(0.0, 0.5, uHappy), 0.8 * uTeeth) * sqrt(max(1.0 - pow(u / 0.78, 2.0), 0.0));
            float teeth = (1.0 - smoothstep(teethH - faceAA, teethH + faceAA, below + riseH)) * smoothstep(0.0, 0.0008, teethH) * inside;
            float tt = (below + riseH) / max(teethH, 1e-4);
            vec3 teethCol = TEETH_COLOR * mix(0.55, 1.0, smoothstep(0.0, 0.45, tt)) * mix(1.0, 0.85, smoothstep(0.75, 1.0, tt));
            teethCol *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, faceAA * 1.5, abs(vFace.x - MOUTH.x))) * step(0.2, tt);
            diffuseColor.rgb = mix(diffuseColor.rgb, teethCol, teeth);
          }
        }`)
      // shut lids are matte, so the sculpted eye rim under them doesn't glint
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 1.0, max(lidMask.x, mouthIn)); // the mouth too: no glints inside`)
      // drop the normal map on the face (see faceRegion) and under a closed lid, so the eye's sculpted
      // rim doesn't show through the skin
      .replace("#include <normal_fragment_maps>", `
        vec3 geoNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, geoNormal, max(faceRegion(vFace), lidMask.x)));
`);
    addLooks(shader); // how each material catches the light (looks.js)
  };
  material.needsUpdate = true;
}
