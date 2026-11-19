// A green card's spinner gives way to the time since the card turned green, checked
// without a browser. A card shows the spinner for its first two minutes, then the time
// in whole minutes ("2m", "47m", "1h 5m") in the same slot, on the Mac board and the
// phone alike, both of which load the one card-logic.js, and in the card's own spinner
// and the ticket row's age, which read the same function. The board dates the green
// (greenTs, tests/test_green_time.py); a card the board gives no date keeps its
// spinner. The clock here is the test's own, and the page's real interval is run by
// hand, so the time is seen to move with no redraw and no reload. Nothing here
// renders a pixel.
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
let clock = START * 1000;
const FakeDate = new Proxy(Date, { get: (target, name) => name === "now" ? () => clock : (target as unknown as Record<string | symbol, unknown>)[name] });
const at: (seconds: number) => void = seconds => { clock = (START + seconds) * 1000; };

// ---- a small document -------------------------------------------------------------
const noop = () => {};
class FakeClasses {
  declare names: Set<string>;
  constructor(names: string[] = []) { this.names = new Set(names); }
  add(...n: string[]) { for (const x of n) this.names.add(x); }
  contains(n: string) { return this.names.has(n); }
  toggle(n: string, force?: boolean) {
    const want = force === undefined ? !this.names.has(n) : !!force;
    if (want) this.names.add(n); else this.names.delete(n);
    return want;
  }
}
// a ticket row that works: its id and its age slot
function row(id: string) {
  const age = { textContent: "" };
  return { dataset: { id }, age, querySelector: (sel: string) => sel === ".tage" ? age : null };
}
// a card's own spinner, standing in the card box-<id>
function spinner(id: string) {
  return {
    dataset: {} as Record<string, string>, classList: new FakeClasses(["on"]), setAttribute: noop,
    closest: (sel: string) => sel === "article.box" ? { id: "box-" + id } : null,
  };
}

let rows: ReturnType<typeof row>[] = [];
let cards: ReturnType<typeof spinner>[] = [];
let ticker: (() => void) | null = null;
const sandbox: TicketLogicSandbox = {
  document: {
    createElement: () => ({}), getElementById: () => null, addEventListener: noop, body: {},
    querySelector: (sel: string) => (sel.includes(".trow.working") ? rows[0] : null) || (sel.includes(".cardspin.on") ? cards[0] : null) || null,
    querySelectorAll: (sel: string) => sel.includes(".trow.working") ? rows : sel.includes(".cardspin.on") ? cards : [],
  },
  setInterval: (fn: () => void) => { ticker = fn; return 1; },
  clearInterval: () => { ticker = null; },
  setTimeout: noop, clearTimeout: noop, requestAnimationFrame: noop, console,
  localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
  getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
  Date: FakeDate,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { greenTime, spinGlyph, spinStamp, syncSpinner, setCardSpinner, cardSpinning,
        queueState, cardState, testReady, appendOmniRowArt, shortAge, ticketTs } = sandbox;
// the script's own constants are not properties of its global, so they are read inside it
const FRAMES: string[] = vm.runInContext("SPIN_FRAMES", sandbox);
const GREEN_SPIN_SECS: number = vm.runInContext("GREEN_SPIN_SECS", sandbox);

const MIN = 60;
const isFrame: (text: string) => boolean = text => FRAMES.includes(text);

// ---- the format -------------------------------------------------------------------
test("the spinner has the slot for the first two minutes", () => {
  assert.equal(GREEN_SPIN_SECS, 120);
  assert.equal(greenTime(START, START), "");
  assert.equal(greenTime(START, START + 1), "");
  assert.equal(greenTime(START, START + 119), "");
  assert.equal(greenTime(START, START + 119.9), "");
  assert.equal(greenTime(START, START + 120), "2m");
});

test("the time is whole minutes, then hours and minutes", () => {
  const shown = (seconds: number) => greenTime(START, START + seconds);
  assert.equal(shown(120), "2m");
  assert.equal(shown(179), "2m");
  assert.equal(shown(180), "3m");
  assert.equal(shown(9 * MIN + 59), "9m");
  assert.equal(shown(10 * MIN), "10m");
  assert.equal(shown(47 * MIN), "47m");
  assert.equal(shown(47 * MIN + 59), "47m");
  assert.equal(shown(59 * MIN + 59), "59m");
  assert.equal(shown(60 * MIN), "1h 0m");
  assert.equal(shown(65 * MIN), "1h 5m");
  assert.equal(shown(65 * MIN + 59), "1h 5m");
  assert.equal(shown(119 * MIN), "1h 59m");
  assert.equal(shown(120 * MIN), "2h 0m");
  assert.equal(shown(125 * MIN), "2h 5m");
  assert.equal(shown(26 * 60 * MIN + 3 * MIN), "26h 3m");
});

test("a card with no date, or one in the future, shows no time", () => {
  assert.equal(greenTime(undefined, START + 3600), "");
  assert.equal(greenTime(0, START + 3600), "");
  assert.equal(greenTime(NaN, START + 3600), "");
  assert.equal(greenTime(START + 500, START), "");
});

// ---- the switch -------------------------------------------------------------------
test("spinGlyph shows a frame until the card has been green two minutes, then the time", () => {
  const b = { id: "s1", ts: START - 5000, greenTs: START };
  at(0); assert.ok(isFrame(spinGlyph("s1", b)));
  at(60); assert.ok(isFrame(spinGlyph("s1", b)));
  at(119); assert.ok(isFrame(spinGlyph("s1", b)));
  at(120); assert.equal(spinGlyph("s1", b), "2m");
  at(47 * MIN); assert.equal(spinGlyph("s1", b), "47m");
  at(65 * MIN); assert.equal(spinGlyph("s1"), "1h 5m", "the timer asks with the id alone and reads the date it was last given");
});

test("a card the board gave no date keeps its spinner however long it has worked", () => {
  at(3 * 3600);
  assert.ok(isFrame(spinGlyph("s2", { id: "s2", ts: START })));                   // an older board sends no greenTs
  assert.ok(isFrame(spinGlyph("s3", { id: "s3", ts: START, greenTs: 0 })));       // the board says it is not dated
});

test("a card that drops out of green and turns green again is counted from the new date", () => {
  at(10 * MIN);
  assert.equal(spinGlyph("s4", { id: "s4", ts: START, greenTs: START }), "10m");
  // the board dates it 0 while it is not green
  assert.ok(isFrame(spinGlyph("s4", { id: "s4", ts: START, greenTs: 0 })));
  // it turns green again at the ten minute mark, and the reading carries the new date
  assert.ok(isFrame(spinGlyph("s4", { id: "s4", ts: START, greenTs: START + 10 * MIN })));
  at(10 * MIN + 100); assert.ok(isFrame(spinGlyph("s4")), "100 seconds after the new date is still the spinner");
  at(12 * MIN + 30);  assert.equal(spinGlyph("s4"), "2m", "counted from the new date, not the old one");
});

// ---- the rows of both pages, drawn by their own painters -----------------------------
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}
class FakeElement {
  declare className: string;
  declare dataset: Record<string, string>;
  declare style: Record<string, string>;
  declare children: FakeElement[];
  declare parentElement: FakeElement | null;
  declare scrollTop: number;
  declare _text: string;
  declare classList: TicketRowClassList;
  constructor(_tag: string, className = "", text = "") {
    this.className = className || ""; this.dataset = {}; this.style = {}; this.children = []; this.parentElement = null;
    this.scrollTop = 0; this._text = String(text ?? "");
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      add: (...n) => { this.className = [...new Set([...names(), ...n])].join(" "); },
      contains: n => names().includes(n),
      toggle: (n, force) => {
        const want = force === undefined ? !names().includes(n) : !!force;
        this.className = (want ? [...new Set([...names(), n])] : names().filter(x => x !== n)).join(" ");
        return want;
      },
    };
  }
  get textContent() { return this._text; }
  set textContent(v: unknown) { this._text = String(v ?? ""); this.children = []; }
  appendChild(child: FakeElement) { child.parentElement = this; this.children.push(child); return child; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling(): FakeElement | null {
    const place = this.parentElement ? this.parentElement.children.indexOf(this) : -1;
    return place < 0 ? null : this.parentElement!.children[place + 1] || null;
  }
  insertBefore(child: FakeElement, ref: FakeElement | null) {
    child.parentElement = this;
    const place = ref ? this.children.indexOf(ref) : -1;
    if (place < 0) this.children.push(child); else this.children.splice(place, 0, child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  setAttribute() {}
  addEventListener() {}
  get offsetHeight() { return 64; }
  getBoundingClientRect() { return { left: 0, right: 300, width: 300, top: 0, bottom: 64, height: 64 }; }
  querySelector(selector: string) {
    if (selector !== ".trow.on") throw new Error(`unsupported selector: ${selector}`);
    return this.children.find(c => c.classList.contains("trow") && c.classList.contains("on")) || null;
  }
  scrollIntoView() {}
}
const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);

// each page's painter, handed one pool, answers with the rows it drew. the spinner is
// the page's real one, on the test's clock
const PAINT: Record<"desktop" | "phone", (pool: Partial<BoardBox>[]) => FakeElement[]> = {
  desktop: pool => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
      "select", "onFold", "unfoldTicket", "questionRows", "questionNode",
      `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, () => "todo", "none", null, testReady,
      appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode);
    const pane = new FakeElement("div");
    paint(pane, pool, "todo", { agents: {} }, "lane");
    return pane.children;
  },
  phone: pool => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
      "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
      `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, "none", testReady, appendOmniRowArt, noop,
      noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode);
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
  test(`${where}: a working row shows the spinner for two minutes and then the time`, () => {
    at(0);
    assert.ok(isFrame(age(where, working("r1", { greenTs: START - 30 }))), "30 seconds green");
    assert.ok(isFrame(age(where, working("r2", { greenTs: START - 119 }))), "119 seconds green");
    assert.equal(age(where, working("r3", { greenTs: START - 120 })), "2m");
    assert.equal(age(where, working("r4", { greenTs: START - 47 * MIN - 20 })), "47m");
    assert.equal(age(where, working("r5", { greenTs: START - 65 * MIN - 20 })), "1h 5m");
  });

  test(`${where}: a working row with no date keeps its spinner, and a done card's age is untouched`, () => {
    at(0);
    assert.ok(isFrame(age(where, working("r6", {}))));
    assert.ok(isFrame(age(where, working("r7", { greenTs: 0 }))));
    const done = { id: "r8", title: "Done card", project: "lane", done: true, state: "done", ball: "you", replies: 1,
                   agentTs: START - 3 * 3600, pending: 0, pendingStamps: [], greenTs: 0 } as Partial<BoardBox>;
    assert.equal(age(where, done), "3h");
  });

  test(`${where}: a card put away while it works is still timed`, () => {
    at(0);
    // done and green: the pages recompute its work from the flags
    const doneGreen = working("r9", { done: true, state: "done", bg: true, greenTs: START - 12 * MIN });
    assert.equal(age(where, doneGreen), "12m");
  });
}

// ---- the card's own spinner and the page's interval -----------------------------------
test("the card's spinner takes the time in its own class, and gives it back to the frame", () => {
  const spin = spinner("c1");
  spin.classList.toggle("on", false);
  at(0);
  cardSpinning({ id: "c1", ts: START, greenTs: START - 5 * MIN, state: "working", bg: true });
  setCardSpinner(spin, true);
  assert.equal(spin.dataset.f, "5m");
  assert.ok(spin.classList.contains("timed"));
  // a fresh reading dates it again, and the spinner is the frame, in no timed class
  cardSpinning({ id: "c1", ts: START, greenTs: START - 10, state: "working", bg: true });
  spinStamp([], [spin]);
  assert.ok(isFrame(spin.dataset.f));
  assert.ok(!spin.classList.contains("timed"));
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
  assert.ok(!cards[0].classList.contains("timed"));

  // the interval runs by itself, every 180 ms; here it is run by hand as the clock moves
  const tick = (seconds: number) => { at(seconds); ticker!(); };
  tick(10);   // 110 s
  assert.ok(isFrame(rows[0].age.textContent));
  tick(19);   // 119 s
  assert.ok(isFrame(rows[0].age.textContent));
  tick(20);   // 120 s: the slot turns to the time
  assert.equal(rows[0].age.textContent, "2m");
  assert.equal(cards[0].dataset.f, "2m");
  assert.ok(cards[0].classList.contains("timed"));
  tick(79);   // 179 s
  assert.equal(rows[0].age.textContent, "2m");
  tick(80);   // 180 s: a minute on, still no redraw
  assert.equal(rows[0].age.textContent, "3m");
  assert.equal(cards[0].dataset.f, "3m");
  tick(100 * MIN);
  assert.equal(rows[0].age.textContent, "1h 41m");
  assert.equal(cards[0].dataset.f, "1h 41m");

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
  assert.equal(rows[0].age.textContent, "30m");
  // the card went out of green and back between two readings (a restart ends a claim and the
  // lane claims the card again), and nothing the row is drawn from changed, so it is not drawn
  // again: the next draw still reads the new date
  sandbox.lastState = { boxes: [working("u1", { greenTs: START - 5 * MIN })] };
  syncSpinner();
  assert.equal(rows[0].age.textContent, "5m");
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
  // the time is wider than the frame's square, so its own rule gives it its width
  assert.match(read("card-tokens.css"), /\.cardspin\.timed::before\{width:auto;/);
});
