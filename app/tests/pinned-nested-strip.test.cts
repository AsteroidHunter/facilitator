// A pinned card keeps the question cards under it, without a browser: pinning a card that has
// question cards under it takes them to the pinned strip with it, stepped in under it and joined to
// it by the line as they stand in Doing, and Doing no longer lists them as ordinary rows. The shared
// logic (card-logic.js: pinnedKids, pinnedStrip, unpinnedPool, walkOrder) runs in a sandbox; the
// Mac's strip painter (index.html, paintPinStrip) and the phone's (m.html, paintPhoneStrip) run over a
// small tree of fake nodes with card-logic.js's own questionRows and questionNode, as
// ticket-question-rows.test.cts does for a section. Nothing here renders a pixel.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HTML = { desktop: read("index.html"), phone: read("m.html") };

// ---- a small document, with a real tree --------------------------------------------
class Node {
  tagName: string;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  children: Node[] = [];
  parentNode: Node | null = null;
  scrollTop = 0;
  _text: string;
  _class: string;
  classList: { add(...n: string[]): void; remove(...n: string[]): void; contains(n: string): boolean; toggle(n: string, force?: boolean): boolean };
  constructor(tag: string, className = "", text = "") {
    this.tagName = String(tag).toUpperCase();
    this._class = className;
    this._text = String(text ?? "");
    const names = () => this._class.split(/\s+/).filter(Boolean);
    this.classList = {
      add: (...n) => { this._class = [...new Set([...names(), ...n])].join(" "); },
      remove: (...n) => { this._class = names().filter(x => !n.includes(x)).join(" "); },
      contains: n => names().includes(n),
      toggle: (n, force) => {
        const want = force === undefined ? !names().includes(n) : !!force;
        this._class = (want ? [...new Set([...names(), n])] : names().filter(x => x !== n)).join(" ");
        return want;
      },
    };
  }
  get className() { return this._class; }
  set className(v: string) { this._class = v || ""; }
  get textContent() { return this._text; }
  set textContent(v: unknown) { this._text = String(v ?? ""); for (const c of this.children) c.parentNode = null; this.children = []; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling(): Node | null {
    const at = this.parentNode ? this.parentNode.children.indexOf(this) : -1;
    return at < 0 ? null : this.parentNode!.children[at + 1] || null;
  }
  appendChild(child: Node) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  insertBefore(child: Node, ref: Node | null) {
    child.remove();
    child.parentNode = this;
    const at = ref ? this.children.indexOf(ref) : -1;
    if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
    return child;
  }
  replaceChild(next: Node, prev: Node) {
    next.remove();
    this.children[this.children.indexOf(prev)] = next;
    next.parentNode = this; prev.parentNode = null;
    return prev;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  after(next: Node) {
    const at = this.parentNode ? this.parentNode.children.indexOf(this) : -1;
    if (at >= 0) this.parentNode!.insertBefore(next, this.parentNode!.children[at + 1] || null);
  }
  setAttribute() {}
  addEventListener() {}
  get offsetHeight() { return 64; }
  getBoundingClientRect() {
    const top = (this.parentNode ? this.parentNode.children.indexOf(this) : 0) * 72;
    return { left: 0, right: 300, width: 300, top, bottom: top + 64, height: 64 };
  }
  scrollIntoView() {}
  // a glide (glideFrom) plays on the row's own animation
  animate(_frames: unknown, _options: unknown) { return { playState: "running" }; }
}
const h = (tag: string, className?: string, text?: string) => new Node(tag, className, text);
const noop = () => {};

// card-logic.js in the sandbox the pages' globals stand in: the open project, and the board's reading
const NOW = Date.now() / 1000;
const state: { boxes: Partial<BoardBox>[]; agents: Record<string, never>; now: number; fetchedAt: number } = { boxes: [], agents: {}, now: NOW, fetchedAt: Date.now() };
const sandbox: TicketLogicSandbox = {
  document: { createElement: tag => new Node(tag), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: new Node("body") },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {}, getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
  CardMarkdown: { render: (text: string) => String(text || "") },
  els: {}, lastState: state, selectedId: null, activeProject: "lane", lastSel: {}, apply: noop,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { cardState, queueState, testReady, appendOmniRowArt, omniRowFace, questionRows, questionNode, shortAge, ticketTs,
  pinnedStrip, pinnedPool, unpinnedPool, walkOrder, viewPoolFor, poolOf, rowTops, viewFilterFor, glideFrom } = sandbox;
// the animations of the rows that glide (card-logic.js)
const rowGlides: WeakMap<object, { playState: string }> = vm.runInContext("rowGlides", sandbox);

// ---- the cards -------------------------------------------------------------------------
type Pool = Partial<BoardBox>[];
const card = (id: string, extra?: Partial<BoardBox>): Partial<BoardBox> => ({ id, title: "Card " + id, project: "lane", bg: false, writing: false, task: "",
  ball: "you", replies: 1, pending: 0, agentTs: NOW - 3600, ts: NOW - 3600, state: "yours", pinnedTs: 0, ...extra });
const plain = (id: string, extra?: Partial<BoardBox>) => card(id, extra);
// a card with work going on, which a question under it asks about
const work = (id: string, extra?: Partial<BoardBox>) => card(id, { ball: "me", state: "working", bg: true, ...extra });
const asks = (id: string, to: string, extra?: Partial<BoardBox>) => card(id, { asks: { to, ts: NOW - 60 }, ...extra });
// a question card the reader has answered: the question stays on it, and it is grey, or green while the agent works
const answered = (id: string, to: string, extra?: Partial<BoardBox>) => card(id, { asks: { to, ts: NOW - 60 }, ball: "me", state: "queued", pending: 1, ...extra });
// the sandbox's own arrays and objects are copied out, so the assertions compare like with like
const ids = (list: { id?: string }[]) => [...list].map(b => b.id);
const read2 = (boxes: Pool) => { state.boxes = boxes; return state; };

// a parent with two question cards under it, one waiting on the reader and one the reader has answered, among plain cards
const group = (pin: Partial<BoardBox> = {}): Pool => [plain("a"), work("p", pin), asks("q1", "p"), answered("q2", "p"), plain("z")];

test("a pinned card goes to the strip followed by its two question cards, marked as nested", () => {
  const s = read2(group({ pinnedTs: 100 }));
  const strip = pinnedStrip(s);
  assert.deepEqual(ids(strip.cards), ["p", "q1", "q2"], "the card, then its question cards");
  assert.deepEqual([...strip.shape.keys()], ["q1", "q2"], "the question cards are the nested ones");
  assert.deepEqual({ ...strip.shape.get("q1") }, { last: false, short: true }, "the one waiting on the reader is a short row too, like its pinned card, with a card under it");
  assert.deepEqual({ ...strip.shape.get("q2") }, { last: true, short: true }, "the one the reader answered is a short row, the last under the card");
  assert.equal(strip.shape.get("p"), undefined, "the pinned card itself is not stepped in");
});

test("Doing no longer lists the question cards of a pinned card, and keeps every other card", () => {
  const s = read2(group({ pinnedTs: 100 }));
  const doing = viewPoolFor(s, "todo");
  assert.deepEqual(ids(unpinnedPool(doing)).sort(), ["a", "z"]);
  // the same pool for the sections, one card in one place
  const held = new Set(ids(pinnedStrip(s).cards));
  for (const b of unpinnedPool(doing)) assert.ok(!held.has(b.id), b.id + " stands in one place");
  assert.deepEqual(ids(pinnedPool(s)), ["p"], "the pins themselves are as they were: the pinned card only");
});

test("unpinned, the group is in Doing as before: the card with its two question cards, stepped in", () => {
  const s = read2(group());
  assert.deepEqual(ids(pinnedStrip(s).cards), []);
  assert.equal(pinnedStrip(s).shape.size, 0);
  const doing = viewPoolFor(s, "todo");
  assert.deepEqual(ids(unpinnedPool(doing)), ids(doing), "the section is whole");
  const at = ids(doing).indexOf("p");
  assert.deepEqual(ids(doing).slice(at, at + 3), ["p", "q1", "q2"], "the card with its question cards under it");
  const rows = questionRows(doing);
  assert.deepEqual([...rows.keys()].sort(), ["q1", "q2"]);
  assert.deepEqual({ ...rows.get("q1") }, { last: false, short: false });
  assert.deepEqual({ ...rows.get("q2") }, { last: true, short: true });
});

test("the strip's question cards keep the order they have under the card in Doing", () => {
  // Doing's own nested order: the waiting question first, then by the board's order. Both read off the unpinned group
  const unpinned = [work("p"), answered("q3", "p"), asks("q1", "p"), answered("q2", "p", { agentTs: NOW - 10 }), plain("z")];
  const before = ids(viewPoolFor(read2(unpinned), "todo"));
  const nested = before.slice(before.indexOf("p") + 1, before.indexOf("p") + 4);
  assert.deepEqual([...nested].sort(), ["q1", "q2", "q3"]);
  const pinned = unpinned.map(b => b.id === "p" ? { ...b, pinnedTs: 50 } : b);
  assert.deepEqual(ids(pinnedStrip(read2(pinned)).cards), ["p", ...nested], "the same order, the one function Doing sorts them by");
});

test("a pinned card with no question cards is as it was: one short row, and the section lists the others", () => {
  const s = read2([plain("a"), plain("b", { pinnedTs: 9 }), plain("c")]);
  const strip = pinnedStrip(s);
  assert.deepEqual(ids(strip.cards), ["b"]);
  assert.equal(strip.shape.size, 0);
  assert.deepEqual(ids(unpinnedPool(viewPoolFor(s, "todo"))), ["a", "c"]);
  assert.deepEqual(ids(walkOrder(s, viewPoolFor(s, "todo"))), ["b", "a", "c"]);
});

test("several pinned cards stand in the order they were pinned, each with its own question cards", () => {
  const s = read2([work("p1", { pinnedTs: 300 }), asks("q1", "p1"), work("p2", { pinnedTs: 100 }), asks("q2", "p2"), asks("q3", "p2"), plain("z", { pinnedTs: 200 })]);
  const strip = pinnedStrip(s);
  const cards = ids(strip.cards);
  assert.equal(cards.length, 6);
  assert.deepEqual(cards.filter(id => ["p1", "p2", "z"].includes(id!)), ["p2", "z", "p1"], "oldest pin first");
  const at = cards.indexOf("p2");
  assert.deepEqual(new Set(cards.slice(at + 1, at + 3)), new Set(["q2", "q3"]), "p2's two follow it");
  assert.deepEqual(cards.slice(cards.indexOf("p1")), ["p1", "q1"], "and p1's one follows it");
  assert.equal(strip.shape.get("q1")?.last, true, "the only one under its card is the last");
  assert.equal([strip.shape.get("q2")?.last, strip.shape.get("q3")?.last].filter(Boolean).length, 1, "one of p2's two is the last");
  assert.equal(strip.shape.get(cards[at + 2])?.last, true, "the second of them");
});

test("a question card pinned itself is a row of the strip of its own, in its place among the pins", () => {
  const s = read2([work("p", { pinnedTs: 100 }), asks("q1", "p", { pinnedTs: 200 }), asks("q2", "p")]);
  const strip = pinnedStrip(s);
  assert.deepEqual(ids(strip.cards), ["p", "q2", "q1"], "p with the question card nobody pinned, then the pinned one in its place");
  assert.deepEqual([...strip.shape.keys()], ["q2"], "only the one under the card is stepped in");
  assert.deepEqual({ ...strip.shape.get("q2") }, { last: true, short: true });
  assert.deepEqual(ids(unpinnedPool(viewPoolFor(s, "todo"))), []);
});

test("a pinned question card under a card that is not pinned goes alone, and the card keeps its other question cards in Doing", () => {
  const s = read2([work("p"), asks("q1", "p", { pinnedTs: 100 }), asks("q2", "p")]);
  const strip = pinnedStrip(s);
  assert.deepEqual(ids(strip.cards), ["q1"]);
  assert.equal(strip.shape.size, 0);
  const rest = unpinnedPool(viewPoolFor(s, "todo"));
  assert.deepEqual(ids(rest), ["p", "q2"]);
  assert.deepEqual([...questionRows(rest).keys()], ["q2"], "q2 is still stepped in under p");
});

test("only the question cards Doing draws stepped in go with a pinned card: one level, and Doing only", () => {
  // a question about a question card is an ordinary card (one level), so it stays where it is
  const deep = read2([work("p", { pinnedTs: 100 }), asks("q1", "p"), asks("r", "q1")]);
  assert.deepEqual(ids(pinnedStrip(deep).cards), ["p", "q1"]);
  assert.ok(ids(unpinnedPool(viewPoolFor(deep, "todo"))).includes("r"), "r stays in Doing, as an ordinary row");
  // a question card in Docked is not drawn stepped in anywhere, and does not go with its card
  const docked = read2([work("p", { pinnedTs: 100 }), asks("q1", "p", { docked: true })]);
  assert.deepEqual(ids(pinnedStrip(docked).cards), ["p"]);
  assert.deepEqual(ids(unpinnedPool(viewPoolFor(docked, "docked"))), ["q1"], "Docked lists it whole");
  // a card pinned from Docked has no question cards in Doing to take: they are ordinary rows there today
  const away = read2([work("p", { pinnedTs: 100, docked: true }), asks("q1", "p")]);
  assert.deepEqual(ids(pinnedStrip(away).cards), ["p"]);
  assert.deepEqual(ids(unpinnedPool(viewPoolFor(away, "todo"))), ["q1"]);
  // a question card in Done goes nowhere with it, and a card put in Done is no longer pinned
  const done = read2([work("p", { pinnedTs: 100 }), asks("q1", "p", { done: true, state: "done" })]);
  assert.deepEqual(ids(pinnedStrip(done).cards), ["p"]);
  const gone = read2([plain("p", { pinnedTs: 100, done: true, state: "done" }), asks("q1", "p")]);
  assert.deepEqual(ids(pinnedStrip(gone).cards), []);
});

test("the arrows walk the strip's rows in order, the question cards under their card, then the section's other cards", () => {
  const s = read2(group({ pinnedTs: 100 }));
  const doing = viewPoolFor(s, "todo");
  assert.deepEqual(ids(walkOrder(s, doing)), ["p", "q1", "q2", ...ids(unpinnedPool(doing))]);
  assert.deepEqual(ids(unpinnedPool(doing)).sort(), ["a", "z"]);
  assert.deepEqual(ids(walkOrder(s, viewPoolFor(s, "docked"))), ["p", "q1", "q2"], "every section walks the same strip");
  // a walk narrowed to a workspace that does not hold the card's group still lists each card once
  assert.deepEqual(ids(walkOrder(s, doing.filter((b: Partial<BoardBox>) => b.id !== "p"))).sort(), ["a", "p", "q1", "q2", "z"]);
});

// ---- the pages draw it -------------------------------------------------------------------
function functionSource(html: string, name: string, nextMark: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(nextMark, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}
const CLOCK_TEXT = (el: { textContent: unknown }, text: string) => { el.textContent = text; };
const SPIN = ["|", "/", "-", "\\"];

// the board's own strip painter, which keeps the strip between passes
function desktop() {
  const strip = new Node("div"), list = new Node("div");
  const doc = { getElementById: (id: string) => id === "tikpins" ? strip : id === "tiklist" ? list : null };
  const source = functionSource(HTML.desktop, "paintTicketPane", "\nfunction renderCarousel(") + "\n" +
    functionSource(HTML.desktop, "paintPinStrip", "\n// ---- the garbage can");
  const paint = new Function("Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown", "settledShown",
    "document", "pinnedStrip", "rowTops", "glideFrom", "rowGlides", `${source}; return paintPinStrip;`,
  )(Date, queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => "todo", null, null, testReady,
    appendOmniRowArt, noop, noop, noop, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown,
    doc, pinnedStrip, rowTops, glideFrom, rowGlides);
  const section = new Node("div");
  const sectionSource = functionSource(HTML.desktop, "paintTicketPane", "\nfunction renderCarousel(");
  const paintSection = new Function("Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown", "settledShown", "glideFrom", "rowGlides",
    `${sectionSource}; return paintTicketPane;`,
  )(Date, queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => "todo", null, null, testReady,
    appendOmniRowArt, noop, noop, noop, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown, glideFrom, rowGlides);
  return {
    strip, list, section,
    // one reading: the strip over the sections, then the section without the cards the strip holds, as renderCarousel does
    draw(boxes: Pool) {
      const s = read2(boxes);
      paint(s);
      paintSection(section, unpinnedPool(viewPoolFor(s, "todo")), "todo");
    },
  };
}
function phone() {
  const strip = new Node("div"), list = new Node("div"), tickets = new Node("div");
  const doc = { getElementById: (id: string) => id === "tikpins" ? strip : id === "tiklist" ? list : null, querySelectorAll: () => [] };
  const source = functionSource(HTML.phone, "paintPhonePane", "\nfunction renderTickets(") + "\n" +
    functionSource(HTML.phone, "paintPhoneStrip", "\n// ---- pinning a ticket");
  const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
    "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
    "agentShown", "settledShown", "document", "tickets", "pinnedStrip", "viewFilterFor", "rowTops",
    `${source}; return { paintPhoneStrip, paintPhonePane };`,
  )(queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, null, testReady, appendOmniRowArt, omniRowFace,
    noop, noop, noop, noop, false, noop, () => false, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown,
    doc, tickets, pinnedStrip, viewFilterFor, rowTops);
  const section = new Node("div");
  return {
    strip, list, section,
    draw(boxes: Pool) {
      const s = read2(boxes);
      const pool = poolOf(s);
      const held = paint.paintPhoneStrip(s, pool, noop).held;
      const here = pool.filter((b: Partial<BoardBox>) => viewFilterFor(b, "todo") && !held.has(b.id));
      paint.paintPhonePane(section, here, "todo", noop);
    },
  };
}
const SURFACES = { "the Mac": desktop, "the phone": phone };

// the node's rows as drawn, in order: each child, a wrapper with the id of the row inside it
const shown = (pane: Node) => pane.children.map(c => c.classList.contains("qkid")
  ? `${c.className}[${c.dataset.id}>${c.children.map(r => r.dataset.id).join("+")}]`
  : c.dataset.id!);
const rowIds = (node: Node): string[] => node.children.flatMap(c => c.classList.contains("trow") ? [c.dataset.id!] : rowIds(c));
const part = (node: Node, name: string): Node | null => node.classList.contains(name) ? node : node.children.map(c => part(c, name)).find(Boolean) || null;

for (const [where, make] of Object.entries(SURFACES)) {
  test(`${where}: the strip draws the pinned card with its two question cards stepped in under it, and Doing holds the rest`, () => {
    const { strip, list, section, draw } = make();
    draw(group({ pinnedTs: 100 }));
    assert.deepEqual(shown(strip), ["p", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    assert.deepEqual(rowIds(strip), ["p", "q1", "q2"]);
    assert.deepEqual(rowIds(section).sort(), ["a", "z"], "Doing no longer lists the question cards");
    assert.ok(strip.classList.contains("on"), "the strip shows");
    assert.ok(list.classList.contains("pins"), "and the list stands as it does with a pin");
    const [p, k1, k2] = strip.children;
    assert.ok(p.classList.contains("short") && p.classList.contains("pinned"), "the pinned card is a short, pinned row, as it was");
    assert.equal(k1.dataset.id, "q1", "the wrapper carries the card's id, which the glide reads");
    const full = k1.children[0], short = k2.children[0];
    assert.ok(full.classList.contains("short") && !full.classList.contains("pinned"), "the question waiting on the reader is a short row like its pinned card, not a pinned row");
    assert.equal(part(full, "teng"), null, "and names no agent: no ticket does");
    assert.ok(short.classList.contains("short") && !short.classList.contains("pinned"), "the answered one is a short row, not a pinned one");
    assert.equal(part(short, "teng"), null);
    assert.ok(short.classList.contains("queuedc"), "and keeps the colour of its state");
  });

  test(`${where}: unpinned, the strip empties and Doing draws the group again, stepped in`, () => {
    const { strip, list, section, draw } = make();
    draw(group({ pinnedTs: 100 }));
    draw(group());
    assert.deepEqual(shown(strip), []);
    assert.ok(!strip.classList.contains("on") && !list.classList.contains("pins"), "the strip is gone");
    const rows = shown(section), at = rows.indexOf("p");
    assert.deepEqual(rows.slice(at, at + 3), ["p", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    assert.deepEqual(rowIds(section).sort(), ["a", "p", "q1", "q2", "z"], "nothing lost or doubled");
    draw(group({ pinnedTs: 100 }));
    assert.deepEqual(shown(strip), ["p", "qkid[q1>q1]", "qkid qlast[q2>q2]"], "and pinned again, the group goes back up");
    assert.deepEqual(rowIds(section).sort(), ["a", "z"]);
  });

  test(`${where}: a pinned card with no question cards draws one short row, as it did`, () => {
    const { strip, section, draw } = make();
    draw([plain("a"), plain("b", { pinnedTs: 5 }), plain("c")]);
    assert.deepEqual(shown(strip), ["b"]);
    assert.ok(strip.children[0].classList.contains("short") && strip.children[0].classList.contains("pinned"));
    assert.deepEqual(rowIds(section), ["a", "c"]);
  });

  test(`${where}: a question answered while the card is pinned turns short, and one that goes leaves the other last`, () => {
    const { strip, draw } = make();
    draw([work("p", { pinnedTs: 100 }), asks("q1", "p"), asks("q2", "p")]);
    assert.deepEqual(shown(strip), ["p", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    draw([work("p", { pinnedTs: 100 }), answered("q1", "p"), asks("q2", "p")]);
    const q1 = strip.children.find(c => c.dataset.id === "q1")!.children[0];
    assert.ok(q1.classList.contains("short"), "q1 turns short");
    assert.equal(part(q1, "teng"), null);
    draw([work("p", { pinnedTs: 100 }), answered("q1", "p")]);
    assert.deepEqual(shown(strip), ["p", "qkid qlast[q1>q1]"], "q1 is the last under the card now");
    assert.deepEqual(rowIds(strip), ["p", "q1"]);
  });
}

test("every question card under a pinned card is a short row in the strip, whatever its state, and is the Doing rule again once it is unpinned", () => {
  // yellow (waiting on the reader), grey (answered, not taken up) and green (worked on) under one pinned card
  const kids = (pin: Partial<BoardBox>) => [work("p", pin), asks("y", "p"), answered("g", "p"), asks("w", "p", { ball: "me", state: "working", bg: true })];
  const strip = pinnedStrip(read2(kids({ pinnedTs: 100 })));
  assert.deepEqual(ids(strip.cards).slice(0, 1), ["p"]);
  assert.deepEqual(new Set(ids(strip.cards).slice(1)), new Set(["y", "g", "w"]), "all three go to the strip with the card");
  assert.deepEqual([...strip.shape.keys()].sort(), ["g", "w", "y"]);
  for (const id of ["y", "g", "w"]) assert.equal(strip.shape.get(id)?.short, true, id + " is a short row in the strip, as the pinned card is");
  assert.equal(strip.shape.get("p"), undefined, "the pinned card itself is not stepped in");
  assert.equal([...strip.shape.values()].filter(row => row.last).length, 1, "and exactly one is the last under the card");
  // unpinned, Doing's own rule: only the grey one is short, the yellow and the green stay full tickets
  const doing = questionRows(viewPoolFor(read2(kids({})), "todo"));
  assert.deepEqual([...doing].map(([id, row]: [string, { short: boolean }]) => [id, row.short]).sort(), [["g", true], ["w", false], ["y", false]]);
});

for (const [where, make] of Object.entries(SURFACES)) {
  test(`${where}: a question card under a pinned card is drawn short in the strip whatever its state, and full again in Doing once the card is unpinned`, () => {
    const { strip, section, draw } = make();
    const group = (pin: Partial<BoardBox>): Pool => [work("p", pin), asks("y", "p"), answered("g", "p"), asks("w", "p", { ball: "me", state: "working", bg: true })];
    draw(group({ pinnedTs: 100 }));
    const rows = strip.children.filter(c => c.classList.contains("qkid")).map(c => c.children[0]);
    assert.equal(rows.length, 3, "three question cards under the pinned card");
    for (const row of rows) {
      assert.ok(row.classList.contains("short"), row.dataset.id + " is a short row");
      assert.ok(!row.classList.contains("pinned"), row.dataset.id + " wears no pin: a question card never does");
    }
    assert.ok(strip.children[0].classList.contains("short") && strip.children[0].classList.contains("pinned"), "the pinned card is a short, pinned row, as it was");
    draw(group({}));
    const back = section.children.filter(c => c.classList.contains("qkid")).map(c => c.children[0]);
    const byId = Object.fromEntries(back.map(r => [r.dataset.id, r.classList.contains("short")]));
    assert.deepEqual(byId, { y: false, g: true, w: false }, "unpinned, Doing's rule: only the answered grey one is short");
  });
}

test("both pages hand the strip's shape to the rows and leave the strip's own rows short and pinned", () => {
  assert.match(HTML.desktop, /const \{ cards: pool, shape \} = pinnedStrip\(state\);/);
  assert.match(HTML.desktop, /paintRows\(strip, pool, "pins", "pins\|" \+ selectedTask, shape, true, false\);/);
  assert.match(HTML.desktop, /const r = strip && !kid \? ticketRow\(b, ages, true\) : ticketRow\(b, ages, !!kid\?\.short, false\);/);
  assert.match(HTML.phone, /const \{ cards: pinned, shape \} = pinnedStrip\(state, pool\);/);
  assert.match(HTML.phone, /strip\.appendChild\(questionNode\(part\.row, r\.kid\)\);/);
  assert.equal(read("card-logic.js").split("'#tikpins .trow, #tiksheet .tikpane[").length - 1, 2, "the glide reads the strip's nested rows too: where they stood and where they stand");
});

test("each page's strip has the step-in's size, a ticket's height, as the sections have", () => {
  const rule = (html: string, head: string) => { const at = html.indexOf(head); assert.ok(at >= 0, head); return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " "); };
  assert.match(rule(HTML.desktop, "#tikpins.on{"), /--q-row:calc\(var\(--ch\)\*0\.072\)/);
  assert.match(rule(HTML.phone, "#tikpins.on{"), /--q-row:calc\(52 \* var\(--u\)\)/);
  assert.match(HTML.desktop, /\.tikpane\{[^}]*--q-row:calc\(var\(--ch\)\*0\.072\)/, "the Mac's section has the same");
  assert.match(HTML.phone, /\.tikpane\{[^}]*--q-row:calc\(52 \* var\(--u\)\)/, "and the phone's");
});

test("each page's strip takes back the open row's 1px rise when that row is a question card standing last", () => {
  // the open row rises 1px; the strip ends 1px sooner under it, so the air down to the list stays the same
  const rule = "#tikpins > :last-child > .trow.on, #tikpins > .trow.on:last-child{margin-bottom:-1px}";
  assert.ok(HTML.desktop.includes(rule), "the Mac's");
  assert.ok(HTML.phone.includes(rule), "the phone's");
});
