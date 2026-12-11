// Where a card's magic box stands, worked out without a browser: at full size
// the size set in the layout mock, 125/133 of the card's height tall
// and 67/133 of it wide, smaller when the room right of the card is
// short, in the middle of that room so the gap to the card and the gap to the
// workspace's edge are equal, level with the card's middle, and not shown at
// all, never over the card, when the window has no room for it; inside that
// largest box, a picture in its own shape and never past its own size, words
// at their own height, hung from that box's top, under a top bar that keeps
// its height. Its look, read from the page's source: on the Mac the card's own
// face, edge line, corners and shadow, under a white bar with no line under it;
// on the phone the same face, edge and corners with the board's faint shadow,
// the same white bar at the box's foot, and its drawn top and bottom edges as
// the drawer's gaps;
// one cross, and a site that will not be framed
// as a square with its name in the middle; on the Mac whichever of the card
// and the box is held wears the card's own shadow and the other the faint one at 60%, and a box beside a
// lowered card sits level with it, on the phone too. And the page's wiring: the box is never one
// of the regions the fit, the layout or edit mode work on, a click or the focus
// says which of the two is held, and a page in the box never takes the keys by
// itself. People and agents know it as the magic box, `facilitator magic`. And
// how it loads: only the open boxes of the project on screen, on cards not done,
// are read ahead, the heights pages say are kept in the browser across loads, one
// page is made ahead beside the one left last, and the kept pages go as the
// window hides.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = process.env.MAGIC_BOX_SOURCE_ROOT || path.join(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const markdown: CardMarkdownApi = require(path.join(ROOT, "card-markdown.js"));
function api(): MagicBoxUnitApi {
  const scope = vm.createContext({});
  vm.runInContext(read("magic-box.js"), scope);
  return scope.MagicBox;
}
const { TALL, WIDE, SHAPE, GAP, place, fit: fitRoom } = api();
// the box set in the layout mock, in stage pixels, beside the card there
const SET = { width: 385.92, height: 720, gap: 52.19 };
const close = (a: number, b: number, by = 1e-6) => Math.abs(a - b) < by;
// the card where a new board puts it (index.html --frame-*), in stage pixels
const CARD = { left: 1440 * 0.32, top: 900 * 0.0576, width: 1440 * 0.36, height: 900 * 0.8512 };
const RIGHT: (c: MagicRect) => number = c => c.left + c.width;
const MIDDLE: (r: MagicRect) => number = r => r.top + r.height / 2;
// the workspace in a window w wide, as magicPlace hands it over: the frame's
// inner right edge 6.5px in from the window's side, the stage centred while
// the window is wider than it, and the fit's clearance of 16 as the least gap
const fitAt = (w: number, more: Partial<MagicFit> = {}): MagicBoxUnitFit => ({ scale: 1, tx: Math.max(0, (w - 1440) / 2), right: w - 6.5, clear: 16, ...more });
const edgeOf: (fit: MagicBoxUnitFit) => number = fit => (fit.right - fit.tx) / fit.scale;
// a box beside its card: its own shape, the two gaps equal (or, with the board at
// its full size, the gap to the card held at its share of the card's width and the
// gap to the edge the rest), the middles level
function besideRight(at: ReturnType<MagicBoxApi["place"]>, card: MagicRect, fit: MagicBoxUnitFit) {
  const gapCard = at.left - RIGHT(card), gapEdge = edgeOf(fit) - (at.left + at.width);
  assert.equal(at.shown, true);
  assert.ok(close(at.width / at.height, SHAPE), `shape ${at.width / at.height}`);
  const held = fit.scale >= 1 && close(gapCard, GAP * card.width) && gapEdge > gapCard;
  assert.ok(close(gapCard, gapEdge) || held, `gaps ${gapCard} and ${gapEdge}`);
  assert.ok(gapCard >= fit.clear / fit.scale - 1e-6, `gap ${gapCard} under the clearance`);
  assert.ok(close(MIDDLE(at), MIDDLE(card)), `middle ${MIDDLE(at)} against ${MIDDLE(card)}`);
  assert.ok(at.height <= TALL * card.height + 1e-6, "never taller than its share of the card");
  return gapCard;
}

test("the shape: the size set in the layout mock, as shares of the starting card's height", () => {
  assert.ok(close(TALL, SET.height / CARD.height), `tall ${TALL}`);
  assert.ok(close(WIDE, SET.width / CARD.height), `wide ${WIDE}`);
  assert.ok(close(SHAPE, SET.width / SET.height));
  // no size of its own: a card twice as tall, with room for it, has a box twice as big
  const tall = place({ ...CARD, height: CARD.height }, fitAt(3000));
  const half = place({ ...CARD, height: CARD.height / 2 }, fitAt(3000));
  assert.ok(close(tall.width, 2 * half.width) && close(tall.height, 2 * half.height));
});

test("in the Mac's 1512 window: the size and gap set in the layout mock, level with the card's middle", () => {
  const fit = fitAt(1512);
  const at = place(CARD, fit);
  assert.ok(close(at.width, SET.width), `width ${at.width}`);
  assert.ok(close(at.height, SET.height), `height ${at.height}`);
  const off = (CARD.height - SET.height) / 2;
  assert.ok(close(at.top - CARD.top, off), "the same off the card's top");
  assert.ok(close(CARD.top + CARD.height - (at.top + at.height), off), "as off its foot");
  const gap = besideRight(at, CARD, fit);
  assert.ok(close(gap, SET.gap, 0.01), `the gap set in the mock: ${gap}`);
});

test("a narrower window shrinks it, keeping the shape and the middle, with the least gap either side", () => {
  const fit = fitAt(1280);
  const at = place(CARD, fit);
  assert.ok(at.height < TALL * CARD.height, `height ${at.height}`);
  assert.ok(close(besideRight(at, CARD, fit), 16), "both gaps are the clearance");
  assert.ok(close(at.width, edgeOf(fit) - RIGHT(CARD) - 32));
});

test("at every window width the gaps stay equal, and the box only grows as the window does", () => {
  let last = 0;
  for (let w = 1235; w <= 1700; w += 7) {
    const fit = fitAt(w);
    const at = place(CARD, fit);
    besideRight(at, CARD, fit);
    assert.ok(at.width >= last - 1e-6, `smaller at ${w}`);
    last = at.width;
  }
  assert.ok(close(last, CARD.height * WIDE), "and stops at its full size");
});

test("a card made shorter or moved takes its box with it", () => {
  const fit = fitAt(1280);
  for (const card of [{ ...CARD, height: 520 }, { ...CARD, top: 180, height: 520 }, { ...CARD, left: 300 }]) {
    const at = place(card, fit);
    besideRight(at, card, fit);
  }
  const shorter = place({ ...CARD, height: 480 }, fit);
  assert.ok(close(shorter.height, TALL * 480), "a short enough card has a box its share as tall as itself");
});

test("the room is read through the stage's scale and shift, in both panes", () => {
  const scaled = { scale: 0.8, tx: 20, right: 1100, clear: 16 };
  const at = place(CARD, scaled);
  // (1100 - 20) / .8 = 1350 on the stage, and the clearance is 16 screen pixels
  assert.ok(close(besideRight(at, CARD, scaled), 20), "16 on screen is 20 on a stage drawn at .8");
  const pane = { scale: 0.9, tx: -300, right: 1000, clear: 16 };   // the right pane
  besideRight(place(CARD, pane), CARD, pane);
});

test("with less than half the card's height of room beside it, it is not shown, and never stands over the card", () => {
  const at = place(CARD, fitAt(1100));
  assert.equal(at.shown, false);
  // a window just wider than the threshold keeps it beside the card
  const just = fitAt(1240);
  besideRight(place(CARD, just), CARD, just);
  // the threshold is half the card's height, exactly: one pixel either side
  // of the window where the box would be that tall
  const half = CARD.height / 2, at1 = RIGHT(CARD) + half * SHAPE + 2 * 16 + 6.5;
  assert.equal(place(CARD, fitAt(at1 + 1)).shown, true);
  assert.equal(place(CARD, fitAt(at1 - 1)).shown, false);
  // at every width from a phone's to past the full size, a box that is shown
  // stands right of the card with the clearance between them, and one that
  // is not shown asks for nothing it cannot have
  let seen = 0, gone = 0;
  for (let w = 400; w <= 1700; w += 3) {
    const fit = fitAt(w), at = place(CARD, fit);
    if (at.shown) {
      seen++;
      assert.ok(at.left >= RIGHT(CARD) + 16 - 1e-6, `over the card at ${w}`);
      assert.ok(at.height >= half - 1e-6, `too small to read at ${w}`);
      besideRight(at, CARD, fit);
    } else {
      gone++;
      assert.ok(Number.isFinite(at.width) && at.width >= 0 && Number.isFinite(at.left), `odd numbers at ${w}`);
    }
  }
  assert.ok(seen && gone, "both sides of the threshold were crossed");
});

test("the room is all it asks: the same card shows again in a wider window, and in a narrower one hides", () => {
  // place() keeps nothing between calls: what it says comes from the card and
  // the window alone, so the box is back the moment the window is wide enough
  const narrow = place(CARD, fitAt(1100)), wide = place(CARD, fitAt(1512)), again = place(CARD, fitAt(1100));
  assert.deepEqual([narrow.shown, wide.shown, again.shown], [false, true, false]);
  const tiny = place(CARD, { scale: 1, tx: 0, right: 700, clear: 16 });
  assert.equal(tiny.shown, false);
  assert.ok(tiny.width >= 0, "never a size below nothing");
});

// place() as it was before the gap was held: the box centred in the room right of the card
function centred(card: MagicRect, fit: MagicFit, want?: MagicWant | null) {
  const scale = fit.scale || 1, edge = (fit.right - fit.tx) / scale, clear = (fit.clear || 0) / scale;
  const right = card.left + card.width, room = edge - right;
  let width = Math.max(0, Math.min(card.height * WIDE, room - 2 * clear)), height = width / SHAPE;
  const shown = height >= card.height / 2, top = card.top + card.height / 2 - height / 2;
  ({ width, height } = fitRoom({ width, height }, want));
  return { left: right + (room - width) / 2, top, width, height, shown };
}
const WANTS = [undefined, null, { height: 150 }, { height: 900 }, { width: 200, height: 120, head: 34 }, { width: 3600, height: 1800, head: 34 }];

test("up to the laptop's window, and wherever the board is shrunk to fit, the box stands exactly where it did", () => {
  // the board at its full size, in a window no wider than the laptop's: the centred gap is
  // never past its share, so nothing is held. one pixel wider it is
  // (spread into plain objects: place() answers from the script's own realm)
  for (const want of WANTS) for (let x = 400; x <= 1512; x++)
    assert.deepEqual({ ...place(CARD, fitAt(x), want) }, centred(CARD, fitAt(x), want), `moved at ${x} wide`);
  assert.notDeepEqual({ ...place(CARD, fitAt(1513)) }, centred(CARD, fitAt(1513)), "held from the next pixel on");
  // the board shrunk to fit: any window, however wide, keeps the centring as it was
  const cards = [CARD, { ...CARD, left: 300 }, { ...CARD, top: 180, height: 520 }, { ...CARD, width: 420 }];
  for (const card of cards) for (const want of WANTS) {
    for (const scale of [0.5, 0.8, 0.853, 0.99]) for (const x of [900, 1366, 1512, 2045, 2560, 3008]) {
      const fit = { scale, tx: Math.max(0, (x - 1440 * scale) / 2), right: x - 6.5, clear: 16 };
      assert.deepEqual({ ...place(card, fit, want) }, centred(card, fit, want), `moved at scale ${scale}, ${x} wide`);
    }
  }
});

test("on a window wider than the laptop's the gap to the card stays the same share of the card's width", () => {
  const laptop = place(CARD, fitAt(1512)), share = (laptop.left - RIGHT(CARD)) / CARD.width;
  assert.ok(share <= GAP && GAP - share < 1e-3, `the laptop's gap is ${share} of the card, held at ${GAP}`);
  for (const w of [1513, 1600, 1920, 2045, 2560, 3008, 5120]) {
    const fit = fitAt(w), at = place(CARD, fit);
    assert.ok(close((at.left - RIGHT(CARD)) / CARD.width, GAP), `${w} wide`);
    assert.ok(close(at.width, laptop.width) && close(at.top, laptop.top) && close(at.height, laptop.height), "same size and height");
    assert.ok(edgeOf(fit) - (at.left + at.width) > at.left - RIGHT(CARD), "the rest of the room is to the edge");
  }
  // a card of another width: the same share of its own width
  for (const width of [300, 700]) {
    const card = { ...CARD, width }, at = place(card, fitAt(3000));
    assert.ok(close((at.left - RIGHT(card)) / width, GAP), `card ${width} wide`);
  }
  // what the box shows, smaller than the whole box, stays in the middle of the whole box's place
  const whole = place(CARD, fitAt(3000)), small = place(CARD, fitAt(3000), { width: 200, height: 120, head: 34 });
  assert.ok(close(small.left + small.width / 2, whole.left + whole.width / 2), "centred in the whole box");
  assert.ok(close(whole.left - RIGHT(CARD), GAP * CARD.width));
});

// what the box shows, inside the largest box there is room for
const SIZED = (want: MagicWant | null, fit = fitAt(1512)) => ({ most: place(CARD, fit), at: place(CARD, fit, want), fit });
function sizedRight({ most, at, fit }: ReturnType<typeof SIZED>) {
  assert.ok(at.width <= most.width + 1e-6 && at.height <= most.height + 1e-6, "never larger than the largest box");
  assert.ok(close(at.top, most.top), "its top on the largest box's top, not centred up and down");
  assert.equal(at.shown, most.shown);
  if (at.shown) {
    const gapCard = at.left - RIGHT(CARD), gapEdge = edgeOf(fit) - (at.left + at.width);
    assert.ok(close(gapCard, gapEdge), `gaps ${gapCard} and ${gapEdge}`);
  }
  return at;
}

test("a wide picture gets a wide, short box and a tall one a tall, narrow box, in its own shape", () => {
  const wide = sizedRight(SIZED({ width: 2000, height: 1000 }));
  assert.ok(close(wide.width / wide.height, 2) && close(wide.width, place(CARD, fitAt(1512)).width), "as wide as there is room");
  const tall = sizedRight(SIZED({ width: 600, height: 2400 }));
  assert.ok(close(tall.width / tall.height, 0.25) && close(tall.height, TALL * CARD.height), "as tall as there is room");
  const square = sizedRight(SIZED({ width: 1500, height: 1500 }));
  assert.ok(close(square.width, square.height));
});

test("a picture is never drawn past its own size, and a small one keeps its size", () => {
  const small = sizedRight(SIZED({ width: 200, height: 120 }));
  assert.deepEqual([small.width, small.height], [200, 120]);
  // the gaps are equal for the narrower width too
  assert.ok(small.left - RIGHT(CARD) > place(CARD, fitAt(1512)).left - RIGHT(CARD));
});

test("words take their own height up to the largest box, then scroll; a page or a site takes all of it", () => {
  const most = place(CARD, fitAt(1512));
  const short = sizedRight(SIZED({ height: 180 }));
  assert.deepEqual([short.width, short.height], [most.width, 180], "the full width, their own height");
  const long = sizedRight(SIZED({ height: 5000 }));
  assert.deepEqual(long, most, "no taller than the largest box, and then exactly where it stood");
  // a short one hangs from the largest box's top, which is half of what the
  // box leaves of the card's height under the card's own top, and keeps its
  // left and right as before
  assert.ok(close(short.top - CARD.top, (1 - TALL) / 2 * CARD.height));
  assert.ok(short.top + short.height < MIDDLE(CARD), "well above the card's middle");
  assert.equal(short.left, most.left);
  assert.deepEqual(place(CARD, fitAt(1512), null), most, "a page or a site asks for nothing");
});

test("in a narrow window the picture is fitted inside the smaller box, and in no room it is not shown either", () => {
  assert.equal(sizedRight(SIZED({ width: 2000, height: 1000 }, fitAt(1280))).shown, true);
  assert.equal(sizedRight(SIZED({ width: 2000, height: 1000 }, fitAt(1100))).shown, false);
});

test("the page hands the box the workspace's own edges, the fit's clearance and what it shows", () => {
  const html = read("index.html");
  const start = html.indexOf("function magicPlace(){"), fn = html.slice(start, html.indexOf("\n}\n", start));
  const roomAt = html.indexOf("function magicRoom(){"), room = html.slice(roomAt, html.indexOf("\n}\n", roomAt));
  assert.match(room, /const fit = \{ scale: S, tx: stageTx, right: lim\.right \+ FRAME_CLEAR, clear: FRAME_CLEAR \};/);
  assert.match(room, /return \{ S, sr, rect, fit, most: MagicBox\.place\(rect, fit\) \};/);
  assert.ok(!html.includes("newlayout"), "the page still holds the new layout");
  // no room beside the card: hidden where it is, before anything is sized
  // or asked of what it shows, and nothing else is done with it
  assert.match(fn, /const room = magicRoom\(\);\n  if \(!room\)\{ MB\.el\.style\.visibility = "hidden"; return; \}\n  const \{ S, rect, fit, most \} = room;\n  if \(!most\.shown\)\{ MB\.el\.style\.visibility = "hidden"; return; \}\n/);
  assert.match(fn, /const want = MB\.view\.want\(most, S\) \|\| \(MB\.keep && MB\.body\.dataset\.kind === "html" \? \{ height: MB\.keep \} : null\);\n  const at = MagicBox\.place\(rect, fit, want\);/);
  // shown, it comes in if it is new on the card, and draws no line to the card
  assert.match(fn, /\/\/ shown: and it comes in if it is new on the card\n  if \(MB\.arrive\) magicArrive\(\);/);
  assert.ok(!/magicLine|MB\.line/.test(fn), "the box draws a line to the card");
  assert.match(fn, /visibility: MB\.view\.waiting\(\) \? "hidden" : ""/);
  assert.ok(!/floating|--cardbar-h/.test(fn), "a float is left in the placing");
  // still open: hiding it closes nothing and takes nothing off the page, and
  // every fit and every reading of the board place it again
  assert.ok(!/magicOff|magicClose|MB\.el\.classList\.remove/.test(fn), "hiding it puts it away");
  assert.match(html, /magicSync\(\);      \/\/ and the card's magic box follows the card/);
  assert.match(html, /function magicSync\(\)\{[\s\S]*?\n  else \{[\s\S]*?\n    magicPlace\(\);\n  \}\n(?:  \/\/[^\n]*\n)*  MB\.view\.widgetSync\(b\.magic\);\n\}/);
  assert.match(html, /const FRAME_CLEAR = 16;/);
  // what it shows asks for, in the shared view (card-logic.js): a picture as
  // many of the page's pixels as it has pixels on screen, its size read once off
  // a copy that is never laid out, with the top bar as its head; words their
  // own height and the bar; a refused site a square
  const view = read("card-logic.js");
  const want = view.slice(view.indexOf("view.want = (room, scale = 1) => {"), view.indexOf("view.waiting = () => {"));
  assert.match(want, /head = view\.bar\.offsetHeight/);
  assert.match(want, /const \[w, h\] = view\.natural \|\| \[0, 0\];\s*return w && h \? \{ width: w \/ scale \+ edges, height: h \/ scale \+ edges, head \} : null;/);
  assert.match(want, /if \(view\.body\.querySelector\("\.mbaway"\)\) return \{ height: room\.width \};/);
  assert.match(want, /height: words\.offsetHeight \+ edges \+ head/);
  assert.match(view, /const own = new Image\(\);[\s\S]{0,200}view\.natural = \[own\.naturalWidth, own\.naturalHeight\];/);
  assert.match(html, /MB\.view = magicView\(MB\.el, \{ placed: \(\) => magicPlace\(\), openSite: magicOpenSite, sized: true,/);
  // an agent's page asks for the height it said, on the board that asks for it
  // and in the phone's drawer, which lays the page out that tall (tall), or a
  // height already known for it at the box's width, and on the board stands
  // shown while it says it, at the whole room's height or the height the card's
  // last page had (magicPlace)
  // (a page with a design width is laid out at it, or the box's if wider, and drawn shrunk to the box, so the box takes its
  // height at that width as drawn: a page without one is as it was)
  assert.match(want, /if \(!\(hooks\.sized \|\| hooks\.tall\) \|\| !run\) return null;(?:\s*\/\/[^\n]*)*\s*const across = room\.width - edges, laid = run\.design \? MagicBox\.designLaid\(run\.design, across\) : across;\s*if \(!run\.height && hooks\.pageHeight\) run\.height = hooks\.pageHeight\(laid\) \|\| 0;\s*return run\.height \? \{ height: run\.height \* \(run\.design \? MagicBox\.designScale\(run\.design, across\) : 1\) \+ edges \+ head \} : null;/);
  assert.ok(!/PB\.view = magicView\([^)]*sized/.test(read("m.html")), "the phone asks a page its height");
  assert.match(read("m.html"), /PB\.view = magicView\(PB\.el, \{ placed: \(\) => phoneMagicFit\(\),/);
});

test("a page says its own height only when asked, and the phone's page is as it was", () => {
  const box = api();
  const plain = box.pageDoc("<p>x</p>", "w");
  // a page of neither kind says its word and goes quiet when hidden, and nothing more
  assert.ok(plain.includes('<script>addEventListener("load", () => parent.postMessage("w", "*"));(() => { const W = "w"; ' +
    box.PAGE_HUSH + box.PAGE_PLAYING + ' })()</script>'));
  // then the kit every page with a word gets (PAGE_KIT), and the agent's own page
  assert.ok(plain.endsWith('<script>(() => { const KEPT = {}; ' + box.PAGE_KIT + ' })()</script><p>x</p>'));
  assert.ok(!/ResizeObserver/.test(plain));
  const sized = box.pageDoc("<p>x</p>", "w", true);
  assert.match(sized, /parent\.postMessage\(W \+ ' ' \+ h, '\*'\)/);
  assert.match(sized, /new ResizeObserver\(say\)\.observe\(document\.body\)/);
  // the measure is how far the page's own contents reach, not the frame's height
  assert.match(sized, /r\.selectNodeContents\(b\)/);
  // (the page's scroll words, which come after, read how tall it and its window are)
  assert.ok(!/scrollHeight|innerHeight|clientHeight/.test(sized.slice(0, sized.indexOf("const R = "))));
});

test("in any room, what the box shows is fitted the same way: the phone's drawer is such a room", () => {
  const fitted = api().fit, fit = (room: { width: number; height: number }, want: MagicWant | null) => ({ ...fitted(room, want) });   // a plain object, outside the script's realm
  const room = { width: 360, height: 420 };
  assert.deepEqual(fit(room, null), room, "a page or a site takes the whole room");
  assert.deepEqual(fit(room, { height: 150 }), { width: 360, height: 150 }, "words their own height");
  assert.deepEqual(fit(room, { height: 900 }), room, "and no taller than the room");
  assert.deepEqual(fit(room, { width: 200, height: 120, head: 34 }), { width: 200, height: 154 }, "a small picture its own size");
  const wide = fit(room, { width: 3600, height: 1800, head: 34 });
  assert.ok(close(wide.width, 360) && close(wide.height, 180 + 34), "a wide one as wide as the room, the bar kept");
  assert.deepEqual(fit(room, { height: room.width }), { width: 360, height: 360 }, "a refused site a square");
});

test("a picture's top bar keeps its height while the picture under it is fitted to what is left", () => {
  const fit = fitAt(1512), most = place(CARD, fit), bar = 34;
  const tall = place(CARD, fit, { width: 600, height: 2400, head: bar });
  assert.ok(close(tall.height, most.height), "as tall as the largest box, bar and all");
  assert.ok(close((tall.height - bar) / tall.width, 4), "the picture keeps its own shape under the bar");
  const small = place(CARD, fit, { width: 200, height: 120, head: bar });
  assert.deepEqual([small.width, small.height], [200, 120 + bar], "a small picture keeps its size, the bar above it");
  assert.ok(close(small.top, most.top), "and hangs from the largest box's top");
});

test("the box's edge and shadow are no setting: no switch, and no key for one", () => {
  const html = read("index.html");
  for (const gone of ["setmagicframe", "setmagicshadow", "Magic box frame", "Magic box shadow", "magicframe", "magicshadow",
    "magicDress", ".framed", ".shadowed"])
    assert.ok(!html.includes(gone), gone);
  const { isSetting }: BoardSettingsModule = require(path.join(ROOT, "board-settings.js"));
  for (const key of ["magicframe", "magicshadow"]) {
    assert.equal(isSetting(key), false, key);
    assert.ok(!read("server.py").includes(key), key);
  }
});

// the box's look, kept once in the shared sheet for both pages
const boxSheet = () => { const css = read("card-tokens.css"); return css.slice(css.indexOf("/* ---- a card's magic box")); };

// the box's own block of the shared sheet, and a sheet's rules without comments
const boxBlock = () => { const css = read("card-tokens.css"), at = css.indexOf("/* ---- a card's magic box");
  return css.slice(at, css.indexOf("/* a card's picture opened full screen", at)); };
const code: (s: string) => string = s => s.replace(/\/\*[\s\S]*?\*\//g, "");

test("the shared sheet's box has no frame, face or shadow: a short bar parted from what it holds by the ticket list's own line, and one cross, on both pages", () => {
  const html = read("index.html"), phone = read("m.html"), sheet = boxSheet(), block = code(boxBlock()), logic = read("card-logic.js");
  const box = code(sheet.match(/\n\.magicbox\{([^}]*)\}/)![1]);
  // no frame: no edge, no face, no corners and no shadow, in the box's own rule
  // or anywhere in its block but the site square's own tile, which is content
  assert.ok(!/background|border|radius|box-shadow/.test(box), "the box draws a frame of its own");
  assert.ok(!/box-shadow/.test(block), "something in the box casts a shadow");
  assert.ok(!/\.magicbox\.held|body\.lowered \.magicbox/.test(block), "a shadow state is left");
  // the board says where it stands and its words' inset, and gives it its face
  // and shadow apart from the sheet (the Mac's test below). it never floats
  // over the card, so it has no paper of its own for that
  const on = html.slice(html.indexOf("  body.focus :is(#magicbox, #pipebox).on{"), html.indexOf("}", html.indexOf("  body.focus :is(#magicbox, #pipebox).on{")));
  assert.match(on, /display:flex; position:fixed; z-index:1; --mb-inset:calc\(var\(--pad-x\)\*2\/3\)/);
  assert.ok(!/#magicbox[^{]*\.floating|\.magicbox[^{]*\.floating/.test(html), "a floating box is left");
  // the bar: nothing of its own, no line under it (the box matches the card, 20261202), the
  // cross's seat centred in the bar and the sides padded by the white over and under the
  // seat, so the seat stands as far from the box's side as from its edge
  const bar = sheet.match(/\.magicbox \.mbbar\{([^}]*)\}/)![1];
  assert.match(bar, /position:relative/);
  assert.match(bar, /justify-content:flex-start/);
  assert.match(bar, /align-items:center/);
  assert.match(bar, /height:var\(--mb-bar\)/);
  assert.match(bar, /padding:0 var\(--mb-gap\);/);
  assert.ok(!/background|box-shadow|border(?!-radius)/.test(bar), "the bar paints something of its own");
  assert.match(bar, /border-radius:calc\(var\(--mb-round\) - var\(--edge\)\) calc\(var\(--mb-round\) - var\(--edge\)\) 0 0/, "the bar keeps inside the box's rounder top corners");
  assert.match(box, /--mb-bar:calc\(var\(--mb-x\) \+ 2 \* var\(--mb-gap\)\);/);
  const own = phone.match(/  #mbface\{display:none;([^}]*)\}/)![1];
  assert.ok(!/--mb-bar/.test(own), "the phone sets its own bar, apart from the seat and the gap");
  assert.match(read("card-tokens.css"), /--cardbar-h:34px;/);
  for (const [where, seat, gap] of [["board", box.match(/--mb-x:(\d+)px;/), box.match(/--mb-gap:([\d.]+)px;/)],
                                    ["phone", own.match(/--mb-x:calc\((\d+) \* var\(--u\)\);/), own.match(/--mb-gap:calc\(([\d.]+) \* var\(--u\)\);/)]]) {
    const x = +seat![1], g = +gap![1], height = x + 2 * g;
    assert.equal(height, 34, where + ": the bar is the card bar's height (--cardbar-h), so the circle stands where the card's cross does");
    assert.equal(g + x / 2, (height - x) / 2 + x / 2, where + ": the cross's middle is not as far from the edge as from the side");
    assert.ok(g >= 5, where + ": the seat stands closer than 5px to the box's edges and the line");
    assert.ok(height === 34, where + ": the box's bar is not as tall as the card's");
    assert.ok(x >= 10 + 2 * 3, where + ": the seat leaves under 3px about the 10px mark");
    // the white beside the seat (the side padding) is the white over and under it (the bar less the seat, halved)
    assert.ok(Math.abs(g - (height - x) / 2) < 1e-9, where + ": the seat is not as far from the side as from the edge");
  }
  // no line runs along the bar on either page, and nothing moves the seat off the middle of the bar
  assert.doesNotMatch(phone, /#mbface \.mbbar\{padding:var\(--edge-drawn\)/);
  assert.ok(!/--mb-seat/.test(sheet + html + phone), "a seat of the phone's own is left");
  assert.ok(!/\.mb(close|grow)\)?\{[^}]*\btop:/.test(sheet + html + phone), "a seat is moved off the middle of the bar");
  // no line: the bar's foot line is gone from the shared sheet (the ticket list's own stays under its names)
  assert.doesNotMatch(sheet, /\.magicbox \.mbbar::after/);
  for (const page of [html, phone]) assert.match(page.match(/  #tikhead::after\{([^}]*)\}/)![1], /border-top:var\(--edge\) solid var\(--line\);/);
  // the bar stands at the box's top on the board, in a portrait window too,
  // and at its foot on the phone, where the markup puts it after what the box
  // holds: nothing in the sheet or either page turns the box over in its
  // styles, and nothing moves the board's bar
  assert.match(box, /flex-direction:column;/);
  assert.ok(!/column-reverse|--mb-flow|--mb-air-head|--mb-air-foot|--mb-line-top|--mb-line-foot|barfoot/.test(code(boxBlock())), "a way to put the bar at the foot is left");
  assert.ok(!/@media[^{]*portrait[^{]*\{[^@]*\.magicbox/.test(code(read("card-tokens.css"))), "a portrait window still turns the box over");
  for (const page of [html, phone]) assert.ok(!/barfoot|#magicbox[^{]*\{[^}]*column-reverse|#mbface[^{]*\{[^}]*column-reverse/.test(code(page)), "a page turns its box over");
  const order = (page: string, open: string) => { const s = page.slice(page.indexOf(open), page.indexOf("</section>", page.indexOf(open)));
    return [s.indexOf('<div class="mbbar">'), s.indexOf('<div class="mbbody">')]; };
  const [boardBar, boardBody] = order(html, '<section id="magicbox" class="magicbox">');
  assert.ok(boardBar > 0 && boardBar < boardBody, "the board's bar is not at its box's top");
  const [phoneBar, phoneBody] = order(phone, '<section id="mbface" class="magicbox"');
  assert.ok(phoneBody > 0 && phoneBody < phoneBar, "the phone's bar is not at its box's foot");
  // words run out to the box's sides, the line's ends, with no frame to keep off
  assert.match(sheet, /\.magicbox \.mbtext\{padding:var\(--mb-lead\) 0 var\(--mb-inset, 16px\);/);
  // one cross, a button that closes the box, at the bar's left (where the card bar's cross
  // stands, and first in the markup, so the keyboard reaches it first as the eye does), and at
  // the bar's right the green button that expands it, on the board and on the phone alike
  for (const [page, open] of [[html, '<section id="magicbox" class="magicbox">'], [phone, '<section id="mbface" class="magicbox"']]) {
    const section = page.slice(page.indexOf(open), page.indexOf("</section>", page.indexOf(open)));
    assert.ok(section.length > 0, open);
    const bar = section.slice(section.indexOf('<div class="mbbar">'), section.indexOf("</div>", section.indexOf('<div class="mbbar">')));
    // the board's two name themselves in its hover labels too; the phone has no pointer to rest
    const tips = page === html ? [' data-tip="Close Box"', ' data-tip="Expand Box"'] : ["", ""];
    assert.equal(bar.trim().split("\n").slice(1).map(l => l.trim()).join(""),
      '<button type="button" class="mbclose" aria-label="Close the magic box"' + tips[0] + '></button>' +
      '<button type="button" class="mbgrow" aria-label="Expand the magic box"' + tips[1] + '></button>');
    assert.ok(!/mblight/.test(page), "a light is left on the page");
  }
  // its mark is drawn once, by the view both pages share, and it is the card
  // bar's own cross (.xbtn): two bars --bar-mark long and --cross-weight of
  // that thick, round ends, at 45 degrees. the svg draws a --bar-mark square
  // on a 10 grid, so its stroke is 10 * 1.2 / 9 thick and each stroke's centre
  // line is the bar's length less that thickness, laid at 45 degrees about the
  // middle. the svg covers the whole seat, padded in to that square, as its
  // own layer, so the mark and its circle are placed and snapped as one box
  const cross = logic.match(/const MAGIC_CROSS = ('[^;]*);/)![1];
  assert.match(cross, /viewBox="0 0 10 10"/);
  assert.match(cross, /stroke-linecap="round"/);
  assert.ok(Math.abs(+cross.match(/stroke-width="([\d.]+)"/)![1] - 10 * 1.2 / 9) < 1e-3, "the cross is not as thick as the card's");
  const reach = +cross.match(/M([\d.]+)/)![1], half = (10 - 10 * 1.2 / 9) / 2 / Math.SQRT2;
  assert.ok(Math.abs((5 - reach) - half) < 1e-3, "the cross is not as long as the card's");
  assert.match(cross, new RegExp("M" + reach + " " + reach + "L" + (10 - reach) + " " + (10 - reach) + "M" + (10 - reach) + " " + reach + "L" + reach + " " + (10 - reach)));
  assert.match(logic, /const cross = el\.querySelector\("\.mbclose"\);\s*if \(cross\) cross\.innerHTML = MAGIC_CROSS;/);
  assert.match(sheet, /\n\.magicbox :is\(\.mbclose, \.mbgrow\) svg\{position:absolute; inset:0; box-sizing:border-box; width:100%; height:100%;\s+padding:calc\(\(var\(--mb-x\) - var\(--bar-mark\)\) \/ 2\); transform:translate\(0\)\}/);
  assert.ok(!/\.magicbox \.mb(close|grow) svg\{/.test(sheet), "a mark keeps an svg of --bar-mark inside its seat");
  for (const page of [html, phone]) assert.match(page, /width:var\(--bar-mark\); height:var\(--cross-t\); background:var\(--bar-ink\);/);
  const seat = sheet.match(/\.magicbox \.mbclose\{([^}]*)\}/)![1];
  assert.match(seat, /width:var\(--mb-x\); height:var\(--mb-x\); padding:0; border:none; border-radius:50%;/);
  assert.match(seat, /background:var\(--mb-pink\); color:#1e1e1e;/);
  assert.match(sheet, /\.magicbox \.mbclose:hover, \.magicbox \.mbclose:active\{background:color-mix\(in srgb, #000 var\(--press\), var\(--mb-pink\)\)\}/);
  // the circle is a solid soft red, and the mark keeps its ink
  assert.match(box, /--mb-pink:#FF7A72\s*$/);
  assert.ok(!/--mb-pink-ink/.test(sheet + read("index.html") + read("m.html")), "no ink of its own for the mark");
  assert.ok(sheet.length > 1000 && !/--accent/.test(sheet), "never the accent");
});

test("a page an agent made, or a site, runs to the box's far edge with no white kept beside it; words and pictures are as they were", () => {
  const sheet = read("card-tokens.css"), phone = read("m.html");
  const edge = '.mbbody:is([data-kind="html"], [data-kind="url"]):has(> .mbframe){margin:0}';
  // the board's box keeps its air under what it holds, the phone's over it: a page with a paper of its
  // own wore the box's white there as a band, across its last line on the board
  assert.ok(sheet.includes(".magicbox " + edge));
  assert.ok(phone.includes("#mbface " + edge));
  assert.ok(sheet.indexOf(".magicbox " + edge) > sheet.indexOf(".magicbox .mbbody{flex:1;"), "after the rule it undoes");
  assert.ok(phone.indexOf("#mbface " + edge) > phone.indexOf("#mbface .mbbody{margin:var(--mb-air) 0 0;"), "and on the phone");
  // words and pictures keep what they had
  assert.match(sheet, /\.magicbox \.mbbody\{[^}]*margin:0 0 var\(--mb-air\)\}/);
  assert.ok(!/data-kind="(text|markdown)"\][^{]*\{margin/.test(sheet + phone));
  // a page has no fade of its own to paint white: the ramp is on words alone, and the page is clipped
  // to the box's rounded foot by the body it stands in
  assert.ok(!/data-kind="html"\][^{]*\{[^}]*mask/.test(sheet));
  assert.ok(sheet.includes(".magicbox .mbbody:last-child{border-radius:0 0 "));
});

test("what the box holds keeps white at its far edge, and words that scroll dissolve at both ends as the ticket list does", () => {
  const html = read("index.html"), sheet = boxSheet(), logic = read("card-logic.js");
  // white between what it holds and the far edge, a picture excepted, which
  // fills its box in its own shape
  assert.match(sheet, /\.magicbox \.mbbody\{[^}]*margin:0 0 var\(--mb-air\)\}/);
  assert.match(sheet, /\.magicbox \.mbbody\[data-kind="image"\]\{margin:0\}/);
  // the fuzz: the ticket list's own ramp, word for word, on words alone
  // the sections' ramp also leaves the room for the last open ticket's shade (--room-cut, set only on the list's
  // sections), which a box's words have none of: with that room taken out the two are the same text
  const noRoom: (s: string) => string = s => s.replaceAll("calc(100% - var(--room-cut))", "100%").replace(/ - var\(--room-cut\)/g, "");
  const ramp: (s: string) => string = s => s.replace(/\s+/g, " ").trim();
  const list = ramp(noRoom(html.match(/\.tikpane\{[^}]*?mask-image:(linear-gradient\([^;]*\));?\}/)![1]));
  const fuzz = sheet.match(/\.magicbox \.mbbody:is\(\[data-kind="text"\], \[data-kind="markdown"\]\)\{([^}]*)\}/)![1];
  assert.equal(ramp(fuzz.match(/-webkit-mask-image:([^;]*);/)![1]), list);
  assert.equal(ramp(fuzz.match(/(?:^|[;\s])mask-image:([^;]*)$/)![1]), list);
  // its depth is the ticket list's, on the board and on the phone; the phone
  // registers it as a length, as it does the list's, so the view reads pixels
  // from its scaled calc() too
  assert.match(sheet, /--mb-fade:22px;/);
  assert.match(read("m.html"), /@property --mb-fade\{syntax:"<length>"; inherits:false; initial-value:0px\}/);
  assert.match(read("m.html"), /--mb-fade:calc\(22 \* var\(--u\)\)/);
  assert.match(html, /#tiklist\{--listfade:22px;/);
  // the view writes the two bands as tickBands does, and reads them again as
  // the words scroll, are drawn, or change size
  const view = logic.slice(logic.indexOf("function magicView("), logic.indexOf("view.clear = () => {"));
  // the lead of the scroll on the bar's side takes no word under the bar, so it
  // is not counted: at the top on the board, at the foot on the phone, whose bar
  // is the box's last part
  assert.match(view, /const foot = !!view\.bar && el\.lastElementChild === view\.bar;/);
  assert.match(view, /view\.lead = parseFloat\(getComputedStyle\(words\)\[foot \? "paddingBottom" : "paddingTop"\]\) \|\| 0;/);
  assert.match(view, /const up = Math\.min\(Math\.max\(0, Math\.round\(b\.scrollTop - \(foot \? 0 : lead\)\)\), view\.fade\);/);
  assert.match(view, /const down = Math\.min\(Math\.max\(0, Math\.round\(b\.scrollHeight - b\.clientHeight - b\.scrollTop - \(foot \? lead : 0\)\)\), view\.fade\);/);
  assert.match(view, /view\.body\.addEventListener\("scroll", bands, \{ passive: true \}\);/);
  assert.match(logic, /view\.body\.appendChild\(prose\);\s*if \(sized\) sized\.observe\(prose\);\s*bands\(\);/);
  // and the box asks for that white with what it shows, so words that fit
  // still fit, and nothing of a picture is lost to it
  assert.match(logic, /head = view\.bar\.offsetHeight \+ \(parseFloat\(air\.marginTop\) \|\| 0\) \+ \(parseFloat\(air\.marginBottom\) \|\| 0\);/);
});

test("the words start a card's own 12px under the bar, a heading first or not", () => {
  const sheet = boxSheet(), phone = read("m.html");
  // the first line keeps no top margin of its own: a heading's would add a
  // line's worth of white over it
  assert.match(sheet, /\.magicbox \.mbtext > :first-child\{margin-top:0\}/);
  // the words' top padding is the lead, so the first line stands --mb-lead
  // under the bar's foot, its line, on both pages
  assert.match(sheet, /\.magicbox \.mbtext\{padding:var\(--mb-lead\) 0 /);
  // measured on the simulators: a first line's capitals stand 6.1px (a
  // heading) to 6.5px (plain words) under its top, and a card keeps 12px over
  // its first line (.head's top padding), so the capitals stand 12px under
  // the bar
  const box = sheet.match(/\n\.magicbox\{([^}]*)\}/)![1];
  const lead = +box.match(/--mb-lead:(\d+(?:\.\d+)?)px\b/)![1];
  assert.ok(Math.abs(lead + 6.1 - 12) < .6 && Math.abs(lead + 6.5 - 12) < .6, "the board's lead does not put the first line's capitals 12px under the bar");
  const own = phone.match(/  #mbface\{display:none;([^}]*)\}/)![1];
  const phoneLead = +own.match(/--mb-lead:calc\((\d+(?:\.\d+)?) \* var\(--u\)\)/)![1] * .984;
  assert.ok(Math.abs(phoneLead + 6.1 - 12) < .6 && Math.abs(phoneLead + 6.5 - 12) < .6, "the phone's lead does not put the first line's capitals 12px under the bar");
});

// the view's two bands, worked on a stand-in body: none at rest, the top one as
// the words scroll, capped at the fuzz's depth, and none at the end of the scroll
test("the box's bands follow the words' scroll, capped at the fuzz's depth", () => {
  const logic = read("card-logic.js");
  const src = logic.slice(logic.indexOf("const MAGIC_CROSS = "), logic.indexOf("// a site's name as the site gives it"))
    + logic.slice(logic.indexOf("function magicView("), logic.indexOf("\n}\n", logic.indexOf("function magicView(")) + 3);
  const props: Record<string, string> = {}, listeners: Record<string, () => void> = {};
  const words = {};   // the words keep a 6px lead over their first line
  const body: MagicBoxUnitBandsBody = { dataset: {}, scrollTop: 0, scrollHeight: 600, clientHeight: 200, textContent: "",
    style: { setProperty: (k, v) => { props[k] = v; } },
    addEventListener: (type, fn) => { listeners[type] = fn; }, appendChild() {}, querySelector: s => s === ".mbtext" ? words : null };
  const cross = { innerHTML: "" };
  const el: { querySelector: (s: string) => unknown } = { querySelector: s => s === ".mbbody" ? body : s === ".mbclose" ? cross : {} };
  const ctx = vm.createContext({ getComputedStyle: e => e === words ? { paddingTop: "6px" } : { getPropertyValue: () => "22px" },
    addEventListener() {}, h() {}, MagicBox: {} } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  ctx.magicView(el);
  assert.match(cross.innerHTML, /^<svg viewBox="0 0 10 10"/, "the cross is drawn into the bar's button");
  listeners.scroll();
  assert.deepEqual({ ...props }, { "--upband": "0px", "--downband": "22px" }, "at the top: no band over the words' top, the full band at the foot");
  body.scrollTop = 6; listeners.scroll();
  assert.equal(props["--upband"], "0px", "the lead's worth of scroll takes no word under the bar, so no band");
  body.scrollTop = 15; listeners.scroll();
  assert.equal(props["--upband"], "9px", "the top band follows the scroll past the lead");
  body.scrollTop = 120; listeners.scroll();
  assert.deepEqual({ ...props }, { "--upband": "22px", "--downband": "22px" }, "capped at the fuzz's depth");
  body.scrollTop = 400; listeners.scroll();
  assert.equal(props["--downband"], "0px", "at the end of the scroll no band at the foot");
});

// the phone's box, its bar at its foot: the same body with the words' 6px lead
// under their last line, over the bar. the far end, the top, has the ticket
// list's plain band, and the foot counts only words gone under the bar
test("with the bar at the box's foot the bands turn over: a plain one at the top, and none at the foot until words go under the bar", () => {
  const logic = read("card-logic.js");
  const src = logic.slice(logic.indexOf("const MAGIC_CROSS = "), logic.indexOf("// a site's name as the site gives it"))
    + logic.slice(logic.indexOf("function magicView("), logic.indexOf("\n}\n", logic.indexOf("function magicView(")) + 3);
  const props: Record<string, string> = {}, listeners: Record<string, () => void> = {};
  const words = {};
  const body: MagicBoxUnitBandsBody = { dataset: {}, scrollTop: 0, scrollHeight: 600, clientHeight: 200, textContent: "",
    style: { setProperty: (k, v) => { props[k] = v; } },
    addEventListener: (type, fn) => { listeners[type] = fn; }, appendChild() {}, querySelector: s => s === ".mbtext" ? words : null };
  const bar = {}, cross = { innerHTML: "" };
  const el: { lastElementChild: object; querySelector: (s: string) => unknown } = { lastElementChild: bar, querySelector: s => s === ".mbbody" ? body : s === ".mbclose" ? cross : s === ".mbbar" ? bar : {} };
  const ctx = vm.createContext({ getComputedStyle: e => e === words ? { paddingTop: "16px", paddingBottom: "6px" } : { getPropertyValue: () => "22px" },
    addEventListener() {}, h() {}, MagicBox: {} } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  ctx.magicView(el);
  listeners.scroll();
  assert.deepEqual({ ...props }, { "--upband": "0px", "--downband": "22px" }, "at rest: nothing over the top, the words under the bar at the foot");
  body.scrollTop = 9; listeners.scroll();
  assert.equal(props["--upband"], "9px", "the top's band is the list's plain one, from the first pixel of scroll");
  body.scrollTop = 390; listeners.scroll();
  assert.equal(props["--downband"], "4px", "the foot's band counts what is left past the lead");
  body.scrollTop = 394; listeners.scroll();
  assert.equal(props["--downband"], "0px", "the last lead's worth of scroll takes no word under the bar");
  body.scrollTop = 400; listeners.scroll();
  assert.deepEqual({ ...props }, { "--upband": "22px", "--downband": "0px" }, "at the end: the top band capped, none at the foot");
  // words that fit wear no band at either end
  body.scrollTop = 0; body.scrollHeight = 200; listeners.scroll();
  assert.deepEqual({ ...props }, { "--upband": "0px", "--downband": "0px" });
});

test("the cross puts the box away as the agent's close does, and the board keeps what it held", () => {
  const html = read("index.html");
  assert.match(html, /MB\.el\.querySelector\("\.mbclose"\)\.addEventListener\("click", \(\) => magicClose\(\)\)/);
  const fn = html.slice(html.indexOf("function magicClose(){"), html.indexOf("function magicPlace(){"));
  // it fades away first (the popover's close), and is then taken off the page. the card is the board's,
  // frozen, so the cross is written into the page's copy of it (cardWrite)
  assert.match(fn, /if \(b && b\.magic\) cardWrite\(lastState, b\)\.magic\.open = false;\s*magicSink\(\);/);
  assert.match(fn, /fetch\("\/magic\/close\?box=" \+ encodeURIComponent\(id\), \{ method: "POST" \}\)/);
  // by the popover's close (magicSink), expanded or not, where the response piped out beside a long
  // reply still sinks by the rise's steps (boxSink)
  assert.match(html, /function magicSink\(\)\{\s*if \(!MB\.el \|\| MB\.sinking\) return;/);
  assert.match(html, /fade\.onfinish = \(\) => \{\s*if \(MB\.fade !== fade\) return;\s*MB\.sinking = false;\s*magicOff\(\);/);
  assert.match(html, /function boxSink\(box, off\)\{[\s\S]*?magicRise\(-1, off, box\);/);
  // and the agent's own close sinks it the same way, while anything else takes it off at once
  assert.match(html, /const shut = magicCard\(true\);\s*if \(shut && shut\.id === MB\.id\) magicSink\(\);\s*else magicOff\(\);/);
});

test("the box's shadow, edge and words are the plain ones throughout: it comes and goes by one animation on its strength and size", () => {
  const html = read("index.html"), phone = read("m.html");
  // the box's own rules, with comments left out: its own and those it shares
  // with the response piped out beside a long reply (#pipebox)
  const rules = html.slice(0, html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "").match(/\n  (?::is\(#magicbox, #pipebox\)|#magicbox)[^{\n]*\{[^}]*\}/g);
  // the box has no edge line to fade (it matches the card, 20261202): nothing recolours a border
  assert.ok(!/border-color/.test(rules!.join("")), "a rule recolours the edge");
  // the rise's rules are the response's alone (#pipebox.rising): the box has none, nothing scales its
  // shadow or its words on a --rise, and nothing of it is dimmed by a variable
  assert.ok(!/#magicbox\.rising/.test(html.slice(0, html.indexOf("</style>"))), "the box still has a rise");
  assert.ok(!rules!.some(r => /--rise/.test(r)), "a rule of the box follows --rise");
  // while it goes out it does not ease its own strength or shadow under the animation
  assert.ok(rules!.some(r => /^\s*#magicbox\.sinking\{transition:none\}$/.test(r)), "the box eases on its own as it goes");
  // the box held is the rule without a class, the shadow unscaled
  assert.match(html, /\n  :is\(#magicbox, #pipebox\)\{background:var\(--card\); border:var\(--edge\) solid transparent;/);
  // the phone's box fades inside the drawer, edge included, and has no rise of its own
  assert.match(phone, /#tickets\{\s*\/\*[^*]*\*\/\s*opacity:var\(--list-v\);/);
  assert.ok(!/#mbface[^{]*\.rising|#mbface[^{]*\{[^}]*--rise/.test(phone), "the phone's box has a rise of its own");
});

// what the page's own realm made, as plain data, for comparing
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
// the Mac box's popover motions (the picks in the box motions mock, Dec 3): cut out of index.html and run on
// stand-ins. animations: what each el.animate was asked, and a way to let each finish
function boardMotions({ still = false, big = false, held = false, on = true, hidden = false, seen = { opacity: "0.6", scale: "none" } } = {}) {
  const html = read("index.html");
  const src = html.slice(html.indexOf("const BOX_OPEN_MS = "), html.indexOf("// the steps the response piped out beside a long reply (PIPE) takes"));
  const boxClasses = new Set<string>(on ? ["on"] : []), bodyClasses = new Set<string>();
  if (held) boxClasses.add("held");
  const set: (s: Set<string>) => MagicBoxUnitBoardBigClasses = x => ({ add: (...c) => c.forEach(y => x.add(y)), remove: (...c) => c.forEach(y => x.delete(y)), contains: c => x.has(c) });
  const anims: MagicBoxUnitMotion[] = [], calls: string[] = [];
  const MB = { el: { classList: set(boxClasses), style: { visibility: hidden ? "hidden" : "" },
      animate(keys: Keyframe[], opts: KeyframeAnimationOptions) {
        const a: MagicBoxUnitMotion = { keys, opts, cancelled: false, onfinish: null, cancel() { a.cancelled = true; }, finish() { if (a.onfinish) a.onfinish(); } };
        anims.push(a); return a;
      } },
    view: { big }, fade: null as MagicBoxUnitMotion | null, arrive: true, sinking: false, move: null as object | null };
  const ctx: MagicBoxUnitBoardBigContext = vm.createContext({ MB, gentleMotion: () => !still,
    document: { body: { classList: set(bodyClasses) } },
    getComputedStyle: (el: object) => (el === MB.el ? seen : { getPropertyValue: () => ".6" }),
    magicOff: () => { calls.push("off"); boxClasses.delete("on"); }, magicMoveOff: () => { calls.push("move off"); MB.move = null; } } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  return { ctx, MB, anims, calls, boxClasses, bodyClasses };
}

test("the box comes in as a popover opens: 250 ms, quick to start and soft to land, growing from 97% out of the card's side, and goes out in 180 ms from the first frame", () => {
  const html = read("index.html");
  // the numbers and curves are the mock's own (the popover's open and close, picked Dec 3)
  assert.match(html, /const BOX_OPEN_MS = 250, BOX_CLOSE_MS = 180, BOX_SCALE = \.97;/);
  assert.match(html, /const BOX_OPEN_EASE = "cubic-bezier\(0\.25, 1, 0\.5, 1\)", BOX_CLOSE_EASE = "cubic-bezier\(0, 0, 0\.58, 1\)";/);
  // the card's dim lifts, and an expanded box's shade, in the same 180 ms and curve
  const sheet = html.slice(0, html.indexOf("</style>"));
  assert.match(sheet, /body\.focus\.mbsink main\{transition:box-shadow \.18s cubic-bezier\(0, 0, 0\.58, 1\), opacity \.18s cubic-bezier\(0, 0, 0\.58, 1\)\}/);
  assert.match(sheet, /body\.focus\.mbsink #mbshade\{transition:opacity \.18s cubic-bezier\(0, 0, 0\.58, 1\), visibility 0s linear \.18s\}/);
  // only a box that opened on the card on screen since the last reading of the board comes in: coming back to
  // its card, or a new revision, shows it at once
  assert.match(html, /const was = MB\.known;\s*if \(lastState\)\{\s*MB\.known = new Set\(lastState\.boxes\.filter\(x => x\.magic && x\.magic\.open\)\.map\(x => x\.id\)\);/);
  assert.match(html, /magicLoad\(b\.id, b\.magic\.rev, !!was && !was\.has\(b\.id\)\)/);
  assert.match(html, /MB\.arrive = fresh && !\(id === MB\.id && MB\.fade\);/);
  assert.match(html, /function magicOff\(keep\)\{[\s\S]*?if \(!keep\)\{ MB\.arrive = false; magicFadeStop\(\); \}/);
  // no line is drawn between the card and the box: the svg, its rules and the code that drew it are gone
  assert.ok(!/mbline|magicLine|magicMiddle|lineFade/.test(html), "the line to the card is still in the page");
  assert.match(html, /body\.focus :is\(#magicbox, #pipebox\)\.on\{display:flex; position:fixed; z-index:1;/, "the box's own level");
  // nothing of the old rise is the magic box's any more: no hurry, no class, no --rise on it
  assert.ok(!/function magicHurry|boxCome\(MB|boxBack\(MB|boxRise\(MB|boxSink\(MB|MB\.rise/.test(html), "the box still rises by the old steps");
  // coming in: from nothing at 97% to where it rests (held or expanded whole, else the card's 60%), from its left edge
  const open = boardMotions({ held: false });
  open.ctx.magicArrive();
  assert.equal(open.anims.length, 1);
  assert.deepEqual(plain(open.anims[0].keys), [{ opacity: 0, scale: "0.97", transformOrigin: "0 50%" }, { opacity: 0.6, scale: "1", transformOrigin: "0 50%" }]);
  assert.deepEqual(plain(open.anims[0].opts), { duration: 250, easing: "cubic-bezier(0.25, 1, 0.5, 1)" });
  assert.equal(open.MB.arrive, false, "it comes in once");
  open.anims[0].finish();
  assert.equal(open.MB.fade, null, "and lets go of its animation as it lands");
  // with reduced motion it just appears
  const still = boardMotions({ still: true });
  still.ctx.magicArrive();
  assert.equal(still.anims.length, 0);
  assert.equal(still.MB.arrive, false);
});

test("the box goes out in 180 ms from the first frame, the card's dim lifts with it, an expanded box fades where it stands, and one wanted again comes straight back", () => {
  // beside the card, card in use: from its 60% to nothing, shrinking to 97% toward its left edge
  const small = boardMotions({ seen: { opacity: "0.6", scale: "none" } });
  small.ctx.magicSink();
  assert.equal(small.anims.length, 1);
  assert.deepEqual(plain(small.anims[0].keys), [{ opacity: "0.6", scale: "1", transformOrigin: "0 50%" }, { opacity: 0, scale: "0.97", transformOrigin: "0 50%" }]);
  assert.deepEqual(plain(small.anims[0].opts), { duration: 180, easing: "cubic-bezier(0, 0, 0.58, 1)", fill: "forwards" });
  assert.ok(small.boxClasses.has("sinking") && small.bodyClasses.has("mbsink"), "the box's own easing is off and the card's dim lifts");
  assert.equal(small.MB.sinking, true);
  assert.deepEqual(small.calls, [], "nothing is taken off the page before the 180 ms are up");
  small.ctx.magicSink();
  assert.equal(small.anims.length, 1, "a second cross while it goes is left to finish");
  small.anims[0].finish();
  assert.deepEqual(small.calls, ["off"], "and it is taken off the page as the animation ends");
  // the box held: from its whole strength; expanded, about its middle, as the shade lifts (body.mbbig comes off)
  const held = boardMotions({ held: true, seen: { opacity: "1", scale: "none" } });
  held.ctx.magicSink();
  assert.equal(held.anims[0].keys[0].opacity, "1");
  const big = boardMotions({ big: true, seen: { opacity: "1", scale: "none" } });
  big.bodyClasses.add("mbbig");
  big.ctx.magicSink();
  assert.equal(big.anims[0].keys[0].transformOrigin, "50% 50%");
  assert.equal(big.bodyClasses.has("mbbig"), false, "the shade lifts with it");
  assert.deepEqual(big.calls, [], "it does not glide home first");
  // a glide in progress stops where it is laid out before the box is read
  const gliding = boardMotions();
  gliding.MB.move = {};
  gliding.ctx.magicSink();
  assert.deepEqual(gliding.calls, ["move off"]);
  // not on screen, hidden for want of room, or with reduced motion: it just goes
  for (const o of [{ on: false }, { hidden: true }, { still: true }]) {
    const quick = boardMotions(o);
    quick.ctx.magicSink();
    assert.deepEqual(quick.calls, ["off"], JSON.stringify(o));
    assert.equal(quick.anims.length, 0);
  }
  // wanted again while it goes (the agent opens it again): it comes straight back from where it is
  const back = boardMotions({ seen: { opacity: "0.3", scale: "0.985" } });
  back.ctx.magicSink();
  back.ctx.getComputedStyle = (el: object) => (el === back.MB.el ? { opacity: "0.3", scale: "0.985" } : { getPropertyValue: () => ".6" });
  back.ctx.magicBackIn();
  assert.equal(back.anims[0].cancelled, true, "the going out is let go");
  assert.deepEqual(plain(back.anims[1].keys), [{ opacity: "0.3", scale: "0.985", transformOrigin: "0 50%" }, { opacity: 0.6, scale: "1", transformOrigin: "0 50%" }]);
  assert.equal(back.anims[1].opts.duration, 250);
  assert.equal(back.MB.sinking, false);
  assert.equal(back.bodyClasses.has("mbsink"), false);
  // and a box that is not going is left alone
  const idle = boardMotions();
  idle.ctx.magicBackIn();
  assert.equal(idle.anims.length, 0);
});

test("the phone's box put away by its cross fades where it stands in 180 ms from the first frame, with its page in it, as the card comes up; expanded, it fades over the card with the shade first", () => {
  const page = read("m.html");
  // the pick in the box motions mock (Dec 3): the quick fade, not the page staying in and sliding to the right
  assert.match(page, /const PB_FADE_OUT_MS = 180, PB_FADE_TO = \.96, PB_FADE_EASE = "cubic-bezier\(0, 0, 0\.58, 1\)";/);
  const at = page.indexOf("function phoneBoxFade(big){");
  const fn = page.slice(at, page.indexOf("\n}\n", at) + 3);
  const consts = page.slice(page.indexOf("const PB_FADE_OUT_MS = "), page.indexOf("\n", page.indexOf("const PB_FADE_OUT_MS = ")));
  const made: { el: string; keys: Keyframe[]; opts: KeyframeAnimationOptions }[] = [];
  const part = (el: string) => ({ style: {} as Record<string, string>, getAnimations: () => [], animate: (keys: Keyframe[], opts: KeyframeAnimationOptions) => { made.push({ el, keys, opts }); return { el }; } });
  const PB = { el: part("box") }, shade = part("shade");
  const ctx = vm.createContext({ PB, phoneMagicShade: () => shade });
  vm.runInContext(consts + "\n" + fn, ctx);
  // beside the card, in the drawer: the box alone, from whole to nothing and 96% of its size
  vm.runInContext("phoneBoxFade(false)", ctx);
  assert.deepEqual(plain(made), [{ el: "box", keys: [{ opacity: 1, scale: "1", transformOrigin: "50% 50%" }, { opacity: 0, scale: "0.96", transformOrigin: "50% 50%" }],
    opts: { duration: 180, easing: "cubic-bezier(0, 0, 0.58, 1)", fill: "forwards" } }]);
  // expanded: the shade over the page fades with it, in the same time and curve
  made.length = 0;
  vm.runInContext("phoneBoxFade(true)", ctx);
  assert.deepEqual(plain(made.map(m => [m.el, m.opts.duration, m.opts.easing])), [["shade", 180, "cubic-bezier(0, 0, 0.58, 1)"], ["box", 180, "cubic-bezier(0, 0, 0.58, 1)"]]);
  assert.equal(shade.style.pointerEvents, "none", "the page under the fading shade is the person's again");
  // the drawer's run keeps the box where it is, whole, while the card comes up, and the page stays in the box until it has gone
  const off = page.slice(page.indexOf("function phoneMagicOff(fade){"), page.indexOf("const PB_FADE_OUT_MS"));
  assert.match(off, /if \(!big\) cardUp\(\);\s*fading\.finished\.then\(\(\) => \{\s*if \(big\)\{ phoneMagicSmall\(false, true\); cardUp\(\); \}/);
  assert.match(off, /boxFading = tickets\.classList\.contains\("boxface"\) && drawerOpen\(\);\s*if \(boxFading\) closeDrawer\(\);/);
  assert.match(off, /PB\.view\.clear\(\);\s*phoneMagicShows\(null\);\s*phoneMagicLoading\(\);\s*\}, \(\) => \{ phoneBoxGoing = false; \}\);/);
  // the cross and the agent's close both go this way, and the board's next reading, coming while it fades, leaves it to finish
  assert.match(page, /phoneMagicOff\(true\);\s*fetch\("\/magic\/close\?box="/);
  assert.match(page, /const shut = PB\.id !== null && PB\.id === shownId && !!lastState && lastState\.boxes\.some\(x => x\.id === PB\.id && !\(x\.magic && x\.magic\.open\)\);\s*phoneMagicOff\(shut\);/);
  assert.match(page, /if \(phoneBoxGoing\) return;/);
  // the drawer's own put-away does not put an expanded box back first while its cross is fading it
  assert.match(page, /if \(panel === tickets && !\(v > 0\) && !boxFading\) phoneMagicSmall\(\);/);
});

test("flipping to a card shows its box and lines in the same frame: what it holds is already on the page", () => {
  const html = read("index.html"), view = read("card-logic.js");
  // the switch draws from what the board holds, in the same task, with no
  // fetch, no wait and no rise; only a box never read yet is fetched
  const load = html.slice(html.indexOf("function magicLoad(id, rev, fresh){"), html.indexOf("function magicFetch("));
  assert.ok(!/async|await/.test(load), "the switch waits on something");
  assert.match(load, /const have = MB\.bodies\.get\(id\);\s*if \(have && have\.rev === rev && have\.box\)\{ magicDraw\(have\.box\); return; \}/);
  // every reading of the board fetches what the open boxes of the project on
  // screen, on cards not done, hold, whichever card is on screen, once for
  // each revision
  assert.match(html, /MB\.known = new Set\([^;]*\);\s*magicAhead\(\);/);
  assert.match(html, /for \(const x of mine\) magicFetch\(x\.id, x\.magic\.rev\);/);
  assert.match(html, /function magicFetch\(id, rev\)\{\s*const have = MB\.bodies\.get\(id\);\s*if \(have && have\.rev === rev\) return have\.wait;/);
  // a picture fetched and read ahead, so the box takes its shape at once;
  // the view shows it at once when its size is known
  assert.match(html, /if \(box\.kind === "image" && box\.src\) magicPicture\(id \+ ":" \+ box\.rev, box\.src\);/);
  assert.match(html, /MB\.view\.draw\(box, box\.kind === "image" \? MB\.pictures\.get\(box\.box \+ ":" \+ box\.rev\) : null\);/);
  assert.match(view, /if \(seen && seen\.natural\)\{ view\.natural = seen\.natural; view\.known = true; return; \}/);
  assert.match(view, /return !!img && \(!view\.natural \|\| !img\.complete && !view\.known\);/);
  // a page's height said once is kept and taken at once the next time, and a
  // page never shown is measured ahead in a sealed frame of its own, unseen,
  // which runs as the shown one does and goes when it is done
  assert.match(html, /heard: \(height, width\) => \{ if \(MB\.id\)\{ MB\.heights\.set\(MB\.id \+ ":" \+ MB\.rev, \{ w: width, h: height \}\); magicHeightsDirty = true; \} \},/);
  // (but not a height said while the box is expanded, at a width it never has beside its card)
  assert.match(view, /if \(tall > 0 && hooks\.heard && !view\.big\) hooks\.heard\(tall, run\.frame\.clientWidth\);/);
  const measure = html.slice(html.indexOf("function magicMeasure(){"), html.indexOf("function magicDraw("));
  assert.match(measure, /frame\.setAttribute\("sandbox", MagicBox\.PAGE_SANDBOX\);/);
  assert.match(measure, /frame\.srcdoc = MagicBox\.holderDoc\(MagicBox\.pageDoc\(have\.box\.html \|\| "", word, true, false, !!have\.box\.widget, \{ store: have\.box\.store \}\)\);/);
  assert.match(measure, /frame\.inert = true;/);
  assert.match(measure, /visibility: "hidden", pointerEvents: "none"/);
  assert.match(measure, /frame\.remove\(\);/);
  assert.match(measure, /if \(!MB\.el \|\| MB\.measuring \|\| magicUnseen\(\)\) return;/, "more than one page measured at a time");
  // the height is taken only at the width it was said at, within the pixel
  // and a half the box's edge rounds to
  const src = html.slice(html.indexOf("function magicHeight("), html.indexOf("\n}\n", html.indexOf("function magicHeight(")) + 3);
  const ctx = vm.createContext({ MB: { heights: new Map([["c:2", { w: 393.2, h: 145 }]]) } });
  vm.runInContext(src, ctx);
  assert.equal(ctx.magicHeight("c:2", 393), 145);
  assert.equal(ctx.magicHeight("c:2", 394.6), 145);
  assert.equal(ctx.magicHeight("c:2", 360), 0);
  assert.equal(ctx.magicHeight("c:3", 393), 0);
});

// the board's box loading, run on stand-ins: the page's own slices of the built
// index.html (the heights store, magicUnseen to magicPrepare, and the window's
// listeners) over card-logic.js's own walkOrder and viewFilterFor, with a
// storage, a window that can be hidden and a view that records what it is asked
type LoadCard = Partial<BoardBox>;
function loadCard(id: string, more: LoadCard = {}): LoadCard {
  return { id, title: "Card " + id, project: "lane", state: "yours", ball: "you", replies: 1, pending: 0, agentTs: 1000, ts: 1000, pinnedTs: 0,
    magic: { open: true, kind: "html", rev: 1 } as CardMagic, ...more };
}
function boxLoading(boxes: LoadCard[]) {
  const html = read("index.html");
  const store = new Map<string, string>(), written: string[] = [], calls: string[] = [], on: Record<string, () => void> = {}, onWindow: Record<string, () => void> = {};
  const noop = () => {};
  const classes = new Set<string>();
  const node = (): MagicBoxUnitStandIn => ({ classList: { add: noop, remove: noop, contains: () => false, toggle: noop }, style: {}, dataset: {}, children: [],
    addEventListener: noop, appendChild: noop, setAttribute: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 64 }) });
  const kept: { said: boolean; age: number }[] = [];
  const MB = { el: {}, id: null as string | null, rev: 0, bodies: new Map(), pictures: new Map(), heights: new Map(), measuring: null as object | null,
    view: { keepOnly: (ids: Set<string>) => calls.push("keepOnly " + [...ids].sort().join(",")), kept: () => kept,
      prepare: (box: { html: string }, ids: Set<string>) => { calls.push("prepare " + [...ids].join(",")); return true; } } };
  const doc = { hidden: false, body: { classList: { contains: (c: string) => classes.has(c) } }, createElement: node, getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener: (type: string, fn: () => void) => { on[type] = fn; } };
  const ctx = vm.createContext({ document: doc, MB, FOCUS: true, phoneWanted: false, shownId: "s", selectedId: null, activeProject: "lane", els: {}, lastSel: {},
    lastState: { boxes, agents: {}, now: 2000, fetchedAt: 2e6 }, localStorage: { getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); written.push(k); } },
    magicFetch: (id: string, rev: number) => calls.push("fetch " + id + ":" + rev), magicMeasure: () => calls.push("measure"),
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop, requestAnimationFrame: noop, console,
    navigator: {}, location: {}, getComputedStyle: () => ({ getPropertyValue: () => " 16px" }), fetch: () => new Promise(noop), poll: noop, apply: noop,
    addEventListener: (type: string, fn: () => void) => { onWindow[type] = fn; },
    CardMarkdown: { render: (text: string) => String(text || "") } } satisfies MagicBoxUnitSandbox);
  vm.runInContext(read("card-logic.js"), ctx);
  const from = (a: string, b: string, after = 0) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a) + after));
  // the heights store, from MAGIC_KEEP to the box (MB here), then a page's height taken at a width,
  // magicUnseen, magicMine, magicAhead and magicPrepare, as the page has them
  vm.runInContext(from("const MAGIC_KEEP = 2;", "const MB = {"), ctx);
  vm.runInContext(from("function magicHeight(key, width){", "// a page's height measured before its card is first shown"), ctx);
  const windowCode = from("// the window hidden: the kept pages are let go", "function magicDraw(");
  return { ctx, MB, doc, store, written, calls, classes, kept, on, onWindow, windowCode,
    run: (code: string) => vm.runInContext(code, ctx),
    ids: (list: LoadCard[] | null) => list && [...list].map(b => b.id) };
}
function reads<T>(list: Iterable<T>){ return [...list]; }

test("the board reads ahead only the open boxes of the project on screen, on cards not done, the section on show first", () => {
  const cards = [
    loadCard("s"), loadCard("docked-open", { docked: true }), loadCard("other", { project: "elsewhere" }),
    loadCard("done", { done: true, state: "done" }), loadCard("closed", { magic: { open: false, kind: "html", rev: 1 } as CardMagic }),
    loadCard("none", { magic: undefined }), loadCard("doing-2"),
  ];
  const w = boxLoading(cards);
  assert.deepEqual(w.ids(w.ctx.magicMine()), ["s", "doing-2", "docked-open"], "Doing is on show, so its boxes come first");
  w.run('setTicketViewOf("lane", "docked")');
  assert.deepEqual(w.ids(w.ctx.magicMine()), ["docked-open", "s", "doing-2"], "and Docked's, when Docked is on show");
  // no box can show: the window hidden, home up, the narrow window's phone view up, no reading yet or the board not in focus
  w.doc.hidden = true;
  assert.equal(w.ctx.magicMine(), null, "the window is hidden");
  assert.equal(w.ctx.magicUnseen(), true);
  w.doc.hidden = false; w.classes.add("home");
  assert.equal(w.ctx.magicMine(), null, "home is up");
  w.classes.delete("home"); w.ctx.phoneWanted = true;
  assert.equal(w.ctx.magicMine(), null, "the phone's view is up");
  w.ctx.phoneWanted = false; w.ctx.FOCUS = false;
  assert.equal(w.ctx.magicMine(), null, "the board is not the page in focus");
  w.ctx.FOCUS = true; w.ctx.lastState = null;
  assert.equal(w.ctx.magicMine(), null, "no reading yet");
  w.ctx.lastState = { boxes: cards, agents: {}, now: 2000, fetchedAt: 2e6 };
  assert.equal(w.ctx.magicUnseen(), false);
  assert.deepEqual(w.ids(w.ctx.magicMine()), ["docked-open", "s", "doing-2"]);
});

test("heights kept across loads: read back only if a number and above 0, written once changed, in tenths, and taken at their width", () => {
  const w = boxLoading([]);
  w.store.set("magicheights", '{"a:1": [384, 320], "b:2": [384, 0], "c:3": "x", "d:4": [null, 5], "e:5": [384]}');
  const stored = w.ctx.magicHeightsStored();
  assert.deepEqual(reads<[string, { w: number; h: number }]>(stored).map(([key, seen]) => [key, seen.w, seen.h]), [["a:1", 384, 320]], "one height of the five");
  for (const odd of ["not json", "[1, 2]", "null", "7", '"x"', ""]) {
    w.store.set("magicheights", odd);
    assert.equal(w.ctx.magicHeightsStored().size, 0, "nothing from " + JSON.stringify(odd));
  }
  w.ctx.localStorage.getItem = () => { throw new Error("storage is off"); };
  assert.equal(w.ctx.magicHeightsStored().size, 0, "nothing from a storage that throws");
  // the store: nothing written while nothing has changed, and once a height has, the widths to a tenth, and one write
  w.store.clear(); w.written.length = 0;
  w.MB.heights.set("a:1", { w: 384.04, h: 320 });
  w.MB.heights.set("b:2", { w: 393.26, h: 645 });
  w.ctx.magicHeightsSave();
  assert.deepEqual(w.written, [], "not dirty, nothing written");
  w.run("magicHeightsDirty = true");
  w.ctx.magicHeightsSave();
  assert.deepEqual(w.written, ["magicheights"]);
  assert.deepEqual(JSON.parse(w.store.get("magicheights")!), { "a:1": [384, 320], "b:2": [393.3, 645] });
  assert.equal(w.run("magicHeightsDirty"), false);
  w.ctx.magicHeightsSave();
  assert.equal(w.written.length, 1, "and not again until another changes");
  // a page that throws on a full storage leaves the board running
  w.ctx.localStorage.setItem = () => { throw new Error("full"); };
  w.run("magicHeightsDirty = true");
  w.ctx.magicHeightsSave();
  // what is stored comes back through the box's own taking of a height, at its width, to within a pixel and a half
  const back = boxLoading([]);
  back.store.set("magicheights", w.store.get("magicheights")!);
  back.MB.heights = back.ctx.magicHeightsStored();
  assert.equal(back.ctx.magicHeight("a:1", 384), 320);
  assert.equal(back.ctx.magicHeight("a:1", 385), 320);
  assert.equal(back.ctx.magicHeight("b:2", 393.3), 645);
  assert.equal(back.ctx.magicHeight("b:2", 360), 0, "at another width it is measured again");
  assert.equal(back.ctx.magicHeight("c:3", 384), 0);
  // the page's own start reads it, and the hook that hears a height marks the store
  const html = read("index.html");
  assert.match(html, /bodies: new Map\(\), pictures: new Map\(\), heights: magicHeightsStored\(\), measuring: null \};/);
  assert.match(html, /const MAGIC_KEEP = 2;/);
  assert.match(html, /const MAGIC_HEIGHTS = "magicheights";/);
});

test("every reading lets go of the bodies of other projects' and done cards but the one on screen's, and of a height no box has", () => {
  const cards = [
    loadCard("s"), loadCard("mine"), loadCard("other", { project: "elsewhere" }), loadCard("done", { done: true, state: "done" }),
    loadCard("on-screen", { done: true, state: "done" }), loadCard("old", { magic: { open: true, kind: "html", rev: 3 } as CardMagic }),
  ];
  const w = boxLoading(cards);
  const body = (rev: number) => ({ rev, box: { kind: "html", html: "<p>x</p>" } });
  for (const id of ["s", "mine", "other", "done", "on-screen", "gone"]) w.MB.bodies.set(id, body(1));
  w.MB.bodies.set("old", body(1));
  w.MB.bodies.set("waiting", { rev: 1, wait: Promise.resolve() });
  w.MB.id = "on-screen"; w.MB.rev = 1;
  for (const key of ["s:1", "other:1", "on-screen:1", "mine:1"]) w.MB.pictures.set(key, { src: "x" });
  w.MB.heights.set("s:1", { w: 384, h: 320 });
  w.MB.heights.set("gone:1", { w: 384, h: 200 });
  w.MB.heights.set("other:1", { w: 384, h: 220 });
  w.store.set("magicheights", "{}");
  w.ctx.magicAhead();
  assert.deepEqual(w.calls.filter(c => c.startsWith("fetch")), ["fetch s:1", "fetch mine:1", "fetch old:3"], "only the project on screen's open boxes, on cards not done");
  assert.deepEqual(reads(w.MB.bodies.keys()).sort(), ["mine", "on-screen", "s", "waiting"], "other projects', done cards' and revisions passed are let go, the card on screen's kept, a read in flight left");
  assert.deepEqual(reads<string>(w.MB.pictures.keys()).sort(), ["mine:1", "on-screen:1", "s:1"], "a picture goes with its body");
  // a height of a card gone is dropped and writes the store; another project's, a box the board still has, is kept
  assert.deepEqual(reads<string>(w.MB.heights.keys()).sort(), ["other:1", "s:1"]);
  assert.deepEqual(w.written, ["magicheights"]);
  assert.deepEqual(JSON.parse(w.store.get("magicheights")!), { "s:1": [384, 320], "other:1": [384, 220] });
  assert.equal(w.run("magicHeightsDirty"), false);
  assert.deepEqual(w.calls.filter(c => !c.startsWith("fetch")), ["keepOnly mine:1,old:3,other:1,s:1", "measure"],
    "the pages kept go with a box closed, filled again or its card done; then the measuring");
  // a reading that changes no height writes nothing
  w.written.length = 0; w.calls.length = 0;
  w.ctx.magicAhead();
  assert.deepEqual(w.written, []);
  // with no box able to show (the window hidden) nothing is fetched and no body of another project is let go, but a card's gone
  w.doc.hidden = true;
  w.MB.bodies.set("other", body(1)); w.MB.bodies.set("gone", body(1)); w.calls.length = 0;
  w.ctx.magicAhead();
  assert.deepEqual(w.calls.filter(c => c.startsWith("fetch")), []);
  assert.ok(w.MB.bodies.has("other") && !w.MB.bodies.has("gone"));
});

test("the page made ahead is the next card in the list's order with an open html page, round to the top, and none while no box can show", () => {
  const page = (id: string, more: LoadCard = {}) => loadCard(id, more);
  const cards = [page("s"), loadCard("no-box", { magic: undefined }), loadCard("closed", { magic: { open: false, kind: "html", rev: 1 } as CardMagic }),
    loadCard("picture", { magic: { open: true, kind: "image", rev: 1 } as CardMagic }), page("done", { done: true, state: "done" }),
    page("elsewhere", { project: "other" }), page("next"), page("last")];
  const w = boxLoading(cards);
  const hold = (id: string, rev = 1) => w.MB.bodies.set(id, { rev, box: { kind: "html", html: "<p>" + id + "</p>" } });
  for (const id of ["s", "no-box", "closed", "picture", "done", "elsewhere", "next", "last"]) hold(id);
  const order = () => w.ctx.walkOrder(w.ctx.lastState, w.ctx.viewPool(w.ctx.lastState)).map((b: LoadCard) => b.id);
  assert.deepEqual(reads(order()), ["s", "no-box", "closed", "picture", "next", "last"], "the arrows' order: this project's cards in Doing");
  // from the card on screen, the next with an open html page: not a card with no box, a closed box or a picture
  w.ctx.shownId = "s"; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, ["prepare next:1"]);
  // on the next, its own follows; from the last it goes round to the top
  w.calls.length = 0; w.ctx.shownId = "next"; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, ["prepare last:1"]);
  w.calls.length = 0; w.ctx.shownId = "last"; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, ["prepare s:1"], "round to the top");
  // nothing when the next is the card on screen: the one open page left
  const alone = boxLoading([page("s"), loadCard("none", { magic: undefined })]);
  alone.MB.bodies.set("s", { rev: 1, box: { kind: "html", html: "<p>" } });
  alone.ctx.magicPrepare();
  assert.deepEqual(alone.calls, [], "the next in line is the card on screen");
  // nothing while its page is not read yet, or at another revision, or while one page is being measured, or another is still loading
  w.calls.length = 0; w.ctx.shownId = "s";
  w.MB.bodies.delete("next"); w.ctx.magicPrepare();
  assert.deepEqual(w.calls, [], "its page is not read yet");
  hold("next", 2); w.ctx.magicPrepare();
  assert.deepEqual(w.calls, [], "an old revision");
  hold("next"); w.MB.measuring = {}; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, [], "one page is being measured");
  w.MB.measuring = null; w.kept.push({ said: false, age: 1200 }); w.ctx.magicPrepare();
  assert.deepEqual(w.calls, [], "a page made ahead is still loading");
  w.kept.length = 0; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, ["prepare next:1"]);
  // none while no box can show
  w.calls.length = 0;
  w.doc.hidden = true; w.ctx.magicPrepare();
  w.doc.hidden = false; w.classes.add("home"); w.ctx.magicPrepare();
  w.classes.delete("home"); w.ctx.phoneWanted = true; w.ctx.magicPrepare();
  w.ctx.phoneWanted = false; w.ctx.FOCUS = false; w.ctx.magicPrepare();
  assert.deepEqual(w.calls, [], "hidden, home, the phone's view and no focus");
  // the measuring's own guard says the same, and the page made ahead is one page, with the card left last the two kept
  const html = read("index.html");
  assert.match(html, /const MAGIC_KEEP = 2;/);
  assert.match(html, /keep: MAGIC_KEEP, made: \(\) => magicPrepare\(\),/);
});

test("the window hidden lets go of the kept pages and writes the heights, and shown again the board reads ahead again; the phone's page lets go too", () => {
  const w = boxLoading([loadCard("s")]);
  w.ctx.magicAhead = () => w.calls.push("ahead");
  for (const k of Object.keys(w.on)) delete w.on[k];
  for (const k of Object.keys(w.onWindow)) delete w.onWindow[k];
  w.run(w.windowCode);
  assert.deepEqual(Object.keys(w.on), ["visibilitychange"]);
  assert.deepEqual(Object.keys(w.onWindow), ["pagehide"]);
  w.MB.heights.set("a:1", { w: 384, h: 320 });
  w.run("magicHeightsDirty = true");
  w.doc.hidden = true; w.on.visibilitychange();
  assert.deepEqual(w.calls, ["keepOnly "], "the pages kept are let go, the page on screen not named");
  assert.deepEqual(JSON.parse(w.store.get("magicheights")!), { "a:1": [384, 320] }, "the heights are written");
  assert.deepEqual(w.calls.filter(c => c === "ahead"), [], "nothing is read ahead while hidden");
  // shown: the board reads ahead (magicAhead), which makes the next in line again
  w.calls.length = 0; w.doc.hidden = false; w.on.visibilitychange();
  assert.deepEqual(w.calls, ["ahead"]);
  // shown before the first reading: nothing to read ahead
  w.calls.length = 0; w.ctx.lastState = null; w.on.visibilitychange();
  assert.deepEqual(w.calls, []);
  // the page going: the heights are written
  w.written.length = 0; w.run("magicHeightsDirty = true"); w.onWindow.pagehide();
  assert.deepEqual(w.written, ["magicheights"]);
  // without a box (a page that has none) nothing is listened for
  const none = boxLoading([]);
  none.MB.el = null as unknown as object;
  for (const k of Object.keys(none.on)) delete none.on[k];
  for (const k of Object.keys(none.onWindow)) delete none.onWindow[k];
  none.run(none.windowCode);
  assert.deepEqual([Object.keys(none.on), Object.keys(none.onWindow)], [[], []]);
  // the phone's page: the kept pages go as it hides, the card on show keeps its own; the count of three is unchanged
  const phone = read("m.html"), line = phone.match(/document\.addEventListener\("visibilitychange", \(\) => \{ if \(document\.hidden\) PB\.view\.keepOnly\(new Set\(\)\); \}\);/);
  assert.ok(line, "the phone's listener is in the page");
  const heard: Record<string, () => void> = {}, let_go: string[] = [], pdoc = { hidden: false, addEventListener: (type: string, fn: () => void) => { heard[type] = fn; } };
  vm.runInContext(line![0], vm.createContext({ document: pdoc, PB: { view: { keepOnly: (ids: Set<string>) => let_go.push("keepOnly " + ids.size) } } }));
  heard.visibilitychange();
  assert.deepEqual(let_go, [], "shown: nothing let go");
  pdoc.hidden = true; heard.visibilitychange();
  assert.deepEqual(let_go, ["keepOnly 0"], "hidden: the kept pages are let go");
  assert.match(phone, /keep: 3, keepLoaded: true,/);
});

test("no box draws a line to its card: nothing is picked, kept or read from the box, and the old layouts are gone", () => {
  const html = read("index.html"), server = read("server.py");
  for (const gone of ["magicRoute", "magicLines", "magicChosen", "MAGIC_NEAR", "mblines", "mbtabs"])
    assert.ok(!html.includes(gone), gone + " is still in the page");
  for (const gone of ["MAGIC_LINES", "_magic_lines", "magic_lines_last"])
    assert.ok(!server.includes(gone), gone + " is still in the server");
  // what a box record keeps is no longer a style: a widget's name and record
  // revision are all it adds, and only for a widget
  assert.match(server, /box\["magic"\] = \{"open": True, "kind": kind, "rev": rev, "ts": now,\s*\*\*\(\{"widget": widget, "wrev": wrev\} if widget else \{\}\)\}/);
});

test("the line is plain and single: no second line, dashes, barbell, tabs, dots, brush, dabs or beads", () => {
  const html = read("index.html"), onboarding = read("onboarding.html");
  for (const gone of ["magicDrone", "DRONE", "Drone", "magicOne", "const ONE = {", "cardTab:", "boxTab:", "rimInk", "barbell"])
    assert.ok(!html.includes(gone), gone + " is still in the page");
  // the two dashed lines are gone from the board and its onboarding copy
  for (const page of [html, onboarding])
    for (const gone of ["magicTwo", "const TWO = {", "TWO.", "two dashed lines"])
      assert.ok(!page.includes(gone), gone + " is still in a page");
});

test("a site that will not be framed comes square, with its name and a new-page mark in a box in the middle", () => {
  const view = read("card-logic.js");
  const nameFn = view.slice(view.indexOf("function magicSiteName("), view.indexOf("function magicView("));
  const ctx = vm.createContext({ URL });
  vm.runInContext(nameFn, ctx);
  assert.equal(ctx.magicSiteName({ url: "https://www.google.com/", preview: { site: "www.google.com" } }), "google.com");
  assert.equal(ctx.magicSiteName({ url: "https://github.com/x", preview: { site: "GitHub" } }), "GitHub");
  assert.equal(ctx.magicSiteName({ url: "https://www.example.org/" }), "example.org");
  const draw = view.slice(view.indexOf("view.draw = (box, seen, hold) => {"), view.indexOf("const page = (html, tries) => {"));
  assert.ok(draw.length > 500);
  assert.match(draw, /const away = h\("div", "mbaway"\), open = h\("button", "mbopen"\);/);
  assert.match(draw, /open\.setAttribute\("aria-label", "Open " \+ name \+ " in a new page"\);/);
  assert.match(draw, /open\.insertAdjacentHTML\("beforeend", MAGIC_NEW_PAGE\);/);
  assert.match(draw, /open\.addEventListener\("click", \(\) => \{ if \(view\.url && hooks\.openSite\) hooks\.openSite\(view\.url\); \}\);/);
  // the board opens it in the person's browser on the Mac, the phone in a new page
  assert.match(read("index.html"), /function magicOpenSite\(url\)\{/);
  assert.match(read("m.html"), /openSite: url => window\.open\(url, "_blank", "noopener,noreferrer"\)/);
  const sheet = boxSheet();
  assert.match(sheet, /--mbtile:color-mix\(in srgb, var\(--ink\) 4%, var\(--card\)\)/, "its own fill, whatever colour the board is");
  assert.match(sheet, /\.magicbox \.mbopen:hover\{background:color-mix\(in srgb, #000 calc\(var\(--press\) \/ 2\), var\(--mbtile\)\)\}/);
  assert.match(sheet, /\.magicbox \.mbopen:active\{background:color-mix\(in srgb, #000 var\(--press\), var\(--mbtile\)\)\}/);
});

test("whichever of the card and the box is held stands up and the other settles, and nothing else changes", () => {
  const html = read("index.html");
  // the two looks: the card and the box each keep their own shadow in both (the picks of
  // 20261203), the one worked in whole and the other at 60%
  assert.ok(!/shade-deeper/.test(html), "the heavier shadow is still in the page");
  const vars = html.match(/\n  body\.focus\{--shade-raised:([^;]*);\s*--shade-lighter:([^;]*);\s*--shade-unselected:([^}]*)\}/);
  // the page names the sheet's shadows (--sheet and --sheet-quiet, card-tokens.css)
  const tokenCss = read("card-tokens.css"), sheetOf = (name: string) => tokenCss.match(new RegExp("\n  " + name + ":([^;]*);"))![1].trim();
  assert.equal(vars![1], "var(--sheet)");
  assert.equal(vars![2], "var(--sheet-quiet)");
  const raised = sheetOf("--sheet"), lighter = sheetOf("--sheet-quiet"), fade = vars![3];
  // the card's own shadow, the pick of 20261203: all round, neutral, 14%, 20px, no push down
  assert.equal(raised, "0 0px 20px 0px rgba(0,0,0,.14)", "the sheet's shadow");
  assert.equal(fade, ".6", "the one not selected is shown at 60%");
  // the card settled without a fade (.minifocus) wears its own shadow at that 60%
  const alpha = (s: string) => +s.match(/rgba\(0,0,0,([.\d]+)\)$/)![1];
  assert.equal(lighter.replace(/,[.\d]+\)$/, ""), raised.replace(/,[.\d]+\)$/, ""), "the card's own shadow, only fainter");
  assert.ok(Math.abs(alpha(lighter) - alpha(raised) * +fade) < 1e-9, "at the 60% a faded card's is drawn at");
  // the card with no box is untouched: its own rule wears the raised shadow, whole, and no
  // opacity
  const card = html.slice(html.indexOf("  body.focus main{"), html.indexOf("}", html.indexOf("  body.focus main{")));
  assert.match(card, /box-shadow:var\(--shade-raised\);/, "the card's own raised shadow");
  assert.ok(!/(^|[;\s])opacity:/.test(card), "a card with no box fades");
  // the card fades, in its own shadow, while its box is held and
  // stands beside it: at the settled rule's own weight, ahead of the lowered card's
  // rule, so a lowered card stays level. the box being on and held is a mark on the
  // body (body.mbheld) and so is its standing beside the card (body.mbon), and not a
  // :has() there, which restyled the whole page whenever any element's "on" or
  // "held" changed, the caret's on every frame of a scroll
  const rule = "  body.focus:not(.home, .editmode):where(.mbon.mbheld) main{opacity:var(--shade-unselected)}";
  assert.ok(html.includes(rule));
  assert.ok(!html.includes(":where(.mbon) main"), "the card has a look of its own while the box stands beside it");
  assert.ok(html.indexOf(rule) < html.indexOf("  body.focus.lowered main{box-shadow:none; border-color:var(--line)}"));
  assert.ok(html.indexOf("  body.focus.minifocus main{") < html.indexOf(rule), "after the settled rule, which it weighs the same as");
  assert.match(html, /\n  body\.focus\.lowered main\{box-shadow:none; border-color:var\(--line\)\}/, "the lowered card keeps today's rule: no shadow, its hairline edge, and no say over the fade");
  // each :has() and the compound it hangs off, read back over any brackets
  const sheet = code(html.slice(0, html.indexOf("</style>")));
  const anchors = [...sheet.matchAll(/:has\(/g)].map(m => {
    let i = m.index, depth = 0;
    for (; i > 0; i--){
      const ch = sheet[i - 1];
      if (ch === ")") depth++;
      else if (ch === "(") depth--;
      else if (!depth && /[\s{},>+~]/.test(ch)) break;
    }
    return sheet.slice(i, m.index);
  });
  assert.ok(anchors.length > 0);
  assert.deepEqual(anchors.filter(a => /^body\b/.test(a)), [], "a :has() on the body");
  // both ease over the card's own timing, and the shadow is all they change
  assert.match(card, /transition:box-shadow \.2s, opacity \.2s;/);
  // the box's rules are the response's piped out beside a long reply too (#pipebox)
  assert.match(html, /\n  :is\(#magicbox, #pipebox\)\{background:var\(--card\); border:var\(--edge\) solid transparent; border-radius:var\(--mb-round\);\s*box-shadow:var\(--sheet-box\); opacity:var\(--shade-unselected\); transition:box-shadow \.2s, opacity \.2s\}/);
  const style = html.slice(0, html.indexOf("</style>"));
  const rules = [...style.matchAll(/\n  ([^\n{]*\.held[^\n{]*)\{([^}]*)\}/g)];
  assert.deepEqual(rules.map(r => r[1].trim()), [":is(#magicbox, #pipebox).held", "#pipebox.held"],
    "the box's, and the shadow of the response piped out beside a long reply");
  assert.equal(rules[0][2].trim(), "box-shadow:var(--sheet-box); opacity:1", "the box held is whole, in its own shadow");
  assert.match(rules[1][2].trim(), /^box-shadow:[^;]*$/);
  assert.match(rule.slice(rule.indexOf("{") + 1, -1), /^opacity:var\(--shade-unselected\)$/, "the card keeps its own shadow, faded with it");
  // the mark follows the box's own classes, whatever changes them: on only
  // while the box is both on and held
  const mirror = html.match(/\nif \(MB\.el\) new MutationObserver\([\s\S]*?\);\n/)![0];
  const boxClasses = new Set<string>(), bodyClasses = new Set<string>();
  let seen: (() => void) | null = null, watched: MutationObserverInit | null = null;
  const toggle: (set: Set<string>) => (c: string, yes?: boolean) => unknown = set => (c, yes) => (yes ? set.add(c) : set.delete(c));
  vm.runInContext(mirror, vm.createContext({
    MB: { el: { classList: { contains: c => boxClasses.has(c) } } },
    document: { body: { classList: { toggle: toggle(bodyClasses) } } },
    MutationObserver: class { constructor(fn: () => void){ seen = fn; } observe(el: unknown, opts: MutationObserverInit){ watched = opts; } },
  } satisfies MagicBoxUnitSandbox));
  assert.equal(JSON.stringify(watched), JSON.stringify({ attributeFilter: ["class"] }), "the box's class and nothing else");
  const mark = (...on: string[]) => { boxClasses.clear(); on.forEach(c => boxClasses.add(c)); seen!(); return bodyClasses.has("mbheld"); };
  assert.equal(mark("on", "held"), true, "on and held");
  assert.equal(mark("on"), false, "on, not held");
  assert.equal(mark("held"), false, "held while off the page, as a new revision loads");
  assert.equal(mark("on", "held", "sinking"), false, "not held as it goes out: the card's dim lifts at once");
  assert.equal(mark(), false, "taken off");
  // the box stands in the page in its own shadow, whole when held and faded when not
  assert.match(html, /\n  :is\(#magicbox, #pipebox\)\.held\{box-shadow:var\(--sheet-box\); opacity:1\}/);
  // the lowered box has no shadow, and no rule of the lowered card or box touches the fade
  assert.match(html, /\n  body\.lowered :is\(#magicbox, #pipebox\)\.on\{box-shadow:none\}/);
  assert.ok(!/body\.lowered[^{\n]*\{[^}]*opacity/.test(html.slice(0, html.indexOf("</style>"))), "a lowered rule changes the fade");
  // the mark of a box beside the card: on, and not hidden for want of room, read off
  // the box's class and style whatever changes them
  const beside = html.match(/\nif \(MB\.el\) new MutationObserver\(\(\) => document\.body\.classList\.toggle\("mbon"[\s\S]*?\);\n/)![0];
  const boxStyle = { visibility: "" };
  let seenBeside: (() => void) | null = null, watchedBeside: MutationObserverInit | null = null;
  vm.runInContext(beside, vm.createContext({
    MB: { el: { classList: { contains: c => boxClasses.has(c) }, style: boxStyle } },
    document: { body: { classList: { toggle: toggle(bodyClasses) } } },
    MutationObserver: class { constructor(fn: () => void){ seenBeside = fn; } observe(el: unknown, opts: MutationObserverInit){ watchedBeside = opts; } },
  } satisfies MagicBoxUnitSandbox));
  assert.equal(JSON.stringify(watchedBeside), JSON.stringify({ attributeFilter: ["class", "style"] }), "the box's class and style and nothing else");
  const stands = (hidden: boolean, ...on: string[]) => { boxClasses.clear(); on.forEach(c => boxClasses.add(c)); boxStyle.visibility = hidden ? "hidden" : ""; seenBeside!(); return bodyClasses.has("mbon"); };
  assert.equal(stands(false, "on"), true, "on and shown");
  assert.equal(stands(false, "on", "held"), true, "on, shown and held");
  assert.equal(stands(true, "on"), false, "open but hidden for want of room: the card is as if it had none");
  assert.equal(stands(false), false, "off the page");
  // the box goes off the page settled, and put back first if it was expanded;
  // the agent's next revision keeps it held, and expanded
  assert.match(html, /function magicOff\(keep\)\{\s*if \(!MB\.el\) return;\s*if \(!keep\) magicSmall\(\);\s*MB\.el\.classList\.remove\("on", "held", "over"\);/);
  // and shown at once, unless it was still coming in or going out, or is new on the card
  assert.match(html, /const held = id === MB\.id && MB\.el\.classList\.contains\("held"\);\s*(?:\s*\/\/[^\n]*)*\s*if \(id === MB\.id\) magicBackIn\(\);\s*(?:\s*\/\/[^\n]*)*\s*const keep = [^\n]*\s*magicOff\(id === MB\.id\);\s*MB\.keep = keep;\s*MB\.el\.classList\.toggle\("held", held\);\s*MB\.arrive = fresh && !\(id === MB\.id && MB\.fade\);/);
});

// a selector's weight, for the plain ones these rules use: ids, then classes,
// then elements. an :is() of ids alone weighs as one of them
const weight: (sel: string) => number[] = sel => {
  const selector = sel.replace(/:is\((#[\w-]+)(?:, #[\w-]+)*\)/g, "$1");
  return [(selector.match(/#[\w-]+/g) || []).length, (selector.match(/\.[\w-]+/g) || []).length,
    (selector.replace(/[#.][\w-]+/g, "").match(/[a-z][\w-]*/g) || []).length];
};
const heavier = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

test("the Mac's box has the card's face, corner and shadow; the phone's has no box; a lowered card's box sits level, held or not", () => {
  const html = read("index.html"), phone = read("m.html"), style = code(html.slice(0, html.indexOf("</style>")));
  // the board's box: the card's white, corner and shadow, with no edge line (the card is a clean sheet, 20261202)
  // its rules, shared with the response piped out beside a long reply (#pipebox)
  const face = style.match(/\n  :is\(#magicbox, #pipebox\)\{background:var\(--card\); [^}]*\}/)![0];
  const card = html.slice(html.indexOf("  body.focus main{"), html.indexOf("}", html.indexOf("  body.focus main{")));
  assert.match(card, /border:var\(--edge\) solid transparent; background:#fff; border-radius:var\(--card-corner\);/);
  // the card's corner, which its buttons' seats wear too, is the card's own 12px
  assert.match(read("card-tokens.css"), /\n  --card-corner:var\(--card-round\);/);
  assert.match(face, /border:var\(--edge\) solid transparent; border-radius:var\(--mb-round\);/, "the card's own clear edge");
  assert.match(read("card-tokens.css"), /\.magicbox\{[^}]*--mb-round:var\(--card-round\);/, "the card's own corner");
  assert.match(read("card-tokens.css"), /--card-round:12px;/);
  assert.ok(!/outline/.test(face));
  // and that is the only border any of the board's box rules draws, clear
  const borders = style.match(/\n  (?::is\(#magicbox, #pipebox\)|#magicbox)[^{]*\{[^}]*\}/g)!.join("").match(/border(?!-radius)[\w-]*:[^;}]*/g);
  assert.deepEqual(borders, ["border:var(--edge) solid transparent"]);
  // the bar is the card's white, the cross's seat its white, with no line along its foot,
  // as the card bar has none (.topbar), and the sheet has none under it either
  assert.doesNotMatch(style.match(/\n  body\.focus \.box\.sel \.topbar\{[^}]*\}/)![0], /box-shadow/);
  assert.match(style, /\n  #magicbox \.mbbar\{background:var\(--card\)\}/);
  assert.doesNotMatch(style, /#magicbox \.mbbar::after/);
  assert.ok(!/#magicbox \.mbclose/.test(style), "the board leaves the cross's red circle to the sheet");
  // its words keep the card answer's inset off the sides, and --mb-lead under the bar
  assert.match(style, /\n  #magicbox \.mbtext\{padding:var\(--mb-lead\) var\(--mb-inset, 16px\) var\(--mb-inset, 16px\)\}/);
  // the lowered card's rule outweighs every rule that shades the box, held or not
  const level = style.match(/\n  (body\.lowered :is\(#magicbox, #pipebox\)\.on)\{box-shadow:none\}/);
  assert.ok(level, "no rule for a box beside a lowered card");
  const shading = [...style.matchAll(/\n  ((?:body\.lowered )?(?::is\(#magicbox, #pipebox\)|#magicbox)[^\n{ ]*)\{[^}]*box-shadow:[^}]*\}/g)].map(m => m[1]).filter(s => s !== level[1]);
  // the two, held or not, that it wears throughout as it comes and goes
  const both = ":is(#magicbox, #pipebox)";
  assert.deepEqual(shading, [both, both + ".held"], "the box's shadows");
  for (const s of shading) assert.ok(heavier(weight(level[1]), weight(s)) > 0, level[1] + " does not outweigh " + s);
  assert.ok(html.includes("  body.focus.lowered main{box-shadow:none; border-color:var(--line)}"));
  // and level, the box takes back the card's hairline edge as the card does, whole as it comes and goes
  // (the animation fades it with the rest); the piped response keeps its clear edge (#pipebox, #pipebox.rising)
  assert.match(style, /\n  body\.lowered #magicbox\.on\{border-color:var\(--line\)\}/, "a lowered card's box has no edge");
  // the shared sheet dresses no box: each page does its own
  const sheet = code(boxBlock());
  assert.ok(!/box-shadow|\.held/.test(sheet), "the shared sheet shades the box");
  assert.ok(!/\.magicbox\{[^}]*(background|border)/.test(sheet.replace(/\s+/g, " ")), "the shared sheet dresses the box");
  // the phone gives the same corner in its own units: the card's --card-corner, 12px times
  // --rest, which is calc(12 * var(--u)) since the page's --u is 1px times --rest
  assert.match(phone, /#mbface\{display:none;[^}]*--mb-round:calc\(12 \* var\(--u\)\)/);
  assert.match(phone, /\n  main\{[^}]*border-radius:var\(--card-corner\)/);
  assert.match(phone, /\n  #page, #projmenu\{\n    --u:calc\(1px \* var\(--rest\)\);[^}]*\n    --card-corner:calc\(var\(--card-round\) \* var\(--rest\)\);/);
  // the phone's box is dressed as the board's: the card's white face, edge line and
  // corners (in the phone's units, as its card is), and the box's own shadow, the one
  // the board's box wears held or not (--sheet-box), whole: the phone fades nothing
  // the page's own sheet is the last style: the curtain's comes first in the file
  const sty = code(phone.slice(phone.lastIndexOf("<style>"), phone.lastIndexOf("</style>")));
  const dress = sty.match(/\n  #mbface\{background:var\(--card\); ([^}]*)\}/);
  assert.ok(dress, "the phone's box has no face");
  assert.match(dress[1], /^border:var\(--edge\) solid transparent; border-radius:var\(--mb-round\);\s*box-shadow:var\(--sheet-box\)$/);
  // the board's box wears the same --sheet-box, held or not (the pick of 20261203)
  assert.match(style, /\n  :is\(#magicbox, #pipebox\)\{[^}]*box-shadow:var\(--sheet-box\); opacity:var\(--shade-unselected\)/, "the board's box does not wear the sheet's box shadow");
  assert.match(style, /\n  :is\(#magicbox, #pipebox\)\.held\{box-shadow:var\(--sheet-box\); opacity:1\}/, "the board's box held does not wear it");
  assert.equal(read("card-tokens.css").match(/\n  --sheet-box:([^;]*);/)![1].trim(), "0 0 0 1px rgba(0,0,0,.03), 0 0px 20px 0px rgba(0,0,0,.1)");
  assert.ok(!/shade-deeper|mbon|mbheld/.test(phone), "the phone raises the card or the box");
  assert.ok(!/outline/.test(dress[1]));
  // the only edge any phone rule draws on the box, and the white bar without its line
  const subjects: (selectors: string) => (string | undefined)[] = selectors => selectors.split(",").map(s => s.trim().split(/\s+/).pop());
  const own = [...sty.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(m => /box-shadow|border|background/.test(m[2]) && /^\s*(body\.lowered )?#mbface\s*$/.test(m[1]));
  assert.deepEqual(own.map(m => m[1].trim()), ["#mbface", "body.lowered #mbface"], "the phone dresses its box in these two rules");
  assert.ok((own[0][2].match(/border(?!-radius)[\w-]*:/g) || []).length === 1, "one edge");
  // its bar has no line, as the phone card bar has none
  assert.doesNotMatch(sty.match(/\n  \.topbar\{[^}]*\}/)![0], /box-shadow:inset/, "the phone card bar draws a line");
  assert.doesNotMatch(sty, /#mbface \.mbbar\{box-shadow/, "the box's bar draws a line");
  assert.doesNotMatch(sty, /#mbface \.mbbar::after/);
  // its words keep the card answer's inset off its sides, as the board's do. its bar
  // is at its foot, so the box is the board's turned over and its words are not: the
  // far edge's white (the air and the inset) is over them, the lead under them, and
  // the bar and the body each keep inside the round corners on their own side
  assert.match(sty, /\n  #mbface \.mbtext\{padding:var\(--mb-inset\) var\(--mb-inset\) var\(--mb-lead\)\}/);
  assert.match(sty, /\n  #mbface \.mbbody\{margin:var\(--mb-air\) 0 0; border-radius:calc\(var\(--mb-round\) - var\(--edge\)\) calc\(var\(--mb-round\) - var\(--edge\)\) 0 0\}/);
  assert.match(sty, /\n  #mbface \.mbbody:is\(\[data-kind="image"\], \.alone\)\{margin:0\}/, "a picture still fills its box to the edge, and one from the words shown alone");
  assert.match(sty, /\n  #mbface \.mbbar\{border-radius:0 0 calc\(var\(--mb-round\) - var\(--edge\)\) calc\(var\(--mb-round\) - var\(--edge\)\)\}/);
  // a lowered card's box sits level on the phone too, and outweighs the shadow it takes off
  assert.match(sty, /\n  body\.lowered #mbface\{box-shadow:none; border-color:var\(--line\)\}/);
  assert.ok(heavier(weight("body.lowered #mbface"), weight("#mbface")) > 0);
  assert.ok(sty.includes("  body.lowered main{box-shadow:none}"));
  // no line is drawn between the card and the box on the phone
  assert.ok(!/mbline/.test(phone), "the phone draws a line between its card and its box");
  assert.match(phone, /<section id="mbface" class="magicbox" aria-label="magic box">/);
});

test("clicking or focusing into the box holds it, and a page in it never takes the keys by itself", () => {
  const html = read("index.html");
  const last = 'addEventListener("blur", () => setTimeout(magicFocusCame));';
  const src = html.slice(html.indexOf("function magicHold("), html.indexOf(last) + last.length);
  const classes = new Set(["on"]), inBox = new Set(), on: Record<string, { fn: (e: object) => void; capture: boolean }[]> = {};
  const doc: { activeElement: unknown } = { activeElement: null };
  const node: (where: string) => MagicBoxUnitHoldNode = where => {
    const n: MagicBoxUnitHoldNode = { where, isConnected: true, focused: 0, closest: sel => (sel === "main" && where === "card" ? {} : null),
      focus() { this.focused++; doc.activeElement = this; }, blur() { doc.activeElement = null; } };
    if (where === "box") inBox.add(n);
    return n;
  };
  const el: MagicBoxUnitHoldBox = { contains: n => inBox.has(n),
    classList: { contains: c => classes.has(c), toggle: (c, yes) => (yes ? classes.add(c) : classes.delete(c)) } };
  let now = 100000;
  const MB: { el: MagicBoxUnitHoldBox; back?: unknown; over?: boolean } = { el };
  vm.runInContext(src, vm.createContext({ MB, document: doc, setTimeout: fn => fn(), Date: { now: () => now },
    addEventListener: (type, fn, capture) => { (on[type] = on[type] || []).push({ fn, capture }); } } satisfies MagicBoxUnitSandbox));
  const fire = (type: string, e: object) => { for (const l of on[type] || []) l.fn(e); };
  const held = () => classes.has("held");
  const [cover, frame, card, board] = [node("box"), node("box"), node("card"), node("board")];
  for (const type of ["pointerdown", "focusin", "pointerover", "pointermove", "keydown"])
    assert.ok(on[type].every(l => l.capture === true), type);
  // clicks and the focus moving
  fire("pointerdown", { target: cover }); assert.equal(held(), true, "a click in the box");
  fire("pointerdown", { target: card }); assert.equal(held(), false, "a click on the card");
  fire("pointerdown", { target: cover }); fire("pointerdown", { target: board });
  assert.equal(held(), false, "a click anywhere else");
  fire("focusin", { target: cover }); assert.equal(held(), true, "the focus moved into the box");
  fire("focusin", { target: card }); assert.equal(held(), false, "the focus moved into the card, to type");
  assert.equal(MB.back, card, "and the board knows where the person was");
  // the person types in the card, the pointer elsewhere: a page in the box takes
  // the keys, and they go straight back
  fire("pointermove", { target: board });
  assert.equal(MB.over, false);
  doc.activeElement = frame; fire("blur", {});
  assert.equal(doc.activeElement, card, "the keys are back in the card");
  assert.equal(card.focused, 1);
  assert.equal(held(), false, "and the box is not held for it");
  // the person's own click: the pointer lands on the frame's cover first
  fire("pointerover", { target: cover });
  assert.equal(MB.over, true);
  assert.ok(classes.has("over"), "the cover comes off");
  doc.activeElement = frame; fire("blur", {});
  assert.equal(doc.activeElement, frame, "the keys stay in the frame");
  assert.equal(held(), true);
  // a Tab into the frame is the person's too, for a second
  fire("pointerdown", { target: card }); fire("pointermove", { target: board });
  fire("keydown", { key: "Tab" });
  doc.activeElement = frame; fire("blur", {});
  assert.equal(held(), true, "a Tab");
  fire("pointerdown", { target: card });
  now += 2000;
  doc.activeElement = frame; fire("blur", {});
  assert.equal(doc.activeElement, card, "long after a Tab, the page's own doing");
  // nowhere to go back to: the frame lets go
  MB.back = null;
  doc.activeElement = frame; fire("blur", {});
  assert.equal(doc.activeElement, null);
  // a box that is not open is never held and never under the pointer
  classes.delete("on");
  fire("pointerdown", { target: cover }); assert.equal(held(), false);
  fire("pointerover", { target: cover }); assert.equal(MB.over, false);
  // every frame comes with its cover, which is gone while the pointer is over the box:
  // a site's, and each agent's page, shown or kept (magicView's keep)
  const logic = read("card-logic.js");
  assert.equal((logic.match(/view\.body\.append\(frame, h\("div", "mbcover"\)\);/g) || []).length, 1);
  assert.equal((logic.match(/const run = \{ frame, cover: h\("div", "mbcover"\),/g) || []).length, 1);
  assert.equal((logic.match(/view\.body\.append\(run\.frame, run\.cover\);/g) || []).length, 2);
  assert.match(boxSheet(), /\.magicbox \.mbcover\{position:absolute; inset:0\}/);
  assert.match(boxSheet(), /\.magicbox\.over \.mbcover\{display:none\}/);
});

test("an agent's page cannot focus anything until the person has just clicked or typed in it", () => {
  const { KEYS_GUARD, pageDoc } = api();
  const doc = pageDoc("<p>x</p>", "w");
  assert.ok(doc.indexOf(KEYS_GUARD) > 0 && doc.indexOf(KEYS_GUARD) < doc.indexOf("postMessage") &&
    doc.indexOf(KEYS_GUARD) < doc.indexOf("<p>x</p>"), "it runs before anything else in the page");
  const calls: string[] = [];
  const proto = () => ({ focus(this: { name: string }) { calls.push(this.name); } });
  const ctx: import("node:vm").Context = { navigator: { userActivation: { isActive: false } }, HTMLElement: { prototype: proto() },
    SVGElement: { prototype: proto() }, focus() { calls.push("window"); } };
  ctx.window = ctx;
  vm.runInContext(KEYS_GUARD, vm.createContext(ctx));
  const field = Object.create(ctx.HTMLElement.prototype);
  field.name = "field";
  const drawing = Object.create(ctx.SVGElement.prototype);
  drawing.name = "drawing";
  field.focus(); drawing.focus(); ctx.window.focus();
  assert.deepEqual(calls, [], "nothing taken while the person is elsewhere");
  ctx.navigator.userActivation.isActive = true;
  field.focus(); drawing.focus(); ctx.window.focus();
  assert.deepEqual(calls, ["field", "drawing", "window"], "taken right after the person's own click or key");
});

test("an agent's page clicked into cannot zoom the whole board: a pinch or command with = - 0 in it is stopped as on the board", () => {
  const { ZOOM_GUARD, pageDoc } = api();
  for (const doc of [pageDoc("<p>x</p>"), pageDoc("<p>x</p>", "w", true), pageDoc("<p>x</p>", "w", false, true)])
    assert.ok(doc.indexOf(ZOOM_GUARD) > 0 && doc.indexOf(ZOOM_GUARD) < doc.indexOf("<p>x</p>"), "it runs before anything the agent wrote");
  // the page on a Mac or a phone: its window's listeners, and an event fired at them
  const page: (platform: string) => MagicBoxUnitZoomPage = platform => {
    const on: MagicBoxUnitZoomPage["on"] = {};
    vm.runInContext(ZOOM_GUARD, vm.createContext({ navigator: { platform },
      addEventListener: (type, fn, opts) => { (on[type] = on[type] || []).push({ fn, opts }); } } satisfies MagicBoxUnitSandbox));
    const fire = (type: string, e = {}) => {
      const ev = { cancelable: true, defaultPrevented: false, stopped: false, ...e,
        preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
      for (const l of on[type] || []) l.fn(ev);
      assert.equal(ev.stopped, false, "the page's own listeners still hear it");
      return ev.defaultPrevented;
    };
    return { on, fire };
  };
  const mac = page("MacIntel");
  for (const type of ["wheel", "keydown", "gesturestart", "gesturechange"]) {
    const { opts } = mac.on[type][0];
    assert.ok(opts === true || (opts.capture && opts.passive === false), type + " is heard first and can be cancelled");
  }
  assert.equal(mac.fire("wheel", { ctrlKey: true }), true, "a pinch, as Chrome sends it, or control and the wheel");
  assert.equal(mac.fire("wheel", { ctrlKey: true, cancelable: false }), false, "one that cannot be cancelled is left alone");
  assert.equal(mac.fire("wheel", {}), false, "the wheel alone still scrolls the page");
  assert.equal(mac.fire("wheel", { metaKey: true }), false, "command and the wheel are left as the board leaves them");
  assert.equal(mac.fire("gesturestart"), true, "Safari's pinch");
  assert.equal(mac.fire("gesturechange"), true);
  // the keys read as the board's own page reads them (chromeShortcutBlocked)
  const html = read("index.html"), logic = read("card-logic.js");
  const start = html.indexOf("function chromeShortcutBlocked(e){");
  const board = vm.createContext({});
  vm.runInContext(logic.slice(logic.indexOf("function cardCommandKey(e){"), logic.indexOf("function cardCreateShortcut(e){")) +
    html.slice(start, html.indexOf("\n}\n", start) + 3), board);
  const keys = [["=", "Equal"], ["+", "Equal"], ["-", "Minus"], ["_", "Minus"], ["0", "Digit0"], ["Dead", "Equal"], ["à", "Digit0"], ["a", "KeyA"]];
  let stopped = 0;
  for (const [key, code] of keys) for (let held = 0; held < 32; held++) {
    const e = { key, code, metaKey: !!(held & 1), ctrlKey: !!(held & 2), altKey: !!(held & 4), shiftKey: !!(held & 8),
      isComposing: !!(held & 16), composedPath: () => [] };
    const zoom = key !== "a" && vm.runInContext("chromeShortcutBlocked", board)(e);
    assert.equal(mac.fire("keydown", e), zoom, JSON.stringify(e));
    if (zoom) stopped++;
  }
  assert.ok(stopped >= 6, "command with = + - 0, and shift with = and +");
  // the phone's page stops Safari's pinch and no key or wheel (m.html), so the page does the same
  const phone = page("iPhone");
  assert.equal(phone.fire("gesturestart"), true);
  assert.equal(phone.fire("gesturechange"), true);
  assert.ok(!phone.on.wheel && !phone.on.keydown);
});

test("an agent's page gets the sealing policy first, before anything it wrote", () => {
  const { pageDoc, PAGE_POLICY, PAGE_SANDBOX, SITE_SANDBOX } = api();
  const doc = pageDoc('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src *"><script>1</script>');
  assert.ok(doc.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`));
  assert.ok(doc.indexOf(PAGE_POLICY) < doc.indexOf("default-src *"), "the agent's own policy comes after, so it can only narrow");
  for (const part of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'",
    "img-src data: blob:", "script-src 'unsafe-inline'"])
    assert.ok(PAGE_POLICY.includes(part), part);
  assert.ok(!/https?:|\*/.test(PAGE_POLICY), "the policy names no place on the network");
  assert.equal(pageDoc(null), pageDoc(""));
  // with a word, the page says it is still itself once it has loaded, right
  // after the policy and before the agent's own page; the word cannot close
  // the script it stands in
  const said = pageDoc("<p>x</p>", "magic-</script>x");
  assert.ok(said.indexOf(PAGE_POLICY) < said.indexOf("postMessage") && said.indexOf("postMessage") < said.indexOf("<p>x</p>"));
  assert.match(said, /addEventListener\("load", \(\) => parent\.postMessage\("magic-\\u003c\/script>x", "\*"\)\)/);
  // scripts and nothing else: never the board's origin, no forms, popups or top navigation
  assert.equal(PAGE_SANDBOX, "allow-scripts");
  assert.equal(SITE_SANDBOX, "allow-scripts allow-same-origin allow-forms");
  for (const flag of ["allow-popups", "allow-top-navigation", "allow-modals"]) assert.ok(!SITE_SANDBOX.includes(flag), flag);
});

test("the shared view builds its frames from those lists, and a site's frame carries no logins", () => {
  const view = read("card-logic.js");
  assert.match(view, /frame\.setAttribute\("sandbox", MagicBox\.PAGE_SANDBOX\)/);
  assert.match(view, /frame\.srcdoc = MagicBox\.holderDoc\(MagicBox\.pageDoc\(html, run\.word, !!hooks\.sized, !!hooks\.tall, !!widget, \{ store: storeOf\(box\), links \}\)\)/);
  assert.match(view, /frame\.setAttribute\("credentialless", ""\)/);
  assert.match(view, /frame\.setAttribute\("sandbox", MagicBox\.SITE_SANDBOX\)/);
  // the page's frame, a site's, and the hidden copy the check draws a page in (magicCheck), each sealed and never sent a referrer
  assert.equal((view.match(/frame\.setAttribute\("referrerpolicy", "no-referrer"\)/g) || []).length, 3);
  const check = view.slice(view.indexOf("async function magicCheck("), view.indexOf("\n}\n", view.indexOf("async function magicCheck(")));
  assert.match(check, /frame\.setAttribute\("sandbox", MagicBox\.PAGE_SANDBOX\)/);
  assert.match(check, /frame\.inert = true;/);
  assert.match(check, /visibility: "hidden", pointerEvents: "none"/);
});

// the holder an agent's page stands in, run with stand-ins for its window: the
// page's frame it makes, the board above it and whatever else posts to it
function holderSide(page: string) {
  const { holderDoc } = api();
  const doc = holderDoc(page);
  const scripts = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const up: any[][] = [], down: any[][] = [], on: Record<string, (e?: object) => void> = {}, attrs: Record<string, string> = {}, appended: unknown[] = [];
  const inner = { postMessage: (...a: unknown[]) => down.push(a) };
  const frame: MagicBoxUnitHolderFrame = { contentWindow: null, srcdoc: "", setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (type, f) => { on["frame " + type] = f; } };
  const parent = { postMessage: (...a: unknown[]) => up.push(a) };
  const activation = { isActive: false };
  const ctx = vm.createContext({ parent, navigator: { userActivation: activation }, addEventListener: (type, f) => { on[type] = f; },
    document: { createElement: tag => (assert.equal(tag, "iframe"), frame),
      body: { append: f => { appended.push(f); frame.contentWindow = inner; } } } } satisfies MagicBoxUnitSandbox);
  for (const s of scripts) vm.runInContext(s, ctx);
  return { doc, scripts, up, down, on, attrs, appended, frame, inner, parent, activation };
}

test("an agent's page stands in a holder whose policy lets its frame be sent nowhere", () => {
  const { PAGE_POLICY, PAGE_SANDBOX } = api();
  // the page sending its own frame away is checked against the frame-src of
  // the document the frame stands in: the holder's, which is the page's own
  // policy, frame-src 'none' with it
  const page = 'x</script><script>top.hacked = 1</script> <!-- y';
  const h = holderSide(page);
  assert.ok(h.doc.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`));
  assert.ok(PAGE_POLICY.includes("frame-src 'none'"));
  assert.match(h.doc, /<meta name="referrer" content="no-referrer">/);
  // the page is the holder's frame's srcdoc, exactly as given, and nothing in
  // it can close the holder's script or add one of its own
  assert.equal(h.scripts.length, 1);
  assert.ok(h.doc.endsWith("</script>") && h.doc.indexOf("</script>") === h.doc.length - 9);
  assert.equal(h.frame.srcdoc, page);
  assert.deepEqual(h.appended, [h.frame]);
  // the page's frame is sealed as the holder is, scripts and nothing else
  assert.deepEqual({ ...h.attrs }, { sandbox: PAGE_SANDBOX, referrerpolicy: "no-referrer" });
  // the holder sizes the frame to itself, with nothing of its own to scroll
  assert.match(h.doc, /html,body\{margin:0;height:100%;overflow:hidden\}iframe\{display:block;border:0;width:100%;height:100%\}/);
});

test("the holder hands on what the page and the board post to each other, as it is, and says the page's loads itself", () => {
  const h = holderSide("<p>x</p>");
  const port = { id: "port" };
  // up from the page: words, anything else that can be posted, and its ports
  for (const data of ["w 120", { jsonrpc: "2.0", id: 1, method: "m" }, 7])
    h.on.message({ source: h.inner, data, ports: [] });
  h.on.message({ source: h.inner, data: "w", ports: [port] });
  assert.deepEqual(h.up.map(a => [a[0], a[1], [...a[2]]]),
    [["w 120", "*", []], [{ jsonrpc: "2.0", id: 1, method: "m" }, "*", []], [7, "*", []], ["w", "*", [port]]]);
  // true is the holder's alone: the page saying it is never handed on
  h.up.length = 0;
  h.on.message({ source: h.inner, data: true, ports: [] });
  assert.deepEqual(h.up, [] as unknown[][]);
  // down from the board, to the page alone
  h.on.message({ source: h.parent, data: "w to 40 1", ports: [] });
  assert.deepEqual(h.down.map(a => [a[0], a[1], [...a[2]]]), [["w to 40 1", "*", []]]);
  // and nothing from anyone else, either way
  h.on.message({ source: {}, data: "w to 0 2", ports: [] });
  assert.equal(h.up.length + h.down.length, 1);
  // each load of the page's frame is said to the board as true
  h.on["frame load"]();
  h.on["frame load"]();
  assert.deepEqual(h.up.map(a => a.slice(0, 2)), [[true, "*"], [true, "*"]]);
});

test("the holder hands on a page's ask to open a card only while its own frame has a fresh click, tap or key", () => {
  const h = holderSide("<p>x</p>");
  const ask = { jsonrpc: "2.0", id: "open1abcdefgh", method: "page/open", params: { title: "Beta card" } };
  // a click on the box's own controls gives the board's window activation, never the holder's
  h.on.message({ source: h.inner, data: ask, ports: [] });
  assert.deepEqual(h.up, [] as unknown[][], "no activation in the holder: the ask is not handed on");
  // every other message still goes up, as before
  h.on.message({ source: h.inner, data: { jsonrpc: "2.0", id: "copy1abcdefgh", method: "page/copy", params: { text: "x" } }, ports: [] });
  assert.equal(h.up.length, 1);
  // a click, tap or key in the page makes the holder active as well
  h.up.length = 0;
  h.activation.isActive = true;
  h.on.message({ source: h.inner, data: ask, ports: [] });
  assert.deepEqual(h.up.map(a => [a[0], a[1]]), [[ask, "*"]]);
  // a browser with no activation to read refuses it, never allows it
  const bare = holderSide("<p>y</p>");
  bare.activation.isActive = true;
  const ctx = vm.createContext({ parent: bare.parent, navigator: {}, addEventListener: (type: string, f: (e?: object) => void) => { bare.on[type] = f; },
    document: { createElement: () => bare.frame, body: { append: () => { bare.frame.contentWindow = bare.inner; } } } });
  vm.runInContext(bare.scripts[0], ctx);
  bare.up.length = 0;
  bare.on.message({ source: bare.inner, data: ask, ports: [] });
  assert.deepEqual(bare.up, [] as unknown[][]);
});

test("a title no card has yet is drawn in a page at the strength the board draws it in a reply", () => {
  const { pageDoc } = api();
  const doc = pageDoc("<p>[[Beta card]]</p>", "w", false, false, false, { links: { "Beta card": { now: "Beta card" } } });
  const css = fs.readFileSync(path.join(__dirname, "..", "card-tokens.css"), "utf8");
  const board = /--cardlink-wait:\s*color-mix\(in srgb,\s*var\(--cardlink\)\s*(\d+)%/i.exec(css);
  assert.ok(board, "the board's faint link colour is found");
  assert.ok(doc.includes("color-mix(in srgb,#5535CC " + board![1] + "%,transparent)"), "the page's faint colour is the board's " + board![1] + " percent");
  assert.ok(!doc.includes("#5535CC 72%"));
});

test("the board counts the page's loads as its holder says them, and puts back a page that loaded without its word", () => {
  const timers: (() => void)[] = [], frames: MagicBoxUnitLoadFrame[] = [];
  let onMessage: MagicBoxUnitOnMessage | null = null;
  const body = { style: { setProperty() {}, removeProperty() {} }, textContent: "", dataset: {}, append() {},
    addEventListener() {}, querySelector() { return null; } };
  const ctx = vm.createContext({
    MagicBox: api(), getComputedStyle: () => ({ getPropertyValue: () => "0" }), setTimeout: f => timers.push(f), Date,
    addEventListener: (type, f) => { if (type === "message") onMessage = f; },
    h: tag => { const f: MagicBoxUnitLoadFrame = { listens: [], setAttribute() {}, addEventListener(type) { this.listens.push(type); },
      clientWidth: 398, isConnected: true, contentWindow: { id: frames.length } }; if (tag === "iframe") frames.push(f); return f; },
  } satisfies MagicBoxUnitSandbox);
  vm.runInContext(read("card-logic.js").match(/function magicView\(el, hooks = \{\}\)\{[\s\S]*?\n  return view;\n\}/)![0] + ";this.magicView = magicView;", ctx);
  const view = ctx.magicView({ querySelector: s => s === ".mbbody" ? body : null, lastElementChild: null } satisfies MagicBoxUnitStandIn, { placed() {} });
  view.draw({ kind: "html", html: "<p>x</p>" });
  const first = view.page;
  assert.ok(first.frame.srcdoc.startsWith(api().holderDoc("")
    .slice(0, api().holderDoc("").indexOf("<body>"))), "the page is shown in its holder");
  assert.ok(!frames.some(f => f.listens.includes("load")), "the holder's own load is not the page's");
  // a load and its word: the page stays
  onMessage!({ source: first.frame.contentWindow, data: true });
  onMessage!({ source: first.frame.contentWindow, data: first.word });
  timers.splice(0).forEach(f => f());
  assert.equal(view.page, first);
  // true from any other window is nobody's load
  onMessage!({ source: {}, data: true });
  assert.equal(timers.length, 0);
  // a load the word does not follow: the page tried to send its frame away,
  // and a fresh frame with the page takes its place
  onMessage!({ source: first.frame.contentWindow, data: true });
  timers.splice(0).forEach(f => f());
  assert.notEqual(view.page, first);
  assert.equal(view.page.tries, 1);
  assert.equal(frames.length, 2);
  // and a page that keeps trying is taken down after three tries
  for (let i = 0; i < 3; i++){
    onMessage!({ source: view.page.frame.contentWindow, data: true });
    timers.splice(0).forEach(f => f());
  }
  assert.equal(view.page, null);
});

// the shared view with hooks.keep, against stand-ins for the page: a body that
// holds its children in order, and frames and covers that can be hidden and
// taken out. made: the frames made, in order; posted: what each frame was told;
// doc: the board's document, whose activeElement a frame lets go of as it blurs
function keptView(hooks: object) {
  const timers: (() => void)[] = [], made: MagicBoxUnitKeptNode[] = [], posted: [MagicBoxUnitKeptNode, any][] = [];
  const doc: { body: { tag: string }; activeElement: unknown } = { body: { tag: "body" }, activeElement: null };
  doc.activeElement = doc.body;
  let onMessage: MagicBoxUnitOnMessage | null = null;
  const body: MagicBoxUnitKeptBody = { style: { setProperty() {}, removeProperty() {} }, dataset: {}, childNodes: [],
    set textContent(v: string) { this.childNodes = []; }, append(...n) { for (const x of n) { x.parent = this; this.childNodes.push(x); } },
    appendChild(n) { this.append(n); }, addEventListener() {}, querySelector() { return null; },
    classList: { remove() {}, add() {} } };
  const node = (tag: string, cls?: string) => {
    const n: MagicBoxUnitKeptNode = { tag, className: cls, style: {}, listens: [], setAttribute() {}, addEventListener() {}, clientWidth: 398,
      get isConnected() { return body.childNodes.includes(n); },
      remove() { body.childNodes = body.childNodes.filter(x => x !== n); } };
    if (tag === "iframe") {
      n.contentWindow = { id: made.length, postMessage: m => posted.push([n, m]) };
      n.blur = () => { n.blurs = (n.blurs || 0) + 1; if (doc.activeElement === n) doc.activeElement = doc.body; };
      made.push(n);
    }
    return n;
  };
  const ctx = vm.createContext({ MagicBox: api(), getComputedStyle: () => ({ getPropertyValue: () => "0" }), document: doc,
    setTimeout: f => timers.push(f), Date, navigator: {}, fetch: () => new Promise(() => {}),
    addEventListener: (type, f) => { if (type === "message") onMessage = f; }, h: node } satisfies MagicBoxUnitSandbox);
  vm.runInContext(read("card-logic.js").match(/function magicView\(el, hooks = \{\}\)\{[\s\S]*?\n  return view;\n\}/)![0] + ";this.magicView = magicView;", ctx);
  const view: MagicBoxUnitKeptView = ctx.magicView({ querySelector: s => s === ".mbbody" ? body : null, lastElementChild: null } satisfies MagicBoxUnitStandIn, { placed() {}, ...hooks });
  // a page loading and saying its word, as its holder and the page tell the board
  const load: (run: MagicBoxUnitKeptRun) => void = run => { onMessage!({ source: run.frame.contentWindow, data: true }); onMessage!({ source: run.frame.contentWindow, data: run.word }); };
  const shown = () => body.childNodes.filter(n => n.tag === "iframe" && n.style.display !== "none");
  return { view, body, made, posted, timers, load, shown, doc, send: (run: MagicBoxUnitKeptRun, data: unknown) => onMessage!({ source: run.frame.contentWindow, data }) };
}

test("an agent's page left is kept loaded and hidden, and its card shows it again with no new frame", () => {
  const k = keptView({ keep: 2, sized: true, heard: () => { throw new Error("a kept page's height was taken"); } });
  const a = { box: "m1", rev: 3, kind: "html", html: "<p>a</p>" };
  k.view.draw(a);
  const first = k.view.page;
  k.load(first);
  // words on the next card: the page stays in the body, hidden, out of every
  // .mbframe and .mbcover rule, and is not the box's page
  k.view.draw({ box: "m2", rev: 1, kind: "text", text: "words" });
  assert.equal(k.view.page, null);
  assert.ok(k.body.childNodes.includes(first.frame) && k.body.childNodes.includes(first.cover));
  assert.deepEqual([first.frame.className, first.frame.style.display, first.cover.className], ["mbkept", "none", "mbkept"]);
  assert.deepEqual(Array.from(k.view.kept(), r => [r.key, r.said]), [["m1:3", true]]);
  // hidden, it has no keys and no height the box could take
  k.send(first, first.word + " 480");
  k.send(first, first.word + " back");
  // back on its card: the same page, shown, and no frame made for it
  k.view.draw(a);
  assert.equal(k.view.page, first);
  assert.equal(k.made.length, 1);
  assert.deepEqual([first.frame.className, first.frame.style.display, first.cover.className], ["mbframe", "", "mbcover"]);
  assert.deepEqual(k.shown(), [first.frame]);
  assert.equal(k.view.kept().length, 0);
});

test("pages are made ahead hidden, kept up to hooks.keep, and let go with their box", () => {
  const k = keptView({ keep: 2 });
  const box = (id: string, rev: number) => ({ box: id, rev, kind: "html", html: "<p>" + id + "</p>" });
  assert.equal(k.view.prepare(box("m1", 1)), true);
  assert.equal(k.view.prepare(box("m1", 1)), false, "made twice");
  assert.equal(k.view.prepare({ box: "m9", rev: 1, kind: "markdown", text: "x" }), false, "only an agent's page");
  assert.equal(k.view.prepare(box("m2", 1)), true);
  assert.deepEqual(k.shown(), [], "a page made ahead is never shown");
  // full: a page wanted keeps its place, one that is not makes room
  assert.equal(k.view.prepare(box("m3", 1), new Set(["m1:1", "m2:1"])), false);
  assert.equal(k.view.prepare(box("m3", 1), new Set(["m2:1", "m3:1"])), true);
  assert.deepEqual(Array.from(k.view.kept(), r => r.key), ["m2:1", "m3:1"]);
  // showing one made ahead makes no frame
  k.view.draw(box("m3", 1));
  assert.equal(k.made.length, 3);
  assert.deepEqual(k.shown(), [k.view.page.frame]);
  // the card's box filled again: the next revision is made afresh and the last let go
  k.view.draw(box("m2", 2));
  assert.equal(k.made.length, 4);
  assert.deepEqual(Array.from(k.view.kept(), r => r.key), ["m3:1"]);
  // a box closed or its card done: let go
  k.view.keepOnly(new Set(["m2:2"]));
  assert.equal(k.view.kept().length, 0);
  assert.deepEqual(k.body.childNodes.filter(n => n.tag === "iframe"), [k.view.page.frame]);
  // a kept page that loads without its word (sent its frame away) is let go,
  // where the page shown is put back
  k.view.prepare(box("m5", 1));
  const run = k.view.kept()[0];
  assert.equal(run.key, "m5:1");
  const frame = k.made[k.made.length - 1];
  k.send({ frame }, true);
  k.timers.splice(0).forEach(f => f());
  assert.equal(k.view.kept().length, 0);
  assert.ok(!k.body.childNodes.includes(frame));
});

test("an agent's page drawn held makes no frame until it is loaded, and is on its way until it says its word", () => {
  let heard = 0;
  const k = keptView({ keep: 3, keepLoaded: true, loaded: () => { heard++; } });
  const a = { box: "m1", rev: 1, kind: "html", html: "<p>a</p>" };
  k.view.draw(a, null, true);
  assert.deepEqual([k.made.length, k.view.page, k.view.loading()], [0, null, true], "a held page was made at once");
  assert.equal(k.view.load(), true);
  assert.equal(k.made.length, 1);
  assert.equal(k.view.loading(), true, "a page made and not yet loaded is still on its way");
  assert.equal(k.view.load(), false, "a page was made twice");
  k.load(k.view.page);
  assert.deepEqual([heard, k.view.loading()], [1, false], "the page shown said its word and the box was not told");
  // a box whose body has not come yet is held the same, and nothing makes it
  k.view.draw({ box: "m2", rev: 1, kind: "html" }, null, true);
  assert.deepEqual([k.view.loading(), k.view.load(), k.made.length], [true, false, 1]);
  assert.deepEqual(Array.from(k.view.kept(), r => r.key), ["m1:1"], "a loaded page is kept as its card goes");
  // its card left before it was made: nothing is made and nothing is kept
  k.view.draw({ box: "m3", rev: 1, kind: "text", text: "words" });
  assert.deepEqual([k.made.length, k.view.loading()], [1, false]);
  // a page left while it loads goes with its card, its frame out of the page
  k.view.draw({ box: "m4", rev: 1, kind: "html", html: "<p>b</p>" }, null, true);
  k.view.load();
  const loading = k.view.page;
  k.view.draw({ box: "m3", rev: 1, kind: "text", text: "words" });
  assert.deepEqual(Array.from(k.view.kept(), r => r.key), ["m1:1"], "a page still loading was kept");
  assert.ok(!k.body.childNodes.includes(loading.frame), "a page still loading stayed on the page");
  // a kept page comes back at once, held or not: no frame made, and not on its way
  k.view.draw({ box: "m1", rev: 1, kind: "html" }, null, true);
  assert.equal(k.made.length, 2);
  assert.equal(k.view.page.key, "m1:1");
  assert.equal(k.view.loading(), false);
});

test("the Mac's box is as it was: a page drawn is made at once, and one still loading is kept", () => {
  const k = keptView({ keep: 2 });
  k.view.draw({ box: "m1", rev: 1, kind: "html", html: "<p>a</p>" });
  assert.equal(k.made.length, 1, "a page drawn waited to be made");
  k.view.draw({ box: "m2", rev: 1, kind: "text", text: "words" });
  assert.deepEqual(Array.from(k.view.kept(), r => [r.key, r.said]), [["m1:1", false]]);
  // the Mac's own call, as index.html makes it, passes no hold: but for the one box drawn before its text is
  // in, which holds no page to make and shows the loading ring (magicLoad)
  assert.deepEqual(read("index.html").match(/\.view!?\.draw\([^)]*,\s*true\)/g),
    ['.view.draw({ kind: "html", box: id, rev, widget: magic.widget }, null, true)']);
  assert.doesNotMatch(read("index.html"), /keepLoaded/);
});

test("with no keep the view keeps nothing, as before", () => {
  const k = keptView({});
  k.view.draw({ box: "m1", rev: 1, kind: "html", html: "<p>a</p>" });
  k.load(k.view.page);
  k.view.clear();
  assert.deepEqual(k.body.childNodes, []);
  assert.equal(k.view.prepare({ box: "m1", rev: 1, kind: "html", html: "x" }), false);
});

test("a kept widget page is answered its record and keeps its memory, but sends nothing", () => {
  const k = keptView({ keep: 2, atBox: () => true });
  k.view.prepare({ box: "m1", rev: 1, kind: "html", html: "<p>w</p>", widget: "demo" });
  const frame = k.made[0];
  const run = { frame };
  k.send(run, true);
  // its word, read off the srcdoc the page was given
  const word = JSON.parse(frame.srcdoc!.match(/postMessage\((\\?"magic-[a-z0-9]+\\?")/)![1].replace(/\\"/g, '"'));
  k.send(run, word);
  k.send(run, { jsonrpc: "2.0", id: "w1abcdefgh", method: "widget/send", params: { text: "hi", about: "t1" } });
  assert.deepEqual(k.posted.filter(([, m]) => typeof m === "object").map(([, m]) => m.error && m.error.code), [-32001], "a kept page sent");
});

// a page's word, read off the srcdoc it was given
const wordOf: (frame: MagicBoxUnitKeptNode) => string = frame => JSON.parse(frame.srcdoc!.match(/postMessage\((\\?"magic-[a-z0-9]+\\?")/)![1].replace(/\\"/g, '"'));

test("a page hidden while it has the keys lets go of them, whichever way its card goes", () => {
  const k = keptView({ keep: 2 });
  const a = { box: "m1", rev: 1, kind: "html", html: "<textarea></textarea>" };
  // every way the box goes reaches the view as its clear (the box off: closed
  // by the agent or the cross, the card done, another project, an expanded
  // box put back first) or as the next card's draw (words, another page)
  const ways = { "the box off": () => k.view.clear(), "words on the next card": () => k.view.draw({ box: "m2", rev: 1, kind: "text", text: "w" }),
    "a page on the next card": () => k.view.draw({ box: "m3", rev: 1, kind: "html", html: "<p>b</p>" }) };
  for (const [way, leave] of Object.entries(ways)) {
    k.view.draw(a);
    const run = k.view.page;
    k.load(run);
    k.doc.activeElement = run.frame;   // the person typing in it
    leave();
    assert.equal(run.frame.style.display, "none", way);
    assert.equal(k.doc.activeElement, k.doc.body, way + ": the keys are the board's again");
    assert.ok(k.view.kept().some(r => r.key === "m1:1"), way + ": and the page is still kept");
  }
  // a page hidden without the keys leaves them where they are, and a page made
  // ahead never has them
  const field = { tag: "textarea" };
  k.view.draw(a);
  const run = k.view.page;
  k.doc.activeElement = field;
  const blurs = run.frame.blurs;
  k.view.clear();
  assert.equal(k.doc.activeElement, field);
  assert.equal(run.frame.blurs, blurs);
  k.view.prepare({ box: "m4", rev: 1, kind: "html", html: "<p>c</p>" });
  assert.equal(k.made[k.made.length - 1].blurs, undefined);
});

test("every way the box goes on the Mac and the phone passes through the view's clear, where a page is hidden", () => {
  const html = read("index.html"), m = read("m.html"), logic = read("card-logic.js");
  // the Mac: the box off (another card or project, the card done) and its sink
  // (closed by the agent or the cross), which ends in it; expanded, it is put back first
  assert.match(html, /function magicOff\(keep\)\{\n  if \(!MB\.el\) return;\n  if \(!keep\) magicSmall\(\);[\s\S]*?\n  MB\.view\.clear\(\);\n\}/);
  assert.match(html, /function magicSink\(\)\{\n  if \(!MB\.el \|\| MB\.sinking\) return;[\s\S]*?magicOff\(\);\n  \};\n\}/);
  // the phone: the box off, and another card's box drawn, each put back first
  assert.match(m, /function phoneMagicOff\(fade\)\{[\s\S]*?\n    phoneMagicSmall\(\);[\s\S]*?\n    PB\.view\.clear\(\);/);
  assert.match(m, /if \(PB\.id !== id\)\{ phoneMagicSmall\(\); PB\.view\.clear\(\);/);
  // the view hides a page in one place, and nothing else takes a frame out of sight
  assert.equal((logic.match(/"mbkept"/g) || []).length, 1);
  assert.match(logic, /const hide = \(run, on\) => \{\n    if \(on && document\.activeElement === run\.frame\)\{ run\.frame\.blur\(\); boardKeys\(\); \}/);
});

test("a kept page is told to go quiet as it is hidden and to carry on as it is shown; one with frames of its own goes", () => {
  const k = keptView({ keep: 3 });
  const said: (run: MagicBoxUnitKeptRun) => string[] = run => k.posted.filter(([f, m]) => f === run.frame && typeof m === "string").map(([, m]) => m.slice(run.word!.length + 1));
  const a = { box: "m1", rev: 1, kind: "html", html: "<p>a</p>" };
  k.view.draw(a);
  const run = k.view.page;
  k.load(run);
  assert.deepEqual(said(run), [], "the page shown is never hushed");
  k.view.clear();
  assert.deepEqual(said(run), ["hush"]);
  k.view.draw(a);
  assert.deepEqual(said(run), ["hush", "sound"]);
  // a page made ahead is told once it has loaded, the first it can hear it
  k.view.prepare({ box: "m2", rev: 1, kind: "html", html: "<p>b</p>" });
  const ahead: MagicBoxUnitKeptRun = { frame: k.made[k.made.length - 1] };
  ahead.word = wordOf(ahead.frame);
  const before = said(ahead).length;
  k.load(ahead);
  assert.deepEqual(said(ahead).slice(before), ["hush"]);
  // a page that has made frames of its own, which its hush cannot reach, goes
  // with its card as every page did before
  k.view.draw({ box: "m3", rev: 1, kind: "html", html: "<p>c</p>" });
  const deep = k.view.page;
  k.load(deep);
  deep.frame.contentWindow[0] = { length: 1 };
  k.view.clear();
  assert.ok(!k.body.childNodes.includes(deep.frame));
  assert.ok(!k.view.kept().some(r => r.key === "m3:1"));
  assert.deepEqual(Array.from(k.view.kept(), r => r.key).sort(), ["m1:1", "m2:1"]);
});

// the page's hush (MagicBox.PAGE_HUSH) run in a realm of stand-ins, as it
// stands in a page ahead of the agent's script: Web Audio nodes joined in a
// graph that ends at each context's own output, gains whose level is the last
// one set, and a clock every context shares (now); clips that play and pause,
// with their muted on their kind as a browser's, firing play, in the document,
// on the window; and speech. The board's words come from the page's parent.
// loud(node): how loud a sound from that node reaches the speakers, the gains
// on its way multiplied, the loudest way if it goes more than one
function hushRealm() {
  const win: Record<string, ((e: object) => void)[]> = { play: [], message: [] }, parent = {}, clock = { now: 0 };
  class AudioNode {
    declare context: BaseAudioContext;
    declare to: Set<AudioNode>;
    declare gain?: Param;
    constructor(context: BaseAudioContext) { this.context = context; this.to = new Set(); }
    connect(t: AudioNode) { if (t.context !== this.context) throw new Error("another context's node"); this.to.add(t); return t; }
    disconnect(t?: AudioNode) { if (t === undefined) return this.to.clear(); if (!this.to.delete(t)) throw new Error("not joined to it"); }
  }
  class AudioDestinationNode extends AudioNode {}
  class Param {
    declare value: number;
    declare set: number[][];
    constructor(v: number) { this.value = v; this.set = []; }
    cancelScheduledValues() {}
    setTargetAtTime(v: number, t: number) { this.set.push([v, t]); }
    get level() { return this.set.length ? this.set[this.set.length - 1][0] : this.value; }
  }
  class GainNode extends AudioNode { constructor(c: BaseAudioContext) { super(c); this.gain = new Param(1); } }
  class BaseAudioContext {
    declare state: string;
    declare destination: AudioDestinationNode;
    declare resumes: number;
    constructor() { this.state = "running"; this.destination = new AudioDestinationNode(this); this.resumes = 0; }
    get currentTime() { return clock.now; }
    createGain() { return new GainNode(this); }
    createOscillator() { return new AudioNode(this); }
    suspend() { this.state = "suspended"; return Promise.resolve(); }
    resume() { this.resumes++; this.state = "running"; return Promise.resolve(); }
    close() { this.state = "closed"; return Promise.resolve(); }
  }
  class AudioContext extends BaseAudioContext {}
  class OfflineAudioContext extends BaseAudioContext {}
  class HTMLMediaElement {
    declare paused: boolean;
    declare isConnected: boolean;
    declare real: boolean;
    declare plays: number;
    constructor(inDoc: boolean) { this.paused = true; this.isConnected = !!inDoc; this.real = false; this.plays = 0; }
    get muted() { return this.real; }
    set muted(v: boolean) { this.real = !!v; }
    play() { this.plays++; if (this.paused) { this.paused = false; this.fire(); } return Promise.resolve(); }
    pause() { this.paused = true; }
    // a play event, from play() or the browser's own autoplay
    fire() { if (this.isConnected) for (const f of win.play) f({ target: this }); }
  }
  class SpeechSynthesis {
    declare speaking: boolean;
    declare pending: boolean;
    declare heard: unknown[];
    declare cancels: number;
    constructor() { this.speaking = false; this.pending = false; this.heard = []; this.cancels = 0; }
    speak(u: unknown) { this.heard.push(u); this.speaking = true; }
    cancel() { this.speaking = false; this.cancels++; }
  }
  const media: HTMLMediaElement[] = [];
  const realm: import("node:vm").Context = { AudioNode, AudioDestinationNode, GainNode, BaseAudioContext, AudioContext, webkitAudioContext: AudioContext, OfflineAudioContext,
    HTMLMediaElement, Element: class {}, SpeechSynthesis, speechSynthesis: new SpeechSynthesis(), parent,
    document: { querySelectorAll: () => media.filter(x => x.isConnected) },
    addEventListener: (t: string, f: (e: object) => void) => { if (win[t]) win[t].push(f); } };
  realm.window = realm;
  const ctx = vm.createContext(realm);
  vm.runInContext("(() => { const W = \"w\"; " + api().PAGE_HUSH + " })()", ctx);
  const loud: (node: AudioNode) => number = node => {
    if (node instanceof AudioDestinationNode) return 1;
    const by = node instanceof GainNode ? node.gain!.level : 1;
    return Math.max(0, ...[...node.to].map(t => by * loud(t)));
  };
  return { ctx, clock, loud, synth: realm.speechSynthesis,
    clip: inDoc => { const c = new HTMLMediaElement(inDoc); media.push(c); return c; },
    tell: (data: unknown, source = parent) => { for (const f of win.message) f({ source, data }); } } satisfies { clip: (inDoc: boolean) => unknown; [part: string]: unknown };
}

test("a hushed page is muted and runs on: nothing it starts while hidden comes late, and what still sounds is heard as it is shown", async () => {
  const r = hushRealm(), { ctx, loud } = r;
  // what the page has going as the person leaves its card: a tone through a
  // gain of its own, two clips, and words
  const a = new ctx.AudioContext(), tone = a.createOscillator(), soft = a.createGain();
  soft.gain.value = 0.5;
  assert.equal(tone.connect(soft).connect(a.destination), a.destination, "joined as before, the context's own output given back");
  assert.equal(loud(tone), 0.5);
  const c1 = r.clip(true), c2 = r.clip(false);
  c1.play(); c2.play();
  r.synth.speak("words under way");
  // hushed: nothing is heard, and nothing is stopped
  r.tell("w hush");
  assert.equal(loud(tone), 0, "the tone is not heard");
  assert.equal(a.state, "running", "and its context, its clock with it, runs on");
  assert.deepEqual([c1.paused, c2.paused, c1.real, c2.real], [false, false, true, true], "the clips play on, muted");
  assert.deepEqual([c1.muted, c2.muted], [false, false], "the page reads its own muted");
  assert.equal(r.synth.cancels, 1, "speech under way cut off");
  // a timer of the page's meanwhile: a beep on the running context, a new
  // context, a resume, a clip it plays, one the browser starts by itself, and words
  r.clock.now = 4;
  const beep = a.createOscillator();
  beep.connect(a.destination);
  const d = new ctx.AudioContext(), dTone = d.createOscillator();
  dTone.connect(d.destination);
  await a.resume();
  const c3 = r.clip(false), c4 = r.clip(true);
  await c3.play();
  c4.paused = false; c4.fire();
  r.synth.speak("said while hidden");
  assert.deepEqual([loud(beep), loud(dTone), a.currentTime, d.state, a.resumes], [0, 0, 4, "running", 1], "each runs at once, unheard, on the page's own clock");
  assert.deepEqual([c3.paused, c3.real, c3.plays, c4.real], [false, true, 1, true], "a clip played meanwhile plays at once, muted");
  assert.deepEqual(r.synth.heard, ["words under way"], "words said meanwhile are not said");
  // the page muting a clip meanwhile is kept as its own
  c1.muted = true;
  assert.deepEqual([c1.muted, c1.real], [true, true]);
  // words not from its parent, or with another word, change nothing
  r.tell("w sound", {});
  r.tell("x sound");
  assert.equal(loud(tone), 0);
  // shown again: heard as it is now, and nothing held back is played
  r.clock.now = 6;
  r.tell("w sound");
  assert.deepEqual([loud(tone), loud(beep), loud(dTone)], [0.5, 1, 1], "what is still sounding is heard");
  assert.deepEqual([c1.real, c2.real, c3.real, c4.real], [true, false, false, false], "each clip as the page has it");
  assert.deepEqual([c1.plays, c2.plays, c3.plays, a.resumes], [1, 1, 1, 1], "nothing was played or resumed for the page");
  assert.deepEqual(r.synth.heard, ["words under way"], "and the words said meanwhile never are");
  r.synth.speak("said when shown");
  assert.deepEqual(r.synth.heard, ["words under way", "said when shown"]);
  // a page shown plays at once, as any page does
  const c5 = r.clip(true);
  c5.play();
  assert.deepEqual([c5.paused, c5.real], [false, false]);
});

test("a hushed page's own output takes its sounds off it and back as it would, and an offline context is its own", () => {
  const r = hushRealm(), { ctx, loud } = r;
  const a = new ctx.AudioContext(), tone = a.createOscillator();
  tone.connect(a.destination);
  r.tell("w hush");
  tone.disconnect(a.destination);
  tone.connect(a.destination);
  assert.equal(loud(tone), 0);
  r.tell("w sound");
  assert.equal(loud(tone), 1);
  tone.disconnect();
  assert.equal(loud(tone), 0, "taken off everything");
  assert.throws(() => tone.disconnect(a.destination), /not joined/, "taken off its output when it is not on it");
  assert.throws(() => tone.connect(new ctx.AudioContext().destination), /another context/);
  // a page rendering sound to a file, never to the speakers, renders it as it is
  const off = new ctx.OfflineAudioContext(), drawn = off.createOscillator();
  drawn.connect(off.destination);
  assert.ok(drawn.to.has(off.destination));
  r.tell("w hush");
  assert.equal(loud(drawn), 1);
});


test("every page the board makes carries the hush, the Mac's, the phone's and a widget's, and says whether audio or video in it plays", () => {
  const { pageDoc, PAGE_HUSH, PAGE_PLAYING } = api();
  assert.equal(typeof PAGE_PLAYING, "string");
  assert.match(PAGE_PLAYING, /parent\.postMessage\(W \+ ' playing ' \+ n, '\*'\)/);
  for (const doc of [pageDoc("<p>x</p>", "w", true), pageDoc("<p>x</p>", "w", false, true), pageDoc("<p>x</p>", "w", false, false, true)]) {
    const at = doc.indexOf(PAGE_HUSH);
    assert.ok(at > 0 && at < doc.indexOf("<p>x</p>"), "ahead of the agent's own page");
    const says = doc.indexOf(PAGE_PLAYING);
    assert.ok(says > at && says < doc.indexOf("<p>x</p>"), "the page says what plays, after the hush and ahead of the agent's own page");
  }
  assert.ok(!pageDoc("<p>x</p>").includes(PAGE_PLAYING), "a page with no word has no one to say it to");
});

// the page's word of what plays (MagicBox.PAGE_PLAYING) run in a realm of stand-ins, as it stands
// in a page ahead of the agent's script: clips that play and pause with the state a browser keeps
// (paused, ended, muted, volume, whether they are in the page), the window's listeners (the media
// events in capture, and the board's words), a shadow root's, a timer a test runs (tick), and the
// words the page posts to its parent
function playingRealm() {
  const listeners: { type: string; fn: (e: object) => void; capture: boolean }[] = [];
  const said: string[] = [], parent = { postMessage: (m: string) => said.push(m) };
  const timers = new Map<number, () => void>();
  let timerId = 0;
  class HTMLMediaElement {
    declare paused: boolean;
    declare ended: boolean;
    declare error: object | null;
    declare muted: boolean;
    declare volume: number;
    declare isConnected: boolean;
    // the listeners put on the clip itself, and its play(), which the word wraps
    declare own: { type: string; fn: (e: object) => void }[];
    constructor() { this.paused = true; this.ended = false; this.error = null; this.muted = false; this.volume = 1; this.isConnected = true; this.own = []; }
    addEventListener(type: string, fn: (e: object) => void) { this.own.push({ type, fn }); }
    play() { this.paused = false; this.ended = false; return Promise.resolve(); }
  }
  class Element {
    attachShadow(init: object) { return { init, listeners: [] as { type: string; fn: (e: object) => void }[],
      addEventListener(type: string, fn: (e: object) => void) { this.listeners.push({ type, fn }); } }; }
  }
  const realm: import("node:vm").Context = { HTMLMediaElement, Element, parent,
    addEventListener: (type: string, fn: (e: object) => void, capture: boolean) => listeners.push({ type, fn, capture }),
    setInterval: (fn: () => void) => { timers.set(++timerId, fn); return timerId; }, clearInterval: (id: number) => { timers.delete(id); } };
  realm.window = realm;
  vm.runInContext("(() => { const W = \"w\"; " + api().PAGE_PLAYING + " })()", vm.createContext(realm));
  const fire = (type: string, target: object) => { for (const l of [...listeners]) if (l.type === type) l.fn({ target }); };
  const hear = (data: unknown, source: unknown = parent) => { for (const l of [...listeners]) if (l.type === "message") l.fn({ source, data }); };
  // an event at a clip as a browser sends it: to the clip's own listeners, and through the page only
  // for a clip in it
  const at = (type: string, c: InstanceType<typeof HTMLMediaElement>) => {
    for (const l of [...c.own]) if (l.type === type) l.fn({ target: c });
    if (c.isConnected) fire(type, c);
  };
  return { said, listeners, timers, fire, hear, at, Element,
    clip: () => new HTMLMediaElement(),
    play: (c: InstanceType<typeof HTMLMediaElement>) => { c.paused = false; c.ended = false; fire("play", c); },
    pause: (c: InstanceType<typeof HTMLMediaElement>) => { c.paused = true; fire("pause", c); },
    end: (c: InstanceType<typeof HTMLMediaElement>) => { c.paused = true; c.ended = true; fire("pause", c); fire("ended", c); },
    tick: () => { for (const fn of [...timers.values()]) fn(); } };
}

test("a page says whether audio or video in it is playing and heard, each time that changes, never twice the same", () => {
  const r = playingRealm();
  assert.ok(["play", "pause", "ended", "volumechange"].every(t => r.listeners.some(l => l.type === t && l.capture)), "media events do not bubble: heard in capture on the window");
  assert.deepEqual(r.said, [], "a page with nothing playing says nothing");
  const a = r.clip(), b = r.clip();
  r.play(a);
  r.play(b);
  assert.deepEqual(r.said, ["w playing 1"], "the second clip changes nothing");
  r.pause(a);
  assert.deepEqual(r.said, ["w playing 1"], "one is still playing");
  r.end(b);
  assert.deepEqual(r.said, ["w playing 1", "w playing 0"]);
  // a clip that makes no sound is not heard, one that is unmuted is, and a clip in error is not
  const quiet = r.clip();
  quiet.muted = true;
  r.play(quiet);
  quiet.volume = 0;
  quiet.muted = false;
  r.fire("volumechange", quiet);
  assert.deepEqual(r.said, ["w playing 1", "w playing 0"], "muted, then at volume zero: not heard");
  quiet.volume = 0.5;
  r.fire("volumechange", quiet);
  assert.equal(r.said.at(-1), "w playing 1");
  quiet.error = {};
  r.fire("error", quiet);
  assert.equal(r.said.at(-1), "w playing 0", "a clip that failed is not playing");
  assert.equal(r.timers.size, 0, "nothing is looked at once nothing plays");
  // anything that is not a clip is nothing to it
  const before = r.said.length;
  r.fire("play", {});
  r.fire("error", {});
  assert.equal(r.said.length, before);
});

test("a hushed page says none while it is hushed, and what still plays once it is shown; a word from anyone but the board changes nothing", () => {
  const r = playingRealm();
  const a = r.clip();
  r.play(a);
  assert.deepEqual(r.said, ["w playing 1"]);
  r.hear("w hush", {});
  r.hear("x hush");
  assert.deepEqual(r.said, ["w playing 1"], "not from its parent, or not its word");
  r.hear("w hush");
  assert.deepEqual(r.said, ["w playing 1", "w playing 0"], "hushed, it is heard as none, though the clip plays on");
  const b = r.clip();
  r.play(b);
  r.pause(a);
  assert.deepEqual(r.said, ["w playing 1", "w playing 0"], "what it plays meanwhile is not said");
  r.hear("w sound");
  assert.deepEqual(r.said, ["w playing 1", "w playing 0", "w playing 1"], "shown again with a clip going, it says so");
  r.hear("w hush");
  r.pause(b);
  r.hear("w sound");
  assert.equal(r.said.at(-1), "w playing 0", "and with none going it ends on none");
  assert.equal(r.said.filter(m => m === "w playing 0").length, 2, "said once, hushed, and not again as it is shown");
});

test("a clip the page plays without putting it in the page, as new Audio() makes, is heard until it pauses or ends", () => {
  const r = playingRealm();
  const a = r.clip();
  a.isConnected = false;
  a.play();
  r.at("play", a);
  assert.deepEqual(r.said, ["w playing 1"], "its play() is how the page knows it: its events reach no one in the page");
  a.paused = true;
  r.at("pause", a);
  assert.deepEqual(r.said, ["w playing 1", "w playing 0"], "its pause is heard at the clip");
  a.play();
  a.play();
  assert.equal(a.own.filter(l => l.type === "pause").length, 1, "its events are listened to once");
  r.at("play", a);
  assert.equal(r.said.at(-1), "w playing 1");
  a.paused = true;
  a.ended = true;
  r.at("ended", a);
  assert.equal(r.said.at(-1), "w playing 0", "and its end");
  assert.equal(r.timers.size, 0, "nothing is looked at once nothing plays");
  // one muted makes no sound, as in the page
  const m = r.clip();
  m.isConnected = false;
  m.muted = true;
  m.play();
  r.at("play", m);
  assert.equal(r.said.at(-1), "w playing 0");
  // a clip in the page is heard through the page, as before, with nothing put on it
  const b = r.clip();
  b.play();
  assert.equal(b.own.length, 0);
  r.at("play", b);
  assert.equal(r.said.at(-1), "w playing 1");
});

test("a clip taken out of a page while it plays, and a clip in a shadow root, are heard as the others are", () => {
  const r = playingRealm();
  const a = r.clip();
  r.play(a);
  assert.equal(r.timers.size, 1, "what plays is looked at again each second");
  a.isConnected = false;
  a.paused = true;
  assert.equal(r.said.at(-1), "w playing 1", "its pause reached no one in the page");
  r.tick();
  assert.equal(r.said.at(-1), "w playing 0");
  assert.equal(r.timers.size, 0);
  // a root the page makes carries the same listeners, ahead of any clip in it
  const root = new r.Element().attachShadow({ mode: "open" }) as unknown as { listeners: { type: string }[] };
  assert.deepEqual(root.listeners.map(l => l.type).sort(), ["ended", "emptied", "error", "pause", "play", "playing", "volumechange"].sort());
});

test("the view tells its hook whether the page shown has audio or video playing, once each change, and a page out of sight never counts", () => {
  const told: boolean[] = [];
  const k = keptView({ keep: 3, sounding: (on: boolean) => told.push(on) });
  const a = { box: "m1", rev: 1, kind: "html", html: "<p>a</p>" }, b = { box: "m2", rev: 1, kind: "html", html: "<p>b</p>" };
  k.view.draw(a);
  const first = k.view.page;
  k.load(first);
  assert.deepEqual(told, [], "a page that plays nothing says nothing");
  k.send(first, first.word + " playing 1");
  k.send(first, first.word + " playing 1");
  assert.deepEqual(told, [true], "told once");
  k.send(first, first.word + " playing 0");
  assert.deepEqual(told, [true, false]);
  // playing as the card is left: the box has none at once, before the page hushed says it
  k.send(first, first.word + " playing 1");
  k.view.clear();
  assert.deepEqual(told, [true, false, true, false]);
  k.send(first, first.word + " playing 1");
  k.send(first, first.word + " playing 0");
  assert.deepEqual(told, [true, false, true, false], "a page kept out of sight is not the box's, whatever it says");
  // back on its card: nothing until the page, shown, says it still plays
  k.view.draw(a);
  assert.equal(k.view.page, first);
  assert.deepEqual(told, [true, false, true, false]);
  k.send(first, first.word + " playing 1");
  assert.deepEqual(told.slice(4), [true]);
  // another page in its place: none
  k.view.draw(b);
  assert.deepEqual(told.slice(4), [true, false]);
  const second = k.view.page;
  k.load(second);
  assert.notEqual(second, first);
  // a word that is not one of the two is not read as a height, nor as a report
  k.send(second, second.word + " playing 2");
  k.send(second, second.word + " playing");
  assert.deepEqual(told.slice(4), [true, false]);
  // the box cleared while its page plays
  k.send(second, second.word + " playing 1");
  k.view.clear();
  assert.deepEqual(told.slice(4), [true, false, true, false]);
});

test("a box with no hook, the Mac's, hears what a page says of its sound and does nothing with it", () => {
  const k = keptView({ keep: 3, sized: true });
  k.view.draw({ box: "m1", rev: 1, kind: "html", html: "<p>a</p>" });
  const run = k.view.page;
  k.load(run);
  k.send(run, run.word + " playing 1");
  k.send(run, run.word + " playing 0");
  k.view.clear();
  assert.equal(k.view.page, null);
});

test("the board's own policy holds nothing a sealed page would inherit and be stopped by", () => {
  // a srcdoc frame inherits the policy of the page it stands in. the board's
  // page carries only frame-ancestors, which a srcdoc page has no answer to be
  // checked against; a script or fetch directive here would silently stop
  // every agent page
  const server = read("server.py");
  const framing = server.slice(server.indexOf("def _unframeable("), server.indexOf("# -- the wire"));
  assert.match(framing, /frame-ancestors 'none'/);
  assert.ok(!/default-src|script-src|style-src|connect-src|img-src/.test(framing));
});

// the phone's box script, the separate one at the foot of m.html, run against
// stand-ins for the page: card "a" has an open box and card "b" none. the drawer
// is a model of the page's: its face and side are the box script's own, and
// out, shut and the run it goes back on are the stand-ins'. card "a"'s box is
// already drawn, as the page has it once it has read it, unless drawn is false.
// draws: what the view was asked to draw, [box, seen]
// the time and curve a card's picture zooms on, and its turn on the way back
// (card-logic.js), which both pages' boxes zoom on too
function pictureTime() {
  const logic = read("card-logic.js"), turn = logic.indexOf("function cardPictureTurn(");
  const ctx = vm.createContext({});
  vm.runInContext(logic.slice(logic.indexOf("const CARD_PICTURE_MS"), logic.indexOf("const CARD_PICTURE_VEIL")) +
    logic.slice(turn, logic.indexOf("\n}\n", turn) + 3) + ";this.out = { CARD_PICTURE_MS, CARD_PICTURE_EASE, cardPictureTurn };", ctx);
  return ctx.out;
}
// the glide's own names (card-logic.js) as both pages call them: whether a box glides,
// card-logic's own, and the rest stood in, since no box run on stand-ins shows a
// picture and so none of them glides (the glide is run on its own, below)
function glideStandIns() {
  const logic = read("card-logic.js"), at = logic.indexOf("function boxGlides(");
  const ctx = vm.createContext({});
  vm.runInContext(logic.slice(at, logic.indexOf("\n}\n", at) + 3) + ";this.out = { boxGlides };", ctx);
  return { ...ctx.out, boxSeen: () => ({}), boxLanded: () => ({}), boxGlide: () => { throw new Error("a box with no picture glided"); } };
}
function phoneBoxScript(page: string, { drawn = true } = {}) {
  const start = page.indexOf("<script>\n// ---- the card's magic box, in the card list's drawer");
  const src = page.slice(start + "<script>".length, page.indexOf("</script>", start));
  const classes = new Set<string>(), listeners: Record<string, MagicBoxUnitWindowListener[]> = {}, calls: string[] = [], drawer: MagicBoxUnitPhoneDrawer = { settings: false, runs: [] };
  // keyframes played on a part: what was asked, and a finish the test gives
  const anims: MagicBoxUnitPhoneAnim[] = [];
  const animate: (part: string) => MagicBoxUnitPhoneAnimate = part => (keys, opts) => {
    let done: (value: void) => void, fail: (reason: Error) => void;
    const a: MagicBoxUnitPhoneAnim = { part, keys, opts, startTime: null, cancelled: false,
      finished: new Promise((resolve, reject) => { done = resolve; fail = reject; }),
      cancel() { a.cancelled = true; fail(new Error("cancelled")); }, finish() { done(); } };
    a.finished.catch(() => {});
    anims.push(a);
    return a;
  };
  const tickets: MagicBoxUnitPhoneTickets = { dataset: { side: "left" }, clientWidth: 346, clientHeight: 433,
    classList: { contains: c => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      remove: c => classes.delete(c), add: c => classes.add(c) },
    getAnimations: () => drawer.runs, animate: animate("drawer"), querySelector: () => null };
  // what the drawer's lift reads (--tik-lift): the drawer's and its window's tops, the page's
  // top and padding, and the notch's foot (a probe the box script makes once)
  Object.assign(tickets, { style: { top: "0px", setProperty(name, value) { this[name] = value; } },
    getBoundingClientRect: () => ({ top: 0 }) } satisfies Partial<MagicBoxUnitPhoneTickets>);
  const pageEl = { style: { paddingTop: "0px" }, getBoundingClientRect: () => ({ top: 0 }) };
  const notch = { style: {}, getBoundingClientRect: () => ({ height: 0 }) };
  const settings = { dataset: { side: "right" } };
  // the box, 89px tall, whose words (16px of white under their last line) end
  // 8px over its foot, where the window they scroll in ends; and the list's
  // two parts, its names and its rows, the rows reaching 7px past the drawer
  const boxClasses = new Set<string>();
  const box: MagicBoxUnitPhoneBox = { offsetHeight: 89, style: { setProperty(name, value) { this[name] = value; }, getPropertyValue(name) { return this[name] || ""; } },
    classList: { add: c => boxClasses.add(c), remove: c => boxClasses.delete(c), contains: c => boxClasses.has(c) },
    querySelector: () => ({ addEventListener() {}, style: { left: "0px" }, animate: animate("button") }), animate: animate("box"),
    getBoundingClientRect: () => ({ top: 0, bottom: 89, height: 89 }), on: {},
    addEventListener(type, fn) { (box.on[type] = box.on[type] || []).push(fn); } };
  const words = { getBoundingClientRect: () => ({ bottom: 81 }), style: { paddingBottom: "16px" } };
  const body: MagicBoxUnitPhoneBody = { scrollHeight: 60, clientHeight: 60, querySelector: () => words, getBoundingClientRect: () => ({ bottom: 81 }),
    matches: () => false };
  const parts: MagicBoxUnitPhoneParts = { mbface: box, tikhead: { animate: animate("list names"), style: {} },
    tiklist: { animate: animate("list rows"), style: { marginBottom: "-7px" }, getBoundingClientRect: () => ({ bottom: parts.listEnd }) },
    listEnd: 1e9 };
  // the four boxes round the box (.mbcut), the outermost first, which lift it over the page and cut it as
  // it glides: their classes, their style, and the top layer the outermost goes up into
  type CutBox = { name: string; attrs: Record<string, string>; up: boolean; style: Record<string, unknown>;
    classList: { add: (n: string) => void; remove: (n: string) => void; contains: (n: string) => boolean };
    setAttribute: (k: string, v: string) => void; removeAttribute: (k: string) => void; showPopover: () => void; hidePopover: () => void;
    matches: (q: string) => boolean; getBoundingClientRect: () => object; getAnimations: () => unknown[] };
  const cut = [0, 1, 2, 3].map(i => {
    const cls = new Set<string>(), style: Record<string, unknown> = {};
    style.setProperty = (k: string, v: string) => { style[k] = v; };
    const c: CutBox = { name: "cut" + i, attrs: {}, up: false, style,
      classList: { add: (n: string) => cls.add(n), remove: (n: string) => cls.delete(n), contains: (n: string) => cls.has(n) },
      setAttribute(k: string, v: string) { c.attrs[k] = v; }, removeAttribute(k: string) { delete c.attrs[k]; },
      showPopover() { c.up = true; }, hidePopover() { c.up = false; }, matches: (q: string) => q === ":popover-open" && c.up,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }), getAnimations: () => [] };
    return c;
  });
  const face = () => (classes.has("boxface") ? "box" : "list") + " from the " + tickets.dataset.side;
  const paneClasses = new Set<string>(), paneListeners: Record<string, (e: object) => void> = {}, draws: any[][] = [];
  const pages: MagicBoxUnitPhonePages = { held: null, made: [], loaded: new Set(), hooks: null };
  const cardPane = { getAnimations: () => [], animate: animate("card"), offsetWidth: 0,
    classList: { add: c => paneClasses.add(c), remove: c => paneClasses.delete(c), contains: c => paneClasses.has(c) },
    addEventListener: (type, fn) => { paneListeners[type] = fn; } } satisfies MagicBoxUnitStandIn;
  const ctx: MagicBoxUnitPhoneContext = {
    document: { getElementById: id => parts[id], querySelectorAll: (q: string) => q === ".mbcut" ? cut : [], createElement: () => notch,
      body: { classList: { add() {} }, append() {} }, addEventListener() {} },
    getComputedStyle: el => el.style,
    tickets, settings, innerWidth: 402, homeOpen: false, shownId: "a", activeProject: "p", page: pageEl,
    tikwin: { getAnimations: () => [], animate: animate("window"), style: { top: "0px" } }, cardPane, tikArrows: [],
    // the page's run machinery, as far as the swap uses it: a straight spring of
    // 100ms, the drawer's 300px travel, the card's drop (120px under the list,
    // 90px under the box), the drawer's lift (10px with the list, 4px with the
    // box, both written by the page's fitList) and a stop that cancels what is playing
    LIST_KEYED: true, LIST_CALM: { matches: false }, LIST_FADE_TOP: .999, LIST_SETUP_MS: 200,
    listSpring: (from: number, to: number): MagicBoxUnitPhoneSpring => ({ ms: 100, at: t => from + (to - from) * Math.min(1, t / 100), velocity: () => 0 }),
    menuTravel: () => 300, menuSign: p => p.dataset.side === "right" ? -1 : 1,
    listDrop: 120, listLift: 10, listRoom: 400, listPlay: [], listRun: null, boxFading: false, ticketDrawerRun: 0, performance: { now: () => 0 },
    stopList: () => { classes.delete("swapface"); for (const a of ctx.listPlay) a.cancel(); ctx.listPlay = []; },
    settleTicketDrawer: () => calls.push("settled"), renderTickets() {},
    lastState: { boxes: [{ id: "a", project: "p", done: false, magic: { open: true, rev: 1 } }, { id: "b", project: "p", done: false }] },
    magicView: (el: unknown, hooks: MagicBoxUnitPhoneHooks) => {
      pages.hooks = hooks;
      const view: MagicBoxUnitPhoneView = { body, page: null, want: () => ({ height: 89 }), waiting: () => false,
        draw: (box: MagicBoxUnitPhoneShown, seen: unknown, hold?: boolean) => {
          draws.push([box, seen, hold]);
          view.page = null; pages.held = null;
          if (box.kind !== "html") return;
          if (hold) pages.held = box; else { view.page = box; pages.made.push(box); }
        },
        load: () => {
          const held = pages.held;
          if (!held || typeof held.html !== "string") return false;
          pages.held = null; view.page = held; pages.made.push(held);
          return true;
        },
        loading: () => !!pages.held || (!!view.page && !pages.loaded.has(view.page)),
        clear() { view.page = null; pages.held = null; }, solo() {}, widgetSync() {}, keepOnly() {},
        parts: () => ({ moves: [], picture: null, rides: [] }) };
      return view;
    },
    MagicBox: { fit: (room, want) => ({ width: room.width, height: Math.min(room.height, want.height) }) },
    menuOut: () => classes.has("open") ? tickets : drawer.settings ? settings : null,
    drawerOpen: () => classes.has("open"),
    // showing one drawer puts the other away, as the page's showMenu does
    showMenu: p => {
      if (p === settings) { classes.delete("open"); drawer.settings = true; calls.push("settings"); return; }
      drawer.settings = false; classes.add("open"); calls.push("show " + face());
    },
    // shutting the drawer starts its run back, which lands when the test says,
    // and its hiding, which outlasts the run and is not to be waited for
    closeDrawer: () => {
      classes.delete("open"); calls.push("close " + face());
      let land: (value: void) => void;
      drawer.runs = [{ id: "list-run", finished: new Promise(r => { land = r; }) },
        { transitionProperty: "visibility", finished: new Promise(() => {}) }];
      drawer.land = async () => { land(); drawer.runs = []; await new Promise(r => setImmediate(r)); };
    },
    listMoving: () => drawer.runs.length > 0, runMenu() {},
    fitList: now => { if (now){ ctx.listDrop = classes.has("boxface") ? 90 : 120; ctx.listLift = classes.has("boxface") ? 4 : 10; } }, poll() {},
    fetch: url => { calls.push(url); return new Promise(() => {}); },
    // the page's reading of a box's text and its ring (card-logic.js's magicBodyRead and magicSign, tested in
    // magic-box-ring.test.cts): here the text read whole from the stand-in fetch, and a ring that is the box's loading class
    magicBodyRead: (url: string) => ctx.fetch(url).then((r: any) => r.ok ? r.json() : null).catch(() => null),
    magicSign: (view: MagicBoxUnitPhoneView, on: boolean) => { if (on && view.loading()) boxClasses.add("loading"); else boxClasses.delete("loading"); },
    apply: () => calls.push("apply"), select: () => calls.push("select"), deselect: () => calls.push("deselect"),
    openDrawer: () => calls.push("list"), listSlack: () => ctx.spareRoom ?? 7, drawerPane: () => null,
    // the page's building of the cards near the one on show: here the card on
    // show alone, unless a test says which
    // no answer's page is turning (turnsGoing, card-logic.js), so the cards around are built at once
    reachCards() {}, pullGoing: () => false, turnsGoing: () => false, turnsLanded: () => Promise.resolve(),
    nearbyCards: () => ({ build: new Set([ctx.shownId]), keep: new Set([ctx.shownId]) }),
    phoneShortcutActions: {}, menuShortcutActions: {}, ...pictureTime(), ...glideStandIns(),
    // the page's typing test and keyboard writer, which the box script wraps,
    // and what the writer last applied: no keyboard unless a test says so
    editing: () => false, applyShell() {}, appliedObstruction: false, appliedTop: null, appliedVvHeight: null,
    addEventListener: (type, fn, opts) => { (listeners[type] = listeners[type] || []).push({ fn, opts }); },
  } satisfies MagicBoxUnitSandbox;
  const context = vm.createContext(ctx);
  vm.runInContext(src, context);
  if (drawn) vm.runInContext(`PB.id = "a"; PB.rev = 1; PB.drawn = true;`, context);
  const PB = vm.runInContext("PB", context);
  return { ctx, classes, tickets, listeners, calls, drawer, anims, paneClasses, paneListeners, body, pageEl, notch, box, parts, draws, PB, boxClasses, pages, cut };
}

test("on the phone the box comes down in the card list's own drawer, from the right, pulled the other way from the list", () => {
  const page = read("m.html");
  // the drawer wears the box in place of the list, and comes in from the right for it
  assert.match(page, /#tickets\.boxface > #tikhead, #tickets\.boxface > #tiklist\{display:none\}/);
  // while it changes face both are on show, the box laid over the list from the
  // drawer's top where it hangs alone
  assert.match(page, /#tickets\.swapface > #tikhead, #tickets\.swapface > #tiklist\{display:flex\}/);
  assert.match(page, /#tickets\.swapface #mbface\{display:flex; flex:none; position:absolute; top:0; left:0; right:0; margin:0 auto\}/);
  assert.match(page, /#tickets\[data-side="right"\]\{\s*transform:translate3d\(calc\(\(1 - var\(--list-v\)\) \* \(var\(--pg-r\)/);
  assert.match(page, /else if \(x >= innerWidth - EDGE && tickets\.dataset\.side === "right"\)\{ panel = tickets; opening = true; \}/);
  // no pull opens the settings: their circle alone does
  const gesture = page.slice(page.indexOf("const start = (x, y, t, target) => {"), page.indexOf("const move = (x, y, t) => {"))
    .replace(/\/\/.*$/gm, "");
  assert.ok(gesture.includes("panel = tickets") && !gesture.includes("settings"), "a pull can still bring the settings");
  assert.match(page, /const direction = flick\(\) \* menuSign\(panel\);/, "a flick opens the way the drawer comes in");
  assert.match(page, /travel = menuTravel\(tickets\) \* menuSign\(tickets\);/, "its slide comes from its own side");
  assert.ok(!page.includes("MAGIC_PULL"), "the pull's side is settled, with no switch left to change");
  assert.match(read("server.py"), /def _phone_box[\s\S]*?\*\*\(\{"magic": b\["magic"\]\} if b\.get\("magic"\) else \{\}\),/, "the phone's reading carries the box");
  // the box's own script, run against stand-ins for the page
  const { ctx, classes, tickets, listeners, calls, body } = phoneBoxScript(page);
  const touch: (x: number) => void = x => { for (const l of listeners.touchstart) l.fn({ touches: [{ clientX: x }] }); };
  assert.ok(listeners.touchstart.every(l => l.opts.capture === true), "the face is chosen before the drawer's own gesture");
  touch(400);
  assert.ok(classes.has("boxface") && tickets.dataset.side === "right", "a right-edge pull on a card with a box");
  // the card goes down only as far as the box needs, and stands .88 of A under its
  // bottom edge (89), as it does under the list's foot. here, with nothing
  // drawn and the notch at 0: the list's first mark (14.9 under the drawer's top)
  // is A = 14.9 under it, and the box, whose own first mark is its top edge, is
  // moved down 14.9 to the list's. what the drawer spares under that is the room
  // (400) less the card's drop
  const under: (foot: number) => number = foot => 400 - (foot + .88 * 14.9 + (14.9 - 0));
  assert.ok(Math.abs(ctx.listSlack() - under(89)) < 1e-9, "the card goes down only as far as the box's bottom edge needs");
  // words that run on scroll in a window inside the box change nothing: the
  // card stands as far under the box's edge as under the list
  body.scrollHeight = 600;
  assert.ok(Math.abs(ctx.listSlack() - under(89)) < 1e-9, "the card stands under the box's edge, not the window the words scroll in");
  body.scrollHeight = 60;
  touch(2);
  assert.ok(!classes.has("boxface") && tickets.dataset.side === "left", "the left edge brings the list");
  assert.equal(ctx.listSlack(), 7, "and the list's own drop");
  ctx.shownId = "b";
  touch(400);
  assert.ok(!classes.has("boxface") && tickets.dataset.side === "left",
    "a card with no box: the drawer stays on the left, so the right edge's pull does nothing");
  ctx.shownId = "a"; touch(400); classes.add("open");
  touch(2);
  assert.ok(classes.has("boxface"), "while out it keeps the face it went out with");
  classes.delete("open"); classes.add("boxface");
  ctx.openDrawer();
  assert.ok(!classes.has("boxface") && calls.at(-1) === "list", "the cards button always brings the list");
  ctx.apply({});
  assert.ok(calls.includes("apply") && !calls.some(c => String(c).startsWith("/magic/body")),
    "every reading is the page's own, and a box drawn at its revision is not read again");
  // a page that has not read the box yet reads it for the card on screen
  const fresh = phoneBoxScript(page, { drawn: false });
  fresh.ctx.apply({});
  assert.ok(fresh.calls.some(c => String(c).startsWith("/magic/body?box=a")), "the card on screen's box was not read");
});

test("control shift period does for the box what control shift comma does for the list", async () => {
  const { ctx, classes, calls, drawer, anims, paneClasses, paneListeners } = phoneBoxScript(read("m.html"));
  const keys = [ctx.phoneShortcutActions, ctx.menuShortcutActions];
  assert.ok(keys.every(k => typeof k.boxDrawer === "function" && typeof k.cardsDrawer === "function"),
    "both keys are answered with the drawers shut and with one out");
  const press = (action: string, table = ctx.phoneShortcutActions) => {
    const e = { prevented: false, preventDefault() { this.prevented = true; } };
    calls.length = 0;
    table[action](e, { action, value: true });
    return e.prevented;
  };
  const tick = () => new Promise(r => setImmediate(r));
  const live = () => anims.filter(a => !a.cancelled && !a.done);
  const finishAll = async () => { for (const a of live()) { a.done = true; a.finish(); } await tick(); };
  const ends = (a: MagicBoxUnitPhoneAnim, prop: string) => [a.keys[0][prop], a.keys.at(-1)![prop]].map(v => typeof v === "number" ? +v.toFixed(3) : v);
  // on a card with no box the period brings nothing and still takes the key,
  // so the phone types no period into the reply box; the card dips instead
  ctx.shownId = "b";
  assert.equal(press("boxDrawer"), true, "the key was left to type a period on a card with no box");
  assert.deepEqual(calls, []);
  assert.equal(ctx.menuOut(), null);
  assert.ok(paneClasses.has("nudge"), "the card did not dip");
  paneListeners.animationend({ animationName: "something else" });
  assert.ok(paneClasses.has("nudge"), "another animation's end took the dip off");
  paneListeners.animationend({ animationName: "cardnudge" });
  assert.ok(!paneClasses.has("nudge"), "the dip's end leaves it ready for the next press");
  // the dip is big enough to be seen: 14px down, 2.4px past home, in .44s (at
  // 7px in .32s it went by unseen on the phone)
  const sheet = read("m.html");
  const dip = sheet.slice(sheet.indexOf("@keyframes cardnudge{"), sheet.indexOf("#pane.nudge{"));
  assert.match(dip, /24%\{translate:0 calc\(14 \* var\(--u\)\);/);
  assert.match(dip, /60%\{translate:0 calc\(-2\.4 \* var\(--u\)\);/);
  assert.match(sheet, /#pane\.nudge\{animation:cardnudge \.44s\}/);
  assert.match(sheet, /@media \(prefers-reduced-motion:reduce\)\{ #pane\.nudge\{animation:none\} \}/);
  // the period brings the box from the right, and again shuts it
  ctx.shownId = "a";
  assert.equal(press("boxDrawer"), true);
  assert.deepEqual(calls, ["show box from the right"]);
  assert.equal(press("boxDrawer", ctx.menuShortcutActions), true);
  assert.deepEqual(calls, ["close box from the right"]);
  await drawer.land!();
  // the comma brings the list from the left
  press("cardsDrawer");
  assert.deepEqual(calls, ["show list from the left"]);
  // with the list out, the period swaps it for the box and the card stays down:
  // the drawer stays out and holds still, both faces are on show, and they
  // cross. the list goes off to the left and fades as it does when it shuts,
  // and at the same moment the box sets out from the right as the drawer does
  // when it opens, so one or the other is always at least half in and the
  // space over the card is never empty; the card and the window glide to the
  // box's own drop from the same moment
  press("boxDrawer", ctx.menuShortcutActions);
  assert.deepEqual(calls, [], "the drawer was shut or opened again");
  assert.equal(ctx.menuOut(), ctx.tickets);
  assert.ok(classes.has("boxface") && classes.has("swapface") && ctx.tickets.dataset.side === "right",
    "the drawer takes its new face as the crossing starts, with both faces on show");
  const part: (name: string) => MagicBoxUnitPhoneAnim | undefined = name => live().find(a => a.part === name);
  // (the stand-in spring is straight, 100ms long: the first millisecond with no
  // more than 2% of the way to go is the 99th). the drawer stands at the box's
  // lift (4) from the first frame, so the box comes in at the height it rests
  // at, and the list going is let down by as much as the drawer went up from
  // the list's (10), 6px, so it leaves from where it stood
  for (const name of ["list names", "list rows"]) {
    const going = part(name);
    assert.deepEqual(ends(going!, "transform"), ["translate3d(0px, -6px, 0px)", "translate3d(-297px, -6px, 0px)"], name);
    assert.deepEqual(ends(going!, "opacity"), [.999, .01], name);
    assert.deepEqual([going!.opts.duration, going!.opts.delay || 0, going!.opts.fill], [99, 0, "both"], name);
  }
  let coming = part("box");
  assert.deepEqual(ends(coming!, "transform"), ["translate3d(300px, 0px, 0px)", "translate3d(0px, 0px, 0px)"]);
  assert.deepEqual(ends(coming!, "opacity"), [0, .999]);
  assert.deepEqual([coming!.opts.delay || 0, coming!.opts.fill], [0, "backwards"], "the box waited for the list to go");
  assert.deepEqual(ends(part("drawer")!, "transform"), ["translate3d(0px, -124px, 0px)", "translate3d(0px, -94px, 0px)"],
    "the drawer carries the box's lift from the first frame to the last");
  assert.deepEqual(ends(part("window")!, "transform"), ["translate3d(0px, 120px, 0px)", "translate3d(0px, 90px, 0px)"]);
  assert.deepEqual(ends(part("card")!, "transform"), ["translate(0px, 120px)", "translate(0px, 90px)"]);
  assert.ok(["drawer", "window", "card"].every(name => !part(name)!.opts.delay), "the card glides from the moment the box sets out");
  const crossed = live();
  await finishAll();
  // the crossing put away for good once it is in: cancelled, then off the page's timeline,
  // which Safari otherwise keeps every one of, keyframes and all, for as long as the page is open
  assert.ok(crossed.length > 0 && crossed.every(a => a.cancelled && a.timeline === null), "the crossing's keyframes were kept");
  assert.ok(!classes.has("swapface") && classes.has("boxface"), "the list was left on show once the box was in");
  assert.equal(live().length, 0, "something was left playing");
  assert.deepEqual(calls, ["settled"], "the drawer was not settled once the box was in");
  // and the comma swaps back the other way: the box goes off to the right while
  // the list comes in from the left, the card back to the list's drop
  press("cardsDrawer", ctx.menuShortcutActions);
  assert.ok(!classes.has("boxface") && classes.has("swapface") && ctx.tickets.dataset.side === "left");
  assert.deepEqual(ends(part("box")!, "transform"), ["translate3d(0px, 6px, 0px)", "translate3d(297px, 6px, 0px)"]);
  coming = part("list rows");
  assert.deepEqual(ends(coming!, "transform"), ["translate3d(-300px, 0px, 0px)", "translate3d(0px, 0px, 0px)"]);
  assert.equal(coming!.opts.delay || 0, 0, "the list waited for the box to go");
  assert.deepEqual(ends(part("drawer")!, "transform"), ["translate3d(0px, -100px, 0px)", "translate3d(0px, -130px, 0px)"]);
  assert.deepEqual(ends(part("card")!, "transform"), ["translate(0px, 90px)", "translate(0px, 120px)"]);
  await finishAll();
  assert.ok(!classes.has("swapface") && live().length === 0);
  // a run or a key that comes while the faces cross stops the swap, with the
  // new face alone in place
  press("boxDrawer", ctx.menuShortcutActions);
  const crossing = live();
  ctx.stopList();
  await tick();
  assert.ok(crossing.every(a => a.cancelled) && live().length === 0 && classes.has("boxface") && !classes.has("swapface"));
  press("cardsDrawer", ctx.menuShortcutActions);
  await finishAll();
  // with reduced motion the face changes where it stands, the card still down
  ctx.LIST_CALM = { matches: true };
  press("boxDrawer", ctx.menuShortcutActions);
  assert.ok(classes.has("boxface") && live().length === 0 && ctx.menuOut() === ctx.tickets);
  assert.deepEqual(calls, ["settled"]);
  ctx.LIST_CALM = { matches: false };
  // the key of the face that is out shuts the drawer, as before
  press("boxDrawer", ctx.menuShortcutActions);
  assert.deepEqual(calls, ["close box from the right"]);
  await drawer.land!();
  // shut, but still going back with its other face: it comes out again with the
  // asked-for face once it has landed
  press("cardsDrawer");
  press("cardsDrawer", ctx.menuShortcutActions);
  press("boxDrawer");
  assert.deepEqual(calls, []);
  await drawer.land!();
  assert.deepEqual(calls, ["show box from the right"]);
  press("boxDrawer", ctx.menuShortcutActions);
  await drawer.land!();
  // with the settings out, the period swaps them for the box at once, as the
  // comma swaps them for the list
  ctx.showMenu(ctx.settings);
  press("boxDrawer", ctx.menuShortcutActions);
  assert.deepEqual(calls, ["show box from the right"]);
  press("boxDrawer", ctx.menuShortcutActions);
  await drawer.land!();
  ctx.showMenu(ctx.settings);
  press("cardsDrawer", ctx.menuShortcutActions);
  assert.deepEqual(calls, ["show list from the left"]);
  // the period on a card with no box, with the settings out, leaves them out
  press("cardsDrawer", ctx.menuShortcutActions);
  await drawer.land!();
  ctx.showMenu(ctx.settings);
  ctx.shownId = "b";
  assert.equal(press("boxDrawer", ctx.menuShortcutActions), true);
  assert.deepEqual(calls, []);
  assert.equal(ctx.menuOut(), ctx.settings);
});

test("both pages load the box's script, and the board keeps the box out of the regions", () => {
  const html = read("index.html");
  assert.match(html, /<script src="\/magic-box\.js"><\/script>/);
  assert.match(read("m.html"), /<script src="\/card-logic\.js"><\/script>\s*<script src="\/magic-box\.js"><\/script>/);
  assert.match(html, /<section id="magicbox" class="magicbox">/);
  const fit = html.match(/const FIT_REGIONS = \[([^\]]*)\]/)![1];
  const regions = html.match(/const REGION_SEL = "([^"]*)"/)![1];
  assert.ok(!fit.includes("magicbox") && !regions.includes("magicbox"));
  assert.match(html, /MagicBox\.place\(/);
  assert.match(read("server.py"), /Route\("\/magic-box\.js", _static\("magic-box\.js"/);
  assert.match(read("tests/fixture-auth.cts"), /'magic-box\.js'/);
});

test("people and agents know it as the magic box: the pages' labels, the command, its help, the runbook and the skill", () => {
  const phone = read("m.html"), board = read("index.html");
  assert.match(phone, /<section id="mbface" class="magicbox" aria-label="magic box">/);
  for (const page of [board, phone]) {
    assert.ok(!/side[ -]?note/i.test(page), "a page still says side note");
    assert.ok(/aria-label="Close the magic box"/.test(page), "the cross is not labelled for the magic box");
  }
  // the skill stays at the top of the repository, above app/
  const cli = read("facilitator"), runbook = read("RUNBOOK.md"), skill = read("../.agents/skills/facilitator/SKILL.md");
  assert.match(cli, /\n    elif cmd == "magic":\n        cmd_magic\(args\)\n/);
  assert.ok(!/cmd == "sidenote"/.test(cli), "the side note command is still taken");
  for (const [name, text] of [["facilitator", cli], ["RUNBOOK.md", runbook], ["SKILL.md", skill]]) {
    assert.ok(!/side[ -]?note/i.test(text), name + " still names a side note");
    assert.match(text, /facilitator magic CARD|facilitator magic m12/, name);
  }
  assert.match(runbook, /\n## The magic box\n/);
  assert.match(read("../docs/board.md"), /\n## Seeing a card's magic box\n/);
  assert.match(skill, /the runbook's "The magic box" section/);
  // what the board says back to an agent, in the same name
  const server = read("server.py");
  // from a word's start, so a comment's "beside notes" is not the old name
  assert.ok(!/\bside[ -]?note/i.test(server), "the server still says side note");
  for (const words of ["this card has no magic box", "the box would be empty", "the box could not be written",
    "a website box takes one web address on one line", "this card's box holds no picture"])
    assert.ok(server.includes(`"${words}"`), words);
  // the routes and the stored folder keep their names
  assert.match(server, /Route\("\/magic", _endpoint\(_with_op\(_post_magic, "magic"\)/);
  assert.match(server, /MAGIC_DIR = DATA \/ "magic-boxes"/);
});

// the starter page the runbook gives agents keeps the runbook's own rules for a
// page in the box, so a page built from it starts out working on the phone and
// the Mac: everything inline, one column whose height is its contents', no
// width over 180 px, drawn once it has a size, its settings in localStorage
// (which the box keeps, touched only inside try), a way back to where they
// started, and Export through the clipboard call the box hands to the board,
// with its fallback. Whether it works in the sealed frame takes a browser; this
// keeps it from drifting off the rules
test("the runbook's starter page keeps the runbook's rules for a page in the box", () => {
  const runbook = read("RUNBOOK.md");
  const part = runbook.slice(runbook.indexOf("\n#### A starter page\n"), runbook.indexOf("\n#### What the board checks when you post\n"));
  const pages = [...part.matchAll(/```html\n([\s\S]*?)\n```/g)].map(m => m[1]);
  assert.equal(pages.length, 1, "one starter page");
  const [page] = pages;
  const css = (page.match(/<style>([\s\S]*?)<\/style>/) || [])[1], script = (page.match(/<script>([\s\S]*?)<\/script>/) || [])[1];
  assert.ok(css && script, "its style and its script are inline");
  assert.doesNotMatch(page, /<link|\ssrc=|@import|url\(|https?:/);
  assert.doesNotMatch(css, /\d\s*vh|position\s*:\s*(fixed|sticky)|height\s*:\s*100%/);
  for (const m of css.matchAll(/(?:^|[{;\s])(?:min-)?width\s*:\s*(\d+)px/g)) assert.ok(Number(m[1]) <= 180, m[0]);
  assert.doesNotMatch(page, /#432BFF|purple|violet/i);
  // the board is white, so no area of the page is grey: the drawing area is white, set apart by a line
  assert.doesNotMatch(page, /#F5F4F1/i, "no paper grey in the starter page");
  assert.match(css, /canvas\{[^}]*background:#FFFFFF;[^}]*border:1px solid #CACACA;[^}]*border-radius:8px/, "the drawing area is white with a line round it");
  assert.doesNotMatch(runbook.slice(runbook.indexOf("\n9. **Use the board's own colours"), runbook.indexOf("\n10. **Start sound")), /#F5F4F1/i, "rule 9 does not name the paper grey");
  assert.match(runbook, /\n9\. \*\*Use the board's own colours, and keep the page white\.\*\*[^\n]*never by a grey fill or an inset shadow/);
  assert.match(script, /new ResizeObserver\(draw\)/);
  assert.match(script, /if \(!w\) return;/);
  assert.match(script, /\$\("reset"\)\.addEventListener\("click", \(\) => \{\n\s*Object\.assign\(state, START\)/);
  const stored = script.split("\n").filter(line => line.includes("localStorage"));
  assert.ok(stored.length >= 2, "it reads and writes what the box keeps");
  for (const line of stored) assert.match(line, /try \{/, line);
  assert.match(script, /navigator\.clipboard\.writeText\(text\)\.then\(/);
  assert.match(script, /box\.select\(\)/);
  assert.doesNotMatch(script, /execCommand|window\.facilitator/, "the box's own storage and copying, and no widget needed");
  assert.doesNotThrow(() => new vm.Script(script));
  // the command that posts it is the plain one: its settings are kept by the box
  assert.match(part, /`facilitator magic m12 html --file page\.html`/);
  assert.doesNotMatch(part, /--widget/);
});

// the runbook says what the box gives a page and what the check does, in the box's own numbers
test("the runbook names the kit, the two marks, what is refused and what only warns, as the box does them", () => {
  const MB = api(), runbook = read("RUNBOOK.md");
  const part = runbook.slice(runbook.indexOf("### Pages that work on the phone and the Mac"), runbook.indexOf("\n### Widgets\n"));
  for (const heading of ["#### What the box gives a page", "#### Rules for a page", "#### A wide page or a part that scrolls sideways", "#### A starter page", "#### What the board checks when you post"])
    assert.ok(part.includes(heading), heading);
  for (const words of ["`localStorage` and `sessionStorage` work", "`data-box-keep=\"off\"`", "`navigator.clipboard.writeText(text)`", "`data-box=\"scroll\"`",
    "<meta name=\"box\" content=\"width=1440\">", "from 360 to 2000", "`facilitator magic m12 check --file page.html`", "--anyway \"a copy of the board, wide on purpose\"",
    "more than 4 pixels past the box at 340 pixels", "or none answering within 8 seconds", "\"check\": {\"ran\": false}", "A page over 1 MiB is refused"])
    assert.ok(part.includes(words), words);
  assert.deepEqual([MB.DESIGN_MIN, MB.DESIGN_MAX], [360, 2000]);
  assert.ok(part.includes("The box forces no button size and no single column"), "small buttons and side-by-side layouts are warnings");
  assert.ok(!/\u2014/.test(part), "no em dash");
  // what the runbook says is refused is what judge refuses, and no more
  const refused = MB.judge({ phone340: report({ spill: 5, W: 340 }) }).refuse.length + MB.judge({ mac205: report({ spill: 500, W: 205 }) }).refuse.length;
  assert.equal(refused, 1, "a spill of 5 px at 340 is refused and a spill at 205 is not");
  assert.equal(MB.judge({ phone340: report({ spill: 4, W: 340 }) }).refuse.length, 0, "4 px and under is not");
});

// a section of the list as the box script reads it, laid out from the drawer's top (no padding of
// its own here): its tickets end `end` under that top, and one longer than its window, which ends
// at `window`, scrolls. the script reads the section, never a row, which may be drawn lifted
const section = (end: number, window = Infinity) => ({ children: [{ offsetParent: {} }], style: {},
  scrollHeight: end, clientHeight: Math.min(end, window), scrollTop: 0,
  getBoundingClientRect: () => ({ top: 0, bottom: Math.min(end, window) }) });

test("both faces start at one height, with one gap above and below: the list is lifted by half its difference, the box follows", () => {
  const { ctx, tickets, pageEl, notch, box } = phoneBoxScript(read("m.html"));
  // the lift as the page's fitList writes it, read from the box script that says how far
  const lift = () => { ctx.fitList(true); return ctx.listLiftAt().toFixed(2) + "px"; };
  // the page's top 0 and padding 40, the room 400, the drawer's top at 50, the notch's foot at 30;
  // the list's last ticket ends 360 under the drawer's top with 7 spare under it, so the card
  // stands at 40 + 400 - 7 = 433. the list's first mark (14.9 under its top) is 34.9 under the
  // notch and its foot 23 above the card: it goes up 5.95 and both gaps are A = 28.95
  pageEl.style.paddingTop = "40px"; tickets.style!.top = "50px"; notch.getBoundingClientRect = () => ({ height: 30 });
  let ticketsEnd = 360;
  ctx.drawerPane = () => section(ticketsEnd);
  assert.equal(lift(), "5.95px");
  ticketsEnd = 100;
  assert.equal(lift(), "0.00px", "a list already nearer the notch than the card is not lowered");
  ticketsEnd = 360;
  // the box takes the list's place: its top edge (the first mark it draws, 0 under its top) at
  // the list's mark, so it is 14.9 lower in its own terms, 5.95 - 14.9 of lift. its bottom edge
  // is 89 under its top (its drawn foot, the white under its words included) and the card
  // stands .88 of A = 28.95 under that: a drop of 50 + 8.95 + 89 + .88 * 28.95 - 40, the spare
  // 400 less that
  const below = .88 * 28.95;
  ctx.drawerFace(true);
  assert.equal(lift(), "-8.95px");
  const marks = { list: 50 + 14.9 - 5.95, box: 50 + 0 + 8.95 };
  assert.ok(Math.abs(marks.list - marks.box) < 1e-9, "one top for both faces");
  assert.ok(Math.abs(ctx.listSlack() - (400 - (50 + 8.95 + 89 + below - 40))) < 1e-9, "the card stands .88 of A under the box's bottom edge");
  // whatever the words do inside it, the foot is the box's: a scrolling body changes nothing
  box.offsetHeight = 300;
  assert.ok(Math.abs(ctx.listSlack() - (400 - (50 + 8.95 + 300 + below - 40))) < 1e-9, "the box's own foot, not its words'");
  // a box tall enough to need the card further down than the room allows stops it there
  // (the box is never fitted so tall: see the next test)
  box.offsetHeight = 433;
  assert.equal(ctx.listSlack(), 0, "the card goes down no further than the room, as before");
  const page = read("m.html");
  // both sides' transforms carry the lift whole, however far out the drawer is, so it comes in
  // at the height it rests at and never rises or sinks as it comes or goes
  assert.equal((page.match(/calc\(-1 \* \(var\(--list-v\) \* var\(--list-drop, 0px\) \+ var\(--tik-lift, 0px\)\)\)/g) || []).length, 2,
    "both sides' transforms carry the whole lift");
  assert.ok(!/var\(--list-v\) \* \(var\(--list-drop, 0px\) \+ var\(--tik-lift, 0px\)\)/.test(page), "a transform scales the lift with the drawer");
  assert.match(page, /padding-top:max\(0px, calc\(env\(safe-area-inset-top, 0px\) - \$\{NOTCH_GAP\}px\)\)/, "the notch's foot is read from the safe area");
});

test("the drawer's lift is worked out before any run and every run carries it, so a drawer never moves once it has landed", () => {
  const page = read("m.html");
  const fit = page.slice(page.indexOf("function fitList(now, idle){"), page.indexOf("fitList(true);", page.indexOf("function fitList(now, idle){")));
  // with the drop, before the run is planned, and a refit glides it as it glides the drop
  assert.match(fit, /const lifted = listLift;\s*liftList\(listLiftAt\(\)\);\s*const drop = room - listSlack\(\)/);
  assert.match(fit, /fit: \[was, drop\], lift: \[lifted, listLift\]/);
  // the run out or back, and a refit, as keyframes: the drawer's transform is the stylesheet's,
  // the lift included, so where the keyframes end is where the sheet takes over
  const play = page.slice(page.indexOf("function playList(){"), page.indexOf("function paintMenu("));
  assert.match(play, /const place = run\.fit \? at => \[1, from \+ \(to - from\) \* at, up \+ \(upTo - up\) \* at\] : v => \[v, from, listLift\];/);
  assert.match(play, /play\(tickets, \(v, drop, lift\) => run\.boxFade \? \{ transform: `translate3d\(0px, \$\{px\(-\(v \* drop \+ lift\)\)\}, 0px\)`, opacity: 1 \} :\s*\(\{ transform: `translate3d\(\$\{px\(\(v - 1\) \* travel\)\}, \$\{px\(-\(v \* drop \+ lift\)\)\}, 0px\)`/);
  // the faces' swap: the drawer at the new face's lift from the first frame, the face going let
  // down by the lift's change (see the keys' test for the numbers)
  const swap = page.slice(page.indexOf("function drawerSwapFace("), page.indexOf("function drawerSwapFirstFrame("));
  assert.match(swap, /const lifted = listLift;\s*showFace\(\);/);
  assert.match(swap, /play\(tickets, frames\(ms, t => \(\{ transform: `translate3d\(0px, \$\{px3\(-\(drop\(t\) \+ listLift\)\)\}, 0px\)` \}\)\), ms, "backwards"\)/);
  assert.match(swap, /goingParts\.map\(el => play\(el, frames\(cut, t => face\(shut\.at\(t\), away, listLift - lifted\)\), cut, "both"\)\)/);
  // the box script says how far, from the one reading of the drawer a fit
  // makes, and no longer writes the lift after the drop
  assert.match(page, /listLiftAt = \(\) => reading\(\)\.lift;/);
  assert.match(page, /const reading = \(\) => fitting \? held \|\| \(held = place\(\)\) : place\(\);/);
  assert.ok(!/setProperty\("--tik-lift", at\.lift/.test(page), "the lift is written after the drop again");
});

test("a full list is lifted as a short one is, and the gap under the list is .704 of the gap over it and under the box .88, at every length", () => {
  const { ctx, tickets, pageEl, notch, box, parts } = phoneBoxScript(read("m.html"));
  const lift = () => { ctx.fitList(true); return ctx.listLiftAt().toFixed(2) + "px"; };
  const tiklist = parts.tiklist;
  // as above: the page's top 0 and padding 40, the room 400, the drawer's top at 50, the notch's
  // foot at 30. now a section that fills the list: nothing spare, so the card stands at 440, and
  // its last ticket runs to 500, past the foot of the window the tickets scroll in, at 380. the
  // list's foot is that window's: 10 over the card, its first mark 34.9 under the notch, so it
  // goes up (34.9 - 10) / 2 = 12.45 and its first mark is A = 22.45 under the notch
  pageEl.style.paddingTop = "40px"; tickets.style!.top = "50px"; notch.getBoundingClientRect = () => ({ height: 30 });
  ctx.spareRoom = 0; parts.listEnd = 380;
  ctx.drawerPane = () => section(500, 380);
  assert.equal(lift(), "12.45px");
  // the card stays at its lowest and the window reaches .296 of A further down, so its foot is
  // .704 of A over the card (the list's share, a fifth under the box's .88):
  // 440 - .704 * 22.45 - (50 - 12.45 + 380) = 6.645
  assert.ok(Math.abs(ctx.listSlack()) < 1e-9, "the card at its lowest under a full list");
  const reach = parseFloat(tiklist.style.marginBottom.match(/- ([\d.]+)px\)$/)[1]);
  assert.ok(Math.abs(reach - .296 * 22.45) < .01, `the list's reach ${reach}`);
  assert.equal(lift(), "12.45px", "read again with the reach on, the top does not move");
  // a short section is read as before, its last ticket over the window's foot, and lifted as
  // before; the card comes up .296 of A = 28.95 from where it stood: 7 + .296 * 28.95 spare
  ctx.spareRoom = 7; parts.listEnd = 1e9;
  ctx.drawerPane = () => section(360);
  assert.equal(lift(), "5.95px");
  const shortSlack = ctx.listSlack();
  assert.ok(Math.abs(shortSlack - (7 + .296 * 28.95)) < 1e-9, `the card .704 of A under a short list: ${shortSlack}`);
  assert.equal(tiklist.style.marginBottom, "", "a short list reaches no further");
  // the box out over the full list, with words far taller than the drawer: its top edge at the
  // list's first mark (50 + 14.9 - 12.45 = 52.45), and its height what leaves .88 of A = 22.45
  // over the card at its lowest (440): 440 - .88 * 22.45 - 52.45 = 367.794, short of the
  // drawer's 433, so the words scroll inside it
  ctx.spareRoom = 0; parts.listEnd = 380;
  ctx.drawerPane = () => section(500, 380);
  const rooms: number[] = [];
  ctx.MagicBox = { fit: (room: { width: number; height: number }, want?: MagicWant | null) => { rooms.push(room.height); return { width: room.width, height: Math.min(room.height, 2000) }; } };
  ctx.drawerFace(true);
  assert.ok(Math.abs(rooms.at(-1)! - 367.794) < 1e-9, `the box's room ${rooms.at(-1)}`);
  assert.ok(Math.abs(parseFloat(box.style.height) - 367.794) < 1e-9, "the box is fitted to it");
  // so drawn, the card goes to its lowest and stands .88 of A under the box's bottom edge
  box.offsetHeight = parseFloat(box.style.height);
  assert.ok(Math.abs(ctx.listSlack()) < 1e-9, "the card at its lowest");
  const boxTop = 50 - (12.45 - 14.9), cardTop = 40 + 400;
  assert.ok(Math.abs(.88 * (boxTop - 30) - (cardTop - (boxTop + box.offsetHeight))) < 1e-9, "the gap below .88 of the gap above");
  // a box that fits is its own height, under the cap
  ctx.MagicBox = { fit: (room: { width: number; height: number }, want?: MagicWant | null) => ({ width: room.width, height: Math.min(room.height, 89) }) };
  ctx.phoneMagicFit();
  assert.equal(box.style.height, "89px");
});

test("a pull from the right edge on a card with no box dips the card once, and nothing else does", () => {
  const { ctx, listeners, paneClasses } = phoneBoxScript(read("m.html"));
  const fire = (type: string, e: object) => { for (const l of listeners[type] || []) l.fn(e); };
  const at = (x: number, y = 400) => ({ touches: [{ clientX: x, clientY: y }], timeStamp: 0 });
  const dipped = () => { const d = paneClasses.has("nudge"); paneClasses.clear(); return d; };
  const pull = (x0: number, x1: number, y1?: number) => { fire("touchstart", at(x0)); fire("touchmove", at(x1, y1)); fire("touchend", { timeStamp: 0 }); return dipped(); };
  ctx.shownId = "b";
  assert.ok(pull(398, 300), "a swipe leftwards from the right edge");
  assert.ok(pull(398, 300), "and again, a dip each swipe");
  fire("touchstart", at(398)); fire("touchmove", at(300)); assert.ok(dipped());
  fire("touchmove", at(250)); assert.ok(!dipped(), "one dip a swipe");
  fire("touchend", { timeStamp: 0 });
  fire("touchstart", at(398)); fire("touchend", { timeStamp: 0 });
  assert.ok(!dipped(), "a tap at the edge");
  assert.ok(!pull(398, 400), "a pull rightwards");
  assert.ok(!pull(398, 396, 520), "a pull downwards");
  assert.ok(!pull(398, 394), "a finger that has not gone 6px");
  assert.ok(!pull(10, 100), "the left edge's pull");
  assert.ok(!pull(300, 200), "a swipe that does not begin at the edge");
  ctx.homeOpen = true;
  assert.ok(!pull(398, 300), "Home is on show");
  ctx.homeOpen = false; ctx.shownId = "a";
  assert.ok(!pull(398, 300), "a card with a box brings the drawer out and does not dip");
  ctx.shownId = "b";
  const mouse = (type: string, x: number) => fire(type, { button: 0, clientX: x, clientY: 400, timeStamp: 5000 });
  mouse("mousedown", 398); mouse("mousemove", 300); mouse("mouseup", 300);
  assert.ok(dipped(), "the mouse follows the same rule, once its touch's leftovers are past");
});

// the phone's box script with every box a picture: what it fetched or loaded
// (asked), and pictures that come only when the test lets them (slow), each
// read as 640 x 400. a picture is loaded from its own address, never fetched
// into a copy of the page's own
function phoneBoxPictures({ slow = false } = {}) {
  const page = phoneBoxScript(read("m.html"), { drawn: false });
  const { ctx } = page;
  const asked: string[] = [], waiting: (() => void)[] = [];
  ctx.fetch = url => {
    asked.push(url);
    if (url.startsWith("/magic/img")) return Promise.reject(new Error("a picture fetched into a copy: " + url));
    const id = new URL(url, "http://phone").searchParams.get("box");
    const rev = ctx.lastState.boxes.find(b => b.id === id)!.magic!.rev;
    return Promise.resolve({ ok: true, json: async () => ({ box: id, rev, kind: "image", src: `/magic/img?box=${id}&rev=${rev}` }) });
  };
  ctx.Image = class {
    declare onload?: () => void;
    set src(url: string) {
      asked.push(url);
      const load = () => this.onload && this.onload();
      if (slow) waiting.push(load); else Promise.resolve().then(load);
    }
    decode() { return Promise.resolve(); } get naturalWidth() { return 640; } get naturalHeight() { return 400; }
  };
  const fetched: (kind: string) => (string | null)[] = kind => asked.filter(u => u.startsWith("/magic/" + kind)).map(u => new URL(u, "http://phone").searchParams.get("box"));
  const near = (build: string[], keep = build) => { ctx.nearbyCards = () => ({ build: new Set(build), keep: new Set(keep) }); };
  const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
  const land = async () => { while (waiting.length) waiting.shift()!(); await tick(); };
  return { ...page, asked, fetched, near, tick, land };
}

test("the phone fetches boxes only for the cards it builds, once for each revision, and lets go of the ones it no longer keeps", async () => {
  const { ctx, PB, draws, fetched, near, tick } = phoneBoxPictures();
  const card = (id: string, more = {}): MagicBoxUnitPhoneCard => ({ id, project: "p", done: false, magic: { open: true, rev: 1 }, ...more });
  ctx.lastState = { boxes: ["a", "b", "c", "d", "e", "f", "g"].map(id => card(id)).concat(
    card("shut", { magic: { open: false, rev: 1 } }), card("done", { done: true }), card("other", { project: "q" }),
    { id: "none", project: "p", done: false }) };
  // b on show, a and c beside it (and cards that have no open box of this project's)
  ctx.shownId = "b";
  near(["a", "b", "c", "shut", "done", "other", "none"], ["a", "b", "c", "d", "g"]);
  ctx.reachCards();
  await tick();
  assert.deepEqual(fetched("body").sort(), ["a", "b", "c"], "only the open boxes of the cards it builds");
  assert.deepEqual(fetched("img").sort(), ["a", "b", "c"], "and their pictures with them");
  // the next readings build the same cards: nothing is fetched again
  ctx.reachCards(); ctx.reachCards();
  await tick();
  assert.equal(fetched("body").length, 3, "a box was fetched again at the same revision");
  // a new revision on a card beside it: that box alone, once, and its old picture let go
  const oldC = PB.bodies.get("c");
  assert.ok(oldC.seen, "a picture fetched was not kept");
  ctx.lastState.boxes.find(b => b.id === "c")!.magic = { open: true, rev: 2 };
  ctx.reachCards(); ctx.reachCards();
  await tick();
  assert.deepEqual(fetched("body").sort(), ["a", "b", "c", "c"]);
  assert.equal(oldC.seen, null, "the old revision's picture was kept");
  assert.equal(PB.bodies.get("c").seen.src, "/magic/img?box=c&rev=2", "the new revision's picture");
  // the card on show's box is drawn at once, picture and size in hand, the
  // picture shown from its own address, which the server sandboxes
  ctx.select();
  assert.equal(draws.length, 1, "the box waited for a fetch it already had");
  assert.deepEqual([...draws[0][1].natural], [640, 400]);
  assert.equal(draws[0][1].src, "/magic/img?box=b&rev=1", "the picture is shown from a copy of the page's own");
  // a swipe to c: d is built and fetched, a leaves the cards kept and is let go; f, never
  // near, and g, kept but never built, are never fetched
  const oldA = PB.bodies.get("a");
  ctx.shownId = "c";
  near(["b", "c", "d"], ["b", "c", "d", "e"]);
  ctx.select();
  assert.equal(draws.length, 2, "the card beside it was not drawn at once");
  ctx.reachCards();
  await tick();
  assert.deepEqual(fetched("body").sort(), ["a", "b", "c", "c", "d"]);
  assert.ok(!PB.bodies.has("a"), "a card no longer kept still holds its box");
  assert.equal(oldA.seen, null, "its picture was kept");
  assert.ok(!fetched("body").some(id => ["e", "f", "g", "shut", "done", "other", "none"].includes(id!)), "a box fetched for a card never built");
  // while a pull or a swipe is going, the building waits, and the fetching with it
  ctx.pullGoing = () => true;
  near(["c", "d", "e"]);
  ctx.reachCards();
  await tick();
  assert.equal(fetched("body").length, 5, "a box was fetched during a pull");
  ctx.pullGoing = () => false;
  ctx.reachCards();
  await tick();
  assert.deepEqual(fetched("body").sort(), ["a", "b", "c", "c", "d", "e"]);
  // nothing was ever fetched for another card, and the page's own reading fetches no box
  ctx.apply({});
  await tick();
  assert.equal(fetched("body").length, 6);
});

test("the card on show's box is fetched first, and the cards beside it wait for it", async () => {
  const { ctx, fetched, near, tick, land } = phoneBoxPictures({ slow: true });
  ctx.lastState = { boxes: ["a", "b", "c"].map(id => ({ id, project: "p", done: false, magic: { open: true, rev: 1 } })) };
  near(["b", "a", "c"]);
  ctx.select();
  ctx.reachCards();
  await tick();
  assert.deepEqual(fetched("body"), ["a"], "a card beside it shared the line with the box on show");
  assert.deepEqual(fetched("img"), ["a"]);
  await land();
  assert.deepEqual(fetched("body").sort(), ["a", "b", "c"], "the cards beside it were not fetched once it was in");
  ctx.reachCards();
  await land();
  assert.equal(fetched("body").length, 3);
});

test("a box not ready yet is held: the drawer never comes out tall and blank, and it comes out at its own size once its picture is in", async () => {
  const fire = (ctx: unknown, listeners: Record<string, MagicBoxUnitWindowListener[]>, type: string, e: object) => { for (const l of listeners[type] || []) l.fn(e); };
  const at = (x: number, y = 400) => ({ touches: [{ clientX: x, clientY: y }], timeStamp: 0 });
  const press: (ctx: MagicBoxUnitPhoneContext) => boolean = ctx => { const e = { prevented: false, preventDefault() { this.prevented = true; } }; ctx.phoneShortcutActions.boxDrawer(e); return e.prevented; };
  // a pull from the right edge as the card arrives, before its picture is in
  let p = phoneBoxPictures({ slow: true });
  p.ctx.select();
  await p.tick();
  fire(p.ctx, p.listeners, "touchstart", at(398));
  assert.ok(!p.classes.has("boxface") && p.tickets.dataset.side === "left", "the drawer took the box's face before it was ready");
  fire(p.ctx, p.listeners, "touchmove", at(300));
  fire(p.ctx, p.listeners, "touchend", { timeStamp: 0 });
  assert.ok(!p.calls.some(c => String(c).startsWith("show")), "the drawer came out with nothing to show");
  assert.ok(!p.paneClasses.has("nudge"), "the card dipped as if it had no box");
  assert.equal(p.draws.length, 0);
  await p.land();
  assert.deepEqual(p.calls.filter(c => String(c).startsWith("show")), ["show box from the right"], "the held box did not come out");
  assert.deepEqual([...p.draws.at(-1)![1].natural], [640, 400], "it came out without its picture's size");
  // the key as the card arrives: held the same way, and it comes out once
  p = phoneBoxPictures({ slow: true });
  p.ctx.select();
  await p.tick();
  assert.equal(press(p.ctx), true, "the key was left to type a period");
  assert.ok(!p.calls.some(c => String(c).startsWith("show")) && !p.paneClasses.has("nudge"));
  await p.land();
  assert.deepEqual(p.calls.filter(c => String(c).startsWith("show")), ["show box from the right"]);
  // the key again lets it go, and so does a touch anywhere else, the list, or another card
  for (const letGo of [
    p => press(p.ctx),
    p => fire(p.ctx, p.listeners, "touchstart", at(200)),
    p => p.ctx.openDrawer(),
    p => { p.ctx.shownId = "b"; p.ctx.select(); p.ctx.shownId = "a"; },
  ] satisfies ((p: ReturnType<typeof phoneBoxPictures>) => unknown)[]) {
    p = phoneBoxPictures({ slow: true });
    p.ctx.select();
    await p.tick();
    press(p.ctx);
    letGo(p);
    await p.land();
    assert.ok(!p.calls.some(c => String(c).startsWith("show box")), "a box let go came out: " + letGo);
  }
});

// the phone's box script on a card whose box holds an agent's page, with the
// page's body coming when the test says (answer) and timers the test runs (due:
// those waiting, by how long they were set for). a touch is fired at the window,
// where the page hears it. the page is heavy, past PB_HEAVY, unless it is given
const HEAVY_HTML = "<p>a heavy page</p>" + "<!--" + "x".repeat(100000) + "-->";
function phoneHeavyPage(html = HEAVY_HTML) {
  const p = phoneBoxScript(read("m.html"), { drawn: false });
  const { ctx } = p;
  ctx.lastState = { boxes: [{ id: "a", project: "p", done: false, magic: { open: true, rev: 1, kind: "html" } },
    { id: "b", project: "p", done: false }] };
  const answers: (() => void)[] = [];
  ctx.fetch = () => new Promise(r => {
    answers.push(() => r({ ok: true, json: async () => ({ box: "a", rev: 1, kind: "html", html }) }));
  });
  const timers = new Map<number, { f: () => void; ms: number }>();
  let n = 0;
  ctx.setTimeout = (f: () => void, ms = 0) => { timers.set(++n, { f, ms }); return n; };
  ctx.clearTimeout = (id: number) => { timers.delete(id); };
  const due = () => [...timers.values()].map(t => t.ms);
  const run = () => { const all = [...timers.values()]; timers.clear(); for (const t of all) t.f(); };
  const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
  const answer = async () => { answers.shift()!(); await tick(); };
  const touch = (type: string) => { for (const l of p.listeners[type] || []) l.fn({ touches: type === "touchend" ? [] : [{ clientX: 200, clientY: 400 }], timeStamp: 0 }); };
  const key = () => p.ctx.phoneShortcutActions.boxDrawer({ preventDefault() {} });
  return { ...p, due, run, answer, touch, key };
}

test("on the phone a card's page comes out at once, showing it is on its way, before its body has come over the line", async () => {
  const p = phoneHeavyPage();
  p.ctx.select();
  assert.equal(p.draws.length, 1, "the box waited for its body to be drawn");
  assert.deepEqual([p.draws[0][0].kind, p.draws[0][0].box, p.draws[0][2]], ["html", "a", true]);
  assert.ok(p.boxClasses.has("loading"), "the box did not show its page on its way");
  // the key (or a pull from the right edge) brings it out at once, not held for the body
  p.key();
  assert.deepEqual(p.calls.filter(c => String(c).startsWith("show")), ["show box from the right"], "the box was held back");
  assert.equal(p.pages.made.length, 0);
  // the body comes while the box is out, where the person waits for it: its page is made at once
  await p.answer();
  assert.deepEqual(p.due(), [0]);
  p.run();
  assert.deepEqual(p.pages.made.map(b => b.html), [HEAVY_HTML]);
  assert.ok(p.boxClasses.has("loading"), "the box stopped showing its page on its way before the page had loaded");
  // the page says its word: the box shows it
  p.pages.loaded.add(p.PB.view.page);
  p.pages.hooks!.loaded!();
  assert.ok(!p.boxClasses.has("loading"), "the box still showed its page on its way once it had loaded");
  assert.equal(p.pages.hooks!.keepLoaded, true, "a page still loading is kept as its card goes");
});

test("on the phone a card's page is made only once the card has settled, so a swipe never waits on it", async () => {
  // the drawer shut: the body has come, and the page waits half a second after the card came on show
  let p = phoneHeavyPage();
  p.ctx.select();
  await p.answer();
  assert.deepEqual(p.due(), [500]);
  assert.equal(p.pages.made.length, 0, "the page was made as its card came on show");
  // every touch puts it off again: a finger down, moving and lifted, as a swipe is
  for (const type of ["touchstart", "touchmove", "touchmove", "touchend"]){
    p.touch(type);
    assert.deepEqual(p.due(), [500], "a touch left the page to be made: " + type);
    assert.equal(p.pages.made.length, 0);
  }
  p.run();
  assert.equal(p.pages.made.length, 1, "the page was never made once the card had settled");
  // a swipe or a pull still running when it is due: it waits for them
  p = phoneHeavyPage();
  p.ctx.select();
  await p.answer();
  p.ctx.pullGoing = () => true;
  p.run();
  assert.deepEqual([p.pages.made.length, p.due()], [0, [100]]);
  p.ctx.pullGoing = () => false;
  p.run();
  assert.equal(p.pages.made.length, 1);
  // the card left before it settled: its page is never made
  p = phoneHeavyPage();
  p.ctx.select();
  await p.answer();
  p.ctx.shownId = "b";
  p.ctx.select();
  p.run();
  assert.equal(p.pages.made.length, 0, "a page was made for a card already left");
  assert.ok(!p.boxClasses.has("loading"));
  // the box brought out while its page waits: it is made as the drawer sets out
  p = phoneHeavyPage();
  p.ctx.select();
  await p.answer();
  p.tickets.classList.add("boxface");
  p.ctx.runMenu(p.tickets, 1);
  assert.deepEqual(p.due(), [0]);
});

test("on the phone a light page is made as its body comes, as every page was, so the box comes out at its own height", async () => {
  const p = phoneHeavyPage("<p>a light page</p>");
  p.ctx.select();
  // before its body comes it is shown on its way, as a heavy one is
  assert.ok(p.boxClasses.has("loading"));
  await p.answer();
  assert.deepEqual(p.pages.made.map(b => b.html), ["<p>a light page</p>"], "a light page waited for the card to settle");
  assert.equal(p.draws[p.draws.length - 1][2], false);
  assert.deepEqual(p.due(), [], "a light page set the card's settling going");
  // a touch leaves it alone
  p.touch("touchstart");
  assert.deepEqual([p.pages.made.length, p.due()], [1, []]);
  p.pages.loaded.add(p.PB.view.page);
  p.pages.hooks!.loaded!();
  assert.ok(!p.boxClasses.has("loading"));
  // the line between them, in m.html
  assert.match(read("m.html"), /const PB_SETTLE_MS = 500, PB_HEAVY = 100000;/);
  assert.match(read("m.html"), /PB\.view\.draw\(box, have\.seen, box\.kind === "html" && \(box\.html \|\| ""\)\.length > PB_HEAVY\);/);
});

test("the Mac box's words can be selected and copied, and command+a picks only them", () => {
  const html = read("index.html");
  const optIn = html.match(/\.reply, \.mreply[^{]*\{\s*-webkit-user-select:text; user-select:text;/);
  assert.ok(optIn && /#magicbox \.mbtext/.test(optIn[0]), "the box's words opt back in to selection");
  assert.ok(/getSelection\(\)\.selectAllChildren\(words\)/.test(html), "command+a selects the box's words alone");
});

test("the Mac's box hides every scrollbar and a page wider than it scrolls sideways; the phone's page is as it was", () => {
  const MB = api();
  const mac = MB.pageDoc("<p>x</p>", "w", true), phone = MB.pageDoc("<p>x</p>", "w", false);
  assert.ok(mac.includes("<style>*{scrollbar-width:none}*::-webkit-scrollbar{display:none}html{overflow-x:auto}</style>"));
  assert.ok(mac.indexOf("<style>") < mac.indexOf("<p>x</p>"), "the agent's styles come after");
  // auto, not hidden: what runs past the box's right edge is scrolled to, not
  // clipped. and not visible either: a non-visible root keeps a body's own
  // overflow on the body, as hidden did, so a page that fits is laid out as before
  const rule = mac.match(/html\{overflow-x:([a-z]+)\}/g);
  assert.deepEqual(rule, ["html{overflow-x:auto}"], "one sideways rule, and it scrolls");
  assert.ok(!/overflow-x:hidden|overflow:hidden/.test(mac.slice(0, mac.indexOf("<p>x</p>"))), "nothing of the board's clips the page");
  assert.ok(!/scrollbar|html\{overflow-x/.test(phone), "the phone's page is unchanged");
  assert.ok(!/scrollbar|html\{overflow-x/.test(MB.pageDoc("<p>x</p>", "w", false, true)), "and so is the phone's tall page");
  const html = read("index.html");
  // the box's own body still never scrolls sideways: the page scrolls inside its frame, which fills it
  assert.match(html, /#magicbox, #magicbox \*\{scrollbar-width:none\}\s*#magicbox::-webkit-scrollbar, #magicbox \*::-webkit-scrollbar\{display:none\}\s*#magicbox \.mbbody\{overflow-x:hidden\}/);
  assert.match(read("card-tokens.css"), /\.magicbox \.mbframe\{display:block; width:100%; height:100%;/);
  // the runbook gives agents the box's real width: full size beside the board's
  // card, down to the narrowest box still shown, half the card's height tall
  assert.equal(Math.round(CARD.height * WIDE), 386);
  assert.equal(Math.round(CARD.height / 2 * SHAPE), 205);
  assert.match(read("RUNBOOK.md"), /The box is narrow: on the Mac board a page is laid out between about 205 and 386 pixels wide \(386 when/);
});

test("on the phone the box's page is held still in its frame, so a drag over it scrolls the box", () => {
  const MB = api();
  // the page says where its words and pictures end, short of a last margin
  // under them, so it stood a few pixels taller than the frame it is laid out
  // in; on the iPhone a drag went to those pixels, sprang back, and the box
  // stayed at its top (Nov 16 and Nov 19 recordings, reproduced in WebKit)
  const still = "<style>html{overflow:hidden!important}</style>";
  const tall = MB.pageDoc('<style>html{overflow-y:scroll}</style><p>x</p>', "w", false, true);
  assert.ok(tall.includes(still), "the phone's page cannot scroll in its frame");
  assert.ok(tall.indexOf(still) < tall.indexOf("<p>x</p>"), "it stands ahead of the agent's own page");
  assert.ok(/!important/.test(still), "and an agent's own root scroll does not undo it");
  // the Mac's page scrolls in its own frame as it always did, and a plain one is left alone
  for (const doc of [MB.pageDoc("<p>x</p>", "w", true), MB.pageDoc("<p>x</p>", "w")])
    assert.ok(!doc.includes("overflow:hidden"), "only the phone's page is held still");
  // held still, a page wider than the phone's box no longer scrolls sideways
  // there, and the runbook says so to the agents who write the pages
  assert.match(read("RUNBOOK.md"), /On the Mac board a page wider than the box scrolls sideways inside it, and on the phone the part past the box's edge cannot be reached at all/);
});

test("on the phone a page taller than the box is laid out at its own height, takes a finger itself and the box scrolls it", () => {
  const MB = api();
  // the phone's page says its height and nothing more: no keys relayed, no calm
  const tall = MB.pageDoc("<p>x</p>", "w", false, true);
  assert.match(tall, /parent\.postMessage\(W \+ ' ' \+ h, '\*'\)/);
  assert.ok(!/ArrowLeft|' create'|scrollbar/.test(tall));
  assert.match(read("m.html"), /PB\.view = magicView\(PB\.el, \{ placed: \(\) => phoneMagicFit\(\), tall: true,/);
  // a second tap on the page never zooms the phone page, ahead of the agent's
  // own styles; the Mac's page and a page with neither are left as they were
  const taps = "<style>*{touch-action:manipulation}</style>";
  assert.ok(tall.includes(taps) && tall.indexOf(taps) < tall.indexOf("<p>x</p>"));
  assert.ok(!MB.pageDoc("<p>x</p>", "w", true).includes("touch-action") && !MB.pageDoc("<p>x</p>", "w").includes("touch-action"));
  // the sheet: frame and a site's cover as tall as the page, never shorter
  // than the box. an agent's page wears no cover, which no finger takes off
  const m = read("m.html");
  assert.match(m, /#mbface \.mbframe, #mbface \.mbcover\{height:max\(100%, var\(--mb-page, 0px\)\)\}\s*#mbface \.mbcover\{bottom:auto\}/);
  assert.match(m, /#mbface \.mbbody\[data-kind="html"\] > \.mbcover\{display:none\}/);
  assert.ok(!/#mbface[^{}]*\[data-kind="url"\][^{}]*\.mbcover\{display:none\}/.test(m), "a site keeps its cover");
  // and the view: the height the page says goes on the body, a new page starts
  // from none, and a page that keeps growing past its frame by the same amount is stopped
  const body: MagicBoxUnitTallBody = { style: { props: {}, setProperty(k, v) { this.props[k] = v; }, removeProperty(k) { delete this.props[k]; } },
    textContent: "", dataset: { kind: "html" }, append() {}, addEventListener() {}, querySelector() { return null; } };
  const el = { querySelector: s => s === ".mbbody" ? body : null, lastElementChild: null } satisfies MagicBoxUnitStandIn;
  let onMessage: MagicBoxUnitOnMessage | null = null;
  const frames: unknown[] = [];
  const ctx = vm.createContext({
    MagicBox: MB, document: { activeElement: null }, getComputedStyle: () => ({ getPropertyValue: () => "0" }), setTimeout() {}, Date,
    addEventListener: (type, f) => { if (type === "message") onMessage = f; },
    h: () => { const f = { setAttribute() {}, addEventListener() {}, clientHeight: 500, contentWindow: {} }; frames.push(f); return f; },
  } satisfies MagicBoxUnitSandbox);
  vm.runInContext(read("card-logic.js").match(/function magicView\(el, hooks = \{\}\)\{[\s\S]*?\n  return view;\n\}/)![0] + ";this.magicView = magicView;", ctx);
  let placed = 0;
  const view = ctx.magicView(el, { tall: true, placed: () => placed++ });
  view.draw({ kind: "html", html: "<p>x</p>" });
  const run = view.page, say: (h: number) => void = h => onMessage!({ source: run.frame.contentWindow, data: run.word + " " + h });
  assert.match(run.frame.srcdoc, /new ResizeObserver\(say\)/, "the phone's frame is asked its height");
  say(2400);
  assert.equal(body.style.props["--mb-page"], "2400px", "laid out as tall as it says");
  assert.equal(placed, 1);
  // the frame grown to it: a picture arriving makes it taller again
  run.frame.clientHeight = 2400; say(2700);
  assert.equal(body.style.props["--mb-page"], "2700px");
  // a page that follows its frame (a full height in it) stops growing
  run.frame.clientHeight = 2700; say(2740);
  run.frame.clientHeight = 2740; say(2780);
  run.frame.clientHeight = 2780; say(2820);
  assert.equal(body.style.props["--mb-page"], "2780px", "a page chasing its own frame is held");
  view.draw({ kind: "html", html: "<p>y</p>" });
  assert.equal(body.style.props["--mb-page"], undefined, "a new page starts at the box's own height");
});

// ---- the box expanded ---------------------------------------------------------
// a green button at the other end of the box's bar from the cross, the top right
// on the board and the bottom right on the phone, expands the box over the
// dimmed board: nine tenths of the Mac's window, in the middle, and the
// phone's whole screen, its buttons where they stand at 95% of it, with what
// it holds laid out again at that size. the same button, Escape or a click on
// the shade puts it back
const flat: (o: unknown) => any = o => JSON.parse(JSON.stringify(o));

test("expanded, the box is nine tenths of the Mac's window, and its buttons stand at 95% of the phone's screen, in the middle", () => {
  const { BIG, grow } = api();
  assert.equal(BIG.mac, 0.9);
  assert.equal(BIG.phone, 0.95);
  const mac = flat(grow({ left: 0, top: 0, width: 1512, height: 982 }, BIG.mac));
  assert.ok(close(mac.width, 1360.8) && close(mac.height, 883.8), "nine tenths each way");
  assert.ok(close(mac.left, 75.6) && close(mac.top, 49.1), "the same margin either side");
  const phone = flat(grow({ left: 0, top: 0, width: 375, height: 812 }, BIG.phone));
  assert.ok(close(phone.width, 356.25) && close(phone.height, 771.4));
  assert.ok(close(phone.left, 9.375) && close(phone.top, 20.3));
  // a room that does not start at the window's corner keeps the box in its own middle
  const off = flat(grow({ left: 100, top: 40, width: 1000, height: 600 }, BIG.mac));
  assert.ok(close(off.left + off.width / 2, 600) && close(off.top + off.height / 2, 340));
});

test("on the phone the expanded box's buttons keep inside the safe areas, clear of the notch and the home bar", () => {
  const { BIG, grow } = api();
  const screen = { left: 0, top: 0, width: 375, height: 812 }, safe = { left: 0, top: 50, width: 375, height: 812 - 50 - 34 };
  const at = flat(grow(screen, BIG.phone, false, safe));
  assert.ok(close(at.left, 9.375) && close(at.width, 356.25), "across, 95% of the screen");
  assert.equal(at.top, 50, "under the notch");
  assert.equal(at.top + at.height, 812 - 34, "over the home bar");
  const whole = grow(screen, BIG.phone, false, screen), exact = grow(screen, BIG.phone);
  for (const k of ["left", "top", "width", "height"] as const) assert.ok(close(whole[k], exact[k]), "no safe areas, 95% exactly: " + k);
});

test("a site that will not be framed stays a square when expanded on the Mac, as large as the shorter side allows, in the middle", () => {
  const { BIG, grow } = api();
  const at = flat(grow({ left: 0, top: 0, width: 1512, height: 982 }, BIG.mac, true));
  assert.ok(close(at.width, 883.8) && close(at.height, 883.8));
  assert.ok(close(at.left + at.width / 2, 756) && close(at.top + at.height / 2, 491));
  const phone = flat(grow({ left: 0, top: 0, width: 375, height: 812 }, BIG.phone, true, { left: 0, top: 50, width: 375, height: 728 }));
  assert.ok(close(phone.width, 356.25) && close(phone.height, 356.25));
  assert.ok(close(phone.top + phone.height / 2, 50 + 728 / 2), "in the middle of the safe part");
  // the phone's own box fills its screen whatever it holds, and asks for no square
  assert.match(read("m.html"), /MagicBox\.grow\(\{ left: 0, top: 0, width: innerWidth, height: innerHeight \}, MagicBox\.BIG\.phone,\s*false,/);
});

test("expanded on the phone, the box is the whole screen: square corners, no edge or shadow, its buttons where they stood, laid out as the move's last frame draws it", () => {
  const page = read("m.html"), sty = code(page.slice(page.lastIndexOf("<style>"), page.lastIndexOf("</style>")));
  // nothing is eased as a registered number: the move eases the box's own rectangle (phoneMagicMove)
  assert.ok(!/--mb-full/.test(page), "no number eased through the box");
  // on the way, what it holds is cut to the box's corners, which ease to square on their own
  assert.match(sty, /\n  #mbface:is\(\.big, \.moving\) :is\(\.mbbody, \.mbbar\)\{border-radius:0\}/);
  // landed (.full), square, no edge, no shadow
  assert.match(sty, /\n  #mbface\.full\{--mb-round:0px; border-width:0; box-shadow:none\}/);
  // the drawer's own corner is the one it comes back to
  assert.match(sty, /#mbface\{display:none;[^}]*--mb-round:calc\(12 \* var\(--u\)\)/);
  // the bar pads out from the screen's sides and foot to where its buttons stood, and grows by the foot's share
  const bar = sty.match(/\n  #mbface\.full \.mbbar\{([^}]*)\}/);
  assert.ok(bar, "the landed bar has no rule of its own");
  const decl = bar[1].replace(/\s+/g, " ");
  assert.match(decl, /^height:calc\(var\(--mb-bar\) \+ var\(--mb-big-b, 0px\)\);/);
  assert.match(decl, /padding:0 calc\(var\(--mb-gap\) \+ var\(--mb-big-r, 0px\)\) var\(--mb-big-b, 0px\) calc\(var\(--mb-gap\) \+ var\(--mb-big-l, 0px\)\)$/);
  // words, a page and a site start under the status bar; a picture fills to the top
  assert.match(sty, /\n  #mbface\.full \.mbbody\{margin-top:calc\(var\(--mb-air\) \+ env\(safe-area-inset-top, 0px\)\)\}/);
  assert.match(sty, /\n  #mbface\.full \.mbbody:is\(\[data-kind="html"\], \[data-kind="url"\]\):has\(> \.mbframe\)\{margin-top:env\(safe-area-inset-top, 0px\)\}/);
  assert.match(sty, /\n  #mbface\.full \.mbbody:is\(\[data-kind="image"\], \.alone\)\{margin-top:0\}/);
  // the box is placed on its screen once landed, and its buttons' insets read off where the 95% box stood
  const place = page.match(/function phoneMagicPlaceBig\(\)\{[\s\S]*?\n\}/)![0];
  assert.match(place, /left: "0px", top: screen\.top \+ "px", width: innerWidth \+ "px", height: screen\.height \+ "px"/);
  // its screen is the whole screen, and with a keyboard up the part the keyboard leaves, where the page's shell stands
  const screen = page.match(/function phoneMagicScreen\(\)\{[\s\S]*?\n\}/)![0];
  assert.match(screen, /const kb = appliedObstruction && appliedTop !== null;\n  return \{ top: kb \? appliedTop : 0, height: kb \? appliedVvHeight : innerHeight \};/);
  for (const side of ["l", "r", "b"]) assert.ok(place.includes('s.setProperty("--mb-big-' + side + '", '), side);
  assert.match(page.match(/function phoneMagicSafe\(\)\{[\s\S]*?\n\}/)![0], /border-top:var\(--edge\) solid transparent/);
  // the move's last frame is that box: the screen with its edge line past it, the status bar's height
  // and the bar's extra foot as padding, the buttons moved to where they stand, nothing else laid out again
  const travel = page.match(/function phoneMagicTravel\(\)\{[\s\S]*?\n\}/)![0];
  assert.match(travel, /top: screen\.top - edge \+ "px", width: innerWidth \+ 2 \* edge \+ "px", height: screen\.height \+ 2 \* edge \+ "px"/);
  assert.match(travel, /borderRadius: "0px", borderColor: "transparent"/);
  assert.match(travel, /paddingTop: PB\.view\.body\.matches\('\[data-kind="image"\], \.alone'\) \? "0px" : safe\.top \+ "px", paddingBottom: big\("b"\) \+ "px"/);
  assert.match(travel, /grow: \{ left: -big\("r"\) \+ "px" \}, close: \{ left: big\("l"\) \+ "px" \}/);
  // the Mac's box is left as it was
  assert.ok(!/--mb-full|--mb-big-/.test(read("index.html") + read("card-tokens.css") + read("magic-box.js")));
});

test("the green button mirrors the cross at the bar's other end: its seat, ink, shade, outline and reach, in a soft green", () => {
  const sheet = boxSheet();
  const rule: (sel: string) => string = sel => sheet.match(new RegExp("\\n" + sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}"))![1].replace(/\s+/g, " ");
  const cross = rule(".magicbox .mbclose"), grow = rule(".magicbox .mbgrow");
  for (const part of ["position:relative", "flex:none", "display:grid", "place-items:center", "width:var(--mb-x)",
    "height:var(--mb-x)", "padding:0", "border:none", "border-radius:50%", "color:#1e1e1e", "cursor:pointer"])
    assert.ok(cross.includes(part) && grow.includes(part), part);
  assert.match(grow, /background:var\(--mb-green\)/);
  assert.match(grow, /margin-left:auto/, "it stands at the bar's right, and the cross stays at its left");
  assert.doesNotMatch(cross + grow, /[; ]order:/, "the markup's order is the eye's, with nothing reseating either");
  assert.match(sheet, /\.magicbox \.mbgrow:hover, \.magicbox \.mbgrow:active\{background:color-mix\(in srgb, #000 var\(--press\), var\(--mb-green\)\)\}/);
  assert.match(sheet, /\.magicbox \.mbgrow:focus-visible\{outline:2px solid var\(--line\); outline-offset:1px\}/);
  assert.match(sheet, /\.magicbox :is\(\.mbclose, \.mbgrow\) svg\{/, "its mark is not drawn as the cross's is");
  assert.match(sheet, /\.magicbox \.mbgrow::after\{content:""; position:absolute; inset:-8px\}/);
  // the bar's buttons start at its left, where the cross stands
  assert.match(sheet.match(/\.magicbox \.mbbar\{([^}]*)\}/)![1], /justify-content:flex-start/);
  // a soft green: light, more green than red or blue, and never the accent purple
  const green = sheet.match(/--mb-green:#([0-9A-F]{6});/i)![1];
  const [r, g, b] = [0, 2, 4].map(i => parseInt(green.slice(i, i + 2), 16));
  assert.ok(g > r + 40 && g > b + 30, "green");
  assert.ok((Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255 > 0.6, "pastel, as light as the cross's soft red");
  assert.ok(!/432BFF/i.test(sheet), "never the accent purple");
  // on the phone it is the cross's mirror at the bottom right corner, the
  // bar's sides padded alike and nothing moving either seat on its own
  const phone = read("m.html");
  assert.doesNotMatch(phone, /#mbface \.mbbar\{padding:/, "the phone's bar pads itself apart from the sheet's sides");
  assert.ok(!/#mbface[^{]*\.mb(close|grow)[^{]*\{/.test(phone), "the phone moves a seat of its own");
});

// the shared view, its marks and its expand, on stand-ins
function expandView(hooks = {}) {
  const logic = read("card-logic.js");
  const src = logic.slice(logic.indexOf("const MAGIC_CROSS = "), logic.indexOf("// a site's name as the site gives it"))
    + logic.slice(logic.indexOf("function magicView("), logic.indexOf("\n}\n", logic.indexOf("function magicView(")) + 3);
  const classes = new Set<string>(), body: MagicBoxUnitExpandBody = { dataset: {}, addEventListener() {}, querySelector: () => null,
    style: { props: {}, setProperty(k, v) { this.props[k] = v; }, getPropertyValue(k) { return this.props[k] || ""; } } };
  const grow = { innerHTML: "", label: "", tip: "", setAttribute(k: string, v: string) {
    if (k === "aria-label") grow.label = v;
    if (k === "data-tip") grow.tip = v;
  } };
  const el: { classList: { toggle: (c: string, on?: boolean) => unknown }; querySelector: (s: string) => unknown } = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    querySelector: s => s === ".mbbody" ? body : s === ".mbgrow" ? grow : { innerHTML: "" } };
  const ctx = vm.createContext({ getComputedStyle: () => ({ getPropertyValue: () => "0" }), addEventListener() {}, h() {}, MagicBox: {} });
  vm.runInContext(src, ctx);
  const view = ctx.magicView(el, hooks);
  return { view, body, grow, classes, marks: { grow: vm.runInContext("MAGIC_GROW", ctx), shrink: vm.runInContext("MAGIC_SHRINK", ctx) } };
}

test("the button's mark is the expand mark at the box's size and the reduce mark while it is expanded", () => {
  const { view, grow, classes, marks } = expandView();
  for (const mark of [marks.grow, marks.shrink]) {
    assert.match(mark, /^<svg viewBox="0 0 10 10" fill="currentColor"/, "the cross's 10 grid, in the button's ink");
    assert.equal((mark.match(/Z/g) || []).length, 2, "two triangles");
  }
  // expand: the square corners out at the top left and the bottom right; reduce: in, meeting in the middle
  assert.match(marks.grow, /M1\.8 1\.8H6L1\.8 6ZM8\.2 8\.2H4L8\.2 4Z/);
  assert.match(marks.shrink, /M4\.2 4\.2H0\.8L4\.2 0\.8ZM5\.8 5\.8H9\.2L5\.8 9\.2Z/);
  assert.equal(grow.innerHTML, marks.grow, "drawn into the button as the box is made");
  assert.equal(view.big, false);
  view.expand(true);
  assert.equal(view.big, true);
  assert.ok(classes.has("big"));
  assert.equal(grow.innerHTML, marks.shrink);
  assert.equal(grow.label, "Reduce the magic box");
  assert.equal(grow.tip, "Reduce Box (Escape)", "the hover label names the reduce and its key");
  view.expand(false);
  assert.ok(!classes.has("big"));
  assert.equal(grow.innerHTML, marks.grow);
  assert.equal(grow.label, "Expand the magic box");
  assert.equal(grow.tip, "Expand Box");
});

test("an agent's page the board sizes the box to keeps the height it said at the box's own width while it is expanded", () => {
  const { view } = expandView({ sized: true });
  view.page = { height: 640 };
  view.expand(true);
  view.page.height = 300;   // what it says laid out at the expanded width
  view.expand(false);
  assert.equal(view.page.height, 640, "the box comes back at the height it had");
  // and a page is never waited for, expanded or not: until it says its height the box stands at its whole size
  assert.match(read("card-logic.js"), /view\.waiting = \(\) => \{\s*const img = view\.body\.dataset\.kind === "image"/);
  // the phone's box takes the page's own height too, so it is kept there as well, and
  // the height the page is laid out at (--mb-page) comes back with it
  const { view: phone, body } = expandView({ tall: true });
  phone.page = { height: 640 };
  body.style.setProperty("--mb-page", "640px");
  phone.expand(true); phone.page.height = 300; body.style.setProperty("--mb-page", "300px"); phone.expand(false);
  assert.equal(phone.page.height, 640, "the phone's box comes back at the height it had");
  assert.equal(body.style.getPropertyValue("--mb-page"), "640px", "and the page is laid out that tall again");
});

test("on the Mac an agent's page that has not said its height is shown at once, the box at its whole size", () => {
  // the box stood hidden for up to a second waiting for the height, which a page made ahead
  // and shown again could not say from a box out of sight (Chrome lays out no frame there)
  const { view, body } = expandView({ sized: true });
  body.dataset.kind = "html";
  view.page = { height: 0, since: Date.now() };
  assert.equal(view.waiting(), false, "not waited for");
  view.page.height = 640;
  assert.equal(view.waiting(), false);
  assert.ok(!/PAGE_WAIT|setTimeout\(placed/.test(read("card-logic.js")), "and nothing shows it later");
});

test("a page says no height while it is not laid out, and says its own as soon as it is", () => {
  // the height script as the Mac's page has it (MagicBox.pageDoc, PAGE_HEIGHT), run on stand-ins:
  // a frame out of sight, or one Chrome has not drawn yet since it was made or shown again, has a
  // root with no box and measures none of the page, only the body's padding (12 here), which the
  // board took as the page's height and drew the box as a thin bar
  const doc = api().pageDoc("<p>x</p>", "w", true), from = doc.indexOf("const say = () => {"), last = "document.addEventListener('load', say, true);";
  const src = "const W = 'w'; " + doc.slice(from, doc.indexOf(last, from) + last.length);
  const posted: unknown[] = [], loads: (() => void)[] = [];
  let laid = false;
  const observed: { fn: (() => void) | null } = { fn: null };
  class Observer { constructor(fn: () => void) { observed.fn = fn; } observe() {} }
  const page = { body: {}, addEventListener() {}, documentElement: { getClientRects: () => laid ? [{}] : [] },
    createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ bottom: laid ? 300 : 0 }) }) };
  const ctx = vm.createContext({ addEventListener: (type: string, fn: () => void) => { if (type === "load") loads.push(fn); },
    document: page, getComputedStyle: (el: unknown) => el === page.body ? { paddingBottom: "12px" } : {}, scrollY: 0,
    parent: { postMessage: (m: unknown) => posted.push(m) },
    window: { ResizeObserver: Observer }, ResizeObserver: Observer } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  loads.forEach(fn => fn());
  assert.deepEqual(posted, [], "loaded out of sight: nothing said");
  assert.ok(observed.fn, "and the page is watched for its size");
  laid = true;
  observed.fn();
  assert.deepEqual(posted, ["w 312"], "laid out: its own height, its words and the body's padding under them");
});

test("Escape typed in an agent's page is said to the board, unless the page answered it itself", () => {
  const { pageDoc } = api();
  for (const doc of [pageDoc("<p>x</p>", "w", true), pageDoc("<p>x</p>", "w", false, true)]) {
    const hello = doc.slice(doc.indexOf('<script>addEventListener("load"') + 8, doc.indexOf("</script>", doc.indexOf('<script>addEventListener("load"')));
    // (the Mac's page also says its keys for control+S, which are not Escape's)
    const keys: { fn: (e: object) => void; capture: unknown }[] = [], posted: unknown[] = [], later: (() => void)[] = [];
    const on = (type: string, fn: (e: object) => void, capture: unknown) => { if (type === "keydown") keys.push({ fn, capture }); };
    const ctx = vm.createContext({ addEventListener: on, document: { addEventListener() {} },
      parent: { postMessage: m => { if (!/^w key /.test(m)) posted.push(m); } }, setTimeout: fn => later.push(fn) } satisfies MagicBoxUnitSandbox);
    vm.runInContext(hello, ctx);
    const press: (e: object) => void = e => { for (const k of keys) k.fn({ key: "", isComposing: false, defaultPrevented: false, ...e }); later.splice(0).forEach(f => f()); };
    press({ key: "Escape" });
    assert.deepEqual(posted, ["w escape"], "said once, as the word, a space and escape");
    press({ key: "Escape", defaultPrevented: true });
    press({ key: "Escape", isComposing: true });
    press({ key: "a" });
    assert.deepEqual(posted, ["w escape"], "a page's own Escape, a composition and other keys are its own");
  }
  // the view hands it to the board's hook
  assert.match(read("card-logic.js"), /else if \(e\.data === run\.word \+ " escape"\)\{ if \(hooks\.escape\) hooks\.escape\(\); \}/);
});

// the shared view with a picture in it, on a small model of the box: its body
// 1000 by 600 in its own pixels, drawn at the screen's (100, 50) at the
// stage's scale; an image box's picture is 2000 by 1000, fitted in it (as
// large as fits, never past its own size) at 1000 by 500, 50 down. a markdown
// box holds words with that picture in them. events go straight to the body's
// listeners, aimed at what they name. the clock is the test's
function zoomBox({ kind = "image", scale = 1, hooks = {} }: MagicBoxUnitZoomBoxOptions = {}) {
  const logic = read("card-logic.js"), at: (s: string) => number = s => logic.indexOf(s);
  const src = logic.slice(at("const CARD_PICTURES"), at("let cardPictureShown"))
    + logic.slice(at("const MAGIC_CROSS = "), at("// a site's name as the site gives it"))
    + logic.slice(at("function magicView("), logic.indexOf("\n}\n", at("function magicView(")) + 3);
  const listeners: Record<string, ((e: object) => void)[]> = {};
  const make = (tag: string, cls = "", parent: MagicBoxUnitZoomBoxNode | null = null) => {
    const classes = new Set(cls.split(" ").filter(Boolean));
    const n: MagicBoxUnitZoomBoxNode = { tag, parent, children: [], style: {}, dataset: {}, anims: [], scrollTop: 0, scrollHeight: 0, clientHeight: 0,
      classList: { add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c), toggle: (c, on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)) },
      appendChild(c) { c.parent = n; n.children.push(c); return c; },
      remove() { if (n.parent) n.parent.children = n.parent.children.filter(x => x !== n); n.parent = null; },
      // another node in its place, and a copy of it (its tag, classes, address and words, and
      // none of what it has loaded)
      replaceWith(k: MagicBoxUnitZoomBoxNode) { const p = n.parent!; k.remove(); p.children[p.children.indexOf(n)] = k; k.parent = p; n.parent = null; },
      cloneNode() { return Object.assign(make(tag, n.className), { src: n.src, alt: n.alt }); },
      removeAttribute(name: string) { delete n[name]; },
      addEventListener() {},
      // the button a picture's download is put after it as markup, as the page does
      insertAdjacentHTML(where: string, html: string) {
        const b = make("button", /class="([^"]*)"/.exec(html)![1]);
        b.html = html;
        if (where === "afterend" && n.parent) { b.parent = n.parent; n.parent.children.splice(n.parent.children.indexOf(n) + 1, 0, b); }
      },
      querySelector(sel) {
        if (sel.startsWith(":scope > .")) return n.children.find(k => k.classList.contains(sel.slice(10))) || null;
        const walk: (k: MagicBoxUnitZoomBoxNode) => MagicBoxUnitZoomBoxNode | null = k => { for (const x of k.children) { if (x.classList.contains(sel.slice(1))) return x; const f = walk(x); if (f) return f; } return null; };
        return walk(n);
      },
      closest(sel) { for (let k: MagicBoxUnitZoomBoxNode | null = n; k; k = k.parent) if (k.classList.contains(sel.slice(1))) return k; return null; },
      // every element under it of the tags named (a list of bare tag names), and
      // whether it is the tag and class named (tag.class)
      querySelectorAll(sel: string) {
        const tags = sel.split(",").map(t => t.trim()), found: MagicBoxUnitZoomBoxNode[] = [];
        const walk = (k: MagicBoxUnitZoomBoxNode) => { for (const x of k.children) { if (tags.includes(x.tag)) found.push(x); walk(x); } };
        walk(n);
        return found;
      },
      matches(sel: string) { const [tag, cls] = sel.split("."); return n.tag === tag && (!cls || classes.has(cls)); },
      animate(keys, opts) { const a = { keys, opts, cancelled: false, finish() {}, cancel() { a.cancelled = true; } }; n.anims.push(a); return a; },
      setPointerCapture() { n.captured = true; } };
    Object.defineProperty(n, "className", { get: () => [...classes].join(" "), set: v => { classes.clear(); v.split(" ").filter(Boolean).forEach(x => classes.add(x)); } } satisfies { get: () => string; set: (v: string) => void });
    Object.defineProperty(n, "textContent", { get: () => n.text || "", set: () => { n.children = []; } });
    Object.defineProperty(n, "nextElementSibling", { get: () => (n.parent && n.parent.children[n.parent.children.indexOf(n) + 1]) || null });
    Object.defineProperty(n, "isConnected", { get: () => { let k: MagicBoxUnitZoomBoxNode = n; while (k.parent) k = k.parent; return k.tag === "section"; } });
    if (parent) parent.children.push(n);
    return n;
  };
  const el = make("section", "magicbox"), bar = make("div", "mbbar", el), body = make("div", "mbbody", el);
  Object.assign(el, { lastElementChild: body, offsetWidth: 1002, clientWidth: 1000 });
  bar.offsetHeight = 30;
  Object.assign(body, { offsetWidth: 1000, clientWidth: 1000, clientLeft: 0, clientTop: 0, style: { setProperty() {} },
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 1000 * scale, height: 600 * scale }),
    addEventListener(type: string, fn: (e: object) => void) { (listeners[type] = listeners[type] || []).push(fn); } });
  body.dataset.kind = kind;
  const picture: (img: MagicBoxUnitZoomBoxNode) => MagicBoxUnitZoomBoxNode = img => Object.assign(img, { offsetWidth: 1000, offsetHeight: 600, offsetLeft: 0, offsetTop: 0,
    naturalWidth: 2000, naturalHeight: 1000, complete: true, src: "/magic/chart.png" });
  let words: MagicBoxUnitZoomBoxNode | null = null, shot: MagicBoxUnitZoomBoxNode | null = null;
  if (kind === "image") picture(make("img", "mbimg", body));
  else {
    words = make("div", "mbtext cardmd", body);
    shot = Object.assign(make("img", "shot", words), { src: "/uploads/chart.png", alt: "chart", naturalWidth: 2000, naturalHeight: 1000, complete: true });
    // the words are 700 tall laid out, and nothing while a picture stands alone over them
    Object.defineProperty(words, "offsetHeight", { get: () => body.classList.contains("alone") ? 0 : 700 });
  }
  let now = 0;
  const flags = { still: false, moving: false }, observers: (() => void)[] = [];
  const ctx = vm.createContext({ MagicBox: {}, CardMarkdown: markdown, window: {}, innerHeight: 800,
    ResizeObserver: class { constructor(fn: () => void) { observers.push(fn); } observe() {} },
    Date: class extends Date { static override now() { return now; } },
    cardPictureStill: () => flags.still,
    getComputedStyle: n => ({ getPropertyValue: () => "0", paddingTop: "0px", paddingBottom: "0px",
      marginTop: body.classList.contains("alone") ? "0px" : "8px", marginBottom: "0px", transform: n.style.transform || "none",
      objectFit: el.classList.contains("big") ? "scale-down" : "contain" }),
    document: { createElement: tag => make(tag) },
    h: (tag, cls) => make(tag, cls), addEventListener() {} } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  const view = ctx.magicView(el, { moving: () => flags.moving, ...hooks });
  const img = () => body.querySelector(":scope > .mbimg");
  // an event on the picture, or on what it names, with the screen's point (x, y)
  const send = (type: string, more = {}) => {
    const e = { type, target: img(), clientX: 0, clientY: 0, button: 0, buttons: 0, pointerType: "mouse", ctrlKey: false, metaKey: false,
      deltaX: 0, deltaY: 0, deltaMode: 0, touches: [], defaultPrevented: false, stopped: false,
      preventDefault() { e.defaultPrevented = true; }, stopPropagation() { e.stopped = true; }, ...more };
    for (const fn of listeners[type] || []) fn(e);
    return e;
  };
  const fingers = (type: string, points: number[][]) => send(type, { touches: points.map(([x, y]) => ({ clientX: x, clientY: y })) });
  // where the picture is drawn, in the body's pixels: its transform, its shift
  // a share of its own box (1000 by 600), laid over its fit
  const drawn = () => {
    const t = img()!.style.transform || "";
    if (t) assert.match(t, /^translate\(-?[\d.e-]+%, -?[\d.e-]+%\) scale\([\d.e-]+\)$/);
    const [x, y, k] = t ? t.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number) : [0, 0, 1];
    return { x: x / 100 * 1000 + k * 0, y: y / 100 * 600 + k * 50, w: k * 1000, h: k * 500, k };
  };
  return { view, el, body, words, shot, img, send, fingers, drawn, flags, make, tick: ms => { now += ms; },
    resized: () => observers.forEach(fn => fn()) } satisfies { tick: (ms: number) => void; [part: string]: unknown };
}

test("expanded, the picture in the box zooms about the pointer, a pinch or command and the wheel, from its fit to four times that", () => {
  const { view, send, drawn, flags, img } = zoomBox();
  // at the box's own size the wheel is the page's, and so it is while the box is on its way
  let e = send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  assert.equal(e.defaultPrevented, false);
  assert.equal(img()!.style.transform, undefined);
  view.expand(true);
  flags.moving = true;
  e = send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  assert.equal(e.defaultPrevented, false, "not while the box is on its way");
  flags.moving = false;
  // the point under the pointer (500, 250 in the body: half across the picture, two fifths down) stays under it
  e = send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  assert.equal(e.defaultPrevented, true, "the page itself never zooms");
  let d = drawn();
  assert.ok(close(d.k, Math.exp(0.6), 1e-9), "e^(-deltaY / 100), as the full-screen picture zooms");
  assert.ok(close((500 - d.x) / d.w, 0.5, 1e-9) && close((250 - d.y) / d.h, 0.4, 1e-9), JSON.stringify(d));
  assert.ok(img()!.classList.contains("zoomed"));
  // command and the wheel zoom the same way
  send("wheel", { metaKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  assert.ok(close(drawn().k, Math.exp(1.2), 1e-9));
  // back down no further than its fit
  for (let i = 0; i < 10; i++) send("wheel", { ctrlKey: true, deltaY: 4000, clientX: 600, clientY: 300 });
  assert.equal(img()!.style.transform, "", "fitted again: no transform at all");
  assert.ok(!img()!.classList.contains("zoomed"));
  // one wheel counts for no more than 60, and four times its fit is the most
  send("wheel", { ctrlKey: true, deltaY: -4000, clientX: 600, clientY: 300 });
  assert.ok(close(drawn().k, Math.exp(0.6), 1e-9));
  for (let i = 0; i < 5; i++) send("wheel", { ctrlKey: true, deltaY: -4000, clientX: 600, clientY: 300 });
  assert.ok(close(drawn().k, 4, 1e-9));
  // the stage's scale is counted out: on a stage at .8 the same point stays under the pointer
  const small = zoomBox({ scale: 0.8 });
  small.view.expand(true);
  small.send("wheel", { ctrlKey: true, deltaY: -60, clientX: 100 + 500 * .8, clientY: 50 + 250 * .8 });
  d = small.drawn();
  assert.ok(close((500 - d.x) / d.w, 0.5, 1e-9) && close((250 - d.y) / d.h, 0.4, 1e-9), JSON.stringify(d));
});

test("zoomed, the picture moves with a drag, one finger or a two-finger scroll, never so far that an edge comes in past the box's", () => {
  const { view, send, fingers, drawn, img } = zoomBox({ scale: 0.8 });
  view.expand(true);
  // fitted there is nothing to move: a two-finger scroll is left alone and a drag moves nothing
  assert.equal(send("wheel", { deltaY: 40 }).defaultPrevented, false);
  send("pointerdown", { clientX: 500, clientY: 300, buttons: 1 });
  send("pointermove", { clientX: 400, clientY: 200, buttons: 1 });
  send("pointerup", { clientX: 400, clientY: 200 });
  send("click", { clientX: 400, clientY: 200 });
  assert.equal(img()!.style.transform, undefined);
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 500, clientY: 300 });
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 500, clientY: 300 });
  let was = drawn();
  // a two-finger scroll, in screen pixels, moved in the box's own (the stage at .8)
  const e = send("wheel", { deltaX: 40, deltaY: -16, clientX: 500, clientY: 300 });
  assert.equal(e.defaultPrevented, true);
  let d = drawn();
  assert.ok(close(d.x, was.x - 50, 1e-6) && close(d.y, was.y + 20, 1e-6), JSON.stringify([was, d]));
  // a dragged mouse, held from the press on: the picture is held, picks no words and drags nothing out
  was = d;
  send("pointerdown", { clientX: 500, clientY: 300, buttons: 1, pointerId: 3 });
  assert.ok(img()!.captured && img()!.classList.contains("dragging"));
  assert.equal(send("mousedown", { clientX: 500, clientY: 300 }).defaultPrevented, true);
  assert.equal(send("dragstart").defaultPrevented, true);
  send("pointermove", { clientX: 520, clientY: 310, buttons: 1 });
  send("pointermove", { clientX: 540, clientY: 320, buttons: 1 });
  d = drawn();
  assert.ok(close(d.x, was.x + 50, 1e-6) && close(d.y, was.y + 25, 1e-6), JSON.stringify([was, d]));
  send("pointerup", { clientX: 540, clientY: 320 });
  assert.ok(!img()!.classList.contains("dragging"));
  // the click that ends a drag is no tap: a second click soon after is a first one
  send("click", { clientX: 540, clientY: 320 });
  send("click", { clientX: 540, clientY: 320 });
  assert.ok(drawn().k > 1, "still zoomed");
  // dragged far each way it stops with its edge at the box's, so some of it always shows
  send("pointerdown", { clientX: 500, clientY: 300, buttons: 1 });
  send("pointermove", { clientX: 5000, clientY: 4000, buttons: 1 });
  d = drawn();
  assert.ok(close(d.x, 0, 1e-6) && close(d.y, 0, 1e-6), "its top left corner at the box's: " + JSON.stringify(d));
  send("pointermove", { clientX: -9000, clientY: -9000, buttons: 1 });
  d = drawn();
  assert.ok(close(d.x + d.w, 1000, 1e-6) && close(d.y + d.h, 600, 1e-6), "its bottom right corner at the box's: " + JSON.stringify(d));
  send("pointerup", {});
  // one finger moves it too
  was = d;
  fingers("touchstart", [[500, 300]]);
  fingers("touchmove", [[520, 300]]);
  fingers("touchmove", [[540, 324]]);
  d = drawn();
  assert.ok(close(d.x, was.x + 50, 1e-6) && close(d.y, was.y + 30, 1e-6), JSON.stringify([was, d]));
  fingers("touchend", []);
});

test("a double click or a double tap takes the picture from its fit to twice at that point and back; a lone one does nothing", () => {
  const { view, send, fingers, drawn, img, tick, flags } = zoomBox();
  view.expand(true);
  // a lone click, or two too far apart in time or place, does nothing, and never puts the box back
  send("click", { clientX: 600, clientY: 300 });
  tick(400);
  send("click", { clientX: 600, clientY: 300 });
  tick(100);
  send("click", { clientX: 700, clientY: 300 });
  assert.equal(img()!.style.transform, undefined);
  assert.equal(view.big, true);
  tick(1000);
  send("click", { clientX: 600, clientY: 300 });
  tick(150);
  send("click", { clientX: 610, clientY: 305 });
  let d = drawn();
  assert.ok(close(d.k, 2, 1e-9), "twice its fit");
  assert.ok(close((510 - d.x) / d.w, 0.51, 1e-9), "about the second click");
  // carried there on the picture's own time and curve
  const grow = img()!.anims.at(-1);
  assert.deepEqual(flat(grow!.opts), { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)" });
  assert.equal(flat(grow!.keys)[1].transform, img()!.style.transform);
  tick(1000);
  send("click", { clientX: 600, clientY: 300 });
  tick(150);
  send("click", { clientX: 600, clientY: 300 });
  assert.equal(img()!.style.transform, "", "back to its fit");
  // the fingers: a double tap the same way
  tick(1000);
  for (const t of [0, 150]) { tick(t); fingers("touchstart", [[600, 300]]); fingers("touchend", []); }
  assert.ok(close(drawn().k, 2, 1e-9));
  // with reduced motion it goes there at once
  flags.still = true;
  const n = img()!.anims.length;
  tick(1000);
  for (const t of [0, 150]) { tick(t); fingers("touchstart", [[600, 300]]); fingers("touchend", []); }
  assert.equal(img()!.style.transform, "");
  assert.equal(img()!.anims.length, n);
});

test("two fingers pinch the expanded picture about their middle, and every touch on it is its own", () => {
  const { view, fingers, drawn, img } = zoomBox();
  // at the box's own size the touches are the page's: a tap expands the box (the page guard)
  let e = fingers("touchstart", [[600, 300]]);
  assert.ok(!e.defaultPrevented && !e.stopped);
  fingers("touchend", []);
  view.expand(true);
  e = fingers("touchstart", [[550, 300], [650, 300]]);
  assert.ok(e.defaultPrevented && e.stopped, "no scroll, no page zoom, no pull of the drawer, no click");
  e = fingers("touchmove", [[500, 300], [700, 300]]);
  assert.ok(e.defaultPrevented && e.stopped);
  let d = drawn();
  assert.ok(close(d.k, 2, 1e-9), "spread twice as far: twice its fit");
  assert.ok(close((500 - d.x) / d.w, 0.5, 1e-9) && close((250 - d.y) / d.h, 0.4, 1e-9), "about their middle");
  // the middle carries it: both fingers moved down 30
  fingers("touchmove", [[500, 330], [700, 330]]);
  const was = d;
  d = drawn();
  assert.ok(close(d.y, was.y + 30, 1e-6) && close(d.x, was.x, 1e-6));
  // the finger left of two goes on moving it
  fingers("touchend", [[700, 330]]);
  fingers("touchmove", [[690, 330]]);
  assert.ok(close(drawn().x, was.x - 10, 1e-6));
  e = fingers("touchend", []);
  assert.ok(e.defaultPrevented && e.stopped);
  // spread past four times it stops there
  fingers("touchstart", [[590, 300], [610, 300]]);
  fingers("touchmove", [[100, 300], [1100, 300]]);
  assert.ok(close(drawn().k, 4, 1e-9));
  fingers("touchend", []);
  assert.ok(img()!.classList.contains("zoomed"));
});

test("the box going back lets go of a zoom for its glide to carry the picture back to its fit, a new size lets go of one, and it opens fitted", () => {
  const { view, send, img, flags, resized } = zoomBox();
  view.expand(true);
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  const n0 = img()!.anims.length;
  view.expand(false);
  // at once, and with nothing of its own on the way: the box's glide (boxGlide) read the picture
  // where the zoom drew it before it was let go, and carries it from there to its fit as it shrinks
  assert.equal(img()!.style.transform, "");
  assert.ok(!img()!.classList.contains("zoomed"));
  assert.equal(img()!.anims.length, n0, "no move of the picture's own beside the box's");
  // the shift is a share of the picture's own box, so as the box shrinks under it the zoomed picture
  // shrinks with it: dragged to its bottom right corner at four times, the same transform on a box half
  // the size still holds that corner at the box's (in pixels it slid off to the top left, leaving the box white)
  view.expand(true);
  for (let i = 0; i < 4; i++) send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  send("pointerdown", { clientX: 600, clientY: 300, buttons: 1 });
  send("pointermove", { clientX: -9000, clientY: -9000, buttons: 1 });
  send("pointerup", {});
  const corner = img()!.style.transform, [sx, sy, sk] = corner.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
  assert.ok(close(sk, 4, 1e-9));
  // exactly at the box's own shape, and within a pixel at a shape a little different
  for (const [W, H, by] of [[1000, 600, 1e-6], [500, 300, 1e-6], [250, 150, 1e-6], [386, 232, 1]]) {
    const fit = Math.min(W / 2000, H / 1000), fw = 2000 * fit, fh = 1000 * fit, fx = (W - fw) / 2, fy = (H - fh) / 2;
    assert.ok(close(sx / 100 * W + sk * fx + sk * fw, W, by) && close(sy / 100 * H + sk * fy + sk * fh, H, by),
      "the picture's bottom right corner at the box's, the box " + W + " by " + H);
    assert.ok(sx / 100 * W + sk * fx <= 0 && sy / 100 * H + sk * fy <= 0, "and the picture still covers the box");
  }
  const n1 = img()!.anims.length;
  view.expand(false);
  assert.equal(img()!.style.transform, "");
  assert.equal(img()!.anims.length, n1);
  // expanded again it opens at its fit; with reduced motion the way back is at once too
  view.expand(true);
  assert.equal(img()!.style.transform, "");
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  flags.still = true;
  const n = img()!.anims.length;
  view.expand(false);
  assert.equal(img()!.style.transform, "");
  assert.equal(img()!.anims.length, n);
  // the box laid out at another size lets go of the zoom
  flags.still = false;
  view.expand(true);
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  resized();
  assert.ok(img()!.style.transform, "the same size keeps it");
  img()!.offsetWidth = 900;
  resized();
  assert.equal(img()!.style.transform, "", "another size lets go of it, at once");
  // and a new revision drawn in the box takes it away with the rest
  view.clear();
  assert.equal(img(), null);
});

test("a picture in a markdown box is shown alone in the expanded box, and the words come back at their scroll", () => {
  const { view, body, words, shot, img, send, drawn } = zoomBox({ kind: "markdown" });
  body.scrollTop = 240;
  view.solo(shot);
  assert.ok(body.classList.contains("alone"), "the words hidden under it (.alone)");
  assert.equal(words!.parent, body, "and kept where they are");
  const alone = img();
  assert.ok(alone && alone.classList.contains("mbimg") && !alone.classList.contains("shot"), "drawn as an image box's own picture");
  assert.equal(alone, shot, "the words' own picture, already in, so it is drawn at once: a copy would be fetched again");
  assert.equal(alone.draggable, false);
  assert.equal(view.alone, alone);
  // a copy at its size holds its place in the words, so they keep their height under it
  const stand = words!.children[0];
  assert.ok(stand !== shot && stand.tag === "img" && stand.classList.contains("shot") && stand.src === "/uploads/chart.png" && stand.alt === "chart");
  assert.deepEqual([stand.width, stand.height, stand.style.height], [2000, 1000, "auto"]);
  // it zooms as an image box's picture does
  view.expand(true);
  Object.assign(alone, { offsetWidth: 1000, offsetHeight: 600, offsetLeft: 0, offsetTop: 0, naturalWidth: 2000, naturalHeight: 1000 });
  send("wheel", { ctrlKey: true, deltaY: -60, clientX: 600, clientY: 300 });
  assert.ok(drawn().k > 1);
  // the box is still sized to the words under it, whatever stands over them
  const want = view.want({ width: 400, height: 800 });
  assert.equal(want.height, 700 + 2 + 30 + 8, "the words' height, the edges, the bar and the words' own white");
  assert.ok(body.classList.contains("alone"), "and the picture still stands alone after");
  // gone, the words come back at the scroll they had, with their own picture back in the
  // copy's place as it was, and nothing still on it (the zoom let go as the box goes back,
  // the box's glide carrying the picture back to its fit)
  body.scrollTop = 0;
  const n = shot!.anims.length;
  view.expand(false);
  assert.equal(shot!.style.transform, "", "zoomed, it is let go at once for the box's glide to carry back");
  assert.equal(shot!.anims.length, n);
  view.solo(null);
  assert.ok(!body.classList.contains("alone"));
  assert.equal(img(), null);
  assert.equal(view.alone, null);
  assert.equal(body.scrollTop, 240);
  assert.deepEqual(words!.children, [shot]);
  assert.equal(shot!.parent, words);
  assert.equal(shot!.className, "shot");
  assert.ok(!("draggable" in shot!));
  // an image box has no words to stand over
  const image = zoomBox();
  image.view.solo(image.img());
  assert.equal(image.view.alone, null);
  assert.ok(!image.body.classList.contains("alone"));
  // the sheet: alone it stands edge to edge with no fade, the words hidden, and expanded the body
  // cuts the picture, which wears no zoom cursor and moves from its top left corner
  const css = read("card-tokens.css");
  assert.match(css, /\.magicbox \.mbbody\.alone\{margin:0; -webkit-mask-image:none; mask-image:none\}/);
  assert.match(css, /\.magicbox \.mbbody\.alone > \.mbtext\{display:none\}/);
  assert.match(css, /\.magicbox:is\(\.big, \.moving\) \.mbbody:is\(\[data-kind="image"\], \.alone\)\{overflow:hidden\}/);
  assert.match(css, /\.magicbox \.mbimg\{transform-origin:0 0\}/);
  assert.match(css, /\.magicbox\.big \.mbimg\{cursor:default; -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; -webkit-user-drag:none\}/);
  assert.match(css, /\.magicbox\.big \.mbimg\.zoomed\{cursor:grab\}/);
});

// the button that saves a box's own picture: right after the picture it saves,
// named for the box's title (the picture has no file name of its own), set at the
// picture's own top right corner, and gone with the picture
test("an image box's picture has the download button after it, named for the box, and a new box takes it away", () => {
  const { view, body } = zoomBox();
  view.draw({ kind: "image", title: "Drawing", src: "/magic/img?box=p1&rev=3" }, { src: "/magic/img?box=p1&rev=3", natural: [400, 200] });
  assert.equal(body.children.length, 2, "the picture and its button, and nothing else");
  const [picture, button] = body.children;
  assert.ok(picture.classList.contains("mbimg"));
  assert.ok(button.classList.contains("dlbtn"), "the button comes right after the picture, which it saves");
  assert.match(button.html, /^<button type="button" class="dlbtn" aria-label="download image" data-tip="Download Image" data-name="Drawing">/);
  assert.equal(picture.nextElementSibling, button);
  // a picture that fills the body (the box takes the picture's own shape) keeps the corner the sheet gives the button
  Object.assign(picture, { offsetWidth: 1000, offsetHeight: 600, offsetLeft: 0, offsetTop: 0, naturalWidth: 1000, naturalHeight: 600 });
  view.expand(true); view.expand(false);
  assert.equal(button.style.top, "");
  assert.equal(button.style.right, "");
  // expanded round a picture that does not fill it (as large as fits, never past its own size, centred),
  // the button is at the picture's own corner: 300 in from the right and 200 down in the body
  Object.assign(picture, { naturalWidth: 400, naturalHeight: 200 });
  view.expand(true);
  assert.equal(button.style.top, "calc(200px + 6 * var(--u))");
  assert.equal(button.style.right, "calc(300px + 8 * var(--u))");
  // back at its own size the picture is drawn as large as fits (object-fit:contain), 1000 across and 500 tall,
  // 50 down in the body and out to its right edge
  view.expand(false);
  assert.equal(button.style.top, "calc(50px + 6 * var(--u))");
  assert.equal(button.style.right, "");
  // a box with no title still saves under a name
  const bare = zoomBox();
  bare.view.draw({ kind: "image", src: "/magic/img?box=p1&rev=4" }, { src: "/magic/img?box=p1&rev=4", natural: [400, 200] });
  assert.match(bare.body.children[1].html, /data-name="picture"/);
  // another box in its place takes the picture and its button away together
  view.clear();
  assert.equal(body.children.length, 0);
});

test("a picture of a markdown box shown alone has the download button, and the words' own pictures stay as they are", () => {
  const { view, body, shot } = zoomBox({ kind: "markdown" });
  assert.equal(body.children.length, 1, "the words alone: their own pictures are the renderer's");
  view.solo(shot);
  const alone = view.alone!;
  assert.equal(body.children.length, 3, "the words, the picture alone and its button");
  assert.ok(alone.nextElementSibling && alone.nextElementSibling.classList.contains("dlbtn"));
  assert.doesNotMatch(alone.nextElementSibling.html, /data-name/, "named by the picture's own address, which has a file name");
  // another picture in its place takes the first one's button with it
  view.solo(shot);
  assert.equal(body.children.filter(k => k.classList.contains("dlbtn")).length, 1);
  assert.equal(body.children.length, 3);
  // gone, the picture's button is gone with it
  view.solo(null);
  assert.equal(body.children.length, 1);
  assert.equal(view.alone, null);
  // the sheet: hidden until the pointer is over the box's body, like the copy button, and shown always on a touch screen
  const css = read("card-tokens.css");
  assert.match(css, /\.magicbox \.mbbody:hover > \.dlbtn\{opacity:1; pointer-events:auto\}/);
  assert.match(css, /@media \(hover: none\)\{\n  \.cardmd \.shotwrap \.dlbtn, \.magicbox \.dlbtn\{width:32px; height:32px; padding:0; justify-content:center; opacity:1; pointer-events:auto\}\n\}/);
});

test("a picture clicked open in the box expands it through the page, a picture in the words shown alone; expanded it only shows it", () => {
  const asked: unknown[] = [];
  let can = true;
  const box = zoomBox({ kind: "markdown", hooks: { expand: back => { asked.push(back); if (can) box.view.expand(true); return can; } } });
  const { view, shot, body } = box;
  assert.equal(box.el._view, view, "the page guard finds the view on its box");
  assert.equal(view.picture(shot, "typing box"), true);
  assert.deepEqual(asked, ["typing box"], "the box expands, the focus to go back to what had it");
  assert.ok(body.classList.contains("alone") && view.alone);
  // expanded, another click shows it and asks for nothing
  assert.equal(view.picture(shot, null), true);
  assert.equal(asked.length, 1);
  // a box that cannot expand is left as it was
  const other = zoomBox({ kind: "markdown", hooks: { expand: () => false } });
  assert.equal(other.view.picture(other.shot, null), false);
  assert.ok(!other.body.classList.contains("alone") && !other.view.alone);
  // an image box's own picture expands it with nothing shown alone
  const image = zoomBox({ hooks: { expand: () => true } });
  assert.equal(image.view.picture(image.img(), null), true);
  assert.equal(image.view.alone, null);
  // with no way to expand, nothing
  assert.equal(zoomBox().view.picture(zoomBox().img(), null), false);
});

test("words that are one picture and nothing else open on it shown alone; words beside a picture open as words", () => {
  const { view, body, words, shot, make } = zoomBox({ kind: "markdown" });
  // the picture's own download button beside it, with its mark, is not something else drawn
  make("svg", "", make("button", "dlbtn", words));
  view.expand(true);
  assert.ok(body.classList.contains("alone"), "the words hidden under it from the first frame (.alone)");
  assert.ok(view.alone && view.alone.classList.contains("mbimg") && view.alone.src === shot!.src, "the picture shown alone, as a tap on it shows it");
  // back at its size the page lets it go as the box lands (phoneMagicLand, magicMove), and the next expand shows it alone again
  view.expand(false);
  view.solo(null);
  assert.ok(!body.classList.contains("alone"));
  view.expand(true);
  assert.ok(body.classList.contains("alone") && view.alone);
  // a picture already shown alone by a tap on it is the one shown: no second copy
  const tapped = zoomBox({ kind: "markdown" });
  tapped.view.solo(tapped.shot);
  const first = tapped.view.alone;
  tapped.view.expand(true);
  assert.equal(tapped.view.alone, first);
  // words beside the picture, a second picture, or anything else drawn: the words, as before
  const said = zoomBox({ kind: "markdown" });
  said.words!.text = "Some words over the picture.";
  const two = zoomBox({ kind: "markdown" });
  two.make("img", "shot", two.words);
  const ruled = zoomBox({ kind: "markdown" });
  ruled.make("hr", "", ruled.words);
  for (const box of [said, two, ruled]) {
    box.view.expand(true);
    assert.ok(!box.body.classList.contains("alone") && !box.view.alone);
  }
  // an image box shows its own picture, with nothing shown alone
  const image = zoomBox();
  image.view.expand(true);
  assert.equal(image.view.alone, null);
});

test("both pages hand the view their expand, say when the box is moving, and show the words again as it lands", () => {
  const html = read("index.html"), page = read("m.html");
  assert.match(html, /expand: from => \{ magicBig\(from\); return MB\.view\.big; \},\s*moving: \(\) => !!MB\.move,/);
  assert.match(page, /expand: from => \{ phoneMagicBig\(from\); return PB\.view\.big; \},\s*moving: \(\) => !!PB\.move,/);
  // the Mac: the words come back as the box lands beside the card, or at once when it does not travel
  const { ctx, MB } = boardBig();
  const solos: unknown[] = [];
  MB.view.solo = img => solos.push(img);
  const anims: MagicBoxUnitBoardBigAnim[] = [];
  MB.el.animate = (keys, opts) => { const a = { keys, opts, cancel() {} }; anims.push(a); return a; };
  Object.assign(ctx, { cardPictureStill: () => false, getComputedStyle: () => MB.el.style, magicRest: () => 1, boxSeen: () => ({ opacity: "1" }),
    magicPlace: () => { if (MB.view.big) ctx.magicPlaceBig(); else Object.assign(MB.el.style, { left: "700px", top: "120px", width: "400px", height: "600px" }); } });
  Object.assign(MB.el.style, { left: "700px", top: "120px", width: "400px", height: "600px" });
  ctx.magicBig(null);
  anims.at(-1)!.onfinish!();
  assert.deepEqual(solos, [], "expanded, a picture shown alone stays");
  ctx.magicSmall();
  assert.deepEqual(solos, [], "not at the press: the picture goes back with the box");
  anims.at(-1)!.onfinish!();
  assert.deepEqual(solos, [null], "landed, the words");
  ctx.cardPictureStill = () => true;
  ctx.magicBig(null);
  ctx.magicSmall();
  assert.deepEqual(solos, [null, null], "with reduced motion at once");
  // the phone: the same as it lands in the drawer, and at once when the drawer or the box takes it back
  assert.match(page, /function phoneMagicLand\(\)\{[\s\S]*?\n  PB\.view\.solo\(null\);\n  if \(full\) phoneMagicFit\(\);\n\}/);
  assert.match(page, /if \(glide\) phoneMagicMove\(was\);\s*if \(!PB\.move\)\{ if \(going\) phoneMagicFit\(\); PB\.view\.solo\(null\); \}/);
  assert.match(html, /if \(!MB\.view\.big\) MB\.view\.solo\(null\);\s*magicPlace\(\);/);
});

// the board's expanded box, cut out of index.html and run on stand-ins: a
// stage at 0.8 shifted 20 across and 41 down, in a 1200 by 800 window
function boardBig() {
  const html = read("index.html");
  const src = html.slice(html.indexOf("function magicPlaceBig(){"), html.indexOf("// the card's rectangle on the stage, the fit's edges"));
  const calls: string[] = [], boxClasses = new Set(["on"]), bodyClasses = new Set<string>(), inBox = new Set(), timers: (() => void)[] = [], listeners: Record<string, (e: object) => void> = {};
  const set: (s: Set<string>) => MagicBoxUnitBoardBigClasses = s => ({ add: (...c) => c.forEach(x => s.add(x)), remove: (...c) => c.forEach(x => s.delete(x)), contains: c => s.has(c) });
  const doc: MagicBoxUnitBoardBigDoc = { activeElement: null, body: { classList: set(bodyClasses) },
    getElementById: () => ({ getBoundingClientRect: () => ({ x: 20, y: 41 }) }) };
  doc.activeElement = doc.body;
  const field: (name: string) => MagicBoxUnitBoardBigField = name => ({ name, isConnected: true, focus() { doc.activeElement = this; calls.push("focus " + name); } });
  const MB: MagicBoxUnitBoardBigMB = { el: { classList: set(boxClasses), style: {}, contains: x => inBox.has(x), animate() { calls.push("fade"); } },
    body: { style: {}, querySelector: () => null }, shade: { style: {} }, came: null, veil: { animate() { calls.push("veil"); return { cancel() {} }; } }, moveParts: [],
    view: { big: false, waiting: () => false, expand(on) { this.big = on; calls.push("expand " + on); }, solo() {},
      parts: () => ({ moves: [], picture: null, rides: [] }) } };
  const ctx: MagicBoxUnitBoardBigContext = vm.createContext({ MB, document: doc, stageScale: 0.8, innerWidth: 1200, innerHeight: 800, MagicBox: api(), window: {},
    magicPlace: () => { calls.push("place"); if (MB.view.big) ctx.magicPlaceBig(); }, magicFadeStop() {},
    cardPictureStill: () => true, setTimeout: fn => timers.push(fn), clearTimeout() {}, cancelAnimationFrame() {}, queueFatCaret() {}, getComputedStyle: () => ({ opacity: "1" }),
    keysBack: came => { came.ta.focus(); calls.push("caret back"); return true; },
    boardKeysLive: () => true, projOpen: () => false, searchBar: { open: false, isOpen() { return (this as { open: boolean }).open; } }, p3Zoom: null, cardPictureShown: null, imeKey: () => false,
    ...pictureTime(), ...glideStandIns(), addEventListener: (type, fn) => { listeners[type] = fn; } } satisfies MagicBoxUnitSandbox);
  vm.runInContext(src, ctx);
  const escape = (more = {}) => { const e = { key: "Escape", repeat: false, defaultPrevented: false, taken: false,
    preventDefault() { e.defaultPrevented = true; }, stopImmediatePropagation() { e.taken = true; }, ...more };
    listeners.keydown(e); return e; };
  return { ctx, MB, doc, calls, bodyClasses, inBox, timers, field, escape };
}

test("on the Mac the expanded box and its shade are written in the stage's pixels: the box nine tenths of the window, the shade all of it", () => {
  const { ctx, MB } = boardBig();
  MB.view.big = true;
  ctx.magicPlaceBig();
  const px: (v: string) => number = v => parseFloat(v);
  // on the window: the stage's shift plus its scale times the stage's pixels
  const screen: (s: Record<string, string>) => MagicRect = s => ({ left: 20 + px(s.left) * .8, top: 41 + px(s.top) * .8, width: px(s.width) * .8, height: px(s.height) * .8 });
  const box = screen(MB.el.style), shade = screen(MB.shade.style);
  assert.ok(close(box.left, 60) && close(box.top, 40) && close(box.width, 1080) && close(box.height, 720), JSON.stringify(box));
  assert.ok(close(shade.left, 0) && close(shade.top, 0) && close(shade.width, 1200) && close(shade.height, 800), JSON.stringify(shade));
  assert.equal(MB.el.style.visibility, "");
  // the sheet: the shade is the settings page's dimming, over the whole window and the bar, under the box,
  // and the stage stands over the bar while it is up, under the project list, the search and the settings
  const html = read("index.html"), sheet = code(html.slice(0, html.indexOf("</style>")));
  assert.match(sheet, /body\.focus #mbshade\{[^}]*background-color:color-mix\(in srgb, var\(--ink\) 24%, transparent\); opacity:0;/);
  assert.match(sheet, /body\.focus\.mbbig #mbshade\{visibility:visible; pointer-events:auto; opacity:1;\s*transition:opacity \.3s cubic-bezier\(0\.4, 0, 0\.2, 1\), visibility 0s\}/);
  const z: (sel: string) => number = sel => +sheet.match(new RegExp(sel + "\\{[^}]*z-index:(\\d+)"))![1];
  const stage = z("body\\.focus\\.mbup #stage");
  assert.ok(stage > z("\\n  \\.bar") && stage < z("body\\.focus #projshade") && stage < +code(read("card-tokens.css")).match(/body #searchshade\{[^}]*z-index:(\d+)/)![1], "between the bar and the menus");
  assert.ok(z("body\\.focus #magicbox\\.big\\.on") > z("body\\.focus #mbshade"), "the box over its shade");
  assert.ok(html.indexOf('<div id="mbshade"') > html.indexOf('<div id="stage">') && html.indexOf('<div id="mbshade"') < html.indexOf('<section id="magicbox"'),
    "the shade stands in the stage, under the box");
});

test("on the Mac the button expands the box and Escape puts it back, the focus back where it was", () => {
  const { ctx, MB, doc, calls, bodyClasses, inBox, timers, field, escape } = boardBig();
  const typing = field("typing box"), button = field("button");
  inBox.add(button);
  ctx.magicBig(typing);
  assert.equal(MB.view.big, true);
  assert.ok(bodyClasses.has("mbbig") && bodyClasses.has("mbup"), "the shade up and the stage over the bar");
  doc.activeElement = button;   // the press put the focus on the button
  const e = escape();
  assert.ok(e.defaultPrevented && e.taken, "Escape is the box's, ahead of the board's own");
  assert.equal(MB.view.big, false);
  assert.ok(!bodyClasses.has("mbbig") && bodyClasses.has("mbup"), "the shade fades out with the stage still over the bar");
  timers.splice(0).forEach(f => f());
  assert.ok(!bodyClasses.has("mbup"), "and the stage goes back under it once the shade has faded");
  assert.equal(doc.activeElement, typing, "the focus is back in the typing box");
  // the typing box's caret and selection as they were, when the box remembered them
  MB.came = { ta: typing };
  ctx.magicBig(typing); doc.activeElement = button; ctx.magicSmall();
  // and before the box sets off (here the quick fade of reduced motion), so the keys are where they
  // will be as it lands, and it eases toward that strength, faint or not, from its first frame
  assert.deepEqual(calls.slice(-4), ["place", "focus typing box", "caret back", "fade"]);
  // the person's focus put somewhere else on the board meanwhile stays there
  const other = field("title");
  ctx.magicBig(typing); doc.activeElement = other; ctx.magicSmall();
  assert.equal(doc.activeElement, other);
  // something over the box that holds the keys keeps Escape for itself
  ctx.magicBig(null);
  (ctx.searchBar as { open: boolean }).open = true;
  assert.equal(escape().taken, false);
  assert.equal(MB.view.big, true);
  (ctx.searchBar as { open: boolean }).open = false;
  assert.equal(escape({ defaultPrevented: true }).taken, false, "an Escape something on the board already answered");
  assert.equal(MB.view.big, true);
  escape();
  assert.equal(MB.view.big, false);
  // the wiring: the button both ways, the shade, a page's Escape, the box going, and the same card's next revision
  const html = read("index.html");
  assert.match(html, /MB\.grow\.addEventListener\("click", e => \{[\s\S]*?if \(MB\.view\.big\) magicSmall\(\);\s*else magicBig\(from\);/);
  assert.match(html, /MB\.shade\.addEventListener\("click", \(\) => \{ if \(!MB\.sinking\) magicSmall\(\); \}\);/);
  assert.match(html, /escape: \(\) => magicEscape\(\),/);
  assert.match(html, /if \(MB\.view\.big\)\{ magicPlaceBig\(\); return; \}/);
});

test("on the Mac a box that held the keys as it was expanded still holds them as it goes back, and one that did not lets them go", () => {
  const { ctx, MB, doc, calls, inBox, field, escape } = boardBig();
  const typing = field("typing box"), frame = field("page");
  inBox.add(frame);
  frame.blur = () => { doc.activeElement = doc.body; calls.push("blur page"); };
  ctx.magicHold = inside => { MB.el.classList[inside ? "add" : "remove"]("held"); calls.push("hold " + inside); };
  const held = () => MB.el.classList.contains("held");
  // held as it was expanded (a click in it, or control+option+right): the keys stay in the box as it
  // goes back by the button, Escape or the dimmed board (all magicSmall), even with the typing box
  // read as what had the focus when it was asked for
  MB.el.classList.add("held");
  for (const from of [null, typing]) {
    ctx.magicBig(from);
    calls.length = 0;
    escape();
    assert.equal(MB.view.big, false);
    assert.ok(held() && doc.activeElement === doc.body, "the box holds the keys");
    assert.ok(!calls.some(c => /^(focus|hold|caret|blur)/.test(c)), calls.join(", "));
  }
  // a page in it that had them keeps them
  ctx.magicBig(frame); doc.activeElement = frame; ctx.magicSmall();
  assert.ok(held() && doc.activeElement === frame);
  // given back to the card while it was expanded (control+option+left), they stay there
  ctx.magicBig(null); MB.el.classList.remove("held"); doc.activeElement = typing; ctx.magicSmall();
  assert.ok(!held() && doc.activeElement === typing);
  // not held as it was expanded, then clicked into: the keys go back to the typing box and the box lets go
  ctx.magicBig(typing); MB.el.classList.add("held"); doc.activeElement = doc.body; ctx.magicSmall();
  assert.ok(!held() && doc.activeElement === typing);
  // and with nothing to go back to, whatever in the box took them lets go too
  ctx.magicBig(null); MB.el.classList.add("held"); doc.activeElement = frame; ctx.magicSmall();
  assert.ok(!held() && doc.activeElement === doc.body, "the page in it lets go");
  // the press on the dimmed board that puts it back leaves the box held or not as it was, as one on
  // the cross or the green button does, and like them it takes the focus from nothing
  const html = read("index.html"), on: Record<string, (e: object) => void> = {}, classes = new Set(["on"]);
  const el: MagicBoxUnitHoldBox = { contains: () => false, classList: { contains: c => classes.has(c), toggle: (c, yes) => (yes ? classes.add(c) : classes.delete(c)) } };
  vm.runInContext(html.slice(html.indexOf("function magicHold("), html.indexOf('addEventListener("focusin"')),
    vm.createContext({ MB: { el, came: null }, addEventListener: (type, fn) => { on[type] = fn; } } satisfies MagicBoxUnitSandbox));
  const shade: { closest: (sel: string) => unknown } = { closest: sel => (sel === "#mbshade" ? shade : null) }, board = { closest: () => null };
  classes.add("held"); on.pointerdown({ target: shade });
  assert.equal(classes.has("held"), true, "held");
  on.pointerdown({ target: board });
  assert.equal(classes.has("held"), false, "a press anywhere else on the board still takes the keys");
  on.pointerdown({ target: shade });
  assert.equal(classes.has("held"), false, "not held");
  assert.match(html, /for \(const b of \[MB\.el\.querySelector\("\.mbclose"\), MB\.grow, MB\.shade\]\) b\.addEventListener\("mousedown", e => e\.preventDefault\(\)\);/);
  assert.match(html, /MB\.bigFrom = from && from !== document\.body \? from : null;\s*MB\.bigHeld = MB\.el\.classList\.contains\("held"\);/);
});

test("on the Mac the block caret of a field under the expanded box is not drawn over it, and is drawn again once the box is down", () => {
  // the caret is laid again as the box goes up, and once its shade has gone
  const { ctx, bodyClasses, timers } = boardBig();
  const laid: string[] = [];
  ctx.queueFatCaret = () => laid.push([...bodyClasses].sort().join(" "));
  ctx.magicBig(null);
  assert.deepEqual(laid, ["mbbig mbup"], "as the box goes up");
  ctx.magicSmall();
  assert.equal(laid.length, 1, "not as it sets off back, with its shade still up");
  timers.splice(0).forEach(f => f());
  assert.deepEqual(laid, ["mbbig mbup", ""], "and once the shade has gone");
  // the caret's own rule, run on stand-ins: while the box is up, a field on the
  // stage outside the box is under it, and one over the stage or in the box is not
  const html = read("index.html");
  const rule = html.match(/\n  const underBox = el => [\s\S]*?;\n/);
  assert.ok(rule, "the rule is in the caret's block");
  const classes = new Set(), stage = {}, inBox = new Set();
  const field: (onStage: boolean) => { closest: (sel: string) => unknown } = onStage => ({ closest: sel => (sel === "#stage" && onStage ? stage : null) });
  const scope = vm.createContext({ document: { body: { classList: { contains: c => classes.has(c) } } },
    MB: { el: { contains: x => inBox.has(x) } } } satisfies MagicBoxUnitSandbox);
  vm.runInContext(rule[0].replace("const underBox", "var underBox"), scope);
  const title = field(true), typing = field(true), search = field(false), page = field(true);
  inBox.add(page);
  const under = () => [title, typing, search, page].map(f => scope.underBox(f));
  assert.deepEqual(under(), [false, false, false, false], "the box down");
  classes.add("mbup");
  assert.deepEqual(under(), [true, true, false, false], "the box up: the title and the typing box under it");
  // and the caret is put out for such a field before anything else is measured
  assert.match(html, /if \(!cur \|\| !cur\.isConnected\)\{ cur = null; hide\(\); return; \}\n    if \(underBox\(cur\)\)\{ hide\(\); return; \}/);
});

test("on the phone the button lifts the box into the top layer over a shade, to the whole screen with its buttons inside the safe areas, and the drawer puts it back first", () => {
  const { ctx, PB, box, body, listeners, cut } = phoneBoxScript(read("m.html"));
  const order: string[] = [];
  const popover = (el: any, name: string) => Object.assign(el, { attrs: {}, up: false,
    setAttribute(k, v) { el.attrs[k] = v; }, removeAttribute(k) { delete el.attrs[k]; },
    showPopover() { el.up = true; order.push(name + " up"); }, hidePopover() { el.up = false; order.push(name + " down"); },
    matches: s => s === ":popover-open" && el.up, getAnimations: () => [], animate() { return {}; } } satisfies MagicBoxUnitStandIn);
  popover(box, "box");
  popover(cut[0], "cut");
  const boxClasses = new Set();
  box.classList = { add: c => boxClasses.add(c), remove: c => boxClasses.delete(c), contains: c => boxClasses.has(c) };
  // the shade and the probe of the safe areas, which wears the box's edge line at the width it is
  // drawn at
  let shade: any = null, made = 0;
  ctx.document.createElement = () => {
    const el = popover({ style: { borderTopWidth: "0.5px" }, addEventListener() {}, append() {},
      getBoundingClientRect: () => ({ left: 0, top: 47, width: 402, height: 874 - 47 - 34 }) }, ["shade"][made++] || "part");
    if (!shade) shade = el;
    return el;
  };
  const timers: (() => void)[] = [];
  Object.assign(ctx, { innerHeight: 874, window: {}, cardPictureStill: () => true, cardPictureShown: null, imeKey: () => false,
    clearTimeout() {}, setTimeout: fn => timers.push(fn) } satisfies MagicBoxUnitStandIn);
  const { BIG, grow } = api();
  Object.assign(ctx.MagicBox, { BIG, grow });
  Object.assign(PB.view, { big: false, expand(on: boolean) { this.big = !!on; } });
  body.querySelector = s => s === ".mbaway" ? null : { getBoundingClientRect: () => ({ bottom: 81 }), style: { paddingBottom: "16px" } };
  ctx.phoneMagicBig(null);
  assert.equal(PB.view.big, true);
  // the box goes up in the outermost of the four boxes round it, never on its own: an iPhone read a
  // box that went up itself, in the same task, at its size in the drawer at its new place, and its
  // glide set off from nearly the whole screen
  assert.deepEqual(order, ["shade up", "cut up"], "the shade goes up first, under the box's outermost cut box, which holds the box");
  assert.equal(cut[0].attrs.popover, "manual");
  assert.equal(box.attrs!.popover, undefined, "the box itself is no popover");
  const px: (v: string) => number = v => parseFloat(v);
  assert.ok(boxClasses.has("full"), "one that does not travel is landed at once");
  assert.deepEqual([box.style.left, box.style.top, box.style.width, box.style.height], ["0px", "0px", "402px", "874px"], "the whole screen");
  // its buttons stand where the box's own corners stood at 95% of the screen across, under the
  // notch and over the home bar, the edge line it no longer draws counted in
  assert.ok(close(px(box.style["--mb-big-l"]), 402 * .025 + .5) && close(px(box.style["--mb-big-r"]), 402 * .025 + .5), "95% of the screen across");
  assert.equal(px(box.style["--mb-big-b"]), 34 + .5, "over the home bar");
  // a site that will not be framed fills the screen too, its buttons in the same places
  body.querySelector = s => s === ".mbaway" ? {} : { getBoundingClientRect: () => ({ bottom: 81 }), style: { paddingBottom: "16px" } };
  ctx.phoneMagicPlaceBig();
  assert.deepEqual([box.style.left, box.style.top, box.style.width, box.style.height], ["0px", "0px", "402px", "874px"]);
  assert.equal(px(box.style["--mb-big-b"]), 34 + .5);
  // with a keyboard up it ends at the keyboard's top, standing where the page's shell stands, and
  // every reading of the keyboard places it again; the keyboard gone, it is the whole screen
  const shell = (obstructed: boolean, top: number | null, height: number | null) => {
    Object.assign(ctx, { appliedObstruction: obstructed, appliedTop: top, appliedVvHeight: height });
    vm.runInContext("applyShell()", ctx);
    return [box.style.left, box.style.top, box.style.width, box.style.height];
  };
  assert.deepEqual(shell(true, 0, 538), ["0px", "0px", "402px", "538px"], "above the keyboard");
  assert.deepEqual(shell(true, 140, 538), ["0px", "140px", "402px", "538px"], "with the viewport slid under it");
  assert.deepEqual(shell(false, null, null), ["0px", "0px", "402px", "874px"], "the keyboard gone");
  assert.equal(px(box.style["--mb-big-b"]), 34 + .5, "its buttons where they stood");
  body.querySelector = s => s === ".mbaway" ? null : { getBoundingClientRect: () => ({ bottom: 81 }), style: { paddingBottom: "16px" } };
  // the drawer under the shade keeps the foot the box had in it
  box.offsetHeight = 793;
  assert.equal(ctx.phoneMagicFoot(), 89);
  // every press on the box is its own while it is expanded: no pull of the drawer starts
  let stopped = 0;
  for (const fn of box.on.touchstart) fn({ stopPropagation: () => stopped++ });
  assert.equal(stopped, 1);
  // Escape, heard first, puts it back in the drawer, with reduced motion at once, and the shade
  // goes once it has faded
  const esc = listeners.keydown.find(l => l.opts === true);
  const e = { key: "Escape", repeat: false, defaultPrevented: false, taken: false,
    preventDefault() { e.defaultPrevented = true; }, stopImmediatePropagation() { e.taken = true; } };
  esc!.fn(e);
  assert.ok(e.taken && e.defaultPrevented);
  assert.equal(PB.view.big, false);
  assert.deepEqual([box.up, cut[0].up], [false, false]);
  assert.equal(cut[0].attrs.popover, undefined);
  assert.equal(box.style.left, "");
  timers.splice(0).forEach(f => f());
  assert.equal(shade.up, false);
  for (const fn of box.on.touchstart) fn({ stopPropagation: () => stopped++ });
  assert.equal(stopped, 1, "back in the drawer, its presses are the drawer's as they always were");
  // the drawer setting out to go back, by any of its ways, and its keys, put the box back first
  ctx.phoneMagicBig(null);
  ctx.runMenu(ctx.tickets, 0);
  assert.equal(PB.view.big, false);
  ctx.phoneMagicBig(null);
  ctx.runMenu(ctx.tickets, 1);
  assert.equal(PB.view.big, true, "the drawer coming out leaves it");
  vm.runInContext("drawerKey(null, true)", ctx);
  assert.equal(PB.view.big, false);
  // and the box going, or another card's
  ctx.phoneMagicBig(null);
  vm.runInContext("phoneMagicOff()", ctx);
  assert.equal(PB.view.big, false);
});

test("on the phone a page in the box being typed in counts as typing, as the page's own fields do, so the keyboard is read for it", () => {
  const { ctx } = phoneBoxScript(read("m.html"));
  ctx.document.activeElement = { matches: (s: string) => s === "#mbface .mbframe" };
  assert.equal(vm.runInContext("editing()", ctx), true, "the frame of a page in the box holds the focus");
  ctx.document.activeElement = { matches: () => false };
  assert.equal(vm.runInContext("editing()", ctx), false, "anything else is left to the page's own test");
  ctx.document.activeElement = null;
  assert.equal(vm.runInContext("editing()", ctx), false, "nothing focused");
});

test("on the Mac a page glides, and its frame is held at the size it was drawn at, laid out once at the size the box lands at while unseen, and shown once it has drawn there", async () => {
  const { ctx, MB } = boardBig();
  // a move: what the glide made, with the time it has spent and a finish the test gives
  type Move = { keys: unknown; opts: { duration: number; easing: string }; cancelled: boolean; currentTime: number; startTime?: number | null; playState: string; ready: Promise<void>; onfinish?: () => void;
    effect: { getComputedTiming: () => { progress: number } }; progress: number; cancel: () => void };
  const move = (keys: unknown, opts: Move["opts"]): Move => { const a: Move = { keys: flat(keys), opts: flat(opts) as Move["opts"], cancelled: false, currentTime: 0, playState: "running",
    ready: Promise.resolve(), progress: 0, effect: { getComputedTiming: () => ({ progress: a.progress }) }, cancel() { a.cancelled = true; a.playState = "idle"; } }; return a; };
  const glides: Move[] = [], fades: Move[] = [], timers: { ms: number; fn: () => void }[] = [];
  const small = { left: "700px", top: "120px", width: "400px", height: "600px" };
  const body = MB.body as { style: Record<string, string>; querySelector: (sel: string) => unknown; animate: (keys: unknown, opts: Move["opts"]) => Move; offsetTop: number };
  const frame = {};
  body.querySelector = sel => sel === ":scope > .mbframe" ? frame : null;
  body.offsetTop = 36;
  body.animate = (keys, opts) => { const a = move(keys, opts); fades.push(a); return a; };
  MB.view.page = {};
  // the size the page is drawn at: beside the card or expanded; the box's own, less its bar, is where it lands
  Object.assign(ctx, { cardPictureStill: () => false, window: { setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms }) }, magicRest: () => MB.view.big ? 1 : 0.6,
    boxSeen: () => ({ opacity: "1" }), boxLanded: () => ({ opacity: "1" }),
    boxGlide: () => { const a = move([], { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" }); glides.push(a); return [a]; },
    getComputedStyle: (el: unknown) => el === body ? (MB.view.big ? { width: "1076px", height: "680px", opacity: "1" } : { width: "398px", height: "566px", opacity: "1" })
      : { ...MB.el.style, opacity: "1", display: "none", borderLeftWidth: "0px", borderRightWidth: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" },
    magicPlace: () => { if (MB.view.big) ctx.magicPlaceBig(); else Object.assign(MB.el.style, small); } });
  Object.assign(MB.el.style, small);
  const held = () => ({ flex: body.style.flex || "", width: body.style.width || "", height: body.style.height || "" });
  const land = () => ({ w: parseFloat(MB.el.style.width) + "px", h: parseFloat(MB.el.style.height) - 36 + "px" });
  const tick = () => Promise.resolve().then(() => Promise.resolve());
  // expanding: the page glides, the box is never animated by its own left, top, width or height, and the page is held at the size it is drawn at
  ctx.magicBig(null);
  assert.equal(glides.length, 1, "a page glides");
  assert.deepEqual(held(), { flex: "none", width: "398px", height: "566px" }, "held at the size it was drawn at from the first frame");
  // its fade out is on the move's own time and curve, gone by .12 of the way, and nothing is scaled
  assert.deepEqual(fades[0].keys, [{ opacity: 1 }, { opacity: 0, offset: 0.12 }, { opacity: 0 }]);
  assert.deepEqual(fades[0].opts, { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" });
  assert.ok(!fades.some(f => JSON.stringify(f.keys).includes("transform")), "no transform on the page, ever");
  // the landing size is given only once the page is unseen: the timer at the time the curve is at .12
  await tick();
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms > 40 && timers[0].ms < 70, "about 57 ms in");
  assert.deepEqual(held(), { flex: "none", width: "398px", height: "566px" }, "still the old size");
  glides[0].currentTime = 58;
  timers[0].fn();
  assert.deepEqual(held(), { flex: "none", width: land().w, height: land().h }, "the one resize, unseen");
  assert.equal(body.style.opacity, "0");
  assert.ok(fades[0].cancelled);
  // shown only once the page says it has drawn there, from where the box has got, never before .2 of the way
  const fadesBefore = fades.length;
  ctx.magicDrawn(100, 100);
  assert.equal(fades.length, fadesBefore, "a word for another size is not it");
  glides[0].progress = 0.1;
  ctx.magicDrawn(parseFloat(land().w), parseFloat(land().h));
  assert.deepEqual(fades.at(-1)!.keys, [{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], "in from no earlier than .2, whole .5 later");
  // landed with the page showing: let go, nothing more to fade
  glides[0].onfinish!();
  assert.deepEqual(held(), { flex: "", width: "", height: "" }, "let go as it lands, where it is that size already");
  assert.ok(!MB.move && !MB.el.classList.contains("moving"));
  // going back: held at the expanded size, whole to .6 and fading toward nothing at landing, still half
  // there when its frame takes its narrow size at .8 of the way, so the box is empty only while the page
  // draws itself there; in from no earlier than .88
  fades.length = 0; timers.length = 0;
  ctx.magicSmall();
  assert.deepEqual(held(), { flex: "none", width: "1076px", height: "680px" });
  assert.deepEqual(fades[0].keys, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0, offset: 1 }]);
  await tick();
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms > 145 && timers[0].ms < 165, "about 156 ms in, where the curve is at .8");
  assert.deepEqual(held(), { flex: "none", width: "1076px", height: "680px" }, "still the old size");
  glides[1].currentTime = 200;
  timers[0].fn();
  assert.deepEqual(held(), { flex: "none", width: "400px", height: "564px" }, "the box's own size beside the card, less its bar");
  assert.equal(body.style.opacity, "0", "what was left of the old page goes with the resize");
  assert.ok(fades[0].cancelled);
  glides[1].progress = 0.5;
  glides[1].startTime = 1234;
  ctx.magicDrawn(400, 564);
  assert.deepEqual(fades.at(-1)!.keys, [{ opacity: 0 }, { opacity: 0, offset: 0.88 }, { opacity: 1, offset: 1 }]);
  assert.equal(fades.at(-1)!.startTime, 1234, "on the move's own clock: started when the move did, not a frame behind it");
  glides[1].onfinish!();
  assert.deepEqual(held(), { flex: "", width: "", height: "" });
  // turned round on its way: the page showing keeps its size and fades out from the strength it has, never resized while it shows
  fades.length = 0; timers.length = 0;
  ctx.magicBig(null);
  ctx.getComputedStyle = (el: unknown) => el === body ? { width: "398px", height: "566px", opacity: "0.5" } : { ...MB.el.style, opacity: "1", display: "none", borderLeftWidth: "0px", borderRightWidth: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" };
  glides[2].currentTime = 100;
  ctx.magicSmall();
  assert.ok(glides[2].cancelled);
  assert.equal(held().flex, "none", "never let go while it shows");
  assert.deepEqual(fades.at(-1)!.keys, [{ opacity: 0.5 }, { opacity: 0.5, offset: 0.6 }, { opacity: 0, offset: 1 }], "out from where it was");
  // and in the gap (unseen) the swap runs at once
  ctx.getComputedStyle = (el: unknown) => el === body ? { width: "1076px", height: "680px", opacity: "0" } : { ...MB.el.style, opacity: "1", display: "none", borderLeftWidth: "0px", borderRightWidth: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" };
  fades.length = 0;
  ctx.magicBig(null);
  assert.equal(fades.length, 0, "no fade out of a page that is not showing");
  assert.deepEqual(held(), { flex: "none", width: land().w, height: land().h }, "laid out at its landing size at once");
  // landed before the page said it had drawn: a short fade, or 250 ms on if it never does
  ctx.getComputedStyle = (el: unknown) => el === body ? { width: "1076px", height: "680px", opacity: "1" } : { ...MB.el.style, opacity: "1", display: "none", borderLeftWidth: "0px", borderRightWidth: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" };
  glides.at(-1)!.onfinish!();
  assert.equal(body.style.opacity, "0", "waits, hidden");
  assert.equal(held().flex, "none");
  const never = timers.at(-1)!;
  assert.equal(never.ms, 250);
  never.fn();
  assert.deepEqual(fades.at(-1)!.keys, [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(fades.at(-1)!.opts.duration, 160);
  // a website says no word and is shown on landing with that fade; words and pictures are never held
  MB.view.page = null;
  ctx.magicSmall();
  glides.at(-1)!.onfinish!();
  assert.equal(fades.at(-1)!.opts.duration, 160);
  body.querySelector = () => null;
  const glided = glides.length;
  const words: Move[] = [];
  MB.el.animate = (keys, opts) => { const a = move(keys, opts as Move["opts"]); words.push(a); return a; };
  ctx.magicBig(null);
  assert.equal(glides.length, glided, "words are laid out again at every size, not glided");
  assert.ok(JSON.stringify(words[0].keys).includes("width"), "by their own left, top, width and height");
  assert.deepEqual(held(), { flex: "", width: "", height: "" });
  // a page still on its way is not held: hidden on the way, shown as the box lands
  body.querySelector = sel => sel === ":scope > .mbframe" ? frame : null;
  MB.el.classList.add("loading");
  body.style.opacity = "";
  ctx.magicSmall();
  assert.equal(body.style.opacity, "0");
  assert.deepEqual(held(), { flex: "", width: "", height: "" }, "the ring's body is not held");
});

test("on the Mac the card's next page stands at the height its last page had until it says its own, and another card's at the whole room", () => {
  // a page on its way has said no height, and at the whole room's height a short page's box
  // stood tall for the moment its page took, then shrank to it
  const html = read("index.html");
  const fn = (name: string) => { const at = html.indexOf("function " + name + "("); return html.slice(at, html.indexOf("\n}\n", at) + 3); };
  const classes = new Set(["on"]), style: Record<string, string> = { height: "191px" };
  const fit = fitAt(1440), most = place(CARD, fit);
  let want: { height: number } | null = null;
  const MB = { id: "c" as string | null, rev: 1, asked: 0, keep: 0, move: null, rise: { raf: 0, t: 1 },
    el: { style, classList: { add: (c: string) => { classes.add(c); }, remove: (...c: string[]) => c.forEach(x => classes.delete(x)), contains: (c: string) => classes.has(c), toggle() {} } },
    line: { classList: { remove() {} } }, body: { dataset: { kind: "html" } },
    bodies: new Map([["c", { rev: 2, box: { kind: "html" } }], ["d", { rev: 1, box: { kind: "html" } }], ["e", { rev: 1, box: { kind: "text" } }]]),
    view: { big: false, want: () => want, waiting: () => false, clear() {} } };
  const ctx = vm.createContext({ MB, MagicBox: api(), magicRoom: () => ({ S: 1, rect: CARD, fit, most }),
    magicSmall() {}, magicFadeStop() {}, magicBackIn() {}, magicMoveStop() {}, magicPlaceBig() {},
    // drawn: what it holds is shown, and placed
    magicDraw: (box: { kind: string }) => { MB.body.dataset.kind = box.kind; classes.add("on"); vm.runInContext("magicPlace()", ctx); } });
  vm.runInContext(fn("magicOff") + fn("magicLoad") + fn("magicPlace"), ctx);
  const whole = Math.round(most.height) + "px", tall = () => Math.round(parseFloat(style.height)) + "px";
  vm.runInContext('magicLoad("c", 2, false)', ctx);
  assert.equal(style.height, "191px", "the card's next page, before it says its height: the height the last one had");
  want = { height: 300 };
  vm.runInContext("magicPlace()", ctx);
  assert.equal(style.height, "300px", "and its own once it says it");
  // another card's page that has said none takes the whole room, as it did
  want = null;
  vm.runInContext('magicLoad("d", 1, false)', ctx);
  assert.equal(tall(), whole);
  // a card that showed words before its page: the words' height is no page's
  vm.runInContext('magicLoad("e", 1, false)', ctx);
  style.height = "84px";
  MB.bodies.set("e", { rev: 2, box: { kind: "html" } });
  vm.runInContext('magicLoad("e", 2, false)', ctx);
  assert.equal(tall(), whole);
  // and an expanded box's size is not the one beside the card
  MB.view.big = true;
  MB.bodies.set("e", { rev: 3, box: { kind: "html" } });
  vm.runInContext('magicLoad("e", 3, false)', ctx);
  assert.equal(vm.runInContext("MB.keep", ctx), 0);
});

test("on the Mac the box zooms out of its place beside the card and back into it as a picture does, its own rectangle eased in step with the shade", () => {
  const { ctx, MB } = boardBig();
  const html = read("index.html"), sheet = code(html.slice(0, html.indexOf("</style>")));
  const anims: MagicBoxUnitBoardBigAnim[] = [];
  MB.el.animate = (keys, opts) => { const a = { keys: flat(keys), opts: flat(opts), cancelled: false, playState: "running", currentTime: 0,
    cancel() { a.cancelled = true; a.playState = "idle"; } }; anims.push(a); return a; };
  // where the box is drawn: its own place, or wherever a move has got to
  let drawn: Record<string, string> | null = null;
  const small = { left: "700px", top: "120px", width: "400px", height: "600px" };
  const rect: (s: Record<string, string>) => Record<string, string> = s => ({ left: s.left, top: s.top, width: s.width, height: s.height });
  const veils: { keys: unknown; opts: unknown }[] = [];
  MB.veil.animate = (keys, opts) => { veils.push({ keys: flat(keys), opts: flat(opts) }); return { cancel() {} }; };
  Object.assign(ctx, { cardPictureStill: () => false, getComputedStyle: () => drawn || MB.el.style, magicRest: () => MB.view.big ? 1 : 0.6,
    boxSeen: () => ({ opacity: (drawn || MB.el.style).opacity }),
    magicPlace: () => { if (MB.view.big) ctx.magicPlaceBig(); else Object.assign(MB.el.style, small); } });
  // a faint box beside the card: the keys are in the card
  Object.assign(MB.el.style, small, { opacity: "0.6" });
  ctx.magicBig(null);
  const big = rect(MB.el.style);
  // the box is whole the whole way (its veil draws the strength it was drawn at, easing up to the expanded box's own)
  assert.deepEqual(anims[0].keys, [{ ...small, opacity: 1 }, { ...big, opacity: 1 }], "from its place beside the card to the expanded one");
  assert.deepEqual(veils[0], { keys: [{ opacity: 0.4 }, { opacity: 0 }], opts: { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" } });
  // the time of a card's picture zooming out of its card (openCardPicture) on Material's standard curve
  assert.deepEqual(anims[0].opts, { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
  assert.ok(MB.move === anims[0] && MB.el.classList.contains("moving"));
  // landed, it is placed as it always is
  anims[0].onfinish!();
  assert.ok(!MB.move && !MB.el.classList.contains("moving"));
  // and back into its place, over the shade until it lands (its lines to the card: the next test).
  // it sets off at the expanded box's full strength, and its last frame holds none: it ends on the
  // strength its own rules give it there, faint or not, so nothing is left to fade once it lands
  MB.el.style.opacity = "1";
  ctx.magicSmall();
  assert.deepEqual(anims[1].keys, [{ ...big, opacity: 1 }, { ...small, opacity: 1 }]);
  assert.deepEqual(veils[1].keys, [{ opacity: 0 }, { opacity: 0.4 }], "faint where it lands, with nothing left to fade");
  assert.deepEqual(anims[1].opts, { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
  assert.ok(MB.el.classList.contains("moving"));
  // turned round on its way, it sets off again from where it had got to, at the strength it had
  // got to, in the time it had spent, as the picture does, and never in less than .4 of the whole
  drawn = { left: "500px", top: "100px", width: "800px", height: "700px", opacity: "0.8" };
  anims[1].currentTime = 150;
  ctx.magicBig(null);
  assert.ok(anims[1].cancelled);
  assert.deepEqual(anims[2].keys, [{ ...drawn, opacity: 1 }, { ...big, opacity: 1 }]);
  assert.deepEqual(veils[2].keys, [{ opacity: 1 - 0.8 }, { opacity: 0 }], "from the strength it had got to");
  assert.equal(anims[2].opts.duration, 150);
  anims[2].currentTime = 30;
  ctx.magicSmall();
  assert.equal(anims[3].opts.duration, 120);
  ctx.magicBig(null);
  drawn = null;
  anims[4].onfinish!();
  // with reduced motion it does not travel: it fades in where it now stands, quickly
  ctx.cardPictureStill = () => true;
  ctx.magicSmall();
  assert.deepEqual(anims[5].keys, [{ opacity: 0, offset: 0 }]);
  assert.deepEqual(anims[5].opts, { duration: 160, easing: "ease" });
  assert.ok(!MB.move && !MB.el.classList.contains("moving"));
  // nothing places it on its way, and the box going stops it where it is
  assert.match(html, /function magicPlace\(\)\{\s*if \(!MB\.el \|\| !MB\.el\.classList\.contains\("on"\)\) return;\s*if \(MB\.move\) return;/);
  assert.match(html, /magicFadeStop\(\); \}\s*if \(!keep\) magicMoveStop\(\);/);
  // the shade fades on the same time and curve, quickly with reduced motion, and the box on its way stands over it
  assert.match(html, /const BIG_MS = CARD_PICTURE_MS, BIG_EASE = "cubic-bezier\(0\.4, 0, 0\.2, 1\)", BIG_FADE_MS = 160;/);
  assert.match(read("card-logic.js"), /const CARD_PICTURE_EASE = "cubic-bezier\(0\.25, 1, 0\.5, 1\)";/);
  // by its strength, never its colour, which now and then showed the colour it set off from for one frame as it ended
  assert.match(sheet, /body\.focus #mbshade\{[^}]*transition:opacity \.3s cubic-bezier\(0\.4, 0, 0\.2, 1\), visibility 0s linear \.3s\}/);
  assert.match(sheet, /@media \(prefers-reduced-motion: reduce\)\{\s*body\.focus #mbshade\{transition:opacity \.16s ease, visibility 0s linear \.16s !important\}/);
  assert.doesNotMatch(sheet.slice(sheet.indexOf("#mbshade{display:none}"), sheet.indexOf("body.focus.mbup #stage")), /transition:background-color/);
  const z: (sel: string) => number = sel => +sheet.match(new RegExp(sel + "\\{[^}]*z-index:(\\d+)"))![1];
  assert.ok(z("body\\.focus #magicbox\\.moving\\.on") > z("body\\.focus #mbshade"), "on its way back the box stays over the shade");
  // on its way no rule gives it a strength, so the move's is the one drawn, and the box's own .2s
  // fade is off, so it never fades on its own as it lands; expanded it is whole, beside the card
  // whole if held and faint if not
  assert.equal(sheet.match(/\n  body\.focus #magicbox\.moving\.on\{([^}]*)\}/)![1], "z-index:61; transition:box-shadow .2s");
  assert.match(sheet, /\n  body\.focus #magicbox\.big\.on\{z-index:61; opacity:1; box-shadow:var\(--sheet-box\)\}/);
  assert.match(sheet, /\n  :is\(#magicbox, #pipebox\)\.held\{box-shadow:var\(--sheet-box\); opacity:1\}/);
  assert.match(sheet, /\n  :is\(#magicbox, #pipebox\)\{[^}]*opacity:var\(--shade-unselected\); transition:box-shadow \.2s, opacity \.2s\}/);
  // a small picture shrinks with the box from where it stood
  assert.match(read("card-tokens.css"), /\.magicbox:is\(\.big, \.moving\) \.mbimg\{object-fit:scale-down\}/);
});

test("on the Mac the box's move draws no line to the card: it expands and comes back on its own time and curve alone", () => {
  const { ctx, MB } = boardBig();
  const html = read("index.html");
  const moves: MagicBoxUnitBoardBigAnim[] = [];
  MB.el.animate = (keys, opts) => { const a = { keys: flat(keys), opts: flat(opts), playState: "running", currentTime: 0,
    cancel() { a.playState = "idle"; } }; moves.push(a); return a; };
  const small = { left: "700px", top: "120px", width: "400px", height: "600px" };
  Object.assign(ctx, { cardPictureStill: () => false, getComputedStyle: () => MB.el.style, magicRest: () => 1, boxSeen: () => ({ opacity: "0.6" }),
    magicPlace: () => { if (MB.view.big) ctx.magicPlaceBig(); else Object.assign(MB.el.style, small); } } satisfies MagicBoxUnitSandbox);
  const move = { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
  Object.assign(MB.el.style, small, { opacity: "0.6" });
  ctx.magicBig(null);
  assert.deepEqual(moves[0].opts, move);
  moves[0].onfinish!();
  ctx.magicSmall();
  assert.deepEqual(moves[1].opts, move);
  // the page keeps no line, its fade or its stop
  assert.ok(!/magicLineFade|magicLineStop|lineFade|MB\.line/.test(html), "a line to the card is still in the page");
  assert.match(html, /if \(!keep\) magicMoveStop\(\);\s*MB\.keep = 0;/);
});

test("on the Mac the keys moving while the box is on its way ease the veil to the box's new strength from where it is, over the box's own .2s", () => {
  const html = read("index.html");
  const src = html.slice(html.indexOf("function magicHold("), html.indexOf("// where the person is on the card as the box takes the keys"));
  const classes = new Set(["on"]), anims: { keys: unknown; opts: unknown }[] = [];
  let veil = "0.28";
  const MB: MagicBoxUnitMacKeysMB = { el: { classList: { contains: c => classes.has(c), toggle: (c, yes) => (yes ? classes.add(c) : classes.delete(c)) },
    }, veil: { animate: (keys, opts) => { anims.push({ keys: flat(keys), opts: flat(opts) }); return { cancel() {} }; } }, moveParts: [], move: null, came: null };
  // the veil's strength as it is drawn, and the strength the box rests at: faint while the keys are in the card, whole once the box holds them
  const ctx = vm.createContext({ MB, getComputedStyle: () => ({ opacity: veil }), magicRest: () => classes.has("held") ? 1 : 0.6 });
  vm.runInContext(src, ctx);
  // standing beside the card the class is all there is, which the box's own .2s fade eases
  ctx.magicHold(true); ctx.magicHold(false);
  assert.equal(anims.length, 0);
  // on its way, from the strength it is drawn at as the keys move, to the one the move now gives it
  MB.move = {};
  ctx.magicHold(true);
  assert.equal(classes.has("held"), true);
  assert.deepEqual(anims, [{ keys: [{ opacity: "0.28" }, { opacity: 0 }], opts: { duration: 200, easing: "ease", fill: "forwards" } }]);
  // the keys staying where they are change nothing
  ctx.magicHold(true);
  assert.equal(anims.length, 1);
  veil = "0.05";
  ctx.magicHold(false);
  assert.deepEqual(anims[1].keys, [{ opacity: "0.05" }, { opacity: 0.4 }]);
  assert.equal(classes.has("held"), false);
});

test("on the phone the box zooms out of its place in the drawer and back into it as a picture does, in the top layer both ways", () => {
  const { ctx, PB, box, body, anims, cut } = phoneBoxScript(read("m.html"));
  const boxClasses = new Set(), timers: (() => void)[] = [];
  const popover: (el: any) => any = el => Object.assign(el, { attrs: {}, up: false,
    setAttribute(k, v) { el.attrs[k] = v; }, removeAttribute(k) { delete el.attrs[k]; },
    showPopover() { el.up = true; }, hidePopover() { el.up = false; }, matches: s => s === ":popover-open" && el.up } satisfies MagicBoxUnitStandIn);
  popover(box);
  box.classList = { add: c => boxClasses.add(c), remove: c => boxClasses.delete(c), contains: c => boxClasses.has(c) };
  // in the drawer the box stands where the drawer lays it out; up in the top layer with the outermost
  // of the four boxes round it, where its style puts it
  const px: (v: string) => number = v => parseFloat(v), up = () => cut[0].up;
  let mid: { left: number; top: number; width: number; height: number } | null = null;
  box.getBoundingClientRect = () => {
    const s = box.style;
    if (up() && mid) return mid;
    return up() ? { left: px(s.left), top: px(s.top), width: px(s.width), height: px(s.height) }
      : { left: 28, top: 140, width: px(s.width), height: px(s.height) };
  };
  ctx.document.createElement = () => popover({ style: {}, addEventListener() {}, append() {}, getAnimations: () => [], animate() { return {}; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 402, height: 874 }) });
  Object.assign(ctx, { innerHeight: 874, window: {}, cardPictureStill: () => false, cardPictureShown: null, imeKey: () => false,
    clearTimeout() {}, setTimeout: fn => timers.push(fn) } satisfies MagicBoxUnitStandIn);
  const { BIG, grow } = api();
  Object.assign(ctx.MagicBox, { BIG, grow });
  Object.assign(PB.view, { big: false, expand(on: boolean) { this.big = !!on; } });
  body.querySelector = s => s === ".mbaway" ? null : { getBoundingClientRect: () => ({ bottom: 81 }), style: { paddingBottom: "16px" } };
  // how the box is drawn in the drawer: its corner, its edge line's colour and its padding, or
  // wherever a move caught on its way had got to
  ctx.getComputedStyle = el => el !== box ? el.style
    : { ...box.style, borderTopLeftRadius: mid ? "5px" : "14px", borderTopColor: mid ? "rgb(9, 9, 9)" : "rgb(7, 7, 7)",
      paddingTop: mid ? "20px" : "0px", paddingBottom: mid ? "10px" : "0px" };
  const moves = () => anims.filter(a => a.part === "box");
  const keys: (i: number) => any = i => flat(moves()[i].keys), opts: (i: number) => any = i => flat(moves()[i].opts);
  const rect: (s: MagicBoxUnitPhoneStyle) => Record<string, string> = s => ({ left: s.left, top: s.top, width: s.width, height: s.height });
  ctx.phoneMagicFit();
  const inDrawer = { left: "28px", top: "140px", width: box.style.width, height: box.style.height };
  const drawn = { borderRadius: "14px", borderColor: "rgb(7, 7, 7)", paddingTop: "0px", paddingBottom: "0px" };
  ctx.phoneMagicBig(null);
  // the box's own rectangle on the way, the safe probe wearing no edge line here, so the screen itself
  const last = { left: "0px", top: "0px", width: "402px", height: "874px", borderRadius: "0px", borderColor: "transparent",
    paddingTop: "0px", paddingBottom: box.style["--mb-big-b"] };
  assert.deepEqual(keys(0), [{ ...inDrawer, ...drawn }, last], "out of its place in the drawer to the whole screen, its corner, edge line and padding with it");
  assert.deepEqual(opts(0), { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)", fill: "forwards" });
  // its two buttons go from the bar's ends to where they stand, on their own left only: the expand
  // button (first) at the right end, the cross (second) at the left
  const buttons = () => anims.filter(a => a.part === "button");
  assert.deepEqual(buttons().map(a => flat(a.keys)), [[{ left: "0px" }, { left: "-" + box.style["--mb-big-r"] }], [{ left: "0px" }, { left: box.style["--mb-big-l"] }]]);
  assert.ok(up() && !box.up && PB.move === moves()[0] && !boxClasses.has("full"));
  moves()[0].onfinish!();
  assert.ok(!PB.move);
  assert.ok(boxClasses.has("full") && moves()[0].cancelled && buttons().every(a => a.cancelled), "landed on the whole screen, the move's animations let go");
  assert.deepEqual(rect(box.style), { left: "0px", top: "0px", width: "402px", height: "874px" }, "the whole screen");
  const big = rect(box.style);
  // back: lifted over the shade again where it stands in the drawer, and carried there
  ctx.phoneMagicSmall(true);
  assert.ok(!boxClasses.has("full"));
  assert.deepEqual(keys(1), [last, { ...inDrawer, ...drawn }], "from the expanded place back into its own in the drawer");
  assert.deepEqual(opts(1), { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)", fill: "forwards" });
  assert.deepEqual(buttons().slice(2, 4).map(a => flat(a.keys)), [[{ left: "-" + box.style["--mb-big-r"] }, { left: "0px" }], [{ left: box.style["--mb-big-l"] }, { left: "0px" }]]);
  assert.ok(up() && cut[0].attrs.popover === "manual" && boxClasses.has("moving"), "up over the shade on its way");
  // the drawer keeps the foot the box lands with, whatever the moving box measures
  box.offsetHeight = 400;
  assert.equal(ctx.phoneMagicFoot(), 89);
  box.offsetHeight = 89;
  moves()[1].onfinish!();
  assert.ok(!up() && cut[0].attrs.popover === undefined && !boxClasses.has("moving") && box.style.left === "", "landed in the drawer");
  // turned round on its way back, it lands and sets off again from where it had got to, in the
  // time it had spent, as the picture does
  ctx.phoneMagicBig(null);
  moves()[2].onfinish!();
  ctx.phoneMagicSmall(true);
  mid = { left: 20, top: 80, width: 360, height: 500 };
  Object.assign(moves()[3], { playState: "running", currentTime: 150 });
  ctx.phoneMagicBig(null);
  mid = null;
  assert.ok(moves()[3].cancelled);
  assert.deepEqual(keys(4), [{ left: "20px", top: "80px", width: "360px", height: "500px", borderRadius: "5px",
    borderColor: "rgb(9, 9, 9)", paddingTop: "20px", paddingBottom: "10px" }, last]);
  assert.equal(opts(4).duration, 150);
  moves()[4].onfinish!();
  // the drawer setting out to go back lands a box still on its way at once
  ctx.phoneMagicSmall(true);
  ctx.runMenu(ctx.tickets, 0);
  assert.ok(moves()[5].cancelled && !PB.move && !up() && !boxClasses.has("moving"));
  // with reduced motion it does not travel: it fades in where it now stands, quickly
  ctx.cardPictureStill = () => true;
  ctx.phoneMagicBig(null);
  assert.deepEqual(keys(6), [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(opts(6), { duration: 160, easing: "ease" });
  // the button, Escape and the shade glide it back; the drawer, its keys and the box going put it back at once
  const page = read("m.html");
  assert.match(page, /escape: \(\) => \{ if \(!cardPictureShown\) phoneMagicSmall\(true\); \},/);
  assert.match(page, /if \(PB\.view\.big\) phoneMagicSmall\(true\);\s*else phoneMagicBig\(from\);/);
  assert.match(page, /shade\.addEventListener\("click", \(\) => phoneMagicSmall\(true\)\);/);
  assert.match(page, /if \(!e\.repeat\) phoneMagicSmall\(true\);/);
  assert.match(page, /function phoneMagicOff\(fade\)\{[\s\S]*?if \(!\(fade && PB\.drawn && !cardPictureStill\(window\) && \(big \|\| out\)\)\)\{\s*phoneMagicSmall\(\);/);
  assert.match(code(page), /#mbface:is\(\.big, \.moving\)\{position:fixed; inset:auto; margin:0;/);
  // the picture's own time and curve, and the shade fades on the move's
  assert.match(page, /const PB_BIG_MS = CARD_PICTURE_MS, PB_BIG_EASE = CARD_PICTURE_EASE, PB_FADE_MS = 160, PB_SHADE_SLACK_MS = 400;/);
  assert.match(page, /shade\.animate\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\], phoneMagicTime\(was \? was\.part : 1\)\);/);
});

// the phone's box out in the drawer, which is at rest, with each reading of the card list counted and each fit of the
// drawer (fitList) counted; the box's height is the one its style gives it, as the page reads it back (offsetHeight)
function phoneCloseScript() {
  const { ctx, PB, box, anims, cut, parts, classes } = phoneBoxScript(read("m.html"));
  const boxClasses = new Set<string>();
  const popover: (el: any) => any = el => Object.assign(el, { attrs: {}, up: false,
    setAttribute(k, v) { el.attrs[k] = v; }, removeAttribute(k) { delete el.attrs[k]; },
    showPopover() { el.up = true; }, hidePopover() { el.up = false; }, matches: s => s === ":popover-open" && el.up } satisfies MagicBoxUnitStandIn);
  popover(box);
  box.classList = { add: c => boxClasses.add(c), remove: c => boxClasses.delete(c), contains: c => boxClasses.has(c) };
  const px: (v: string) => number = v => parseFloat(v);
  box.getBoundingClientRect = () => cut[0].up ? { left: px(box.style.left), top: px(box.style.top), width: px(box.style.width), height: px(box.style.height) }
    : { left: 28, top: 140, width: px(box.style.width), height: px(box.style.height) };
  ctx.document.createElement = () => popover({ style: {}, addEventListener() {}, append() {}, getAnimations: () => [], animate() { return {}; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 402, height: 874 }) });
  Object.assign(ctx, { innerHeight: 874, window: {}, cardPictureStill: () => false, cardPictureShown: null, imeKey: () => false,
    clearTimeout() {}, setTimeout() {} } satisfies MagicBoxUnitStandIn);
  const { BIG, grow } = api();
  Object.assign(ctx.MagicBox, { BIG, grow });
  Object.assign(PB.view, { big: false, expand(on: boolean) { this.big = !!on; } });
  ctx.getComputedStyle = el => el !== box ? el.style
    : { ...box.style, borderTopLeftRadius: "14px", borderTopColor: "rgb(7, 7, 7)", paddingTop: "0px", paddingBottom: "0px" };
  // the box out in the drawer, which is at rest; each reading of the list counted
  classes.add("boxface"); classes.add("drawer-settled");
  const seen = { readings: 0, fits: 0, heights: [] as string[] };
  parts.tiklist.getBoundingClientRect = () => { seen.readings++; return { bottom: parts.listEnd }; };
  Object.defineProperty(box, "offsetHeight", { get: () => px(box.style.height) || 89, configurable: true });
  const real = ctx.fitList;
  ctx.fitList = (now?: boolean) => { seen.fits++; seen.heights.push(box.style.height); return real(now); };
  return { ctx, PB, box, anims, cut, parts, classes, seen };
}

// putting the expanded box back once laid the hidden card list out before the box set off: its cap read again
// (phoneMagicCap) and the drawer fitted (fitList), each with the list put back in place for an instant, so on the
// iPhone Simulator every close stood still 30 to 50 ms after the tap where an open sets off at once. it now sets
// off fitted to the cap it had in the drawer, landing where it did, and the list is read and the drawer fitted as
// it lands; a close that does not set off after all (reduced motion) is fitted whole at once (20261208)
test("on the phone the box glides back into the drawer with no reading of the card list before it sets off, and the drawer is fitted as it lands", () => {
  const { ctx, PB, box, anims, cut, parts, seen } = phoneCloseScript();
  const moves = () => anims.filter(a => a.part === "box");
  ctx.phoneMagicFit();
  assert.ok(seen.readings > 0, "fitted in the drawer, the list is read");
  const inDrawer = { left: "28px", top: "140px", width: box.style.width, height: box.style.height,
    borderRadius: "14px", borderColor: "rgb(7, 7, 7)", paddingTop: "0px", paddingBottom: "0px" };
  ctx.phoneMagicBig(null);
  moves()[0].onfinish!();
  // the close: nothing of the list read before the box sets off, and it sets off for the place it had
  seen.readings = 0; seen.fits = 0;
  ctx.phoneMagicSmall(true);
  assert.equal(moves().length, 2, "it glides back");
  assert.equal(seen.readings, 0, "the card list is not laid out before the box sets off");
  assert.equal(seen.fits, 0, "nothing changed while it was expanded, so the drawer is not fitted before it sets off either");
  assert.deepEqual(flat(moves()[1].keys)[1], inDrawer, "and it lands where it stood in the drawer");
  moves()[1].onfinish!();
  assert.ok(seen.readings > 0, "as it lands, the list is read and the drawer fitted");
  assert.deepEqual({ width: box.style.width, height: box.style.height }, { width: inDrawer.width, height: inDrawer.height }, "at the size it landed at");
  // with reduced motion it does not set off, and is fitted whole at once
  ctx.cardPictureStill = () => true;
  ctx.phoneMagicBig(null);
  seen.readings = 0;
  ctx.phoneMagicSmall(true);
  assert.ok(!PB.move && seen.readings > 0, "fitted whole as it is put back");
  // the wiring as the page has it
  const page = read("m.html");
  assert.match(page, /const cap = going && PB\.cap !== undefined \? PB\.cap : phoneMagicCap\(\);/);
  assert.match(page, /if \(tickets\.classList\.contains\("boxface"\) && !going\) fitList\(\);/);
  assert.match(page, /phoneMagicFit\(going\);\n  if \(going && PB\.el\.offsetHeight !== PB\.foot\) phoneMagicFit\(\);\n[^]*?  if \(glide\) phoneMagicMove\(was\);\n  if \(!PB\.move\)\{ if \(going\) phoneMagicFit\(\); PB\.view\.solo\(null\); \}/);
});

// the cap the box glides back with is the one it had in the drawer, which is out of date when the window grew while it was
// expanded (the keyboard going down on a phone that resizes its page, a turn from landscape to portrait, a Mac window made
// taller) or its words changed: it glided back to its old size and jumped to the new one on landing (52, 231 and 94px in
// the reviewer's cases), or the card under it moved only after it had landed. a box that is another size with the cap it
// had than the foot it was expanded with is fitted afresh at once, as before (the cap read again, the drawer fitted around
// the box at the size it will land at, so the card goes down with the glide); one that is the same size is not (20261208)
test("on the phone a box whose size changed while it was expanded is fitted afresh and the drawer fitted before it sets off", () => {
  const { ctx, PB, box, anims, seen } = phoneCloseScript();
  const moves = () => anims.filter(a => a.part === "box");
  const cap: () => number = () => vm.runInContext("phoneMagicCap()", ctx);
  // out in the drawer in a window with 60px for it, a box with 89px of words, and a cap that is a little more than the
  // room (the page's is a few px more: the drawer's room is what holds the box)
  ctx.tickets.clientHeight = 60;
  ctx.listRoom = -671;
  ctx.phoneMagicFit();
  assert.equal(box.offsetHeight, 60, "fitted to the room it has");
  ctx.phoneMagicBig(null);
  moves()[0].onfinish!();
  assert.equal(PB.foot, 60, "the foot it was expanded with");
  const held = PB.cap;
  assert.ok(held > 60 && held < 89, "a cap of " + held);
  // the window grows while it is expanded: the room, and the list's, with it
  ctx.tickets.clientHeight = 433;
  ctx.listRoom = 700;
  const fresh = cap();
  assert.ok(fresh > held, "a cap read now is more than the one it had");
  seen.readings = 0; seen.fits = 0; seen.heights.length = 0;
  ctx.phoneMagicSmall(true);
  assert.equal(moves().length, 2, "it glides back");
  assert.ok(seen.fits > 0, "the drawer is fitted before it sets off, as the card has to go down with the box");
  assert.equal(seen.heights[0], "89px", "around the box at the size it will land at, not the one the cap it had gives (the card's run goes to where the box ends)");
  assert.ok(seen.readings > 0, "with the card list read for it");
  assert.equal(PB.cap, fresh, "the cap is read afresh");
  const to = flat(moves()[1].keys)[1];
  assert.equal(to.height, "89px", "it glides to the size it will stand at");
  moves()[1].onfinish!();
  assert.equal(box.style.height, to.height, "and lands at the size it glided to, with no jump");
  // the window shrinks while it is expanded: smaller than its foot with the cap it had
  ctx.phoneMagicBig(null);
  moves()[2].onfinish!();
  assert.equal(PB.foot, 89);
  ctx.tickets.clientHeight = 50;
  ctx.listRoom = 400;
  seen.fits = 0; seen.heights.length = 0;
  ctx.phoneMagicSmall(true);
  assert.ok(seen.fits > 0, "a window that shrank fits the drawer before it sets off too");
  assert.equal(seen.heights[0], "50px", "around the box at the size it will land at");
  assert.equal(flat(moves()[3].keys)[1].height, "50px", "to the size it will stand at");
  moves()[3].onfinish!();
  assert.equal(box.style.height, "50px");
  // the wiring as the page has it
  assert.match(read("m.html"), /phoneMagicFit\(going\);\n  if \(going && PB\.el\.offsetHeight !== PB\.foot\) phoneMagicFit\(\);/);
});

// a picture's glide out sets off only once its first frames are drawn: the first lays the box out on the
// whole screen and draws it there, and on the iPhone Simulator the one after it always took two of the
// screen's frames. started at once the box was first drawn 22 to 74% of the way out, started on the second
// frame 51 to 53%, started on the third 36 to 39%. started a screen's frame after the third, the screen drew
// the outermost of the cut's boxes on its way while the rest stood at their start, the box at its size in
// the drawer some 100px lower (7 of 10), so it starts on the third, on that frame's clock, with nothing
// added (20261208). until then the glide's parts and the shade stand at their start
test("on the phone a picture's glide out waits for its first frames to be drawn, standing at its start with the shade, and the way back does not wait", () => {
  const { ctx, PB, box, cut } = phoneBoxScript(read("m.html"));
  const boxClasses = new Set<string>(), timers: (() => void)[] = [], frames: (() => void)[] = [];
  box.classList = { add: c => boxClasses.add(c), remove: c => boxClasses.delete(c), contains: c => boxClasses.has(c) };
  Object.assign(box, { showPopover() {}, hidePopover() {}, setAttribute() {}, removeAttribute() {}, matches: () => false,
    getBoundingClientRect: () => ({ left: 28, top: 140, width: 346, height: 220 }) } satisfies MagicBoxUnitStandIn);
  // an animation as the page gets it: its timing, which a hold changes, and its start on the timeline
  type Held = { part: string; opts: Record<string, unknown>; startTime: number | null; cancelled: boolean; playState: string;
    effect: { getTiming: () => { fill: unknown }; updateTiming: (t: object) => void }; cancel: () => void; onfinish?: () => void };
  const made: Held[] = [];
  const held = (part: string, opts: Record<string, unknown>): Held => {
    const a: Held = { part, opts: { ...opts }, startTime: null, cancelled: false, playState: "running",
      effect: { getTiming: () => ({ fill: a.opts.fill ?? "auto" }), updateTiming: t => { Object.assign(a.opts, t); } }, cancel() { a.cancelled = true; a.playState = "idle"; } };
    made.push(a);
    return a;
  };
  // the shade, which fades in by an animation of its own, and the probe of the safe areas
  const shadeFades: Held[] = [];
  ctx.document.createElement = () => {
    const el: MagicBoxUnitStandIn = { style: {}, up: false, setAttribute() {}, removeAttribute() {}, addEventListener() {}, append() {},
      showPopover() { el.up = true; }, hidePopover() { el.up = false; }, matches: (q: string) => q === ":popover-open" && !!el.up,
      getAnimations: () => shadeFades.filter(a => !a.cancelled),
      animate: (keys: unknown, opts: Record<string, unknown>) => { const a = held("shade", opts); shadeFades.push(a); return a; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 402, height: 874 }) };
    return el;
  };
  // the box shows a picture alone, so it glides (boxGlides): the glide's own moves, the outermost cut box's slide first
  const glides: Held[][] = [];
  Object.assign(ctx, { innerHeight: 874, window: {}, cardPictureStill: () => false, cardPictureShown: null, imeKey: () => false,
    clearTimeout() {}, setTimeout: (fn: () => void) => timers.push(fn), requestAnimationFrame: (fn: () => void) => frames.push(fn),
    boxSeen: () => ({ opacity: "1" }), boxLanded: () => ({ opacity: "1" }),
    boxGlide: () => { const g = ["cut0", "grow", "picture"].map(p => held(p, { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)", fill: "forwards" })); glides.push(g); return g; } } satisfies MagicBoxUnitStandIn);
  ctx.document.timeline = { currentTime: 1000 };
  const { BIG, grow } = api();
  Object.assign(ctx.MagicBox, { BIG, grow });
  Object.assign(PB.view, { big: false, expand(on: boolean) { this.big = !!on; }, parts: () => ({ moves: [], picture: { naturalWidth: 800 }, rides: [] }) });
  ctx.phoneMagicBig(null);
  assert.equal(glides.length, 1, "a picture glides out");
  assert.ok(cut[0].up && boxClasses.has("full"), "up in the outermost cut box, laid out on the whole screen");
  const out = [...glides[0], ...shadeFades];
  assert.equal(out.length, 4, "the glide's three moves and the shade's fade");
  // held at their start: each starts a minute from now, the glide's moves filled back to their first frame as
  // well as on at their last, and the shade's back to its first
  assert.deepEqual(out.map(a => a.startTime), [61000, 61000, 61000, 61000]);
  assert.deepEqual(out.map(a => a.opts.fill), ["both", "both", "both", "backwards"]);
  // the first frame, which lays it out, and the slow one after it: still waiting
  assert.equal(frames.length, 1);
  frames.shift()!();
  assert.deepEqual(out.map(a => a.startTime), [61000, 61000, 61000, 61000], "not yet: the first frame is still being drawn");
  assert.equal(frames.length, 1);
  frames.shift()!();
  assert.deepEqual(out.map(a => a.startTime), [61000, 61000, 61000, 61000], "not yet: the frame after it is still being drawn");
  // the third: all set off together, on one clock, that frame's, nothing added to it
  ctx.document.timeline.currentTime = 1048;
  assert.equal(frames.length, 1);
  frames.shift()!();
  assert.deepEqual(out.map(a => a.startTime), [1048, 1048, 1048, 1048],
    "all set off together, on one clock, on the third frame's");
  assert.equal(frames.length, 0, "and nothing more waited for");
  assert.equal(PB.move, glides[0][0], "the page lands on the outermost box's slide");
  // the way back lays nothing out and does not wait
  ctx.phoneMagicSmall(true);
  assert.equal(glides.length, 2, "it glides back");
  assert.deepEqual(glides[1].map(a => [a.startTime, a.opts.fill]), [[null, "forwards"], [null, "forwards"], [null, "forwards"]]);
  assert.equal(frames.length, 0);
  glides[1][0].onfinish!();
  assert.ok(!PB.move && !cut[0].up, "landed back in the drawer");
  // put back before its first frame is drawn, the glide out is let go and never set off
  ctx.document.timeline.currentTime = 1500;
  ctx.phoneMagicBig(null);
  const third = glides[2];
  ctx.phoneMagicSmall(true);
  assert.ok(third.every(a => a.cancelled), "turned round, the held glide is let go");
  ctx.document.timeline.currentTime = 2000;
  for (let i = 0; i < 3; i++) frames.splice(0).forEach(f => f());
  assert.deepEqual(third.map(a => a.startTime), [61500, 61500, 61500], "and left as it was, never started");
  assert.equal(frames.length, 0, "nor waited on any longer");
  // stopped inside the first frames by something that does not cancel the shade's fade: what was
  // held ahead starts at once, so the shade does not stay dark until its timer
  ctx.document.timeline.currentTime = 2100;
  ctx.phoneMagicBig(null);
  const fade = shadeFades[shadeFades.length - 1];
  assert.ok(fade.startTime! > 2100 && !fade.cancelled, "the new fade is held ahead");
  PB.move = null;
  ctx.document.timeline.currentTime = 2150;
  frames.splice(0).forEach(f => f());
  assert.equal(fade.startTime, 2150, "stopped in its first frames, the held fade starts now");
  assert.equal(frames.length, 0);
  // the wiring as the page has it
  const page = read("m.html");
  assert.match(page, /if \(\(glides && PB\.view\.big\) \|\| pageHeld\) phoneMagicFirstFrame\(move, \[move, \.\.\.parts, \.\.\.PB\.shade \? PB\.shade\.getAnimations\(\) : \[\]\]\);/);
});

test("the genie is gone from both pages: no canvas, no pictures of the box, no strips", () => {
  const pages = ["index.html", "m.html", "card-logic.js", "magic-box.js", "card-tokens.css"].map(read).join("\n");
  assert.doesNotMatch(pages, /genie|magicLook|mbgenie|webgl/i);
  assert.equal(api().genie, undefined);
});

// ---- the kit every page gets, and the check before posting -------------------------
// A page in the box runs sealed: no storage, no clipboard, and a Mac box as narrow as 205 px. The box gives every page
// what a plain page expects (PAGE_KIT, BASE) and judges it before it is posted (judge). Run from the source, with no
// browser: the kit's own script in a bare context made of what it touches, and the judgement on made-up reports.

interface KitField { type: string; id: string; name: string; value: string; checked: boolean; multiple?: boolean; events: string[];
  matches(s: string): boolean; closest(s: string): unknown; dispatchEvent(e: { type: string }): boolean; selectionStart?: number; selectionEnd?: number }
function kitPage(kept: object = {}, opts: { fields?: Partial<KitField>[]; selection?: string } = {}) {
  const doc = api().pageDoc("<p>x</p>", "w", false, false, false, { store: kept });
  const code = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(c => c.includes("const KEPT"))!;
  const posted: any[] = [], on: Record<string, ((e: any) => void)[]> = {}, timers: { f: () => void; live: boolean }[] = [];
  class Navigator {}
  class Document { execCommand(c: string) { return "real " + c; } }
  class Window {}
  class HTMLTextAreaElement { select() { return 1; } setSelectionRange() { return 1; } }
  class HTMLInputElement extends HTMLTextAreaElement {}
  class FakeEvent { type: string; constructor(type: string) { this.type = type; } }
  class FakeClipboardEvent extends FakeEvent { clipboardData: any; defaultPrevented = false; constructor(type: string, o: any) { super(type); this.clipboardData = o.clipboardData; }
    preventDefault() { this.defaultPrevented = true; } }
  class FakeDataTransfer { data: Record<string, string> = {}; setData(k: string, v: string) { this.data[k] = v; } getData(k: string) { return this.data[k] || ""; } }
  const fields: KitField[] = (opts.fields || []).map(f => ({ type: "range", id: "", name: "", value: "", checked: false, events: [], matches: () => true, closest: () => null,
    dispatchEvent(e: { type: string }) { this.events.push(e.type); return true; }, ...f }));
  const document: any = Object.assign(new Document(), { activeElement: null, body: {}, querySelectorAll: () => fields.slice(), copyHandlers: [] as ((e: any) => void)[] });
  document.dispatchEvent = () => true;
  const env: any = { parent: { postMessage: (m: unknown) => posted.push(JSON.parse(JSON.stringify(m))) }, document, navigator: new Navigator(), Navigator, Document, Window,
    HTMLTextAreaElement, HTMLInputElement, Event: FakeEvent, ClipboardEvent: FakeClipboardEvent, DataTransfer: FakeDataTransfer, DOMException, TextEncoder,
    getSelection: () => opts.selection || "", Math,
    setTimeout: (f: () => void) => timers.push({ f, live: true }), clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].live = false; },
    addEventListener: (type: string, f: (e: any) => void) => (on[type] ||= []).push(f) };
  env.window = env;
  const ctx = vm.createContext(env);
  vm.runInContext(code, ctx);
  const run = () => { for (let n = 0; n < 30; n++) { const due = timers.filter(t => t.live); if (!due.length) return; for (const t of due) { t.live = false; t.f(); } } };
  const fire = (type: string, e: any = {}) => (on[type] || []).forEach(f => f(e));
  const answer = (m: any, body: object) => fire("message", { source: env.parent, data: { jsonrpc: "2.0", id: m.id, ...body } });
  const get = (name: string) => vm.runInContext(name, ctx);
  return { posted, fields, document, ctx, run, fire, answer, get, env, on };
}

test("the kit gives every page with a word working storage, kept for it, and a plain page is never stopped by the seal", () => {
  const p = kitPage({ local: { a: "1", n: 5 } });
  const ls = p.get("localStorage");
  assert.equal(ls.getItem("a"), "1", "what the board kept comes back");
  assert.equal(ls.getItem("n"), "5", "as text, as storage keeps it");
  ls.setItem("b", 2);
  assert.equal(ls.b, "2");
  ls.c = "3";
  assert.equal(ls.getItem("c"), "3");
  assert.equal(ls.length, 4);
  assert.deepEqual(Object.keys(ls), ["a", "n", "b", "c"]);
  assert.equal(ls.key(1), "n");
  assert.equal(ls.key(9), null);
  assert.equal(ls.getItem("nope"), null);
  assert.equal("a" in ls && !("zz" in ls), true);
  ls.removeItem("a");
  delete ls.n;
  assert.equal(ls.getItem("a"), null);
  assert.deepEqual(JSON.parse(JSON.stringify(ls)), { b: "2", c: "3" });
  // the one a page keeps for the length of its own frame
  const ss = p.get("sessionStorage");
  ss.setItem("s", "x");
  assert.equal(ss.getItem("s"), "x");
  assert.notEqual(ss, ls);
  assert.equal(p.get("typeof window.localStorage"), "object", "no SecurityError for a page that only looks");
});

test("the board is told of a page's storage once the page has loaded, the whole of it, at most every moment, and never of its session's", () => {
  const p = kitPage({ local: { a: "1" } });
  const ls = p.get("localStorage");
  ls.setItem("b", "2");
  p.run();
  assert.equal(p.posted.length, 0, "nothing is said before the page has said its word, which the board hears first");
  p.fire("load");
  p.run();
  assert.deepEqual(p.posted, [{ jsonrpc: "2.0", method: "page/store", params: { store: { local: { a: "1", b: "2" }, fields: {} } } }]);
  ls.setItem("b", "3"); ls.setItem("b", "4");
  p.run();
  assert.deepEqual(p.posted.slice(1), [{ jsonrpc: "2.0", method: "page/store", params: { store: { local: { a: "1", b: "4" }, fields: {} } } }], "a run of changes is one, the latest");
  p.get("sessionStorage").setItem("s", "x");
  p.run();
  assert.equal(p.posted.length, 2, "the session's is kept in the frame alone");
  ls.setItem("b", "4");
  p.run();
  assert.equal(p.posted.length, 2, "a change to what is already kept says nothing");
  ls.setItem("big", "x".repeat(70000));
  p.run();
  assert.equal(p.posted.length, 2, "and what would not fit the board's store is not sent");
});

const field = (f: Partial<KitField>): Partial<KitField> => ({ type: "range", ...f });
test("a page that keeps nothing itself has its fields kept: by id or place, from its first change, and put back with events once it has loaded", () => {
  const first = kitPage({}, { fields: [field({ id: "gap", value: "30" }), field({ type: "checkbox", name: "on", checked: false }), field({ type: "text", value: "" })] });
  first.fire("load");
  first.run();
  assert.equal(first.posted.length, 0, "nothing kept before a change");
  const [gap, on, text] = first.fields;
  gap.value = "44";
  first.fire("input", { isTrusted: true, target: gap });
  first.run();
  assert.deepEqual(first.posted.map(m => m.params.store), [{ local: {}, fields: { "#gap": "44", "@on:1": false, ":2": "" } }], "every field, by its id, its name and place, or its place");
  text.value = "hi";
  first.fire("change", { isTrusted: true, target: text });
  first.run();
  assert.equal(first.posted.length, 2);
  assert.equal(first.posted[1].params.store.fields[":2"], "hi", "and each later change");
  // an event the page's own script made is not a change
  gap.value = "10";
  first.fire("input", { isTrusted: false, target: gap });
  first.run();
  assert.equal(first.posted.length, 2);
  // the next time, the values are put back, with input and change events so the page redraws, once it has loaded
  const next = kitPage({ fields: { "#gap": "44", "@on:1": true, ":2": "hi" } }, { fields: [field({ id: "gap", value: "30" }), field({ type: "checkbox", name: "on" }), field({ type: "text", value: "" })] });
  next.run();
  assert.equal(next.fields[0].value, "30", "not before the page has loaded");
  next.fire("load");
  next.run();
  assert.deepEqual(next.fields.map(f => [f.value, f.checked]), [["44", false], ["", true], ["hi", false]]);
  assert.deepEqual(next.fields.map(f => f.events), [["input", "change"], ["input", "change"], ["input", "change"]]);
  assert.equal(next.posted.length, 0, "putting them back says nothing to the board");
  next.fields[0].value = "45";
  next.fire("input", { isTrusted: true, target: next.fields[0] });
  next.run();
  assert.equal(next.posted.at(-1).params.store.fields["#gap"], "45", "and a change after that is kept at once");
});

test("fields are left alone for a page that keeps its own settings, for a field or page marked data-box-keep=off, and for a password", () => {
  const change = (p: ReturnType<typeof kitPage>) => { const f = p.fields[0]; f.value = "9"; p.fire("load"); p.run(); p.fire("input", { isTrusted: true, target: f }); p.run(); };
  const storage = kitPage({}, { fields: [field({ id: "a", value: "1" })] });
  storage.get("localStorage").getItem("mine");
  change(storage);
  assert.equal(storage.posted.length, 0, "a page that uses storage keeps what it keeps itself");
  const widget = kitPage({}, { fields: [field({ id: "a", value: "1" })] });
  widget.get("(window[Symbol.for('facilitator.saved')] = true)");
  change(widget);
  assert.equal(widget.posted.length, 0, "and so does a widget that saves its own memory (facilitator.save)");
  const off = kitPage({}, { fields: [field({ id: "a", value: "1", closest: (s: string) => s.includes("data-box-keep") ? {} : null })] });
  change(off);
  assert.equal(off.posted.length, 0, "data-box-keep=off on a field, or on the page's body, opts out");
  // a page that read its storage at load is never restored over
  const read = kitPage({ fields: { "#a": "5" } }, { fields: [field({ id: "a", value: "1" })] });
  read.get("localStorage").getItem("x");
  read.fire("load"); read.run();
  assert.equal(read.fields[0].value, "1");
  const FIELD = api().PAGE_KIT.match(/const FIELD = '([^']*)'/)![1];
  assert.ok(FIELD.includes(":not([type=password])") && FIELD.includes(":not([type=file])") && FIELD.includes(":not([type=submit])"), "a password, a file and a button are not kept");
});

test("copying goes through the board: writeText, write and execCommand hand the text over and resolve only when it is copied", async () => {
  const p = kitPage({}, { selection: "picked words" });
  const clip = p.get("navigator.clipboard");
  p.fire("load");
  let done = "";
  clip.writeText("first").then(() => { done += "a"; });
  await Promise.resolve();
  const ask = p.posted.find(m => m.method === "page/copy")!;
  assert.deepEqual({ ...ask, id: "" }, { jsonrpc: "2.0", id: "", method: "page/copy", params: { text: "first" } });
  assert.match(ask.id, /^[A-Za-z0-9_-]{8,64}$/, "an id the board's page takes");
  assert.equal(done, "", "not resolved while the board has not copied it");
  p.fire("message", { source: {}, data: { jsonrpc: "2.0", id: ask.id, result: {} } });
  await new Promise(r => setImmediate(r));
  assert.equal(done, "", "an answer from anyone but the board is ignored");
  p.answer(ask, { result: { copied: true } });
  await new Promise(r => setImmediate(r));
  assert.equal(done, "a");
  // refused by the board: the page's own catch runs
  const refused = clip.writeText("second").then(() => "resolved", (e: any) => e.name);
  await Promise.resolve();
  p.answer(p.posted.filter(m => m.method === "page/copy")[1], { error: { code: -32005, message: "not copied" } });
  assert.equal(await refused, "NotAllowedError");
  // a copy of text from a clipboard item
  const item = { types: ["text/plain"], getType: async () => ({ text: async () => "from item" }) };
  const wrote = clip.write([item]);
  await new Promise(r => setImmediate(r));
  const third = p.posted.filter(m => m.method === "page/copy")[2];
  assert.equal(third.params.text, "from item");
  p.answer(third, { result: {} });
  await wrote;
  await assert.rejects(clip.readText(), /NotAllowedError|not allowed/i, "reading is not given");
  // execCommand: the selection, and what the page's own copy handler sets; anything but copy is the browser's own
  assert.equal(p.document.execCommand("copy"), true);
  assert.equal(p.posted.filter(m => m.method === "page/copy").at(-1).params.text, "picked words");
  assert.equal(p.document.execCommand("bold"), "real bold");
  const empty = kitPage({});
  empty.fire("load");
  assert.equal(empty.document.execCommand("copy"), false, "nothing to copy is a false, as the browser says");
});

test("a page's own copy handler and a textarea's selection are what execCommand copies", () => {
  const p = kitPage({});
  p.fire("load");
  const sent = () => p.posted.filter(m => m.method === "page/copy").map(m => m.params.text);
  const box = { selectionStart: 2, selectionEnd: 5, value: "abcdefg" };
  p.document.activeElement = box;
  assert.equal(p.document.execCommand("copy"), true);
  assert.deepEqual(sent(), ["cde"], "the selected part of the field in focus");
  const calm = kitPage({});
  calm.fire("load");
  calm.document.dispatchEvent = (ev: any) => { ev.clipboardData.setData("text/plain", "from handler"); ev.preventDefault(); return false; };
  calm.document.activeElement = null;
  calm.document.body = { dispatchEvent: calm.document.dispatchEvent };
  assert.equal(calm.document.execCommand("copy"), true);
  assert.deepEqual(calm.posted.filter(m => m.method === "page/copy").map(m => m.params.text), ["from handler"]);
});

test("the base sheet is weak and forces neither a tap size nor a column; a part marked data-box=scroll scrolls inside its own frame", () => {
  const MB = api();
  const doc = MB.pageDoc("<p>x</p>", "w", false, true);
  assert.ok(doc.includes(MB.BASE) && doc.indexOf(MB.BASE) < doc.indexOf("<p>x</p>"), "ahead of the agent's own styles");
  assert.ok(MB.pageDoc("<p>x</p>").includes(MB.BASE), "for a page with no word too");
  assert.match(MB.BASE, /:where\(img,video,canvas,svg,iframe\)\{max-width:100%\}/, "pictures shrink to fit, at zero weight");
  assert.match(MB.BASE, /:where\(img,video\)\{height:auto\}/);
  assert.match(MB.BASE, /\[data-box~=scroll\]\{overflow-x:auto;max-width:100%\}/);
  assert.ok(!/min-height|min-width|44px|grid-template|flex-wrap|!important/.test(MB.BASE), "no forced tap size, no forced column, nothing that wins over the page");
  for (const sel of MB.BASE.match(/[^{}]+(?=\{)/g)!.filter(s => !s.startsWith("<style>:where") && !s.startsWith(":where")))
    assert.match(sel, /^\[data-box~=scroll\]$/, sel);
});

test("a design width is read for the box: the page is laid out at it or the room if wider, and drawn shrunk to fit, whole", () => {
  const MB = api();
  assert.equal(MB.DESIGN_FIT, true, "the choice between shrunk to fit and true size with sideways scrolling is this one flag");
  assert.deepEqual([MB.DESIGN_MIN, MB.DESIGN_MAX], [360, 2000]);
  assert.equal(MB.designLaid(0, 340), 340, "no design width: the room's");
  assert.equal(MB.designScale(0, 340), 1);
  assert.equal(MB.designLaid(1440, 340), 1440);
  assert.ok(close(MB.designScale(1440, 340), 340 / 1440), "shrunk to the room");
  assert.equal(MB.designLaid(1000, 1296), 1296, "a room wider than the design is laid out at the room");
  assert.equal(MB.designScale(1000, 1296), 1, "and not drawn larger than it is");
  assert.ok(close(MB.designScale(1440, 1296) * MB.designLaid(1440, 1296), 1296), "laid out times scale is the room's width");
});

const report = (over: Partial<MagicCheckReport> = {}): MagicCheckReport => ({ W: 340, H: 700, spill: 0, causes: [], fixedCut: [], cutLeft: 0, fixed: 0, sticky: 0, scrollers: 0,
  ctls: 0, ctl44: 0, small: [], narrow: [], wide: {}, empty: false, height: 300, errors: [], res: [], csp: [], ...over });
const allSeen = (by: Partial<Record<string, Partial<MagicCheckReport>>> = {}) => ({
  phone340: report({ W: 340, H: 700, ...by.phone340 }), mac205: report({ W: 205, H: 600, ...by.mac205 }),
  mac386: report({ W: 386, H: 600, ...by.mac386 }), mac1296: report({ W: 1296, H: 800, ...by.mac1296 }) });
const codes = (list: MagicFinding[]) => list.map(f => f.code);
// what the box's script answers is from another realm: a plain copy compares with plain values
const judged = (reports: Record<string, MagicCheckReport | null>, design = 0): MagicVerdict => JSON.parse(JSON.stringify(api().judge(reports, design)));

test("the check refuses a page only for a fault that breaks it whatever its purpose, and tells the way to fix each", () => {
  const MB = api();
  const fine = judged(allSeen());
  assert.deepEqual([fine.ran, codes(fine.refuse), codes(fine.warn)], [true, [], []], "a page that fits is posted with nothing said");
  // the whole page past the box at the phone's or the Mac's usual width
  for (const place of ["phone340", "mac386"]) {
    const v = judged(allSeen({ [place]: { spill: 56, causes: [["div.panel", 330, 56]] } }));
    assert.deepEqual(codes(v.refuse), ["spill"], place);
    assert.match(v.refuse[0].text, /runs 56 px past the edge \(div\.panel 330 px wide\)/);
    assert.match(v.refuse[0].fix!, /data-box="scroll"/, "a wide part has its mark");
    assert.match(v.refuse[0].fix!, /<meta name="box" content="width=1440">/, "and a wide page has its");
  }
  // empty at every width, and what the seal stops loading
  const empty = judged(allSeen({ phone340: { empty: true }, mac205: { empty: true }, mac386: { empty: true }, mac1296: { empty: true } }));
  assert.deepEqual(codes(empty.refuse), ["empty"]);
  assert.equal(codes(judged(allSeen({ phone340: { empty: true } })).refuse).length, 0, "empty at one width is a page that hides itself there");
  const sealed = judged(allSeen({ phone340: { csp: [["script-src-elem", "https://cdn.example/app.js"], ["img-src", "about:blank#x"], ["font-src", "https://f.example/a.woff2"]] } }));
  assert.deepEqual(codes(sealed.refuse), ["sealed"]);
  assert.match(sealed.refuse[0].text, /cdn\.example\/app\.js/);
  assert.match(sealed.refuse[0].fix!, /inline/);
  assert.deepEqual(codes(sealed.warn), ["outside"], "an outside font only warns");
  assert.ok(!/img-src|about:blank/.test(sealed.refuse[0].text), "a page's own data and blob loads are never counted");
});

test("a font host's stylesheet, as a Google Fonts link is, only warns as an outside font: the page falls back to its own", () => {
  // what Chrome reports for <link rel="stylesheet" href="https://fonts.googleapis.com/css2?..."> in the box
  const fonts = judged(allSeen({ phone340: { csp: [["style-src-elem", "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500&display=swap"]] } }));
  assert.deepEqual([codes(fonts.refuse), codes(fonts.warn)], [[], ["outside"]], "posted, with a warning");
  assert.match(fonts.warn[0].text, /font/);
  // reported with its origin alone, as a browser may
  assert.deepEqual(codes(judged(allSeen({ mac386: { csp: [["style-src", "https://fonts.bunny.net"]] } })).refuse), []);
  // a stylesheet from anywhere else is still refused, and the font's sheet is not named in the refusal
  const both = judged(allSeen({ phone340: { csp: [["style-src-elem", "https://fonts.googleapis.com/css2?family=Inter"], ["style-src-elem", "https://cdn.example/site.css"]] } }));
  assert.deepEqual([codes(both.refuse), codes(both.warn)], [["sealed"], ["outside"]]);
  assert.ok(!/fonts\.googleapis/.test(both.refuse[0].text));
  assert.deepEqual(codes(judged(allSeen({ phone340: { csp: [["style-src-elem", "https://fonts.googleapis.com.example/site.css"]] } })).refuse), ["sealed"], "a host that only starts like one is not one");
  assert.deepEqual(codes(judged(allSeen({ phone340: { csp: [["script-src-elem", "https://fonts.googleapis.com/x.js"]] } })).refuse), ["sealed"], "a script is refused wherever it comes from");
});

test("everything else the check finds only warns, and a false refusal is not made: narrow-box spill, small taps, narrow parts, errors", () => {
  const MB = api();
  const only205 = judged(allSeen({ mac205: { spill: 80, causes: [["div.row", 260, 80]] } }));
  assert.deepEqual([codes(only205.refuse), codes(only205.warn)], [[], ["narrow"]], "a page that fits at 340 and 386 is posted");
  assert.match(only205.warn[0].text, /205 px wide.*80 px.*row/);
  const tiny = judged(allSeen({ phone340: { spill: 3 } }));
  assert.deepEqual([codes(tiny.refuse), codes(tiny.warn)], [[], ["tiny"]], "a few pixels nobody sees");
  const taps = judged(allSeen({ phone340: { ctls: 20, ctl44: 18, small: [["button.k", 30, 28], ["button.j", 30, 28]] } }));
  assert.deepEqual([codes(taps.refuse), codes(taps.warn)], [[], ["taps"]], "small buttons are not forced bigger and not refused");
  assert.match(taps.warn[0].text, /18 of 20 controls are under 44 px tall \(smallest: button\.k 30 by 28/);
  const squeezed = judged(allSeen({ phone340: { narrow: [[4, "c", 22, "input.num"], [9, "t", 30, "span.v"]] }, mac1296: { wide: { "4": "c", "7": "t" } } }));
  assert.deepEqual(codes(squeezed.warn), ["squeezed"], "narrow on the phone and wide in a big box, the same part");
  assert.match(squeezed.warn[0].text, /input\.num/);
  assert.ok(!/span\.v/.test(squeezed.warn[0].text), "a part narrow in both is not squeezed");
  const edge = judged(allSeen({ phone340: { fixed: 2, fixedCut: ["div.panel"], cutLeft: 1 } }));
  assert.deepEqual(codes(edge.warn), ["fixed", "edge"]);
  const failed = judged(allSeen({ mac386: { errors: ["x is not defined"] } }));
  assert.deepEqual([codes(failed.refuse), codes(failed.warn)], [[], ["error"]], "a page that threw but still shows something");
  const follows = judged(allSeen({ phone340: { height: 700 }, mac386: { height: 600 } }));
  assert.deepEqual(codes(follows.warn), ["height"], "a height that is the frame's in two frames of different heights");
  assert.deepEqual(codes(judged(allSeen({ phone340: { height: 700 } })).warn), [], "once is the page's own height");
});

test("a page that says its design width is checked at that width alone, and warned that it is shown shrunk", () => {
  const MB = api();
  const copy = judged({ design: report({ W: 1440, H: 800, spill: 0 }), phone340: report({ spill: 600, W: 340 }) }, 1440);
  assert.deepEqual(codes(copy.refuse), [], "wide on purpose is not a spill");
  assert.deepEqual(codes(copy.warn), ["scaled"]);
  assert.match(copy.warn[0].text, /shrunk to fit.*24 percent|24 percent.*shrunk/);
  const over = judged({ design: report({ W: 1440, H: 800, spill: 120, causes: [["div.stage", 1560, 120]] }) }, 1440);
  assert.deepEqual(codes(over.refuse), ["spill"]);
  assert.match(over.refuse[0].text, /wider than the width it says it is \(1440 px\)/);
  assert.match(over.refuse[0].fix!, /raise width/i);
  // no hidden copy answered: it is not a refusal, and the page is told it was not checked
  const unseen = judged({ phone340: null, mac386: { ...report(), fail: "boom" } });
  assert.deepEqual([unseen.ran, codes(unseen.refuse), codes(unseen.warn)], [false, [], ["unseen"]]);
});

test("the check's own script says what a page measures, once, after it has loaded, and only when asked for", () => {
  const MB = api();
  assert.ok(!MB.pageDoc("<p>x</p>", "w", true).includes("securitypolicyviolation"), "an ordinary page carries no check");
  const doc = MB.pageDoc("<p>x</p>", "w", true, false, false, { check: true });
  const code = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(c => c.includes("securitypolicyviolation"))!;
  assert.ok(code.indexOf("const W = ") >= 0 && doc.indexOf(code) < doc.indexOf("<p>x</p>"));
  const posted: string[] = [], on: Record<string, (() => void)[]> = {}, timers: (() => void)[] = [];
  const els: any[] = [];
  const body: any = { innerText: "hello", scrollWidth: 340, querySelectorAll: (s: string) => (s === "*" ? els : []), children: els };
  const ctx = vm.createContext({ parent: { postMessage: (m: string) => posted.push(m) }, innerWidth: 340, innerHeight: 700, scrollX: 0, scrollY: 0,
    addEventListener: (t: string, f: () => void) => (on[t] ||= []).push(f), setTimeout: (f: () => void) => timers.push(f), ErrorEvent: class {}, SVGElement: class {},
    getComputedStyle: () => ({ paddingBottom: "0", borderBottomWidth: "0", marginBottom: "0" }),
    document: { documentElement: { scrollWidth: 340, scrollHeight: 700 }, body, addEventListener(t: string, f: () => void) { (on[t] ||= []).push(f); },
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ bottom: 123.2 }) }) } });
  ctx.window = ctx;
  vm.runInContext(code, ctx);
  assert.equal(posted.length, 0);
  on.load.forEach(f => f());
  timers.forEach(f => f());
  assert.equal(posted.length, 1);
  assert.match(posted[0], /^w check \{/);
  const said = JSON.parse(posted[0].slice("w check ".length));
  assert.deepEqual([said.W, said.H, said.spill, said.height, said.empty, said.ctl44], [340, 700, 0, 124, false, 0]);
  assert.deepEqual([said.errors, said.res, said.csp], [[], [], []]);
});

test("the kit is the box's own: its words and sizes, and the one place its sources live", () => {
  const MB = api();
  assert.equal(MB.STORE_MAX, 64 * 1024, "as much as a widget's memory");
  assert.deepEqual(JSON.parse(JSON.stringify(MB.CHECK_PLACES.map(p => [p.place, p.width, p.tall, p.sized]))),
    [["phone340", 340, true, false], ["mac205", 205, false, true], ["mac386", 386, false, true], ["mac1296", 1296, false, true]],
    "the places the box draws a page at: the phone's drawer, the Mac's narrowest and widest beside the card, and expanded");
  const code = read("magic-box.js");
  assert.ok(!/\u2014/.test(code), "no em dash in the box's own words");
});

// ---- the shared view's side of the kit: the store, the copy, the design width and the check ----
// card-logic.js's magicView and magicCheck, run in a bare context made of what they touch: elements that only
// remember what was done to them, a fetch that records its calls, and the box's own script
class KitEl {
  tag: string; cls: string; textContent: string; children: KitEl[] = []; style: Record<string, any> = {}; dataset: Record<string, string> = {}; attrs: Record<string, string> = {};
  on: Record<string, ((e?: any) => void)[]> = {}; classes = new Set<string>(); value = ""; readOnly = false; type = ""; clientWidth = 0; clientHeight = 0; offsetWidth = 0;
  contentWindow: { postMessage(m: unknown, to?: string): void } | null = null; isConnected = true; removed = false; inert = false; tabIndex = 0;
  constructor(tag: string, cls = "", text = "") {
    this.tag = tag; this.cls = cls; this.textContent = text; for (const c of cls.split(" ")) if (c) this.classes.add(c);
    // custom properties are kept apart from the plain ones a page sets, which a test reads as they are
    const vars: Record<string, string> = {};
    Object.defineProperties(this.style, { setProperty: { value: (k: string, v: string) => { vars[k] = v; } }, removeProperty: { value: (k: string) => { delete vars[k]; } },
      getPropertyValue: { value: (k: string) => vars[k] || "" } });
  }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(t: string, f: (e?: any) => void) { (this.on[t] ||= []).push(f); }
  append(...n: KitEl[]) { this.children.push(...n); }
  appendChild(n: KitEl) { this.children.push(n); return n; }
  remove() { this.removed = true; }
  focus() {}
  select() {}
  setSelectionRange() {}
  offsetHeight = 0;
  querySelector(s: string): KitEl | null { return this.children.find(c => s === "." + c.cls.split(" ")[0]) || null; }
  get classList() { const me = this; return { add: (c: string) => me.classes.add(c), remove: (c: string) => me.classes.delete(c), contains: (c: string) => me.classes.has(c),
    toggle: (c: string, on?: boolean) => { if (on === undefined ? !me.classes.has(c) : on) me.classes.add(c); else me.classes.delete(c); } }; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
}
function viewSide(page: { kind?: string; html?: string; width?: number; store?: object; box?: string; rev?: number; widget?: string } = {}, hooks: Record<string, unknown> = {}) {
  const logic = read("card-logic.js");
  const timers: { f: () => void; ms: number; live: boolean }[] = [];
  const heard: ((e: any) => void)[] = [], calls: { url: string; init?: any }[] = [], posted: any[] = [], copied: string[] = [];
  let clipboardOk = true, now = 1000;
  const frames: KitEl[] = [];
  const mk = (tag: string, cls = "", text = "") => {
    const e = new KitEl(tag, cls, text);
    if (tag === "iframe") { e.contentWindow = { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) }; frames.push(e); }
    return e;
  };
  class FakeDate { static now() { return now; } }
  const env: any = { MagicBox: api(), h: mk, Date: FakeDate, JSON, Math, Promise, Map, Set, Number, Array, Object, String, console,
    getComputedStyle: () => ({ getPropertyValue: () => "0", marginTop: "0", marginBottom: "0" }),
    setTimeout: (f: () => void, ms: number) => timers.push({ f, ms, live: true }), clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].live = false; },
    navigator: { clipboard: { writeText: async (t: string) => { if (!clipboardOk) throw new Error("not allowed"); copied.push(t); } }, userActivation: { isActive: true } },
    fetch: async (url: string, init?: any) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
    document: { body: new KitEl("body"), createElement: (tag: string) => mk(tag) },
    addEventListener: (type: string, f: (e: any) => void) => { if (type === "message") heard.push(f); }, removeEventListener() {},
    WIDGET_ID: undefined };
  const ctx = vm.createContext(env);
  const grab = logic.match(/function magicView\(el, hooks = \{\}\)\{[\s\S]*?\n  return view;\n\}/)![0];
  vm.runInContext(grab + ";this.magicView = magicView;", ctx);
  const body = new KitEl("div", "mbbody"), el = new KitEl("div", "magicbox");
  el.children.push(body, new KitEl("div", "mbbar"));
  body.clientWidth = 340; body.clientHeight = 500; el.offsetWidth = 340; el.clientWidth = 340;
  const view = ctx.magicView(el, { placed() {}, tall: true, ...hooks });
  const box = { kind: "html", html: "<p>x</p>", box: "7", rev: 3, ...page };
  view.draw(box);
  body.dataset.kind = "html";
  const run = view.page;
  const frame = run.frame as KitEl;
  const say = (m: unknown, source: unknown = frame.contentWindow) => heard.forEach(f => f({ source, data: m }));
  // the page says its word: it has loaded, as the holder says (true) and the page itself
  const load = () => { say(true); say(run.word); };
  const flush = () => { for (let n = 0; n < 30; n++) { const due = timers.filter(t => t.live); if (!due.length) return; for (const t of due) { t.live = false; t.f(); } } };
  const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
  return { ctx, view, run, frame, body, el, say, load, flush, tick, posted, calls, copied, frames, box, timers,
    clipboard: (ok: boolean) => { clipboardOk = ok; }, clock: (t: number) => { now = t; },
    note: (m: object) => say({ jsonrpc: "2.0", ...m }) };
}
const keptStore = { local: { a: "1" }, fields: { "#gap": "40" } };
// the page a frame holds: the holder's srcdoc carries it as one string
const innerDoc = (srcdoc: string): string => JSON.parse(srcdoc.match(/f\.srcdoc = ("(?:[^"\\]|\\.)*");/)![1]);

test("a page's store is kept by the board's own page: heard after the word, from the shown page, at most four a second and the latest", async () => {
  const p = viewSide({ store: { local: { old: "x" } } });
  p.note({ method: "page/store", params: { store: keptStore } });
  await p.tick();
  assert.equal(p.calls.length, 0, "not before the page has said its word");
  p.load();
  p.note({ method: "page/store", params: { store: keptStore } });
  await p.tick();
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].url, "/magic/store?box=7&rev=3");
  assert.equal(p.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(p.calls[0].init.body), { store: keptStore });
  // a second within a quarter second waits, and of several only the latest goes
  const next = (n: number) => ({ local: { a: String(n) }, fields: {} });
  for (const n of [2, 3, 4]) p.note({ method: "page/store", params: { store: next(n) } });
  await p.tick();
  assert.equal(p.calls.length, 1, "waiting for the quarter second");
  p.clock(1300);
  p.flush();
  await p.tick();
  assert.equal(p.calls.length, 2);
  assert.deepEqual(JSON.parse(p.calls[1].init.body).store, next(4));
  // what is no store, and what is too much, is not kept
  for (const bad of [null, "x", [], { local: [] }, { fields: "x" }, { local: { big: "x".repeat(70 * 1024) } }]) p.note({ method: "page/store", params: { store: bad } });
  p.clock(2000); p.flush(); await p.tick();
  assert.equal(p.calls.length, 2);
  // from no page of this view: its measuring copy and a check frame are not a run of it
  p.say({ jsonrpc: "2.0", method: "page/store", params: { store: next(9) } }, {});
  p.clock(3000); p.flush(); await p.tick();
  assert.equal(p.calls.length, 2, "a frame that is not the box's page keeps nothing");
});

test("a page built again finds what the last kept at that revision, and a newer body wins over what this view kept for an older one", async () => {
  const p = viewSide({ store: { local: { old: "x" } } });
  p.load();
  assert.match(innerDoc(p.run.frame.srcdoc), /const KEPT = \{"local":\{"old":"x"\}\};/, "the body's store at first");
  p.note({ method: "page/store", params: { store: keptStore } });
  await p.tick();
  p.view.clear();
  p.view.draw({ ...p.box, store: { local: { old: "x" } } });
  assert.match(innerDoc(p.view.page.frame.srcdoc), /const KEPT = \{"local":\{"a":"1"\},"fields":\{"#gap":"40"\}\};/, "the same revision's page finds its own latest");
  p.view.clear();
  p.view.draw({ ...p.box, rev: 4, store: { local: { newer: "y" } } });
  assert.match(innerDoc(p.view.page.frame.srcdoc), /const KEPT = \{"local":\{"newer":"y"\}\};/, "a newer revision's body is what the board kept");
  // a widget's store is its own, under its name
  const w = viewSide({ widget: "notes" });
  w.load();
  w.note({ method: "page/store", params: { store: keptStore } });
  await w.tick();
  assert.equal(w.calls[0].url, "/magic/store?box=7&rev=3", "the same route: the server names it by the box's widget");
});

test("a page's copy is made by the board; where it cannot be, a sheet shows the text with a Copy button, and the page is answered once it is copied", async () => {
  const p = viewSide();
  p.load();
  const copyId = (n: number) => "copyid" + String(n).padStart(4, "0");
  const answers = () => p.posted.filter(m => m && m.jsonrpc === "2.0" && m.id);
  p.note({ id: copyId(1), method: "page/copy", params: { text: "exported" } });
  await p.tick();
  assert.deepEqual(p.copied, ["exported"]);
  assert.deepEqual(answers().map(a => [a.id, a.result]), [[copyId(1), { copied: true }]], "answered when copied");
  p.posted.length = 0;
  // the board's window refuses: the sheet
  p.clipboard(false);
  p.clock(2000);
  p.note({ id: copyId(2), method: "page/copy", params: { text: "by hand" } });
  await p.tick();
  assert.deepEqual(answers(), [], "not answered while the sheet is up");
  const sheet = p.el.children.find(c => c.cls === "mbcopy")!;
  assert.ok(sheet, "a sheet over the box");
  const [field, hint, row] = sheet.children;
  assert.equal(field.value, "by hand");
  assert.equal(field.readOnly, true, "no keyboard on the phone");
  // the cross at the row's left end, where every cross stands, and Copy at its right
  const [away, go] = row.children;
  assert.equal(go.textContent, "Copy");
  assert.equal(away.attrs["aria-label"], "Close");
  go.on.click[0]();
  await p.tick();
  assert.equal(hint.textContent, "Select the text and copy it.", "when even the board's own tap cannot copy");
  assert.deepEqual(answers(), []);
  p.clipboard(true);
  go.on.click[0]();
  await p.tick();
  assert.deepEqual([go.textContent, hint.textContent, p.copied.at(-1)], ["Copied", "", "by hand"]);
  assert.deepEqual(answers().map(a => [a.id, a.result]), [[copyId(2), { copied: true }]]);
  p.flush();
  assert.equal(sheet.removed, true, "put away a moment after");
  // put away unused: the page's copy fails, as a refused copy does
  p.posted.length = 0; p.clipboard(false); p.clock(3000);
  p.note({ id: copyId(3), method: "page/copy", params: { text: "never" } });
  await p.tick();
  const second = p.el.children.filter(c => c.cls === "mbcopy").at(-1)!;
  second.children[2].children[0].on.click[0]();   // the cross, first in its row
  assert.deepEqual(answers().map(a => [a.id, a.error && a.error.code]), [[copyId(3), -32005]]);
  assert.equal(second.removed, true);
  // a second sheet replaces the first, which is refused; what is no text, too long, or too often is refused at once
  p.posted.length = 0; p.clock(4000);
  p.note({ id: copyId(4), method: "page/copy", params: { text: "one" } }); await p.tick();
  p.clock(4500);
  p.note({ id: copyId(5), method: "page/copy", params: { text: "two" } }); await p.tick();
  assert.deepEqual(answers().map(a => [a.id, a.error && a.error.code]), [[copyId(4), -32005]], "the first sheet's page is told it was not copied");
  p.posted.length = 0;
  p.note({ id: copyId(6), method: "page/copy", params: { text: "quick" } });
  p.clock(4600);
  p.note({ id: copyId(7), method: "page/copy", params: { text: 5 } });
  p.note({ id: copyId(8), method: "page/copy", params: { text: "x".repeat(200001) } });
  assert.deepEqual(answers().map(a => [a.id, a.error && a.error.code]), [[copyId(6), -32002], [copyId(7), -32602], [copyId(8), -32602]]);
});

test("the copy sheet fits the box it stands over, the smallest one too: capped to it, its text giving way, an empty hint taking no room", () => {
  // drawn in a box of the smallest size (a 100 px page and its bar) the sheet stood 8 px past the box's top and bottom,
  // cut off there, and its text was 53 px tall rather than 6.5em, squeezed by the pages' own textarea rule (flex:1)
  const css = read("card-tokens.css");
  const rule = (sel: string) => { const at = css.indexOf("\n" + sel + "{"); return at < 0 ? "" : css.slice(at + sel.length + 2, css.indexOf("}", at)).replace(/\s+/g, " "); };
  assert.match(rule(".magicbox .mbcopy"), /max-height:calc\(100% - \d+px\)/, "never taller than the box");
  assert.match(rule(".magicbox .mbcopy"), /box-sizing:border-box/, "its padding and edge counted in that");
  assert.match(rule(".magicbox .mbcopytext"), /flex:0 1 6\.5em/, "its own size, giving way in a small box, and not the pages' textarea flex:1");
  assert.match(rule(".magicbox .mbcopytext"), /min-height:\d/, "and never gone");
  assert.match(rule(".magicbox .mbcopyhint:empty"), /display:none/, "no room kept for a hint not said");
});

test("a page that is not shown is not given a sheet, and a page with no word yet is heard of nothing", async () => {
  const p = viewSide();
  p.note({ id: "copyid0001", method: "page/copy", params: { text: "early" } });
  await p.tick();
  assert.deepEqual(p.copied, [], "before the page's word, nothing is done for it");
  p.load();
  p.clipboard(false);
  p.view.clear();
  p.note({ id: "copyid0002", method: "page/copy", params: { text: "hidden" } });
  await p.tick();
  assert.equal(p.el.children.filter(c => c.cls === "mbcopy").length, 0, "no sheet from a page put away");
});

test("a page with a design width is laid out at it and drawn shrunk to the box, which takes its height as drawn; one without is as it was", () => {
  const p = viewSide({ width: 1440 });
  assert.equal(p.run.design, 1440);
  p.body.clientWidth = 340; p.body.clientHeight = 300;
  p.load();
  p.say(p.run.word + " 900");   // the page says how tall it is laid out at its design width
  const s = 340 / 1440;
  assert.ok(close(p.view.want({ width: 340, height: 720 }).height, 900 * s), "the box is the page's height at its design width, as drawn");
  const f = p.frame.style;
  assert.equal(f.width, "1440px", "laid out at the design width");
  assert.equal(f.transformOrigin, "0 0");
  assert.ok(f.transform.startsWith("scale(0.236") , f.transform);
  assert.ok(close(parseFloat(f.height), Math.max(300 / s, 900)), "as tall as the box at that scale, or the page");
  assert.ok(close(parseFloat(f.marginBottom), -(parseFloat(f.height) * (1 - s))), "what it takes of the box is what it is drawn at");
  assert.equal(p.body.classes.has("wide"), false, "nothing to scroll sideways");
  // the box wider than the design: laid out at the box, whole
  p.body.clientWidth = 1600;
  p.view.expand(true);
  p.say(p.run.word + " 800");
  assert.equal(p.frame.style.width, "1600px");
  assert.equal(p.frame.style.transform, "");
  // a page with no mark is not touched
  const plain = viewSide();
  plain.load();
  plain.say(plain.run.word + " 900");
  assert.equal(plain.run.design, 0);
  assert.equal(plain.view.want({ width: 340, height: 720 }).height, 900);
  assert.deepEqual(plain.frame.style, {}, "no width, no transform");
  // a mark outside the range is not taken
  assert.equal(viewSide({ width: 99999 }).run.design, 0);
  assert.equal(viewSide({ width: 100 }).run.design, 0);
});

test("with the design width flipped to true size the box scrolls the page sideways instead", () => {
  const MB = api();
  const logic = read("card-logic.js");
  assert.match(logic, /body\.classList\.toggle\("wide", scale >= 1 && laid > room\)/);
  assert.match(read("card-tokens.css"), /\.magicbox \.mbbody\.wide\{overflow-x:auto\}/);
  assert.match(read("index.html"), /#magicbox \.mbbody\.wide\{overflow-x:auto\}/, "the Mac's own rule hides it otherwise");
  // what flipping the one flag does to the numbers: laid at the design width, whole
  const src = read("magic-box.js").replace("const DESIGN_FIT = true;", "const DESIGN_FIT = false;");
  const scope = vm.createContext({});
  vm.runInContext(src, scope);
  assert.equal(scope.MagicBox.designScale(1440, 340), 1);
  assert.equal(scope.MagicBox.designLaid(1440, 340), 1440, "laid out at its design width, the box scrolling");
  assert.equal(MB.DESIGN_FIT, true);
});

test("the check draws a page in hidden sealed copies at each place, and sends the board's verdict back, once", async () => {
  const logic = read("card-logic.js");
  const grab = logic.slice(logic.indexOf("const CHECK_MOST = 5000;"), logic.indexOf("// a card's reply that says a failure"));
  const MB = api();
  const heard: ((e: any) => void)[] = [], calls: { url: string; init?: any }[] = [], frames: KitEl[] = [], sent: any[][] = [], timers: { f: () => void; live: boolean }[] = [];
  const answerFor = (url: string) => url.startsWith("/magic/check?id=") ? { ok: true, json: async () => ({ id: "c1", box: "7", html: "<p>hello</p>", width: null, widget: "w1" }) } : { ok: true, json: async () => ({}) };
  const ctx = vm.createContext({ MagicBox: MB, JSON, Object, Promise, Set, Map, Math,
    setTimeout: (f: () => void) => timers.push({ f, live: true }), clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].live = false; },
    document: { body: new KitEl("body"), createElement: (tag: string) => { const e = new KitEl(tag); if (tag === "iframe") { e.contentWindow = { postMessage: (...a: unknown[]) => sent.push(a) }; frames.push(e); } return e; } },
    addEventListener: (t: string, f: (e: any) => void) => { if (t === "message") heard.push(f); }, removeEventListener: (t: string, f: (e: any) => void) => { const i = heard.indexOf(f); if (i >= 0) heard.splice(i, 1); },
    fetch: async (url: string, init?: any) => { calls.push({ url, init }); return answerFor(url); } });
  vm.runInContext(grab + ";this.magicChecks = magicChecks;", ctx);
  ctx.magicChecks([{ id: "c1", box: "7" }, { id: "c1", box: "7" }]);
  for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r));
  assert.deepEqual(calls.map(c => c.url), ["/magic/check?id=c1"], "an id already taken is not asked for twice");
  assert.deepEqual(frames.map(f => [f.style.width, f.style.height, f.style.visibility]), [["340px", "700px", "hidden"], ["205px", "600px", "hidden"], ["386px", "600px", "hidden"], ["1296px", "800px", "hidden"]]);
  for (const f of frames) {
    assert.equal(f.attrs.sandbox, "allow-scripts");
    assert.equal(f.inert, true);
    assert.ok(f.style.left === "-10000px" && f.style.pointerEvents === "none", "off screen and taking no touch");
  }
  const word = (f: KitEl) => innerDoc((f as any).srcdoc).match(/postMessage\("(magic-[a-z0-9]+)", "\*"\)/)![1];
  assert.match(innerDoc((frames[0] as any).srcdoc), /securitypolicyviolation/, "each copy carries the check's own script");
  assert.match(innerDoc((frames[0] as any).srcdoc), /Object\.defineProperty\(window, 'facilitator'/, "a widget's copy has its way to ask the board");
  // each says its word, which hushes it, then what it measured; a widget's asks are answered with an empty record
  const clean = (W: number, H: number) => ({ W, H, spill: 0, causes: [], fixedCut: [], cutLeft: 0, fixed: 0, sticky: 0, scrollers: 0, ctls: 0, ctl44: 0, small: [], narrow: [], wide: {}, empty: false, height: 120, errors: [], res: [], csp: [] });
  const say = (f: KitEl, data: unknown) => [...heard].forEach(h => h({ source: f.contentWindow, data }));
  say(frames[0], word(frames[0]));
  assert.deepEqual(sent.at(-1), [word(frames[0]) + " hush", "*"]);
  say(frames[0], { jsonrpc: "2.0", id: "w1id0001", method: "widget/ready", params: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1)![0])), { jsonrpc: "2.0", id: "w1id0001", result: { thread: [], trev: 0, state: null, srev: 0 } });
  say(frames[0], { jsonrpc: "2.0", id: "w1id0002", method: "widget/send", params: {} });
  assert.equal((sent.at(-1)![0] as any).error.code, -32001, "nothing else a page asks is done for it");
  say({ contentWindow: {} } as any, word(frames[1]) + " check " + JSON.stringify(clean(205, 600)));
  assert.equal(calls.length, 1, "a word from a frame that is not one of the copies is not heard");
  const widths = [340, 205, 386, 1296], heights = [700, 600, 600, 800];
  frames.forEach((f, i) => say(f, word(f) + " check " + JSON.stringify(i === 0 ? { ...clean(340, 700), spill: 56, causes: [["div.panel", 330, 56]] } : clean(widths[i], heights[i]))));
  for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r));
  assert.ok(frames.every(f => f.removed), "the hidden copies are gone");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "/magic/check?id=c1");
  assert.equal(calls[1].init.method, "POST");
  const verdict = JSON.parse(calls[1].init.body);
  assert.deepEqual([verdict.ran, verdict.refuse.map((r: { code: string }) => r.code), verdict.warn.length], [true, ["spill"], 0]);
  assert.match(verdict.refuse[0].text, /runs 56 px past the edge/);
});

test("both pages hand the readings' checks to the shared runner, and a page with a design width is checked at that width alone", () => {
  const board = read("index.html"), phone = read("m.html");
  assert.equal((board.match(/magicChecks\(/g) || []).length, 2, "the board's reading and its clock-only reading");
  assert.match(board, /magicChecks\(state\.checks\)/);
  assert.match(board, /magicChecks\(clock\.checks\)/);
  assert.match(phone, /magicChecks\(data\.live && data\.live\.checks\)/);
  assert.match(read("card-logic.js"), /const places = design \? \[\{ place: "design", width: design, tall: false, sized: true, height: 800 \}\] : MagicBox\.CHECK_PLACES;/);
  // the Mac's measuring copy is laid out at the design width as the page is shown, and is no run of the view, so it keeps nothing
  assert.match(board, /MagicBox\.designLaid\(have\.box\.width, across\)/);
});

test("the Mac's page says when it has drawn itself at a new size, the phone's does not, and the board hands only the page shown's word on", () => {
  const sized = api().pageDoc("<p>x</p>", "magic-w", true), tall = api().pageDoc("<p>x</p>", "magic-w", false, true);
  assert.ok(sized.includes("' drawn ' + innerWidth + 'x' + innerHeight"), "the sized page says it, after a frame and a timer");
  assert.ok(/addEventListener\('resize', \(\) => requestAnimationFrame\(\(\) => setTimeout/.test(sized));
  assert.ok(!tall.includes(" drawn "), "the phone's page says nothing of it");
  const logic = read("card-logic.js"), at = logic.indexOf('else if (run !== view.page) return;');
  assert.ok(at > 0);
  const routed = logic.slice(at, logic.indexOf('else if ((hooks.sized || hooks.tall) && e.data.startsWith(run.word + " "))'));
  assert.match(routed, /else if \(hooks\.sized && e\.data\.startsWith\(run\.word \+ " drawn "\)\)\{[\s\S]*?if \(hooks\.drawn && w > 0 && h > 0\) hooks\.drawn\(w, h\);/);
  assert.match(read("index.html"), /drawn: \(w, h\) => magicDrawn\(w, h\),/);
  assert.ok(!read("m.html").includes("drawn: ("), "the phone's view has no such hook");
});

// ---- card titles in a page (MagicBox.readTitles, PAGE_LINKS, pageDoc's links) ---------------------

test("a page that names no card is the document it always was, character for character", () => {
  // sha256 (first 16 hex) of what premain's pageDoc gave for these calls
  const html = "<p>x</p><script>var a=1</script>";
  const { pageDoc } = api();
  const crypto: typeof import("node:crypto") = require("node:crypto");
  const sum = (doc: string) => crypto.createHash("sha256").update(doc).digest("hex").slice(0, 16);
  const calls: [unknown[], string][] = [
    [[html], "2be9f0db9c9271a7"], [[html, "w"], "07f855705de35093"], [[html, "w", true], "05eac6f950942112"],
    [[html, "w", false, true], "a528c27b34e593e0"], [[html, "w", false, false, true], "319b0d2cda55ba80"],
    [[html, "w", true, false, false, { store: { local: { a: "1" } } }], "a5aa0c7d7226c99c"],
    [[html, "w", false, false, false, { check: true }], "48b8b17d97d0fb97"],
  ];
  for (const [args, want] of calls) {
    assert.equal(sum((pageDoc as (...a: unknown[]) => string)(...args)), want, JSON.stringify(args).slice(0, 60));
  }
  // an empty links, no links and no word are the same document
  assert.equal(pageDoc(html, "w", true, false, false, { links: {} }), pageDoc(html, "w", true));
  assert.equal(pageDoc(html, "w", true, false, false, { links: null }), pageDoc(html, "w", true));
  assert.equal(pageDoc(html, undefined, true, false, false, { links: { A: { now: "A" } } }), pageDoc(html, undefined, true));
});

test("a page that names cards gets the links script after the kit and before its own words, with titles and no id", () => {
  const { pageDoc, PAGE_LINKS, readTitles } = api();
  const links = { "Beta card": { now: "Beta card renamed" }, "Delta card": 0, "</script><b>": { now: "x" } };
  const doc = pageDoc("<p>[[Beta card]]</p>", "w", true, false, false, { links });
  const at = doc.indexOf("const LINKS = ");
  assert.ok(at > 0 && doc.indexOf("const KEPT = ") < at && at < doc.indexOf("<p>[[Beta card]]</p>"), "kit, then links, then the page");
  assert.ok(doc.includes(PAGE_LINKS) && doc.includes(readTitles.toString()), "the page runs the tested reader");
  const given = doc.slice(at + "const LINKS = ".length, doc.indexOf("; function readTitles"));
  assert.deepEqual(JSON.parse(given), links);
  assert.ok(!doc.includes("</script><b>"), "a title cannot close the script");
  assert.ok(!/"[mt]?\d+"/.test(given), "no id");
  assert.equal(doc.split("<script>").length - 1, pageDoc("<p>x</p>", "w", true).split("<script>").length, "one more script");
});

test("readTitles reads a title as a reply does, and new:: before it", () => {
  const { readTitles } = api();
  const one = (text: string, has?: (t: string) => boolean) => JSON.parse(JSON.stringify(readTitles(text, has).map(m => [m.title, m.label, m.marked])));
  assert.deepEqual(one("see [[Beta card]] now"), [["Beta card", "", false]]);
  assert.deepEqual(one("[[Gamma card|the other one]] and [[A|b|c]]"), [["Gamma card", "the other one", false], ["A", "b|c", false]]);
  assert.deepEqual(one("[[A \\| words]]"), [["A", "words", false]], "a backslash and spaces before the bar go");
  assert.deepEqual(one("[[name[bot]]]"), [["name[bot]", "", false]], "brackets in pairs");
  assert.deepEqual(one("[[a [ b]] [[|x]] [[]]"), [], "a lone bracket and an empty title name no card");
  assert.deepEqual(one("[[ ]]"), [[" ", "", false]], "a title of spaces is read as a reply reads it (no card has it)");
  assert.deepEqual(one("[[[Title]]]"), [["Title", "", false]], "[[[Title]]] is Title with a [ and a ] round it");
  assert.deepEqual(one("[[[Title]]]", t => t === "[Title]"), [["[Title]", "", false]], "unless a card has that title");
  const marked = readTitles("a new:: [[Delta card]] and renew:: [[Eps]] and NEW::[[Zed]]");
  assert.deepEqual(JSON.parse(JSON.stringify(marked.map(m => [m.title, m.marked]))), [["Delta card", true], ["Eps", false], ["Zed", true]]);
  assert.equal("a new:: [[Delta card]]".slice(marked[0].from, marked[0].end), "new:: [[Delta card]]");
  assert.equal("a new:: [[Delta card]]".slice(marked[0].start, marked[0].end), "[[Delta card]]");
  for (const form of ["continues", "split from", "merged into", "asks for"]) {
    assert.deepEqual(JSON.parse(JSON.stringify(readTitles(form + ":: [[Beta card]]").map(m => [m.title, m.marked, m.from]))), [["Beta card", false, form.length + 3]], form);
  }
  assert.deepEqual(one("\\[[Beta card]]"), [["Beta card", "", false]], "a page has no backslash escape");
});

test("readTitles runs the same as the page's copy of it", () => {
  const { readTitles } = api();
  const copy = new Function("return " + readTitles.toString())() as typeof readTitles;
  for (const text of ["[[A]] new:: [[B|c]] [[[D]]]", "plain", "[[x"]) assert.deepEqual(JSON.parse(JSON.stringify(copy(text))), JSON.parse(JSON.stringify(readTitles(text))));
  assert.ok(!/\b(?:MagicBox|root|globalThis)\b/.test(readTitles.toString()), "it uses nothing outside itself");
});
