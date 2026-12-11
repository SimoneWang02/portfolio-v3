// Finds the links in a line of a chat reply: markdown [text](url), full URLs, bare domains like
// linkedin.com/in/…, and emails. Returns the line in pieces: plain strings, and { href, label } for each link.
const TLDS = "com|dev|io|org|net|edu|ai|app|me|co|gg|so|xyz";
const LINK = new RegExp(
  [
    String.raw`\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)`,    // 1,2: markdown
    String.raw`([\w.+-]+@[\w-]+(?:\.[\w-]+)+)`,                          // 3: email
    String.raw`(https?:\/\/[^\s<]+)`,                                    // 4: full URL
    String.raw`((?:[a-z0-9-]+\.)+(?:${TLDS})(?![\w-])(?:\/[^\s<]*)?)`,   // 5: bare domain
  ].join("|"),
  "gi",
);
// a bare domain doesn't start in the middle of a word, a path or an address. Checked by hand, not with a
// lookbehind in the pattern: Safari before 16.4 can't read one, and the whole site would fail to start
const MID_WORD = /[\w@./-]/;

// "github.com/x." → "github.com/x" + "."; keep a ")" only if the URL opened one
function trimTrailing(url) {
  let end = url.length;
  while (end > 0) {
    const c = url[end - 1];
    if (".,;:!?'\"".includes(c)) end--;
    else if (c === ")" && !url.slice(0, end).includes("(")) end--;
    else break;
  }
  return [url.slice(0, end), url.slice(end)];
}

export function links(text) {
  const out = [];
  let last = 0, m;
  LINK.lastIndex = 0;
  while ((m = LINK.exec(text))) {
    const [whole, mdText, mdUrl, email, url, domain] = m;
    if (domain && m.index > 0 && MID_WORD.test(text[m.index - 1])) { LINK.lastIndex = m.index + 1; continue; }
    out.push(text.slice(last, m.index));
    last = m.index + whole.length;
    if (mdUrl) out.push({ href: mdUrl, label: mdText });
    else if (email) {
      const [addr, rest] = trimTrailing(email);
      out.push({ href: `mailto:${addr}`, label: addr }, rest);
    } else {
      const [link, rest] = trimTrailing(url || domain);
      out.push({ href: url ? link : `https://${link}`, label: link }, rest);
    }
  }
  out.push(text.slice(last));
  return out.filter((piece) => piece !== "");
}
