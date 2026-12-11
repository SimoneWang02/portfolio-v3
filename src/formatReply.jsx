// Renders a chat reply: "- " / "1. " lines become lists, **bold** becomes <strong>, and links
// (found by replyLinks.js) become <a> tags.
import { links } from "./replyLinks.js";

function anchor(href, label, key) {
  const external = !href.startsWith("mailto:");
  return (
    <a key={key} href={href} {...(external && { target: "_blank", rel: "noopener noreferrer" })}>
      {label}
    </a>
  );
}

function linkify(text) {
  return links(text).map((piece, i) => (typeof piece === "string" ? piece : anchor(piece.href, piece.label, i)));
}

function inline(text) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 ? <strong key={i}>{linkify(part)}</strong> : linkify(part));
}

const ITEM = /^\s*(?:([-*•])|\d+[.)])\s+(.*)$/;

export default function formatReply(text) {
  const blocks = [];
  for (const line of text.split("\n")) {
    const m = line.match(ITEM);
    if (!line.trim() && blocks.at(-1)?.type !== "text") continue; // blank line inside a list
    const type = m ? (m[1] ? "ul" : "ol") : "text";
    const prev = blocks.at(-1);
    if (prev?.type === type) prev.lines.push(m ? m[2] : line);
    else blocks.push({ type, lines: [m ? m[2] : line] });
  }
  return blocks.map((b, i) => {
    if (b.type === "text") {
      const t = b.lines.join("\n").trim();
      return t && <p key={i}>{inline(t)}</p>;
    }
    const List = b.type;
    return <List key={i}>{b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</List>;
  });
}
