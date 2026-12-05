// The phone's card list opens on the card you're on. As the list comes on show,
// by the ticket circle, a key or a pull from the left edge, the ticket of the
// card on screen that is not wholly in view (past an edge, or under the fade at
// either end) is brought to the middle of the section's height, as far as the
// section can scroll; a ticket already in view and a section short enough to
// show whole stay where they are. It is set before the list is drawn, so the
// list never jumps on screen, and a list still on screen (a close turned round)
// keeps its place. The real script runs here against a stand-in section laid
// out as the stylesheet lays it out. No browser, layout or server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
// An old source copy can show the failure without changing the checkout.
const HTML = readFileSync(process.env.PHONE_CENTRE_SOURCE || path.join(__dirname, "..", "m.html"), "utf8");

function fn(name: string) {
  const found = HTML.match(new RegExp(`\\nfunction ${name}\\([^]*?\\n\\}`));
  assert.ok(found, `missing source: function ${name}`);
  return found[0];
}
function body(start: string, end: string) {
  const at = HTML.indexOf(start), to = HTML.indexOf(end, at + start.length);
  assert.ok(at >= 0 && to > at, `missing source between ${start} and ${end}`);
  return HTML.slice(at, to);
}

// the section's box on the page, its padding at the top and foot, a ticket's
// height and the gap between tickets, and the fade's depth, all in CSS px
const TOP = 100, HEAD = 11, FOOT = 18, ROW = 52, GAP = 6, FADE = 22;

interface CentreRow { dataset: { id: string }; classList: { contains(name: string): boolean }; getBoundingClientRect(): { top: number; bottom: number } }
interface CentrePane {
  clientTop: number; clientHeight: number; scrollTop: number; readonly scrollHeight: number; writes: number;
  getBoundingClientRect(): { top: number; bottom: number };
}

function fixture({ count = 35, height = 394, shown = "r30", scroll = 0, onScreen = false }:
  { count?: number; height?: number; shown?: string; scroll?: number; onScreen?: boolean } = {}) {
  let top = 0, writes = 0;
  const full = HEAD + count * ROW + Math.max(0, count - 1) * GAP + FOOT;
  const clamp = (v: number) => Math.max(0, Math.min(v, Math.max(0, full - height)));
  const pane = {
    clientTop: 0, clientHeight: height,
    get scrollHeight() { return Math.max(full, height); },
    get scrollTop() { return top; },
    set scrollTop(v: number) { writes++; top = clamp(v); },
    get writes() { return writes; },
    getBoundingClientRect: () => ({ top: TOP, bottom: TOP + height }),
  } as CentrePane;
  top = clamp(scroll);
  // the current card's ticket stands a pixel raised (#tickets .trow.on)
  const rows: CentreRow[] = Array.from({ length: count }, (_, i) => {
    const id = "r" + i, lift = id === shown ? 1 : 0;
    return {
      dataset: { id },
      classList: { contains: (name: string) => name === "on" && id === shown },
      getBoundingClientRect: () => {
        const at = TOP + HEAD + i * (ROW + GAP) - top - lift;
        return { top: at, bottom: at + ROW };
      },
    };
  });
  const tickets = { id: "tickets" };
  const bands: CentrePane[] = [];
  const context = vm.createContext({
    tickets, shownId: shown,
    drawerPane: () => pane, drawerRows: () => rows,
    getComputedStyle: (el: unknown) => el === tickets
      ? { visibility: onScreen ? "visible" : "hidden" }
      : { getPropertyValue: (name: string) => name === "--listfade" ? FADE + "px" : "" },
    tickBands: (p: CentrePane) => bands.push(p),
    tracePhone() {}, endPhoneTrace() {},
  });
  vm.runInContext(fn("listFade") + fn("centreShownTicket"), context);
  const middle = () => {
    const r = rows.find(x => x.dataset.id === shown)!.getBoundingClientRect();
    return (r.top + r.bottom) / 2 - TOP;
  };
  const most = Math.max(0, full - height);
  return { pane, rows, bands, middle, most, centre: () => vm.runInContext("centreShownTicket()", context) };
}

test("a ticket far down a long list opens in the middle of the list", () => {
  const f = fixture({ count: 35, shown: "r20", scroll: 0 });
  f.centre();
  assert.ok(Math.abs(f.middle() - 394 / 2) <= 1, `the ticket's middle is ${f.middle()}px down a 394px list`);
  assert.ok(f.pane.scrollTop > 0 && f.pane.scrollTop < f.most);
  assert.deepEqual(f.bands, [f.pane], "the fades are read again for the new place before the list is drawn");
});

test("a ticket far up a long list scrolled to its end opens in the middle of the list", () => {
  const f = fixture({ count: 35, shown: "r12", scroll: 99999 });
  f.centre();
  assert.ok(Math.abs(f.middle() - 394 / 2) <= 1, `the ticket's middle is ${f.middle()}px down a 394px list`);
});

test("a list short enough to show whole does not move", () => {
  for (const shown of ["r0", "r2", "r4"]) {
    const f = fixture({ count: 5, height: 394, shown });
    assert.equal(f.most, 0, "the stand-in list fits");
    f.centre();
    assert.equal(f.pane.scrollTop, 0);
    assert.equal(f.pane.writes, 0, "a list that fits is never scrolled");
    assert.deepEqual(f.bands, []);
  }
});

test("a ticket already wholly in view stays where it is", () => {
  for (const [scroll, shown] of [[0, "r0"], [0, "r3"], [600, "r12"], [99999, "r34"], [99999, "r29"]] as const) {
    const f = fixture({ count: 35, shown, scroll });
    const was = f.pane.scrollTop;
    f.centre();
    assert.equal(f.pane.scrollTop, was, `${shown} at ${scroll}`);
    assert.equal(f.pane.writes, 0, `${shown} at ${scroll} was scrolled`);
  }
});

test("a ticket near the end goes as far as the list can scroll, and one near the top as far up", () => {
  const end = fixture({ count: 35, shown: "r34", scroll: 0 });
  end.centre();
  assert.equal(end.pane.scrollTop, end.most, "the last ticket opens with the list at its end");
  const nearEnd = fixture({ count: 35, shown: "r33", scroll: 0 });
  nearEnd.centre();
  assert.equal(nearEnd.pane.scrollTop, nearEnd.most);
  const first = fixture({ count: 35, shown: "r0", scroll: 99999 });
  first.centre();
  assert.equal(first.pane.scrollTop, 0, "the first ticket opens with the list at its top");
});

test("a ticket under the fade at either end counts as out of view", () => {
  // r6's foot stands 10px into the fade at the foot of a 420px list at its top
  const f = fixture({ count: 35, height: 420, shown: "r6", scroll: 0 });
  const r = f.rows[6].getBoundingClientRect();
  assert.ok(r.bottom - TOP > 420 - FADE && r.bottom - TOP <= 420, "the stand-in ticket sits in the foot's fade");
  f.centre();
  assert.ok(Math.abs(f.middle() - 420 / 2) <= 1);
  // a ticket whose top is inside the top's fade once the list has scrolled
  const g = fixture({ count: 35, shown: "r10", scroll: 10 * (ROW + GAP) + HEAD - 12 });
  g.centre();
  assert.ok(Math.abs(g.middle() - 394 / 2) <= 1);
});

test("a list still on screen, a close turned round, keeps its place", () => {
  const f = fixture({ count: 35, shown: "r30", scroll: 0, onScreen: true });
  f.centre();
  assert.equal(f.pane.scrollTop, 0);
  assert.equal(f.pane.writes, 0);
});

test("no card on screen, or none of its ticket in this section, leaves the list alone", () => {
  const f = fixture({ count: 35, shown: "m999", scroll: 0 });
  f.centre();
  assert.equal(f.pane.writes, 0);
});

test("the list is centred as it first comes on show, after it is drawn and fitted, by every way it opens", () => {
  const paint = body("function paintMenu(panel, v){", "\nfunction dismissEditor(){");
  // the branch a tap, a key and a pull all pass through as the list comes on show
  assert.match(paint,
    /if \(v > 0 && !panel\.classList\.contains\("live"\)\)\{\s*if \(lastState\) renderTickets\(lastState, "drawer", true\);\s*fitList\(true\);\s*if \(lastState\) centreShownTicket\(\);\s*\}/,
    "paintMenu does not centre the ticket once the list is drawn and fitted");
  assert.ok(paint.indexOf("centreShownTicket()") < paint.indexOf('panel.classList.toggle("live"'),
    "the list is made visible before it is centred");
  // the pull from the left edge paints the menu as it moves, and so comes this way too
  assert.match(body("const move = (x: number, y: number, t: number) => {".replace(/: number/g, ""), "const end"), /paintMenu\(panel, at\);/);
  // the old reveal, the nearest edge on a tap alone, is gone
  const show = fn("showMenu");
  assert.doesNotMatch(show, /scrollIntoView/, "showMenu still scrolls the ticket to the nearest edge");
});
