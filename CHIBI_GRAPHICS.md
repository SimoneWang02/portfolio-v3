# Improving the chibi's graphics and animation

The plan and where it stands, as a handoff. The goal is smoother animation and a better-looking chibi, using Blender (driven headless by committed scripts) alongside the code. Four areas: a more expressive face, posed hands and shoulders, hair and hood that bounce, and a cleaner, lighter model. Baked clips are allowed: a Mixamo dance or celebrate, emotes keyed by script in Blender (stretch-and-yawn, celebrate), and a laptop the chibi types on while thinking.

How the work is split: mesh edits are Node build steps (`scripts/*.mjs`, GLB in, GLB out); Blender does the motion, the laptop prop, the FBX for Mixamo and preview renders. Each phase ends with a screenshot grid to review before the next one starts.

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Tooling and safety net | **Done (2026-12-04)** |
| 1 | Smoother frames, sharper textures, fingers and shoulders | **Done (2026-12-07)** |
| Looks | Contact shading, a look per material (hair, cloth, skin, eyes), holes filled. Taken out of Phase 3 and done early | **Done (2026-12-07)** |
| 2 | Eyes that move (gaze), mouth shapes per sound (visemes) | **Done (2026-12-07)** |
| 3 | The rest of the model fixes, a lite model for phones | Next |
| 4 | Hair and hood bounce | To do |
| 5 | Brows and facial expressions | To do |
| 6 | Blender clips and the laptop | To do; needs the Mixamo clips below |
| 7 | Update the site copy that describes the chibi | To do |

Phase 0 only added tools and refactors (screenshot diffs show the refactors render the same as before). Phase 1 is the first visible change in motion, and the looks are the first visible change standing still: see "Finished phases" below.

## To do by hand: Mixamo clips (needed for Phase 6 only)

1. Make the FBX: `node scripts/blender/run.mjs scripts/blender/smoke.py` writes `.cache/blender/chibi-for-mixamo.fbx` (about 7.7 MB, textures embedded).
2. On mixamo.com, **Upload Character** and pick that file. It should recognize the existing `mixamorig` skeleton. If it asks for markers instead, the FBX needs another look.
3. Pick 1-2 clips: a short, bouncy dance, and a celebrate (for example "Victory" or "Cheering"). Raise the **Character Arm-Space** slider until the hands stop passing through the big head.
4. Download as FBX Binary, **Without Skin**, 60 fps, keyframe reduction none.
5. Put the files in `models-src/mixamo/`. It's gitignored: Mixamo's terms cover using the motion in a project, not sharing the raw files, and this repo is public.

## Tools

Setup on a new machine:

- Chromium for the screenshots: `npx playwright-core install chromium-headless-shell` (or point `$CHROMIUM` at one).
- Blender: unpack a Linux build from blender.org into `~/opt/` (5.2.5 is at `~/opt/blender-5.2.5-linux-x64`), or set `$BLENDER`. No install or sudo needed.

### Screenshot tests: `npm run shots -- <list> [--baseline] [--tag name] [--against tag] [--only a,b]`

- Plays scripted poses on `chibi-lab.html` in headless Chromium with software GL (SwiftShader), so the pixels don't depend on the GPU.
- Five lists in `scripts/shots/`:
  - `baseline.mjs`: 15 states (idle, blink, happy, mouth open, talking, thinking, wave, high five, hop crouch and apex, spin, sleep, explain, shrug, chest), each from 2-3 views. 34 shots, about 55 s.
  - `hands.mjs`: the hands and shoulders up close in the states that use them. 27 shots, about 40 s.
  - `fingers.mjs`: every hand shape on both hands (back, palm, edge-on), a curl sweep, and fingers curled far from their neighbours. 110 shots, about 80 s.
  - `looks.mjs`: the surfaces up close and from all round (full body, head and shoulders, torso, face, feet), standing still and in a few poses. 22 shots, about 30 s.
  - `face.mjs`: the eyes held in six directions, a glance (the eyes arriving before the head), looking down, thinking, a half blink, the mouth's shape for nine sounds, and four moments of a spoken sentence. 57 shots, about 95 s.
- Output: `.cache/shots/<list>/<tag>/grid.png`. Against `.cache/shots/<list>/baseline/` (or the run named by `--against`) it also writes `diff.png` (what changed, in red), `compare.png` (before | after for each changed shot) and `report.json`. A pixel counts as changed past 2/255.
- Repeat runs are byte-identical. Any diff is a real change.
- `.cache` isn't committed. On a new machine, make the baseline from the commit you want to compare against: `npm run shots -- baseline --baseline`.

### Frame pacing check: `npm run pacer-check`

- Runs `src/chibi/pacer.js` against 16 simulated screens and devices: 60 to 360 Hz, jittery timestamps, a device that can't keep up, a short hiccup, a hidden tab, busy then free.
- It can't measure real smoothness. For that, see "Checking each phase".

### Model build: `npm run optimize-model`

- `scripts/build-model.mjs` runs the stages (eye morph, cuff weights, fill holes, then the contact-shading bake, which must stay last) into `.cache/model/`, compresses with gltf-transform (meshopt, WebP textures) into `public/chibi-rigged.glb`, then runs `scripts/verify-model.mjs`. About 25 s, most of it the bake.
- verify-model checks the bounding box against the source, the joints (names, order, count), skin weights summing to 1, the morph names, that the mesh is watertight, that the baked shading is there and survives compression, and the budget (1.35 MB, 95k triangles). Today: 1.27 MB, 91,146 triangles, 65 joints.
- It rebuilds the committed GLB byte for byte. `sharp` is pinned to exactly 0.35.5 because a newer one encodes the WebP textures differently.

### Measuring the painted face

- `node scripts/face-render.mjs <model.glb> <out.png> [x0 y0 x1 y1]` draws the painted texture flat, from the front, in the face shader's coordinates (fractions of the bounding box). Default: both eyes.
- `node scripts/measure-eyes.mjs` measures the painted irises from that: center and radius of each iris and pupil, the catchlight, and the colours. The numbers in `src/chibi/face-landmarks.json` under `iris` come from it (rounded, and averaged over the two eyes where they should match).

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
- With `?live` it shows a panel of buttons for every state, gesture, hand shape and a few camera views, buttons that hold the eyes in a direction or the mouth in a sound's shape, a strength slider for each look, and buttons to show what the shader takes each surface for. This is the way to see gestures and talking without the chat (which needs the backend running).
- The lab ignores the mouse (see the traps below), so the eyes don't follow it there. They do on the site.
- `createChibi(el, { lab: true })` stops time until a script moves it. `window.__chibi` drives it:
  - `seed(n)` and `auto(false)` (no blinks, fidgets or dozing off on their own)
  - `skipEntrance()`, `step(seconds, fps)`, `pause(on)`
  - `view({ yaw, dist, y, at, pitch, noTag })`: turntable and camera. `at` is a bone's name to look at; `pitch` raises the camera to look down on it.
  - `setArm(side, pose)`, `setShoulder(side, { lift, push })`, `setFingers(side, shape or values)`: hold an arm, shoulder or hand in a pose whatever the chibi is doing (`side` is "left" or "right" on screen; `null` lets go)
  - `setGaze([x, y])`: hold the eyes somewhere, each from -1 to 1 (+ is right on screen, and up); `null` lets go
  - `setFace({ blink, happy, mouth, lips, teeth, morph })`: hold any of the face's values; `viseme(letter, next)` gives the `{ open, lips, teeth }` for a letter
  - `state()`: time, mood, entrance phase, and where it's looking (`pointer`, `head`, `body`, `gaze`)
  - `setPointer`, `probe`, `capture`, `testClip(url, times)`
  - `setLook({ ao, hair, sheen, skin, eyes, debug })`: the strength of each look (0 is off; `looks` holds the defaults), and `debug` to show the materials (1), the contact shading (2), the hair band (3) or the strand direction (4). Also on the site in dev.
  - `stats()`: the screen's measured rate and how the drawn frames were spaced (also on the site in dev)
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

**Eyes and mouth**

- The eyes are redrawn by the face shader over the painted ones: the white, the iris with its pupil, and the catchlight, clipped to the opening between the lash line and the bottom of the white. The irises can then sit anywhere (`uGaze`). No eye texture is needed (the plan was to bake one): the painted eye is simple enough to draw, and it stays sharp up close.
- The opening's edges are the same fits the eyelids use. The redrawn eye reaches 0.0015 into the white's soft lower fringe and a sliver of lash is redrawn above it, so nothing of the old painted iris shows when the new one moves away.
- The painted irises are bigger than the opening is tall, and sit toward the nose (0.016 of the width in from each eye's center). They have room to travel about one iris radius sideways but only a third of that up or down. A downward look is mostly told by the upper lids, which follow it (`uLid`).
- A lid that's only part-way down (thinking, a downward look) leaves the eye's corners alone. Before, the lash line reached past the corners and hooked down, which was only right for a fully shut eye.
- The eyes aim 1.5 times as far round as the head is heading, and get there in about a tenth of a second. What they show is that aim less the head's turn so far, so they lead a turn and settle back as the head arrives. Yaws are measured from facing the visitor (the body's turn plus the head's).
- While the chibi walks in, its eyes stay on the visitor. While it talks, they stay on the visitor as the head gestures. While it thinks, they go up and to the side.
- With `auto` on, the eyes shift a little every second or two. The screenshot lists switch `auto` off.
- Testing the site in headless Chrome: the entrance plays first (the eyes are on the visitor, not the mouse, until it ends), and software rendering at a full-size window runs several times slower than real time. Use a small window and wait for `state().enter` to go from a phase name back to null.
- Mouth shapes (`visemeFor` in `speech.js`) have three numbers: how far the jaw opens, the lips from rounded (-1) to spread (+1), and how much the upper teeth show. The jaw pulses with each letter. The lips are slower and start toward the next letter's shape half-way through the current one.
- A rounded mouth is narrower than the painted smile line, so the ends of that line still show beside it. It isn't noticeable in motion.

**Looks (`src/chibi/looks.js`)**

- The model is one mesh with one flat-colour texture: no shading is painted in. Its roughness map already separates the materials a little (skin 0.44, hair 0.65, pants 0.88, hoodie 0.96).
- No mask texture is needed to tell the materials apart. The painted areas are separate and clean, so the shader works it out per fragment from the painted colour and the bind-pose position:
  - skin is the only strongly red-over-green paint (below the neck, only on the hands);
  - dark paint is hair above 60% of the height and hoodie below it (the hair ends at 59.6%, the hoodie tops out at 59.2%);
  - the brows are their own dark islands (x 0.30-0.45 and 0.54-0.70, y 0.76-0.79 of the bounding box) and are boxed out of the hair, with the eyes, nostrils and mouth;
  - `hairUnderside` in face.js also matches the undersides of the brows, so the brow box is applied after it.
- Contact shading is baked per vertex by `scripts/bake-ao.mjs` into an attribute `_AO` (160 rays a point, reaching 14% of the height, nearer things shading more, two smoothing passes). It's computed per position, so the UV seams don't show. It uses no random numbers, so the model still rebuilds byte for byte. It adds 0.05 MB.
- It's baked in the bind pose, so it doesn't change as the chibi moves: the neck stays shaded when the head tips back, and an arm against the body casts none. Both read fine.
- With the lids shut, the shading in the groove round each eyeball is faded out over a soft oval. Cutting it at the lid's own edge left a visible rectangle.
- The hair highlight needs to know which way the strands run. They're taken to fan out from the crown (`HAIR_CROWN`), along the surface. That direction is carried through the skeleton like a normal.
- `looks.js` rewrites one line of three's light loop (`lights_fragment_begin`) to keep the key light's shadow for the skin and hair. It's matched with a pattern against three 0.170's code and warns in dev if it stops matching after an upgrade.
- With every look at 0 the chibi renders exactly as it did before (checked pixel for pixel, apart from the few pixels where the holes were).
- Eye gloss is a wet highlight from the key light only. The pupils are still flat paint: depth in the iris belongs to Phase 2, which redraws the eyes.
- The mesh had 25 open edges: three slivers missing along the upper lash lines (3, 4 and 5 edges round) and two loose specks inside the head (15 triangles). Each sliver's rim lies within one texture patch, so `scripts/fill-holes.mjs` fills them with existing vertices. face.js's back-face workaround for them is gone.

**Hands and shoulders**

- The arm on the screen's left is the model's Right bones (`rig.left`), and the other way round.
- Each finger has 3 weighted joints (the 4th bone is an unweighted tip). Neighbouring fingers share a little skin past the knuckles (15-20 triangles per pair). It stretches cleanly: index out of a fist, a peace sign and one finger curled alone all hold up (`npm run shots -- fingers`), so the code sets no limit between neighbours.
- The modelled hand is already open and a little splayed, so curl 0 means open. Its palm faces about 22° away from "fingers along the forearm, palm down", which the palm-facing code (`aimPalm`) used to assume. It now uses the hand's measured frame (`axis` and `palm` from `rigHand`).
- The model's two hands aren't exact mirrors: as modelled, some joint angles differ by up to 10° between left and right. The poses still match (finger joints within 1°), because each hand's axes are measured from its own bones.
- `poseArm` takes the collarbone's turn back out of the upper arm. Lifting a shoulder moves the arm's root, and the arm keeps pointing where its pose says. With the shoulders held at zero, every baseline shot is identical to before.
- A fully lifted shoulder (0.3 rad) doesn't pinch the hood or neck from the front, back or 3/4.
- `curl` in an arm pose swings a hanging arm's forearm outward. The hand-on-chest pose uses a negative curl to bring it across the body.
- High five: the palm lands 6-25 px from the click (at 480×600), the same as before Phase 1. A finer aim search didn't change it, so the search grid isn't what limits it. Not looked into further.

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

- Hair and hood are rigid in hops and spins (Phase 4).
- The brows never move (Phase 5).

## Finished phases

### Phase 2: eyes that move, mouth shapes per sound (shader and code only)

- **Eyes:** they follow the pointer, arriving before the head does. They glance about a little when idle, look up and aside while thinking, stay on the visitor while talking and while walking in, and the upper lids follow a downward look.
- **The eye itself:** the iris has a darker pupil, a faint glow in its lower half and a darker rim, and the upper lid casts a soft shadow on the eye. At rest it sits exactly where the painted one did.
- **Mouth:** each letter has a shape, not just an opening: wide open for "a", rounded for "o" and "u", spread with teeth for "e" and "i", teeth on the lip for "f" and "v", shut for "m", "b" and "p". Pairs like "sh", "th", "oo" and "ee" count as one sound.
- The model file is unchanged.

### Looks: contact shading and a look per material (shader and two build stages)

- **Contact shading:** the forehead under the fringe, the neck under the chin, the inside of the hood, the pocket, between the legs and around the fingers are now shaded. On skin the shade stays warm instead of going grey.
- **Hair:** a band of warm highlight across the strands. It slides over the head as the head or the camera turns.
- **Cloth (hoodie and pants):** a soft fuzz of light where the fabric turns away from the eye.
- **Skin:** a little warmth where light gives way to shadow.
- **Eyes:** a wet highlight that moves with the head. Subtle at full-body size.
- **Mesh:** the slivers at the lash lines are filled. The small dark ticks above the eyes when they shut are gone.
- Each look has a strength in `LOOKS` at the top of `src/chibi/looks.js` (0 switches it off). The sliders on `chibi-lab.html?live` try values out; they don't save.

### Phase 1: smoothness, hands and shoulders (code only)

- **Frame pacing (`src/chibi/pacer.js`):**
  - Measures the screen's refresh rate and draws every refresh up to about 165 Hz. A 120 Hz screen now gets 120 frames a second; it got 60 before.
  - Faster screens are drawn every 2nd or 3rd refresh (240 Hz and 360 Hz both get 120).
  - If a fast screen's device keeps missing refreshes (over 10% of the last 90 frames), it drops to every other refresh. It retries the full rate after 15 s, doubling the wait each time a retry fails (4 min at most).
  - Screens at 105 Hz or below are drawn as before.
- **Texture filtering:** 8x anisotropic filtering on the color, normal and roughness maps. On this model it's barely visible: 1-px differences along edges.
- **Shoulders:** the collarbones lift and push forward or back (`poseShoulder`), sprung like the arms. Arm poses carry `lift` and `push`. They also rise a touch with each breath, jump on a hop's takeoff, drop on landing and slump asleep.
- **Hands (`src/chibi/hands.js`):** a hand pose is 8 numbers (curl per finger, spread, thumb across the palm, sideways sway), each on a 5 Hz spring. Arm poses name a shape with `hand`:

  | Shape | Used for |
  | --- | --- |
  | relaxed | idle, walking, anything that names none |
  | offer | explaining, presenting |
  | open | wave, shrug, arms wide, holding the high five |
  | five | the high five's slap (flat and spread) |
  | flat | hand on the chest |
  | chin | thinking (a loose fist under the chin) |
  | limp | asleep |
  | fist, point | not used yet |

- **Small motions:** the fingers trail the hand in the wave, flick open on a talking beat, bend back when the high five lands, and splay then clench through a hop.
- **Gestures retuned:** the forearm now rolls (`twist`) so the palms turn up in the shrug and the explaining hand, and face each other when presenting. The hand on the chest now lies across it with the palm to it; it used to be held up in front, edge-on.

## Remaining phases

### Phase 3: model fixes (Node stages)

- Stage order: source → hair-paint → smooth-weights → eye-morph → cuff-weights → hair-bones → face-morphs → fill-holes → bake-ao → decimate → optimize → verify. (fill-holes and bake-ao exist; bake-ao must come after anything that changes the mesh.)
- **hair-paint:** bake the under-hair shading into the texture.
- **smooth-weights:** smooth the skin weights around the shoulders and elbows.
- **decimate:** meshoptimizer `simplifyWithAttributes` writes `chibi-rigged-lite.glb` (about 30k triangles) for touch screens. The eye and mouth cores stay locked.
- The lite model needs its own contact-shading bake (the values are per vertex).
- Done already: the holes and the per-material looks (see "Looks" under "Finished phases"). No region texture was needed.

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
- `npm run pacer-check` and `npm run clip-proof`.
- Smoothness needs a real screen: `npm run dev`, open the site in Chrome with the GPU on, spin and hop the chibi for 10 s, then run `__chibi.stats()` in the console. On a 120 Hz screen `screenHz` should read about 120 with `drawEvery: 1`, and nearly all of `msBetweenDraws` should fall in `7-10`.
- At the end, a full pass on the real site with `npm run dev`: entrance, chat with the preset chips (thinking, laptop, talking, aha), compliment and dance, idle, stretch, sleep and wake, high five, phone size.
