# Improving the chibi's graphics and animation

The plan and where it stands, as a handoff. The goal is smoother animation and a better-looking chibi, using Blender (driven headless by committed scripts) alongside the code. Four areas: a more expressive face, posed hands and shoulders, hair and hood that bounce, and a cleaner, lighter model. Baked clips are allowed: a Mixamo dance or celebrate, emotes keyed by script in Blender (stretch-and-yawn, celebrate), and a laptop the chibi types on while thinking. (Of those three the laptop is in; the emotes and the Mixamo clips were tried and dropped: see below.)

How the work is split: mesh edits are Node build steps (`scripts/*.mjs`, GLB in, GLB out); Blender does the motion, the laptop prop, the FBX for Mixamo and preview renders. Each phase ends with a screenshot grid to review before the next one starts.

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Tooling and safety net | **Done (2026-12-04)** |
| 1 | Smoother frames, sharper textures, fingers and shoulders | **Done (2026-12-07)** |
| Looks | Contact shading, a look per material (hair, cloth, skin, eyes), holes filled. Taken out of Phase 3 and done early | **Done (2026-12-07)** |
| 2 | Eyes that move (gaze), mouth shapes per sound (visemes) | **Done (2026-12-07)** |
| Face rig | Real eyelids, lips, mouth and teeth: geometry with morph targets, in place of Phase 2's painted lids and mouth | **Done (2026-12-08)** |
| 3 | A lighter model for phones (the other model fixes turned out not to be needed) | **Done (2026-12-08)** |
| 4 | Hair and hood bounce | **Done (2026-12-08)** |
| 5 | Brows and facial expressions | **Done (2026-12-08)** |
| 6 | The laptop | **Done (2026-12-08)**. The laptop is in, made in code. A stretch and yawn, a cheer, a dance and a pipeline for Mixamo clips were built too, and taken out again the same day (see below) |
| 7 | Update the site copy that describes the chibi | **Done (2026-12-08)**: `src/content.js` only |
| Polish 1 | The entrance: a hand on the stage's edge, planted feet, a walk that curves round to face the visitor | **Built (2026-12-10)**, not yet seen on a real screen |
| Polish 2 | Sharpness and shading: softer self-shadows, dithering, the pixel budget, the normal map | Not started. Begins with before/after close-ups to choose from |
| Polish 3 | The rest of the motion: `motion-check` over the greeting, wave, high five, spin and laptop; eased blinks; the clock after a stall; changing page mid-entrance | Not started |

**Working order for the rest (asked for on 2026-12-08: "do everything"):** Phase 3's mesh fixes where a defect shows, then Phase 4, then Phase 5, then Phase 3's lite model (last of the model work, so it is built once with the hair bones and brow targets in it), then Phase 6 as far as it goes without the Mixamo clips (the scripted emotes and the laptop), then Phase 7. Each of these phases is one commit on the branch (made on 2026-12-08, when the user asked for them).

Phase 0 only added tools and refactors (screenshot diffs show the refactors render the same as before). Phase 1 is the first visible change in motion, and the looks are the first visible change standing still: see "Finished phases" below.

## Emotes and Mixamo clips: tried, taken out

**Decided on 2026-12-08: no Mixamo clips.** Mixamo's clips are motion capture of adult bodies: on a big head and short limbs the hands pass through the head and the feet slide, and smooth mocap would sit oddly next to moves that are all snap and spring. This is a judgement, not a test: no real Mixamo clip has been on the chibi.

**Decided the same day: no stretch, cheer or dance made in code either.** All three were built (a stretch and yawn before dozing off, a cheer after three spins in a row, a dance on a compliment in the chat), looked at, and taken out: they looked weird (the user's call, and the frame strips agree). Every one snapped through a T-pose on its way into and out of the raised pose, and the stretch, both fists held by the ears, did not read as a stretch. An arm pose here is five numbers on a spring: enough for a wave or a talking gesture, not for a move that has to be acted.

**The pipeline for clips went with them** (also the user's call: nothing was left to use it). It was built and tested with a stand-in clip made in Blender, never with a real Mixamo file:

- `scripts/blender/retarget_mixamo.py` put each Mixamo FBX on the chibi's own skeleton, and `npm run build-clips` compressed the lot into `public/chibi-clips.glb` with a list of the clips in `src/chibi/clip-list.js`.
- createChibi.js blended a clip over the live pose, and started one on a compliment in the chat or after three spins in a row.
- The stand-in's numbers: retargeted frames within 7e-7 of the height of the file's; 296 KB raw, 56 KB compressed for 3 s; compressed against uncompressed within 3e-5 of the height.

**All of it is kept in one commit, `refs/kept/with-emotes`,** with the full notes and the steps for Mixamo's site in its `CHIBI_GRAPHICS.md`. That ref exists only on the machine it was made on: it is not on the branch and was not pushed.

What stays from Phase 0: `npm run clip-proof` and `src/chibi/clips.js` (a clip's rotations play correctly on the site's skeleton), and the FBX export in `smoke.py`. `models-src/mixamo/` is still gitignored: Mixamo's terms cover using the motion in a project, not sharing the raw files, and this repo is public.

**What it taught, for whoever tries again:**

- Between arms down and arms up, the arm spring eases the pose's numbers, and the arm passes straight out to the side: a T-pose for a few frames, each way. A move like that needs keys in between, or an arc.
- The legs are short: a lifted knee needs 0.85 rad at the hip and 1.5 at the knee to show at all.
- Hops inside a move have to be timed on the move's own clock, not with `later()`: a timer keeps real time while slow frames slow everything else down, and it never fires in the lab's stepped time.
- The fists up by the head come within 0.03 of the hair, and the name tag, glued to the head, swings down behind the hair when the head tips far back.
- A compliment arrives as a question, so the chibi is "thinking" while a move for it plays. The thinking mood hides the grin, aims the eyes and head up and aside, and sends a hand to the chin in the first frames: all three have to give way.
- The retarget worked in world space: each bone's turn away from the file's rest pose, put on the chibi's bone. So the file's units, bone axes and frame rate don't matter, but its rest pose must be the chibi's T-pose. A file without a skin has no bind pose: its rest pose is whatever pose its bones are written in, and Blender's own FBX exporter writes the current frame's.
- Blender's FBX importers set the scene's frame rate to the file's and start the keys at frame 1.
- All clips as one animation in one file, with a list of where each starts and ends, avoids depending on how Blender's exporter splits actions.
- A clip blended over the live pose by a weight eased in over 0.3 s and out over 0.45 s, with the neck and head taking half, kept the face looking where it was. The hips' travel over the floor has to come out of the clip, the bob and sway kept.

## Tools

Setup on a new machine:

- Chromium for the screenshots: `npx playwright-core install chromium-headless-shell` (or point `$CHROMIUM` at one).
- Blender: unpack a Linux build from blender.org into `~/opt/` (5.2.5 is at `~/opt/blender-5.2.5-linux-x64`), or set `$BLENDER`. No install or sudo needed.

### Screenshot tests: `npm run shots -- <list> [--baseline] [--tag name] [--against tag] [--only a,b]`

- Plays scripted poses on `chibi-lab.html` in headless Chromium with software GL (SwiftShader), so the pixels don't depend on the GPU.
- Six lists in `scripts/shots/`:
  - `baseline.mjs`: 15 states (idle, blink, happy, mouth open, talking, thinking, wave, high five, hop crouch and apex, spin, sleep, explain, shrug, chest), each from 2-3 views. 34 shots, about 55 s.
  - `hands.mjs`: the hands and shoulders up close in the states that use them. 27 shots, about 40 s.
  - `fingers.mjs`: every hand shape on both hands (back, palm, edge-on), a curl sweep, and fingers curled far from their neighbours. 110 shots, about 80 s.
  - `looks.mjs`: the surfaces up close and from all round (full body, head and shoulders, torso, face, feet), standing still and in a few poses. 22 shots, about 30 s.
  - `face.mjs`: the eyes held in six directions, a glance (the eyes arriving before the head), looking down, thinking, the lids half shut and shut, the grin, asleep, both rows of teeth, the mouth's shape for ten sounds, and four moments of a spoken sentence. The lids, the grin and the teeth are also shot from the side, from above and from below. 94 shots, about 150 s.
  - `entrance.mjs`: the entrance as a filmstrip, through the site's own camera on a 960 x 600 stage: 16 moments from the fingers on the edge to standing in place. About 30 s. Everything in it moves, so a diff against an older run is red all over: read the grid.
- Output: `.cache/shots/<list>/<tag>/grid.png`. Against `.cache/shots/<list>/baseline/` (or the run named by `--against`) it also writes `diff.png` (what changed, in red), `compare.png` (before | after for each changed shot) and `report.json`. A pixel counts as changed past 2/255.
- Repeat runs are byte-identical. Any diff is a real change.
- `CHIBI_LITE=1 npm run shots -- <list> --tag lite` renders the lighter model (the one touch screens get). Every shot differs from the full model's by a little, so read `compare.png` by eye rather than the count.
- `CHIBI_RIGID=1 npm run shots -- <list>` holds the hair and hood rigid, to compare against shots taken before they bounced or to tell a change in a pose from a change in the bounce.
- `.cache` isn't committed. On a new machine, make the baseline from the commit you want to compare against: `npm run shots -- baseline --baseline`.

### Frame pacing check: `npm run pacer-check`

- Runs `src/chibi/pacer.js` against 16 simulated screens and devices: 60 to 360 Hz, jittery timestamps, a device that can't keep up, a short hiccup, a hidden tab, busy then free.
- It can't measure real smoothness. For that, see "Checking each phase".

### Model build: `npm run optimize-model`

- `scripts/build-model.mjs` runs the stages (cuff weights, the extra bones for hair, hood and brows, fill holes, the face rig, then the contact-shading bake, which must stay last) into `.cache/model/`, compresses with gltf-transform (meshopt, WebP textures) into `public/chibi-rigged.glb`, then runs `scripts/verify-model.mjs`. About 40 s: the face rig and the bake take most of it.
- verify-model checks:
  - the bounding box against the source, the joints (the source's 65 first and in order) and skin weights summing to 1;
  - the seven added bones (hair, hood, brows): each is there, under the right parent, still carries its `tip`, and has mesh hanging from it;
  - the morph targets: their names, that each has normals, and that each moves as far after compression as before;
  - that the mesh is watertight at rest, that a blink opens the lid slits, and that an open mouth opens nothing (the inside is a closed pocket);
  - that the part ids (`_PART`), the triangle count and the baked shading survive compression;
  - the budget (1.9 MB, 125k triangles). Today: 1.80 MB, 123,776 triangles, 81,843 vertices, 72 joints, 9 morph targets.
- The face rig stage runs its own checks while it builds and fails the build if one doesn't hold: see "Face rig" under "Things worth knowing".
- It then makes the lighter model for touch screens from the full one's last stage: `scripts/lite-model.mjs`, the bake again, the same compression into `public/chibi-rigged-lite.glb`, and `verify-model.mjs --lite` (the same checks, against a budget of 1.0 MB and 45k triangles). Today: 0.88 MB, 40,000 triangles, 32,285 vertices. See "The lighter model" under "Things worth knowing".
- It rebuilds both committed GLBs byte for byte (none of the stages uses random numbers). `sharp` is pinned to exactly 0.35.5 because a newer one encodes the WebP textures differently.

### Measuring the painted face

- `node scripts/face-render.mjs <model.glb> <out.png> [x0 y0 x1 y1]` draws the painted texture flat, from the front, in the face shader's coordinates (fractions of the bounding box). Default: both eyes.
- `node scripts/measure-eyes.mjs` measures the painted irises from that: center and radius of each iris and pupil, the catchlight, and the colours. The numbers in `src/chibi/face-landmarks.json` under `iris` come from it (rounded, and averaged over the two eyes where they should match).

### Motion check: `npm run motion-check [-- --trace]`

- Plays the entrance in the lab at 120 steps a second, without drawing, and reads every bone's position at each step. It prints:
  - when each phase starts;
  - how far each planted foot slides along the floor during its stance (the ball of the foot). It fails past 0.01 (the chibi is 2 tall);
  - how far the knuckles of the hand on the stage's edge are from where they're held. It fails past 0.015;
  - how sharply the body bounces as it walks: the most the hips' rise or fall changes in one step. It fails past 0.5;
  - the sharpest jolts (the most any bone's velocity changes in one step) and the fastest moves, with the time and the bone. Not a pass or fail: a pose that snaps stands out as a number far above the rest.
- Before this layer: 3.05 of slide in all (worst step 0.51) and a jolt of 40.7 as it stepped out. Now, at a run: 0.01 in all (worst 0.002), the knuckles within 0.010, the body's bounce at 0.24 (the run's own hop; walking, it was about 3 before it was eased: see the layer's notes), and the sharpest jolt is 5.5, on a toe as the foot lifts.
- `--trace` prints every step.

### Clip check: `npm run clip-proof`

- `scripts/blender/clip_proof.py` keys a 3-pose test animation on every bone in Blender and records where each bone ends up. The lab plays the exported clip on the real site model through `src/chibi/clips.js`.
- It's played twice: as exported, and with every bone's local axes turned at random (rest pose, offsets and keys rewritten so the motion is the same), like a Mixamo skeleton would arrive.
- Both land within 3e-7 of the skeleton's height of where Blender put each bone. The limit is 1e-4.

### Hand clearance: `npm run clearance-check [-- --trace]`

- Plays the laptop coming out and going away, and measures each frame how near any joint of either hand comes to the head (`src/chibi/clearance.js`). It fails if one comes within 0.02 (the chibi is 2 tall), or goes inside.
- The peek is measured the same way and must pass too: the hand on the stage's edge sits under the head (nearest 0.14).
- The wave and the chin tap are measured too, as notes: they touch the head on purpose.
- `--trace` prints the nearest distance for every tenth of a second.

### Blender scripts: `node scripts/blender/run.mjs <script.py> [args]`

- `common.py`: import the chibi, axis conversion (glTF is Y-up, Blender Z-up), preview camera and lights, rendering.
- `smoke.py`: checks Blender reads the rest pose exactly (worst joint 3.7e-7 of the height off), renders `.cache/blender/smoke-front.png`, exports the Mixamo FBX.
- `clip_proof.py`: see above.

### The lab page: `chibi-lab.html`

- Dev only (`npm run dev`, then `/chibi-lab.html`; add `?live` to run in real time with the entrance).
- With `?live` it shows a panel of buttons for every state, gesture, hand shape and a few camera views, buttons that hold the eyes in a direction, the mouth in a sound's shape (or with all its teeth out) and the face with its eyes shut, half shut or grinning, the face in each expression, the hair and hood rigid or held at a swing, a strength slider for each look, and buttons to show what the shader takes each surface for. This is the way to see gestures and talking without the chat (which needs the backend running).
- The lab ignores the mouse (see the traps below), so the eyes don't follow it there. They do on the site.
- `createChibi(el, { lab: true })` stops time until a script moves it. `window.__chibi` drives it:
  - `seed(n)` and `auto(false)` (no blinks, fidgets or dozing off on their own)
  - `skipEntrance()`, `step(seconds, fps)`, `pause(on)`
  - `view({ yaw, dist, y, at, pitch, noTag })`: turntable and camera. `at` is a bone's name to look at; `pitch` raises the camera to look down on it.
  - `setArm(side, pose)`, `setShoulder(side, { lift, push })`, `setFingers(side, shape or values)`: hold an arm, shoulder or hand in a pose whatever the chibi is doing (`side` is "left" or "right" on screen; `null` lets go)
  - `setGaze([x, y])`: hold the eyes somewhere, each from -1 to 1 (+ is right on screen, and up); `null` lets go
  - `setJiggle({ amount, hold })`: the bounce of the hair and hood. `amount` 0 makes them rigid; `hold: { hairFront: [side, up] }` pins a part at a swing (rad); `null` lets go. `jiggle` lists the parts.
  - `setFace({ blink, happy, mouth, lips, teeth, lower, expression })`: hold any of the face's values (`null` lets go). `expression` is a name from `expressions`, or a recipe of your own to try: `{ lift: [0.1, 0.1], tilt: [0, 0], iris: 0.8, o: 1 }`. `express(name, seconds)` shows one for a moment, as an answer does; `viseme(letter, next)` gives the `{ open, lips, teeth, lower }` for a letter
  - `state()`: time, mood, entrance phase, `gait` (the walk cycle's phase, the stride, which feet are planted), `grip` (where the knuckles are held while the hand is on the stage's edge), where it's looking (`pointer`, `head`, `body`, `gaze`), `face`: the weight of each morph target right now, `expression` and `brows`, and `jiggle`: each bouncing part's swing
  - `setPointer`, `probe`, `capture`, `testClip(url, times)`
  - `setLaptop(true / false / null)`: the laptop out, away, or left to the chibi.
  - `clearance()`: how near each hand is to the head right now. `step(seconds, fps, false)` moves time on without drawing, for a script that only measures.
  - `setLook({ ao, hair, sheen, skin, eyes, debug })`: the strength of each look (0 is off; `looks` holds the defaults), and `debug` to show the materials (1), the contact shading (2), the hair band (3), the strand direction (4), the painted colour before any light (5) or the surface's direction (6). Also on the site in dev.
  - `stats()`: the screen's measured rate and how the drawn frames were spaced (also on the site in dev)
- `scripts/lab.mjs` starts Vite and Chromium for the scripts.

## Things worth knowing

**Determinism traps found while building the tests**

- **The real page drawn in software runs in slow motion, but its clock doesn't.** Each frame moves the animation on by at most 0.05 s, and software GL draws only a few frames a second, so a 5 s entrance takes most of a minute; `state().t` keeps real time all the while. A script on the real page has to wait for what the chibi is doing (`state().enter`, `.laptop`, `.emote`, `.asleep`), never for a number of seconds.
- **`state().enter` is null before the entrance starts as well as after it ends.** Wait for it to be set, then for it to clear.
- **At phone size the chat starts folded away:** tap "Ask Me Anything!" before typing.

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
- The painted irises are bigger than the opening is tall, and sit toward the nose (0.016 of the width in from each eye's center). They have room to travel about one iris radius sideways but only a third of that up or down. A downward look is mostly told by the upper lids, which follow it (up to a fifth of a blink).
- The eyes aim 1.5 times as far round as the head is heading, and get there in about a tenth of a second. What they show is that aim less the head's turn so far, so they lead a turn and settle back as the head arrives. Yaws are measured from facing the visitor (the body's turn plus the head's).
- While the chibi walks in, it looks where it's going: ahead and a little down at its path. Its eyes go to the visitor on the last steps, just before the head and body turn to face them. (They used to stay on the visitor the whole way in, which read as walking sideways while staring.) While it talks, they stay on the visitor as the head gestures. While it thinks, they go up and to the side.
- With `auto` on, the eyes shift a little every second or two. The screenshot lists switch `auto` off.
- Testing the site in headless Chrome: the entrance plays first (the eyes are on the visitor, not the mouse, until it ends), and software rendering at a full-size window runs several times slower than real time. Use a small window and wait for `state().enter` to go from a phase name back to null.
- Mouth shapes (`visemeFor` in `speech.js`) have four numbers: how far the jaw opens, the lips from rounded (-1) to spread (+1), and how much of the opening the upper teeth and the lower teeth each cover. The jaw pulses with each letter. The lips and teeth are slower and start toward the next letter's shape half-way through the current one.

**Looks (`src/chibi/looks.js`)**

- The model is one mesh with one flat-colour texture: no shading is painted in. Its roughness map already separates the materials a little (skin 0.44, hair 0.65, pants 0.88, hoodie 0.96).
- No mask texture is needed to tell the materials apart. The painted areas are separate and clean, so the shader works it out per fragment from the painted colour and the bind-pose position:
  - skin is the only strongly red-over-green paint (below the neck, only on the hands);
  - dark paint is hair above 60% of the height and hoodie below it (the hair ends at 59.6%, the hoodie tops out at 59.2%);
  - the brows are their own dark islands (x 0.30-0.45 and 0.54-0.70, y 0.76-0.79 of the bounding box) and are boxed out of the hair, with the eyes, nostrils and mouth;
  - `hairUnderside` in face.js also matches the undersides of the brows, so the brow box is applied after it.
- Contact shading is baked per vertex by `scripts/bake-ao.mjs` into an attribute `_AO` (160 rays a point, reaching 14% of the height, nearer things shading more, two smoothing passes). It's computed per position, so the UV seams don't show. It uses no random numbers, so the model still rebuilds byte for byte. It adds 0.05 MB.
- It's baked in the bind pose, so it doesn't change as the chibi moves: the neck stays shaded when the head tips back, and an arm against the body casts none. Both read fine.
- A lid that has moved still carries the shading baked for where it was at rest (the groove round the eyeball), which looked like bags under a shut eye. The shader gives the lid skin it paints one light, fixed shade instead (`LID_AO`).
- The bake leaves out the parts the face rig adds (the inside of the mouth and the teeth): they'd shade the lips from behind, and they are lit by the shader's own colours.
- The hair highlight needs to know which way the strands run. They're taken to fan out from the crown (`HAIR_CROWN`), along the surface. That direction is carried through the skeleton like a normal.
- `looks.js` rewrites one line of three's light loop (`lights_fragment_begin`) to keep the key light's shadow for the skin and hair. It's matched with a pattern against three 0.170's code and warns in dev if it stops matching after an upgrade.
- With every look at 0 the chibi renders exactly as it did before (checked pixel for pixel, apart from the few pixels where the holes were).
- Eye gloss is a wet highlight from the key light only.
- The mesh had 25 open edges: three slivers missing along the upper lash lines (3, 4 and 5 edges round) and two loose specks inside the head (15 triangles). Each sliver's rim lies within one texture patch, so `scripts/fill-holes.mjs` fills them with existing vertices. face.js's back-face workaround for them is gone.

**Face rig (`scripts/face-rig.mjs`, `src/chibi/face-parts.js`)**

- It is a Node build stage, not a Blender edit. The build stays repeatable from the source GLB, and a trip through Blender's importer and exporter rewrites things the checks compare against the source (bone rest rotations, vertex order, the custom attributes). Blender is still the plan for motion (Phase 6).
- What the stage does:
  - splits the triangles round the eyes and lips until no edge is longer than 0.0025 (the chibi is 0.98 tall);
  - cuts a slit under each upper lash line, above each lower lid and along the lips;
  - adds the inside of the mouth (a roof and a floor with the tongue, shut flat at rest) and two rows of teeth;
  - writes nine morph targets with normals (`TARGETS` in face-parts.js) and a `_PART` attribute saying what each vertex belongs to and where it is in its part.
- face-parts.js holds everything the build and the site must agree on: target names, part ids, the slit lines (`eyeShape`), the mouth's sizes and each tooth's place.
- **The shader and the mesh must agree to the last digit on where a slit runs.** The shader decides which side of a slit a fragment is on from the same formula the build cut along. Vertices the cut snapped to were up to 0.0003 of the height off the line, which showed as a hairline of eye white along the lash. They are now moved exactly onto it.
- **Lids:**
  - A lid doesn't slide the sculpted surface down with it: the relief round the eye, stretched over a lid, shaded in streaks. It rides on a relaxed copy of the surface plus a designed swelling over the eyeball, with the posed surface's own normals.
  - A morph target moves each point in a straight line, and the straight line from a lid's open edge to where it seals against the lower lid cuts through the eyeball. With one target, a lid a quarter of the way down was behind the eyeball over a fifth of its area. So `eyesBlink` takes the lid down riding clear of the eye, and `eyesSeal` draws its edge in onto the lower lid over the last 40% of the way (`sealOf`). The thinking look, a downward look and falling asleep all hold the lid part-way.
  - Past the ends of the slits the two lids are one skin. There it gathers onto the line the lids meet on; the upper lid's overlap fades out before the slit ends. Moving it like the rest of the lid folded it over itself.
  - Happy eyes: both lids meet on an arch between the corners.
- **What the shader still paints on the lids** (`eye()` in face.js):
  - the skin that stretches behind a moved lid, in one flat skin colour (`LID_COLOR`, measured from the texture). The texture there stretches, and a paler band painted just above the lash line smeared into a patch;
  - the strip under the lash line that the lid takes down with it, as more lash. Not at the eye's two ends: where the line turns down round the outer corner, that strip was a dark spike hanging from the lash;
  - the tips of the eye past the slits, as lid, once the eye is shut.
- **Mouth:** the lower lip and chin drop with `jawOpen` (the corners come down and in a little, so the opening is flat on top and round underneath), `mouthRound` squeezes the lips toward the middle and pushes them forward, `mouthWide` pulls the corners out and back, `mouthSmile` turns them up.
- **The grin** (`GRIN` in createChibi.js) is a smile full of teeth, with the happy eyes: the jaw opens 6 tenths of the way, `mouthSmile` turns the corners up, the lower row comes up as far as it can and the upper row comes down to meet it, a hairline short (`teethMeeting` in face-parts.js works the shares out from the teeth's sizes).
  - Also tried, and passed over for it (2026-12-08): the jaw fully open on the tongue with the upper teeth filling 4 tenths of the opening. It read as a laugh. In the recipe's terms: `{ jaw: 1, smile: 1, upper: 0.34, lower: 0 }`.
- The grin's first version (jaw open plus `mouthWide`) read as a grimace, for two measurable reasons:
  - `jawOpen` drops the mouth's corners by a third of the opening, which is right for speech and flattens a smile exactly when it should be biggest. `mouthSmile` lifts the corners 0.0135 of the height (and the cheeks beside them a little), which undoes that and leaves them higher than at rest. It is its own target because `mouthWide` also shapes "e", "i" and "s": more lift there would make every such sound a smile.
  - The teeth were a thin strip: a row stops where its gum line would show, and a tooth 0.0088 tall could cover only 15% of a grin. The upper teeth are now 0.015 tall and the lower ones 0.009 (they were 0.0064, which left a pink band between the rows of a full-teeth smile). The taller lower row still passes the check against the receding chin.
- **Two targets on the same skin, and its normals:** where a vertex moves far, a target's normal is the posed surface's own direction, replacing the model's. Two such targets at once (the jaw and the smile, at the corners of a grin) turned the same skin twice and it shaded in streaks. `mouthSmile` is therefore built as a correction on top of `jawOpen` (`CORRECTS` in face-rig.mjs, as `eyesSeal` is on `eyesBlink`): its normals are the difference between the open mouth and the open, smiling one.
- **Teeth:**
  - Ten upper and eight lower, each one rounded across its front, with rounded corners and a rounded biting edge, and a groove where it meets the next. The shader colours them by where a point is in its row (enamel, the line between two teeth, gum).
  - They are styled as one clean band: each row nearly level from end to end, small corners, a shallow groove and a faint line between two teeth. At the page's size a row reads as one white shape; the separate teeth show up close.
  - Each row moves in one piece: the upper is fixed to the skull, the lower drops with the jaw. A row is hidden above the roof of the mouth (or below its floor) until its target slides it out, and `teethWeights` in face-parts.js works out how far from the share of the opening it should cover. A row never comes further out than the mouth is open.
  - The rows do narrow with rounded lips. Rounded lips squeeze in further than the face is deep at the corners, so a rigid row came through the cheeks.
  - Under the lower lip this face falls straight back to a small chin (0.006 of the height within 0.02 below the lip). Upright lower teeth came through the skin there, so they lean back toward their roots, as real ones do, and have next to no gum.
  - The floor of the mouth stays flat for its first stretch behind the lip, a gutter for the lower teeth to stand in. The tongue rises behind it.
- **Checks the stage runs** (it throws if one fails):
  - with the lids shut, none of the eyeball shows (blink and happy);
  - at every tenth of the way down, the eyeball comes through at most 3% of a blinking lid (it is 1.7%, at the very start, by a hair's depth) and at most 8% of a happy one (it is 6%, by 0.002 of the depth, and only on the way: nothing holds the happy eyes part-way);
  - in ten mouth shapes (among them the grin, a spoken sound on a grin, and a full laugh), with each row in, over half the opening and over all of it, no tooth comes within 0.0008 of the skin from behind. The rows are put where the site would put them (`teethWeights`, shared with createChibi.js), not simply right out: teeth taller than a small opening would fail a test the site can never reach.
- **gltf-transform traps:**
  - Its `sparse` step turns a mostly-zero custom attribute into a sparse accessor, which read back as garbage after meshopt. Part ids are stored as `(id + 1) * 50`, so no element is zero, and verify-model checks the attribute isn't sparse.
  - Quantization rescales positions (by about 1.92 here), so how far a target moves a vertex has to be compared as a fraction of the mesh's height.
- **Cost:** the file went from 1.27 MB to 1.74 MB (about 165 KB for the finer mesh round the eyes and lips, the rest for the targets and the teeth; `mouthSmile` and the taller teeth are about 40 KB of that). A target costs less where it moves nothing at all, so `mouthSmile` is cut to exactly zero in the middle of the lips and out on the cheeks. On the GPU, three keeps every target's positions and normals in one float texture, sized by the number of targets (no limit of 8): about 24 MB for 9 targets on 82k vertices. Fine on a laptop; one more reason for the lite model (Phase 3). Each further target (the brows, Phase 5) adds about 2.6 MB.
- Measured from the texture, for the painted lid skin: skin round the eyes is (0.80, 0.40, 0.25) in linear colour with roughness 0.44-0.45; a paler band sits 0.001-0.006 of the height above the lash line.

**Hair and hood bounce (`scripts/extra-bones.mjs`, `src/chibi/jiggle.js`, `src/chibi/jiggle-parts.js`)**

- Five bones are added to the skeleton for it: `hairFront`, `hairL`, `hairR`, `hairBack` under Head, and `hood` under Spine2. `jiggle-parts.js` lists them with each one's spring and limits; the build and the runtime both read it.
- **What is hair:** dark paint on the head that can be reached from the crown without crossing skin, plus the skin-painted undersides of the locks. Colour and height alone can't do it: the hoodie is as dark, and the hood's rim comes right up under the hair at the back. The neck's skin separates them.
- **How free each point is:** more the further it is from the crown, and more the further it is, over the surface, from skin.
  - Hair that lies flat on the head (the hairline, round the ears, the nape) is rooted, and the skin next to it never moves.
  - A lock hanging clear of the forehead is a long way round from the skin under it, so it swings.
  - The first try blurred each part's edge onto the neighbouring skin instead. That dragged the ears and the temples along with the hair.
- **Which bone:** round the head each point is shared between the four hair bones by cos² of the angle to each bone's direction. The shares always add up to 1 and at most two are in play.
- **All four hair bones turn about the middle of the head**, not about the hairline. The hair then slides over the skull like a loose cap: it can lift, drop and trail a turn, and it cannot sink into the head.
- **The spring** (`jiggle.js`) is a point in world space, pulled toward where the part's weight would be if it were rigid. The bone is turned to point at it. Being in world space is what makes every movement (hop, spin, head turn, walk, squash) swing it without any code per movement.
  - `follow` is the share of the parent's movement the part goes along with at once. Without it a hop's launch throws the hair to its stop every time.
  - Each direction has a stop that the swing eases up to (tanh) and never reaches. Hard stops looked mechanical. Down is kept short, so the fringe stays off the brows and the nape off the hood.
  - The point can't fall more than 2.5 times its reach behind, so after a long spin it is back at once.
- **Each bone's `tip`** (where its part's weight sits, in the parent's frame) is stored in the bone's glTF extras and reaches three as `bone.userData.tip`. A model without it simply doesn't bounce.
- **With the bounce off, the hair renders as before** to within a pixel along its outline (the same matrices, multiplied in a different order). The hood does not: see Phase 4 under "Finished phases".
- **Cost:** 5 more joints, 52 KB of file (the hair's weights were all "Head 1" before, which compresses to nothing). No GPU memory to speak of.
- The FBX for Mixamo (`smoke.py`) should be made from the source model, which has only Mixamo's own bones.

**Brows and expressions (`scripts/extra-bones.mjs`, `src/chibi/expressions.js`)**

- **The brows are two bones (`browL`, `browR`: screen left and right), not morph targets.** The plan had five or six brow targets and an `eyesWide`. Each target costs about 2.6 MB on the GPU and two bones cost nothing, and a bone can do everything asked of a brow: slide up or down, and tilt either way, each side on its own.
- Like the hair's, each brow bone turns about the middle of the head, so a brow slides over the forehead and can't lift off it or sink in. Lifting is a turn toward the top of the head; tilting is a turn about the line from the middle of the head out through the brow.
- **Weights:** the brow's dark paint moves whole, with the ring of points round it. The mesh is coarse there (a vertex every 0.005 to 0.007), so the painted edge runs between vertices; without the ring the brow's lower edge smeared and went ragged. From there the skin follows less with distance over the surface, 1.8 times faster downward, so it runs out at the lash line. Next to hair the weight fades to nothing, so a brow's end gives way under a lock smoothly.
- **There is no "eyes wide" shape.** The lid can't go above its rest place: the eye's surface ends at the lash line (the slit), so a negative blink would open a gap. Surprise is the brows up, the irises smaller (`uIris` in the face shader scales the drawn iris: 0.8) and a small round mouth.
- **`EXPRESSIONS`** (expressions.js) gives each expression's brows (`lift`, `tilt` per side), iris size, lids, the corners of the mouth (`smile`, negative flattens the resting smile) and a rounded open mouth (`o`). The brows ride springs (4.5 Hz, they overshoot a little); the rest eases.
- **Which one shows** (createChibi.js): one held for a moment wins over the mood's own.
  - Held for a moment: surprised as an answer starts (the "!") and on being woken; curious at a "?" in the answer, while peeking in, and in the head-tilt fidget; worried at a word of apology ("sorry", "unfortunately", "oops": `isSorryWord` in speech.js); focused in a high five's wind-up.
  - By mood: sleepy asleep, happy in a grin, focused while thinking, neutral otherwise.
  - The brows also lift a little with an upward look.
- The rounded mouth is dropped while talking (speech shapes the mouth itself).
- `mouthSmile` and `mouthRound` are pushed past what they were built for here (-1 and 1 with a small jaw). -1.4 and 1.5 were tried and crease the corners.
- `scripts/face-rig.mjs` gates the mouth's shapes on the head's skin weight ("the face only, not the collar"). It now counts the bones hung from the head too, or a brow or a lock of hair would count as not-head.

**The lighter model (`scripts/lite-model.mjs`, `public/chibi-rigged-lite.glb`)**

- Touch screens load it in place of the full model: `modelUrl()` in createChibi.js tests `(pointer: coarse)`, and `index.html` preloads whichever one by the same test (two `<link rel="preload">` with `media`). `?model=lite` or `?model=full` in the address picks one by hand, on the site and in the lab.
- It is the same model with a third of the triangles (40,000 of 123,776) and 39% of the vertices: 0.88 MB against 1.80 MB to download, and that much less to skin and morph every frame. The morph targets' texture on the GPU shrinks by the same share.
- **It only takes edges away.** meshoptimizer's simplifier keeps a subset of the vertices and never moves one, so every vertex left has its skin weights, morph targets, part mark and place on the texture as they were. Nothing had to be transferred or rebuilt.
- **Kept whole** (10,200 of the 32,285 vertices): the rims of the slits the lids shut over, the lids and lips near their edges, the inside of the mouth and the teeth, and the brows. The rule for "near their edges": a morph target stretches or squeezes the surface there by more than the distance between two neighbouring vertices (`FOLD`).
- **Everywhere else the simplifier weighs how each vertex moves, not only the shape at rest:** what each morph target does to it (seven targets, three numbers each) and the middle of the bones it hangs from. That keeps the edges the jaw and the smile need in the cheeks and chin, the ones the knuckles, elbows and knees bend along, and the ones the hair's locks swing on.
- The simplifier takes at most 32 numbers per vertex. It gets 30: normal, texture place, the bones' middle, the baked shade, and the seven targets that move skin. The two that only move the teeth are left out (the teeth are kept whole anyway). An eighth target that moves skin would not fit: merge two, or drop the shade.
- **What did not work:** keeping every vertex a morph target moves. The face is far denser than the rest (an edge every 0.0015 of the height round the eyes, 0.007 on the body), so that alone is 26,500 triangles, and with the eyes and brows 40,000: the whole budget, with nothing left for the body.
- The roughness and normal textures are halved to 1024. The colour texture is not: the face is painted in it.
- Seen side by side at five times the size a phone shows, the face in every expression, blink and mouth shape is the same to the eye; the cheek's and chin's outline shows a facet here and there. At the site's size the two can't be told apart.
- Not checked: a real phone. The model was rendered in the lab with software GL only.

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

**The laptop (`src/chibi/laptop.js`, `src/chibi/clearance.js`)**

- **The laptop is built in code** (`makeLaptop`: two rounded slabs, a keyboard and a screen drawn on canvases, about 700 triangles), not in Blender (`laptop.py`). The typing is the fingers drumming on the hand's own springs.
- **The laptop rides on the carrying hand, in the body's frame,** and stays level: it turns, hops and squashes with the body, but doesn't wobble with the wrist. It scales in from the hand on a spring, and is drawn for 3 frames at mount so its shader is compiled before it is first needed.
- **At the laptop the body turns half a radian aside** (`LAPTOP_TURN`), so the visitor sees the screen's back and the face both. Held in front, the lid covered the mouth and chin.
- **The head only goes down to the screen 0.3 s after the laptop comes out** (`HEAD_DOWN_AFTER`). Before that the hand is still leaving the chin, and the head came down onto it (the clearance check found this: 0.15 inside).
- **A question asked while the chibi is still walking in gets no laptop until it stands in its place.** Found on the real page: it peeked round the edge of the stage holding a laptop.
- **Clearance** (`clearance.js`): the head is every triangle with a corner weighted mostly to the head's bone or one under it, where the skeleton and the morph targets put it this frame. A hand's joint is inside if at least two of three rays from it cross the head's surface an odd number of times. One ray is not enough: from under the chin a ray going up enters through the open neck.
- **Reduced motion:** the laptop still comes out.

**Deploys and caches (`vite.config.js`)**

- **Each model's address carries the hash of its contents:** `/chibi-rigged.glb?v=cd1235fd23`. `vite.config.js` works the hashes out when the site is built or served, gives them to the code (`__CHIBI_MODEL_URL__`, `__CHIBI_LITE_URL__` in createChibi.js) and rewrites the two preloads in `index.html` to match. They must match to the letter, or the model is downloaded twice.
- **Why (found on 2026-12-09, at the first deploy of this work):** the models keep their names in `public/`, so a cache can't tell that one changed. The server had the new model, but Cloudflare went on serving October's at `/chibi-rigged.glb` to the new code. A model from before the face rig has no morph targets: no lids, no lips, no grin ("he's not smiling anymore"). Cloudflare keeps such a file for about two hours and tells browsers to keep it for four.
- **To see it from outside:** `curl -sI https://<site>/chibi-rigged.glb` shows `cf-cache-status: HIT` with an old `last-modified`, while the same address with any query string shows the new file. Asking for the plain address just before a deploy lands can itself put the old file in the cache.
- **The server deploys by itself** some minutes after a merge into `main` (24 the first time). What starts it is not in this repo; `deploy/deploy.sh` is what runs.

**Blender under WSL**

- EEVEE segfaults headless (EGL_BAD_MATCH) unless forced onto software GL (`GALLIUM_DRIVER=llvmpipe LIBGL_ALWAYS_SOFTWARE=1`). Previews use Cycles on the CPU (under a second at 300×400).
- `run.mjs` sets `PYTHONUNBUFFERED=1`, else output is lost when Blender crashes.
- Import with `disable_bone_shape=True`, else the importer adds a second mesh to draw bones with.
- The importer's `bone_heuristic` changes only how Blender displays bones. The exporter writes the original rest rotations back, so it can't be used to test other bone axes (`clip-proof.mjs` rewrites the axes itself instead).

**npm**

- npm 10.9 drops the `libc` fields from `package-lock.json` when it rewrites it. They were restored by hand. Check the lockfile diff after installing anything.

## What the baseline shows (what the next phases fix)


## Finished phases

### Polish, layer 1: the entrance (code only)

- **Standing still the chibi looks the same** (all 38 baseline shots are identical). The model is untouched.
- **A hand on the edge.** The fingers of the screen-right hand come over the stage's left edge 0.3 s in, before the head. Only the fingers show: the knuckles sit on the edge, the palm and thumb stay out of sight behind it, like a hand on the edge of a door. They stay there while the body leans out (in front of the chest by then), tighten on the "who's there?" beat, and let go as it steps out.
  - It is a reach, not a pose: `reachTo` bends the elbow to the spot's distance, then turns the arm at the shoulder to carry the wrist onto it, after the body is placed for the frame. `GRIP_AT` says where the knuckles go from the edge; `edgeX` finds the edge by looking back through the camera, so it follows a resize.
  - The wrist only bends so far (`WRIST_MAX`), so the hand doesn't always lie the way it's asked. Each frame the code reads where the knuckles really are from the wrist and sends the wrist where that puts them on the edge.
  - The spot is as far in front of the body as the arm reaches. That distance is eased, or the hand lunges as the edge comes within reach.
  - **First try, changed after Simone watched it (2026-12-10):** the whole hand was inside the stage, wrapped round the edge as round a pole. It read as holding an invisible rod.
- **Planned steps.** Every foot has a place each frame, on the floor or in the air.
  - A foot is set down where the body will be over it half-way through its stance, facing as the body will then. So the stride follows the speed, and round the curve a foot lands turned into it.
  - On the floor it stays exactly there: the leg is twisted until the foot points as it landed, then turned at the hip until the ball of the foot is on its spot (measured from the bones, corrected twice a frame). In the air it travels from where it stood to where it lands, leaving and meeting the floor at rest.
  - The last two steps land in their final places: a step onto the spot, and one to close. It stops and greets with no shuffle after. A foot already where it would land doesn't step.
  - The body rides at the height that puts its lower foot on the floor (measured from the bones), eased (a spring, `standS`). A foot never goes under the floor: its knee gives by what it would be under. A planted foot can be a little over it for a moment (up to 0.07 on the one step where the walk becomes the run).
- **One path, no swivel.** It used to walk straight along the screen with the body at 60 degrees, brake, then turn on the spot. Now it walks a straight line it actually faces along (`WALK_YAW`, nearly side-on), then a curve of radius `WALK_TURN` that ends in the middle facing the visitor. Position and facing both come from the distance walked. The last phase, `settle`, is only there for a foot that still has to close.
  - Walking, the curve took about 1.25 s and five steps (the last one closes the feet), turning at up to 94 degrees a second. Running (see below) the radius is 1.4, not 0.9, so that it still turns at about 100 degrees a second at most (speed over radius; not measured). **The first try was tighter** (radius 0.6: most of the turn in half a second, at 137 degrees a second, then two shuffling steps on the spot). Simone found that turn "not very normal".
  - **It starts a little further back, so a little smaller** (about 77% on a 960 x 600 stage), and grows as it comes. That is the path being real. A very wide window starts it further back still.
  - On the same stage the whole entrance takes 5.14 s at a run. Walking it took 5.83 s, and before this layer 5.56 s.
- **Head and eyes on the way in.** The head is turned a third of the way back to the visitor, so the face shows. The eyes look ahead of the face, a touch back toward the visitor: seen from the side, eyes set dead ahead look as if they glance further away still. As the curve starts the eyes find the visitor, then the head turns, then the body comes round.
  - **First try:** the eyes aimed along the path while the head was turned to the visitor, a hard sidelong glance. Simone: "his eyes are looking at its left, which is weird".
- **It runs in (2026-12-10).** Simone, once the walk was right: "maybe it's too slow. Can you make it run?" It speeds up out of the peek to `RUN_V` (2.5 a second; the walk was 1.45) and brakes to stop in the middle. On a 960 x 600 stage the way in takes 2.4 s, not 3.1.
  - **One cycle, from a walk to a run by the speed** (`run`, 0 to 1 between `WALK_V` and 0.9 `RUN_V`). The first step out and the last few in are the walk's, as before. In between: a foot is planted for less of the cycle (`STANCE` 0.6 to `RUN_STANCE` 0.32, so both feet are off the floor between steps), the steps are a little slower and much longer (`RUN_CADENCE`), the foot lands nearer the body and pushes off from further behind (`RUN_OVER`), the knee gives under the weight and the heel kicks up behind (`KNEE_STANCE_RUN`, `KNEE_SWING_RUN`).
  - Each foot keeps the share of the cycle it landed with (`st`), so a change of pace never moves a foot that is on the floor or in the air. If the pace picks up while it is planted it leaves the floor sooner.
  - **The hop** (`RUN_HOP`, 0.055): the body is lowest as the planted leg has taken the weight and highest with both feet in the air. One smooth curve. The legs only set where the bottom of it is.
  - It leans further forward, the elbows come up and the arms pump.
  - **Two rules the run needed**, both in "each foot is held to its place": the knee folds no further than leaves the foot 0.15 below the hip (higher than that the leg has two ways to the foot's place and snaps between them: jolts of 20 to 30), and a foot kicked up so far that it points at the floor keeps its twist.
  - **Tried and dropped:** leaning the whole body into the curve. The inner and outer legs then want the body at different heights, step by step.
- **Stepping out is no longer a snap.** It starts from two planted feet and speeds up from rest.
- **Weight and overlap.** The chest's twist runs a beat behind the hips', the head takes most of that twist back out so the face holds steady, and the fingers trail the swinging hands.
  - **Changed after Simone watched it again (2026-12-10):** the grip, the eyes and the turn were right and the walk felt natural, but "it feels like the whole screen is vibrating when it's walking". Two things shook the figure at every step, four times a second. The body rode exactly at the height of its taller leg, and that is the back leg, up on its toes, until the frame it lifts: the body then dropped 0.04 in two frames. And each footfall kicked the squash, the head and the shoulders. The height is now eased and the kicks are gone. The top of the head moved up and down at up to 3.2 units a second; now 0.23.
- **The key light follows the chibi**, so it has its self-shadows at the edge of the stage too. They used to sweep on halfway through the walk.
- **Reduced motion:** no entrance. The chibi is in its place with its name tag and waves, without the hop.
- Also fixed: `npm run clip-proof` pointed at a build stage that had been renamed.
- New: `npm run motion-check`, the `entrance` shot list, the peek in `clearance-check`.
- Run in real time in the lab (`?live`) with reduced motion off and on: peek, walk, settle, hop, wave; and no entrance, no hop, wave. No page errors.
- The entrance was measured on 390 x 760, 960 x 600, 1440 x 900 and 2560 x 900 stages: no foot slides, the knuckles hold, no foot under the floor.
- Not checked: a real GPU. Software rendering shows the poses, not the feel or the timing.
- Merged with `main`'s name tag change (merge 67c3076): the tag stays hidden until the chibi has stopped in the middle (main's rule, now reading this layer's phases), and the floor shadow comes up once it is out from behind the edge. The baseline shots differ from `pre-entrance` only in the tag.

### Phase 7: copy (`src/content.js`)

- Three sentences of the project's text on the site: the model's size (1.8 MB, and 0.9 MB for phones), what is animated in code (the hair and hood, the laptop), and the face (real eyelids, lips and teeth as morph targets, brows on bones; the shader draws the eyes). The old text said the shader blinks the eyelids and moves the mouth, which stopped being true with the face rig.
- **Blender and Mixamo are not mentioned, against the plan:** nothing made with either is on the site.
- `persona.md` and `backend/evals/chibi.php` are unchanged: what they say (Gemini, Tripo, Claude Code; not modelled by hand) still holds, so the eval was not rerun.

### Phase 6: the laptop (code)

- **Standing still the chibi looks the same.** One thing is new:
- **The laptop:** ask something in the chat. After 0.6 s of pondering with the hand at the chin, the chibi turns aside, a laptop pops out on one palm, and it types with the other hand, looking down the screen and glancing up now and then. It puts it away as the answer starts.
- **A stretch and yawn, a cheer and a dance were built, and taken out again** (see "Emotes and Mixamo clips: tried, taken out" above). Leaving the site alone, a compliment in the chat and three spins in a row do what they did before this phase: it dozes off, it answers, it spins.
- **The pipeline for Mixamo clips was built, tested with a stand-in clip, and taken out too** (same section).
- To see it without waiting: `npm run dev`, `/chibi-lab.html?live`, the buttons under "The laptop".
- **Different from the plan:** the laptop is made in code, not in Blender (why: "The laptop" above), and nothing keyed in Blender or taken from Mixamo is on the site.
- The old `thinking` shots hold the laptop away, so they still show the hand at the chin; the laptop has shots of its own at the end of the `baseline` and `hands` lists.
- New check: `npm run clearance-check` (hands clear of the head in every frame at the laptop: nearest 0.18).
- **Checked on the real page too** (not only the lab), at computer and phone size, typing into the real chat with its backend faked in the test browser (nothing was sent to `/api/chat`): a question during the entrance, a question once it stands, the answers, a compliment (nothing special happens), then left alone until it dozed off, then woken with the mouse. The right model was fetched at each size, and there were no page errors or shader warnings.
- Not checked: a real GPU or phone; an answer streamed by the real backend (the fake one answers in one piece).

### Phase 3: a lighter model for phones (two build stages and the loader)

- **Nothing looks different on a computer.** Phones and tablets now load a model a third the size in triangles and half the size to download (0.88 MB against 1.80 MB).
- To see it on a computer: `npm run dev`, then `/chibi-lab.html?live&model=lite`, or the site itself with `/?model=lite`. Side by side with the full one it is hard to tell apart.
- **The plan's other two fixes were not needed, so they were not built:**
  - *smooth-weights* (smoother skin weights at the shoulders and elbows): the `hands` and `baseline` shots show no crease or collapse there since Phase 1 moved the shoulders with the collarbones.
  - *hair-paint* (shading baked into the texture under the hair): the contact shading from "Looks" already darkens the forehead under the fringe, per vertex and without touching the texture.
- The plan said about 30k triangles. 40k is where the body stops showing facets: the face's folds, the inside of the mouth, the teeth and the brows are 10,200 vertices that can't go.
- Stage order now: source → cuff-weights → extra-bones → fill-holes → face-rig → bake-ao → compress → verify, then for the lighter model: lite-model → bake-ao → compress → verify.


### Phase 5: brows and expressions (a build stage and code)

- **Standing still the chibi looks the same.** The eyebrows now move, and with them the face shows what it is doing.
- **Thinking:** the brows come down and in over half-shut eyes. Before, only the lids moved.
- **As an answer starts (the "!"):** a flash of surprise: brows up, irises smaller.
- **A question mark in the answer:** one brow goes up for a second.
- **"Sorry", "unfortunately", "oops":** the inner ends of the brows go up and the smile flattens.
- **Grin:** the brows lift with it. **Asleep:** they slacken. **Woken up:** a start, with a small round mouth.
- **Peeking in, and the head-tilt fidget:** the curious brow.
- To see them: `npm run dev`, open `/chibi-lab.html?live`, press the "face" camera button, then the buttons under "Hold an expression". "think, then answer" shows them in use.
- Cost: two more joints and about 7 KB. No morph targets were added.


### Phase 4: hair and hood bounce (a build stage and code)

- **Standing still, the chibi looks the same.** The hair and the hood's rim now move after the body.
- **Hop:** the hair lifts as it drops into the crouch, is pressed down as it takes off, lifts again on the way down and bobs on landing.
- **Spin:** the hair and hood trail the turn, then swing past and settle.
- **Head turns, talking, walking in:** a small sway each time the head changes direction, and a bob with each step.
- To see it: `npm run dev`, open `/chibi-lab.html?live`, press "upper body" then "hop" or "spin". The buttons under "Hair and hood" switch the bounce off, or hold everything at the top of its swing. On the site: click the chibi (a spin), or watch the walk-in.
- With "reduce motion" set, nothing bounces.
- One change standing still, small: the hood's rim used to follow the head and shoulders a little (Mixamo's automatic weights). It now hangs from the chest and stays put when the head turns or the shoulders shrug.
- The plan had a bone for the top of the hair and two for the hood. Neither was needed: the top of the cap is where the strands are rooted, and the hood is one piece.


### Face rig: real eyelids, mouth and teeth (a build stage and the shader)

- **Standing still with its eyes open and its mouth shut, the chibi looks the same.** Everything here shows when the face moves.
- **Blink and sleep:** real upper lids come down over the eyes and close on the lower ones, with the lash line along their edge. Before, a shut eye was a thin painted line on a flat patch of skin colour.
- **Thinking and looking down:** the lids are part-way down, as lids, with the eye still showing under them.
- **Happy eyes (the wave, a high five, a spin):** both lids meet in an arch.
- **Mouth:** it opens for real. The lower lip and chin drop, the lips round for "o" and "u" and spread for "e" and "i", and inside there is a dark mouth, a tongue and teeth. Before, the open mouth was painted on the closed face.
- **Teeth:** ten upper and eight lower, each one shaped, styled as a clean white band. The upper row shows in a grin and in most open sounds; both rows show for "s", "z", "t", "d", "sh", "ch" and "i".
- **Grin (the wave, a high five, a spin):** a smile full of teeth: the corners turn up and the two rows meet.
- **Walking in:** it now looks where it's going and turns its eyes to the visitor just before it turns to face them.
- To see them: `npm run dev`, open `/chibi-lab.html?live`, press the "face" camera button, then the buttons under "Hold the face" and "Hold a mouth shape", or "think, then answer" to watch it talk.
- Phase 2's painted lids and painted mouth are gone from the shader. Its eyes (the redrawn iris and the gaze) and its mouth shapes per sound are kept.

### Phase 2: eyes that move, mouth shapes per sound (shader and code only)

- **Eyes:** they follow the pointer, arriving before the head does. They glance about a little when idle, look up and aside while thinking, stay on the visitor while talking and while walking in, and the upper lids follow a downward look.
- **The eye itself:** the iris has a darker pupil, a faint glow in its lower half and a darker rim, and the upper lid casts a soft shadow on the eye. At rest it sits exactly where the painted one did.
- **Mouth:** each letter has a shape, not just an opening: wide open for "a", rounded for "o" and "u", spread with teeth for "e" and "i", teeth on the lip for "f" and "v", shut for "m", "b" and "p". Pairs like "sh", "th", "oo" and "ee" count as one sound.
- The lids and the mouth were painted by the shader in this phase. The face rig above replaced both with geometry.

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

## Remaining

Polish layers 2 and 3 (see Status). Of what is built, this needs a person:

- The entrance on a real screen: `npm run dev` and reload Home, or `/chibi-lab.html?live`. Whether the fingers read as holding the edge, whether the eyes look right on the way in, and whether the curve and the last two steps look natural.
- A look on a real screen and a real phone (everything here was rendered with software GL): smoothness as described below, the lighter model on a phone, the laptop at page size.

## Checking each phase

- `npm run optimize-model` (it ends with verify-model) and `npm run build`.
- `npm run shots -- baseline`: states that shouldn't change must show no diff; the changed ones get reviewed by eye.
- `npm run pacer-check`, `npm run clip-proof`, `npm run clearance-check` and `npm run motion-check`.
- Smoothness needs a real screen: `npm run dev`, open the site in Chrome with the GPU on, spin and hop the chibi for 10 s, then run `__chibi.stats()` in the console. On a 120 Hz screen `screenHz` should read about 120 with `drawEvery: 1`, and nearly all of `msBetweenDraws` should fall in `7-10`.
- At the end, a full pass on the real site with `npm run dev`: entrance, chat with the preset chips (thinking, laptop, talking, aha), idle, sleep and wake, high five, phone size.
