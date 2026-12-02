// A settled card's row, and what a reply that landed settled does on the Mac, without a browser. Any
// card its agent has marked settled (its last reply leaves the reader nothing to do there) is a full row in its warm white
// in every section of the Mac's list (index.html, paintTicketPane) and of the phone's (m.html,
// paintPhonePane), and not only a question card stepped in under its card. It reads as a reply as new to
// the reader as any: the darker title (no .seen) until the reader opens the card, then the relaxed one. And the reply
// chime rings for it when a reply lands settled, as for any reply (chimeWatch, index.html). The real
// painters run over a small tree of fake nodes with card-logic.js's own functions; nothing here renders a
// pixel.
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
// the animations of the rows that glide (card-logic.js)
const rowGlides: WeakMap<object, { playState: string }> = vm.runInContext("rowGlides", sandbox);

const SPIN = ["|", "/", "-", "\\"];
const CLOCK_TEXT = (el: { textContent: unknown }, text: string) => { el.textContent = text; };
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}
type Pool = Partial<BoardBox>[];
// the two painters, each over a section of its own; read is what the person has opened (seenReplies)
function desktop(read: Record<string, number>) {
  const paint = new Function("Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode",
    "agentShown", "settledShown", "glideFrom", "rowGlides", `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
  )(Date, queueState, cardState, h, read, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => "todo", "none", null, testReady,
    appendOmniRowArt, noop, noop, noop, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown, glideFrom, rowGlides);
  const pane = new Node("div");
  return { pane, paint: (pool: Pool, view = "todo") => paint(pane, pool, view) };
}
function phone(read: Record<string, number>) {
  const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
    "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
    "agentShown", "settledShown", `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
  )(queueState, cardState, h, read, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, "none", testReady, appendOmniRowArt, omniRowFace,
    noop, noop, noop, noop, false, noop, () => false, questionRows, questionNode, sandbox.agentShown, sandbox.settledShown);
  const pane = new Node("div");
  return { pane, paint: (pool: Pool, view = "todo") => paint(pane, pool, view, noop) };
}
const SURFACES = { "the Mac": desktop, "the phone": phone };

const NOW = Date.now() / 1000;
const card = (id: string, extra?: Partial<BoardBox>): Partial<BoardBox> => ({ id, title: "Card " + id, project: "lane", bg: false, writing: false, task: "",
  ball: "you", replies: 1, pending: 0, agentTs: NOW - 3600, state: "yours", ...extra });
// a card its agent has settled, as the board reads it: grey, the ball with the agent, settled
const settledCard = (id: string, extra?: Partial<BoardBox>) => card(id, { state: "queued", ball: "me", settled: NOW - 30, ...extra });
const part = (node: Node, name: string): Node | null => node.classList.contains(name) ? node : node.children.map(c => part(c, name)).find(Boolean) || null;
const row = (pane: Node, id: string): Node => pane.children.find(c => (c.dataset.id) === id)!;

for (const [where, make] of Object.entries(SURFACES)) {
  test(`${where}: a settled card is a full row in its warm white, with no agent name, in Doing and in every other section`, () => {
    for (const view of ["todo", "docked", "deferred"]) {
      const { pane, paint } = make({});
      paint([settledCard("s"), card("y"), card("g", { state: "queued", ball: "me" })], view);
      const s = row(pane, "s");
      assert.ok(s.classList.contains("settled") && s.classList.contains("queuedc"), `${view}: settled, on the grey colour`);
      assert.ok(!s.classList.contains("short"), `${view}: a full ticket, as every ticket but a pinned or a nested one is`);
      assert.ok(!s.classList.contains("pinned"), `${view}: not a pinned row`);
      assert.equal(part(s, "teng"), null, `${view}: no agent name`);
      assert.ok(part(s, "tage"), `${view}: the time stays`);
      for (const other of ["y", "g"]) {
        assert.ok(!row(pane, other).classList.contains("short"), `${view}: ${other} is a full ticket`);
        assert.ok(!row(pane, other).classList.contains("settled"));
      }
    }
  });

  test(`${where}: a card turns white when it is settled, and yellow again when it is not, at one height all the while`, () => {
    const { pane, paint } = make({});
    paint([card("c")]);
    assert.ok(!row(pane, "c").classList.contains("short"));
    paint([settledCard("c")]);
    assert.ok(!row(pane, "c").classList.contains("short") && row(pane, "c").classList.contains("settled"));
    assert.equal(part(row(pane, "c"), "teng"), null);
    paint([card("c")]);
    assert.ok(!row(pane, "c").classList.contains("short") && !row(pane, "c").classList.contains("settled"));
    assert.equal(part(row(pane, "c"), "teng"), null, "no ticket names an agent");
  });

  test(`${where}: a settled reply is unread until the reader opens the card, as any reply is`, () => {
    const read: Record<string, number> = {};
    const { pane, paint } = make(read);
    paint([settledCard("s"), card("y")]);
    assert.ok(!row(pane, "s").classList.contains("seen"), "new to the reader: the darker title");
    assert.ok(!row(pane, "y").classList.contains("seen"));
    read.s = 1; read.y = 1;
    paint([settledCard("s"), card("y")]);
    assert.ok(row(pane, "s").classList.contains("seen"), "opened: the relaxed title");
    assert.ok(row(pane, "y").classList.contains("seen"), "and as for a yellow card");
    paint([settledCard("s", { replies: 2 }), card("y")]);
    assert.ok(!row(pane, "s").classList.contains("seen"), "a newer reply, settled too, is unread again");
  });

  test(`${where}: a settled question card stays nested and short, and a grey card with a mark left on it is not drawn white`, () => {
    const { pane, paint } = make({});
    paint([card("w", { state: "working", ball: "me", bg: true }), settledCard("q", { asks: { to: "w", ts: NOW - 60 } }),
      card("old", { state: "working", ball: "me", bg: true, settled: NOW - 5 })]);
    const wrap = pane.children[1];
    assert.ok(wrap.classList.contains("qkid"), "nested");
    assert.ok(wrap.children[0].classList.contains("short") && wrap.children[0].classList.contains("settled"));
    assert.ok(!row(pane, "old").classList.contains("settled"), "a green card shows no mark");
  });
}

// ---- the Mac's reply chime ----------------------------------------------------------------------------
function cut(text: string, from: string, to: string, what: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `${what} was not found`);
  return text.slice(a, b);
}
const SOUND = cut(read("card-logic.js"), "// ---- the sound a card's finished work asks for", "// ---- end of the sound a card's finished work asks for", "card-logic.js's sound section");
const CHIME = cut(HTML.desktop, "// ---- the reply chime", "// The caret installs this callback below", "the board's reply chime");

function chimeWindow() {
  let oscillators = 0;
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class Context {
    state = "running"; currentTime = 1; destination = {};
    resume() { return Promise.resolve(); }
    createGain() { return { gain: param(), connect() {} }; }
    createOscillator() { oscillators++; return { type: "", frequency: param(), connect() {}, start() {}, stop() {} }; }
  }
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.has(k) ? m.get(k)! : null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } }; };
  const speaker = { getAttribute: () => null, setAttribute() {}, dataset: {}, addEventListener() {} };
  const page = vm.createContext({
    document: { getElementById: (id: string) => id === "chimebtn" ? speaker : null, visibilityState: "hidden", hasFocus: () => false },
    window: { AudioContext: Context }, settingsStore: store(), localStorage: store(), addEventListener() {},
    Date: { now: () => 1_000_000 }, homeOpen: false, activeProject: "facilitator", DRAFT: "draft",
  });
  vm.runInContext(SOUND, page);
  vm.runInContext(CHIME + "\nthis.api = { chimeWatch };", page);
  const api = (page as unknown as { api: { chimeWatch(state: { now: number; boxes: object[] }): void } }).api;
  return { watch: (now: number, boxes: object[]) => api.chimeWatch({ now, boxes }), get oscillators() { return oscillators; } };
}

test("the Mac chimes for a reply that landed settled, as for any reply, and a settled card is not rung for twice", () => {
  const w = chimeWindow();
  const board = (turnTs: number) => [{ id: "m1", project: "facilitator", turnTs, settled: turnTs, state: "queued", ball: "me" }, { id: "m2", project: "facilitator", turnTs: 0 }];
  w.watch(100, board(90));
  assert.equal(w.oscillators, 0, "the first reading only sets the baseline");
  w.watch(110, board(109));
  assert.equal(w.oscillators, 2, "its turn time rose: the two notes of the chime");
  w.watch(111, board(109));
  assert.equal(w.oscillators, 2, "the same reply is not rung for again");
});
