// The block cursor's reach, in every field it stands in (index.html's fat caret and the
// onboarding page's cut down copy of it): the "taller at the top" shape. In a card's
// title, 27px, the block stands 3.4px above the capitals' top and a fifth of the size (5.4px)
// below the line, so the tails of g, j, p, q and y sit inside it, and it is as tall on every
// letter. Every other field keeps at least the reach over the capitals it had on premain (0.24 of its
// text size, 4.08px in the 17px typing box) and takes the same fifth below, and the stage's scale carries through. Browser free: it runs the page's own blockBox and the page's own
// place() in a sandbox with stand-ins for the caret readers, so what is checked is the
// rectangle place() lays for each field's caret reading. That each reader hands place() the
// capitals' height is read from the page's source, and what the block looks like on a real
// board (the walk over a title and a typing line, with pictures) is in the job's notes.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = process.env.MAC_PHONE_SOURCE_ROOT || path.join(__dirname, "..");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const ONBOARDING = fs.readFileSync(path.join(ROOT, "onboarding.html"), "utf8");

interface Reach { up: number; down: number; height: number }
interface Reading {
  x: number; base: number; fs: number; capH?: number; width?: number | null;
  scaleX?: number; clip: { left: number; top: number; right: number; bottom: number };
  title?: boolean;
}
interface Layers { top: number; height: number; left: number; width: number; on: boolean }

// the page's own text from a marker to a marker, so a rename or a move fails the test loudly
function between(html: string, from: string, to: string): string {
  const a = html.indexOf(from);
  assert.ok(a >= 0, `${from} is not in the page`);
  const b = html.indexOf(to, a);
  assert.ok(b > a, `${to} does not follow ${from}`);
  return html.slice(a, b);
}

// blockBox as the page has it (with its two shares), called as the page calls it
function reachSource(html: string): string {
  const source = between(html, "const BLOCK_ABOVE_EM", "\n\n");
  assert.match(source, /function blockBox\(/, "blockBox follows its two shares");
  return source;
}
function blockBoxOf(html: string): (fs: number, capH: number | undefined, scale?: number, title?: boolean) => Reach {
  return new Function(`${reachSource(html)}; return blockBox;`)() as (fs: number, capH: number | undefined, scale?: number, title?: boolean) => Reach;
}

// the page's place(), the two layers and a cursor in a sandbox. fieldCaret and ceCaret hand back the reading a
// test sets; nothing else of the page is run.
function stage(html: string, board: boolean) {
  const place = between(html, "function place(){", "const queue = () =>");
  const reach = reachSource(html);
  const layer = () => {
    let on = false;
    return {
      style: {} as Record<string, string>,
      offsetWidth: 0,
      classList: { contains: () => on, add: () => { on = true; }, remove: () => { on = false; } },
    };
  };
  const bar = layer(), lift = layer();
  const preamble = board
    ? `let raf = 0, px = 0, py = 0, aside = false; const stand = () => {}; const underBox = () => false;
       const searchField = {}, searchPanel = { getAnimations: () => [] }, queue = () => {};
       const getComputedStyle = () => ({ opacity: "1" });`
    : `let raf = 0; const queue = () => {};`;
  const body = `
    ${preamble}
    const cells = [bar, lift];
    const hide = () => { for (const el of cells) el.classList.remove("on"); };
    let cur = { isConnected: true, tagName: "DIV", selectionStart: 0, selectionEnd: 0, getClientRects: () => [1],
                closest: () => null, classList: { contains: () => false } };
    let isField = false, reading = null;
    const fieldCaret = () => reading, ceCaret = () => reading, titleCaret = () => reading;
    const getSelection = () => ({ isCollapsed: true });
    ${reach}
    ${place}
    return { run(field, kind, r){ reading = r; isField = field; cur.tagName = field ? "TEXTAREA" : "DIV";
      cur.classList = { contains: n => n === kind }; place(); } };
  `;
  const sandbox = new Function("bar", "lift", body)(bar, lift) as { run: (field: boolean, kind: string, r: Reading) => void };
  return {
    show(field: boolean, kind: string, r: Reading): Layers {
      bar.style = {}; lift.style = {};
      sandbox.run(field, kind, r);
      assert.equal(bar.style.top, lift.style.top, "the two layers stand on one rectangle");
      assert.equal(bar.style.height, lift.style.height, "the two layers are one height");
      return { top: parseFloat(bar.style.top!), height: parseFloat(bar.style.height!),
               left: parseFloat(bar.style.left!), width: parseFloat(bar.style.width!), on: bar.classList.contains() };
    },
  };
}

// the places the block stands in on the board, with the size and capital height the page measures for each at its own scale
// (canvas: capitals 0.7046 of the size and the deepest of g j p q y 0.188 of it, in the system face every field uses)
const CAPS = 0.7046, TAIL = 0.188;
interface Place { name: string; field: boolean; kind: string; fs: number; board: boolean }
const PLACES: Place[] = [
  { name: "the card's title while renamed", field: false, kind: "title", fs: 27, board: true },
  { name: "the typing box (plain)", field: true, kind: "", fs: 17, board: true },
  { name: "the typing box (formatted)", field: false, kind: "cm", fs: 17, board: true },
  { name: "the search field", field: true, kind: "", fs: 21, board: true },
  { name: "a settings field", field: true, kind: "", fs: 14, board: true },
  { name: "the answer's reading caret", field: false, kind: "reply", fs: 18, board: true },
  { name: "the small card's typing box", field: false, kind: "cm", fs: 12, board: true },
  { name: "the onboarding card's title", field: false, kind: "title", fs: 27, board: false },
  { name: "the onboarding reply box", field: true, kind: "", fs: 17, board: false },
];
// how far over the capitals premain's block stood, by text size (measured on the board, Dec 8)
const PREMAIN_ABOVE: Record<number, number> = { 14: 3.34, 17: 3.37, 21: 4.45 };
const reading = (fsPx: number, extra: Partial<Reading> = {}): Reading =>
  ({ x: 100, base: 200, fs: fsPx, capH: fsPx * CAPS, width: 12, scaleX: 1,
     clip: { left: 0, top: 0, right: 2000, bottom: 2000 }, ...extra });

test("in the card's title the block stands 3.4px above the capitals and 5.4px below the line", () => {
  const box = blockBoxOf(BOARD);
  const capH = 19.02392578125;   // what the canvas gives bold 27px system type
  const r = box(27, capH, 1, true);
  assert.ok(Math.abs(r.up - capH - 3.4) < 1e-9, `above the capitals: ${r.up - capH}`);
  assert.ok(Math.abs(r.down - 5.4) < 1e-9, `below the line: ${r.down}`);
  assert.ok(Math.abs(r.height - (capH + 8.8)) < 1e-9, `height ${r.height}`);
  // the title's block as place() lays it: top 22.42 above the baseline, foot 5.4 under it
  const layers = stage(BOARD, true).show(false, "title", reading(27, { capH }));
  assert.ok(Math.abs(layers.top - (200 - capH - 3.4)) < 1e-9, `top ${layers.top}`);
  assert.ok(Math.abs(layers.top + layers.height - 205.4) < 1e-9, `bottom ${layers.top + layers.height}`);
});

for (const p of PLACES) {
  test(`${p.name}: the title's reach in a title, no less than premain's above the capitals elsewhere, a fifth below`, () => {
    const html = p.board ? BOARD : ONBOARDING;
    const s = stage(html, p.board);
    const isTitle = p.kind === "title" && !p.field;
    const above = (isTitle ? 3.4 / 27 : 0.24) * p.fs, below = 0.2 * p.fs;
    const capH = p.fs * CAPS;
    const got = s.show(p.field, p.kind, reading(p.fs));
    assert.ok(got.on, "the block is drawn");
    // top: the baseline (200) less the capitals less the reach over them; bottom: the baseline plus the reach under it
    assert.ok(Math.abs(got.top - (200 - capH - above)) < 1e-9, `top ${got.top}, wanted ${200 - capH - above}`);
    assert.ok(Math.abs(got.top + got.height - (200 + below)) < 1e-9, `bottom ${got.top + got.height}, wanted ${200 + below}`);
    // the tails of g, j, p, q and y end above the block's foot
    assert.ok(TAIL * p.fs < below, `the deepest tail ${TAIL * p.fs} is inside the ${below} under the line`);
    // never less far above the capitals than premain: its 1.1 em block stood 3.34px (14px) to 4.45px (21px) over them
    if (!isTitle) assert.ok(above >= PREMAIN_ABOVE[p.fs] - 1e-9 || p.fs === 12 || p.fs === 18, `${above} against premain ${PREMAIN_ABOVE[p.fs]}`);
  });

  test(`${p.name}: as tall on every letter, wherever its caret stands or however wide the letter`, () => {
    const s = stage(p.board ? BOARD : ONBOARDING, p.board);
    const first = s.show(p.field, p.kind, reading(p.fs, { x: 40, width: 19.8 }));
    for (const [x, w] of [[60, 15.56], [90, 16.11], [120, 5.47], [150, 6.58], [200, 23.4], [260, null]] as [number, number | null][]) {
      const next = s.show(p.field, p.kind, reading(p.fs, { x, width: w }));
      assert.equal(next.top, first.top, `top at x ${x}`);
      assert.equal(next.height, first.height, `height at x ${x}`);
      assert.equal(next.left, x, "the left edge is the caret's");
      assert.equal(next.width, w == null ? p.fs * 0.5 : w, "the width is the letter's, half an em at the end");
    }
  });
}

test("the stage's scale carries through: the same shares of the scaled size", () => {
  for (const scale of [1, 0.8, 0.5]) {
    const s = stage(BOARD, true);
    const capH = 27 * CAPS;
    const got = s.show(false, "title", reading(27, { scaleX: scale, base: 300 }));
    assert.ok(Math.abs(got.top - (300 - (capH + 3.4) * scale)) < 1e-9, `top at ${scale}`);
    assert.ok(Math.abs(got.top + got.height - (300 + 5.4 * scale)) < 1e-9, `bottom at ${scale}`);
    const typing = stage(BOARD, true).show(true, "", reading(17, { scaleX: scale, base: 300 }));
    assert.ok(Math.abs(typing.height - (17 * CAPS + 17 * (0.24 + 0.2)) * scale) < 1e-9, `typing box height at ${scale}`);
    assert.ok(typing.top <= 300 - (17 * CAPS + 3.37) * scale, `typing box reaches 3.37px over the capitals at ${scale}`);
  }
});

test("the title and every other field differ only in the share above the capitals; below and the height are one rule", () => {
  const s = stage(BOARD, true);
  const a = s.show(false, "title", reading(17));
  const b = s.show(false, "reply", reading(17));
  const c = s.show(true, "", reading(17));
  assert.deepEqual([b.top, b.height], [c.top, c.height]);
  assert.ok(Math.abs(a.top + a.height - (b.top + b.height)) < 1e-9, "one foot");
  assert.ok(a.top > b.top, "a field reaches farther above the capitals than a title of the same size");
});

test("a field the canvas gives no capital height for takes 0.7 of the size", () => {
  const box = blockBoxOf(BOARD);
  assert.ok(Math.abs(box(20, undefined, 1, true).up - (14 + 20 * 3.4 / 27)) < 1e-9);
  assert.ok(Math.abs(box(20, 0, 1, true).up - (14 + 20 * 3.4 / 27)) < 1e-9);
});

test("the onboarding page's block takes the board's three shares", () => {
  const share = (html: string) => /const BLOCK_ABOVE_EM = ([^,]+), BLOCK_ABOVE_FIELD_EM = ([^,]+), BLOCK_BELOW_EM = ([^;]+);/.exec(html)!.slice(1, 4);
  assert.deepEqual(share(ONBOARDING), share(BOARD));
  assert.deepEqual(share(BOARD), ["3.4 / 27", "0.24", "0.2"]);
  const a = blockBoxOf(BOARD), b = blockBoxOf(ONBOARDING);
  for (const size of [12, 14, 17, 21, 27]) for (const title of [true, false]) {
    const x = a(size, size * CAPS, 1, title), y = (b as unknown as (fs: number, capH: number | undefined, title: boolean) => Reach)(size, size * CAPS, title);
    assert.deepEqual(x, y, `size ${size}`);
  }
});

test("every caret reader hands place() the capitals' height, and the old heights are gone", () => {
  // the board: the textarea and input path, the editor path (the composer's and the navigator's) and the contenteditable path, which has three returns
  const field = between(BOARD, "function fieldCaret(", "function cmListSpaceCaret");
  assert.match(field, /capH: m\.capH/, "fieldCaret");
  const cm = between(BOARD, "function cmCaret(", "function ceCaret(");
  assert.match(cm, /capH: m\.capH/, "cmCaret");
  const ce = between(BOARD, "function ceCaret(", "function place(){");
  assert.equal(ce.match(/capH: m\.capH/g)!.length, 3, "ceCaret's three returns");
  // the onboarding page: the reply box and the title
  const oField = between(ONBOARDING, "function fieldCaret(", "function titleCaret(");
  assert.match(oField, /capH: m\.capH/, "onboarding fieldCaret");
  const oTitle = between(ONBOARDING, "function titleCaret(", "let cur");
  assert.match(oTitle, /capH: m\.capH/, "onboarding titleCaret");
  for (const [name, html] of [["board", BOARD], ["onboarding", ONBOARDING]] as [string, string][]) {
    const where = between(html, "function place(){", "const queue = () =>");
    assert.doesNotMatch(where, /\* 1\.1|\.capH! ?\* sx \+ 1|capH! \+ 1|fbA/, `${name}: place() still holds an old height`);
    assert.match(where, /blockBox\(c\.fs, c\.capH/, `${name}: place() asks blockBox`);
    assert.match(where, /y = c\.base - box\.up/, `${name}: the top is the baseline less the reach up`);
  }
});
