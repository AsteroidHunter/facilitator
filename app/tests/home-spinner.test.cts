// The Home page's refresh marker, the small mark that turns beside "Last updated" while a panel reads its
// numbers, is the board's one spinner: the four frames | / - \ of the card spinner (SPIN_FRAMES in
// card-logic.js, listed as pv-spin in card-tokens.css), stepped in place, not a single bar turned by a
// rotation. It is set in the "Last updated" line's own face, size and ink, in a box as tall as that
// line, with each frame centred in the same cell. Node only: it reads the sheets, no browser, no
// server. HOME_SOURCE_ROOT points it at another tree's app/ folder, to run it against old source.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = process.env.HOME_SOURCE_ROOT || path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HOME = read("home-widgets.css"), SHEET = read("card-tokens.css"), LOGIC = read("card-logic.js");
const FRAMES: string[] = JSON.parse(LOGIC.match(/const SPIN_FRAMES = (\[[^\]]*\])/)![1]);

// the declarations a selector gets in a sheet, later ones over earlier (comments out, one level of braces).
// Rules inside @media blocks are left out unless the third argument is true, which reads only those
const MEDIA = /@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g;
function declarations(selector: string, css = HOME, inMedia = false) {
  const result: Record<string, string> = {};
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const scope = inMedia ? (plain.match(MEDIA) || []).join("\n") : plain.replace(MEDIA, "");
  for (const rule of scope.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1].split(",").map(part => part.trim().replace(/^@media[^{]*$/, "")).includes(selector)) continue;
    for (const entry of rule[2].split(";")) {
      const colon = entry.indexOf(":");
      if (colon >= 0) result[entry.slice(0, colon).trim()] = entry.slice(colon + 1).trim();
    }
  }
  return result;
}
// the frames a keyframes list names, in order, as the characters the CSS draws
function listed(css: string, name: string) {
  const block = css.match(new RegExp(`@keyframes ${name}\\{([^@]*?\\})\\}`));
  assert.ok(block, `no @keyframes ${name}`);
  return [...block[1].matchAll(/\d+%\{content:"((?:\\\\|[^"\\])*)"\}/g)].map(found => found[1].replace(/\\\\/g, "\\"));
}

test("the card spinner has the four frames", () => {
  assert.deepEqual(FRAMES, ["|", "/", "-", "\\"]);
});

test("the marker steps the card spinner's four frames, not a bar turned by a rotation", () => {
  assert.equal(declarations(".tk-refresh.on::before").animation, "pv-spin .8s steps(1) infinite");
  assert.deepEqual(listed(SHEET, "pv-spin"), FRAMES, "the list the marker names is not the card spinner's frames");
  assert.equal(/tk-refresh-turn/.test(HOME), false, "the marker still has its own turning list");
  const list = SHEET.match(/@keyframes pv-spin\{([^@]*?\})\}/)![1];
  assert.equal(/transform|rotate/.test(list), false, "the list the marker names turns a mark");
  assert.equal(declarations(".tk-refresh.on::before").transform, undefined, "the marker's frame is given a transform");
  assert.match(LOGIC, /const SPIN_FRAMES = \["\|","\/","-","\\\\"\]/);
});

test("the marker is set in the Last updated line's face, size and line height", () => {
  const line = declarations(".tk-updated"), twin = declarations(".lm-updated");
  const mark = declarations(".tk-status .tk-refresh::before");
  assert.equal(line.font, twin.font, "the two Last updated lines are set differently");
  assert.equal(mark.font, line.font, "the marker's font is not the Last updated line's");
  assert.match(mark.font, /^400 calc\(11 \* var\(--u, 1px\)\)\/14px var\(--sans\)$/);
  assert.equal(/--mono/.test(mark.font), false, "the marker is in the mono face");
});

test("the marker is the Last updated line's colour, and wins over the card spinner's ink", () => {
  const line = declarations(".tk-updated"), twin = declarations(".lm-updated");
  assert.equal(line.color, "var(--sub)");
  assert.equal(twin.color, line.color);
  assert.equal(declarations(".tk-status .tk-refresh").color, line.color, "the marker's ink is not the line's");
  // .cardspin gives its ink, var(--ink), with one class's weight: the marker's rule has two, so the
  // order the sheets load in decides nothing
  assert.equal(declarations(".cardspin", SHEET).color, "var(--ink)");
  assert.equal(declarations(".tk-status .tk-refresh::before").color, undefined, "the frame is given an ink of its own");
  assert.equal(declarations(".tk-refresh").color, undefined, "an unlifted rule gives the marker an ink the card spinner's can beat");
});

test("the marker's box is as tall as the line and each frame is centred in the same cell", () => {
  const cell = declarations(".cardspin::before", SHEET);
  assert.equal(cell.display, "block");
  assert.equal(cell["text-align"], "center", "a frame is not centred in its cell");
  assert.equal(cell.width, "var(--cardspin-s)");
  const box = declarations(".tk-refresh"), glyph = declarations(".tk-status .tk-refresh::before");
  assert.equal(box.display, "inline-flex");
  assert.equal(box.width, "var(--cardspin-s, 11px)", "the marker's width changed");
  assert.equal(box.height, "14px", "the marker's box is not the line's height");
  assert.equal(glyph.height, "14px", "the frame's cell is not the line's height");
  assert.equal(declarations(".tk-status")["align-items"], "center", "the footer does not centre its marks");
  for (const key of ["transform", "translate", "rotate", "margin", "margin-top", "top", "position", "vertical-align", "align-self"]) {
    assert.equal(box[key], undefined, `.tk-refresh sets ${key}`);
    assert.equal(glyph[key], undefined, `the marker's frame sets ${key}`);
    assert.equal(declarations(".tk-refresh.on::before")[key], undefined, `the marker's turn sets ${key}`);
  }
});

test("with reduced motion the marker stays on its first frame", () => {
  assert.equal(declarations(".tk-refresh.on::before", HOME, true).animation, "none");
});
