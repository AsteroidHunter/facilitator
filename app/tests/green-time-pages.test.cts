// A green card's spinner gives way to the time since the card turned green, checked
// without a browser. A card shows the spinner for its first two minutes, then the time
// as a clock ("0:02", "0:47", "1:05") in the same slot, on the Mac board and the
// phone alike, both of which load the one card-logic.js, and in the card's own spinner
// and the ticket row's age, which read the same function and are written by the same
// one, so a ticket and its card's top can never show the time in two formats. The
// clock's colon is an element of its own that fades once a second (the sheet's .colon);
// the digits are text beside it. The board dates the green (greenTs,
// tests/test_green_time.py); a card the board gives no date keeps its spinner. The
// clock here is the test's own, and the page's real interval is run by hand, so the
// time is seen to move with no redraw and no reload. Nothing here renders a pixel.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HTML = { desktop: read("index.html"), phone: read("m.html") };

// ---- a clock of the test's own ----------------------------------------------------
const START = 1_800_000_000;   // seconds
const TIMELINE = 123_456;      // the document's animation timeline, in ms, at the moment of the test
let clock = START * 1000;
const FakeDate = new Proxy(Date, { get: (target, name) => name === "now" ? () => clock : (target as unknown as Record<string | symbol, unknown>)[name] });
const at: (seconds: number) => void = seconds => { clock = (START + seconds) * 1000; };

// ---- a small document -------------------------------------------------------------
const noop = () => {};
// a text node, and an element that keeps its children as the real document does: every child
// in nodes, the elements among them in children
class FakeText {
  declare data: string;
  declare parent: FakeElement | null;
  constructor(data: string) { this.data = data; this.parent = null; }
  get textContent() { return this.data; }
  get previousSibling(): FakeElement | FakeText | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at > 0 ? this.parent!.nodes[at - 1] : null; }
  get nextSibling(): FakeElement | FakeText | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at < 0 ? null : this.parent!.nodes[at + 1] || null; }
}
interface FakeClassList {
  add(...names: string[]): void;
  remove(...names: string[]): void;
  contains(name: string): boolean;
  toggle(name: string, force?: boolean): boolean;
}
class FakeElement {
  declare className: string;
  declare dataset: Record<string, string>;
  declare style: Record<string, string>;
  declare children: FakeElement[];
  declare nodes: (FakeElement | FakeText)[];
  declare parentElement: FakeElement | null;
  declare parent: FakeElement | null;
  declare scrollTop: number;
  declare classList: FakeClassList;
  declare closest: (selector: string) => unknown;
  declare fades: { startTime: number | null }[];
  declare listeners: Record<string, (() => void)[]>;
  declare inPage: boolean;
  constructor(_tag: string, className = "", text = "") {
    this.className = className || ""; this.dataset = {}; this.style = {}; this.children = []; this.nodes = []; this.fades = [{ startTime: null }];
    this.listeners = {}; this.inPage = false;
    this.parentElement = null; this.parent = null; this.scrollTop = 0; this.closest = () => null;
    if (text !== "") this.textContent = text;
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      add: (...n) => { this.className = [...new Set([...names(), ...n])].join(" "); },
      remove: (...n) => { this.className = names().filter(x => !n.includes(x)).join(" "); },
      contains: n => names().includes(n),
      toggle: (n, force) => {
        const want = force === undefined ? !names().includes(n) : !!force;
        this.className = (want ? [...new Set([...names(), n])] : names().filter(x => x !== n)).join(" ");
        return want;
      },
    };
  }
  get textContent(): string { return this.nodes.map(n => n.textContent).join(""); }
  set textContent(v: unknown) {
    for (const n of this.nodes) n.parent = null;
    this.nodes = []; this.children = [];
    const text = String(v ?? "");
    if (text !== "") this.appendChild(new FakeText(text));
  }
  get childNodes() { return this.nodes; }
  // in the page: its top is the page's own (PAGE below), as isConnected is in the document
  get isConnected(): boolean { let top: FakeElement = this; while (top.parent) top = top.parent; return top.inPage; }
  // the colon's one fade, which the document gives only while the colon is in the page: a colon made
  // in a row that is not yet in the list has none
  getAnimations() { return this.className === "colon" && this.isConnected ? this.fades : []; }
  // what the document does when the colon's fade starts, as when its card is opened
  dispatch(type: string) { for (const fn of this.listeners[type] || []) fn(); }
  get firstChild() { return this.nodes[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get previousSibling(): FakeElement | FakeText | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at > 0 ? this.parent!.nodes[at - 1] : null; }
  get nextSibling(): FakeElement | FakeText | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at < 0 ? null : this.parent!.nodes[at + 1] || null; }
  appendChild<T extends FakeElement | FakeText>(child: T): T {
    child.parent = this;
    this.nodes.push(child);
    if (child instanceof FakeElement) { child.parentElement = this; this.children.push(child); }
    return child;
  }
  get nextElementSibling(): FakeElement | null {
    const place = this.parentElement ? this.parentElement.children.indexOf(this) : -1;
    return place < 0 ? null : this.parentElement!.children[place + 1] || null;
  }
  insertBefore(child: FakeElement, ref: FakeElement | null) {
    child.parentElement = this; child.parent = this;
    const place = ref ? this.children.indexOf(ref) : -1;
    if (place < 0) { this.children.push(child); this.nodes.push(child); }
    else { this.children.splice(place, 0, child); this.nodes.splice(this.nodes.indexOf(ref!), 0, child); }
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement.nodes.splice(this.parentElement.nodes.indexOf(this), 1);
    this.parentElement = null; this.parent = null;
  }
  setAttribute() {}
  addEventListener(type: string, fn: () => void) { (this.listeners[type] ||= []).push(fn); }
  get offsetHeight() { return 64; }
  getBoundingClientRect() { return { left: 0, right: 300, width: 300, top: 0, bottom: 64, height: 64 }; }
  querySelector(selector: string) {
    if (selector !== ".trow.on") throw new Error(`unsupported selector: ${selector}`);
    return this.children.find(c => c.classList.contains("trow") && c.classList.contains("on")) || null;
  }
  scrollIntoView() {}
}
const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);
// the page itself, for the colons that are in it
const PAGE_ROOT = h("body");
PAGE_ROOT.inPage = true;
// the next frame's callbacks (requestAnimationFrame), run when the test says the frame comes
const frames: (() => void)[] = [];
const frame = () => { for (const fn of frames.splice(0)) fn(); };
// a ticket row that works: its id and its age slot
function row(id: string) {
  const age = h("span", "tage");
  return { dataset: { id }, age, querySelector: (sel: string) => sel === ".tage" ? age : null };
}
// a card's own spinner, standing in the card box-<id>
function spinner(id: string) {
  const spin = h("span", "cardspin on");
  spin.closest = (sel: string) => sel === "article.box" ? { id: "box-" + id } : null;
  return spin;
}

let rows: ReturnType<typeof row>[] = [];
let cards: ReturnType<typeof spinner>[] = [];
let ticker: (() => void) | null = null;
// the card's fade out and in waits on a timer of its own; the test runs the ones that are due
const timers: (() => void)[] = [];
const settle = () => { while (timers.length) timers.shift()!(); };
const sandbox: TicketLogicSandbox = {
  document: {
    createElement: (tag: string) => h(tag), createTextNode: (text: string) => new FakeText(text),
    getElementById: () => null, addEventListener: noop, body: {}, timeline: { currentTime: TIMELINE },
    querySelector: (sel: string) => (sel.includes(".trow.working") ? rows[0] : null) || (sel.includes(".cardspin.on") ? cards[0] : null) || null,
    querySelectorAll: (sel: string) => sel.includes(".trow.working") ? rows : sel.includes(".cardspin.on") ? cards : [],
  },
  setInterval: (fn: () => void) => { ticker = fn; return 1; },
  clearInterval: () => { ticker = null; },
  setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; }, clearTimeout: noop,
  requestAnimationFrame: (fn: () => void) => { frames.push(fn); return frames.length; }, console,
  localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
  getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
  Date: FakeDate,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { greenClock, clockText, spinGlyph, spinStamp, syncSpinner, setCardSpinner, cardSpinning,
        queueState, cardState, testReady, appendOmniRowArt, shortAge, ticketTs } = sandbox;
// the script's own constants are not properties of its global, so they are read inside it
const FRAMES: string[] = vm.runInContext("SPIN_FRAMES", sandbox);
const GREEN_SPIN_SECS: number = vm.runInContext("GREEN_SPIN_SECS", sandbox);

const MIN = 60;
const isFrame: (text: string) => boolean = text => FRAMES.includes(text);

// ---- the format -------------------------------------------------------------------
test("the spinner has the slot for the first two minutes", () => {
  assert.equal(GREEN_SPIN_SECS, 120);
  assert.equal(greenClock(START, START), "");
  assert.equal(greenClock(START, START + 1), "");
  assert.equal(greenClock(START, START + 119), "");
  assert.equal(greenClock(START, START + 119.9), "");
  assert.equal(greenClock(START, START + 120), "0:02");
});

test("the time is a clock, hours then two-digit minutes, on the ticket and the card alike", () => {
  const shown = (seconds: number) => greenClock(START, START + seconds);
  assert.equal(shown(119), "");
  assert.equal(shown(120), "0:02");
  assert.equal(shown(179), "0:02");
  assert.equal(shown(180), "0:03");
  assert.equal(shown(9 * MIN + 59), "0:09");
  assert.equal(shown(10 * MIN), "0:10");
  assert.equal(shown(47 * MIN), "0:47");
  assert.equal(shown(47 * MIN + 59), "0:47");
  assert.equal(shown(59 * MIN + 59), "0:59");
  assert.equal(shown(60 * MIN), "1:00");
  assert.equal(shown(65 * MIN), "1:05");
  assert.equal(shown(65 * MIN + 59), "1:05");
  assert.equal(shown(119 * MIN), "1:59");
  assert.equal(shown(120 * MIN), "2:00");
  assert.equal(shown(12 * 60 * MIN + 30 * MIN), "12:30");
  assert.equal(shown(25 * 60 * MIN + 10 * MIN), "25:10", "hours run on past 24");
  assert.equal(shown(26 * 60 * MIN + 3 * MIN), "26:03");
  // the old words are gone: one function, one format
  assert.equal(sandbox.greenTime, undefined, "no second format is kept for the ticket");
});

test("a card with no date, or one in the future, shows no time", () => {
  assert.equal(greenClock(undefined, START + 3600), "");
  assert.equal(greenClock(0, START + 3600), "");
  assert.equal(greenClock(NaN, START + 3600), "");
  assert.equal(greenClock(START + 500, START), "");
});

// ---- the switch -------------------------------------------------------------------
test("spinGlyph shows a frame until the card has been green two minutes, then the time", () => {
  const b = { id: "s1", ts: START - 5000, greenTs: START };
  at(0); assert.ok(isFrame(spinGlyph("s1", b)));
  at(60); assert.ok(isFrame(spinGlyph("s1", b)));
  at(119); assert.ok(isFrame(spinGlyph("s1", b)));
  at(120); assert.equal(spinGlyph("s1", b), "0:02");
  at(47 * MIN); assert.equal(spinGlyph("s1", b), "0:47");
  at(65 * MIN); assert.equal(spinGlyph("s1"), "1:05", "the timer asks with the id alone and reads the date it was last given");
});

test("a card the board gave no date keeps its spinner however long it has worked", () => {
  at(3 * 3600);
  assert.ok(isFrame(spinGlyph("s2", { id: "s2", ts: START })));                   // an older board sends no greenTs
  assert.ok(isFrame(spinGlyph("s3", { id: "s3", ts: START, greenTs: 0 })));       // the board says it is not dated
});

test("a card that drops out of green and turns green again is counted from the new date", () => {
  at(10 * MIN);
  assert.equal(spinGlyph("s4", { id: "s4", ts: START, greenTs: START }), "0:10");
  // the board dates it 0 while it is not green
  assert.ok(isFrame(spinGlyph("s4", { id: "s4", ts: START, greenTs: 0 })));
  // it turns green again at the ten minute mark, and the reading carries the new date
  assert.ok(isFrame(spinGlyph("s4", { id: "s4", ts: START, greenTs: START + 10 * MIN })));
  at(10 * MIN + 100); assert.ok(isFrame(spinGlyph("s4")), "100 seconds after the new date is still the spinner");
  at(12 * MIN + 30);  assert.equal(spinGlyph("s4"), "0:02", "counted from the new date, not the old one");
});

// the board moves greenTs back by the time the card worked before, so a card that has just turned green
// again shows its total at once; a held card (greenStop, set while only a dropped network keeps it green)
// shows its total standing still
test("a greenTs moved back by an earlier total shows the clock on the first frame of a card that has just turned green again", () => {
  at(0);
  const again = { id: "s5", ts: START, greenTs: START - 30 * MIN, state: "working", bg: true };
  assert.equal(spinGlyph("s5", again), "0:30", "the ticket shows the total at once, not the spinner");
  const spin = spinner("s5");
  spin.classList.toggle("on", false);
  cardSpinning(again);
  setCardSpinner(spin, true);
  assert.equal(spin.dataset.f, "0:30", "and so does the card's top");
  assert.ok(spin.classList.contains("timed"));
  // a card that has worked a minute in all is under the spinner's two minutes still
  assert.ok(isFrame(spinGlyph("s5b", { id: "s5b", ts: START, greenTs: START - 60 })));
});

test("a reading with greenStop holds the clock while time passes, and the next reading without it counts again", () => {
  at(0);
  const held = { id: "s6", ts: START, greenTs: START - 10 * MIN, greenStop: START };
  assert.equal(spinGlyph("s6", held), "0:10");
  at(30 * MIN);
  assert.equal(spinGlyph("s6"), "0:10", "the timer asks with the id alone and reads the held moment it was last given");
  // carried on at the 30 minute mark: the reading has no greenStop and its start is moved back by the 10 minutes
  assert.equal(spinGlyph("s6", { id: "s6", ts: START, greenTs: START + 20 * MIN }), "0:10");
  at(35 * MIN);
  assert.equal(spinGlyph("s6"), "0:15", "it counts again from the total");
  // held under two minutes in all: the spinner has the slot still
  assert.ok(isFrame(spinGlyph("s7", { id: "s7", ts: START, greenTs: START + 35 * MIN - 60, greenStop: START + 35 * MIN })));
  // held again, and then the board says the card is not green: the hold goes with its date
  spinGlyph("s6", { id: "s6", ts: START, greenTs: START + 35 * MIN - 600, greenStop: START + 35 * MIN });
  at(50 * MIN);
  assert.equal(spinGlyph("s6"), "0:10");
  spinGlyph("s6", { id: "s6", ts: START, greenTs: 0 });
  assert.ok(isFrame(spinGlyph("s6")), "a card that is not green keeps no hold");
});

test("the interval keeps a held row and the card's top standing still, and moves them on once the hold ends", () => {
  rows = [row("t2")]; cards = [spinner("t2")];
  at(0);
  const held = { id: "t2", ts: START - 7200, greenTs: START - 10 * MIN, greenStop: START, state: "working", bg: true } as Partial<BoardBox>;
  spinGlyph("t2", held);
  syncSpinner();
  const tick = (seconds: number) => { at(seconds); ticker!(); };
  tick(30 * MIN);
  assert.equal(rows[0].age.textContent, "0:10");
  settle();
  assert.equal(cards[0].dataset.f, "0:10");
  tick(90 * MIN);
  assert.equal(rows[0].age.textContent, "0:10", "an hour on, the held row still reads the total");
  // carried on at the 90 minute mark
  spinGlyph("t2", { id: "t2", ts: START - 7200, greenTs: START + 80 * MIN, state: "working", bg: true } as Partial<BoardBox>);
  tick(95 * MIN);
  assert.equal(rows[0].age.textContent, "0:15");
  rows = []; cards = [];
  syncSpinner();
  assert.equal(ticker, null);
});

// ---- the rows of both pages, drawn by their own painters -----------------------------
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}
// each page's painter, handed one pool, answers with the rows it drew. the spinner is
// the page's real one, on the test's clock
const PAINT: Record<"desktop" | "phone", (pool: Partial<BoardBox>[]) => FakeElement[]> = {
  desktop: pool => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
      "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown", "settledShown",
      `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, () => "todo", "none", null, testReady,
      appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    const pane = new FakeElement("div");
    paint(pane, pool, "todo", { agents: {} }, "lane");
    return pane.children;
  },
  phone: pool => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
      "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
      "agentShown", "settledShown",
      `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, "none", testReady, appendOmniRowArt, noop,
      noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    const pane = new FakeElement("div");
    paint(pane, pool, "todo", { agents: {} }, noop);
    return pane.children;
  },
};
const find = (node: FakeElement, cls: string): FakeElement | null => {
  if (node.className.split(/\s+/).includes(cls)) return node;
  for (const child of node.children) { const hit = find(child, cls); if (hit) return hit; }
  return null;
};
const age = (where: keyof typeof PAINT, b: Partial<BoardBox>) =>
  String(find(PAINT[where]([b]).find(r => r.dataset.id === b.id)!, "tage")!.textContent);
// a card the agent is working on, the way the board reads it
const working: (id: string, extra: Partial<BoardBox>) => Partial<BoardBox> = (id, extra) => ({
  id, title: "A card", project: "lane", bg: true, writing: false, task: "", ball: "me", replies: 1, agentTs: START - 3600,
  ts: START - 3600, pending: 0, pendingStamps: [], state: "working", ...extra });

for (const where of ["desktop", "phone"] as const) {
  test(`${where}: a working row shows the spinner for two minutes and then the clock`, () => {
    at(0);
    assert.ok(isFrame(age(where, working("r1", { greenTs: START - 30 }))), "30 seconds green");
    assert.ok(isFrame(age(where, working("r2", { greenTs: START - 119 }))), "119 seconds green");
    assert.equal(age(where, working("r3", { greenTs: START - 120 })), "0:02");
    assert.equal(age(where, working("r4", { greenTs: START - 47 * MIN - 20 })), "0:47");
    assert.equal(age(where, working("r5", { greenTs: START - 65 * MIN - 20 })), "1:05");
  });

  test(`${where}: a working row with no date keeps its spinner, and a done card's age is untouched`, () => {
    at(0);
    assert.ok(isFrame(age(where, working("r6", {}))));
    assert.ok(isFrame(age(where, working("r7", { greenTs: 0 }))));
    const done = { id: "r8", title: "Done card", project: "lane", done: true, state: "done", ball: "you", replies: 1,
                   agentTs: START - 3 * 3600, pending: 0, pendingStamps: [], greenTs: 0 } as Partial<BoardBox>;
    assert.equal(age(where, done), "3h");
  });

  test(`${where}: a held row shows the total standing still, and a row that turned green again shows its total at once`, () => {
    at(40 * MIN);
    assert.equal(age(where, working("r10", { greenTs: START - 10 * MIN, greenStop: START })), "0:10");
    assert.equal(age(where, working("r11", { greenTs: START + 40 * MIN - 30 * MIN })), "0:30");
  });

  test(`${where}: a card put away while it works is still timed`, () => {
    at(0);
    // done and green: the pages recompute its work from the flags
    const doneGreen = working("r9", { done: true, state: "done", bg: true, greenTs: START - 12 * MIN });
    assert.equal(age(where, doneGreen), "0:12");
  });
}

// the colon of a drawn clock: the element that fades, if the slot holds a clock
const colonOf = (slot: FakeElement) => slot.children.find(c => c.className === "colon") || null;

for (const where of ["desktop", "phone"] as const) {
  test(`${where}: a ticket shows the very clock the card's top shows, its colon an element of its own`, () => {
    at(0);
    for (const [id, seconds, clock] of [["k1", 47 * MIN + 20, "0:47"], ["k2", 65 * MIN + 20, "1:05"], ["k3", 12 * 60 * MIN + 30 * MIN, "12:30"]] as const) {
      const box = working(id, { greenTs: START - seconds });
      const slot = find(PAINT[where]([box]).find(r => r.dataset.id === id)!, "tage")!;
      assert.equal(slot.textContent, clock);
      assert.equal(slot.textContent, spinGlyph(id, box), "the card's top reads the same function");
      const colon = colonOf(slot);
      assert.ok(colon, "the colon is an element of its own");
      assert.equal(colon!.textContent, ":");
      assert.equal(colon!.previousSibling!.textContent + colon!.nextSibling!.textContent, clock.replace(":", ""), "the digits stand beside it");
      assert.equal(slot.childNodes.length, 3);
    }
  });

  test(`${where}: a ticket's other times stay as they were: the last touch, with no colon`, () => {
    at(0);
    const idle = (id: string, secondsAgo: number) => ({ id, title: "A card", project: "lane", ball: "you", replies: 1,
      agentTs: START - secondsAgo, ts: START - secondsAgo, pending: 0, pendingStamps: [], state: "yours", greenTs: 0 } as Partial<BoardBox>);
    for (const [id, secondsAgo, shown] of [["i1", 30, "now"], ["i2", 12 * MIN, "12m"], ["i3", 3600, "1h"], ["i4", 5 * 3600, "5h"], ["i5", 3 * 86400, "3d"]] as const) {
      const slot = find(PAINT[where]([idle(id, secondsAgo)]).find(r => r.dataset.id === id)!, "tage")!;
      assert.equal(slot.textContent, shown);
      assert.equal(slot.children.length, 0, "an age is plain text");
    }
  });
}

// ---- the colon and the writer of a clock -------------------------------------------------
test("a clock is written as hours, a colon of its own and minutes; a frame or an age is plain text", () => {
  at(0);
  // in the page and shown, as the card's top is
  const slot = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(slot, "0:47");
  assert.equal(slot.textContent, "0:47");
  assert.deepEqual(slot.childNodes.map(n => n.textContent), ["0", ":", "47"]);
  const colon = colonOf(slot)!;
  assert.ok(colon);
  // every colon's fade is set to the turn of the second, so all of them blink together: the fade
  // stands the number of ms into its second that the clock stands into its own
  assert.equal(colon.getAnimations()[0].startTime, TIMELINE, "made on the turn of a second");
  at(0.25);
  const late = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(late, "1:05");
  assert.equal(colonOf(late)!.getAnimations()[0].startTime, TIMELINE - 250, "made a quarter of a second in");
  // a minute turns: the digits change in their nodes, the colon is the same element and its fade goes on
  clockText(slot, "0:48");
  assert.equal(slot.textContent, "0:48");
  assert.equal(colonOf(slot), colon, "the colon is not drawn again");
  clockText(slot, "1:00");
  assert.equal(slot.textContent, "1:00");
  assert.equal(colonOf(slot), colon);
  clockText(slot, "12:00");
  assert.equal(slot.textContent, "12:00");
  assert.equal(colonOf(slot), colon);
  // the card is no longer working: a frame, or an age, and no element is left
  clockText(slot, "/");
  assert.equal(slot.textContent, "/");
  assert.equal(slot.children.length, 0);
  assert.equal(slot.childNodes.length, 1);
  clockText(slot, "3d");
  assert.equal(slot.textContent, "3d");
  clockText(slot, "3d");
  assert.equal(slot.childNodes.length, 1, "the same age written again changes nothing");
  // and back to a clock: a new colon, set to the turn of the second too
  at(0.5);
  clockText(slot, "2:07");
  assert.equal(slot.textContent, "2:07");
  assert.notEqual(colonOf(slot), colon);
  assert.equal(colonOf(slot)!.getAnimations()[0].startTime, TIMELINE - 500);
});

test("a colon made before its row is in the page is set on the next frame, and one shown later as its fade starts", () => {
  // a ticket row is built whole and then put in the list, so its colon has no fade when it is made
  at(0.4);
  const slot = h("span", "tage");
  clockText(slot, "0:47");
  const colon = colonOf(slot)!;
  assert.equal(colon.fades[0].startTime, null, "out of the page there is no fade to set");
  PAGE_ROOT.appendChild(slot);
  frame();
  assert.equal(colon.getAnimations()[0].startTime, TIMELINE - 400, "set on the next frame, before it is painted");
  // a card opened later, or a list shown later: the colon's fade starts afresh only then, and is set as it starts
  colon.fades[0].startTime = null;
  at(0.7);
  colon.dispatch("animationstart");
  assert.equal(colon.getAnimations()[0].startTime, TIMELINE - 700, "set to the turn of the second as the fade starts");
  // a colon made in the page and shown is set at once, and again, the same, as its fade starts
  at(1.1);
  const shown = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(shown, "1:05");
  assert.equal(colonOf(shown)!.getAnimations()[0].startTime, TIMELINE - 100);
  colonOf(shown)!.dispatch("animationstart");
  assert.equal(colonOf(shown)!.getAnimations()[0].startTime, TIMELINE - 100);
});

// ---- the card's own spinner and the page's interval -----------------------------------
test("the card's spinner takes the clock as its own children and class, and gives it back to the frame", () => {
  const spin = spinner("c1");
  spin.classList.toggle("on", false);
  at(0);
  cardSpinning({ id: "c1", ts: START, greenTs: START - 5 * MIN, state: "working", bg: true });
  setCardSpinner(spin, true);
  assert.equal(spin.dataset.f, "0:05");
  assert.ok(spin.classList.contains("timed"));
  assert.equal(spin.textContent, "0:05", "the clock stands in the spinner as its own text");
  assert.ok(colonOf(spin), "its colon is an element of its own, as the ticket's is");
  // a fresh reading dates it again: the clock fades out, and the spinner is the frame, in no timed class
  cardSpinning({ id: "c1", ts: START, greenTs: START - 10, state: "working", bg: true });
  spinStamp([], [spin]);
  assert.equal(spin.dataset.f, "0:05", "it keeps the clock while it fades out");
  assert.ok(spin.classList.contains("swapping"));
  settle();
  assert.ok(isFrame(spin.dataset.f));
  assert.ok(!spin.classList.contains("timed"));
  assert.ok(!spin.classList.contains("swapping"));
  assert.equal(spin.childNodes.length, 0, "the frame is drawn by the sheet from data-f, and no clock is left in it");
});

test("the interval moves a row and a card from the spinner to the time and on, with no redraw", () => {
  rows = [row("t1")]; cards = [spinner("t1")];
  at(0);
  const green = { id: "t1", ts: START - 7200, greenTs: START - 100, state: "working", bg: true } as Partial<BoardBox>;
  spinGlyph("t1", green);   // the page's draw hands the card's reading over
  syncSpinner();
  assert.ok(ticker, "a green row starts the page's interval");
  assert.ok(isFrame(rows[0].age.textContent), "100 seconds in: the spinner");
  assert.ok(isFrame(cards[0].dataset.f));
  assert.equal(rows[0].age.children.length, 0);
  assert.ok(!cards[0].classList.contains("timed"));

  // the interval runs by itself, every 180 ms; here it is run by hand as the clock moves
  const tick = (seconds: number) => { at(seconds); ticker!(); };
  tick(10);   // 110 s
  assert.ok(isFrame(rows[0].age.textContent));
  tick(19);   // 119 s
  assert.ok(isFrame(rows[0].age.textContent));
  tick(20);   // 120 s: the slot turns to the time
  assert.equal(rows[0].age.textContent, "0:02");
  const rowColon = colonOf(rows[0].age);
  assert.ok(rowColon, "the ticket's colon is there");
  assert.ok(isFrame(cards[0].dataset.f), "the card's spinner fades out before it takes the clock");
  assert.ok(cards[0].classList.contains("swapping"));
  settle();
  assert.equal(cards[0].dataset.f, "0:02");
  assert.equal(cards[0].textContent, "0:02");
  assert.ok(cards[0].classList.contains("timed"));
  assert.ok(!cards[0].classList.contains("swapping"));
  const cardColon = colonOf(cards[0]);
  tick(79);   // 179 s
  assert.equal(rows[0].age.textContent, "0:02");
  tick(80);   // 180 s: a minute on, still no redraw
  assert.equal(rows[0].age.textContent, "0:03");
  assert.equal(cards[0].dataset.f, "0:03", "a minute on, a clock to a clock: written straight away, no fade");
  assert.equal(cards[0].textContent, "0:03");
  assert.ok(!cards[0].classList.contains("swapping"));
  assert.equal(colonOf(rows[0].age), rowColon, "a minute on, the ticket's colon is not drawn again, so its fade goes on");
  assert.equal(colonOf(cards[0]), cardColon, "nor the card's");
  tick(100 * MIN);
  assert.equal(rows[0].age.textContent, "1:41");
  assert.equal(cards[0].dataset.f, "1:41");
  assert.equal(cards[0].textContent, "1:41");
  assert.equal(rows[0].age.textContent, cards[0].textContent, "the ticket and its card's top read alike");

  // the board says it is no longer green: nothing is left to count, and the interval stops
  rows = []; cards = [];
  syncSpinner();
  assert.equal(ticker, null);
});

test("a row the page does not draw again counts from the date the board gives now", () => {
  // the page keeps its reading in lastState, a name of its own script that card-logic.js reads
  vm.runInContext("var lastState = null", sandbox);
  rows = [row("u1")]; cards = [];
  at(0);
  // drawn while the card counted from half an hour ago
  const before = working("u1", { greenTs: START - 30 * MIN });
  spinGlyph("u1", before);
  syncSpinner();
  assert.equal(rows[0].age.textContent, "0:30");
  // the card went out of green and back between two readings (a restart ends a claim and the
  // lane claims the card again), and nothing the row is drawn from changed, so it is not drawn
  // again: the next draw still reads the new date
  sandbox.lastState = { boxes: [working("u1", { greenTs: START - 5 * MIN })] };
  syncSpinner();
  assert.equal(rows[0].age.textContent, "0:05");
  sandbox.lastState = null;
  rows = [];
  syncSpinner();
  assert.equal(ticker, null);
});

// ---- both pages share it ---------------------------------------------------------------
test("the Mac board and the phone both draw it from the shared files", () => {
  for (const [name, html] of Object.entries(HTML)) {
    assert.match(html, /<script src="\/card-logic\.js"><\/script>/, `${name} loads card-logic.js`);
    assert.match(html, /<link rel="stylesheet" href="\/card-tokens\.css">/, `${name} loads card-tokens.css`);
  }
  // both hand the card's own reading to the spinner, which is where its date is read
  assert.match(functionSource(HTML.desktop, "paintTicketPane", "renderCarousel"), /spinGlyph\(b\.id, b\)/);
  assert.match(functionSource(HTML.phone, "paintPhonePane", "renderTickets"), /spinGlyph\(b\.id, b\)/);
  // and both write the slot with the one writer of a clock, the card's own spinner too, so no
  // ticket can show the time in a form of its own
  assert.match(functionSource(HTML.desktop, "paintTicketPane", "renderCarousel"), /clockText\(ageSpan, busy \? spinGlyph\(b\.id, b\) : ageText\)/);
  assert.match(functionSource(HTML.phone, "paintPhonePane", "renderTickets"), /clockText\(ageEl, age\)/);
  assert.match(functionSource(HTML.phone, "paintPhonePane", "renderTickets"), /clockText\(part\.age, age\)/);
  const logic = read("card-logic.js");
  assert.match(functionSource(logic, "spinStamp", "cardPaint"), /clockText\(age, spinGlyph\(r\.dataset\.id\)\)/);
  assert.match(functionSource(logic, "cardPaint", "cardFace"), /clockText\(spin, text\)/);
  assert.doesNotMatch(logic, /greenTime|cardGlyph/, "there is one clock, and one function that reads it");
  assert.doesNotMatch(logic, /"h "|min \+ "m"/, "the old words are gone");
  // the time is wider than the frame's square, so its own rule gives it its width
  assert.match(read("card-tokens.css"), /\.cardspin\.timed::before\{display:none\}/);
});

// ---- the time in the card's top bar ------------------------------------------------------
// the clock stands in the sun's seat in Doing and on its own section's off chip elsewhere. the bar
// is checked in a browser against the pictures (every section, the Mac and the phone,
// card-clock-fit-browser.test.cts reads the drawn heights, gaps and middles); what is held here
// is the sheet's own rules, which the pictures depend on: a clock is seated in its cell by its
// own four rules and by nothing else, every rule that hides a chip's mark hides it under a clock
// too, and the clock reads the app's green whole, over the off seat
const SHEET = read("card-tokens.css");
// the sheet's rules, as [selector, declarations]; the sheet has no nested blocks in this part
const rules: [string, string][] = [...SHEET.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => [m[1].trim().replace(/\s+/g, " "), m[2].trim()]);
const rule = (selector: string) => {
  const found = rules.filter(([sel]) => sel === selector);
  assert.equal(found.length, 1, `${selector} is one rule in card-tokens.css`);
  return found[0][1];
};

test("a timed spinner stands in the frame's cell, takes its own section's seat, and is placed there by its drawn edges", () => {
  assert.equal(rule(".topbar > .cardspin"), "grid-area:sun; align-self:center; justify-self:start; width:var(--bar-sq); margin:var(--m-sun)");
  assert.equal(rules.filter(([sel, body]) => /\.cardspin\.timed/.test(sel) && /grid-area|place-self/.test(body)).length, 0,
    "no rule gives a timed spinner another cell");
  // the frame's centring is the one rule that leaves a clock out; the clock is not on a grid of its own
  assert.deepEqual(rules.filter(([sel]) => /:not\(\.timed\)/.test(sel)).map(([sel]) => sel), [".topbar > .cardspin:not(.timed)"],
    "no seat or fade rule leaves a time out");
  // the clock is placed by its drawn edges, one rule for the sun's seat and the three others: it stands one
  // gap from the mark on each side, the room its first and its last digit leave taken out of its margins
  const placing = rules.filter(([sel]) => /^\.topbar > \.cardspin\.timed, /.test(sel));
  assert.equal(placing.length, 1, "the clock is placed by one rule");
  const [, body] = placing[0];
  assert.match(body, /justify-self:start/);
  assert.match(body, /translate:0 var\(--clock-lift\)/, "the digits are lowered to the middle of the marks");
  assert.match(body, /margin:0 calc\(var\(--gap-ink\) \/ 2 - var\(--clock-rsb\)\) 0 calc\(var\(--gap-ink\) \/ 2 - var\(--clock-lsb\)\)/, "the clock's two margins are half a gap each, less its digits' side room");
  assert.match(placing[0][0], /\.dockbtn\[aria-disabled="true"\]\), :has\(> \.arcbtn\[aria-disabled="true"\]\), :has\(> \.xbtn\[aria-disabled="true"\]\)\) > \.cardspin\.timed$/, "it holds in the three other sections too");
  // a clock that is not on, fading out or not yet faded in, is out of the row but stands where it stands when on
  assert.equal(rule(".topbar > .cardspin.timed:not(.on)"), "position:absolute", "a clock fading out leaves its place");
  // the seat's column is as wide as the widest thing in it (auto), so the clock takes room from the history control
  // and the marks beside it keep their one gap; there is no wider-column rule and no shifted sun any more
  assert.equal(rules.filter(([sel, b]) => /\.cardspin\.(on\.)?timed/.test(sel) && /grid-template-columns/.test(b)).length, 0);
  assert.equal(rules.filter(([sel, b]) => /> \.sunbtn$/.test(sel) && /translate:/.test(b)).length, 0, "the sun is not moved by hand");
  for (const [name, html] of Object.entries(HTML)) {
    assert.match(html, /grid-template-columns:repeat\(4, auto\) minmax\(0, 1fr\);/, `${name}: the four seats take what they hold`);
  }
  const hiding = rules.filter(([sel, body]) => /\.cardspin\.on/.test(sel) && /opacity:0/.test(body));
  assert.equal(hiding.length, 3, "the sun's mark, the dock's and the moon's, and the cross's two bars");
});

test("the card's clock is the app's working green, in tabular digits as tall as the marks, and fades with the frame", () => {
  assert.match(rule(".cardspin.timed"), /color:var\(--green\)/);
  assert.match(rule(".cardspin.timed"), /font:600 var\(--clock-size, calc\(var\(--cardspin-s\) \* \.9\)\)\/var\(--cardspin-s\) var\(--mono\)/);
  assert.match(rule(".cardspin.timed"), /font-variant-numeric:tabular-nums/);
  // the digits are the mean drawn height of the cloud, the moon and the cross, over the face's digit height
  const bar = /\.topbar\{\s*([^}]*)\}/.exec(SHEET.replace(/\/\*[\s\S]*?\*\//g, ""))![1];
  assert.match(bar, /--clock-digit-h:calc\(var\(--bar-mark\) \* \.925\); --clock-size:calc\(var\(--clock-digit-h\) \/ \.745\);/);
  // the marks' own unit has a name of its own: --u is the page's pixel, which the phone's history count is sized in
  assert.doesNotMatch(bar, /(^|[;\s])--u:/, "the bar takes the page's own pixel, --u, from everything it holds");
  // in Doing the off sun's seat, a white square at the off fade drawn after the spinner, would
  // veil the clock to a pale green, and only its middle where a longer clock reaches past it
  assert.match(rule(".cardspin.timed"), /z-index:1/, "the clock is not lifted over the off seat");
  assert.match(SHEET, /--green:#2F6B3C;/);
  assert.equal(rule(".cardspin.timed::before"), "display:none", "the frame's pseudo-element makes way for the clock's own digits");
  assert.doesNotMatch(rule(".cardspin.timed"), /opacity|letter-spacing/);
  assert.equal(rule(".cardspin.swapping"), "opacity:0");
  assert.match(rule(".cardspin"), /transition:opacity var\(--spin-fade\) var\(--gentle\)/);
  assert.match(rule(".cardspin::before"), /font:600 var\(--cardspin-s\)\/var\(--cardspin-s\) var\(--mono\)/);
});

// ---- the colon ------------------------------------------------------------------------------
// the colon fades out and back in once a second, softly, to show the clock is running, on the card's
// top and on the ticket alike. it only fades, so it keeps its room and the digits never move.
// the ticket keeps its own ink: green belongs to the card's top, and no rule gives a ticket's clock
// a colour of its own
const colonSheets: Record<string, string> = { "card-tokens.css": SHEET, "page.html": read("page.html") };
for (const [name, sheet] of Object.entries(colonSheets)) {
  test(`${name}: the colon fades out and back in once a second and holds still with reduced motion`, () => {
    const body = sheet.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body, /\.colon\{animation:clockcolon 1s ease-in-out infinite\}/);
    const frames = /@keyframes clockcolon\{([^@]*?\}\s*\})/.exec(body);
    assert.ok(frames, "the keyframes are there");
    assert.match(frames![1], /0%, 100%\{opacity:1\}/);
    assert.match(frames![1], /50%\{opacity:\.12\}/);
    assert.doesNotMatch(frames![1], /width|margin|padding|font|letter-spacing|display|visibility/, "only the opacity moves, so the colon keeps its room");
    assert.match(body, /@media \(prefers-reduced-motion: reduce\)\{\.colon\{animation:none\}\}/);
    assert.doesNotMatch(body.match(/\.colon\{[^}]*\}/)![0], /color/, "the colon wears the ink of the clock it stands in");
  });
}

test("a ticket's clock keeps the ticket's own ink, and green is the card's top alone", () => {
  for (const [name, html] of [["index.html", HTML.desktop], ["m.html", HTML.phone], ["page.html", read("page.html")]] as const) {
    const tage = /\.tmeta \.tage\{([^}]*)\}/.exec(html.replace(/\/\*[\s\S]*?\*\//g, ""));
    assert.ok(tage, `${name} styles a ticket's time`);
    assert.match(tage![1], /color:var\(--sub\)/);
  }
  const greens = rules.filter(([, body]) => /var\(--green\)/.test(body)).map(([sel]) => sel);
  assert.ok(greens.includes(".cardspin.timed"));
  assert.equal(greens.filter(sel => /\.tage|\.tmeta|\.colon/.test(sel)).length, 0, "no rule makes a ticket's time or the colon green");
});

// ---- the page view -----------------------------------------------------------------------
// page.html loads no card-logic.js, so its rows carry their own copy of the time: the same
// constant and the same function, character for character, and the page's own interval
const PAGE = read("page.html");
const LOGIC_SOURCE = read("card-logic.js");
const copyOf = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${from} was not found`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `${to} was not found after ${from}`);
  return text.slice(start, end + to.length);
};

test("the page view's clock is the board's, character for character", () => {
  for (const [from, to] of [["const GREEN_SPIN_SECS = ", "\n"], ["function greenClock(since, now){", "\n}\n"],
                            ["const CLOCK_TEXT = ", "\n"], ["function colonSync(colon){", "\n}\n"],
                            ["function clockText(el, text){", "\n}\n"]] as const)
    assert.equal(copyOf(PAGE, from, to), copyOf(LOGIC_SOURCE, from, to));
});

// the page's spinner block, run as the page runs it, on the test's own clock and interval
const pageStart = PAGE.indexOf("const SPIN_FRAMES = ");
const pageEnd = PAGE.indexOf("\nfunction renderCarousel(", pageStart);
assert.ok(pageStart >= 0 && pageEnd > pageStart, "the page's spinner was not found");
let pageRows: ReturnType<typeof row>[] = [];
let pageTicker: (() => void) | null = null;
const pageBox: Record<string, unknown> = {
  h,
  document: {
    querySelector: (sel: string) => sel === "#tiklist .trow.working" ? pageRows[0] || null : null,
    querySelectorAll: (sel: string) => sel === "#tiklist .trow.working" ? pageRows : [],
    createTextNode: (text: string) => new FakeText(text),
    timeline: { currentTime: TIMELINE },
  },
  setInterval: (fn: () => void) => { pageTicker = fn; return 1; },
  clearInterval: () => { pageTicker = null; },
  requestAnimationFrame: (fn: () => void) => { frames.push(fn); return frames.length; },
  Date: FakeDate,
};
vm.createContext(pageBox);
vm.runInContext(PAGE.slice(pageStart, pageEnd), pageBox);
const page: { greenClock: (since: number | undefined, now: number) => string; spinNote: (b: Partial<BoardBox>) => void;
              spinGlyph: (id: string) => string; syncSpinner: () => void; clockText: (el: FakeElement, text: string) => void } = pageBox as never;
const pageFrames: string[] = vm.runInContext("SPIN_FRAMES", pageBox);

test("the page view counts the same clock as the board, to the second", () => {
  assert.equal(vm.runInContext("GREEN_SPIN_SECS", pageBox), GREEN_SPIN_SECS);
  assert.deepEqual([...pageFrames], [...FRAMES]);
  const since = [START, START - 1234, undefined, 0, NaN, START + 500];
  for (const from of since)
    for (const seconds of [0, 1, 119, 119.9, 120, 179, 180, 47 * 60, 59 * 60 + 59, 3600, 3900, 23 * 3600 + 59 * 60, 100 * 3600, 123 * 3600 + 45 * 60])
      assert.equal(page.greenClock(from, START + seconds), greenClock(from, START + seconds), `${from} after ${seconds} s`);
});

test("the page view's row shows the spinner for two minutes and then the clock, moving with no redraw", () => {
  pageRows = [row("g1")];
  at(0);
  page.spinNote({ id: "g1", greenTs: START - 100 } as Partial<BoardBox>);
  page.clockText(pageRows[0].age, page.spinGlyph("g1"));
  page.syncSpinner();
  assert.ok(pageTicker, "a green row starts the page's interval");
  assert.ok(pageFrames.includes(pageRows[0].age.textContent), "100 seconds in: the spinner");
  const tick = (seconds: number) => { at(seconds); pageTicker!(); };
  tick(19);
  assert.ok(pageFrames.includes(pageRows[0].age.textContent), "119 seconds");
  tick(20);
  assert.equal(pageRows[0].age.textContent, "0:02");
  const colon = colonOf(pageRows[0].age);
  assert.ok(colon, "the colon is an element of its own, as on the board");
  tick(80);
  assert.equal(pageRows[0].age.textContent, "0:03");
  tick(65 * MIN);
  assert.equal(pageRows[0].age.textContent, "1:06");
  tick(23 * 3600 + 59 * 60 - 100);
  assert.equal(pageRows[0].age.textContent, "23:59");
  assert.equal(colonOf(pageRows[0].age), colon, "the colon is not drawn again as the minutes turn");
  // the board dates it 0 while it is not green, and the row has its frame again
  page.spinNote({ id: "g1", greenTs: 0 } as Partial<BoardBox>);
  tick(24 * 3600);
  assert.ok(pageFrames.includes(pageRows[0].age.textContent));
  // and a card the board gave no date to keeps its spinner however long it has worked
  pageRows = [row("g2")];
  page.spinNote({ id: "g2" } as Partial<BoardBox>);
  tick(48 * 3600);
  assert.ok(pageFrames.includes(pageRows[0].age.textContent));
  pageRows = [];
  tick(48 * 3600 + 1);
  assert.equal(pageTicker, null, "with no green row the interval stops");
});

test("the page view's copy holds a clock while a reading carries greenStop and counts again without it", () => {
  at(0);
  page.spinNote({ id: "g3", greenTs: START - 10 * MIN, greenStop: START } as Partial<BoardBox>);
  assert.equal(page.spinGlyph("g3"), "0:10");
  at(30 * MIN);
  assert.equal(page.spinGlyph("g3"), "0:10", "held: the same total however long it is held");
  page.spinNote({ id: "g3", greenTs: START + 20 * MIN } as Partial<BoardBox>);
  assert.equal(page.spinGlyph("g3"), "0:10", "carried on from its total");
  at(35 * MIN);
  assert.equal(page.spinGlyph("g3"), "0:15");
  page.spinNote({ id: "g3", greenTs: START + 35 * MIN - 600, greenStop: START + 35 * MIN } as Partial<BoardBox>);
  page.spinNote({ id: "g3", greenTs: 0 } as Partial<BoardBox>);
  at(50 * MIN);
  assert.ok(pageFrames.includes(page.spinGlyph("g3")), "a card that is not green keeps no hold");
});

test("the page view draws each green row from its date, and notes every card's date as it draws", () => {
  const painter = copyOf(PAGE, "function renderCarousel(state){", "\n  if (tik.dataset.sig !== sig){");
  assert.ok(painter.indexOf("spinNote(b)") > 0 && painter.indexOf("spinNote(b)") < painter.indexOf("const sig = "),
    "the dates are read before the signature decides that nothing is drawn again");
  assert.match(PAGE, /clockText\(ageSpan, busy \? spinGlyph\(b\.id\) : shortAge\(b\.agentTs\)\)/);
  assert.doesNotMatch(PAGE, /SPIN_FRAMES\[spinFrame\]\)\)/, "no row is stamped with a bare frame");
});
