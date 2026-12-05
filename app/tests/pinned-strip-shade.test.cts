// The open ticket's shade is not cut under the last pinned ticket, read off the pages without a browser.
// The strip of pinned tickets (#tikpins) scrolls, so it clips everything past its own edge, 12 under its last
// row, or less where its cap cuts into that air with every row still showing (four pins on a small phone left
// 2), and the open last row's shade (--lift) reaches 24, so it ended there in a straight line with bare paper
// under it. A strip whose rows all stand inside it is now .fits (fitPinStrip, written by a ResizeObserver after
// layout): it does not scroll, and its clip opens down by the shade's reach only. Its box, its cap, its margins
// and the list under it are as they were, and a strip whose rows pass its cap scrolls and clips as before.
// While a row glides in from the list (glideRows), the strip clips at its edge as before, until the glide ends.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), TOKENS = read("card-tokens.css");
const MAC_TS = read("ts/pages/board/5-board.ts"), PHONE_TS = read("ts/pages/phone/6-phone.ts");

// how far --lift's shadows reach below the ticket, in pixels: each shadow's offset down plus its blur and spread
test("the strip's clip opens down as far as the open ticket's shade reaches", () => {
  const m = TOKENS.match(/--lift:([^;]+);/);
  assert.ok(m, "card-tokens.css names --lift");
  let down = 0;
  for (const shadow of m![1].split(/,(?![^(]*\))/)) {
    const [, dy, blur, spread = 0] = shadow.replace(/rgba?\([^)]*\)/, "").trim().split(/\s+/).map(p => parseFloat(p));
    down = Math.max(down, dy + blur + spread);
  }
  for (const html of [MAC, PHONE]) {
    const open = html.match(/#tikpins\.on\.fits\{[^}]*clip-path:inset\(0 0 -(\d+)px 0\)/);
    assert.ok(open, "the fitting strip's clip opens down");
    assert.ok(Number(open![1]) >= down, `the clip opens ${open![1]}, the shade reaches ${down}`);
  }
});

const rule = (html: string, head: string) => {
  const at = html.indexOf(head);
  assert.ok(at >= 0, head);
  return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " ");
};

// the page's own fitPinStrip and watchPinStrip, from "let pinFit" to the end of watchPinStrip
function fitCode(html: string) {
  const from = html.indexOf("let pinFit = null;"), fn = html.indexOf("function watchPinStrip(", from);
  assert.ok(from >= 0 && fn > from, "the page has fitPinStrip and watchPinStrip");
  return html.slice(from, html.indexOf("\n}\n", fn) + 2);
}

type Box = { offsetTop: number; offsetHeight: number; offsetParent: unknown };
function stripWith(html: string, { clientHeight, rows, on = true }: { clientHeight: number; rows: Box[]; on?: boolean }) {
  const classes = new Set(on ? ["on"] : []), toggles: string[] = [];
  const strip: Record<string, any> = {
    clientHeight,
    children: rows,
    get lastElementChild() { return rows[rows.length - 1] || null; },
    querySelectorAll: (sel: string) => sel === ".trow" ? rows : [],
    classList: {
      contains: (c: string) => classes.has(c),
      toggle: (c: string, v: boolean) => { toggles.push(c + "=" + v); if (v) classes.add(c); else classes.delete(c); },
    },
  };
  for (const r of rows) if (r.offsetParent === "strip") r.offsetParent = strip;
  const watched: unknown[] = [];
  let callback: () => void = () => {};
  class ResizeObserver {
    constructor(cb: () => void) { callback = cb; }
    observe(el: unknown) { watched.push(el); }
    disconnect() { watched.length = 0; }
  }
  // the glides glideRows started (card-logic.js), by row
  const rowGlides = new Map<unknown, unknown>();
  const sandbox: Record<string, any> = { Array, ResizeObserver, rowGlides, document: { getElementById: (id: string) => id === "tikpins" ? strip : null } };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fitCode(html) + "\nthis.fitPinStrip = fitPinStrip; this.watchPinStrip = watchPinStrip;", sandbox);
  return { strip, classes, toggles, watched, fire: () => callback(), sandbox };
}

const row = (top: number, height = 32): Box => ({ offsetTop: top, offsetHeight: height, offsetParent: "strip" });

for (const [name, html, src, paint] of [
  ["the Mac board", MAC, MAC_TS, "function paintPinStrip("],
  ["the phone", PHONE, PHONE_TS, "function paintPhoneStrip("],
] as const) {
  test(`${name}: a strip whose rows all stand inside it clips nothing, its box as it was`, () => {
    assert.match(html, /\n  #tikpins\.on\.fits\{overflow:visible; clip-path:inset\(0 0 -24px 0\)\}/, "it does not scroll, and its clip opens down by the shade's reach only");
    const strip = rule(html, "  #tikpins.on{");
    // the box is the one it had: the air above and under the rows and the margin under it. it holds every pin (20261204): the
    // cap it had, a quarter of the stage or a third of the list's room, is now only past what any window holds, so it scrolls
    // past that and not before (pinned-grow-to-fit.test.cts)
    assert.match(strip, /padding:var\(--pins-air\) calc\(var\(--list-side\) \+ var\(--tik-inset-r\)\) var\(--pins-air\) calc\(var\(--list-side\) \+ var\(--tik-inset-l\)\);/);
    assert.match(strip, /max-height:(min\(calc\(var\(--list-room, 400px\) \* 1\.1\), calc\(100% - 80 \* var\(--u\)\)\)|calc\(var\(--ch\)\*0\.55\));/);
    assert.match(strip, /margin-bottom:calc\(var\(--pins-fade\) - var\(--pins-air\)( - 1px)? - var\(--pins-up\)\);/);
    assert.match(strip, /overflow-x:hidden; overflow-y:auto;/);
    assert.doesNotMatch(html, /--pins-foot/, "no foot: nothing under the strip moves");
  });

  test(`${name}: four pins whose last row ends 1 inside a cap that cuts into the air fit, and the strip stops clipping`, () => {
    // a small phone: the cap is 161, the rows end at 160 (12 of air, four 32 rows, three 7 gaps, rounded)
    const s = stripWith(html, { clientHeight: 161, rows: [row(12), row(51), row(89), row(128)] });
    s.sandbox.fitPinStrip();
    assert.ok(s.classes.has("fits"));
    s.sandbox.fitPinStrip();
    assert.deepEqual(s.toggles, ["fits=true"], "the class is written only when it changes");
  });

  test(`${name}: a row that passes the cap, even by a pixel, keeps the strip scrolling and clipping`, () => {
    const five = stripWith(html, { clientHeight: 161, rows: [row(12), row(51), row(89), row(128), row(166)] });
    five.sandbox.fitPinStrip();
    assert.ok(!five.classes.has("fits"));
    const hair = stripWith(html, { clientHeight: 161, rows: [row(12), row(51), row(89), row(130)] });
    hair.classes.add("fits");
    hair.sandbox.fitPinStrip();
    assert.ok(!hair.classes.has("fits"), "a strip that held its rows and no longer does clips again");
  });

  test(`${name}: an empty strip, or one laid out nowhere (a row with no offsetParent), does not fit`, () => {
    const empty = stripWith(html, { clientHeight: 0, rows: [] });
    empty.sandbox.fitPinStrip();
    assert.ok(!empty.classes.has("fits"));
    const hidden = stripWith(html, { clientHeight: 0, rows: [{ offsetTop: 0, offsetHeight: 0, offsetParent: null }] });
    hidden.sandbox.fitPinStrip();
    assert.ok(!hidden.classes.has("fits"));
  });

  test(`${name}: while a row glides in, the strip clips at its edge, and it opens again when the glide ends`, async () => {
    // a ticket pinned from the list slides up from under the strip's edge; with the clip open it showed
    // over the list's first ticket for the start of the slide
    const rows = [row(12), row(51), row(89), row(128)];
    const s = stripWith(html, { clientHeight: 161, rows });
    s.classes.add("fits");
    let land: () => void = () => {};
    const glide = { playState: "running", finished: new Promise<void>(r => { land = r; }) };
    s.sandbox.rowGlides.set(rows[3], glide);
    s.sandbox.fitPinStrip();
    assert.ok(!s.classes.has("fits"), "the gliding row is cut at the strip's edge, as before");
    s.sandbox.rowGlides.set(rows[0], { playState: "finished", finished: Promise.resolve() });
    glide.playState = "finished";
    land();
    await glide.finished;
    await new Promise(r => setImmediate(r));
    assert.ok(s.classes.has("fits"), "once it lands, the shade shows whole again");
  });

  test(`${name}: the strip and each of its rows are watched, and a change of size reads it again`, () => {
    const rows = [row(12), row(51)];
    const s = stripWith(html, { clientHeight: 90, rows });
    s.sandbox.watchPinStrip(s.strip);
    assert.deepEqual(s.watched, [s.strip, ...rows]);
    s.fire();
    assert.ok(s.classes.has("fits"));
    s.strip.clientHeight = 80;
    s.fire();
    assert.ok(!s.classes.has("fits"), "a cap that shrinks under the rows clips again");
  });

  test(`${name}: the strip's paint watches its rows again whenever it draws them`, () => {
    const at = src.indexOf(paint);
    assert.ok(at >= 0);
    const body = src.slice(at, src.indexOf("\n}\n", at));
    assert.match(body, /watchPinStrip\(strip\);/);
    assert.ok(src.includes("function fitPinStrip(") && src.includes("function watchPinStrip("), "the source has both");
  });
}
