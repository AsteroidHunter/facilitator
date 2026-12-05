// A question card's row in the card list, without a browser: in Doing it stands in a .qkid
// holding the row, stepped in under the card it asks about, on the Mac's ticket list
// (index.html, paintTicketPane) and on the phone's (m.html, paintPhonePane). The real
// painters run over a small tree of fake nodes with card-logic.js's own questionRows and
// questionNode. The wrapper carries the card's data-id so the Mac's glide moves it with
// its row, the row keeps every class it had, and a row moving into a wrapper and out again
// leaves nothing duplicated or lost. Nothing here renders a pixel.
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
  // a compound class selector, like .trow.on, over the descendants
  querySelector(selector: string): Node | null {
    if (!/^(\.[\w-]+)+$/.test(selector)) throw new Error(`unsupported selector: ${selector}`);
    const classes = selector.slice(1).split(".");
    for (const c of this.children) {
      if (classes.every(name => c.classList.contains(name))) return c;
      const inside = c.querySelector(selector);
      if (inside) return inside;
    }
    return null;
  }
  scrollIntoView() {}
  // a glide (glideFrom) plays on the row's own animation
  animate(_frames: unknown, _options: unknown) { return { playState: "running" }; }
}
const h = (tag: string, className?: string, text?: string) => new Node(tag, className, text);
const noop = () => {};

const sandbox: TicketLogicSandbox = {
  document: { createElement: tag => new Node(tag), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: new Node("body") },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {}, getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { cardState, queueState, testReady, appendOmniRowArt, omniRowFace, questionRows, questionNode, shortAge, ticketTs, glideFrom } = sandbox;
// the animations of the rows that glide (card-logic.js): a row with one running is gliding
const rowGlides: WeakMap<object, { playState: string }> = vm.runInContext("rowGlides", sandbox);

// the painters write a row's time through clockText (card-logic.js), handed in by name like the rest. these
// rows hold ages and frames, which it writes as plain text; the clock is held in green-time-pages.test.cts
const CLOCK_TEXT = (el: { textContent: unknown }, text: string) => { el.textContent = text; };
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}

const SPIN = ["|", "/", "-", "\\"];
type Pool = Partial<BoardBox>[];
// the board's own painter over one section, which keeps the section between passes: a second
// pass over the same pane changes it in place, as the page does
function desktop() {
  const paint = new Function("Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode",
    "agentShown", "settledShown", "glideFrom", "rowGlides", `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
  )(Date, queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => "todo", "none", null, testReady,
    appendOmniRowArt, noop, noop, noop, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown, glideFrom, rowGlides);
  const pane = new Node("div");
  return { pane, paint: (pool: Pool, view = "todo") => paint(pane, pool, view) };
}
function phone() {
  const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
    "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
    "agentShown", "settledShown", `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
  )(queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, "none", testReady, appendOmniRowArt, omniRowFace,
    noop, noop, noop, noop, false, noop, () => false, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown);
  const pane = new Node("div");
  return { pane, paint: (pool: Pool, view = "todo") => paint(pane, pool, view, noop) };
}
const SURFACES = { "the Mac": desktop, "the phone": phone };

const NOW = Date.now() / 1000;
const card = (id: string, extra?: Partial<BoardBox>): Partial<BoardBox> => ({ id, title: "Card " + id, project: "lane", bg: false, writing: false, task: "",
  ball: "you", replies: 1, pending: 0, agentTs: NOW - 3600, state: "yours", ...extra });
const work = (id: string) => card(id, { ball: "me", state: "working", bg: true });
const asks = (id: string, to: string) => card(id, { asks: { to, ts: NOW - 60 } });
// a question card the reader has answered: the question stays on it, and it is grey, or green while the agent works
const answered = (id: string, to: string, state: "queued" | "working" = "queued") => card(id, { asks: { to, ts: NOW - 60 }, ball: "me", state, pending: 1 });
const plain = (id: string) => card(id);

// the pane's rows as drawn, in order: each child, a wrapper with the id of the row inside it
const shown = (pane: Node) => pane.children.map(c => c.classList.contains("qkid")
  ? `${c.className}[${c.dataset.id}>${c.children.map(r => r.dataset.id).join("+")}]`
  : c.dataset.id!);
// every id the tree holds a row for, which a duplicated or lost row would show in
const rowIds = (node: Node): string[] => node.children.flatMap(c => c.classList.contains("trow") ? [c.dataset.id!] : rowIds(c));

// a row's parts, found by class anywhere under it
const part = (node: Node, name: string): Node | null => node.classList.contains(name) ? node : node.children.map(c => part(c, name)).find(Boolean) || null;

for (const [where, make] of Object.entries(SURFACES)) {
  test(`${where}: an answered question card stays nested as a short row, with no agent name and no pin mark of a pinned row`, () => {
    const { pane, paint } = make();
    paint([work("w"), asks("q1", "w"), answered("q2", "w"), answered("q3", "w", "working")]);
    assert.deepEqual(shown(pane), ["w", "qkid[q1>q1]", "qkid[q2>q2]", "qkid qlast[q3>q3]"]);
    const [, k1, k2, k3] = pane.children;
    assert.ok(!k1.children[0].classList.contains("short"), "the one waiting on the reader is full size");
    assert.equal(part(k1.children[0], "teng"), null, "and names no agent: no ticket does");
    for (const [wrap, colour, short] of [[k2, "queuedc", true], [k3, "working", false]] as const) {
      const row = wrap.children[0];
      assert.equal(row.classList.contains("short"), short, short ? "answered and grey: a short row" : "green: a full row, as a green card is anywhere");
      assert.ok(row.classList.contains(colour), "it keeps the colour of its state");
      assert.ok(!row.classList.contains("pinned"), "it is not a pinned row");
      assert.equal(part(row, "teng"), null, "no agent name");
      assert.ok(part(row, "tage"), "the time stays");
    }
    assert.ok(!pane.children[0].classList.contains("short"), "the working card is a full row");
  });

  test(`${where}: a question turns short when the reader answers it and full size when it waits on the reader again`, () => {
    const { pane, paint } = make();
    paint([work("w"), asks("q1", "w")]);
    const row = pane.children[1].children[0];
    paint([work("w"), answered("q1", "w")]);
    assert.deepEqual(shown(pane), ["w", "qkid qlast[q1>q1]"], "still nested");
    assert.ok(pane.children[1].children[0].classList.contains("short"));
    assert.equal(part(pane.children[1].children[0], "teng"), null);
    if (where === "the phone") assert.equal(pane.children[1].children[0], row, "the phone changes the same row");
    paint([work("w"), asks("q1", "w")]);
    assert.ok(!pane.children[1].children[0].classList.contains("short"));
    assert.equal(part(pane.children[1].children[0], "teng"), null, "and no ticket names an agent");
    assert.deepEqual(rowIds(pane), ["w", "q1"]);
  });


  test(`${where}: Doing draws a question card's row in a .qkid with the card's id, and every row keeps its classes`, () => {
    const { pane, paint } = make();
    paint([work("w"), asks("q1", "w"), asks("q2", "w")]);
    assert.deepEqual(shown(pane), ["w", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    const [w, k1, k2] = pane.children;
    assert.ok(w.classList.contains("trow") && w.classList.contains("working"), "the working card's row is as it was");
    for (const wrap of [k1, k2]) {
      const row = wrap.children[0];
      assert.equal(wrap.dataset.id, row.dataset.id, "the wrapper carries the card's id");
      assert.ok(row.classList.contains("trow") && row.classList.contains("yours"), "the row keeps its classes");
      assert.equal(wrap.children.length, 1);
    }
    assert.deepEqual(rowIds(pane), ["w", "q1", "q2"]);
  });

  test(`${where}: only Doing steps a question card in; Docked, Deferred and Done draw the same cards plain`, () => {
    for (const view of ["docked", "deferred", "done"]) {
      const { pane, paint } = make();
      paint([work("w"), asks("q1", "w"), asks("q2", "w")], view);
      assert.deepEqual(shown(pane), ["w", "q1", "q2"], view);
    }
  });

  test(`${where}: a question card whose card is not in the section stands as an ordinary row`, () => {
    const { pane, paint } = make();
    paint([plain("a"), asks("q1", "gone")]);
    assert.deepEqual(shown(pane), ["a", "q1"]);
  });

  test(`${where}: a question answered redraws without the wrapper, and asked again redraws with it`, () => {
    const { pane, paint } = make();
    const first = [work("w"), asks("q1", "w"), asks("q2", "w")];
    paint(first);
    const sig = pane.dataset.sig;
    const q1 = pane.children[1].children[0];
    const answered = [work("w"), plain("q1"), asks("q2", "w")];
    paint(answered);
    if (where === "the Mac") assert.notEqual(pane.dataset.sig, sig, "the signature moves with the step-in");
    assert.deepEqual(shown(pane), ["w", "q1", "qkid qlast[q2>q2]"], "q1 is an ordinary row, q2 is the last under w");
    assert.deepEqual(rowIds(pane), ["w", "q1", "q2"], "nothing duplicated or lost");
    if (where === "the phone") assert.equal(pane.children[1], q1, "the phone keeps the very same row");
    paint(first);
    assert.deepEqual(shown(pane), ["w", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    assert.deepEqual(rowIds(pane), ["w", "q1", "q2"]);
  });

  test(`${where}: the last question follows the order, and a question that goes leaves the one before it last`, () => {
    const { pane, paint } = make();
    paint([work("w"), asks("q1", "w"), asks("q2", "w"), asks("q3", "w")]);
    assert.deepEqual(shown(pane), ["w", "qkid[q1>q1]", "qkid[q2>q2]", "qkid qlast[q3>q3]"]);
    paint([work("w"), asks("q1", "w"), asks("q2", "w")]);
    assert.deepEqual(shown(pane), ["w", "qkid[q1>q1]", "qkid qlast[q2>q2]"]);
    assert.deepEqual(rowIds(pane), ["w", "q1", "q2"]);
    paint([work("w"), asks("q1", "w"), plain("y")]);
    assert.deepEqual(shown(pane), ["w", "qkid qlast[q1>q1]", "y"]);
    assert.deepEqual(rowIds(pane), ["w", "q1", "y"]);
  });

  test(`${where}: the question card's group moves as the pool's order does, nothing duplicated or lost`, () => {
    const { pane, paint } = make();
    paint([plain("a"), work("w"), asks("q1", "w"), plain("b")]);
    assert.deepEqual(shown(pane), ["a", "w", "qkid qlast[q1>q1]", "b"]);
    paint([work("w"), asks("q1", "w"), plain("a"), plain("b")]);
    assert.deepEqual(shown(pane), ["w", "qkid qlast[q1>q1]", "a", "b"]);
    assert.deepEqual(rowIds(pane), ["w", "q1", "a", "b"]);
    paint([plain("a"), plain("b"), work("w"), plain("q1")]);
    assert.deepEqual(shown(pane), ["a", "b", "w", "q1"]);
    assert.deepEqual(rowIds(pane), ["a", "b", "w", "q1"]);
  });

  test(`${where}: a question card's own title and age change in place`, () => {
    const { pane, paint } = make();
    paint([work("w"), asks("q1", "w")]);
    paint([work("w"), { ...asks("q1", "w"), title: "A new title" }]);
    assert.deepEqual(shown(pane), ["w", "qkid qlast[q1>q1]"]);
    assert.deepEqual(rowIds(pane), ["w", "q1"]);
    const text = (n: Node): string => n._text + n.children.map(text).join("|");
    assert.match(text(pane.children[1]), /A new title/);
  });
}

test("the Mac: a redraw while the rows glide with the same shape rewrites each row inside its wrapper", () => {
  const { pane, paint } = desktop();
  paint([work("w"), asks("q1", "w"), asks("q2", "w")]);
  const nodes = [...pane.children], rows = pane.children.slice(1).map(c => c.children[0]);
  for (const node of pane.children) rowGlides.set(node, { playState: "running" });
  paint([work("w"), { ...asks("q1", "w"), title: "First, renamed" }, { ...asks("q2", "w"), ball: "me", state: "queued", pending: 1 }]);
  assert.ok(pane.children.every((c, i) => c === nodes[i]), "the nodes the glide is moving are kept");
  assert.ok(pane.children.slice(1).every((c, i) => c.children[0] === rows[i] && c.children.length === 1), "each wrapper still holds its row, once");
  const text = (n: Node): string => n._text + n.children.map(text).join("|");
  assert.match(text(pane.children[1]), /First, renamed/);
  assert.ok(rows[1].classList.contains("queuedc") && !rows[1].classList.contains("yours"), "the face is written anew");
});

test("the Mac: a redraw while the rows glide with another shape draws the rows fresh", () => {
  const { pane, paint } = desktop();
  paint([work("w"), asks("q1", "w"), asks("q2", "w")]);
  for (const node of pane.children) rowGlides.set(node, { playState: "running" });
  paint([work("w"), plain("q1"), asks("q2", "w")]);
  assert.deepEqual(shown(pane), ["w", "q1", "qkid qlast[q2>q2]"]);
  assert.deepEqual(rowIds(pane), ["w", "q1", "q2"]);
});

test("the Mac: every direct child of the section carries a data-id, which the glide reads", () => {
  const { pane, paint } = desktop();
  paint([work("w"), asks("q1", "w"), asks("q2", "w"), plain("y")]);
  assert.deepEqual(pane.children.map(c => c.dataset.id), ["w", "q1", "q2", "y"]);
  assert.equal(pane.querySelector(".trow.on"), null);
});

test("the phone: a row that goes into a wrapper and out again is the same row each time", () => {
  const { pane, paint } = phone();
  paint([work("w"), plain("q1")]);
  const row = pane.children[1];
  paint([work("w"), asks("q1", "w")]);
  assert.equal(pane.children[1].children[0], row);
  assert.equal(pane.children.length, 2);
  paint([work("w"), plain("q1")]);
  assert.equal(pane.children[1], row);
  assert.equal(pane.children.length, 2);
});
