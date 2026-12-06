// Browser-free check of the short-window balance in fitStage: a window shorter
// than the board raises the board until the space over the card equals the space
// under it, never so far that a region goes under the bar, and a window with more
// room under the card (full screen) keeps its place. It runs the ACTUAL fitStage
// from index.html in a sandbox with stand-in regions, once as shipped and once with
// the balance taken out, so scale and the sideways position can be compared too.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const HTML = fs.readFileSync(path.join(process.env.MAC_PHONE_SOURCE_ROOT || path.join(__dirname, ".."), "index.html"), "utf8");

interface Bounds { top: number; right: number; bottom: number; any: boolean }
interface Fit { scale: number; tx: number; ty: number; mode: string }
type Fitter = (w: number, h: number, all: Bounds, card: Bounds, right?: Bounds) => Fit;

const BAR = 41;          // STAGE_BAR, checked against the page below
const INSET = 6;         // the frame's inner foot sits this far above the window's bottom

function extractFitStage() {
  const start = HTML.indexOf("function fitStage(){");
  assert.ok(start >= 0, "fitStage not found in index.html");
  const end = HTML.indexOf("\n}\n", start);
  assert.ok(end > start, "end of fitStage not found");
  return HTML.slice(start, end + 3);
}

function machine(balanced: boolean): Fitter {
  assert.match(HTML, new RegExp(`STAGE_BAR = ${BAR};`), "the bar's height changed: update BAR");
  let source = extractFitStage();
  if (!balanced) {
    const cut = source.replace(/\n\s*if \(cardBox\.any\)\{[\s\S]*?\n {2}\}\n/, "\n");
    assert.notEqual(cut, source, "the balance block was not found in fitStage");
    source = cut;
  }
  const preamble = `
    const STAGE_W = 1440, STAGE_H = 900, STAGE_BAR = ${BAR};
    const WIDE_FLOOR = 0.8, MODE_HYST = 0.04;
    const FIT_REGIONS = ["all"], LEFT_MID_REGIONS = ["leftmid"], RIGHT_REGIONS = ["right"];
    let FOCUS = true, respMode = "wide", respHasRight = false, phoneWanted = false;
    let stageScale = 1, stageTx = 0, stageTy = 0, lastFitW = null;
    let innerWidth = 0, innerHeight = 0, bounds = {}, fitWindow = { height: 0, bottom: 0 };
    const MacPhoneView = { portrait: () => false };
    const window = {};
    const stage = { style: {} }, card = { style: { maxHeight: "" } };
    const document = { getElementById: id => id === "stage" ? stage : null,
                       querySelector: sel => sel === "main" ? card : null,
                       body: { dataset: {}, style: {} } };
    function contentBounds(ids){ return bounds[ids.join()] || { top: 0, right: 1, bottom: 1, any: false }; }
    function frameLimits(){ return { left: 0, right: innerWidth, bottom: innerHeight - ${INSET} }; }
    function getPane(){ return 0; }
    function applyRespNav(){} function seatPagePill(){} function magicSync(){}
    function liftTicketSeat(){} function seatTicketBox(){}   // the ticket list's seat has its own test (date-line-and-list-seat)
    function queueFatCaret(){}   // the block cursor's measure after each fit has its own test (fullscreen-exit-refit-unit)
  `;
  const tail = `
    return (w, h, all, mainBox, right) => {
      innerWidth = w; innerHeight = h;
      bounds = { all, main: mainBox, leftmid: { ...all, right: mainBox.right }, right: right || { top: 0, right: 1, bottom: 1, any: false } };
      fitStage();
      return { scale: stageScale, tx: stageTx, ty: stageTy, mode: respMode };
    };
  `;
  return new Function(preamble + "\n" + source + "\n" + tail)() as Fitter;
}

// the measured board's regions, in stage pixels: the card from 51.84 to 817.9, the lowest
// region's foot at 834, the highest region's top at 30, the right edge at 1100
const CARD: Bounds = { top: 51.84, right: 979, bottom: 817.9, any: true };
const ALL: Bounds = { top: 30, right: 1100, bottom: 834, any: true };
const above = (f: Fit, c: Bounds) => f.ty + c.top * f.scale;
const below = (f: Fit, c: Bounds, h: number) => h - BAR - f.ty - c.bottom * f.scale;

test("a window with more room under the card than over it keeps its place (full screen)", () => {
  const shipped = machine(true), plain = machine(false);
  for (const [w, h] of [[1512, 949], [1512, 982], [1728, 1117], [1920, 1080]]) {
    assert.deepEqual(shipped(w, h, ALL, CARD), plain(w, h, ALL, CARD), `${w}x${h}`);
  }
});

test("a shorter window raises the board until the space over and under the card is equal", () => {
  const shipped = machine(true), plain = machine(false);
  for (const [w, h] of [[1512, 865], [1512, 800], [1200, 865], [1000, 700]]) {
    const got = shipped(w, h, ALL, CARD), was = plain(w, h, ALL, CARD);
    assert.ok(below(was, CARD, h) < above(was, CARD), `${w}x${h} starts with less room under the card`);
    assert.equal(got.scale, was.scale, `${w}x${h} keeps its size`);
    assert.equal(got.tx, was.tx, `${w}x${h} keeps its sideways place`);
    assert.ok(got.ty < was.ty, `${w}x${h} rises`);
    assert.ok(Math.abs(above(got, CARD) - below(got, CARD, h)) < 1e-9, `${w}x${h} is balanced`);
  }
});

test("the board never rises so far that a region goes under the bar", () => {
  const shipped = machine(true);
  const high: Bounds = { ...ALL, top: 2 };   // a region 2 px under the stage's top
  const got = shipped(1512, 800, high, CARD);
  assert.equal(got.ty, -2 * got.scale);
  assert.ok(below(got, CARD, 800) < above(got, CARD), "the rest of the gap stays above the card");
});

test("at every height the board only rises, and a raised board is balanced or at the bar", () => {
  const shipped = machine(true), plain = machine(false);
  for (let h = 600; h <= 1000; h += 7) {
    const got = shipped(1512, h, ALL, CARD), was = plain(1512, h, ALL, CARD);
    assert.equal(got.scale, was.scale); assert.equal(got.tx, was.tx);
    assert.ok(got.ty <= was.ty, `${h} never lowers the board`);
    assert.ok(got.ty >= -ALL.top * got.scale - 1e-9, `${h} keeps every region under the bar`);
    if (got.ty < was.ty) {
      const even = Math.abs(above(got, CARD) - below(got, CARD, h)) < 1e-9;
      assert.ok(even || Math.abs(got.ty + ALL.top * got.scale) < 1e-9, `${h} is balanced or at the bar`);
    }
  }
});

test("the two-pane view, with the right column shown, is balanced the same way", () => {
  const shipped = machine(true), plain = machine(false);
  const all: Bounds = { ...ALL, right: 1400 };
  const right: Bounds = { top: 30, right: 1400, bottom: 700, any: true };
  for (const [w, h] of [[1000, 865], [900, 800]]) {
    const got = shipped(w, h, all, CARD, right), was = plain(w, h, all, CARD, right);
    assert.equal(got.mode, "twopane", `${w}x${h} is the two-pane view`);
    assert.ok(below(was, CARD, h) < above(was, CARD), `${w}x${h} starts with less room under the card`);
    assert.equal(got.scale, was.scale, `${w}x${h} keeps its size`);
    assert.equal(got.tx, was.tx, `${w}x${h} keeps its sideways place`);
    assert.ok(Math.abs(above(got, CARD) - below(got, CARD, h)) < 1e-9, `${w}x${h} is balanced`);
  }
});
