# Improving the chibi's graphics and animation

The plan and where it stands, as a handoff. The goal is smoother animation and a better-looking chibi, using Blender (driven headless by committed scripts) alongside the code. Four areas: a more expressive face, posed hands and shoulders, hair and hood that bounce, and a cleaner, lighter model. Baked clips are allowed: a Mixamo dance or celebrate, emotes keyed by script in Blender (stretch-and-yawn, celebrate), and a laptop the chibi types on while thinking.

How the work is split: mesh edits are Node build steps (`scripts/*.mjs`, GLB in, GLB out); Blender does the motion, the laptop prop, the FBX for Mixamo and preview renders. Each phase ends with a screenshot grid to review before the next one starts.

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Tooling and safety net | **Done (2026-12-04)** |
| 1 | Smoother frames, sharper textures, fingers and shoulders | Next |
| 2 | Eyes that move (gaze), mouth shapes per sound (visemes) | To do |
| 3 | Model fixes, a lite model for phones, per-material looks | To do |
| 4 | Hair and hood bounce | To do |
| 5 | Brows and facial expressions | To do |
| 6 | Blender clips and the laptop | To do; needs the Mixamo clips below |
| 7 | Update the site copy that describes the chibi | To do |

Nothing on the site looks or moves differently yet. Phase 0 only added tools and refactors, and screenshot diffs show the refactors render the same as before.

## To do by hand: Mixamo clips (needed for Phase 6 only)

1. Make the FBX: `node scripts/blender/run.mjs scripts/blender/smoke.py` writes `.cache/blender/chibi-for-mixamo.fbx` (about 7.7 MB, textures embedded).
2. On mixamo.com, **Upload Character** and pick that file. It should recognize the existing `mixamorig` skeleton. If it asks for markers instead, the FBX needs another look.
3. Pick 1-2 clips: a short, bouncy dance, and a celebrate (for example "Victory" or "Cheering"). Raise the **Character Arm-Space** slider until the hands stop passing through the big head.
4. Download as FBX Binary, **Without Skin**, 60 fps, keyframe reduction none.
5. Put the files in `models-src/mixamo/`. It's gitignored: Mixamo's terms cover using the motion in a project, not sharing the raw files, and this repo is public.

## Tools from Phase 0

Setup on a new machine:

- Chromium for the screenshots: `npx playwright-core install chromium-headless-shell` (or point `$CHROMIUM` at one).
- Blender: unpack a Linux build from blender.org into `~/opt/` (5.2.5 is at `~/opt/blender-5.2.5-linux-x64`), or set `$BLENDER`. No install or sudo needed.

### Screenshot tests: `npm run shots -- <list> [--baseline] [--tag name] [--only a,b]`

- Plays scripted poses on `chibi-lab.html` in headless Chromium with software GL (SwiftShader), so the pixels don't depend on the GPU.
- `scripts/shots/baseline.mjs` has 15 states (idle, blink, happy, mouth open, talking, thinking, wave, high five, hop crouch and apex, spin, sleep, explain, shrug, chest), each from 2-3 views: 34 shots, about 55 s.
- Output: `.cache/shots/<list>/<tag>/grid.png`, plus `diff.png` and `report.json` against `.cache/shots/<list>/baseline/`. A pixel counts as changed past 2/255.
- Repeat runs are byte-identical. Any diff is a real change.
- `.cache` isn't committed. On a new machine, make the baseline from the commit you want to compare against: `npm run shots -- baseline --baseline`.

### Model build: `npm run optimize-model`

- `scripts/build-model.mjs` runs the stages (eye morph, then cuff weights) into `.cache/model/`, compresses with gltf-transform (meshopt, WebP textures) into `public/chibi-rigged.glb`, then runs `scripts/verify-model.mjs`.
- verify-model checks the bounding box against the source, the joints (names, order, count), skin weights summing to 1, the morph names, and the budget (1.35 MB, 95k triangles). Today: 1.22 MB, 91,155 triangles, 65 joints.
- It rebuilds the committed GLB byte for byte. `sharp` is pinned to exactly 0.35.5 because a newer one encodes the WebP textures differently.

### Clip check: `npm run clip-proof`

- `scripts/blender/clip_proof.py` keys a 3-pose test animation on every bone in Blender and records where each bone ends up. The lab plays the exported clip on the real site model through `src/chibi/clips.js`.
- It's played twice: as exported, and with every bone's local axes turned at random (rest pose, offsets and keys rewritten so the motion is the same), like a Mixamo skeleton would arrive.
- Both land within 3e-7 of the skeleton's height of where Blender put each bone. The limit is 1e-4.

### Blender scripts: `node scripts/blender/run.mjs <script.py> [args]`

- `common.py`: import the chibi, axis conversion (glTF is Y-up, Blender Z-up), preview camera and lights, rendering.
- `smoke.py`: checks Blender reads the rest pose exactly (worst joint 3.7e-7 of the height off), renders `.cache/blender/smoke-front.png`, exports the Mixamo FBX.
- `clip_proof.py`: see above.

### The lab page: `chibi-lab.html`

- Dev only (`npm run dev`, then `/chibi-lab.html`; add `?live` to run in real time with the entrance).
- `createChibi(el, { lab: true })` stops time until a script moves it. `window.__chibi` drives it:
  - `seed(n)` and `auto(false)` (no blinks, fidgets or dozing off on their own)
  - `skipEntrance()`, `step(seconds, fps)`, `pause(on)`
  - `view({ yaw, dist, y, noTag })`: turntable and camera
  - `setPointer`, `probe`, `state`, `capture`, `testClip(url, times)`
- `scripts/lab.mjs` starts Vite and Chromium for the scripts.

## Things worth knowing

**Determinism traps found while building the tests**

- Google's font CDN serves two builds of Fredoka at random, with slightly different letter spacing ("Simone Wang" measures 925.25 px in one and 925.56 in the other). That moved the name tag's letters a third of a pixel between runs. The lab now keeps the first copy it downloads in `.cache/lab-fonts/`. Deleting that folder may fetch the other build: retake the baseline afterwards.
- Headless Chrome sometimes sends the page a fake mouse move at the top-left corner, which turned the chibi's head mid-shot. The lab ignores real mouse input; scripts aim the gaze with `setPointer`. On the site it still follows the pointer.
- Headless software rendering runs at about 24 fps, and each frame's step is capped at 50 ms (as on the site), so in `?live` the entrance plays slower than real time. That's expected.

**Face shader**

- The face shader works in the mesh's bind-pose bounding box. That box is now computed from the base positions only: three's `computeBoundingBox()` also stretches it over every morph target, so adding a brow morph would have shifted every face landmark. The face's z thresholds were remapped to the new box (`z_new = 1.037803 * z_old - 0.008953`, taken from the shipped GLB), so it renders the same.
- Face landmarks (eye centers, mouth) live in `src/chibi/face-landmarks.json`, shared by `face.js` and the Node scripts.
- `vFace` is taken before morphs are applied, so the lids, mouth and (later) eye decal stay on the painted texture while morphs move the mesh under them, as a UV would.

**Clips (`src/chibi/clips.js`)**

- Each key is turned into a rotation away from the rest pose in the model's frame, then applied to the site's skeleton. The axes of the skeleton the clip was made on don't matter:
  - delta = `p_c · q · r_c⁻¹ · p_c⁻¹` (q: the clip's key, r_c: that bone's rest in the clip, p_c: its parent's rest orientation)
  - local on the chibi = `p_m⁻¹ · delta · p_m · r_m`
  - This is the same convention as `poseBone()` in `createChibi.js`.
- three's `AnimationMixer` isn't used: when blending, it mixes against the value bones held when it first bound to them, not the live procedural pose of this frame.

**Blender under WSL**

- EEVEE segfaults headless (EGL_BAD_MATCH) unless forced onto software GL (`GALLIUM_DRIVER=llvmpipe LIBGL_ALWAYS_SOFTWARE=1`). Previews use Cycles on the CPU (under a second at 300×400).
- `run.mjs` sets `PYTHONUNBUFFERED=1`, else output is lost when Blender crashes.
- Import with `disable_bone_shape=True`, else the importer adds a second mesh to draw bones with.
- The importer's `bone_heuristic` changes only how Blender displays bones. The exporter writes the original rest rotations back, so it can't be used to test other bone axes (`clip-proof.mjs` rewrites the axes itself instead).

**npm**

- npm 10.9 drops the `libc` fields from `package-lock.json` when it rewrites it. They were restored by hand. Check the lockfile diff after installing anything.

## What the baseline shows (what the next phases fix)

- Fingers are straight in every pose, including the wave, high five and shrug (Phase 1).
- The pupils always look straight ahead, even while thinking (Phase 2).
- The mouth only opens and closes, with no shapes per sound (Phase 2).
- Hair and hood are rigid in hops and spins (Phase 4).
- The brows never move (Phase 5).

## Remaining phases

### Phase 1: smoothness, hands and shoulders (code only)

- **Frame pacing:** `tick()` skips every other refresh on screens above 105 Hz, so 120 Hz screens get 60 fps and spins judder. Draw every refresh, and halve only after missed frames. Add `__chibi.stats()` (frame-interval histogram, dropped frames) to measure it in real Chrome.
- **Texture filtering:** give the model's color, normal and roughness maps the renderer's max anisotropy (today only the name tag has it).
- **Hands:** `rigHand(model, side)` next to `rigArm`, giving curl and spread per finger (10 numbers per hand), sprung like the rest of the pose. Presets: relaxed, open, point, fist, wave, five, chin tap.
- **Shoulders:** pose the clavicles (lift, forward) before the arms. Add `fingers` and `clav` to `GESTURES`; retune shrug, wave and the high five wind-up.
- **Risks:** finger weights bleeding when curled, a flipped thumb axis on one side, the hood pinching when a shoulder lifts.

### Phase 2: gaze and visemes

- **Eye decal:** the eyes can't be moved by shifting UVs: each eye is split across 14-29 UV islands. Instead, `scripts/eye-decal.mjs` bakes the eye region into face space as a sclera tile and an iris tile, written to `public/chibi-eyes.webp`.
- **face.js:** draws the iris at an offset (`uGaze`), clipped to the eye opening, plus procedural catchlights.
- **Gaze controller:** the eyes lead the pointer with quick jumps and the head follows; small idle eye movements; the upper lid follows a downward look; eyes up or aside while thinking.
- **Visemes:** `visemeFor(ch, next)` in `speech.js` returns open, wide, round, bite and teeth. Each channel is sprung and leads the next letter by about 40 ms (coarticulation). face.js uses them for mouth width, roundness, an f/v lip bite, and teeth for any shape.

### Phase 3: model fixes (Node stages)

- Stage order: source → fill-holes → hair-paint → smooth-weights → eye-morph → cuff-weights → hair-bones → face-morphs → decimate → optimize → verify.
- **fill-holes:** fill the 3 small holes at the eye corners (and 2 on the side of the head), then drop face.js's back-face workaround.
- **hair-paint:** bake the under-hair shading into the texture.
- **smooth-weights:** smooth the skin weights around the shoulders and elbows.
- **decimate:** meshoptimizer `simplifyWithAttributes` writes `chibi-rigged-lite.glb` (about 30k triangles) for touch screens. The eye and mouth cores stay locked.
- **Materials:** `scripts/region-mask.mjs` bakes a small region texture (hair, skin, hoodie, pants, shoes, eyes). face.js then gives each region its own look: roughness, fabric sheen, a hair highlight band, warmer skin at the light's edge, glossier eyes. Each look has its own uniform, so any one can be turned down.

### Phase 4: hair and hood bounce

- `scripts/hair-bones.mjs` adds bones for the fringe, top, sides and back of the hair (under Head) and two hood bones (under Spine2), weighted by position and normal. Hair and hoodie are both near-black, so color can't tell them apart.
- `src/chibi/jiggle.js` springs each bone's tip in world space after the pose is set, with clamps so the fringe can't poke into the eyes.

### Phase 5: brows and expressions

- `scripts/face-morphs.mjs` adds the brow morphs (up and down per side, inner up) and `eyesWide`.
- An `EXPRESSIONS` table in createChibi.js: surprised, worried, curious, focused, happy, sleepy.
- Moods map to expressions: "!" or aha is surprised, "?" curious, "oops" worried, thinking focused.

### Phase 6: clips and the laptop (Blender)

- `retarget_mixamo.py` cleans up the Mixamo clips.
- `emotes.py` keys stretch-and-yawn and celebrate.
- `laptop.py` builds a ~300-triangle laptop with a typing loop.
- `npm run build-clips` writes `public/chibi-clips.glb` (committed).
- The runtime samples clips through `clips.js` at 60 fps, with bone masks and eased fades back into the live pose. Per frame: procedural pose, then clip, then head look-at, then jiggle.
- **Triggers:** dance on a compliment or after a spin chain, stretch just before dozing off, the laptop when thinking lasts over 0.6 s. Reduced motion swaps the dance for a grin.
- Check hand-to-head clearance automatically over every frame.

### Phase 7: copy

- `src/content.js` (the "how it's built" text and size figure), `persona.md`, and `backend/evals/chibi.php` should mention Blender and Mixamo. Keep "not modelled or animated by hand".
- Plain hyphens only.
- Rerun `php artisan chibi:eval --only=facts.this-site`.

## Checking each phase

- `npm run optimize-model` (it ends with verify-model) and `npm run build`.
- `npm run shots -- baseline`: states that shouldn't change must show no diff; the changed ones get reviewed by eye.
- After Phase 1, compare `__chibi.stats()` before and after in real Chrome with the GPU on, and check by eye on a 120 Hz screen.
- At the end, a full pass on the real site with `npm run dev`: entrance, chat with the preset chips (thinking, laptop, talking, aha), compliment and dance, idle, stretch, sleep and wake, high five, phone size.
