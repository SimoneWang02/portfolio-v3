// How each of the chibi's materials catches the light. The model is one mesh with one flat-colour texture, so
// the shader works out what a fragment is made of from its painted colour and where it sits on the body (bind
// pose, as in face.js), and adds to three's standard shading:
//   - contact shading baked into the vertices (scripts/bake-ao.mjs): under the fringe and chin, in the hood
//   - hair: a band of highlight across the strands, which slides over the head as it turns
//   - cloth: a soft fuzz of light where the fabric turns away from the eye
//   - skin: warmth where light gives way to shadow
//   - eyes: wet and glossy
// Each has a strength (LOOKS below, 0 switches it off; window.__chibi.setLook() in dev). face.js applies this
// to the material, after its own edits (the code here uses its landmarks, and what it paints on the lids and
// inside the mouth).
import { ShaderChunk } from "three";

export const LOOKS = { ao: 1, hair: 1, sheen: 1, skin: 1, eyes: 1 };
export const lookUniforms = () => ({
  uAO: { value: LOOKS.ao }, uHairShine: { value: LOOKS.hair }, uSheen: { value: LOOKS.sheen },
  uSkinWarm: { value: LOOKS.skin }, uEyeGloss: { value: LOOKS.eyes },
  uLookDebug: { value: 0 },  // dev: 1 materials, 2 contact shading, 3 hair band, 4 strand direction, 5 painted colour, 6 surface direction
});
export const LOOK_UNIFORM = { ao: "uAO", hair: "uHairShine", sheen: "uSheen", skin: "uSkinWarm", eyes: "uEyeGloss", debug: "uLookDebug" };

const VERTEX_PARS = `
  varying vec3 vHairT;
  #ifdef USE_BAKED_AO
    attribute float _ao;
    varying float vAO;
  #endif
  // where the hair's strands fan out from: the whorl at the back of the crown (fractions of the bounding box)
  const vec3 HAIR_CROWN = vec3(0.5, 0.99, 0.36);
`;
// strands run away from the crown along the surface; carried through the skeleton like the normal
const VERTEX_NORMAL = `
  vec3 hairT = position - (uBMin + HAIR_CROWN * (uBMax - uBMin));
  hairT -= normal * dot(hairT, normal);
  #ifdef USE_SKINNING
    hairT = (skinMatrix * vec4(hairT, 0.0)).xyz;
  #endif
  vHairT = normalMatrix * hairT;
  #ifdef USE_BAKED_AO
    vAO = _ao;
  #endif
`;

const FRAGMENT_PARS = `
  uniform float uAO, uHairShine, uSheen, uSkinWarm, uEyeGloss;
  uniform int uLookDebug;
  varying vec3 vHairT;
  #ifdef USE_BAKED_AO
    varying float vAO;
  #endif
  float keyShadow = 1.0;     // how much of the key light reaches this fragment (set in the light loop)
  // what this fragment is made of (0 .. 1 each), and its painted colour before the face is drawn over it
  float rSkin = 0.0, rHair = 0.0, rCloth = 0.0, rShoe = 0.0, rEye = 0.0;
  vec3 lookTexel = vec3(0.0), lookDebug = vec3(0.0);
  float band(float v, float lo, float hi, float e) { return smoothstep(lo - e, lo + e, v) * (1.0 - smoothstep(hi - e, hi + e, v)); }
  // inside a painted eye: between the bottom of the white and the top of the lash line (face.js's fits)
  float eyeOpening(vec2 c, vec2 xr, float top[5], float bot[5], float aa) {
    float dx = vFace.x - c.x;
    if (dx < xr.x || dx > xr.y) return 0.0;
    float u = dx / EYE_HW, y = vFace.y - c.y;
    // (fading in above the lower lid's rim, which would catch the light as a white hairline)
    return smoothstep(0.002, 0.006 + aa, y - poly(bot, u)) * (1.0 - smoothstep(-aa, aa, y - poly(top, u)));
  }
  const vec3 HAIR_SHINE = vec3(0.060, 0.045, 0.035); // a warm brown, a few times brighter than the near-black hair
  const float HAIR_SHIFT = 0.25;                     // slides the band toward the crown (+) or the tips (-)
  const float HAIR_POWER = 70.0;                     // higher: a thinner band
  const vec3 SKIN_GLOW = vec3(1.0, 0.28, 0.14);      // light that has passed through skin
  const float LID_AO = 0.96;                         // contact shading on a lid that has moved
`;
// after the texture is read, before face.js paints the eyes and the inside of the mouth over it
const FRAGMENT_REGIONS = `
  lookTexel = diffuseColor.rgb;
  {
    float lum = dot(lookTexel, vec3(0.2126, 0.7152, 0.0722));
    float dark = 1.0 - smoothstep(0.04, 0.09, lum);
    float head = smoothstep(0.592, 0.600, vFace.y);    // the hair ends and the hood begins here
    float ax = abs(vFace.x - 0.5), fg = frontGate(vFace.z);
    // skin is the only strongly red-over-green paint; below the neck it's only on the hands (out at the
    // ends of the arms in the bind pose), which keeps a few reddish spots on the trousers out
    rSkin = smoothstep(0.22, 0.36, (lookTexel.r - lookTexel.g) / max(lookTexel.r, 1e-3)) * smoothstep(0.06, 0.14, lum)
          * max(step(0.47, vFace.y), step(0.26, ax));
    // dark paint on the head is hair, except the face's features: eyes, nostrils and mouth, and the brows
    float lowerFace = (1.0 - smoothstep(0.748, 0.756, vFace.y)) * fg * (1.0 - smoothstep(0.20, 0.23, ax));
    float brows = band(vFace.y, 0.744, 0.796, 0.004) * fg * (1.0 - smoothstep(0.925, 0.94, vFace.z))
                * max(band(vFace.x, 0.296, 0.456, 0.006), band(vFace.x, 0.535, 0.702, 0.006));
    float under = hairUnderside(vFace, normalize(vFaceN));  // skin-painted undersides that face.js repaints as hair
    rHair = max(dark * head * (1.0 - lowerFace), under) * (1.0 - brows);   // (the brows' undersides count as "under" too)
    rSkin *= 1.0 - under;
    rShoe = 1.0 - smoothstep(0.04, 0.05, vFace.y);
    rCloth = (1.0 - head) * (1.0 - rSkin) * (1.0 - rShoe);
    float aa = fwidth(vFace.y) * 1.2;
    rEye = max(eyeOpening(EYE_L, EYE_XR_L, TOP_L, BOT_L, aa), eyeOpening(EYE_R, EYE_XR_R, TOP_R, BOT_R, aa)) * fg;
  }
`;
// (face.js has painted by now: a lid's edge is skin, a lid that has moved isn't wet like the eye it came from,
// and the inside of the mouth is none of these materials)
const FRAGMENT_ROUGHNESS = `
  rEye *= (1.0 - max(lidMask.x, lidMask.y)) * (1.0 - mouthIn);
  rSkin = max(rSkin, lidMask.x) * (1.0 - mouthIn);
  rHair *= 1.0 - mouthIn; rCloth *= 1.0 - mouthIn;
  roughnessFactor = mix(roughnessFactor, 0.16, saturate(rEye * uEyeGloss));
`;
const FRAGMENT_SPECULAR = `
  material.specularColor = mix(material.specularColor, vec3(0.14), saturate(rEye * uEyeGloss));   // wetter than skin
`;
// after three's lights: `reflectedLight` holds what they gave
const FRAGMENT_LIGHT = `
  {
    vec3 keyL = vec3(0.0, 1.0, 0.0), keyC = vec3(0.0);
    #if NUM_DIR_LIGHTS > 0
      keyL = directionalLights[ 0 ].direction; keyC = directionalLights[ 0 ].color;  // the key light: the one that casts shadows comes first
    #endif
    vec3 N = geometryNormal, V = geometryViewDir;
    float ndl = dot(N, keyL), nv = saturate(dot(N, V));

    // contact shading. Skin keeps its warmth in the shade instead of going grey. Direct light is dimmed too,
    // by less: the shadow map is too coarse to find these crevices. A lid that has moved leaves the shade it
    // was baked with behind (the lash line's sits in a groove at rest): it is as open as the skin around the eye.
    float ao = 1.0;
    #ifdef USE_BAKED_AO
      ao = mix(1.0, mix(vAO, LID_AO, max(lidMask.x, lidMask.y)), uAO);
    #endif
    vec3 aoC = mix(vec3(ao), pow(vec3(ao), vec3(0.86, 1.0, 1.1)), rSkin);
    reflectedLight.indirectDiffuse *= aoC;
    reflectedLight.indirectSpecular *= ao;
    reflectedLight.directDiffuse *= mix(vec3(1.0), aoC, 0.55);
    reflectedLight.directSpecular *= ao;

    // hair: strands shine where they lie square to the half-way direction between light and eye, which
    // makes a band across them
    vec3 T = normalize(vHairT - N * dot(vHairT, N) + N * HAIR_SHIFT * length(vHairT));
    float th = dot(T, normalize(keyL + V));
    float shine = pow(max(1.0 - th * th, 0.0), HAIR_POWER) * smoothstep(-0.1, 0.4, ndl) * keyShadow * ao;
    reflectedLight.directSpecular += rHair * uHairShine * HAIR_SHINE * keyC * shine;

    // cloth: fibres standing off the surface catch light at grazing angles
    float fuzz = pow(1.0 - nv, 2.5);
    vec3 arriving = irradiance + iblIrradiance + keyC * saturate(ndl * 0.6 + 0.4) * mix(0.35, 1.0, keyShadow);
    reflectedLight.directDiffuse += rCloth * uSheen * fuzz * (0.06 + 0.9 * lookTexel) * arriving * ao * RECIPROCAL_PI;

    // skin: light bleeds through it, reddening the turn from light to shade and the edges of cast shadows
    float turn = smoothstep(-0.3, 0.0, ndl) * (1.0 - smoothstep(0.0, 0.3, ndl));
    float edge = 4.0 * keyShadow * (1.0 - keyShadow) * saturate(ndl * 2.0);
    reflectedLight.directDiffuse += rSkin * uSkinWarm * material.diffuseColor * SKIN_GLOW * keyC * (0.14 * turn + 0.3 * edge) * RECIPROCAL_PI;

    if (uLookDebug == 1) lookDebug = vec3(rSkin + rEye, rHair + rEye + 0.5 * rShoe, rCloth + 0.5 * rShoe);
    else if (uLookDebug == 2) lookDebug = vec3(ao);
    else if (uLookDebug == 3) lookDebug = vec3(shine) * (0.2 + rHair);
    else if (uLookDebug == 4) lookDebug = T * 0.5 + 0.5;
    else if (uLookDebug == 5) lookDebug = sqrt(material.diffuseColor);
    else if (uLookDebug == 6) lookDebug = N * 0.5 + 0.5;
  }
`;

// the directional lights' loop, changed to keep the first light's shadow
const SHADOW_LINE = /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]+);/;
// (inside the mouth the shadow map is no use: far too coarse for a gap that small; face.js shades it instead)
const LIGHTS = ShaderChunk.lights_fragment_begin.replace(SHADOW_LINE, "keyShadow = mix($1, 1.0, mouthIn); directLight.color *= keyShadow;");
if (import.meta.env?.DEV && LIGHTS === ShaderChunk.lights_fragment_begin) console.warn("looks.js: three's light loop has changed; shadow edges on skin and hair are off");

// `shader`: as handed to material.onBeforeCompile, after face.js's edits
export function addLooks(shader) {
  shader.vertexShader = shader.vertexShader
    .replace("void main() {", `${VERTEX_PARS}\nvoid main() {`)
    .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>\n${VERTEX_NORMAL}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("void main() {", `${FRAGMENT_PARS}\nvoid main() {`)
    .replace("#include <map_fragment>", `#include <map_fragment>\n${FRAGMENT_REGIONS}`)
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${FRAGMENT_ROUGHNESS}`)
    .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>\n${FRAGMENT_SPECULAR}`)
    .replace("#include <lights_fragment_begin>", LIGHTS)
    .replace("#include <aomap_fragment>", `#include <aomap_fragment>\n${FRAGMENT_LIGHT}`)
    .replace("#include <dithering_fragment>", `#include <dithering_fragment>\n  if (uLookDebug > 0) gl_FragColor = vec4(lookDebug, 1.0);`);
}
