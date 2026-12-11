// chibi-lab.html: mounts the chibi with time stopped (createChibi's `lab` option). window.__chibi drives it:
//   await __chibiReady; __chibi.seed(1); __chibi.auto(false); __chibi.hop(); __chibi.step(0.3);
//   __chibi.view({ yaw: 0.6, dist: 2.2, y: 1.5 });
// ?live runs it in real time instead (the entrance and greeting play as on the site), with a panel of buttons
// for every state, gesture and hand shape (no chat or backend needed to see them).
import "../styles.css";
import { createChibi } from "./createChibi.js";

const live = new URLSearchParams(location.search).has("live");
window.__chibiReady = new Promise((resolve, reject) => {
  createChibi(document.getElementById("stage"), { lab: !live, onLoaded: resolve, onError: reject });
});
if (live) window.__chibiReady.then(panel);

function panel() {
  const c = window.__chibi;
  // a high five onto a point beside the chibi (model space -> stage pixels), on whichever side can reach
  const highFive = () => {
    const box = c.renderer.domElement.getBoundingClientRect();
    for (const x of [0.62, -0.62]) {
      const v = c.camera.position.clone().set(x, 1, 0.35).project(c.camera);
      if (c.highFive((v.x + 1) / 2 * box.width, (1 - v.y) / 2 * box.height)) return;
    }
  };
  // thinks, then answers out loud, as when the chat replies
  const answer = () => {
    c.controls.think();
    setTimeout(() => {
      c.controls.startTalking();
      c.controls.speakChunk("Good question! I build full-stack apps, and my favourite part is making them feel alive. Here is how this one works. What else would you like to know?");
      c.controls.done();
    }, 2500);
  };
  const hold = (shape) => { c.setFingers("left", shape); c.setFingers("right", shape); };
  const groups = [
    ["States", [["idle", () => c.setMood("idle")], ["think", () => c.controls.think()], ["think, then answer", answer], ["wave", c.wave],
      ["high five", highFive], ["hop", () => c.hop(1)], ["spin", () => c.spin()], ["sleep", c.sleep]]],
    ["The laptop", [["laptop out", () => c.setLaptop(true)], ["laptop away", () => c.setLaptop(false)], ["laptop free", () => c.setLaptop(null)]]],
    ["The headset", [["headset on", () => c.controls.setHeadset(true)], ["headset off", () => c.controls.setHeadset(false)]]],
    ["Gestures", ["explainL", "explainR", "open", "present", "chest", "shrug"].map((g) => [g, () => c.gesture(g)])],
    ["Hold both hands in a shape", [...c.hands.map((h) => [h, () => hold(h)]), ["let go", () => hold(null)]]],
    ["Hold the eyes", [["left", [-1, 0]], ["right", [1, 0]], ["up", [0, 1]], ["down", [0, -1]], ["up left", [-0.8, 1]], ["free", null]].map(([l, g]) => [`eyes ${l}`, () => c.setGaze(g)])],
    ["Hold a mouth shape", [...["a", "e", "i", "o", "u", "f", "s", "m"].map((ch) => [`"${ch}"`, () => { const v = c.viseme(ch); c.setFace({ mouth: v.open, lips: v.lips, teeth: v.teeth, lower: v.lower }); }]),
      ["all teeth", () => c.setFace({ mouth: 0.9, lips: 0.6, teeth: 0.5, lower: 0.45 })], ["mouth free", () => c.setFace(null)]]],
    ["Hold the face", [["eyes shut", { blink: 1 }], ["eyes half shut", { blink: 0.5 }], ["grin", { happy: 1 }], ["face free", null]].map(([l, f]) => [l, () => c.setFace(f)])],
    ["Hold an expression", [...c.expressions.map((e) => [e, () => c.setFace({ expression: e })]), ["face free", () => c.setFace(null)]]],
    ["Hair and hood", [["bounce", null], ["rigid", { amount: 0 }], ["held up", { hold: Object.fromEntries(c.jiggle.map((p) => [p.name, [0, p.up]])) }],
      ["held to one side", { hold: Object.fromEntries(c.jiggle.map((p) => [p.name, [p.side, 0]])) }]].map(([l, v]) => [l, () => c.setJiggle(v)])],
    ["Camera", [["site", () => c.view(null)], ["upper body", () => c.view({ dist: 2.6, y: 1.3 })], ["3/4", () => c.view({ dist: 2.6, y: 1.3, yaw: 0.6 })],
      ["side", () => c.view({ dist: 2.6, y: 1.3, yaw: 1.5 })], ["back", () => c.view({ dist: 2.6, y: 1.3, yaw: 2.6 })], ["face", () => c.view({ dist: 1.7, y: 1.5 })],
      ["full body", () => c.view({ dist: 5.2, y: 1.15 })]]],
  ];
  // how each material catches the light (looks.js): a strength each, 0 is off
  const looks = [["ao", "Contact shading"], ["hair", "Hair highlight"], ["sheen", "Cloth sheen"], ["skin", "Skin warmth"], ["eyes", "Eye gloss"]];
  const sliders = [];
  const setLooks = (to) => { for (const [k, input, show] of sliders) { input.value = to ?? c.looks[k]; show(); } c.setLook(Object.fromEntries(sliders.map(([k, input]) => [k, +input.value]))); };
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;left:12px;top:12px;z-index:99;width:250px;padding:10px 12px;border-radius:12px;background:#fffffff0;" +
    "box-shadow:0 2px 12px #0002;font:12px/1.4 system-ui,sans-serif;color:#1e1b4b;max-height:calc(100vh - 44px);overflow:auto";
  for (const [title, buttons] of groups) {
    const h = document.createElement("div");
    h.textContent = title;
    h.style.cssText = "font-weight:600;margin:6px 0 4px";
    el.appendChild(h);
    for (const [label, run] of buttons) {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = "margin:0 4px 4px 0;padding:3px 8px;border:1px solid #c7d2fe;border-radius:8px;background:#eef2ff;color:inherit;font:inherit;cursor:pointer";
      b.onclick = () => run();
      el.appendChild(b);
    }
  }
  const heading = (text) => {
    const h = document.createElement("div");
    h.textContent = text;
    h.style.cssText = "font-weight:600;margin:6px 0 4px";
    el.appendChild(h);
  };
  const button = (label, run) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "margin:0 4px 4px 0;padding:3px 8px;border:1px solid #c7d2fe;border-radius:8px;background:#eef2ff;color:inherit;font:inherit;cursor:pointer";
    b.onclick = () => run();
    el.appendChild(b);
  };
  heading("Looks (drag to 0 to switch one off)");
  for (const [k, label] of looks) {
    const row = document.createElement("label"), name = document.createElement("span"), input = document.createElement("input"), val = document.createElement("span");
    row.style.cssText = "display:flex;align-items:center;gap:6px;margin:0 0 2px";
    name.textContent = label; name.style.cssText = "flex:0 0 104px;white-space:nowrap";
    Object.assign(input, { type: "range", min: 0, max: 2, step: 0.05, value: c.looks[k] }); input.style.cssText = "flex:1;min-width:0";
    val.style.cssText = "flex:0 0 26px;text-align:right";
    const show = () => { val.textContent = (+input.value).toFixed(2).replace(/0$/, ""); };
    input.oninput = () => { show(); c.setLook({ [k]: +input.value }); };
    show();
    row.append(name, input, val);
    el.appendChild(row);
    sliders.push([k, input, show]);
  }
  button("all off (as before)", () => setLooks(0));
  button("all on", () => setLooks(null));
  heading("Show");
  for (const [label, debug] of [["normal", 0], ["materials", 1], ["contact shading", 2], ["hair band", 3]]) button(label, () => c.setLook({ debug }));
  document.body.appendChild(el);
}
