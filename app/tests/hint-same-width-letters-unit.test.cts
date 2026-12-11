// The grey line in an empty typing box (the twenty of COMPOSE_LINES in card-logic.js, "Turn my
// spaghetti into lasagna ...") is set in the board's typewriter face, IBM Plex Mono, the face
// "Delivered" is in: every letter is one cell wide, so the block the app draws on the line's
// first letter is one cell wide on every line (10.2 px at the box's 17), where it was the width
// of the one letter under it, 4.1 px on an I and 16 px on a W. The aim: every letter the same
// width, on every line. The phone page's line is in the same face (it has no block); the typed
// words, the card title, the search bar and the lines' words are as they were.
//
// Browser free. What is checked: (1) the face really is one cell for every glyph, read from the
// font file the board ships; (2) every letter of the twenty lines is in the part of the face the
// board loads, so no letter falls back to another face; (3) the rules that dress the line, on
// the Mac board and on the phone page, set that face and nothing else about the typed words;
// (4) the page's own generatedFirstAdvance, run with stand-ins for the browser's layout, gives
// the block one cell on every line (the system face's first-letter advances are the ones
// measured on the board in Chrome at 17px; they differ by letter, which is the fault this
// change takes away); (5) no size rule is left on the line in either page: it is drawn at the
// typed words' size on one line, a long one cut with an ellipsis, on the Mac and the phone (the small
// card's .88 is its own), and rangeAdvance counts a cut letter's doubled rectangle once;
// (6) the block stands on the line's own baseline, so it sits where the typed words' block does.
// Set PLACEHOLDER_SOURCE_ROOT to another checkout's app folder to run the same checks on it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const zlib: typeof import("node:zlib") = require("node:zlib");

const ROOT = process.env.PLACEHOLDER_SOURCE_ROOT || path.join(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const BOARD = read("index.html");
const PHONE = read("m.html");
const TOKENS = read("card-tokens.css");
const FONTS = read("fonts/board.css");
const LOGIC = read("card-logic.js");

// ---- the twenty lines, read from the page's own source ----
const LINES: string[] = (() => {
  const from = LOGIC.indexOf("const COMPOSE_LINES = [");
  assert.ok(from >= 0, "COMPOSE_LINES is not in card-logic.js");
  const to = LOGIC.indexOf("];", from);
  return vm.runInNewContext(LOGIC.slice(from + "const COMPOSE_LINES = ".length, to + 1)) as string[];
})();

// ---- the font file: advance of every glyph, from the woff2's hmtx ----
const BASE128 = (buf: Buffer, at: { i: number }) => {
  let value = 0;
  for (let n = 0; n < 5; n++) {
    const byte = buf[at.i++]!;
    value = value * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) return value;
  }
  throw new Error("bad UIntBase128");
};
const KNOWN_TAGS = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep"];
function faceAdvances(file: string): { unitsPerEm: number; advances: number[]; glyphOf: (cp: number) => number } {
  const buf = fs.readFileSync(path.join(ROOT, "fonts", file));
  assert.equal(buf.toString("latin1", 0, 4), "wOF2");
  const count = buf.readUInt16BE(12), compressed = buf.readUInt32BE(20);
  const at = { i: 48 };
  const tables: { tag: string; length: number; transformed: boolean }[] = [];
  for (let t = 0; t < count; t++) {
    const flags = buf[at.i++]!, index = flags & 0x3f, version = flags >> 6;
    let tag = KNOWN_TAGS[index] || "?";
    if (index === 63) { tag = buf.toString("latin1", at.i, at.i + 4); at.i += 4; }
    const orig = BASE128(buf, at);
    const glyfOrLoca = tag === "glyf" || tag === "loca";
    const transformed = glyfOrLoca ? version === 0 : version !== 0;
    tables.push({ tag, length: transformed ? BASE128(buf, at) : orig, transformed });
  }
  const data = zlib.brotliDecompressSync(buf.subarray(at.i, at.i + compressed));
  const where: Record<string, { from: number; table: (typeof tables)[number] }> = {};
  let offset = 0;
  for (const table of tables) { where[table.tag] = { from: offset, table }; offset += table.length; }
  const head = where["head"]!.from, hhea = where["hhea"]!.from, hmtx = where["hmtx"]!, cmap = where["cmap"]!.from;
  const unitsPerEm = data.readUInt16BE(head + 18), metrics = data.readUInt16BE(hhea + 34);
  const advances: number[] = [];
  if (hmtx.table.transformed) {
    // the advances come first, a uint16 each, whatever else the transform left out
    for (let g = 0; g < metrics; g++) advances.push(data.readUInt16BE(hmtx.from + 1 + 2 * g));
  } else {
    for (let g = 0; g < metrics; g++) advances.push(data.readUInt16BE(hmtx.from + 4 * g));
  }
  // cmap: the Unicode subtable (format 4 for the basic plane, format 12 where there is one)
  const subtables: { format: number; from: number }[] = [];
  for (let n = 0, count = data.readUInt16BE(cmap + 2); n < count; n++) {
    const platform = data.readUInt16BE(cmap + 4 + 8 * n), from = cmap + data.readUInt32BE(cmap + 8 + 8 * n);
    if (platform === 0 || platform === 3) subtables.push({ format: data.readUInt16BE(from), from });
  }
  const glyphOf = (cp: number): number => {
    for (const { format, from } of subtables) {
      if (format === 12) {
        for (let g = 0, groups = data.readUInt32BE(from + 12); g < groups; g++) {
          const base = from + 16 + 12 * g, start = data.readUInt32BE(base), end = data.readUInt32BE(base + 4);
          if (cp >= start && cp <= end) return data.readUInt32BE(base + 8) + cp - start;
        }
      } else if (format === 4 && cp <= 0xffff) {
        const segs = data.readUInt16BE(from + 6) / 2, ends = from + 14, starts = ends + 2 * segs + 2;
        const deltas = starts + 2 * segs, offsets = deltas + 2 * segs;
        for (let s = 0; s < segs; s++) {
          if (cp > data.readUInt16BE(ends + 2 * s) || cp < data.readUInt16BE(starts + 2 * s)) continue;
          const range = data.readUInt16BE(offsets + 2 * s), delta = data.readUInt16BE(deltas + 2 * s);
          if (!range) return (cp + delta) & 0xffff;
          const g = data.readUInt16BE(offsets + 2 * s + range + 2 * (cp - data.readUInt16BE(starts + 2 * s)));
          return g ? (g + delta) & 0xffff : 0;
        }
      }
    }
    return 0;
  };
  return { unitsPerEm, advances, glyphOf };
}

// the unicode-range of a face as board.css gives it, for a weight and a subset
function faceRange(weight: number, subset: string): { from: number; to: number }[] {
  const blocks = FONTS.split("@font-face").slice(1).filter(b =>
    /font-family:\s*'IBM Plex Mono'/.test(b) && new RegExp(`font-weight:\\s*${weight};`).test(b) && b.includes(`ibm-plex-mono-${weight}-${subset}.woff2`));
  assert.equal(blocks.length, 1, `IBM Plex Mono ${weight} ${subset} is not one @font-face in fonts/board.css`);
  const range = /unicode-range:\s*([^;]+);/.exec(blocks[0]!)![1]!;
  return range.split(",").map(part => {
    const [a, b] = part.trim().replace(/^U\+/, "").split("-");
    return { from: parseInt(a!, 16), to: parseInt(b || a!, 16) };
  });
}
const inRange = (ranges: { from: number; to: number }[], cp: number) => ranges.some(r => cp >= r.from && cp <= r.to);

// ---- the rules that dress the line ----
function rules(html: string): { selectors: string[]; body: string }[] {
  const css = html.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { selectors: string[]; body: string }[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    out.push({ selectors: m[1]!.split(",").map(s => s.replace(/\s+/g, " ").trim()), body: m[2]! });
  return out;
}
// the font-family that reaches the line, last rule wins; null = none named, the line takes the field's own
function lineFamily(html: string, kind: "plain" | "formatted"): string | null {
  let family: string | null = null;
  for (const { selectors, body } of rules(html)) {
    const hit = selectors.some(s => /(?:^| )\.(?:compose|mcompose)\b|^:is\(\.compose, \.mcompose\)/.test(s) &&
      (kind === "plain" ? /textarea::placeholder$/.test(s) : /\.cm-placeholder$/.test(s)));
    const named = /(?:^|[;\s])font-family:\s*([^;]+)/.exec(body);
    if (hit && named) family = named[1]!.trim();
  }
  return family;
}
const MONO_STACK = (() => {
  const m = /--mono:\s*([^;]+);/.exec(TOKENS);
  assert.ok(m, "card-tokens.css has no --mono");
  return m![1]!.trim();
})();
const SANS_STACK = '-apple-system, "system-ui", "SF Pro Text", "Segoe UI", system-ui, sans-serif';
const resolve = (family: string | null) => family === null ? SANS_STACK : family.replace(/var\(--mono\)/, MONO_STACK);
const firstFamily = (stack: string) => stack.split(",")[0]!.trim().replace(/^["']|["']$/g, "");

// ---- the browser's layout, stood in for: an advance by face ----
// the system face at 17px, first letter of each of the twenty lines, measured in Chrome on the board
const PROPORTIONAL: Record<string, number> = { M: 14.44, W: 16.03, I: 4.13, Y: 10.72, L: 9.23, D: 11.92, P: 10.38,
  C: 11.75, p: 9.95, E: 9.7, U: 12.11, R: 10.69, T: 10.34, F: 9.3 };
const LATIN_400 = faceAdvances("ibm-plex-mono-400-latin.woff2");
const CELL = LATIN_400.advances[0]! / LATIN_400.unitsPerEm;
function advance(stack: string, size: number, letter: string): number {
  if (firstFamily(stack) === "IBM Plex Mono") return CELL * size;
  const w = PROPORTIONAL[letter];
  assert.ok(w !== undefined, `no measured advance for ${letter}`);
  return w! * size / 17;
}

// the page's own text from a marker to a marker, so a rename or a move fails the test loudly
function between(html: string, from: string, to: string): string {
  const a = html.indexOf(from);
  assert.ok(a >= 0, `${from} is not in the page`);
  const b = html.indexOf(to, a);
  assert.ok(b > a, `${to} does not follow ${from}`);
  return html.slice(a, b);
}

// generatedFirstAdvance as the page has it, run against a stand-in for the layout of a field whose
// line is dressed by the rules of `html`
function blockWidths(html: string, kind: "plain" | "formatted", size = 17): number[] {
  const source = between(html, "function generatedFirstAdvance(", "let cur = null, isField = false;");
  const family = resolve(lineFamily(html, kind));
  const made: { style: Record<string, string>; textContent: string }[] = [];
  const document = {
    createElement: () => { const el = { style: {} as Record<string, string>, textContent: "", remove() {} }; made.push(el); return el; },
    body: { appendChild() {} },
    createRange: () => ({
      selectNodeContents() {},
      getBoundingClientRect: () => {
        const probe = made[made.length - 1]!;
        // the probe gets the line's own face and size, as the page copies them from ::placeholder
        return { width: advance(probe.style.fontFamily!, parseFloat(probe.style.fontSize!), probe.textContent) };
      },
    }),
  };
  const getComputedStyle = () => ({ fontFamily: family, fontSize: size + "px", content: "none" });
  const firstGrapheme = (text: string) => Array.from(text)[0] || "";
  const generatedText = () => "";
  const fn = new Function("document", "getComputedStyle", "firstGrapheme", "generatedText",
    `${source}; return generatedFirstAdvance;`)(document, getComputedStyle, firstGrapheme, generatedText) as
    (el: { placeholder: string }, scaleX: number, placeholder?: boolean) => number | null;
  return LINES.map(line => {
    const width = fn({ placeholder: line }, 1, true);
    assert.ok(width !== null && width > 0, `no block width for ${line}`);
    return width!;
  });
}

test("the board's typewriter face is one cell wide on every letter of the twenty lines", () => {
  const { unitsPerEm, advances, glyphOf } = LATIN_400;
  assert.equal(unitsPerEm, 1000);
  assert.equal(CELL, 0.6, "a cell is 0.6 of the size, 10.2 px at the box's 17px");
  const seen = new Set<string>();
  for (const line of LINES) for (const letter of Array.from(line)) {
    const glyph = glyphOf(letter.codePointAt(0)!);
    assert.ok(glyph > 0, `${JSON.stringify(letter)} has no glyph in the face`);
    assert.equal(advances[Math.min(glyph, advances.length - 1)], 600, `${JSON.stringify(letter)} is not one cell`);
    seen.add(letter);
  }
  assert.ok(seen.size > 30, "the lines use more than thirty different letters, all one cell");
  // the letters a line may be written with next, whole Latin-1: every printable one is a cell
  for (let cp = 0x21; cp <= 0x7e; cp++) assert.equal(advances[Math.min(glyphOf(cp), advances.length - 1)], 600, `U+${cp.toString(16)}`);
});

test("every letter of the twenty lines is in the part of the face the board loads", () => {
  assert.equal(LINES.length, 20);
  const ranges = faceRange(400, "latin");
  for (const line of LINES)
    for (const letter of Array.from(line))
      assert.ok(inRange(ranges, letter.codePointAt(0)!), `${JSON.stringify(letter)} of ${JSON.stringify(line)} is outside the latin face, so it would be drawn in another face`);
});

test("--mono is the Plex Mono face the board loads, and both pages load it", () => {
  assert.equal(firstFamily(MONO_STACK), "IBM Plex Mono");
  assert.match(BOARD, /<link href="\/fonts\/board\.css" rel="stylesheet">/);
  assert.match(fs.readFileSync(path.join(ROOT, "ts/pages/phone/5-web-fonts.ts"), "utf8"), /"\/fonts\/board\.css"/);
});

test("the Mac board's line, in the plain field and in the editor, and the phone's are set in the typewriter face", () => {
  for (const [name, html] of [["the Mac board", BOARD], ["the phone page", PHONE]] as const)
    for (const kind of ["plain", "formatted"] as const) {
      const family = lineFamily(html, kind);
      assert.equal(family, "var(--mono)", `${name}: the ${kind} typing box's line is not in the typewriter face (${family})`);
    }
});

test("the typed words, the card title and the search bar keep their face", () => {
  for (const html of [BOARD, PHONE]) {
    for (const { selectors, body } of rules(html)) {
      if (selectors.some(s => /^\.cffield$|^textarea$|\.cm-content$|\.cm-scroller$/.test(s)))
        assert.ok(!/var\(--mono\)/.test(body), `${selectors.join(", ")} names the typewriter face`);
    }
  }
  const search = rules(TOKENS).filter(r => r.selectors.some(s => s.includes("#searchq::placeholder")));
  assert.equal(search.length, 1);
  assert.ok(!/font-family/.test(search[0]!.body));
});

test("the block on the line's first letter is one cell, the same for every line", () => {
  for (const kind of ["plain", "formatted"] as const) {
    const widths = blockWidths(BOARD, kind);
    assert.equal(widths.length, 20);
    const cell = CELL * 17;
    for (let i = 0; i < widths.length; i++)
      assert.ok(Math.abs(widths[i]! - cell) < 1e-9, `${kind}: the block on "${LINES[i]}" is ${widths[i]} px, not one cell, ${cell} px`);
  }
});

// ---- fit: full size, one line, a long line cut with an ellipsis ----
const longest = Math.max(...LINES.map(line => Array.from(line).length));
const stripComments = (html: string) => html.replace(/\/\*[\s\S]*?\*\//g, "");

test("the longest line is 34 letters, and the small card's .88 is still worked from it", () => {
  assert.equal(longest, 34);
});

test("no size rule is left on the line in either page: it is the typed words' size, on the Mac and on the phone", () => {
  for (const [name, html] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    const css = stripComments(html);
    for (const { selectors, body } of rules(css)) {
      // the small card's .88 is its own, outside this change
      if (selectors.some(s => /^#magic2\b/.test(s))) continue;
      if (!selectors.some(s => /cm-placeholder|textarea::placeholder/.test(s))) continue;
      assert.ok(!/font-size|min\(1em|100cqw|100vw|transform/.test(body), `${name}: ${selectors.join(", ")} still sizes or moves the line: ${body}`);
      // a font shorthand would carry a size too; only the face may be named
      assert.ok(!/(?:^|[;\s])font:/.test(body), `${name}: ${selectors.join(", ")} sets a font shorthand`);
    }
    assert.doesNotMatch(css, /\.cm-placeholder > span\{font-size:min\(/, `${name}: the span is still shrunk to fit`);
    assert.doesNotMatch(css, /20\.[46]\)/, `${name}: a divisor worked from the longest line is left`);
    assert.doesNotMatch(css, /textarea::placeholder\{\s*font:400 min\(/, `${name}: the plain field's shrink is left`);
  }
});

test("the line stays on one line, cut with an ellipsis, in the editor and the plain field, on the Mac and the phone", () => {
  for (const [name, html] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    const css = stripComments(html);
    const hit = rules(css).filter(r => r.selectors.some(s => !/^#magic2/.test(s) && /textarea::placeholder$/.test(s)) &&
      r.selectors.some(s => /\.cm-placeholder$/.test(s)));
    assert.equal(hit.length, 1, `${name}: the one rule that dresses both lines`);
    assert.match(hit[0]!.body, /white-space:\s*nowrap/);
    assert.match(hit[0]!.body, /overflow:\s*hidden/);
    assert.match(hit[0]!.body, /text-overflow:\s*ellipsis/);
    assert.match(hit[0]!.body, /font-family:\s*var\(--mono\)/);
  }
  // the holder keeps its row's width and is the box the cut is made in
  assert.match(stripComments(BOARD), /:is\(\.compose, \.mcompose\) \.cffield \.cm-placeholder\{width:100%; box-sizing:border-box;\s*container-type:inline-size/);
});

test("in the small card the longest line fits its row whole", () => {
  const css = stripComments(BOARD);
  assert.match(css, /#magic2 \.mcompose \.cffield \.cm-placeholder > span\{font-size:\.88em\}/);
  assert.match(css, /#magic2 \.mcompose textarea::placeholder\{font-size:\.88em; line-height:18px\}/);
  // the row is 18.78 ems of the card's 12px (241.3 px of 12.85 on the board); the line needs 34 cells
  assert.ok(longest * CELL * 0.88 <= 18.78, `${longest * CELL * 0.88} ems against a row of 18.78`);
});

test("the block is one cell of the typed size on every line, at text sizes 1.0 to 1.3", () => {
  for (const kind of ["formatted", "plain"] as const)
    for (const ts of [0.85, 1.0, 1.1, 1.3]) {
      const typed = 17 * ts;
      for (const width of blockWidths(BOARD, kind, typed))
        assert.ok(Math.abs(width - CELL * typed) < 1e-9, `${kind}, text size ${ts}: the block is ${width} px, not one cell of ${typed} px`);
    }
});

// a letter in a line cut with an ellipsis is reported by Chrome as two identical rectangles; rangeAdvance, the one
// reader of a letter's width, counts them once, so the block is the letter's own width and not the half-em fallback
test("rangeAdvance counts identical rectangles once, and still refuses two different ones", () => {
  const source = between(BOARD, "function rangeAdvance(", "// Read the advance from a DOM Range");
  const rangeAdvance = new Function(`${source}; return rangeAdvance;`)() as (rg: { getClientRects(): unknown[] }, line?: unknown) => number | null;
  const rect = (left: number, width: number, top = 10) => ({ left, top, width, height: 20, bottom: top + 20, right: left + width });
  const range = (...rects: unknown[]) => ({ getClientRects: () => rects });
  assert.equal(rangeAdvance(range(rect(5, 11.23))), 11.23, "one rectangle: its width");
  assert.equal(rangeAdvance(range(rect(5, 11.23), rect(5, 11.23))), 11.23, "the same rectangle twice: one letter's width");
  assert.equal(rangeAdvance(range(rect(5, 11.23), rect(5, 11.23), rect(5, 11.23))), 11.23);
  assert.equal(rangeAdvance(range(rect(5, 11.23), rect(16.23, 11.23))), null, "two letters side by side are not one letter");
  assert.equal(rangeAdvance(range(rect(5, 11.23, 10), rect(5, 11.23, 40))), null, "the same place on two rows is a wrapped letter");
  assert.equal(rangeAdvance(range(rect(5, 0))), null, "an empty rectangle is no letter");
  assert.equal(rangeAdvance(range(rect(5, 11.23)), { top: 100, bottom: 120 }), null, "off the row it is asked on");
});

// ---- the block's baseline ----
test("the block stands on the line's own baseline, and on the typed words' once a letter is in", () => {
  const source = between(BOARD, "function cmPlaceholderAscent(", "function cmCaret(");
  // the face the letters are laid in is asked for by the element that holds them: the span inside the holder
  const letters = { size: 10.56 }, holderStyle = { size: 12 };
  const run = (doc: number, holder: { shown: boolean } | null, glyph: unknown) => {
    const view = {
      state: { doc: { length: doc } },
      contentDOM: { querySelector: () => holder && { getClientRects: () => holder.shown ? [1] : [], querySelector: () => letters, style: holderStyle } },
    };
    // an ascent of 1.025 of the size, as the typewriter face has
    const fmetrics = (style: { size: number }) => ({ asc: 1.025 * style.size });
    const getComputedStyle = (el: unknown) => el;
    return new Function("fmetrics", "getComputedStyle", `${source}; return cmPlaceholderAscent;`)(fmetrics, getComputedStyle)(view, glyph, { asc: 16 }) as number;
  };
  assert.equal(run(0, { shown: true }, null), 1.025 * 10.56, "an empty row with its line shown stands on the face and size its letters are in");
  assert.equal(run(3, { shown: true }, null), 16, "a row with words in it stands on the typed words' face");
  assert.equal(run(0, { shown: true }, { width: 5 }), 16, "a letter under the block is the typed words'");
  assert.equal(run(0, { shown: false }, null), 16, "a line CodeMirror has hidden lends its rect to nothing");
  assert.equal(run(0, null, null), 16, "no line at all");
  assert.match(between(BOARD, "function cmCaret(", "function ceCaret("), /base: top \+ cmPlaceholderAscent\(view, glyph, m\) \* scaleX/);
});
