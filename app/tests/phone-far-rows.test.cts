// The phone's card list keeps every row of every section in the page, and marks the rows far
// from where a section is scrolled .far; one rule in m.html keeps a far row's inside out of
// style, layout and paint. These run the real marking block of m.html on stand-in sections laid
// out as the stylesheet lays them out (a fixed row, a fixed gap, padding at the top), and the
// real tikDrawSections of card-logic.js. No browser, layout engine or server: they prove which
// rows are marked and when, and that a row standing in the list's well is never marked, not
// what a phone paints.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const LOGIC = readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

function between(source: string, start: string, end: string) {
  const at = source.indexOf(start), to = source.indexOf(end, at + start.length);
  assert.ok(at >= 0 && to > at, `missing source between ${start} and ${end}`);
  return source.slice(at, to);
}
// the marking code beside renderTickets, and its wiring to scrolls, resizes and the sheet's draws
const BLOCK = between(HTML, "// ---- the rows far from where a section is scrolled", "// ---- end of the far rows");
const WIRING = between(HTML, "// ---- the far rows' wiring", "// the list opens on the card on screen");

// the stylesheet's numbers: a row a fraction of a pixel tall where the page is scaled, the gap
// between rows, the section's padding at the top, and the list's height
const ROW = 51.1288, GAP = 6, PAD = 10.5167, WELL = 394, STRIDE = ROW + GAP;

class Classes {
  private names = new Set<string>();
  constructor(...names: string[]) { for (const name of names) this.names.add(name); }
  contains(name: string) { return this.names.has(name); }
  add(name: string) { this.names.add(name); }
  remove(name: string) { this.names.delete(name); }
  toggle(name: string, force?: boolean) {
    const on = force === undefined ? !this.names.has(name) : force;
    if (on) this.names.add(name); else this.names.delete(name);
    return on;
  }
}
interface FarNode {
  classList: Classes; children: FarNode[]; parentElement: FarNode | null; firstElementChild: FarNode | null;
  offsetHeight: number; clientHeight: number; scrollTop: number; id?: string; view?: string;
  addEventListener(type: string, fn: () => void, options?: unknown): void; querySelector(selector: string): FarNode | null;
  listeners: Record<string, Array<() => void>>; drawn: boolean; rowHeight: number;
}
function node(...classes: string[]): FarNode {
  const self: FarNode = {
    classList: new Classes(...classes), children: [], parentElement: null,
    get firstElementChild() { return self.children[0] || null; },
    offsetHeight: 0, clientHeight: 0, scrollTop: 0, listeners: {}, drawn: true, rowHeight: ROW,
    addEventListener(type, fn) { (self.listeners[type] = self.listeners[type] || []).push(fn); },
    querySelector(selector) {
      const want = selector.replace(/^\./, "");
      const walk = (n: FarNode): FarNode | null => {
        for (const child of n.children) {
          if (child.classList.contains(want)) return child;
          const inner = walk(child);
          if (inner) return inner;
        }
        return null;
      };
      return walk(self);
    },
  } as FarNode;
  return self;
}

interface Section { pane: FarNode; rows: FarNode[]; }
// a section of `count` rows. `kids` lists the indexes whose row stands in a .qkid, as in Doing
function section(view: string, count: number, kids: number[] = []): Section {
  const pane = node("tikpane");
  pane.view = view;
  const rows: FarNode[] = [];
  for (let i = 0; i < count; i++) {
    const row = node("trow");
    row.offsetHeight = Math.round(ROW);   // offsetHeight rounds, as a browser's does
    rows.push(row);
    let held = row;
    if (kids.includes(i)) { held = node("qkid"); held.children.push(row); row.parentElement = held; }
    held.parentElement = pane;
    pane.children.push(held);
  }
  return { pane, rows };
}

function page(views: Record<string, Section>, { measurable = true }: { measurable?: boolean } = {}) {
  const sheet = node("tiksheet");
  const panes = Object.values(views).map(s => s.pane);
  for (const pane of panes) { pane.parentElement = sheet; }
  const well = node("tiklist");
  well.clientHeight = WELL;
  const timers: Array<() => void> = [];
  const window_listeners: Record<string, Array<() => void>> = {};
  let hooked: ((sheet: FarNode) => void) | null = null;
  const allRows = () => Object.values(views).flatMap(s => s.rows);
  // a browser's resize observers: each is told of the parts it watches that a layout resized,
  // after the layout and before the frame is painted (laidOut, below)
  const observers: Array<{ fn: (entries: Array<{ target: FarNode }>) => void; targets: FarNode[] }> = [];
  class ResizeObserver {
    private watched: { fn: (entries: Array<{ target: FarNode }>) => void; targets: FarNode[] };
    constructor(fn: (entries: Array<{ target: FarNode }>) => void) { this.watched = { fn, targets: [] }; observers.push(this.watched); }
    observe(target: FarNode) { this.watched.targets.push(target); }
  }
  const context = vm.createContext({
    window: { ResizeObserver },
    ResizeObserver,
    document: {
      querySelectorAll: (selector: string) => {
        if (selector === "#tiksheet > .tikpane" || selector === ".tikpane") return panes;
        if (selector === "#tiksheet .trow.far") return allRows().filter(r => r.classList.contains("far"));
        throw new Error("unexpected selector " + selector);
      },
      getElementById: (id: string) => id === "tiklist" ? well : null,
    },
    getComputedStyle: (el: FarNode) => el.classList.contains("trow")
      ? { height: el.rowHeight + "px" }
      : { rowGap: GAP + "px", paddingTop: PAD + "px" },
    innerHeight: 844,
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; },
    addEventListener: (type: string, fn: () => void) => { (window_listeners[type] = window_listeners[type] || []).push(fn); },
    set tikBeforeDraw(fn: ((sheet: FarNode) => void) | null) { hooked = fn; },
    get tikBeforeDraw() { return hooked; },
  });
  // a section that is not drawn reads 0 from its scroll place, as a browser's does
  const scrollOf = new Map<FarNode, number>();
  for (const pane of panes) {
    Object.defineProperty(pane, "scrollTop", {
      get: () => (pane.classList.contains("tikon") || !sheet.classList.contains("tikcut")) ? scrollOf.get(pane) || 0 : 0,
      set: (v: number) => { scrollOf.set(pane, v); },
    });
    pane.offsetHeight = 0;
  }
  // the unmeasurable list: a box face shows in it and its rows have no height
  if (!measurable) for (const r of allRows()) r.offsetHeight = 0;
  vm.runInContext(BLOCK + WIRING, context);
  const run = (code: string) => vm.runInContext(code, context);
  return {
    sheet, panes, well, views, run, timers, window_listeners, hooked: () => hooked,
    // the list opens on one section: it is drawn (.tikon) and the sheet cuts the others
    draw(view: string) {
      sheet.classList.add("tikcut");
      for (const [name, s] of Object.entries(views)) s.pane.classList.toggle("tikon", name === view);
    },
    scroll(view: string, to: number) {
      scrollOf.set(views[view].pane, to);
      for (const fn of views[view].pane.listeners.scroll || []) fn();
    },
    measure() { run("measureFarRowsLater()"); const fn = timers.shift(); assert.ok(fn, "the measure is waited for"); fn(); },
    resize() { for (const fn of window_listeners.resize || []) fn(); },
    // the place a browser lays a section out at, with no scroll event: a scroll place clamped to a shorter end
    place(view: string, to: number) { scrollOf.set(views[view].pane, to); },
    // a layout resized these parts: each observer watching any of them is told
    laidOut(...parts: FarNode[]) {
      for (const o of observers) {
        const entries = parts.filter(t => o.targets.includes(t)).map(target => ({ target }));
        if (entries.length) o.fn(entries);
      }
    },
    observed: () => observers.flatMap(o => o.targets),
    far: (view: string) => views[view].rows.map(r => r.classList.contains("far")),
  };
}

// the row i's top and foot in the section's scrolled content, and the stretch the list shows
const topOf = (i: number) => PAD + i * STRIDE;
function onScreen(i: number, scrollTop: number, well = WELL) {
  return topOf(i) + ROW > scrollTop && topOf(i) < scrollTop + well;
}

test("nothing is marked until the rows' size has been read, and it is read after the work that drew the list", () => {
  const p = page({ todo: section("todo", 40), done: section("done", 900) });
  p.draw("todo");
  assert.equal(p.run("farStride"), 0);
  p.run("markAllFarRows(true)");
  assert.ok(!p.far("done").some(Boolean), "a row is never marked before its size is known");
  // renderTickets asks for the read in a timer, not at once
  p.run("measureFarRowsLater(); measureFarRowsLater()");
  assert.equal(p.timers.length, 1, "two asks make one read");
  assert.equal(p.run("farStride"), 0, "the read does not happen in the middle of the draw");
  p.timers.shift()!();
  assert.ok(Math.abs(p.run("farStride") - STRIDE) < 1e-9, "a row and its gap, to the fraction of a pixel");
  assert.equal(p.run("farPad"), PAD);
  assert.equal(p.run("farWell"), WELL);
});

test("the sections are marked as soon as the size is read, the drawn one and the ones out of layout alike", () => {
  const p = page({ todo: section("todo", 49), docked: section("docked", 82), deferred: section("deferred", 121), done: section("done", 921) });
  p.draw("todo");
  p.measure();
  // from 1.5 list heights above to 2.5 below the scroll place at 0: rows to (2.5 * 394 - pad) / pitch
  const last = Math.ceil((2.5 * WELL - PAD) / STRIDE);
  for (const view of ["todo", "docked", "deferred", "done"]) {
    const far = p.far(view);
    far.forEach((isFar, i) => assert.equal(isFar, i > last, `${view} row ${i}`));
  }
  assert.ok(p.far("done").filter(Boolean).length > 890, "most of Done stays out of drawing");
});

test("a row standing in the list's well is never marked, at any scroll place of a long section, with the row's size a fraction of a pixel", () => {
  const p = page({ todo: section("todo", 49), done: section("done", 921) });
  p.draw("done");
  p.measure();
  const max = PAD * 2 + 921 * STRIDE - GAP - WELL;
  for (let at = 0; at <= max; at += 23) {
    p.scroll("done", at);
    p.views.done.rows.forEach((row, i) => {
      if (onScreen(i, at)) assert.ok(!row.classList.contains("far"), `row ${i} at ${at}px is on screen and marked far`);
    });
  }
  // the end of the section, and then the top again
  p.scroll("done", max);
  assert.ok(!p.views.done.rows[920].classList.contains("far"), "the last row at the end of the section");
  assert.ok(p.views.done.rows[0].classList.contains("far"), "the first row is far from the end");
  p.scroll("done", 0);
  assert.ok(!p.views.done.rows[0].classList.contains("far"));
  assert.ok(p.views.done.rows[900].classList.contains("far"));
});

test("a row is marked only beyond 1.5 list heights above the scroll place and 2.5 below it", () => {
  const p = page({ done: section("done", 400) });
  p.draw("done");
  p.measure();
  const at = 12000;
  p.scroll("done", at);
  p.views.done.rows.forEach((row, i) => {
    const top = topOf(i), foot = top + ROW;
    // a row that starts inside the band is drawn; one that stands wholly more than a row's pitch past either edge is not
    if (foot > at - 1.5 * WELL && top < at + 2.5 * WELL) assert.ok(!row.classList.contains("far"), `row ${i} is within the band`);
    if (foot < at - 1.5 * WELL - STRIDE || top > at + 2.5 * WELL + STRIDE) assert.ok(row.classList.contains("far"), `row ${i} is outside the band`);
  });
});

test("a question card's row, standing in a .qkid, is marked by its place, and the wrapper itself never is", () => {
  const kids = [1, 2, 3, 30, 31];
  const p = page({ todo: section("todo", 60, kids) });
  p.draw("todo");
  p.measure();
  for (const i of kids) assert.ok(!p.views.todo.pane.children[i].classList.contains("far"), "the wrapper is not marked");
  assert.ok(!p.views.todo.rows[2].classList.contains("far"), "a question's row near the top is drawn");
  assert.ok(p.views.todo.rows[31].classList.contains("far"), "a question's row far down is marked");
  const last = Math.ceil((2.5 * WELL - PAD) / STRIDE);
  p.views.todo.rows.forEach((row, i) => assert.equal(row.classList.contains("far"), i > last, `row ${i}`));
});

test("a section about to be drawn is marked at the place it was left at, and never at the 0 a section out of layout reads", () => {
  const p = page({ todo: section("todo", 49), done: section("done", 921) });
  p.draw("done");
  p.measure();
  p.scroll("done", 30000);
  assert.ok(!p.views.done.rows[520].classList.contains("far"), "the rows round the place Done was left at are drawn");
  assert.ok(p.views.done.rows[5].classList.contains("far"));
  // the sheet goes back to Doing: Done is out of layout and reads 0 from its scroll place
  p.draw("todo");
  assert.equal(p.views.done.pane.scrollTop, 0, "the stand-in reads 0 from a section out of layout");
  // what a jump to Done runs before the sheet draws it
  p.run("tikBeforeDraw()");
  assert.ok(!p.views.done.rows[520].classList.contains("far"), "the place Done was left at still holds its rows");
  assert.ok(p.views.done.rows[5].classList.contains("far"), "the top of Done is far from where it was left");
  const drawn = p.views.done.rows.filter(r => !r.classList.contains("far")).length;
  assert.ok(drawn > 0 && drawn < 100, `${drawn} rows of 921 are what Done draws when it comes on`);
});

test("rows that move are marked again by a render that changed rows, and left alone by one that did not", () => {
  const p = page({ todo: section("todo", 300) });
  p.draw("todo");
  p.measure();
  const rows = p.views.todo.rows, nodes = p.views.todo.pane.children;
  assert.ok(rows[250].classList.contains("far") && !rows[3].classList.contains("far"));
  // a card gets a reply and moves from far down to the top; the section has as many rows as before
  const moved = nodes.splice(250, 1)[0];
  nodes.unshift(moved);
  p.run("markAllFarRows()");
  assert.ok(moved.classList.contains("far"), "a render that changed nothing does not look again");
  p.run("markAllFarRows(true)");
  assert.ok(!moved.classList.contains("far"), "the row now at the top is drawn");
  const last = Math.ceil((2.5 * WELL - PAD) / STRIDE);
  nodes.forEach((n, i) => assert.equal(n.classList.contains("far"), i > last, `the row now at ${i} is marked by its new place`));
  // a row added at the foot: the count changes, so the section is marked again with no ask
  const added = node("trow"); added.offsetHeight = Math.round(ROW); added.parentElement = p.views.todo.pane;
  nodes.push(added);
  p.run("markAllFarRows()");
  assert.ok(added.classList.contains("far"), "a row that comes far down is marked");
});

test("a scroll marks its section, from the place the scroll reached, and only that section", () => {
  const p = page({ todo: section("todo", 49), done: section("done", 921) });
  p.draw("done");
  p.measure();
  const todoBefore = p.far("todo").join();
  p.scroll("done", 20000);
  assert.ok(!p.views.done.rows[350].classList.contains("far"));
  assert.ok(p.views.done.rows[10].classList.contains("far"));
  assert.equal(p.far("todo").join(), todoBefore);
  assert.equal(p.views.todo.pane.listeners.scroll.length, 1, "each section listens to its own scroll");
});

test("a new window size or text size reads the sizes again at once, and a list with nothing to measure draws every row", () => {
  const p = page({ done: section("done", 400) });
  p.draw("done");
  p.measure();
  assert.ok(p.views.done.rows[300].classList.contains("far"));
  // the list grows taller: more rows stand in it, so the band is wider
  p.well.clientHeight = 2 * WELL;
  p.resize();
  assert.equal(p.run("farWell"), 2 * WELL);
  const last = Math.ceil((2.5 * 2 * WELL - PAD) / STRIDE);
  p.views.done.rows.forEach((row, i) => assert.equal(row.classList.contains("far"), i > last, `row ${i}`));
  // the rows are a new height
  for (const r of p.views.done.rows) { r.rowHeight = 60; r.offsetHeight = 60; }
  p.resize();
  assert.ok(Math.abs(p.run("farStride") - (60 + GAP)) < 1e-9);
  // a box face stands in the list: nothing can be measured, so every row is drawn
  for (const r of p.views.done.rows) r.offsetHeight = 0;
  p.resize();
  assert.equal(p.run("farStride"), 0);
  assert.ok(!p.far("done").some(Boolean), "no row is left marked by the old sizes");
  // and with the rows measurable again, the next render's read marks them
  for (const r of p.views.done.rows) r.offsetHeight = 60;
  p.measure();
  assert.ok(p.views.done.rows[300].classList.contains("far"));
});

test("the list's own height, changed with no window resize, marks the rows for the new height once it is laid out", () => {
  const p = page({ todo: section("todo", 49), done: section("done", 400) });
  p.draw("done");
  p.measure();
  p.scroll("done", 12000);
  // a window made taller while the list was shut: the list takes its new height only as it opens
  // (fitList), so no resize event comes with it
  p.well.clientHeight = 3 * WELL;
  assert.ok(p.views.done.rows.some((row, i) => onScreen(i, 12000, 3 * WELL) && row.classList.contains("far")),
    "marked for the old height, a row standing in the taller list is still kept out of drawing");
  p.laidOut(p.well);
  assert.equal(p.run("farWell"), 3 * WELL);
  p.views.done.rows.forEach((row, i) => {
    if (onScreen(i, 12000, 3 * WELL)) assert.ok(!row.classList.contains("far"), `row ${i} stands in the taller list and is marked far`);
  });
  const first = Math.floor((12000 - 1.5 * 3 * WELL - PAD) / STRIDE), last = Math.ceil((12000 + 2.5 * 3 * WELL - PAD) / STRIDE);
  p.views.done.rows.forEach((row, i) => assert.equal(row.classList.contains("far"), i < first || i > last, `row ${i}`));
  // a list with no height (a box face stands in it) keeps the marks it has
  const before = p.far("done").join();
  p.well.clientHeight = 0;
  p.laidOut(p.well, p.views.done.pane);
  assert.equal(p.run("farWell"), 3 * WELL);
  assert.equal(p.far("done").join(), before);
});

test("a section that comes into layout at another scroll place than the one it was left at is marked where it stands", () => {
  const p = page({ todo: section("todo", 49), done: section("done", 921) });
  p.draw("done");
  p.measure();
  p.scroll("done", 40000);
  p.draw("todo");
  // another project, whose Done is 169 rows, is drawn into the section while it is out of layout
  p.views.done.pane.children.splice(169);
  p.views.done.rows.splice(169);
  p.run("markAllFarRows(true)");
  assert.ok(p.views.done.rows.every(r => r.classList.contains("far")), "marked at the place it was left at, past its new end");
  // the jump to Done: the sheet's hook still knows only that place, and the browser lays the
  // section out clamped to its new end, with no scroll event before the frame is painted
  p.run("tikBeforeDraw()");
  p.draw("done");
  const end = PAD * 2 + 169 * STRIDE - GAP - WELL;
  p.place("done", end);
  p.laidOut(p.views.done.pane);
  p.views.done.rows.forEach((row, i) => {
    if (onScreen(i, end)) assert.ok(!row.classList.contains("far"), `row ${i} stands in the list and is marked far`);
  });
  assert.ok(p.views.done.rows[0].classList.contains("far"), "the top of the section is far from its end");
  // a section going out of layout keeps the marks of the place it was left at
  const kept = p.far("done").join();
  p.draw("todo");
  p.laidOut(p.views.done.pane);
  assert.equal(p.far("done").join(), kept);
});

test("the sheet's tikDrawSections lets a page ready the sections before it toggles them, and runs without a page's hook", () => {
  const code = between(LOGIC, "function tikDrawSections(", "function moveTicketSheet(");
  assert.match(LOGIC, /let tikBeforeDraw = null;/, "no page hook by default: the Mac board and the onboarding page set none");
  const make = () => {
    const panes = [0, 1, 2, 3].map(() => ({ classList: new Classes() }));
    return { panes, sheet: { children: panes, classList: new Classes() } };
  };
  // without a hook
  const a = make();
  const withoutHook = vm.createContext({ tikBeforeDraw: null });
  vm.runInContext(code, withoutHook);
  vm.runInContext("tikDrawSections", withoutHook)(a.sheet, 3, 3);
  assert.deepEqual(a.panes.map(p => p.classList.contains("tikon")), [false, false, false, true]);
  // with the phone's hook
  const b = make();
  const seen: Array<{ cut: boolean; on: boolean[] }> = [];
  const withHook = vm.createContext({
    tikBeforeDraw: (sheet: typeof b.sheet) => seen.push({ cut: sheet.classList.contains("tikcut"), on: b.panes.map(p => p.classList.contains("tikon")) }),
  });
  vm.runInContext(code, withHook);
  vm.runInContext("tikDrawSections", withHook)(b.sheet, 3, 3);
  assert.deepEqual(seen, [{ cut: false, on: [false, false, false, false] }],
    "the hook runs once, before any section is toggled, while the sections about to come on are still out of layout");
  assert.deepEqual(b.panes.map(p => p.classList.contains("tikon")), [false, false, false, true]);
});

test("the page wires the marks to every way rows or sections change, and the rule is only in the phone's own sheet", () => {
  const render = between(HTML, "function renderTickets(state", "// each button writes the view");
  assert.match(render, /for \(const name of TICKET_VIEWS\)\{[^]*?paintPhonePane\([^]*?\}\s*\/\/ rows that came[^]*?if \(farStride\) markAllFarRows\(began\);\s*else measureFarRowsLater\(\);\s*if \(spin\) syncSpinner\(\);/,
    "renderTickets marks the rows right after painting them, before the list is laid out");
  assert.match(WIRING, /tikBeforeDraw = \(\) => markAllFarRows\(\);/);
  assert.match(WIRING, /pane\.addEventListener\("scroll", \(\) => markFarRows\(pane\), \{ passive: true \}\);/);
  assert.match(WIRING, /addEventListener\("resize"/);
  // the list's height and each section are watched for the layouts that resize them
  const p = page({ todo: section("todo", 3), done: section("done", 3) });
  assert.deepEqual(new Set(p.observed()), new Set([p.well, ...p.panes]));
  // the marking code itself touches no page part when it is read, so the tests that run
  // slices of the page's script in a stand-in see only definitions
  assert.doesNotMatch(BLOCK, /^document\./m);
  assert.doesNotMatch(BLOCK, /^addEventListener/m);
  // the rule: one, on the phone's tickets, hiding the inside and keeping the row's box and size
  assert.equal((HTML.match(/\.trow\.far\{/g) || []).length, 1);
  assert.match(HTML, /#tickets \.trow\.far\{content-visibility:hidden; transform:none\}/);
  assert.match(HTML, /\.trow\{\s*position:relative; flex:none; height:calc\(52 \* var\(--u\)\); contain:size layout;/,
    "a row keeps a fixed height of its own, so a skipped inside never changes the section's height");
  const css = readFileSync(path.join(__dirname, "..", "card-tokens.css"), "utf8");
  assert.doesNotMatch(css, /trow\.far/, "the board's sheet, shared with the Mac, has no far rule");
});

// in the phone's browser (WebKit) every frame that moves the list cost time growing with the
// square of the tickets wearing a transform, and every ticket wore the glass's scale(1): with
// 1,182 tickets the pull and its glides ran at 22 frames a second on the iOS Simulator. a far
// ticket wears none, so only the few unmarked ones round each section's scroll place do
test("a far ticket wears no transform, and the drawn ones keep the glass's scale and the shown one its lift", () => {
  const rule = (selector: string) => {
    const at = HTML.indexOf("\n  " + selector + "{");
    assert.ok(at >= 0, `missing ${selector}`);
    return { at, body: HTML.slice(HTML.indexOf("{", at) + 1, HTML.indexOf("}", at)) };
  };
  const far = rule("#tickets .trow.far"), row = rule("#tickets .trow"), on = rule("#tickets .trow.on");
  assert.match(far.body, /(?:^|;\s*)transform:none(?:;|$)/);
  assert.match(row.body, /transform:scale\(var\(--drawer-pick-scale\)\)/, "a drawn ticket still grows when picked");
  // the far rule is more specific than the row's, and the shown ticket's lift, as specific, comes after it
  assert.ok(on.at > far.at, "a shown ticket marked far keeps its one-pixel lift");
  assert.match(on.body, /^transform:translateY\(-1px\) scale\(var\(--drawer-pick-scale\)\)$/);
  // nothing else gives a far ticket a transform back
  assert.equal((HTML.match(/\.trow\.far[^{]*\{[^}]*transform/g) || []).length, 1);
});
