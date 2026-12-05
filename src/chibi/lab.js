// chibi-lab.html: mounts the chibi with time stopped (createChibi's `lab` option). window.__chibi drives it:
//   await __chibiReady; __chibi.seed(1); __chibi.auto(false); __chibi.hop(); __chibi.step(0.3);
//   __chibi.view({ yaw: 0.6, dist: 2.2, y: 1.5 });
// ?live runs it in real time instead (the entrance and greeting play as on the site).
import "../styles.css";
import { createChibi } from "./createChibi.js";

const live = new URLSearchParams(location.search).has("live");
window.__chibiReady = new Promise((resolve, reject) => {
  createChibi(document.getElementById("stage"), { lab: !live, onLoaded: resolve, onError: reject });
});
