// The entrance as a filmstrip: the site's own camera on a wide stage, one shot per moment (seconds after it
// starts): the hand on the edge, the peek, stepping out, the run, curving round to arrive. `npm run shots -- entrance`.
// (How smoothly it moves between these moments is measured by `npm run motion-check`.)
const at = (t) => ({ label: `${t.toFixed(2)}s`, run: new Function("c", `c.enter(); c.step(${t});`), views: ["site"] });

export default {
  size: [960, 600],
  views: { site: null },
  shots: [0.3, 0.6, 1, 1.45, 2, 2.6, 2.85, 3.1, 3.3, 3.5, 3.7, 3.9, 4.1, 4.3, 4.5, 4.7, 4.9, 5.1, 5.4, 5.7].map(at),
};
