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
    ["Gestures", ["explainL", "explainR", "open", "present", "chest", "shrug"].map((g) => [g, () => c.gesture(g)])],
    ["Hold both hands in a shape", [...c.hands.map((h) => [h, () => hold(h)]), ["let go", () => hold(null)]]],
    ["Camera", [["site", () => c.view(null)], ["upper body", () => c.view({ dist: 2.6, y: 1.3 })], ["3/4", () => c.view({ dist: 2.6, y: 1.3, yaw: 0.6 })],
      ["full body", () => c.view({ dist: 5.2, y: 1.15 })]]],
  ];
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;left:12px;top:12px;z-index:99;width:250px;padding:10px 12px;border-radius:12px;background:#fffffff0;" +
    "box-shadow:0 2px 12px #0002;font:12px/1.4 system-ui,sans-serif;color:#1e1b4b";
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
  document.body.appendChild(el);
}
