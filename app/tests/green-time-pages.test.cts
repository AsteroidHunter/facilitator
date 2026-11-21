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
  remove(...n: string[]) { for (const x of n) this.names.delete(x); }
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
// the card's fade out and in waits on a timer of its own; the test runs the ones that are due
const timers: (() => void)[] = [];
const settle = () => { while (timers.length) timers.shift()!(); };
const sandbox: TicketLogicSandbox = {
  document: {
    createElement: () => ({}), getElementById: () => null, addEventListener: noop, body: {},
    querySelector: (sel: string) => (sel.includes(".trow.working") ? rows[0] : null) || (sel.includes(".cardspin.on") ? cards[0] : null) || null,
    querySelectorAll: (sel: string) => sel.includes(".trow.working") ? rows : sel.includes(".cardspin.on") ? cards : [],
  },
  setInterval: (fn: () => void) => { ticker = fn; return 1; },
  clearInterval: () => { ticker = null; },
  setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; }, clearTimeout: noop, requestAnimationFrame: noop, console,
  localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
  getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
  Date: FakeDate,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { greenTime, greenClock, cardGlyph, spinGlyph, spinStamp, syncSpinner, setCardSpinner, cardSpinning,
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

test("the card's own spinner reads the time as a clock, hours then two-digit minutes", () => {
  const shown = (seconds: number) => greenClock(START, START + seconds);
  assert.equal(shown(119), "");
  assert.equal(shown(120), "0:02");
  assert.equal(shown(9 * MIN + 59), "0:09");
  assert.equal(shown(47 * MIN), "0:47");
  assert.equal(shown(59 * MIN + 59), "0:59");
  assert.equal(shown(60 * MIN), "1:00");
  assert.equal(shown(65 * MIN), "1:05");
  assert.equal(shown(12 * 60 * MIN + 30 * MIN), "12:30");
  assert.equal(shown(25 * 60 * MIN + 10 * MIN), "25:10", "hours run on past 24");
  assert.equal(greenClock(undefined, START + 3600), "");
  assert.equal(greenClock(START + 500, START), "");
  // the ticket row keeps its own format
  assert.equal(greenTime(START, START + 47 * MIN), "47m");
  assert.equal(greenTime(START, START + 65 * MIN), "1h 5m");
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
      "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown",
      `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, () => "todo", "none", null, testReady,
      appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown);
    const pane = new FakeElement("div");
    paint(pane, pool, "todo", { agents: {} }, "lane");
    return pane.children;
  },
  phone: pool => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
      "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
      "agentShown",
      `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, "none", testReady, appendOmniRowArt, noop,
      noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown);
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
  assert.equal(spin.dataset.f, "0:05");
  assert.ok(spin.classList.contains("timed"));
  // a fresh reading dates it again: the clock fades out, and the spinner is the frame, in no timed class
  cardSpinning({ id: "c1", ts: START, greenTs: START - 10, state: "working", bg: true });
  spinStamp([], [spin]);
  assert.equal(spin.dataset.f, "0:05", "it keeps the clock while it fades out");
  assert.ok(spin.classList.contains("swapping"));
  settle();
  assert.ok(isFrame(spin.dataset.f));
  assert.ok(!spin.classList.contains("timed"));
  assert.ok(!spin.classList.contains("swapping"));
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
  assert.ok(isFrame(cards[0].dataset.f), "the card's spinner fades out before it takes the clock");
  assert.ok(cards[0].classList.contains("swapping"));
  settle();
  assert.equal(cards[0].dataset.f, "0:02");
  assert.ok(cards[0].classList.contains("timed"));
  assert.ok(!cards[0].classList.contains("swapping"));
  tick(79);   // 179 s
  assert.equal(rows[0].age.textContent, "2m");
  tick(80);   // 180 s: a minute on, still no redraw
  assert.equal(rows[0].age.textContent, "3m");
  assert.equal(cards[0].dataset.f, "0:03", "a minute on, a clock to a clock: written straight away, no fade");
  assert.ok(!cards[0].classList.contains("swapping"));
  tick(100 * MIN);
  assert.equal(rows[0].age.textContent, "1h 41m");
  assert.equal(cards[0].dataset.f, "1:41");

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

// ---- the time in the card's top bar ------------------------------------------------------
// the clock stands exactly where the frame does, in the sun's seat in Doing and on its own
// section's off chip elsewhere. the bar is checked in a browser against the pictures (every
// section, the Mac and the phone); what is held here is the sheet's own rules, which the
// pictures depend on: no rule seats a clock anywhere else, every rule that hides a chip's mark
// hides it under a clock too, and the clock reads the app's green whole, over the off seat
const SHEET = read("card-tokens.css");
// the sheet's rules, as [selector, declarations]; the sheet has no nested blocks in this part
const rules: [string, string][] = [...SHEET.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => [m[1].trim().replace(/\s+/g, " "), m[2].trim()]);
const rule = (selector: string) => {
  const found = rules.filter(([sel]) => sel === selector);
  assert.equal(found.length, 1, `${selector} is one rule in card-tokens.css`);
  return found[0][1];
};

test("a timed spinner stands exactly where the frame does, and hides the chip's mark as the frame does", () => {
  assert.equal(rule(".topbar > .cardspin"), "grid-area:sun; place-self:center");
  assert.equal(rules.filter(([sel, body]) => /\.cardspin\.timed/.test(sel) && /grid-area|place-self|position|left:/.test(body)).length, 0,
    "no rule seats a timed spinner anywhere else");
  assert.equal(rules.filter(([sel]) => /:not\(\.timed\)/.test(sel)).length, 0, "no seat or fade rule leaves a time out");
  const hiding = rules.filter(([sel, body]) => /\.cardspin\.on/.test(sel) && /opacity:0/.test(body));
  assert.equal(hiding.length, 3, "the sun's mark, the dock's and the moon's, and the cross's two bars");
});

test("the time is the app's working green, in tabular digits at nine tenths of the frame, and fades with the frame", () => {
  assert.match(rule(".cardspin.timed"), /color:var\(--green\)/);
  // in Doing the off sun's seat, a white square at the off fade drawn after the spinner, would
  // veil the clock to a pale green, and only its middle where a longer clock reaches past it
  assert.match(rule(".cardspin.timed"), /z-index:1/, "the clock is not lifted over the off seat");
  assert.match(SHEET, /--green:#2F6B3C;/);
  const timed = rule(".cardspin.timed::before");
  assert.match(timed, /width:auto/);
  assert.match(timed, /font-size:calc\(var\(--cardspin-s\) \* \.9\)/);
  assert.match(timed, /font-variant-numeric:tabular-nums/);
  assert.doesNotMatch(timed, /opacity|letter-spacing/);
  assert.equal(rule(".cardspin.swapping"), "opacity:0");
  assert.match(rule(".cardspin"), /transition:opacity var\(--spin-fade\) var\(--gentle\)/);
  assert.match(rule(".cardspin::before"), /font:600 var\(--cardspin-s\)\/var\(--cardspin-s\) var\(--mono\)/);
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

test("the page view's time is the board's, character for character", () => {
  for (const [from, to] of [["const GREEN_SPIN_SECS = ", "\n"], ["function greenTime(since, now){", "\n}\n"]] as const)
    assert.equal(copyOf(PAGE, from, to), copyOf(LOGIC_SOURCE, from, to));
});

// the page's spinner block, run as the page runs it, on the test's own clock and interval
const pageStart = PAGE.indexOf("const SPIN_FRAMES = ");
const pageEnd = PAGE.indexOf("\nfunction renderCarousel(", pageStart);
assert.ok(pageStart >= 0 && pageEnd > pageStart, "the page's spinner was not found");
let pageRows: ReturnType<typeof row>[] = [];
let pageTicker: (() => void) | null = null;
const pageBox: Record<string, unknown> = {
  document: {
    querySelector: (sel: string) => sel === "#tiklist .trow.working" ? pageRows[0] || null : null,
    querySelectorAll: (sel: string) => sel === "#tiklist .trow.working" ? pageRows : [],
  },
  setInterval: (fn: () => void) => { pageTicker = fn; return 1; },
  clearInterval: () => { pageTicker = null; },
  Date: FakeDate,
};
vm.createContext(pageBox);
vm.runInContext(PAGE.slice(pageStart, pageEnd), pageBox);
const page: { greenTime: (since: number | undefined, now: number) => string; spinNote: (b: Partial<BoardBox>) => void;
              spinGlyph: (id: string) => string; syncSpinner: () => void } = pageBox as never;
const pageFrames: string[] = vm.runInContext("SPIN_FRAMES", pageBox);

test("the page view counts the same time as the board, to the second", () => {
  assert.equal(vm.runInContext("GREEN_SPIN_SECS", pageBox), GREEN_SPIN_SECS);
  assert.deepEqual([...pageFrames], [...FRAMES]);
  const since = [START, START - 1234, undefined, 0, NaN, START + 500];
  for (const from of since)
    for (const seconds of [0, 1, 119, 119.9, 120, 179, 180, 47 * 60, 59 * 60 + 59, 3600, 3900, 23 * 3600 + 59 * 60, 100 * 3600, 123 * 3600 + 45 * 60])
      assert.equal(page.greenTime(from, START + seconds), greenTime(from, START + seconds), `${from} after ${seconds} s`);
});

test("the page view's row shows the spinner for two minutes and then the time, moving with no redraw", () => {
  pageRows = [row("g1")];
  at(0);
  page.spinNote({ id: "g1", greenTs: START - 100 } as Partial<BoardBox>);
  pageRows[0].age.textContent = page.spinGlyph("g1");
  page.syncSpinner();
  assert.ok(pageTicker, "a green row starts the page's interval");
  assert.ok(pageFrames.includes(pageRows[0].age.textContent), "100 seconds in: the spinner");
  const tick = (seconds: number) => { at(seconds); pageTicker!(); };
  tick(19);
  assert.ok(pageFrames.includes(pageRows[0].age.textContent), "119 seconds");
  tick(20);
  assert.equal(pageRows[0].age.textContent, "2m");
  tick(80);
  assert.equal(pageRows[0].age.textContent, "3m");
  tick(65 * MIN);
  assert.equal(pageRows[0].age.textContent, "1h 6m");
  tick(23 * 3600 + 59 * 60 - 100);
  assert.equal(pageRows[0].age.textContent, "23h 59m");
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

test("the page view draws each green row from its date, and notes every card's date as it draws", () => {
  const painter = copyOf(PAGE, "function renderCarousel(state){", "\n  if (tik.dataset.sig !== sig){");
  assert.ok(painter.indexOf("spinNote(b)") > 0 && painter.indexOf("spinNote(b)") < painter.indexOf("const sig = "),
    "the dates are read before the signature decides that nothing is drawn again");
  assert.match(PAGE, /h\("span", "tage", busy \? spinGlyph\(b\.id\) : shortAge\(b\.agentTs\)\)/);
  assert.doesNotMatch(PAGE, /SPIN_FRAMES\[spinFrame\]\)\)/, "no row is stamped with a bare frame");
});
