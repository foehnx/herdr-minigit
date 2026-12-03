// Hard-wraps a commit message at `width` columns, whole words only. Only whitespace separates
// words, so links, paths and other long tokens are never split (a word longer than the width
// gets a line of its own). Line 1, the summary, is never touched.
//
// The body is cut into blocks:
//   - paragraphs: consecutive non-blank lines, reflowed together;
//   - list items (`- `, `* `, `+ `, `1. `, `1) `): reflowed with a hanging indent;
//   - kept as they are: blank lines, `#` comment lines, indented lines (code) that don't
//     continue a list item, and any line that starts with a word and a colon
//     (`Tag: …`, `Signed-off-by: …`); such a line also ends the paragraph above it.
// Reflowing only changes whitespace, so a cursor maps across by counting non-blank characters.

const LIST = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TAG = /^[^\s:]+:(\s|$)/; // `Tag: …`, not `https://…`
const WS = /\s/;

function blocks(lines) {
  const out = [{ keep: true, start: 0, end: Math.min(1, lines.length) }];
  let i = 1;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim() || l.startsWith("#")) { out.push({ keep: true, start: i, end: ++i }); continue; }
    let group = i;
    while (group < lines.length && lines[group].trim() && !lines[group].startsWith("#")) group++;
    if (TAG.test(l)) { out.push({ keep: true, start: i, end: ++i }); continue; }
    const marker = LIST.exec(l);
    if (!marker && WS.test(l[0])) { out.push({ keep: true, start: i, end: ++i }); continue; }
    let k = i + 1;
    // A list item takes following lines indented up to its text (deeper is code); a plain paragraph stops at any indent.
    const depth = (x) => x.length - x.trimStart().length;
    while (k < group && !LIST.test(lines[k]) && !TAG.test(lines[k]) && depth(lines[k]) <= (marker ? marker[0].length : 0)) k++;
    out.push({ keep: false, start: i, end: k, prefix: marker ? marker[0] : "", hang: marker ? " ".repeat(marker[0].length) : "" });
    i = k;
  }
  return out;
}

function fill(b, lines, width, trailingSpace) {
  const words = lines.slice(b.start, b.end).join(" ").slice(b.prefix.length).split(/\s+/).filter(Boolean);
  const out = [];
  let cur = b.prefix;
  let fresh = true; // `cur` holds only the prefix / hang so far
  for (const w of words) {
    if (fresh) { cur += w; fresh = false; continue; }
    if (cur.length + 1 + w.length <= width) cur += " " + w;
    else { out.push(cur); cur = b.hang + w; }
  }
  out.push(trailingSpace && !fresh ? cur + " " : cur);
  return out;
}

const overflows = (b, lines, width) => lines.slice(b.start, b.end).some((l) => l.trimEnd().length > width);

// Index just past the `n`-th non-blank character, then past up to `ws` blanks.
function seek(text, n, ws) {
  let j = 0;
  for (let c = 0; c < n && j < text.length; j++) if (!WS.test(text[j])) c++;
  for (let k = 0; k < ws && j < text.length && WS.test(text[j]); k++) j++;
  return j;
}

/**
 * Reflows `text` at `width` (> 0) and moves `cursor` (a UTF-16 offset) along.
 * mode "all": every paragraph; "auto": paragraphs with a line over the width, plus the one
 * holding the cursor when `touch` is set (after a deletion, so the following words pull up).
 * Returns { text, cursor }.
 */
export function reflow(text, width, { mode = "auto", cursor = text.length, touch = false } = {}) {
  if (!(width > 0)) return { text, cursor };
  const lines = text.split("\n");
  // Line of the cursor, and whether only blanks sit between it and the end of its paragraph.
  let pos = 0, cline = lines.length - 1;
  for (let i = 0; i < lines.length; i++) { if (cursor <= pos + lines[i].length) { cline = i; break; } pos += lines[i].length + 1; }
  const out = [];
  for (const b of blocks(lines)) {
    const mine = cline >= b.start && cline < b.end;
    const go = !b.keep && (mode === "all" || overflows(b, lines, width) || (touch && mine));
    if (!go) { out.push(...lines.slice(b.start, b.end)); continue; }
    // Keep a space typed at the very end of the paragraph, so the next word doesn't glue on.
    let trailing = false;
    if (mine && cursor > 0 && WS.test(text[cursor - 1])) {
      const end = lines.slice(0, b.end).join("\n").length;
      trailing = !text.slice(cursor, end).trim();
    }
    out.push(...fill(b, lines, width, trailing));
  }
  const next = out.join("\n");
  if (next === text) return { text, cursor };
  let n = 0, ws = 0;
  for (let i = 0; i < cursor; i++) if (!WS.test(text[i])) n++;
  for (let i = cursor - 1; i >= 0 && WS.test(text[i]); i--) ws++;
  return { text: next, cursor: seek(next, n, ws) };
}
