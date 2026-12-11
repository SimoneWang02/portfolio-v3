// Checks which parts of a chat reply become links (src/replyLinks.js).
// usage: node scripts/format-check.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { links } from "../src/replyLinks.js";

const link = (href, label = href) => ({ href, label });

assert.deepEqual(links("no links here"), ["no links here"]);
assert.deepEqual(links("See [my repo](https://github.com/x/y) for it"), ["See ", link("https://github.com/x/y", "my repo"), " for it"]);
// a markdown link to an address: one link, no brackets left over
assert.deepEqual(links("- Email: [me@example.com](mailto:me@example.com)"), ["- Email: ", link("mailto:me@example.com", "me@example.com")]);
assert.deepEqual(links("[click](javascript:alert(1))").filter((p) => typeof p !== "string"), [], "only http(s) and mailto links");
assert.deepEqual(links("Write to me@example.com."), ["Write to ", link("mailto:me@example.com", "me@example.com"), "."]);
assert.deepEqual(links("It's at https://example.com/a(b)."), ["It's at ", link("https://example.com/a(b)"), "."]);
assert.deepEqual(links("(see github.com/x)"), ["(see ", link("https://github.com/x", "github.com/x"), ")"]);
assert.deepEqual(links("linkedin.com/in/someone, or simonewang.dev!"),
  [link("https://linkedin.com/in/someone", "linkedin.com/in/someone"), ",", " or ", link("https://simonewang.dev", "simonewang.dev"), "!"]);
// a domain is not picked out of the middle of a word, a path or a file name
assert.deepEqual(links("the file src/app.dev and my_site.com"), ["the file src/app.dev and my_site.com"]);
assert.deepEqual(links("x/foo.com/a, then bar.com"), ["x/foo.com/a, then ", link("https://bar.com", "bar.com")]);
assert.deepEqual(links("a.b.github.io"), [link("https://a.b.github.io", "a.b.github.io")]);

// Safari before 16.4 can't parse a lookbehind, and one in a module loaded at startup leaves the page blank
for (const file of ["../src/replyLinks.js", "../src/formatReply.jsx"]) {
  assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /\(\?<[=!]/, `${file} uses a lookbehind`);
}
console.log("format-check: ok");
