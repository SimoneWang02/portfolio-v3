import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { addFace } from "./face.js";
import { TARGETS, sealOf, teethWeights, teethMeeting } from "./face-parts.js";
import { LOOKS, lookUniforms, LOOK_UNIFORM } from "./looks.js";
import { rigBone, poseBone } from "./rig.js";
import { createPacer } from "./pacer.js";
import { rigHand, poseHand, HANDS, HAND_KEYS } from "./hands.js";
import { spring, stepSpring } from "./spring.js";
import { rigJiggle, stepJiggle } from "./jiggle.js";
import { JIGGLE } from "./jiggle-parts.js";
import { visemeFor, durationOf, paceFor, isSelfWord, isSorryWord } from "./speech.js";
import { makeLaptop } from "./laptop.js";
import { rigClearance, handClearance } from "./clearance.js";
import { EXPRESSIONS, rigBrows, newLook, stepLook, poseBrows } from "./expressions.js";
import { restFrames, bindClip } from "./clips.js";
import { NAME } from "../content.js";

// The models' addresses, each with the hash of its contents (/chibi-rigged.glb?v=...: vite.config.js fills
// these in), so that no cache can hand an old model to this code.
const MODEL_URL = __CHIBI_MODEL_URL__; // Tripo mesh + Mixamo rig + face parts, webp textures + meshopt (1.8 MB)
const LITE_URL = __CHIBI_LITE_URL__; // the same with about a third of the triangles (scripts/lite-model.mjs)
const HEADSET_URL = __CHIBI_HEADSET_URL__; // the headphones (scripts/headset.mjs), for either model
// Touch screens (phones, tablets) get the lighter model: less to download, and less for a small GPU to skin
// and morph every frame. index.html preloads by the same test. ?model=lite or ?model=full in the address
// picks one by hand.
function modelUrl() {
  const asked = new URLSearchParams(location.search).get("model");
  const lite = asked === "lite" || (asked !== "full" && matchMedia("(pointer: coarse)").matches);
  return lite ? LITE_URL : MODEL_URL;
}

// face uniforms (driven every frame). There's only ever one chibi, so these live at module level
// alongside the cached model whose material references them.
const faceU = {
  uBMin: { value: new THREE.Vector3() }, uBMax: { value: new THREE.Vector3(1, 1, 1) },
  // how far three of the face's morph targets are applied (the shader paints along with them; see face.js)
  uBlink: { value: 0 },  // eyesBlink: the upper lids down
  uHappy: { value: 0 },  // eyesHappy: both lids meeting in an arch
  uMouth: { value: 0 },  // jawOpen
  uGaze: { value: new THREE.Vector2() }, // where the irises sit from their painted place (fractions of the height; + right, up)
  uIris: { value: 1 },   // the irises' size (1: as painted; an expression changes it)
  ...lookUniforms(),     // how each material catches the light (looks.js)
};

// the face's morph targets (scripts/face-rig.mjs; names in face-parts.js): the mesh's influences, and each
// target's place in them
let faceRig = null; // { influences, at: { eyesBlink: 0, ... } }
// how the mouth uses them: the jaw's share of its full drop for the widest spoken sound
const JAW_TALK = 0.8;
// A grin is a smile full of teeth: how far the jaw opens for it, how far the corners turn up, and the share
// of the opening each row of teeth fills (the two rows meet, with a hairline between them)
const GRIN = { jaw: 0.6, smile: 0.85, ...teethMeeting(0.6) };
const OH_JAW = 0.3;   // how far the jaw opens for a surprised "oh"

// --- the laptop (laptop.js): out once an answer has taken LAPTOP_AFTER seconds of thinking ---
const LAPTOP_AFTER = 0.6;
const HEAD_DOWN_AFTER = 0.3;                      // seconds from the laptop coming out to the head going down to it
const LAPTOP_TURN = 0.5;                          // the body turns this far aside to work on it (rad)
// the screen-left arm carries it on an upturned palm; the other hand types
const CRADLE = { out: -0.05, fwd: 0.3, bend: 1.3, twist: -1.25, push: 0.5, hand: "offer" };
const TYPING = { out: 0.05, fwd: 0.42, bend: 1.5, curl: -0.35, twist: 1.1, push: 0.5 };
// where the middle of the keyboard sits from the carrying hand's wrist, in the body's frame
const LAPTOP_AT = new THREE.Vector3(0.2, 0.05, 0.17);

// --- the headphones (loadHeadset): on while a song is playing. They appear over the head, where the name tag is
// (it ducks out of their way first), and come down onto it ---
// (lengths in the model's own units, as they are built in: the chibi is 0.98 tall there)
const HEADSET_LIFT = 0.42;    // how far above the head they appear: clear of the hair
const HEADSET_IN = 0.15;      // they have grown to full size by this far through the way down
const HEADSET_OPEN = 0.42;    // on the way down they are pulled this much wider, to pass the hair, and close onto the ears
const TAG_LIFT = 0.05;        // the name tag sits just over the hair: this much higher while they are on
// listening: with them on and nothing else to do, it nods along, and notes drift up beside the head
const GROOVE_BPM = 100;       // shortcut: a fixed beat, as the now-playing API gives no tempo; follow the song's if it ever does
const GROOVE_NOD = 0.07;      // the head dips this far on each beat (rad)
const GROOVE_SWAY = 0.03;     // and rolls this far to each side, over two beats (rad)
const GROOVE_DIP = 0.006;     // the body sinks this far with the head

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// orientation of a hand frame: fingers along `f`, palm facing `n`
const _m = new THREE.Matrix4(), _f = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3();
function handFrame(f, n, out) {
  _f.copy(f).normalize();
  _n.copy(n).addScaledVector(_f, -_n.dot(_f)).normalize();
  return out.setFromRotationMatrix(_m.makeBasis(_f, _n, _s.crossVectors(_f, _n)));
}

function rigArm(model, side) {
  const clav = rigBone(model, `mixamorig${side}Shoulder`); // collarbone: lifts and pushes the shoulder itself
  const arm = rigBone(model, `mixamorig${side}Arm`), fore = rigBone(model, `mixamorig${side}ForeArm`);
  const hand = rigBone(model, `mixamorig${side}Hand`);
  const a = arm.bone.getWorldPosition(new THREE.Vector3()), b = fore.bone.getWorldPosition(new THREE.Vector3());
  const dir = b.clone().sub(a).normalize();             // rest (A-pose) upper-arm direction
  const h = hand.bone.getWorldPosition(new THREE.Vector3());
  const foreDir = h.clone().sub(b).normalize();           // rest forearm direction
  const fingers = rigHand(model, side);
  return {
    clav, clavQ: new THREE.Quaternion(), // clavQ: the collarbone's current turn (model space; see poseShoulder)
    arm, fore, hand, dir, foreDir, fingers,
    handRest: hand.bone.getWorldQuaternion(new THREE.Quaternion()),          // model space
    palmRestInv: handFrame(fingers.axis, fingers.palm, new THREE.Quaternion()).invert(), // the hand's own frame at rest: which way its fingers point and its palm faces
    len: a.distanceTo(b) + b.distanceTo(h),             // shoulder -> wrist
    upper: a.distanceTo(b), lower: b.distanceTo(h), bend0: dir.angleTo(foreDir), // (bend0: the elbow's bend as modelled)
    sign: Math.sign(dir.x),                             // +1: arm on the screen-right side
    elbowAxis: new THREE.Vector3().crossVectors(dir, Z).normalize(), // +angle bends the forearm forward
  };
}

function rigLeg(model, side) {
  const up = rigBone(model, `mixamorig${side}UpLeg`), knee = rigBone(model, `mixamorig${side}Leg`);
  const foot = rigBone(model, `mixamorig${side}Foot`);
  const pos = (r) => r.bone.getWorldPosition(new THREE.Vector3());
  const a = pos(up), b = pos(knee), c = pos(foot);
  const ball = model.getObjectByName(`mixamorig${side}ToeBase`), toe = ball.getWorldPosition(new THREE.Vector3());
  return {
    up, knee, foot, ball,
    thigh: a.distanceTo(b), shin: b.distanceTo(c),
    toe: Math.hypot(toe.z - c.z, c.y - toe.y),  // ankle -> ball of the foot, the pivot when the heel lifts
    sign: Math.sign(a.x),                        // +1: leg on the screen-right side
    rest: [toe.x, toe.z],                        // the ball of the foot, standing: beside and ahead of the middle
    floor: toe.y,                                // and that far off the floor
  };
}

// 3D name tag: a thick white pill with the name printed on the front and back (so it still reads
// mid-spin). White on a near-white page, it would melt into it: a hairline runs round its edge and a faint halo
// sits behind it, as on the page's cards. Sized to the text as the browser measures it right now (see makeNameTag).
function buildNameTag(text, maxAnisotropy) {
  const H = 0.25, D = 0.06, PAD = 0.11, TEXT_H = 0.172, BEVEL = 0.015;    // world units
  const INK = 0x1e1b4b;  // --ink: the hairline and the halo
  const PX = 1024;  // canvas pixels per world unit: ~2x what a 2x-DPR desktop shows, so text stays crisp
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = `700 ${TEXT_H * PX}px Fredoka, system-ui, sans-serif`;
  ctx.font = font;
  const W = ctx.measureText(text).width / PX + PAD * 2;
  canvas.width = Math.ceil(W * PX); canvas.height = Math.ceil(H * PX);
  ctx.font = font; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent2").trim();
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + TEXT_H * PX * 0.06);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;

  // rounded-rect (pill) outline, extruded for thickness
  const r = H / 2, w = W / 2 - r;
  const shape = new THREE.Shape();
  shape.moveTo(-w, -r); shape.lineTo(w, -r);
  shape.absarc(w, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-w, r);
  shape.absarc(-w, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const pillGeo = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 3, curveSegments: 24 });
  pillGeo.translate(0, 0, -D / 2);
  const pillMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
  const textGeo = new THREE.PlaneGeometry(W, H);
  const textMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });

  // The hairline: a slightly bigger pill of which only the inside of the far wall is drawn. It is drawn after the
  // pill, so that all but its edge is hidden behind the pill, and before the name (renderOrder): the name's plane
  // is a rectangle, clear at its corners but still in front there, and would hide the line round the pill's ends.
  const RIM = 0.005;
  const rimMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.1, side: THREE.BackSide, depthWrite: false });
  const rim = new THREE.Mesh(pillGeo, rimMat);
  rim.scale.set(1 + 2 * RIM / (W + 2 * BEVEL), 1 + 2 * RIM / (H + 2 * BEVEL), 1 + 2 * RIM / (D + 2 * BEVEL));
  rim.renderOrder = -1;
  // The halo: the pill's outline, blurred, on a plane right behind it (set further back or lower, it slides out to
  // one side as the head turns). Only the outline's shadow lands on the canvas: the outline itself is drawn a
  // canvas-width to the left.
  const SPREAD = 0.1, HALO_PX = 256;
  const haloCanvas = document.createElement("canvas");
  haloCanvas.width = Math.ceil((W + 2 * SPREAD) * HALO_PX); haloCanvas.height = Math.ceil((H + 2 * SPREAD) * HALO_PX);
  const g = haloCanvas.getContext("2d"), hr = H / 2 * HALO_PX, x0 = SPREAD * HALO_PX - haloCanvas.width, cy = haloCanvas.height / 2;
  g.shadowColor = "#1e1b4b"; g.shadowBlur = SPREAD * HALO_PX * 0.6; g.shadowOffsetX = haloCanvas.width;
  g.beginPath();
  g.arc(x0 + hr, cy, hr, Math.PI / 2, Math.PI * 1.5);
  g.arc(x0 + W * HALO_PX - hr, cy, hr, -Math.PI / 2, Math.PI / 2);
  g.fill();
  const haloTex = new THREE.CanvasTexture(haloCanvas), haloGeo = new THREE.PlaneGeometry(W + 2 * SPREAD, H + 2 * SPREAD);
  const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.14, depthWrite: false });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.z = -D / 2 - BEVEL - 0.002;
  halo.renderOrder = -2;

  const group = new THREE.Group();
  group.add(new THREE.Mesh(pillGeo, pillMat), rim, halo);
  const front = new THREE.Mesh(textGeo, textMat);
  front.position.z = D / 2 + BEVEL + 0.001;
  const back = new THREE.Mesh(textGeo, textMat);
  back.position.z = -front.position.z; back.rotation.y = Math.PI;
  group.add(front, back);
  return {
    group,
    dispose() { for (const x of [pillGeo, pillMat, textGeo, textMat, tex, rimMat, haloTex, haloGeo, haloMat]) x.dispose(); },
  };
}

// The name tag: built at once, and again when the Fredoka web font has loaded. Until then the browser measures and
// draws the name in a fallback font, and a pill sized for that one leaves the real name too much or too little room.
function makeNameTag(text, maxAnisotropy) {
  const group = new THREE.Group();
  let built = buildNameTag(text, maxAnisotropy), disposed = false;
  group.add(built.group);
  document.fonts?.load("700 1em Fredoka").then(() => {
    if (disposed) return;
    group.remove(built.group); built.dispose();
    built = buildNameTag(text, maxAnisotropy);
    group.add(built.group);
  }, () => {});
  return { group, dispose() { disposed = true; built.dispose(); } };
}

// Load + prepare the model once; navigating away and back to the landing page reuses it.
let modelPromise = null;
const progressListeners = new Set();
function loadModel() {
  if (modelPromise) return modelPromise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  modelPromise = new Promise((resolve, reject) => {
    loader.load(modelUrl(), (gltf) => {
      const model = gltf.scene;
      // normalize: height 2, feet on ground, centered
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      model.scale.setScalar(2 / size.y);
      const box2 = new THREE.Box3().setFromObject(model);
      const c = box2.getCenter(new THREE.Vector3());
      model.position.sub(new THREE.Vector3(c.x, box2.min.y, c.z));
      model.updateMatrixWorld(true);

      model.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;   // self-shadowing: the texture has no baked lighting
        o.frustumCulled = false;                 // bounds don't follow the bones
        // face effects work in the mesh's own bind-pose space: its bounding box, from the base positions only
        // (geometry.computeBoundingBox() would stretch it to fit every morph target, so adding a morph that
        // reaches past the mesh would shift every face landmark)
        const box = new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position);
        faceU.uBMin.value.copy(box.min); faceU.uBMax.value.copy(box.max);
        // matte, no metal; keep the roughness map and full-strength normal map for surface detail
        const m = o.material;
        m.metalness = 0;
        m.metalnessMap = null;
        if (o.geometry.attributes._ao) m.defines = { ...m.defines, USE_BAKED_AO: "" }; // contact shading baked into the vertices
        if (o.geometry.attributes._part) m.defines = { ...m.defines, USE_FACE_PARTS: "" }; // the inside of the mouth is marked
        addFace(m, faceU);
        const d = o.morphTargetDictionary;
        if (d && TARGETS.every((name) => name in d)) faceRig = { influences: o.morphTargetInfluences, at: d };
      });
      model.userData.rest = restFrames(model); // every bone's rest pose, for clips (clips.js)
      model.userData.jiggle = rigJiggle(model); // the hair and the hood, on springs (jiggle.js)
      model.userData.brows = rigBrows(model);   // the eyebrows (expressions.js)
      const arms = [rigArm(model, "Left"), rigArm(model, "Right")];
      const legs = [rigLeg(model, "Left"), rigLeg(model, "Right")];
      // what is worn on the head (the headphones) goes in here: it lies in the model's own space while the head is
      // at rest, and the head carries it from then on
      const headMount = new THREE.Group();
      model.add(headMount);
      model.getObjectByName("mixamorigHead").attach(headMount);
      model.userData.rig = {
        hips: rigBone(model, "mixamorigHips"),
        spines: [rigBone(model, "mixamorigSpine"), rigBone(model, "mixamorigSpine1")],
        neck: rigBone(model, "mixamorigNeck"),
        head: rigBone(model, "mixamorigHead"),
        spine: rigBone(model, "mixamorigSpine2"),
        legs, // walked on during the entrance
        legLen: legs[0].thigh + legs[0].shin,
        headMount,
        // head's rest pose in the model's parent space (the model isn't parented yet), for the name tag
        headRest: {
          pos: model.getObjectByName("mixamorigHead").getWorldPosition(new THREE.Vector3()),
          q: model.getObjectByName("mixamorigHead").getWorldQuaternion(new THREE.Quaternion()),
        },
        right: arms.find((a) => a.sign > 0), // screen-right arm
        left: arms.find((a) => a.sign < 0),  // screen-left arm
      };
      progressListeners.clear();
      resolve(model);
    }, (e) => {
      if (e.total) progressListeners.forEach((fn) => fn(e.loaded / e.total));
    }, (err) => {
      modelPromise = null; // allow a retry on the next mount
      reject(err);
    });
  });
  return modelPromise;
}

// The headphones: fetched the first time a song is playing, and kept on the model after that (model.userData.headset).
// They are modelled in the chibi's own space, where they sit on its head at rest (scripts/blender/headset.py). Here they
// hang in a group at their own middle, to be lifted off and pulled wider about it (see placeAttachments).
let headsetPromise = null;
function loadHeadset(model) {
  headsetPromise ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(HEADSET_URL).then((gltf) => {
    const group = new THREE.Group(), middle = new THREE.Box3().setFromObject(gltf.scene).getCenter(new THREE.Vector3());
    gltf.scene.position.copy(middle).negate();
    gltf.scene.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    group.add(gltf.scene);
    group.position.copy(middle);
    group.visible = false;
    model.userData.rig.headMount.add(group);
    model.userData.headset = { group, middle };
  }).catch((err) => {
    console.error(err);
    headsetPromise = null; // (bare-headed for now: the next song tries again)
  });
  return headsetPromise;
}

// scratch objects for posing
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

// shoulder pose: the collarbone turns to `lift` the shoulder joint (1: a full shrug) and `push` it forward
// (-1: pulled back). Call before poseArm, which reads the turn.
const SHOULDER_LIFT = 0.3, SHOULDER_PUSH = 0.25; // rad at lift / push = 1
function poseShoulder(a, lift, push) {
  a.clavQ.setFromAxisAngle(Z, a.sign * lift * SHOULDER_LIFT).multiply(_q.setFromAxisAngle(Y, -a.sign * push * SHOULDER_PUSH));
  poseBone(a.clav, a.clavQ);
}

// arm pose: `out` = angle from straight down (outward), `fwd` = raise forward, `bend` = elbow bend (forward),
// `curl` = elbow bend in the screen plane (+ swings the forearm outward and up: toward the head when the arm is
// raised; - swings a hanging arm's forearm in across the body), `twist` = forearm roll (radians)
// (poses may also carry the shoulder's `lift` and `push`, see poseShoulder)
function poseArm(a, { out, fwd, bend, curl = 0, twist = 0 }) {
  _v.set(a.sign * Math.sin(out), -Math.cos(out), 0);
  _q.setFromUnitVectors(a.dir, _v);                    // lower from the A-pose
  _q2.setFromAxisAngle(X, -fwd);                       // then swing forward
  // the collarbone's turn is taken back out, so the arm points where the pose says however the shoulder is
  // held: lifting a shoulder moves the arm's root, without swinging the whole arm
  poseBone(a.arm, _q2.multiply(_q).premultiply(_q3.copy(a.clavQ).invert()));
  _q.setFromAxisAngle(Z, curl * a.sign)
    .multiply(_q2.setFromAxisAngle(a.elbowAxis, bend))
    .multiply(_q3.setFromAxisAngle(a.foreDir, twist * a.sign));
  poseBone(a.fore, _q);
}

// hold a hand on a spot (world): the elbow bends to the spot's distance from the shoulder, then the arm turns at
// the shoulder to carry the wrist onto it. `w`: how far to go, from the arm's own `pose` (0) to the spot (1).
// (Call once the body is placed for the frame; it poses the arm again.)
const _sh = new THREE.Vector3(), _to = new THREE.Vector3(); // (its own: poseArm uses the shared ones)
function reachTo(a, pose, spot, w) {
  a.arm.bone.getWorldPosition(_sh);
  const d = THREE.MathUtils.clamp(_sh.distanceTo(spot), 0.3 * a.len, 0.98 * a.len);
  const bend = Math.PI - Math.acos((a.upper ** 2 + a.lower ** 2 - d * d) / (2 * a.upper * a.lower)) - a.bend0;
  poseArm(a, { ...pose, bend: pose.bend + (bend - pose.bend) * w });
  a.hand.bone.getWorldPosition(_to).sub(_sh).normalize();
  _q2.identity().slerp(_q.setFromUnitVectors(_to, _v3.copy(spot).sub(_sh).normalize()), w); // the turn, in the world
  a.clav.bone.getWorldQuaternion(_q3);
  a.arm.bone.quaternion.premultiply(_q.copy(_q3).invert().multiply(_q2).multiply(_q3));
}

// leg pose: `hip` swings it forward, `roll` out to the screen-right side, `turn` twists it about the upright
// (rad); `knee` bends it, and the foot is kept flat to the floor but for `toes` (+ toes down)
function poseLeg(lg, { hip, knee, toes, roll, turn }) {
  poseBone(lg.up, _q.setFromAxisAngle(Y, turn).multiply(_q2.setFromAxisAngle(Z, roll)).multiply(_q3.setFromAxisAngle(X, -hip)));
  poseBone(lg.knee, _q.setFromAxisAngle(X, knee));
  poseBone(lg.foot, _q.setFromAxisAngle(X, hip - knee).multiply(_q2.setFromAxisAngle(Z, -roll)).multiply(_q3.setFromAxisAngle(X, toes)));
}

// talking gestures: [screen-left arm, screen-right arm] (see poseArm)
// (fwd + bend ~1.6 holds the forearm level, at about waist height)
const REST = { out: 0.3, fwd: 0.2, bend: 0.5 };
const LOW = { out: 0.26, fwd: 0.15, bend: 0.45 };
// (`twist` rolls the forearm: - turns the palm up; `hand`: the fingers' pose, one of HANDS in hands.js,
// relaxed if not given)
const EXPLAIN = { out: 0.35, fwd: 0.45, bend: 1.15, twist: -1.1, push: 0.5, hand: "offer" };              // palm up, offering the point
const OPEN = { out: 0.85, fwd: 0.35, bend: 0.9, twist: -0.9, lift: 0.25, push: -0.3, hand: "open" };      // palms forward and up
const PRESENT = { out: 0.2, fwd: 0.5, bend: 1.1, twist: -0.8, push: 0.6, hand: "offer" };                 // palms toward each other, half up
const SHRUG = { out: 0.75, fwd: 0.25, bend: 1.3, twist: -1.3, lift: 1, hand: "open" };                    // palms up
const GESTURES = {
  rest: [REST, REST],
  explainL: [EXPLAIN, LOW],                                           // one hand out, explaining
  explainR: [LOW, EXPLAIN],
  open: [OPEN, OPEN],                                                 // arms open wide, chest out
  present: [PRESENT, PRESENT],                                        // both hands forward
  // hand on the chest, palm to it ("I", "my"): the forearm swung up across the body
  chest: [{ out: 0.45, fwd: 0.4, bend: 0.8, curl: -2.3, twist: 0.9, lift: 0.2, push: 0.4, hand: "flat" }, LOW],
  shrug: [SHRUG, SHRUG],                                              // on a question: shoulders up
};
const TALK_GESTURES = ["explainL", "explainR", "open", "present", "rest"];

// turn the wrist so the palm faces `palmDir` with the fingers pointing up, or along `fingers` (model space),
// blended by `w`; `tilt` leans the fingers outward (+) / inward (-). Most of the turn's roll about the forearm goes to the
// forearm (FORE_ROLL): twisted at the wrist alone, the skin there wrings thin (the cuffs are pinned to the
// forearm, see scripts/cuff-weights.mjs), while the round sleeve hides the roll. The wrist's bend is capped
// (WRIST_MAX, rad): bent much further, the heel of the palm folds into the cuff and its hem pokes through.
const FORE_ROLL = 0.75, WRIST_MAX = 1.1;
const _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion(), _q6 = new THREE.Quaternion();
const _up = new THREE.Vector3(), _axis = new THREE.Vector3();
function aimPalm(model, a, palmDir, w, tilt = 0, fingers) {
  if (fingers) _up.copy(fingers); else _up.set(a.sign * (0.25 + tilt), 1, 0); // fingers up, a little outward
  handFrame(_up, palmDir, _q3).multiply(a.palmRestInv).multiply(a.handRest); // wanted, model space
  model.getWorldQuaternion(_q5).invert().multiply(a.fore.bone.getWorldQuaternion(_q2)); // forearm, model space
  _q5.invert().multiply(_q3);                                           // -> hand's local rotation
  _q4.copy(a.hand.rest).slerp(_q5, w);
  // swing-twist: the turn (hand rest -> wanted, in the forearm's frame) = the wrist's bend * a roll about the forearm
  _q3.copy(a.hand.rest).invert().premultiply(_q4);
  _axis.copy(a.hand.bone.position).normalize();                         // forearm axis, in its own frame
  const d = _q3.x * _axis.x + _q3.y * _axis.y + _q3.z * _axis.z;
  _q5.set(_axis.x * d, _axis.y * d, _axis.z * d, _q3.w).normalize();    // roll
  _q3.multiply(_q2.copy(_q5).invert());                                 // bend
  const bend = 2 * Math.acos(Math.min(1, Math.abs(_q3.w)));
  if (bend > WRIST_MAX) _q3.slerp(_q2.identity(), 1 - WRIST_MAX / bend);
  _q6.copy(_q5).slerp(_q2.identity(), 1 - FORE_ROLL);
  a.fore.bone.quaternion.multiply(_q6);                                 // roll the forearm about its axis...
  // ...and the wrist takes the rest of the roll and the (capped) bend
  a.hand.bone.quaternion.copy(_q6.invert()).multiply(_q3).multiply(_q5).multiply(a.hand.rest);
}

// ---------- entrance choreography ----------
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const EASE = {
  io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2), // ease in-out (cubic)
  o: (x) => 1 - (1 - x) ** 3,                                     // ease out: fast, then settling
  i: (x) => x * x * x,                                            // ease in: accelerating
  s: (x) => (1 - Math.cos(Math.PI * x)) / 2,                      // ease in-out, gentler: no sudden change of pace half-way
  bo: (x) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2,         // ease out, overshooting ~8% then settling
};
// keyframe track: [[time, value, ease of the segment arriving at this key], ...]
function track(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, ease = "io"] = keys[i];
    if (t < t1) { const [t0, v0] = keys[i - 1]; return v0 + (v1 - v0) * EASE[ease]((t - t0) / (t1 - t0)); }
  }
  return keys[keys.length - 1][1];
}
// The peek (s): a slow, cautious lean out until the eyes clear the edge (overshooting a little); a glance
// ahead, then spotting the visitor, with a curious head tilt, a blink and a grin. `lean` is the sideways
// lean (rad, spread from the ankles up through the spine), `slide` a half-step toward the edge, `look`
// the head's turn toward the visitor.
const PEEK = {
  lean: [[0, 0], [0.4, 0], [1.45, 0.46, "bo"], [2.7, 0.48]],
  slide: [[0, 0], [0.4, 0], [1.45, 0.3, "io"]],
  look: [[0, -0.25], [1.1, -0.25], [1.45, -0.05], [1.8, -0.42, "o"], [2.7, -0.34]],
  tilt: [[0, 0], [1.85, 0], [2.25, -0.2], [2.7, -0.14]],                  // curious head tilt
};
// The hand on the edge: the screen-right hand's fingers come over the stage's edge before the head does, and
// hold on there while it leans out. Only the fingers show: the knuckles sit on the edge, the palm and thumb
// stay out of sight behind it, as a hand holds the edge of a door. GRIP_AT: where the knuckles are, from the
// edge at the chibi's depth (x: into the stage, y: height, z: in front of the body, clear of the chest once
// it has leaned out: nearer than that while the arm can't reach so far); `palm`: from wrist to knuckles;
// `fingers`: the way they point. GRIP: the arm's own pose meanwhile (reachTo does the rest).
const GRIP_AT = { x: -0.01, y: 0.82, z: 0.3, palm: 0.12, fingers: new THREE.Vector3(1, 0, 0.25).normalize() };
const GRIP = { out: 1.1, fwd: 0.6, bend: 0.5, lift: 0.25, push: 0.5 };
const PEEK_OUT = 2.7, PEEK_YAW = 0.35;  // when it steps out; body turned a little toward the middle meanwhile
const HIDE = 0.55, SLIDE = 0.3;         // how far past the stage's edge it waits (the big head just hidden); the peek's half-step
// The way in: a straight line, the body turned WALK_YAW from facing the visitor (so the face still shows), then
// a curve of radius WALK_TURN round to face them, arriving dead center. It faces the way it walks all along:
// its own steps bring it round, with no turn on the spot at the end.
const WALK_YAW = 1.5, WALK_TURN = 1.4;
// It runs in: up to RUN_V, then brakes to stop dead center. Below WALK_V its steps are a walk's (the first
// one out and the last few in); between the two the walk turns into the run, and back.
const WALK_V = 1.45, CADENCE = 2.1;        // walking pace: units/s, and cycles/s at that pace
const RUN_V = 2.5, RUN_CADENCE = 1.9;      // the run's
const WALK_ACC = 3.2, WALK_DEC = 3.2;        // units/s²: speeding up, braking
// fraction of the cycle a foot is planted. At a run it's under half: both feet are off the floor between steps
const STANCE = 0.6, RUN_STANCE = 0.32;
const RUN_OVER = 0.35;   // how far through a run's step the body is over the planted foot (a walk's: halfway)
const RUN_HOP = 0.055, RUN_LOW = 0.6;   // how much higher the body rides between a run's steps than at its lowest, that far through a foot's time on the floor

// knee bend through the cycle (× stride size): never locked straight, so the walk stays soft and bouncy.
// Planted: lands with a soft knee, sinks into it taking the weight, rises over the foot, bends for the push-off.
// Swinging: folds right up to lift the foot clear, then reaches out to land.
const KNEE_STANCE = [[0, 0.25], [0.2, 0.45, "s"], [0.5, 0.28, "s"], [1, 0.6, "s"]];
const KNEE_SWING = [[0, 0.6], [0.35, 1.4, "s"], [1, 0.25, "s"]];
// At a run. Planted: the knee gives under the weight (by about the hop's height, so the foot stays on the
// floor as the body dips) and pushes off nearly straight. Swinging: the heel kicks up behind, then reaches.
// (It folds deepest as the foot passes under the body, and no deeper than this: a foot kicked up to the hip's
// height while the thigh is still behind has no one way down to its place, and the leg snaps between two.)
const KNEE_STANCE_RUN = [[0, 0.35], [0.55, 0.52, "s"], [1, 0.25, "s"]];
const KNEE_SWING_RUN = [[0, 0.25], [0.5, 1.55, "s"], [1, 0.35, "s"]];

// one leg's pose at walk phase `ph` (0..1, heel strike at 0) for stride amplitude A (rad), planted for the
// first `st` of the cycle, `run` of the way from a walk to a run:
// hip swing (+ forward), knee bend, extra foot pitch (+ toes down) on top of keeping the foot flat.
// (The hip here is the even cycle's, for the arms to swing against: the legs' own come from where the feet belong, see "each foot is held to its place" in update.)
const _leg = { hip: 0, knee: 0, toes: 0 };
function gaitLeg(ph, A, st = STANCE, run = 0) {
  const g = Math.min(1.2, A / 0.45);              // stride size relative to a full walking stride
  const heel = 0.25 * (1 - 0.8 * run);            // (a run lands nearly flat-footed)
  const knee = (walk, ran, x) => { const k = track(walk, x); return k + (track(ran, x) - k) * run; };
  if (ph < st) {                                  // planted: the body vaults over the foot
    const s = ph / st;
    _leg.hip = A * (1 - 2 * s);
    _leg.knee = g * knee(KNEE_STANCE, KNEE_STANCE_RUN, s);
    // lands on the heel and rolls flat, then the heel peels up for the push-off
    _leg.toes = g * (0.55 * smooth((s - 0.6) / 0.4) - heel * (1 - smooth(s / 0.15)));
  } else {                                        // swinging through: knee folds to clear the floor
    const u = (ph - st) / (1 - st);
    _leg.hip = -A * Math.cos(Math.PI * u);
    // (a step too small to fold the knee much still picks the foot up)
    _leg.knee = g * knee(KNEE_SWING, KNEE_SWING_RUN, u) + 0.35 * Math.sin(Math.PI * u) * Math.max(0, 1 - 2 * g);
    _leg.toes = g * (0.55 * (1 - smooth(u / 0.3)) - heel * smooth((u - 0.55) / 0.45)); // toes up to meet the floor
  }
  return _leg;
}

const GRAVITY = 16, HOP_H = 0.35;  // a full-power hop: 0.35 units high, ~0.4 s in the air

const ARM_KEYS = ["out", "fwd", "bend", "curl", "twist"];
const _js = spring(); // scratch for springPose
// spring each joint angle of `cur` (velocities in `vel`) toward `target`
function springPose(cur, vel, target, freq, zeta, dt) {
  for (const key of ARM_KEYS) {
    _js.x = cur[key]; _js.v = vel[key];
    stepSpring(_js, target[key] ?? 0, freq, zeta, dt);
    cur[key] = _js.x; vel[key] = _js.v;
  }
}

// seedable PRNG (mulberry32) for the dev lab, so a scripted sequence plays out the same every run
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mounts the chibi into `container` (which must be position: relative/absolute/fixed).
 * `mini`: start in the small companion framing (see setMini).
 * `headset`: start with the headphones on (see setHeadset).
 * `lab`: dev only (chibi-lab.html): no entrance, and time stands still until window.__chibi.step() moves it.
 * Returns controls for the chat to drive, plus dispose().
 */
export function createChibi(container, { mini = false, headset = false, lab = false, onProgress, onLoaded, onError } = {}) {
  let disposed = false;
  let width = container.clientWidth || 1, height = container.clientHeight || 1;
  let rand = Math.random; // seeded in the lab

  // ---------- scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  // the full-size canvas covers the whole window: at a Retina 2x that's ~6M pixels to draw every frame, more
  // than a laptop GPU keeps up with, so big canvases get a pixel budget instead (the mini box stays at 2x)
  const MAX_PIXELS = 3.5e6;
  const pixelRatio = () => Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(MAX_PIXELS / (width * height))));
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps skin tones true (ACES muddies them)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // soft studio reflections so PBR surfaces don't go dark/blotchy
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.04).texture;
  room.dispose(); // only needed to bake the env map
  scene.environment = envMap;
  scene.environmentIntensity = 0.45;

  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
  camera.position.set(0, 1.1, 5.2);

  // The texture is flat albedo (no baked shading), so the lights do the modelling: a warm key from
  // above-right that casts soft shadows (hair on forehead, arms on hoodie), a weaker cool fill, and a
  // lilac rim to separate the dark hair/hoodie from the background.
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe9d5ff, 0.55));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.4);
  key.position.set(2, 4, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.6, bottom: -0.2, near: 0.5, far: 12 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  scene.add(key, key.target); // (both follow the chibi: see update)
  const fill = new THREE.DirectionalLight(0xe0f2fe, 0.7); // front-left fill, keeps the shadow side readable
  fill.position.set(-3, 1.5, 3); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xc4b5fd, 2.0);
  rim.position.set(-2.5, 3, -3); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xfbcfe8, 1.2);
  rim2.position.set(3, 2, -2.5); scene.add(rim2);

  // soft blob shadow on the "floor", shrinks while hopping
  const blobCanvas = document.createElement("canvas");
  blobCanvas.width = blobCanvas.height = 128;
  const g2 = blobCanvas.getContext("2d");
  const grad = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(30,27,75,0.35)"); grad.addColorStop(1, "rgba(30,27,75,0)");
  g2.fillStyle = grad; g2.fillRect(0, 0, 128, 128);
  const blobTex = new THREE.CanvasTexture(blobCanvas);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.7),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.002;
  scene.add(blob);

  // rig: root (position/hop) -> body (rotation/squash) -> model
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body); scene.add(root);

  // name tag floats above the head, rigidly following it (placed every frame; see animate)
  const TAG_Y = 2.2;          // height above the feet in the rest pose
  const tag = makeNameTag(NAME, renderer.capabilities.getMaxAnisotropy());
  tag.group.visible = false;  // until the model is in
  scene.add(tag.group);

  let model = null;

  const timers = new Set();
  function later(fn, ms) {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  }

  const progressFn = (f) => onProgress?.(f);
  progressListeners.add(progressFn);
  loadModel().then((m) => {
    if (disposed) return;
    model = m;
    // sharper textures where a surface is seen at a slant (the sides of the head, the sleeves). 8x is as far
    // as it shows; set before the first draw, so the textures are only uploaded once.
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const key of ["map", "normalMap", "roughnessMap"]) {
        const tex = o.material[key];
        if (tex && tex.anisotropy !== aniso) { tex.anisotropy = aniso; tex.needsUpdate = true; }
      }
    });
    body.add(model);
    laptop = makeLaptop(aniso);
    body.add(laptop.group);
    if (headsetOn) loadHeadset(model);
    onLoaded?.();
    if (lab) tagS.x = 1;      // the lab starts standing in the middle; scripts trigger everything else
    else if (miniT || reduceMotion) greet(); // (reduced motion: no walking in. It's there already, and waves)
    else startEntrance();
  }).catch((err) => { // a failed download, or a model this code can't set up
    if (disposed) return;
    console.error(err);
    paused = true; // nothing to draw
    onError?.("Couldn't load the chibi");
  });

  // ---------- animation state ----------
  // pointer relative to the stage, so the chibi looks toward the chat panel when you're typing there
  const pointer = new THREE.Vector2();
  const cursorPx = new THREE.Vector2(-1e4, -1e4); // pointer in stage pixels, for the cursor hint + high five
  let cursorMoved = false, hoverAt = 0, picking = false;
  function onPointerMove(e) {
    const r = container.getBoundingClientRect();
    cursorPx.set(e.clientX - r.left, e.clientY - r.top);
    cursorMoved = true;
    wake();
    const clamp = THREE.MathUtils.clamp;
    pointer.set(
      clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1.1, 1.1),
      clamp(-((e.clientY - r.top) / r.height) * 2 + 1, -1.1, 1.1));
  }
  // (not in the lab: Chrome sends the page synthetic mouse moves now and then, which would turn the head mid-script;
  // scripts aim the gaze with __chibi.setPointer instead)
  if (!lab) {
    addEventListener("pointermove", onPointerMove);
    addEventListener("pointerdown", onPointerMove); // touch screens have no hover: look where the visitor taps
    addEventListener("keydown", wake); // typing in the chat
  }
  const onPointerLeave = () => cursorPx.set(-1e4, -1e4);
  document.documentElement.addEventListener("pointerleave", onPointerLeave);

  let mood = "idle"; // idle | thinking | talking
  // hop: a short crouch (anticipation), then a ballistic jump. Squash & stretch is a jelly spring kicked at
  // takeoff and landing, and the head and arms get kicked too, so they lag behind and bob after the body.
  let hopPhase = 0, hopT = 0, hopPower = 1, nextHop = 0; // phase 0: grounded, 1: crouching, 2: airborne
  let hopY = 0, hopV = 0;
  const squash = spring(1);
  const spinS = spring(); let spinT = -1; // spin: wind up backwards, whip round, overshoot and settle back
  let nod = 0, nodVel = 0;           // spring for talking nods
  // talking: the reply is "said" letter by letter (see speech.js); words, commas and full stops cue
  // gestures, nods and a new head pose for each phrase
  let speech = "", speechPos = 0, talkDone = false, talkEnd = 0;
  let gesture = GESTURES.rest, nextGesture = 0, beatArm = null;
  const talkHead = { p: 0, y: 0, r: 0 };                   // head pose offset, held for a phrase
  // thinking: chin on hand, glancing from side to side with a chin tap now and then; a thought bubble
  let thinkSide = 1, nextPonder = 0, tapT = -1;
  const head = { x: spring(), y: spring(), z: spring() }; // pitch / yaw / roll
  // the eyes: where the irises sit from their painted place (fractions of the height; + right on screen, up).
  // They can travel GAZE.x to either side, GAZE.up and GAZE.down (the opening is much wider than it's tall).
  const GAZE = { x: 0.02, up: 0.0065, down: 0.0075 };
  const gaze = { x: spring(), y: spring() };
  let gazeDrift = [0, 0], nextDrift = 0;   // the eyes' small restless shifts
  let debugGaze = null;
  let lastYaw = 0;                   // head yaw target last frame, to blink on big gaze shifts
  const bodyYaw = spring();
  let breathPh = 0;                  // breathing / idle bob phase (slows down while asleep)
  // arm poses (screen-left / screen-right) and their joint velocities
  const armL = { out: 0.3, fwd: 0, bend: 0.2, curl: 0, twist: 0 }, armR = { ...armL };
  const armLv = { out: 0, fwd: 0, bend: 0, curl: 0, twist: 0 }, armRv = { ...armLv };
  // shoulders (screen-left / screen-right): lift and push, see poseShoulder
  const shL = { lift: spring(), push: spring() }, shR = { lift: spring(), push: spring() };
  // fingers (screen-left / screen-right hand): a spring per value of the hand's pose (hands.js), and their
  // current values
  const newHand = () => Object.fromEntries(HAND_KEYS.map((k) => [k, spring(HANDS.relaxed[k] ?? 0)]));
  const handL = newHand(), handR = newHand(), handLx = { ...HANDS.relaxed, sway: 0 }, handRx = { ...handLx };
  // a kick to the four fingers: + curls them for a moment, - flicks them open
  const flick = (hand, v) => { for (const k of ["index", "middle", "ring", "pinky"]) hand[k].v += v; };

  // idle fidgets, a few seconds after the visitor goes still: glance around, tilt the head
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FIDGET_LEN = { look: 2.4, tilt: 1.8 };
  let fidget = null, fidgetT = 0, fidgetSide = 1, nextFidget = 8;
  // dozing off after a longer quiet spell: eyes drift shut, head droops, breathing slows, z's float up
  const SLEEP_AFTER = 30;
  let lastActive = 0, asleep = false, sleepK = 0;
  const zzz = document.createElement("div");
  zzz.className = "zzz";
  zzz.innerHTML = "<span>z</span><span>z</span><span>Z</span>";
  container.appendChild(zzz);
  const notes = document.createElement("div"); // music notes, in the z's place while it listens (see update)
  notes.className = "notes";
  notes.innerHTML = "<span>\u266a</span><span>\u266b</span><span>\u266a</span>";
  container.appendChild(notes);
  const thoughts = document.createElement("div");
  thoughts.className = "thoughts";
  thoughts.innerHTML = "<i></i><i></i><i></i>";
  container.appendChild(thoughts);
  let aha = null;                  // the "!" popping up as an answer starts

  // high five: on a click within arm's reach, the arm on that side winds up by the ear,
  // pushes its palm out at the screen onto the click, holds a beat, then drops back down
  let fiveArm = null, fiveHit0 = null; // the arm doing it; its slap pose, aimed so the palm lands on the cursor
  let palmW = 0, palmArm = null;   // how much (and which) wrist is turned palm-out
  let palmTilt = 0;                // fingers leaning side to side while waving

  // wave hello when the page opens: the screen-right arm goes up beside the head and the hand waves
  let waveT = -1;                  // time into the wave, -1 when not playing
  let fiveT = -1, fiveHit = false; // time into the high five (-1: not playing); contact reaction fired
  let grinUntil = 0, grinK = 0;    // happy face (^ ^ and a toothy grin), held until grinUntil
  // expression (expressions.js): the face as it is now, and one held for a moment over the mood's own
  const look = newLook();
  let expressing = "neutral", expressUntil = 0, expression = "neutral", oh = 0;
  function express(name, sec) { expressing = name; expressUntil = now + sec; }
  // the laptop: made with the model, shown while working (see update)
  let laptop = null, thinkStart = 0, workSide = 1, debugLaptop = null;
  const laptopS = spring(0);
  // the headphones: whether a song is playing, and how far on they are (0: away, 1: on the ears)
  let headsetOn = headset, headsetFlying = false;
  const headsetS = spring(0);
  // listening (GROOVE_*): whether it is, how far into nodding along (0 .. 1), and the head's dip and roll from it (rad)
  let listening = false, grooveK = 0, grooveNod = 0, grooveRoll = 0;
  let workT = 0;                   // seconds at the laptop
  let laptopWarm = 3;
  let lean = 0;                    // forward lean into the slap
  let talkLean = 0;                // leaning in while talking
  const _px = new THREE.Vector2(), _px2 = new THREE.Vector2();
  function toPx(v, out) { v.project(camera); return out.set((v.x + 1) / 2 * width, (1 - v.y) / 2 * height); }
  // the arm that can reach stage pixel `px` for a high five, or null
  function reachFor(px) {
    const rig = model.userData.rig;
    const H = Math.abs(toPx(_v.set(0, 2, 0), _px).y - toPx(_v.set(0, 0, 0), _px2).y); // chibi height on screen
    const arm = px.x < toPx(_v.set(0, 1.05, 0), _px2).x ? rig.left : rig.right;
    const sh = toPx(arm.arm.bone.getWorldPosition(_v), _px);
    const dx = (px.x - sh.x) * arm.sign, dy = px.y - sh.y;  // outward / downward from the shoulder
    const reach = arm.len * H / 2, d = Math.hypot(dx, dy);
    // beside the body, from shoulder height down to about the waist (not the head, torso or legs)
    return dx > reach * 0.15 && dy > -reach * 0.1 && dy < reach * 1.3 && d < reach * 2 ? arm : null;
  }
  const canHighFive = () => model && !enter && fiveT < 0 && waveT < 0 && mood === "idle" && spinT < 0;
  // the palm sits just above the wrist once the hand is turned fingers-up
  const palmCenter = (arm) => arm.hand.bone.getWorldPosition(_v).add(_v2.set(0, 0.07, 0));
  // search arm poses (held forward, toward the screen) for the one whose hand lands nearest `px`
  const SLAP = { lift: 0.15, push: 1, hand: "five" }; // the shoulder goes into a high five, the hand flat out
  function aimAt(arm, px) {
    let best = null, bestD = Infinity;
    poseShoulder(arm, SLAP.lift, SLAP.push); // where the shoulder will be by then
    for (let out = -0.3; out <= 1.51; out += 0.15) {
      for (let fwd = 0.5; fwd <= 2.31; fwd += 0.15) {
        const pose = { out, fwd, bend: 0.5, ...SLAP };
        poseArm(arm, pose);  // overwritten by this frame's real pose below
        const d = toPx(palmCenter(arm), _px2).distanceTo(px);
        if (d < bestD) { bestD = d; best = pose; }
      }
    }
    return best;
  }

  // say hi: a hop (not with reduced motion), then a wave (beaming)
  function greet() {
    if (!reduceMotion) hop(1);
    later(() => { waveT = 0; grin(1.6); }, 250);
  }

  // entrance: hidden just past the stage's left edge, it leans out to peek at the visitor (see PEEK), then
  // falls out of the lean into a walk that curves round to face them in the middle (see WALK_YAW), and greets
  // phases: "peek" -> "walk" -> "settle" (stopped: a last small step brings the feet together)
  let enter = null;                       // { t, phase, x, z, s, v, a, ... } while entering (see planWalk)
  const tagS = spring(1);                 // name tag size: hidden through the entrance, pops up as it stops in the middle
  const outS = spring(1);                 // out from behind the edge (0 while peeking): how strong the floor shadow is
  const gait = { on: false, ph: 0, A: 0 }; // walking; the cycle's phase (cycles) and the stride (hip swing, rad)
  // each leg's pose this frame (per rig.legs; see poseLeg), and its foot: `down` on the floor, at world (x, z),
  // facing `yaw` (`fresh`: put down where it stands, the spot not noted yet; `held`: down through its turn to
  // step, being in place already); `tx`, `tz`, `tyaw`: where the ball of the foot belongs this frame; `st`: how much of this cycle it is planted for
  const newLeg = () => ({ hip: 0, knee: 0, toes: 0, roll: 0, turn: 0 });
  const legPose = [newLeg(), newLeg()];
  const feet = [0, 1].map(() => ({ down: false, fresh: false, held: false, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, tyaw: 0, st: STANCE }));
  const _way = { x: 0, z: 0 };
  const upperLean = spring();             // upper body pitch, lagging behind speed changes (overlapping action)
  const chestTwist = spring();            // the chest's counter-twist, a beat behind the hips' (walking)
  const standS = spring();                // how far the bent, striding legs lower the body (walking)
  let standT = 0;                         // (what that spring is after)
  const bodyPitch = spring();             // whole-body lean into the walk
  const gripS = spring(); let gripW = 0, gripZ = 0;  // how far the hand is held to the stage's edge (the peek): eased, 0..1; and how far forward
  const _gf = new THREE.Vector3(), _gn = new THREE.Vector3(), _wrist = new THREE.Vector3(), _spot = new THREE.Vector3(), _off = new THREE.Vector3(), _shoulder = new THREE.Vector3();
  // the stage's left edge as a world x, at height y and depth z (the view may be shifted aside: see applyShift)
  const _ea = new THREE.Vector3(), _eb = new THREE.Vector3();
  function edgeX(y, z) {
    camera.updateMatrixWorld();
    _ea.set(-1, -1, 0.5).unproject(camera).sub(camera.position);
    _eb.set(-1, 1, 0.5).unproject(camera).sub(camera.position);
    _ea.cross(_eb);                       // the normal of the plane of everything drawn on that edge
    return camera.position.x - (_ea.y * (y - camera.position.y) + _ea.z * (z - camera.position.z)) / _ea.x;
  }
  // the way in (see WALK_YAW): from where it steps out, (px, pz), `len` of straight line, then the curve of
  // radius `R`; `S` is all of it. Laid out so that it waits HIDE past the stage's edge, wherever that edge is.
  function planWalk(e) {
    const s = Math.sin(WALK_YAW), c = Math.cos(WALK_YAW);
    const e0 = edgeX(1.4, 0), e1 = e0 - edgeX(1.4, -1), hide = HIDE - SLIDE; // the edge at depth z: e0 + e1 * z
    e.R = WALK_TURN;
    e.len = (hide - e0 - e.R * (1 - c) + e1 * e.R * s) / (s - e1 * c);
    if (e.len < 0) { // a narrow stage: no room for the straight, and a tighter curve
      e.len = 0; e.R = clamp((hide - e0) / Math.max(0.2, 1 - c - e1 * s), 0.2, WALK_TURN);
    }
    e.S = e.len + e.R * WALK_YAW;
    e.px = -e.R * (1 - c) - e.len * s; e.pz = -e.R * s - e.len * c;
  }
  const wayYaw = (e, s) => WALK_YAW - clamp((s - e.len) / e.R, 0, WALK_YAW); // which way the way runs, `s` along it
  function wayAt(e, s, out) {             // where the way is, `s` along it (into `out`); returns which way it runs there
    const yaw = wayYaw(e, s), d = Math.min(s, e.len);
    if (s > e.len) { out.x = -e.R * (1 - Math.cos(yaw)); out.z = -e.R * Math.sin(yaw); }
    else { out.x = e.px + d * Math.sin(WALK_YAW); out.z = e.pz + d * Math.cos(WALK_YAW); }
    return yaw;
  }
  function startEntrance() {
    enter = { t: 0, phase: "peek", x: 0, z: 0, s: 0, v: 0, a: 0 };
    planWalk(enter);
    tagS.x = outS.x = 0;
  }
  function endEntrance() {
    enter = null; root.position.x = root.position.z = 0;
    gait.on = false; gait.A = 0;
    for (let i = 0; i < 2; i++) { Object.assign(legPose[i], newLeg()); feet[i].down = feet[i].held = false; }
  }

  function hop(power = 1) {
    if (hopPhase) { nextHop = Math.max(nextHop, power); return; } // already hopping: go again on landing
    hopPhase = 1; hopT = 0; hopPower = power;
  }
  function spin() { if (spinT < 0) spinT = 0; hop(1.2); grin(1.3); }
  function grin(sec) { grinUntil = Math.max(grinUntil, now + sec); }
  function startFidget(name) {
    fidget = name; fidgetT = 0; fidgetSide = rand() < 0.5 ? -1 : 1;
    if (name === "tilt") { nudge(0.6); express("curious", FIDGET_LEN.tilt - 0.3); }
  }
  // any sign of the visitor: wake up (with a start) and hold off fidgeting for a bit
  function wake() {
    const t = now;
    lastActive = t;
    nextFidget = Math.max(nextFidget, t + 4);
    if (asleep) { asleep = false; if (!reduceMotion) hop(0.5); nudge(-1.2); express("surprised", 0.7); }
  }
  function nudge(amount = 1) { nodVel += 3.5 * amount; }

  // --- face: blinking + lip flap ---
  let nextBlink = 1.5, blinkT = -1, doubleBlink = false;
  let mouth = 0, lips = 0, teeth = 0, lowTeeth = 0;   // the mouth's shape now (see visemeFor in speech.js)
  // seconds since mount: the sum of every frame's real step (the steps themselves are capped in update)
  const clock = new THREE.Clock();
  let now = 0;
  // dev lab switches: auto = blinks, fidgets and dozing off on their own; debugView = camera / turntable override
  let auto = true, debugView = null, baseYaw = 0;
  function speak(text) {
    if (speechPos > 400) { const k = Math.floor(speechPos); speech = speech.slice(k); speechPos -= k; }
    speech += text;
  }
  function newPhrase(strength) {     // a fresh head pose (and a nod) for the next phrase
    talkHead.p = (rand() - 0.5) * 0.12 * strength;
    talkHead.y = (rand() - 0.5) * 0.3 * strength;
    talkHead.r = (rand() - 0.5) * 0.25 * strength;
    nudge(0.5 + 0.7 * strength);
  }
  // react to having just "said" speech[i]
  function onSaid(i) {
    const ch = speech[i], t = now;
    if (/[.!?\n]/.test(ch)) {
      newPhrase(1);
      gesture = ch === "?" ? GESTURES.shrug : GESTURES.rest;
      nextGesture = t + 0.7;
      if (ch === "!") grin(0.35);
      if (ch === "?") express("curious", 1);
      if (rand() < 0.5 && blinkT < 0) blinkT = 0;
    } else if (/[,;:]/.test(ch)) newPhrase(0.5);
    else if (/[\p{L}\d]/u.test(ch) && (i === 0 || /\s/.test(speech[i - 1]))) { // a word starts
      const word = speech.slice(i).match(/^[\p{L}\d']+/u)?.[0] ?? "";
      if (isSorryWord(word)) express("worried", 1.4);
      if (isSelfWord(word)) { gesture = GESTURES.chest; nextGesture = t + 0.9; }
      else if (t >= nextGesture) {
        let g;
        do g = GESTURES[TALK_GESTURES[Math.floor(rand() * TALK_GESTURES.length)]]; while (g === gesture);
        gesture = g; nextGesture = t + 1 + rand() * 1.2;
      } else if (rand() < 0.35) {                      // a beat: flick the gesturing hand on the word
        (beatArm === "left" ? armLv : armRv).bend += 1.4; nudge(0.25);
        flick(beatArm === "left" ? handL : handR, -4);  // the fingers flick open with it
      }
    }
  }

  // high-five impact: a flash, a ring and sparks out of the palm (CSS-animated, see .hi5)
  function burst(at) {
    const el = document.createElement("div");
    el.className = "hi5";
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`;
    let html = '<div class="hi5-flash"></div><div class="hi5-ring"></div>';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 360 + (rand() - 0.5) * 20;
      html += `<i class="hi5-spark${i % 2 ? " alt" : ""}" style="--a:${a}deg;--d:${50 + rand() * 30}px"></i>`;
    }
    el.innerHTML = html;
    container.appendChild(el);
    later(() => el.remove(), 1000);
  }

  // click within arm's reach of the chibi -> high five; click on the chibi elsewhere -> spin + hop
  // Is the chibi at stage pixel `px`? The model alone is drawn into a 1×1 target through that pixel of the
  // camera's view and its alpha read back. (A raycast against the skinned mesh skins every triangle on the
  // CPU: ~25 ms a test, dropping frames.)
  const pickTarget = new THREE.WebGLRenderTarget(1, 1), pickPx = new Uint8Array(4);
  function drawPick(px) {
    const v = camera.view?.enabled ? { ...camera.view } : { fullWidth: width, fullHeight: height, offsetX: 0, offsetY: 0 }; // as set by applyShift
    camera.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX + px.x, v.offsetY + px.y, 1, 1);
    const tagVisible = tag.group.visible;
    tag.group.visible = blob.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(pickTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
    tag.group.visible = tagVisible; blob.visible = true;
    viewKey = ""; applyShift();
  }
  // for a click: waits for the GPU, but just this once, and the click is still handled (and forwarded, below)
  // within the tap, so a forwarded link opening a new tab isn't blocked as a popup
  function onChibi(px) {
    drawPick(px);
    // a hover check still waiting on the GPU leaves its buffer bound, which makes this read fail and keep the
    // last click's answer (three binds its buffer again when it goes on)
    const gl = renderer.getContext();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    pickPx[3] = 0;
    renderer.readRenderTargetPixels(pickTarget, 0, 0, 1, 1, pickPx);
    return pickPx[3] > 0;
  }
  // for the hover cursor, checked repeatedly: read back without stalling, resolving a frame or two later
  function onChibiAsync(px) {
    drawPick(px);
    return renderer.readRenderTargetPixelsAsync(pickTarget, 0, 0, 1, 1, new Uint8Array(4)).then((p) => p[3] > 0, () => false);
  }
  function onClick(e) {
    const r = container.getBoundingClientRect();
    const px = new THREE.Vector2(e.clientX - r.left, e.clientY - r.top);
    const arm = model && !enter && canHighFive() && reachFor(px);
    const hit = !arm && model && !enter && onChibi(px);
    // the mini box sits over the page: a click that misses the chibi (and its high-five reach) goes to whatever
    // is underneath, so the corner of the box doesn't swallow links
    if (miniT && !arm && !hit) {
      container.style.pointerEvents = "none";
      const under = document.elementFromPoint(e.clientX, e.clientY);
      container.style.pointerEvents = "";
      under?.click();
      return;
    }
    if (!model || enter) return;
    if (asleep) { wake(); return; }
    if (arm) {
      fiveArm = palmArm = arm; fiveHit0 = aimAt(arm, px);
      fiveT = 0; fiveHit = false; express("focused", 0.5);
      return;
    }
    if (hit) spin();
  }
  renderer.domElement.addEventListener("click", onClick);

  const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
  let frame = 0, cssAt = 0;

  // mini: the container shrinks to a small draggable box (CSS animates it); the camera moves in to keep
  // the chibi filling it and the name tag shrinks away. miniK eases toward miniT at about the CSS pace.
  let miniT = mini ? 1 : 0, miniK = miniT;
  // full-size framing, frozen while mini so the box's changing aspect mid-shrink doesn't make it jump
  let fullZ = 5.2, fullY = 1.05;
  // full size, the chibi can be framed into part of the stage: CSS --chibi-shift (px right of center) and
  // --frame-top / --frame-bottom (px kept clear above and below, e.g. for the intro and chat sheet on phones).
  // The camera's view is offset instead of the chibi moving or the canvas shrinking, so it still faces the
  // camera head-on, and a hop or the name tag can rise past the frame without being clipped.
  let shiftPx = 0, frameT = [0, 0], frameK = null, viewKey = "";
  const cssPx = (name) => parseFloat(getComputedStyle(container).getPropertyValue(name)) || 0;
  const readShift = () => {
    shiftPx = cssPx("--chibi-shift");
    frameT = [cssPx("--frame-top"), cssPx("--frame-bottom")];
    frameK ??= [...frameT]; // no easing on first paint
  };
  readShift();
  function applyShift() {
    const k = 1 - miniK, off = Math.round(shiftPx * k), top = Math.round(frameK[0] * k);
    const boxH = Math.max(1, height - top - Math.round(frameK[1] * k));
    const key = `${width},${height},${off},${top},${boxH}`;
    if (key === viewKey) return;
    viewKey = key;
    camera.aspect = width / boxH;
    if (off || boxH !== height) camera.setViewOffset(width, boxH, -off, -top, width, height); else camera.clearViewOffset();
  }
  const frameFull = (aspect) => { fullZ = aspect < 0.8 ? 7 : 5.2; fullY = aspect < 0.8 ? 1.2 : 1.05; };
  frameFull(innerWidth / Math.max(1, innerHeight - frameT[0] - frameT[1])); // the full-size frame, even if starting mini

  // move the animation on by `step` seconds of real time (simulated in steps of at most 50 ms, so a stalled
  // tab picks up where it left off instead of jumping)
  function update(step) {
    now += step;
    const dt = Math.min(step, 0.05);
    const t = now;
    lastActive += step - dt; // time in a hidden tab isn't time idle: it doesn't fall asleep the moment the visitor is back

    // thinking or talking counts as activity: no fidgeting or dozing off straight after an answer
    if (mood !== "idle") { lastActive = t; nextFidget = Math.max(nextFidget, t + 5); }
    // dozing off when idle and nobody's around for a while; wake() snaps out of it
    const busy = !!enter || waveT >= 0 || fiveT >= 0 || spinT >= 0 || hopPhase > 0;
    if (auto && !asleep && mood === "idle" && !busy && !fidget && t - lastActive > SLEEP_AFTER) asleep = true;
    sleepK = lerp(sleepK, asleep ? 1 : 0, 1 - Math.exp(-dt * (asleep ? 0.7 : 8)));
    zzz.classList.toggle("on", asleep && sleepK > 0.6);

    // idle fidgets
    if (fidget) {
      fidgetT += dt;
      if (fidgetT > FIDGET_LEN[fidget] || mood !== "idle" || asleep) fidget = null;
    } else if (auto && !reduceMotion && mood === "idle" && !busy && !asleep && t >= nextFidget) {
      startFidget(rand() < 0.5 ? "look" : "tilt");
      nextFidget = t + 7 + rand() * 8;
    }

    // the laptop: out once a question has been pondered for a moment, away as the answer starts
    // (not while it is still walking in: a question asked that early gets the laptop once it stands in its place)
    const working = debugLaptop ?? (mood === "thinking" && !!model && !enter && t - thinkStart > LAPTOP_AFTER);
    stepSpring(laptopS, working ? 1 : 0, working ? 4 : 7, working ? 0.5 : 1, dt);
    workT = working ? workT + dt : 0;
    // (it is also drawn for the first few frames, at no size: its shaders are compiled with the rest, not
    // when it first comes out)
    if (laptop) laptop.group.visible = laptopS.x > 0.02 || laptopWarm-- > 0;
    // the headphones: they are on already if a song was playing as it walked in (and with reduced motion they don't
    // fly). They pass where the name tag is, so they only move once it has ducked away (see tagS below).
    const wearing = headsetOn && model?.userData.headset ? 1 : 0;
    if (enter || reduceMotion) { headsetS.x = wearing; headsetS.v = 0; }
    headsetFlying = Math.abs(headsetS.x - wearing) > 0.02;
    if (!headsetFlying || tagS.x < 0.3) stepSpring(headsetS, wearing, 1.3, 0.9, dt);
    // listening: once they are on, and while there is nothing else to do. A quick dip on each beat, easing back up
    listening = wearing === 1 && headsetS.x > 0.95 && mood === "idle" && !asleep && !enter;
    notes.classList.toggle("on", listening);
    grooveK = lerp(grooveK, listening && !reduceMotion ? 1 : 0, 1 - Math.exp(-dt * 3));
    const groovePh = t * GROOVE_BPM / 60 * 2 * Math.PI, beat = grooveK * (0.5 + 0.5 * Math.sin(groovePh)) ** 2;
    grooveNod = GROOVE_NOD * beat; grooveRoll = GROOVE_SWAY * grooveK * Math.sin(groovePh / 2);

    // breathing: a bob and a gentle stretch on the same cycle (the body stretches just ahead of rising)
    breathPh += dt * lerp(2.2, 1.3, sleepK);
    const breath = Math.sin(breathPh);
    let y = Math.sin(breathPh - 0.7) * 0.018 * (1 - sleepK) - GROOVE_DIP * beat;
    let sqTarget = 1 + breath * 0.013 * (1 + sleepK), sqFreq = 3.2, sqZeta = 0.3;

    // hop: crouch, launch, fly, land
    if (hopPhase === 1) {
      hopT += dt;
      sqTarget = 1 - 0.13 * Math.min(hopPower, 1); sqFreq = 7; sqZeta = 0.9;
      if (hopT >= 0.1) {
        hopPhase = 2; hopV = Math.sqrt(2 * GRAVITY * HOP_H * hopPower);
        squash.v += 1.5 * hopPower;                                // spring out of the crouch
        head.x.v -= 0.8 * hopPower;                                // the big head lags: tips back
        armLv.out += 2.5 * hopPower; armRv.out += 2.5 * hopPower;  // arms fling out
        shL.lift.v += 5 * hopPower; shR.lift.v += 5 * hopPower;    // and the shoulders jump up with them
        flick(handL, -4 * hopPower); flick(handR, -4 * hopPower);  // fingers splay
      }
    } else if (hopPhase === 2) {
      hopV -= GRAVITY * dt; hopY += hopV * dt;
      sqTarget = 1 + 0.03 * Math.abs(hopV); sqFreq = 5; sqZeta = 0.7; // stretched along the motion
      if (hopY <= 0) {
        const impact = Math.min(-hopV, 4);
        hopY = 0; hopPhase = 0;
        squash.v -= 0.6 * impact;                                  // squash, then jiggle back
        shL.lift.v -= 1.2 * impact; shR.lift.v -= 1.2 * impact;    // shoulders drop on landing, and bounce back
        flick(handL, 1.5 * impact); flick(handR, 1.5 * impact);    // fingers clench a little
        head.x.v += 0.5 * impact;                                  // head bobs forward
        if (nextHop) { const p = nextHop; nextHop = 0; hop(p); }
      }
    }
    stepSpring(squash, sqTarget, sqFreq, sqZeta, dt);
    y += hopY;

    // spin
    if (spinT >= 0) {
      spinT += dt;
      const windup = spinT < 0.12;
      stepSpring(spinS, windup ? -0.35 : Math.PI * 2, windup ? 3 : 1.4, windup ? 0.9 : 0.68, dt);
      if (!windup && Math.abs(spinS.x - Math.PI * 2) < 0.02 && Math.abs(spinS.v) < 0.3) { spinS.x = spinS.v = 0; spinT = -1; }
    }

    // entrance: peek (keyframed), then walk on, curving round to face the visitor
    let peekLean = 0, peekLook = 0, peekTilt = 0, enterYaw = 0;
    if (enter && model) {
      const e = enter, t0 = e.t;
      e.t += dt;
      const at = (s) => t0 < s && e.t >= s;   // crossed time s this frame
      if (e.phase === "peek") {
        planWalk(e);                          // (again each frame: the stage may be resized while it waits)
        peekLean = track(PEEK.lean, e.t); peekLook = track(PEEK.look, e.t); peekTilt = track(PEEK.tilt, e.t);
        e.x = e.px - SLIDE + track(PEEK.slide, e.t); e.z = e.pz;
        enterYaw = PEEK_YAW;
        if (at(1.2) && blinkT < 0) blinkT = 0;                          // settling in for a look
        if (at(1.2)) { express("curious", 1.1); flick(handR, 2.5); }    // who's there? (the fingers tighten on the edge)
        if (at(2.05) && blinkT < 0) { blinkT = 0; doubleBlink = true; } // curious double blink
        if (at(2.3)) grin(1);                                           // there you are
        if (e.t >= PEEK_OUT) {
          e.phase = "walk"; e.tOut = e.t; e.leanOut = peekLean;
          flick(handR, -4);                   // the hand lets go of the edge
          // both feet down where they stand; the leg on the side it's heading for steps out first
          const lead = model.userData.rig.legs[0].sign > 0 ? 0 : 1;
          gait.on = true; gait.ph = (STANCE - lead * 0.5 + 1) % 1;
          for (const ft of feet) { ft.down = ft.fresh = true; ft.st = STANCE; }
        }
      }
      if (e.phase === "walk") {
        // falls out of the lean into the first step: the lean unwinds while the body carries on forward
        peekLean = e.leanOut * (1 - EASE.io(Math.min(1, (e.t - e.tOut) / 0.7)));
        // speeds up into a run, then brakes evenly to stop dead center
        const v = Math.min(RUN_V, e.v + WALK_ACC * dt, Math.sqrt(2 * WALK_DEC * (e.S - e.s)));
        e.a = (v - e.v) / dt; e.v = v;
        e.s += v * dt;
        if (e.S - e.s < 1e-3) { e.s = e.S; e.phase = "settle"; e.v = e.a = 0; }
        // where that is along the way, and which way the way runs there
        enterYaw = wayAt(e, e.s, e);
      }
      if (e.phase === "settle") {
        // stopped. A foot left behind, ahead or turned aside steps into place (the worse one first); then it greets
        enterYaw = 0;
        const off = (i) => Math.abs(legPose[i].hip) + Math.abs(legPose[i].roll) + Math.abs(legPose[i].turn);
        if (feet[0].down && feet[1].down && !feet[0].fresh && !feet[1].fresh) {
          const i = off(0) > off(1) ? 0 : 1;
          if (off(i) > 0.08) gait.ph = (feet[i].st - i * 0.5 + 1) % 1; // it lifts now
          else if (Math.abs(bodyYaw.x) < 0.03 && Math.abs(bodyYaw.v) < 0.2) { endEntrance(); greet(); }
        }
      }
      if (enter) { root.position.x = e.x; root.position.z = e.z; }
    }
    stepSpring(outS, enter && (enter.phase === "peek" || enter.t - enter.tOut < 0.35) ? 0 : 1, 3, 0.45, dt); // once it's upright
    stepSpring(tagS, headsetFlying || (enter && (enter.phase === "peek" || enter.phase === "walk")) ? 0 : 1, 3, 0.45, dt);
    const walkV = enter?.phase === "walk" ? enter.v : 0;
    const run = THREE.MathUtils.smoothstep(walkV, WALK_V, 0.9 * RUN_V);   // how much of a run it is: 0 a walk, 1 a run
    // body lean into the walk (more at a run), and the upper body lagging speed changes (pitching forward as it brakes)
    stepSpring(bodyPitch, enter?.phase === "walk" ? 0.07 * enter.v / WALK_V + 0.05 * run : 0, 1.6, 0.8, dt);
    stepSpring(upperLean, enter?.phase === "walk" ? -0.06 * enter.a / WALK_ACC : 0, 2.2, 0.4, dt);

    // walk cycle: a foot stays where it is set down while the body passes over it, then swings to where the body
    // will be over it next (the feet are held to their places further down, once the body is placed)
    const L = model?.userData.rig.legLen ?? 1;
    const st = lerp(STANCE, RUN_STANCE, run);
    const cadence = walkV > 0 ? lerp(CADENCE * (0.55 + 0.45 * Math.min(1, walkV / WALK_V)), RUN_CADENCE, run) : 2.2;
    gait.A = Math.asin(Math.min(0.6, walkV * st / (2 * L * cadence)));       // the stride (how far the knees and toes work)
    let gaitSway = 0, gaitHop = 0;
    if (model && gait.on && enter) {
      const legs = model.userData.rig.legs, left = enter.S - enter.s;
      gait.ph = (gait.ph + cadence * dt) % 1;
      for (let i = 0; i < 2; i++) {
        const ph = (gait.ph + i * 0.5) % 1, ft = feet[i], p = legPose[i];
        if (ph < ft.st) ft.st = Math.max(ph, Math.min(ft.st, st));   // the pace has picked up since it landed: it leaves the floor sooner
        const swing = ph >= ft.st;
        // where it is set down next: under the body as that will be half-way through the foot's stance, facing as
        // the body will then. So the stride follows the speed, round the curve a foot lands turned into it, and
        // the last steps land in their places side by side: a step onto the spot, and one to close.
        // (walking, the body is over the foot halfway through its time on the floor; at a run sooner: it lands
        // nearer the body and pushes off from further behind)
        const u = swing ? (ph - ft.st) / (1 - ft.st) : 1, T = ((1 - u) * (1 - ft.st) + lerp(0.5, RUN_OVER, run) * st) / cadence;
        let d = Math.min(left, (walkV + Math.min(RUN_V, walkV + WALK_ACC * T)) / 2 * T);
        if (left - d < 0.08) d = left;       // (all but there: there)
        const yaw = wayAt(enter, enter.s + d, _way), c = Math.cos(yaw), sn = Math.sin(yaw), [rx, rz] = legs[i].rest;
        const lx = _way.x + rx * c + rz * sn, lz = _way.z - rx * sn + rz * c;
        if (!swing) {
          if (!ft.down) { ft.down = true; ft.x = lx; ft.z = lz; ft.yaw = yaw; ft.st = st; }   // it lands (planted for as long as its pace now asks)
          ft.held = false;
        } else if (ft.down && !ft.held && !ft.fresh) { // its turn to step: unless it stands where it would land
          if (Math.hypot(lx - ft.x, lz - ft.z) < 0.03 && Math.abs(yaw - ft.yaw) < 0.1) ft.held = true; else ft.down = false;
        }
        const { knee, toes } = gaitLeg(ft.down && swing ? 0.5 * ft.st : ph, gait.A, ft.st, run);
        p.knee = knee; p.toes = toes;
        const k = ft.down ? 0 : smooth(u);   // in the air: from where it stood to where it lands, leaving and meeting the floor at rest
        ft.tx = lerp(ft.x, lx, k); ft.tz = lerp(ft.z, lz, k); ft.tyaw = lerp(ft.yaw, yaw, k);
      }
      // hips shift over the planted foot
      gaitSway = legs[0].sign * 0.03 * Math.min(1.2, gait.A / 0.45) * Math.sin(2 * Math.PI * (gait.ph - 0.05));
      // at a run the body rises between steps: lowest as the planted leg has taken the weight, highest with both feet in the air
      gaitHop = run * RUN_HOP * Math.sin(2 * Math.PI * (gait.ph - RUN_LOW * st)) ** 2;
    }

    // blink: quick close, slower open; sometimes a double blink
    if (auto && blinkT < 0 && t >= nextBlink) { blinkT = 0; doubleBlink = rand() < 0.2; }
    let blink = 0;
    if (blinkT >= 0) {
      blinkT += dt;
      const close = 0.07, open = 0.12;
      blink = blinkT < close ? blinkT / close : Math.max(0, 1 - (blinkT - close) / open);
      if (blinkT > close + open) {
        blinkT = -1;
        nextBlink = t + (doubleBlink ? 0.12 : 2 + rand() * 3.5);
        if (doubleBlink) doubleBlink = false;
      }
    }
    // thinking: eyes half-lidded while pondering
    const lidsDown = debugFace?.blink ?? Math.max(blink, look.lids, sleepK);
    grinK = lerp(grinK, t < grinUntil ? (mood === "idle" ? 1 : mood === "talking" ? 0.6 : 0) : 0, 1 - Math.exp(-dt * 12));
    const happy = debugFace?.happy ?? grinK * (1 - sleepK);   // eyes shut in happy arches, and a toothy grin

    // mouth: lip sync to the letter being "said". The jaw pulses with each letter; the lips are slower, and
    // start toward the next sound's shape before this one ends (as in real speech)
    let target = 0, lipsTo = 0, teethTo = 0, lowTeethTo = 0;
    if (speechPos < speech.length) {
      const i0 = Math.floor(speechPos), ch = speech[i0];
      speechPos += dt * paceFor(speech.length - speechPos) / durationOf(ch);
      for (let i = i0; i < Math.min(Math.floor(speechPos), speech.length); i++) onSaid(i);
      const said = Math.min(1, speechPos - i0), lead = THREE.MathUtils.smoothstep(said, 0.5, 1);
      const shape = visemeFor(ch, speech[i0 + 1]), after = visemeFor(speech[i0 + 1] ?? " ", speech[i0 + 2]);
      target = shape.open * (0.7 + 0.3 * Math.sin(Math.PI * (speechPos % 1)));
      lipsTo = lerp(shape.lips, after.lips, lead);
      teethTo = lerp(shape.teeth, after.teeth, 0.6 * lead);
      lowTeethTo = lerp(shape.lower, after.lower, 0.6 * lead);
    }
    mouth = lerp(mouth, target, 1 - Math.exp(-dt * 22));
    lips = lerp(lips, lipsTo, 1 - Math.exp(-dt * 16));
    teeth = lerp(teeth, teethTo, 1 - Math.exp(-dt * 20));
    lowTeeth = lerp(lowTeeth, lowTeethTo, 1 - Math.exp(-dt * 20));
    // the reply's done once it's all been said
    if (mood === "talking" && talkDone && speechPos >= speech.length) {
      if (!talkEnd) talkEnd = t + 0.5;
      else if (t >= talkEnd) { mood = "idle"; gesture = GESTURES.rest; }
    }

    // thinking: every couple of seconds glance to the other side or tap the chin
    // (at the laptop: it looks up from the screen for a moment, the hand still)
    if (mood === "thinking" && t >= nextPonder) {
      if (!working && rand() < 0.6) thinkSide = -thinkSide; else tapT = 0;
      nextPonder = t + 1.6 + rand() * 1.4;
    }
    if (tapT >= 0) { tapT += dt; if (tapT > 0.7 || mood !== "thinking") tapT = -1; }
    thoughts.classList.toggle("on", mood === "thinking" && !!model); // (nothing to hang it on before the model is in)

    // talking nod spring
    nodVel += (-nod * 60 - nodVel * 9) * dt;
    nod += nodVel * dt;

    // head targets
    let tp = -pointer.y * 0.35, ty = pointer.x * 0.5, tr = 0;   // with body yaw: ~45° max toward the chat
    const visitorP = tp, visitorY = ty;                         // the way to the pointer, whatever the head does next
    const lookUp = working && tapT >= 0;   // at the laptop, but looking up from it for a moment
    // (the head only comes down once the hand has left the chin for the laptop: HEAD_DOWN_AFTER)
    const atScreen = working && !lookUp && workT > HEAD_DOWN_AFTER;
    if (atScreen) {                     // head down at the screen
      tp = 0.3 + Math.sin(t * 1.3) * 0.02; ty = -0.12 * workSide; tr = 0.05 * workSide;
    } else if (mood === "thinking" || working) {   // look up and off to one side, head tilted, pondering
      tp = -0.2 + Math.sin(t * 1.3) * 0.03; ty = thinkSide * 0.3; tr = thinkSide * 0.22 + 0.06;
    } else if (mood === "talking") {    // eye contact, with the phrase's head pose; dips a little on open vowels
      tp = tp * 0.3 + talkHead.p + nod * 0.5 + mouth * 0.05;
      ty = ty * 0.3 + talkHead.y;
      tr = talkHead.r;
    } else {
      tr = Math.sin(t * 0.7) * 0.05 + (waveT >= 0 ? 0.1 : 0); // friendly head tilt, away from the waving hand
      if (fidget === "look") {          // glance one way, then the other, then back
        if (fidgetT < 1.1) { ty = fidgetSide * 0.7; tp = -0.1; } else if (fidgetT < 1.9) { ty = -fidgetSide * 0.45; tp = 0.05; }
      } else if (fidget === "tilt") { tr = fidgetSide * 0.32; tp = -0.08; }
      tp = lerp(tp, 0.42, sleepK); ty *= 1 - sleepK; tr = lerp(tr, 0.12, sleepK); // chin on the chest
    }
    if (enter) {
      if (enter.phase === "peek") { tp = 0.04; ty = peekLook; tr = 0.35 * peekLean + peekTilt; } // keeps the eyes nearer level than the lean
      else if (enter.phase === "walk") {   // turned a little to the visitor, so the face shows; onto them round the curve, ahead of the body
        const arc = enter.R * WALK_YAW, near = 1 - THREE.MathUtils.smoothstep(enter.S - enter.s, 0.35 * arc, 0.95 * arc);
        tp = -0.03; ty = -(0.3 + 0.55 * near) * bodyYaw.x; tr = 0.35 * peekLean;
      }
      else { tp = 0; ty = -bodyYaw.x; tr = 0; }                       // arriving: the head gets there first
    }
    if (auto && Math.abs(ty - lastYaw) > 0.35 && blinkT < 0) { blinkT = 0; doubleBlink = false; } // blink on a big look
    lastYaw = ty;
    const hf = mood === "talking" ? 2 : 1.5;
    stepSpring(head.x, tp, hf, 0.6, dt); stepSpring(head.y, ty, hf, 0.6, dt); stepSpring(head.z, tr, hf, 0.6, dt);

    // eyes: they aim further round than the head is heading, and get there at once; as the head catches up
    // they settle back toward the middle. What they show is the aim less the head's turn so far.
    // (yaws here are from facing the visitor: the body's turn, plus the head's on top of it)
    let aimP = 1.7 * tp, aimY = 1.5 * (bodyYaw.x + ty);
    if (enter?.phase === "walk") {   // ahead of the face and a little down at the path. (Not along the path itself: with the head
      // turned to the visitor that's a sidelong glance. And a touch back toward the visitor: seen from the side, eyes set dead
      // ahead look as if they glance further away still.) Onto the visitor as the curve starts, before the head turns.
      const arc = enter.R * WALK_YAW, noticed = 1 - THREE.MathUtils.smoothstep(enter.S - enter.s, arc - 0.25, arc + 0.25);
      aimY = 0.85 * (bodyYaw.x + ty) * (1 - noticed); aimP += 0.05 * (1 - noticed);
    } else if (enter?.phase === "settle") aimY = 0;                                             // on the visitor
    else if (atScreen) { aimP = tp + 0.45; aimY = bodyYaw.x + ty + Math.sin(t * 2.3) * 0.12; }  // down the screen, along its lines
    else if (mood === "thinking" || working) { aimP = tp - 0.4; aimY = bodyYaw.x + ty + thinkSide * 0.45; } // up and off to the side
    else if (mood === "talking") { aimP = 1.7 * 0.3 * visitorP; aimY = 1.5 * (bodyYaw.x + 0.3 * visitorY); } // on the visitor, while the head gestures
    if (auto && t >= nextDrift) {
      const k = mood === "idle" && !asleep ? 1 : 0.4;
      gazeDrift = [(rand() - 0.5) * 0.007 * k, (rand() - 0.5) * 0.003 * k];
      nextDrift = t + 0.6 + rand() * 1.8;
    }
    let gx = clamp(Math.sin(clamp(aimY - bodyYaw.x - head.y.x, -1.2, 1.2)) * 0.05 + (auto ? gazeDrift[0] : 0), -GAZE.x, GAZE.x);
    let gy = clamp(-Math.sin(clamp(aimP - head.x.x, -1.2, 1.2)) * 0.03 + (auto ? gazeDrift[1] : 0), -GAZE.down, GAZE.up);
    if (debugGaze) { gx = debugGaze[0] * GAZE.x; gy = debugGaze[1] * (debugGaze[1] > 0 ? GAZE.up : GAZE.down); }
    stepSpring(gaze.x, gx, 9, 0.85, dt); stepSpring(gaze.y, gy, 9, 0.85, dt);
    faceU.uGaze.value.set(gaze.x.x, gaze.y.x);

    // expression: one held for a moment, else the mood's own. The brows also go up a little with the eyes.
    expression = debugFace?.expression ?? (t < expressUntil ? expressing
      : sleepK > 0.5 ? "sleepy" : happy > 0.5 ? "happy" : mood === "thinking" ? "focused" : "neutral");
    // (the dev handle may also hold a recipe of its own: setFace({ expression: { lift: [0.1, 0.1], o: 1 } }))
    stepLook(look, EXPRESSIONS[expression] ?? { ...EXPRESSIONS.neutral, ...expression }, 0.04 * clamp(gaze.y.x / GAZE.up, 0, 1), dt);
    oh = lerp(oh, mood === "talking" ? 0 : look.o, 1 - Math.exp(-dt * 14));   // (speech shapes the mouth itself)
    faceU.uIris.value = look.iris;

    // the face's moving parts
    if (faceRig) {
      const w = faceRig.influences, at = faceRig.at;
      // lids: the upper ones also follow a downward look; a blink's share shrinks as the happy arches close,
      // so the two together never go past shut
      const lookDown = 0.2 * clamp(-gaze.y.x / GAZE.down, 0, 1);
      w[at.eyesHappy] = happy;
      w[at.eyesBlink] = Math.max(lidsDown, lookDown) * (1 - happy);
      w[at.eyesSeal] = sealOf(w[at.eyesBlink]);
      // mouth: the jaw by how open the sound is, the lips rounded or spread. A grin (see GRIN) is the mouth
      // part open with its corners turned up (mouthSmile) and full of teeth; a sound spoken through one keeps the smile
      const open = debugFace?.mouth ?? mouth, shape = debugFace?.lips ?? lips;
      const jaw = w[at.jawOpen] = Math.max(JAW_TALK * open, GRIN.jaw * happy, OH_JAW * oh * (1 - happy));
      const round = w[at.mouthRound] = Math.max(-shape, oh, 0) * (1 - happy);
      w[at.mouthWide] = Math.max(shape, 0) * (1 - happy);
      w[at.mouthSmile] = GRIN.smile * happy + look.smile * (1 - happy);
      // teeth: each row covers its share of the opening
      [w[at.teethShow], w[at.teethLower]] = teethWeights(jaw, round, Math.max(debugFace?.teeth ?? teeth, GRIN.upper * happy), Math.max((debugFace?.lower ?? lowTeeth) * (1 - happy), GRIN.lower * happy));
      faceU.uBlink.value = w[at.eyesBlink]; faceU.uHappy.value = w[at.eyesHappy]; faceU.uMouth.value = w[at.jawOpen];
    }

    // arms: relaxed at the sides, gesturing while talking, hand raised to the chin while thinking
    let tl = { out: 0.24, fwd: 0.06 + breath * 0.02, bend: 0.3 };
    let tr2 = { out: 0.24, fwd: 0.06 + breath * 0.02, bend: 0.3 };
    if (mood === "talking") {
      [tl, tr2] = gesture;
      beatArm = gesture[0].fwd > gesture[1].fwd ? "left" : "right";   // beats go to the more raised hand
    } else if (working) {
      // at the laptop: one arm carries it, the other hand types (wandering over the keys, the fingers
      // drumming in turn), and stops while the chibi looks up
      const keys = lookUp ? 0 : 1, ph = t * 17;
      const finger = (k) => 0.3 * keys * Math.max(0, Math.sin(ph + k * 2.1));
      tl = CRADLE;
      tr2 = { ...TYPING, out: TYPING.out + 0.07 * Math.sin(t * 1.9) * keys, bend: TYPING.bend + 0.04 * Math.sin(ph) * keys,
        hand: { ...HANDS.type, index: HANDS.type.index + finger(0), middle: HANDS.type.middle + finger(1), ring: HANDS.type.ring + finger(2), thumb: HANDS.type.thumb + 0.5 * finger(1.5) } };
    } else if (mood === "thinking") {
      const tap = tapT >= 0 ? Math.sin(tapT * 28) * 0.12 * Math.sin(Math.PI * tapT / 0.7) : 0;
      tl = { out: -0.15, fwd: 0.75, bend: 2.3 + tap, lift: 0.55, push: 0.4, hand: "chin" }; // hand up at the chin (tapping it), that shoulder hunched
      tr2 = { out: 0.15, fwd: 0.25, bend: 0.9 };                      // other arm relaxed, a little bent
    } else if (sleepK > 0.5) {
      tl = tr2 = { out: 0.14, fwd: 0.1, bend: 0.15, hand: "limp" };   // arms hang limp
    }
    // walking: each arm swings against the leg on its side, elbows relaxed and bent, folding up on the
    // forward swing and opening on the back swing a beat behind the shoulder (the forearm trails)
    // peeking: the screen-right hand goes to the stage's edge, open, and closes on it
    const gripping = enter?.phase === "peek";
    if (gripping) tr2 = { ...GRIP, hand: enter.t < 0.3 ? "open" : "grip" };
    let armS = [1.4, 0.55]; // joint springs [freq Hz, damping]; the gesturing arm (if any) gets its own
    if (model && gait.A > 0.003) {
      const legs = model.userData.rig.legs, k = legs[0].sign > 0 ? 0 : 1, w = Math.min(1, gait.A / 0.3);
      const swing = (p, i, vel) => {
        // (at a run the knee comes up high in front, so the thigh swings about a place further forward)
        const hip = legPose[i].hip, lagged = gaitLeg((gait.ph + i * 0.5 + 0.93) % 1, gait.A, feet[i].st).hip / gait.A; // -1 .. 1
        const bend = 0.85 + 0.45 * run + (0.5 - 0.3 * run) * Math.max(0, -lagged) - 0.3 * Math.max(0, lagged); // (elbows up at a run)
        return { ...p, out: p.out + 0.03 * w, fwd: p.fwd - 0.8 * (hip - 0.4 * run), bend: lerp(p.bend, bend, w), sway: clamp(0.06 * vel.fwd, -0.35, 0.35) }; // (the fingers trail the hand)
      };
      tr2 = swing(tr2, k, armRv); tl = swing(tl, 1 - k, armLv);
      armS = [2.4, 0.5];  // loose enough that the hands trail the shoulders a little
    }
    if (working) armS = [2.4, 0.8];
    let gestS = armS, gestArm = null;
    if (mood === "thinking" && !working && model) { gestArm = model.userData.rig.left; gestS = [4, 0.5]; }
    if (gripping) { gestArm = model.userData.rig.right; gestS = [3, 0.7]; }
    if (debugArm?.left) tl = debugArm.left;
    if (debugArm?.right) tr2 = debugArm.right;
    // pointer cursor wherever a click does something (high five or spin). Only re-checked after the cursor
    // moves, at most ~10x a second, one pick at a time.
    if (model && cursorMoved && !picking && t - hoverAt > 0.1) {
      cursorMoved = false; hoverAt = t;
      const setCursor = (on) => { renderer.domElement.style.cursor = on ? "pointer" : ""; };
      if (canHighFive() && reachFor(cursorPx)) setCursor(true);
      else { picking = true; onChibiAsync(cursorPx).then((hit) => { picking = false; setCursor(hit); }); }
    }
    if (fiveT >= 0 && mood !== "idle") fiveT = -1; // a question interrupts it
    if (fiveT >= 0) {
      fiveT += dt;
      let pose = null, spr = [2.2, 0.7];
      const hit = fiveHit0;
      if (fiveT < 0.45) pose = { out: hit.out + 0.15, fwd: hit.fwd - 0.5, bend: 1.9, lift: 0.5, push: -0.8 }; // wind up: hand back by the ear, shoulder drawn back
      else if (fiveT < 0.8) { pose = hit; spr = [5, 0.45]; }                            // slap: palm onto the cursor, the shoulder behind it
      else if (fiveT < 1.15) pose = { out: hit.out, fwd: hit.fwd - 0.1, bend: 0.7, push: 0.5, hand: "open" }; // hold
      else fiveT = -1;                                                                                  // drop
      if (!fiveHit && fiveT > 0.55) {
        fiveHit = true; grin(1.4); hop(0.3); nudge(1.2);
        flick(fiveArm === model.userData.rig.left ? handL : handR, -9); // the fingers are pushed back on impact
        burst(toPx(palmCenter(fiveArm), _px));
      }
      if (pose) {
        if (fiveArm === model.userData.rig.left) tl = pose; else tr2 = pose;
        gestArm = fiveArm; gestS = spr;
      }
    }
    // wave: elbow out at shoulder height, forearm up; the forearm swings from the elbow while the
    // upper arm barely moves and the hand trails a beat behind (follow-through), then the arm drops
    palmTilt = 0;
    if (waveT >= 0 && mood !== "idle") waveT = -1; // a question interrupts it
    if (waveT >= 0) {
      waveT += dt;
      palmArm = model.userData.rig.right;
      const W0 = 0.3, W1 = 2.3;                                      // swinging from W0 to W1
      if (waveT < W1 + 0.15) {
        const w = waveT - W0, ph = w * 12.5;                         // ~2 waves a second
        const env = waveT < W0 ? 0 : Math.min(1, w / 0.25, (W1 - w - W0) / 0.3 + 1); // ease in / out
        const sw = Math.sin(ph) * Math.max(0, env);
        tr2 = { out: 1.65 + Math.sin(ph + 0.4) * 0.04 * env, fwd: 0.3, bend: 0.25, curl: 1.2 + sw * 0.35, lift: 0.8, // (an arm that high takes the shoulder up with it)
          hand: "open", sway: Math.cos(ph - 0.8) * 0.3 * Math.max(0, env) };  // the fingers drag behind the hand's rocking
        palmTilt = -0.1 - Math.sin(ph - 0.8) * 0.5 * Math.max(0, env); // fingers upright, rocking behind the forearm
        gestArm = model.userData.rig.right; gestS = waveT < W0 ? [2.5, 0.75] : [4.5, 0.8];
      } else {
        waveT = -1;
        nudge(1); // no lip sync for the greeting: it only talks when answering a message
      }
    }
    lean = lerp(lean, fiveT > 0.45 ? 0.06 : 0, 1 - Math.exp(-dt * (fiveT > 0.45 ? 18 : 6)));
    palmW = lerp(palmW, fiveT >= 0 || waveT >= 0 ? 1 : 0, 1 - Math.exp(-dt * 8));
    const sl = model && gestArm === model.userData.rig.left ? gestS : armS, sr = model && gestArm === model.userData.rig.right ? gestS : armS;
    springPose(armL, armLv, tl, sl[0], sl[1], dt); springPose(armR, armRv, tr2, sr[0], sr[1], dt);
    // shoulders: whatever the arm's pose asks, rising a touch with each breath; slumped forward asleep
    const shBase = breath * 0.06 * (1 - sleepK) - 0.3 * sleepK;
    for (const [sh, target, spr] of [[shL, tl, sl], [shR, tr2, sr]]) {
      stepSpring(sh.lift, (target.lift ?? 0) + shBase, Math.max(2.5, spr[0]), 0.6, dt);
      stepSpring(sh.push, (target.push ?? 0) + 0.35 * sleepK, Math.max(2.5, spr[0]), 0.7, dt);
    }
    // fingers: toward the pose's hand shape, a little springy
    for (const [hand, now, target] of [[handL, handLx, tl], [handR, handRx, tr2]]) {
      const want = (typeof target.hand === "object" ? target.hand : HANDS[target.hand]) ?? HANDS.relaxed;   // (a name, or the values themselves)
      for (const k of HAND_KEYS) now[k] = stepSpring(hand[k], k === "sway" ? target.sway ?? 0 : want[k], 5, 0.6, dt);
    }

    if (model) {
      const rig = model.userData.rig;
      // walking: which side's leg is forward. The hips twist with it and the chest against it, a beat late;
      // the head takes most of the chest's twist back out, so the face holds steady over the swinging body
      const twist = legPose[0].hip * rig.legs[0].sign + legPose[1].hip * rig.legs[1].sign;
      stepSpring(chestTwist, twist, 2.5, 0.5, dt);
      // head turn split between neck (40%) and head (60%) so it bends naturally
      // (the nod to the music goes on after the springs, which would smooth the beat away)
      _e.set(clamp(head.x.x + grooveNod, -0.45, 0.5), clamp(head.y.x - 0.7 * (0.3 * chestTwist.x - 0.15 * twist), -0.8, 0.8), clamp(head.z.x + grooveRoll, -0.4, 0.4), "YXZ");
      _q.setFromEuler(_e);
      poseBone(rig.neck, _q2.identity().slerp(_q, 0.4));
      poseBone(rig.head, _q2.identity().slerp(_q, 0.6));
      poseBrows(model.userData.brows, look);
      // torso: the peek's lean curves up through the spine; walking, the pelvis rolls and twists with the
      // strides while the chest counter-twists, and the upper body pitches with speed changes
      const pelvisRoll = gaitSway * 1.6;
      poseBone(rig.hips, _q.setFromEuler(_e.set(0, -0.15 * twist, pelvisRoll, "YXZ")));
      for (const s of rig.spines) poseBone(s, _q.setFromEuler(_e.set(upperLean.x * 0.3, 0.12 * chestTwist.x, -0.15 * peekLean - 0.4 * pelvisRoll, "YXZ")));
      poseBone(rig.spine, _q.setFromEuler(_e.set(-breath * 0.015 + nod * 0.05 + upperLean.x * 0.4, 0.06 * chestTwist.x, -0.15 * peekLean, "YXZ")));
      // legs: hip swing (+ forward), knee bend, and the foot kept flat to the floor plus its own roll
      rig.legs.forEach((lg, i) => poseLeg(lg, legPose[i]));
      const dl = debugShoulder?.left, dr = debugShoulder?.right;
      poseShoulder(rig.left, dl?.lift ?? shL.lift.x, dl?.push ?? shL.push.x);
      poseShoulder(rig.right, dr?.lift ?? shR.lift.x, dr?.push ?? shR.push.x);
      poseArm(rig.left, armL);
      poseArm(rig.right, armR);
      rig.left.hand.bone.quaternion.copy(rig.left.hand.rest); rig.right.hand.bone.quaternion.copy(rig.right.hand.rest);
      if (palmArm && palmW > 0.01) {
        // palm toward the camera, in model space
        model.worldToLocal(_v.copy(camera.position)).sub(model.worldToLocal(palmArm.hand.bone.getWorldPosition(_v2))).normalize();
        aimPalm(model, palmArm, _v, palmW, palmTilt);
      }
      poseHand(rig.left.fingers, debugHand?.left ?? handLx);
      poseHand(rig.right.fingers, debugHand?.right ?? handRx);
    }

    // body follows pointer a little; sways while thinking
    // body: follows the pointer a little, leans in while talking (rolling with the head), sways while thinking
    // (while entering: turned toward the middle instead)
    // (at the laptop: turned aside, so the visitor sees it and the face both)
    stepSpring(bodyYaw, enter ? enterYaw : working ? workSide * LAPTOP_TURN + pointer.x * 0.08
      : pointer.x * 0.25 * (1 - sleepK) + (mood === "thinking" ? thinkSide * 0.08 + Math.sin(t * 1.5) * 0.04 : 0),
      enter ? 2.5 : 1, enter ? 0.75 : 0.7, dt);
    talkLean = lerp(talkLean, mood === "talking" ? 0.035 : 0, 1 - Math.exp(-dt * 4));
    // YXZ: pitch and roll are about the body's own axes, whichever way it's turned
    body.rotation.set(nod * 0.06 + lean + talkLean + sleepK * 0.05 + bodyPitch.x, bodyYaw.x + spinS.x,
      Math.sin(t * 1.1) * 0.02 + (mood === "talking" ? head.z.x * 0.2 : 0)
      - 0.55 * peekLean + gaitSway * 0.6, "YXZ"); // leaning out to peek (top toward the middle); a slight waddle
    baseYaw = body.rotation.y;
    if (debugView?.yaw) body.rotation.y += debugView.yaw; // lab turntable (the lights stay put, as on the site)
    // hips shifting over the planted foot, along the body's own sideways axis
    body.position.set(gaitSway * Math.cos(bodyYaw.x), 0, -gaitSway * Math.sin(bodyYaw.x));
    const sq = THREE.MathUtils.clamp(squash.x, 0.75, 1.3);
    body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    root.position.y = y;
    // walking, each foot is held to its place, on the floor or on its way through the air (see the walk cycle):
    // the leg is twisted until the foot points as it should, then turned at the hip until the ball of the foot is
    // there, whatever the body above it has done this frame (twice: the second round corrects the first's
    // small-angle guess). Then the body rides at about the height that puts its lower foot on the floor.
    // (not on the lab's turntable, which turns the body and so the places' frame)
    let low = Infinity;   // how far off the floor the lower foot is, with the body where it is
    const walking = model && gait.on && !debugView?.yaw;
    // one round of it for a leg: twisted to point the foot, then turned at the hip to place it
    const hold = (lg, ft, p) => {
      const dx = lg.ball.getWorldPosition(_v).x - lg.foot.bone.getWorldPosition(_v2).x, dz = _v.z - _v2.z, turn = ft.tyaw - Math.atan2(dx, dz);
      // (a foot kicked up behind at a run points at the floor, and has no heading to speak of: its twist stays as it was)
      if (Math.hypot(dx, dz) > 0.4 * lg.toe) p.turn = clamp(p.turn + turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI)), -0.8, 0.8);
      poseLeg(lg, p);
      lg.ball.getWorldPosition(_v);
      const s = Math.sin(ft.tyaw), c = Math.cos(ft.tyaw);  // forward and sideways over the floor, as the foot points
      const ex = ft.tx - _v.x, ez = ft.tz - _v.z, lever = Math.max(0.15, lg.thigh * Math.cos(p.hip) + lg.shin * Math.cos(p.knee - p.hip));
      p.hip = clamp(p.hip + (ex * s + ez * c) / lever, -1.1, 1.1);
      p.roll = clamp(p.roll + (ex * c - ez * s) / lever, -0.6, 0.6);
      // (the knee folds no further than leaves the foot that 0.15 below the hip: any higher and turning the hip
      // no longer carries the foot along the floor, the leg has two ways to its place and snaps between them)
      p.knee = Math.min(p.knee, p.hip + Math.acos(clamp((0.15 - lg.thigh * Math.cos(p.hip)) / lg.shin, -1, 1)));
      poseLeg(lg, p);
    };
    if (walking) {
      const ride = standS.x + gaitHop;   // about how far from here the body will ride this frame (see below)
      const give = smooth((enter.t - enter.tOut) / 0.5);  // (not at once: it steps out of a lean, a foot under the floor)
      model.userData.rig.legs.forEach((lg, i) => {
        const ft = feet[i], p = legPose[i], fresh = ft.fresh;
        if (fresh) {
          ft.yaw = ft.tyaw = Math.atan2(lg.ball.getWorldPosition(_v).x - lg.foot.bone.getWorldPosition(_v2).x, _v.z - _v2.z);
          ft.x = ft.tx = _v.x; ft.z = ft.tz = _v.z; ft.fresh = false;
        } else { hold(lg, ft, p); hold(lg, ft, p); }
        const off = lg.ball.getWorldPosition(_v).y - lg.floor;
        low = Math.min(low, off);        // the lower one carries the body
        // No foot goes through the floor: the knee gives by what the ball would be under it (the leg, hip to
        // ankle, that much shorter), and the foot is put in its place again.
        if (!fresh && off + ride < 0) {
          const d = lg.up.bone.getWorldPosition(_v).distanceTo(lg.foot.bone.getWorldPosition(_v2)), ts = 2 * lg.thigh * lg.shin;
          const bend = (d) => Math.acos(clamp((d * d - lg.thigh ** 2 - lg.shin ** 2) / ts, -1, 1));
          p.knee += give * (bend(d + off + ride) - bend(d));
          hold(lg, ft, p); hold(lg, ft, p);
        }
      });
    }
    // (eased: the back leg, up on its toes, carries the body until the frame it leaves the floor. A body that
    // drops to the other leg there and then, at these quick steps, shakes the whole figure. So a planted foot
    // can be a little over the floor, or its knee a little more bent than its step asks.)
    // At a run the hop between steps is the body's own: the legs set only where it rides at the bottom of it,
    // with a foot under it. For the rest of the step that stays put, and the planted knee gives and pushes to suit.
    if (!walking || gaitHop <= 0.1 * run * RUN_HOP) standT = walking ? -low - gaitHop : 0;
    root.position.y += stepSpring(standS, standT, 3, 1, dt) + gaitHop;
    // the hair and the hood swing after everything else has moved (reduced motion: they stay put)
    if (model) stepJiggle(model.userData.jiggle, dt, debugJiggle?.amount ?? (reduceMotion ? 0 : 1), debugJiggle?.hold);
    placeAttachments();
    const lift = Math.max(0, y) / 0.35;                 // 0 on the ground .. 1 at the top of a hop
    blob.visible = !!model;
    // the peek's grip: the knuckles are held on the stage's edge, so only the fingers show, lying over it
    gripW = clamp(stepSpring(gripS, gripping ? 1 : 0, gripping ? 2.2 : 3, 1, dt), 0, 1);
    if (model && gripW > 0.002) {
      const a = model.userData.rig.right, knuckle = a.fingers.fingers[1].joints[0].bone, f = GRIP_AT.fingers;
      const spot = (z) => _spot.set(edgeX(GRIP_AT.y, z) + GRIP_AT.x, GRIP_AT.y, z);   // the knuckles' place on the edge, that far forward
      // from the wrist to the knuckles: a guess at first, then as the hand turned out to lie (the wrist only bends
      // so far: see aimPalm), carried from frame to frame
      const first = !_off.lengthSq();
      if (first) _off.copy(f).multiplyScalar(GRIP_AT.palm);
      // how far forward: as far in front of the body as the arm reaches, GRIP_AT.z at most (the edge is further out
      // the further back: so twice). Eased, or the hand lunges as the edge comes within reach.
      a.arm.bone.getWorldPosition(_shoulder);
      let z = root.position.z + GRIP_AT.z;
      for (let n = 0; n < 2; n++) {
        const side = Math.hypot(spot(z).x - _off.x - _shoulder.x, _spot.y - _off.y - _shoulder.y);
        z = Math.min(z, _shoulder.z + Math.sqrt(Math.max(0, (0.97 * a.len) ** 2 - side * side)) + _off.z);
      }
      gripZ = first ? z : lerp(gripZ, z, 1 - Math.exp(-dt * 8));
      for (let n = 0; n < 2; n++) {
        reachTo(a, armR, _wrist.copy(spot(gripZ)).sub(_off), gripW);
        model.getWorldQuaternion(_q).invert();
        a.hand.bone.quaternion.copy(a.hand.rest);
        aimPalm(model, a, _gn.set(f.z, 0, -f.x).applyQuaternion(_q), gripW, 0, _gf.copy(f).applyQuaternion(_q)); // (the palm faces away from the visitor)
        knuckle.getWorldPosition(_off).sub(a.hand.bone.getWorldPosition(_v));
      }
    } else _off.set(0, 0, 0);
    blob.position.x = root.position.x; blob.position.z = root.position.z;
    // the key light keeps its angle, and its shadow box stays on the chibi, wherever it walks
    key.position.set(root.position.x + 2, 4, root.position.z + 4); key.target.position.set(root.position.x, 0, root.position.z);
    blob.scale.setScalar(1 - 0.35 * lift);
    blob.material.opacity = (1 - 0.5 * lift) * THREE.MathUtils.clamp(outS.x, 0, 1); // no shadow giving the peek away

    // keep framing nice on narrow screens; closer in when mini
    miniK = lerp(miniK, miniT, 1 - Math.exp(-dt * 6));
    // the frame follows the CSS (it changes as the chat opens and closes on phones), easing at about the CSS pace
    if (t - cssAt > 0.2) { cssAt = t; readShift(); }
    for (let i = 0; i < 2; i++) frameK[i] = lerp(frameK[i], frameT[i], 1 - Math.exp(-dt * 6));
    if (miniT === 0 && miniK < 0.001) frameFull(camera.aspect);
    // mini: frames y -0.1 .. 2.7 so the head stays in the small canvas at the top of a hop (+stretch)
    camera.position.z = lerp(fullZ, 4.9, miniK);
    camera.lookAt(0, lerp(fullY, 1.3, miniK), 0);
    applyShift();
    if (debugView) viewCamera();
  }

  // things glued to the head: the name tag, and the emotes beside it
  function placeAttachments() {
    if (!model) return;
    // move the tag by however the head moved from its rest pose (turns, nods, hops, spins, sway),
    // as if it were glued to the head: no lag, no drift
    const { headRest } = model.userData.rig, headBone = model.userData.rig.head.bone;
    headBone.getWorldQuaternion(_q).multiply(_q2.copy(headRest.q).invert());
    tag.group.quaternion.copy(_q);
    // (the headphones' band comes up to where the tag is: it stays above them)
    const worn = clamp(headsetS.x, 0, 1);
    tag.group.position.set(0, TAG_Y + TAG_LIFT * worn, 0).sub(headRest.pos).applyQuaternion(_q).add(headBone.getWorldPosition(_v));
    const tagScale = Math.max(0, 1 - miniK * 1.6) * Math.max(0, tagS.x); // gone well before the box is done shrinking
    tag.group.scale.setScalar(tagScale);
    tag.group.visible = tagScale > 0.01 && !debugView?.noTag;
    // the laptop rides on the carrying hand: level, its keys toward the chibi, in the body's frame (so it
    // turns, hops and squashes with the body)
    if (laptop?.group.visible) {
      body.worldToLocal(model.userData.rig.left.hand.bone.getWorldPosition(_v));
      laptop.group.position.copy(_v).add(LAPTOP_AT);
      laptop.group.rotation.set(0, Math.PI, 0);
      laptop.group.scale.setScalar(Math.max(laptopS.x, 0.001));
    }
    // the headphones: they pop up over the head, and come down onto it pulled wide open (widest most of the way
    // down, where the cups pass the hair), closing onto the ears at the end
    const hs = model.userData.headset;
    if (hs) {
      const size = THREE.MathUtils.smoothstep(worn, 0, HEADSET_IN);
      hs.group.visible = size > 0.01;
      hs.group.scale.set(size * (1 + HEADSET_OPEN * Math.sin(Math.PI * Math.sqrt(1 - worn))), size, size);
      hs.group.position.copy(hs.middle).y += HEADSET_LIFT * (1 - worn);
    }
    // emotes beside the head: z's while asleep, a thought bubble while thinking, the "!" when an answer comes,
    // notes while listening
    if (asleep || mood === "thinking" || aha || listening) {
      toPx(headBone.getWorldPosition(_v).add(_v2.set(0.45, 0.55, 0)), _px);
      for (const el of [zzz, thoughts, aha, notes]) if (el) { el.style.left = `${_px.x}px`; el.style.top = `${_px.y}px`; }
    }
  }

  // lab camera: `dist` from the chibi, looking straight at height `y` (and `x`); with `at`, looking at that bone
  // instead (x and y then offset from it); `pitch` raises the camera to look down on it (rad; - looks up from
  // below); without `dist`, the site's framing
  function viewCamera() {
    if (debugView.dist === undefined) return;
    let x = debugView.x ?? 0, y = debugView.y ?? 1.05, z = 0;
    const bone = debugView.at && model?.getObjectByName(debugView.at);
    if (bone) { bone.getWorldPosition(_v); x = _v.x + (debugView.x ?? 0); y = _v.y + (debugView.y ?? 0); z = _v.z; }
    const pitch = debugView.pitch ?? 0;
    camera.position.set(x, y + debugView.dist * Math.sin(pitch), z + debugView.dist * Math.cos(pitch));
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld();
  }

  function draw() { renderer.render(scene, camera); }
  function animate() { update(clock.getDelta()); draw(); }
  // which screen refreshes get drawn: all of them up to ~165 Hz, unless the device can't keep up (see pacer.js)
  const pacer = createPacer();
  let paused = lab;
  function tick(ts) {
    frame = requestAnimationFrame(tick);
    if (paused || !pacer.frame(ts)) return;
    animate();
  }

  const resizeObserver = new ResizeObserver(() => {
    readShift();
    width = container.clientWidth || 1; height = container.clientHeight || 1;
    applyShift();
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width, height);
    renderer.render(scene, camera); // resizing clears the canvas; redraw now so it doesn't flicker mid-animation
  });
  resizeObserver.observe(container);

  // dev-only handle for poking at poses from the console / test scripts
  let debugFace = null, debugShoulder = null, debugHand = null, debugArm = null, debugJiggle = null;
  if (import.meta.env.DEV) {
    window.__chibi = {
      setMood: (m) => { mood = m; }, setFace: (f) => { debugFace = f; }, camera, renderer,
      // hold the eyes somewhere: [x, y] from -1 to 1 (+ right on screen, up), or null to let go
      setGaze: (g) => { debugGaze = g; },
      viseme: visemeFor, // the mouth shape for a letter: { open, lips, teeth, lower }, as setFace's { mouth, lips, teeth, lower }
      fidget: startFidget, sleep: () => { lastActive = -1e3; asleep = true; }, hop, spin,
      gesture: (name) => { mood = "talking"; gesture = GESTURES[name]; nextGesture = Infinity; }, enter: startEntrance,
      wave: () => { waveT = 0; grin(1.6); },
      // a high five onto stage pixel (x, y), as a click there would; false if no arm can reach it
      highFive: (x, y) => {
        const px = new THREE.Vector2(x, y), arm = canHighFive() && reachFor(px);
        if (!arm) return false;
        fiveArm = palmArm = arm; fiveHit0 = aimAt(arm, px); fiveT = 0; fiveHit = false; express("focused", 0.5);
        return true;
      },
      // --- deterministic lab (chibi-lab.html, scripts/shots.mjs) ---
      pause: (on = true) => { paused = on; if (!on) clock.getDelta(); },
      // advance `sec` seconds in fixed steps, then draw once (or not: `show` false, for a script that only measures)
      step: (sec, fps = 60, show = true) => { for (let i = Math.round(sec * fps); i > 0; i--) update(1 / fps); if (show) draw(); return now; },
      seed: (n) => { rand = mulberry32(n); },
      auto: (on) => { auto = on; if (!on) { blinkT = -1; fidget = null; } },
      skipEntrance: () => { if (enter) endEntrance(); tagS.x = outS.x = 1; tagS.v = outS.v = 0; bodyYaw.x = bodyYaw.v = 0; },
      setPointer: (x, y) => { pointer.set(x, y); },
      // hold a shoulder ("left" / "right" on screen) at { lift, push }, whatever the chibi is doing; null lets go
      setShoulder: (side, v) => { debugShoulder = { ...debugShoulder, [side]: v }; },
      // hold an arm in a pose (see poseArm; it may name a `hand` and carry the shoulder's `lift` / `push`)
      setArm: (side, pose) => { debugArm = { ...debugArm, [side]: pose }; },
      // hold a hand's fingers in one of HANDS (by name) or at given values (missing ones 0: as modelled)
      setFingers: (side, v) => {
        const pose = typeof v === "string" ? HANDS[v] : v && { ...Object.fromEntries(HAND_KEYS.map((k) => [k, 0])), ...v };
        debugHand = { ...debugHand, [side]: pose };
      },
      hands: Object.keys(HANDS),
      // { yaw: turntable (rad), dist / x / y: camera distance and the point it looks at, at: a bone's name to look
      // at instead (x / y then offset from it), pitch: camera raised to look down (rad), noTag: hide the name tag };
      // null for the site's view.
      // Applies to the current pose without advancing time, and redraws.
      view: (v) => {
        debugView = v;
        if (model) { body.rotation.y = baseYaw + (v?.yaw ?? 0); placeAttachments(); }
        if (v) viewCamera();
        draw();
      },
      capture: () => { draw(); return renderer.domElement.toDataURL("image/png"); },
      // every bone's world position
      probe: () => {
        const out = {};
        model?.traverse((o) => { if (o.isBone) out[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray(); });
        return out;
      },
      state: () => ({ t: now, mood, asleep, hopPhase, waveT, fiveT, spinT, enter: enter?.phase ?? null,
        // the walk: its cycle's phase, the stride (rad), and which feet are on the floor ([left, right], as rig.legs)
        gait: { ph: +gait.ph.toFixed(4), A: +gait.A.toFixed(4), planted: feet.map((ft) => gait.on && ft.down) },
        grip: enter?.phase === "peek" && gripW > 0.98 ? _spot.toArray() : null,   // where the screen-right hand's knuckles are held, while it's on the stage's edge
        // where it's looking: the pointer (-1 .. 1), the head's pitch and yaw (rad), the eyes (-1 .. 1; + right, up)
        pointer: [pointer.x, pointer.y], head: [head.x.x, head.y.x], body: bodyYaw.x, fidget, gaze: [gaze.x.x / GAZE.x, gaze.y.x / (gaze.y.x > 0 ? GAZE.up : GAZE.down)],
        face: faceRig && Object.fromEntries(TARGETS.map((name) => [name, +faceRig.influences[faceRig.at[name]].toFixed(3)])), asleep,
        // the expression the face is easing toward, and the brows now (rad): [left, right] lift and tilt
        laptop: +laptopS.x.toFixed(3), headset: +headsetS.x.toFixed(3), groove: +grooveK.toFixed(3), tag: +tagS.x.toFixed(3),
        expression, brows: { lift: look.lift.map((s) => +s.x.toFixed(3)), tilt: look.tilt.map((s) => +s.x.toFixed(3)) },
        // each bouncing part's swing from rest (rad): [side, up]
        jiggle: model && Object.fromEntries(model.userData.jiggle.map((s) => [s.def.name, s.swing.map((v) => +v.toFixed(4))])) }),
      // the bounce of the hair and hood (jiggle.js): { amount: 0 rigid .. 1 as tuned, hold: { hairFront: [side, up] (rad) } }; null lets go
      setJiggle: (v) => { debugJiggle = v; },
      expressions: Object.keys(EXPRESSIONS), express,   // express(name, seconds): as an answer's "?" or an apology does
      // setLaptop(true | false): hold the laptop out or away whatever the mood, null lets go
      setLaptop: (on) => { debugLaptop = on; },
      // how near each hand is to the head right now (clearance.js; scripts/clearance-check.mjs)
      clearance: () => { scene.updateMatrixWorld(true); return handClearance(model.userData.clearance ??= rigClearance(model)); },
      jiggle: JIGGLE,
      // strengths of the material looks (looks.js): { ao, hair, sheen, skin, eyes } from 0 (off) up, and
      // `debug` (1: materials, 2: contact shading, 3: hair band, 4: strand direction)
      looks: LOOKS,
      setLook: (v) => { for (const [k, x] of Object.entries(v)) faceU[LOOK_UNIFORM[k]].value = x; draw(); },
      // how smoothly it's being drawn: the screen's rate, how often a frame is drawn, the spacing of the frames
      stats: () => pacer.stats(),
      // the chibi posed by the clip in the GLB at `url` (its first animation) at each of `times`, from rest:
      // { t: { bone: position in the model's own frame (the GLB's scene space) } } (scripts/clip-proof.mjs)
      testClip: async (url, times) => {
        const gltf = await new GLTFLoader().loadAsync(url);
        const { rest } = model.userData, clip = bindClip(gltf.animations[0], restFrames(gltf.scene), rest);
        const out = {};
        for (const t of times) {
          for (const r of rest.values()) r.obj.quaternion.copy(r.r);
          clip.sample(t, (bone, q) => bone.quaternion.copy(q));
          model.updateMatrixWorld(true);
          const pos = (out[t] = {});
          model.traverse((o) => { if (o.isBone) pos[o.name] = model.worldToLocal(o.getWorldPosition(new THREE.Vector3())).toArray(); });
        }
        return out;
      },
    };
  }

  animate(); // start last, once everything it touches is declared
  frame = requestAnimationFrame(tick);

  const controls = {
    // a question was asked: ponder
    think() {
      wake(); mood = "thinking";
      speech = ""; speechPos = 0;
      thinkSide = workSide = rand() < 0.5 ? -1 : 1; nextPonder = now + 1.2;
      thinkStart = now;
    },
    // first streamed chunk arrived: "aha!"
    startTalking() {
      wake();
      if (mood === "thinking" && model) {
        aha?.remove();
        express("surprised", 0.5);
        aha = document.createElement("div");
        aha.className = "aha"; aha.textContent = "!";
        container.appendChild(aha);
        const el = aha;
        later(() => { el.remove(); if (aha === el) aha = null; }, 900);
      }
      mood = "talking"; talkDone = false; talkEnd = 0;
      gesture = GESTURES.rest; nextGesture = 0; newPhrase(0.6);
      if (!reduceMotion) hop(0.35);
    },
    // `chunk` is the part of the answer that just arrived
    speakChunk(chunk) {
      lastActive = now;
      speak(chunk);
    },
    // the answer has fully arrived (or failed): finish saying it, then relax
    done() {
      talkDone = true;
      if (mood === "thinking") mood = "idle";
    },
    // a song started or stopped playing: headphones on or off (the promise settles once they are there to be worn)
    setHeadset(on) {
      headsetOn = on;
      return on && model ? loadHeadset(model) : undefined;
    },
    // switch between the full-size stage and the small companion
    setMini(on) {
      miniT = on ? 1 : 0;
      if (on && enter) { endEntrance(); greet(); } // the mini framing only covers the middle
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      progressListeners.delete(progressFn);
      removeEventListener("pointermove", onPointerMove);
      removeEventListener("pointerdown", onPointerMove);
      removeEventListener("keydown", wake);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("click", onClick);
      resizeObserver.disconnect();
      tag.dispose();
      if (laptop) { body.remove(laptop.group); laptop.dispose(); }
      zzz.remove(); thoughts.remove(); aha?.remove(); notes.remove();
      if (model) body.remove(model); // keep the cached model itself alive for the next mount
      envMap.dispose(); pmrem.dispose();
      blob.geometry.dispose(); blob.material.dispose(); blobTex.dispose();
      pickTarget.dispose();
      renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
  if (import.meta.env.DEV) window.__chibi.controls = controls;
  return controls;
}
