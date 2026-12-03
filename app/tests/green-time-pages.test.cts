// A green card shows its work clock from the moment it turns green, checked without a
// browser. The clock ("0:00", "0:47", "1:05", hours past 24 as "33:57") stands in the
// ticket's time slot on the Mac board and the phone alike, both of which load the one
// card-logic.js, and in the card's own spinner and the ticket row's age, which read the
// same function and are written by the same one, so a ticket and its card's top can
// never show the time in two formats. The clock's colon is an element of its own that
// the one timer switches on and off with the wall clock's half second (the sheet's
// .colon.off), a hard step with no fade; the digits are text beside it. The board dates
// the green (greenTs, tests/test_green_time.py); a card the board gives no date counts
// from when the page first drew it working. The clock here is the test's own, and the
// page's one timeout is run by hand, so the time is seen to move with no redraw and no
// reload. Nothing here renders a pixel.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HTML = { desktop: read("index.html"), phone: read("m.html") };

// ---- a clock of the test's own ----------------------------------------------------
const START = 1_800_000_000;   // seconds, on the turn of a second
let clock = START * 1000;
const FakeDate = new Proxy(Date, { get: (target, name) => name === "now" ? () => clock : (target as unknown as Record<string | symbol, unknown>)[name] });
const at: (seconds: number) => void = seconds => { clock = Math.round((START + seconds) * 1000); };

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
  declare inPage: boolean;
  constructor(_tag: string, className = "", text = "") {
    this.className = className || ""; this.dataset = {}; this.style = {}; this.children = []; this.nodes = [];
    this.inPage = false;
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
// the page itself, for the colons that are in it
const PAGE_ROOT = h("body");
PAGE_ROOT.inPage = true;
// a ticket row that works: its id and its age slot, which stands in the page
function row(id: string) {
  const age = PAGE_ROOT.appendChild(h("span", "tage"));
  return { dataset: { id }, age, querySelector: (sel: string) => sel === ".tage" ? age : null };
}
// a card's own spinner, standing in the card box-<id> and in the page, not yet on (setCardSpinner turns it on)
const made: FakeElement[] = [];
function spinner(id: string) {
  const spin = PAGE_ROOT.appendChild(h("span", "cardspin"));
  spin.closest = (sel: string) => sel === "article.box" ? { id: "box-" + id } : null;
  made.push(spin);
  return spin;
}
// a green card's top: the shared rule hands over the reading, and the spinner is turned on
function turnOn(spin: ReturnType<typeof spinner>, reading: Partial<BoardBox>) {
  cardSpinning(reading);
  setCardSpinner(spin, true);
  return spin;
}

let rows: ReturnType<typeof row>[] = [];
let cards: ReturnType<typeof spinner>[] = [];
// the page's timers: the one timeout the clock keeps, with the wait it was given, and every interval asked for
// (the work clock keeps none)
const timeouts = new Map<number, { fn: () => void; ms: number }>();
let timeoutId = 0, intervals = 0;
const pending = () => [...timeouts.values()];
// the page's listeners on the document and on the window: what it hears when it is shown or hidden
const heard: Record<string, (() => void)[]> = {};
const hear = (type: string) => { for (const fn of heard[type] || []) fn(); };
const sandbox: TicketLogicSandbox = {
  document: {
    createElement: (tag: string) => h(tag), createTextNode: (text: string) => new FakeText(text),
    getElementById: () => null, body: {}, hidden: false,
    addEventListener: (type: string, fn: () => void) => { (heard[type] ||= []).push(fn); },
    querySelector: (sel: string) => (sel.includes(".trow.working") ? rows[0] : null) || null,
    querySelectorAll: (sel: string) => sel.includes(".trow.working") ? rows : [],
  },
  addEventListener: (type: string, fn: () => void) => { (heard[type] ||= []).push(fn); },
  setInterval: () => { intervals++; return 1; }, clearInterval: noop,
  setTimeout: (fn: () => void, ms: number) => { timeouts.set(++timeoutId, { fn, ms }); return timeoutId; },
  clearTimeout: (id: number) => { timeouts.delete(id); },
  requestAnimationFrame: () => 1, console,
  localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
  getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
  Date: FakeDate,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { greenClock, clockText, spinGlyph, spinStamp, spinBlink, syncSpinner, setCardSpinner, cardSpinning,
        queueState, cardState, testReady, appendOmniRowArt, shortAge, ticketTs } = sandbox;
// the script's own constants are not properties of its global, so they are read inside it
const FRAMES: string[] = vm.runInContext("SPIN_FRAMES", sandbox);
const BLINK_MS: number = vm.runInContext("typeof CLOCK_BLINK_MS === 'number' ? CLOCK_BLINK_MS : NaN", sandbox);

const MIN = 60;
// the page's clock moves one half second: the test's own clock is put there and the one timeout it keeps is run
const tick = (seconds: number) => {
  at(seconds);
  const [timer] = pending();
  assert.ok(timer, "the page keeps a timeout to run");
  timeouts.clear();
  timer.fn();
};
// nothing left working: the clock is told, and its timeout is let go
const stopClock = () => {
  for (const spin of made.splice(0)) { setCardSpinner(spin, false); spin.remove(); }
  rows = []; cards = [];
  syncSpinner();
  assert.equal(pending().length, 0, "nothing works, so nothing is waiting to run");
};
const off = (el: FakeElement) => el.classList.contains("off");

// ---- the format -------------------------------------------------------------------
test("the clock starts at 0:00 the moment the card turns green and counts the minutes up", () => {
  assert.equal(greenClock(START, START), "0:00");
  assert.equal(greenClock(START, START + 1), "0:00");
  assert.equal(greenClock(START, START + 59), "0:00");
  assert.equal(greenClock(START, START + 59.9), "0:00");
  assert.equal(greenClock(START, START + 60), "0:01");
  assert.equal(greenClock(START, START + 119), "0:01");
  assert.equal(greenClock(START, START + 120), "0:02");
});

test("the time is a clock, hours then two-digit minutes, on the ticket and the card alike", () => {
  const shown = (seconds: number) => greenClock(START, START + seconds);
  assert.equal(shown(0), "0:00");
  assert.equal(shown(119), "0:01");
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
  assert.equal(shown(33 * 60 * MIN + 57 * MIN), "33:57");
  // the old words are gone: one function, one format
  assert.equal(sandbox.greenTime, undefined, "no second format is kept for the ticket");
});

test("a start a moment ahead of this device's clock reads 0:00, and a card with no date reads nothing", () => {
  // the phone's clock and the Mac's never quite agree, so a card dated a little ahead is at the turn
  assert.equal(greenClock(START + 500, START), "0:00");
  assert.equal(greenClock(START + 1, START), "0:00");
  assert.equal(greenClock(undefined, START + 3600), "");
  assert.equal(greenClock(0, START + 3600), "");
  assert.equal(greenClock(NaN, START + 3600), "");
});

// ---- the switch -------------------------------------------------------------------
test("spinGlyph shows the clock from the turn, 0:00 first, then the time", () => {
  const b = { id: "s1", ts: START - 5000, greenTs: START };
  at(0); assert.equal(spinGlyph("s1", b), "0:00");
  at(60); assert.equal(spinGlyph("s1", b), "0:01");
  at(119); assert.equal(spinGlyph("s1", b), "0:01");
  at(120); assert.equal(spinGlyph("s1", b), "0:02");
  at(47 * MIN); assert.equal(spinGlyph("s1", b), "0:47");
  at(65 * MIN); assert.equal(spinGlyph("s1"), "1:05", "the timer asks with the id alone and reads the date it was last given");
  // no frame is ever the answer
  for (const seconds of [0, 1, 30, 119, 120]) { at(seconds); assert.ok(!FRAMES.includes(spinGlyph("s1", b))); }
});

test("a card the board gave no date counts from the moment this page first drew it working", () => {
  at(3 * 3600);
  assert.equal(spinGlyph("s2", { id: "s2", ts: START }), "0:00", "an older board sends no greenTs");
  assert.equal(spinGlyph("s3", { id: "s3", ts: START, greenTs: 0 }), "0:00", "the board says it is not dated");
  at(3 * 3600 + 5 * MIN + 20);
  assert.equal(spinGlyph("s2"), "0:05", "it counts on from first sight, whatever the card's own age");
  assert.equal(spinGlyph("s3"), "0:05");
  // the card stops working and the page draws: it is forgotten, and counts from the start when it works again
  rows = []; cards = [];
  syncSpinner();
  assert.equal(pending().length, 0);
  at(3 * 3600 + 20 * MIN);
  assert.equal(spinGlyph("s2", { id: "s2", ts: START }), "0:00", "forgotten once the card stopped working");
  stopClock();
});

test("a card that drops out of green and turns green again is counted from the new date", () => {
  at(10 * MIN);
  assert.equal(spinGlyph("s4", { id: "s4", ts: START, greenTs: START }), "0:10");
  // the board dates it 0 while it is not green: the page counts the card from this moment
  assert.equal(spinGlyph("s4", { id: "s4", ts: START, greenTs: 0 }), "0:00");
  // it turns green again at the ten minute mark, and the reading carries the new date
  assert.equal(spinGlyph("s4", { id: "s4", ts: START, greenTs: START + 10 * MIN }), "0:00");
  at(10 * MIN + 100); assert.equal(spinGlyph("s4"), "0:01", "100 seconds after the new date");
  at(12 * MIN + 30);  assert.equal(spinGlyph("s4"), "0:02", "counted from the new date, not the old one");
});

// the board moves greenTs back by the time the card worked before, so a card that has just turned green
// again shows its total at once; a held card (greenStop, set while only a dropped network keeps it green)
// shows its total standing still
test("a greenTs moved back by an earlier total shows the clock on the first draw of a card that has just turned green again", () => {
  at(0);
  const again: Partial<BoardBox> = { id: "s5", ts: START, greenTs: START - 30 * MIN, state: "working", bg: true };
  assert.equal(spinGlyph("s5", again), "0:30", "the ticket shows the total at once");
  const spin = turnOn(spinner("s5"), again);
  assert.equal(spin.dataset.f, "0:30", "and so does the card's top");
  assert.ok(spin.classList.contains("timed"));
  assert.equal(spin.textContent, "0:30");
  assert.equal(spinGlyph("s5b", { id: "s5b", ts: START, greenTs: START - 60 }), "0:01", "a card that has worked a minute in all");
  stopClock();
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
  // held a minute in all: the clock reads it
  assert.equal(spinGlyph("s7", { id: "s7", ts: START, greenTs: START + 35 * MIN - 60, greenStop: START + 35 * MIN }), "0:01");
  // held again, and then the board says the card is not green: the hold goes with its date
  spinGlyph("s6", { id: "s6", ts: START, greenTs: START + 35 * MIN - 600, greenStop: START + 35 * MIN });
  at(50 * MIN);
  assert.equal(spinGlyph("s6"), "0:10");
  assert.equal(spinGlyph("s6", { id: "s6", ts: START, greenTs: 0 }), "0:00", "a card that is not green keeps no hold: it counts from this moment");
  at(52 * MIN);
  assert.equal(spinGlyph("s6"), "0:02");
});

// ---- the one timer ----------------------------------------------------------------
test("one timeout, woken on each half second of the wall clock, moves a row and a card from 0:00 on, with no redraw", () => {
  at(0.1);
  const green = { id: "t1", ts: START - 7200, greenTs: START, state: "working", bg: true } as Partial<BoardBox>;
  rows = [row("t1")];
  const spin = turnOn(spinner("t1"), green);
  cards = [spin];
  syncSpinner();
  assert.equal(pending().length, 1, "a green row and a green card start one timer between them");
  assert.equal(intervals, 0, "no interval turns a clock");
  assert.equal(pending()[0].ms, BLINK_MS - 100, "the first wake is the next half second of the wall clock");
  assert.equal(rows[0].age.textContent, "0:00", "the row reads 0:00 the moment it is drawn");
  assert.equal(spin.dataset.f, "0:00");
  assert.equal(spin.textContent, "0:00", "the clock stands in the card's spinner as its own text");
  assert.ok(spin.classList.contains("timed"));
  assert.ok(!FRAMES.includes(rows[0].age.textContent) && !FRAMES.includes(spin.dataset.f));
  assert.equal(rows[0].age.children.length, 1, "the colon is an element of its own");
  const rowColon = colonOf(rows[0].age), cardColon = colonOf(spin);

  tick(0.5);   // the half second, as the timer wakes
  assert.equal(pending().length, 1, "the next wake is set");
  assert.equal(pending()[0].ms, BLINK_MS, "a wake on the half second waits the whole half second");
  tick(59.5);
  assert.equal(rows[0].age.textContent, "0:00");
  tick(60);   // a minute on, still no redraw
  assert.equal(rows[0].age.textContent, "0:01");
  assert.equal(spin.dataset.f, "0:01", "a clock to a clock: written straight away, no fade");
  assert.equal(spin.textContent, "0:01");
  assert.equal(colonOf(rows[0].age), rowColon, "a minute on, the ticket's colon is not drawn again");
  assert.equal(colonOf(spin), cardColon, "nor the card's");
  tick(100 * MIN);
  assert.equal(rows[0].age.textContent, "1:40");
  assert.equal(spin.dataset.f, "1:40");
  assert.equal(rows[0].age.textContent, spin.textContent, "the ticket and its card's top read alike");

  // the board says it is no longer green: nothing is left to count, and the timeout is let go
  stopClock();
});

test("each wake waits for the next half second of the wall clock, whatever second it woke on", () => {
  rows = [row("w1")];
  at(5.1);
  spinGlyph("w1", { id: "w1", greenTs: START, state: "working", bg: true } as Partial<BoardBox>);
  syncSpinner();
  assert.equal(pending()[0].ms, 400);
  for (const [seconds, wait] of [[5.5, 500], [5.97, 30], [6.0, 500], [6.4, 100], [6.55, 450]] as const) {
    tick(seconds);
    assert.equal(pending()[0].ms, wait, `woken at ${seconds}`);
  }
  stopClock();
});

test("one timer serves every clock however many are on show, and none runs when nothing works", () => {
  at(0);
  assert.equal(pending().length, 0, "no timer runs with nothing working");
  rows = [row("m1"), row("m2"), row("m3")];
  const readings = ["m1", "m2", "m3"].map((id, i) => ({ id, ts: START, greenTs: START - i * MIN, state: "working", bg: true } as Partial<BoardBox>));
  readings.forEach(b => spinGlyph(b.id!, b));
  cards = [turnOn(spinner("m1"), readings[0]), turnOn(spinner("m2"), readings[1])];
  syncSpinner(); syncSpinner(); syncSpinner();
  assert.equal(pending().length, 1, "one timer, however often the page draws");
  tick(1);
  assert.deepEqual(rows.map(r => r.age.textContent), ["0:00", "0:01", "0:02"]);
  assert.deepEqual(cards.map(c => c.textContent), ["0:00", "0:01"]);
  assert.equal(pending().length, 1);
  // one card stops and the rest go on: the one that stopped is no longer written
  const stopped = cards[0];
  setCardSpinner(stopped, false);
  rows = rows.slice(1); cards = cards.slice(1);
  syncSpinner();
  assert.equal(pending().length, 1);
  tick(2 * MIN + 1);
  assert.deepEqual(rows.map(r => r.age.textContent), ["0:03", "0:04"]);
  assert.equal(cards[0].textContent, "0:03");
  assert.equal(stopped.textContent, "0:00", "a card that stopped is not written");
  stopClock();
  assert.equal(intervals, 0);
});

test("the timer stops while the page is hidden or is the narrow view's other page, and comes back with the right digits", () => {
  at(0);
  rows = [row("v1")];
  const green = { id: "v1", ts: START, greenTs: START, state: "working", bg: true } as Partial<BoardBox>;
  spinGlyph("v1", green);
  const spin = turnOn(spinner("v1"), green);
  cards = [spin];
  syncSpinner();
  assert.equal(pending().length, 1);
  assert.ok(heard.visibilitychange?.length, "the page hears when it is hidden and shown");
  assert.ok(heard.macphoneview?.length, "and when the Mac's narrow view switches pages");
  tick(10);
  assert.equal(rows[0].age.textContent, "0:00");

  // hidden (window closed, minimized or covered): at once nothing is waiting, and nothing is written
  sandbox.document.hidden = true;
  hear("visibilitychange");
  assert.equal(pending().length, 0, "no timer runs while the page is hidden");
  at(5 * MIN);
  assert.equal(rows[0].age.textContent, "0:00", "the digits stand still while hidden");
  sandbox.document.hidden = false;
  hear("visibilitychange");
  assert.equal(pending().length, 1, "shown again: the timer starts again");
  assert.equal(rows[0].age.textContent, "0:05", "with the right digits");
  assert.equal(spin.textContent, "0:05");

  // the other page of the narrow view: the Mac's board gives way to the phone's, and the phone's to the board's
  sandbox.macPhoneInactive = true;
  hear("macphoneview");
  assert.equal(pending().length, 0, "no timer runs on the page that is not on show");
  at(9 * MIN);
  assert.equal(rows[0].age.textContent, "0:05");
  sandbox.macPhoneInactive = false;
  hear("macphoneview");
  assert.equal(pending().length, 1);
  assert.equal(rows[0].age.textContent, "0:09");

  // a wake that finds the page hidden writes nothing and does not set the next
  sandbox.document.hidden = true;
  tick(10 * MIN);
  assert.equal(pending().length, 0, "a wake that finds the page hidden sets no next wake");
  assert.equal(rows[0].age.textContent, "0:09");
  sandbox.document.hidden = false;
  syncSpinner();
  assert.equal(pending().length, 1, "every draw starts it again");
  assert.equal(rows[0].age.textContent, "0:10");
  stopClock();
});

test("a row and a card the page does not draw again count from the date the board gives now", () => {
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
  stopClock();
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
// the desktop painter can be told the cards that were green at the list's last draw (greenBefore, which
// renderCarousel sets after each draw): none means the list's first draw
const PAINT: Record<"desktop" | "phone", (pool: Partial<BoardBox>[], before?: string[]) => FakeElement[]> = {
  desktop: (pool, before) => {
    const [paint, greenBefore] = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
      "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown", "settledShown",
      `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return [paintTicketPane, set => { greenBefore = set; }];`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, () => "todo", "none", null, testReady,
      appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    if (before) greenBefore(new Set(before));
    const pane = new FakeElement("div");
    paint(pane, pool, "todo");
    return pane.children;
  },
  phone: (pool, _before) => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
      "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
      "agentShown", "settledShown",
      `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, "none", testReady, appendOmniRowArt, noop,
      noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    const pane = new FakeElement("div");
    paint(pane, pool, "todo", noop);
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
  test(`${where}: a working row shows the clock from 0:00, the moment the card turns green`, () => {
    at(0);
    assert.equal(age(where, working("r1", { greenTs: START })), "0:00", "just turned green");
    assert.equal(age(where, working("r1b", { greenTs: START - 30 })), "0:00", "30 seconds green");
    assert.equal(age(where, working("r2", { greenTs: START - 119 })), "0:01", "119 seconds green");
    assert.equal(age(where, working("r2b", { greenTs: START + 40 })), "0:00", "a start a moment ahead of this device reads 0:00");
    assert.equal(age(where, working("r3", { greenTs: START - 120 })), "0:02");
    assert.equal(age(where, working("r4", { greenTs: START - 47 * MIN - 20 })), "0:47");
    assert.equal(age(where, working("r5", { greenTs: START - 65 * MIN - 20 })), "1:05");
  });

  test(`${where}: a working row with no date counts from first sight, and a done card's age is untouched`, () => {
    at(0);
    assert.equal(age(where, working("r6", {})), "0:00");
    assert.equal(age(where, working("r7", { greenTs: 0 })), "0:00");
    at(7 * MIN);
    assert.equal(age(where, working("r6", {})), "0:07", "counted from the moment this page first drew it");
    at(0);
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

// the colon of a drawn clock, the element the timer switches on and off, if the slot holds a clock
const colonOf = (slot: FakeElement) => slot.children.find(c => c.classList.contains("colon")) || null;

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

// ---- the light that crosses a working row, once ---------------------------------------------
// the Mac's row gets the class "sweep" when its card turns green while the list is on screen: the card was not
// green at the list's last draw (greenBefore, which renderCarousel sets after every draw from every project's
// cards). a first draw, so a page load, a card already green, a redraw of a green card as its age turns and a
// project switched to all give none. the sheet plays the light once on that class
test("desktop: a working row sweeps once, as its card turns green, and never on a list's first draw or a green card drawn again", () => {
  at(0);
  const green = working("sw1", { greenTs: START });
  const classes = (before?: string[]) => PAINT.desktop([green], before).find(r => r.dataset.id === "sw1")!.className.split(/\s+/);
  assert.ok(classes().includes("working"));
  assert.ok(!classes().includes("sweep"), "the list's first draw plays none: a card already green when the page loads");
  assert.ok(classes([]).includes("sweep"), "a card that was not green at the last draw plays the light");
  assert.ok(classes(["another"]).includes("sweep"), "whatever else was green");
  assert.ok(!classes(["sw1"]).includes("sweep"), "a card green at the last draw plays none: its row drawn again as its age turns");
  assert.ok(!classes(["sw1", "another"]).includes("sweep"));
  // a card that works with its card put away (done and green) is a working row too
  const doneGreen = working("sw2", { done: true, state: "done", bg: true, greenTs: START });
  const row2 = PAINT.desktop([doneGreen], []).find(r => r.dataset.id === "sw2")!;
  assert.ok(row2.classList.contains("working") && row2.classList.contains("sweep"));
  // a row that does not work never takes the class, whatever the list held
  const idle = { id: "sw3", title: "A card", project: "lane", ball: "you", replies: 1, agentTs: START - 600, ts: START - 600,
                 pending: 0, pendingStamps: [], state: "yours", greenTs: 0 } as Partial<BoardBox>;
  const row3 = PAINT.desktop([idle], []).find(r => r.dataset.id === "sw3")!;
  assert.ok(!row3.classList.contains("working") && !row3.classList.contains("sweep"));
});

test("desktop: the cards green at a draw are those the row's own test calls working, from every project's cards, after the spinner is synced", () => {
  const board = HTML.desktop.slice(HTML.desktop.indexOf("function renderCarousel("));
  assert.match(board, /syncSpinner\(\);\s*greenBefore = new Set\(state\.boxes\.filter\(b => ticketGreen\(b\)\)\.map\(b => b\.id\)\);/);
  // ticketGreen is the very test the row's working class is made from
  const { ticketGreen } = sandbox;
  at(0);
  for (const b of [working("tg1", { greenTs: START }), working("tg2", { done: true, state: "done", bg: true, greenTs: START }),
                   working("tg3", { bg: false, state: "yours", ball: "you" }), working("tg4", { parked: true, state: "parked", bg: true })]) {
    const drawn = PAINT.desktop([b], []).find(r => r.dataset.id === b.id)!.classList.contains("working");
    assert.equal(ticketGreen(b), drawn, `${b.id}: the green test and the row's working class agree`);
  }
});

test("no working row's rule in the board's or the page view's sheet loops or holds a layer: the light plays once on the sweep class", () => {
  for (const [name, html] of [["index.html", HTML.desktop], ["page.html", read("page.html")]] as const) {
    const css = html.replace(/\/\*[\s\S]*?\*\//g, "");
    const workingRules = [...css.matchAll(/([^{}]*\.trow\.working[^{}]*)\{([^{}]*)\}/g)].map(m => [m[1].trim().replace(/\s+/g, " "), m[2]] as const);
    assert.ok(workingRules.length >= 2, `${name}: the working row's rules were not found`);
    for (const [sel, body] of workingRules) assert.doesNotMatch(body, /infinite|will-change/, `${name}: ${sel} loops or holds a layer`);
    const light = workingRules.filter(([sel]) => /::after$/.test(sel));
    assert.equal(light.length, 1, `${name}: one rule draws the light`);
    assert.equal(light[0][0], name === "index.html" ? ".trow.working.sweep > .trowin::after" : ".trow.working.sweep::after");
    assert.match(light[0][1], /animation:ticket-working-shimmer 1\.6s linear both;/);
    assert.match(light[0][1], /pointer-events:none/);
    assert.doesNotMatch(css, /\.trow\.working(?!\.sweep)[^{},]*::after/, `${name}: a working row without the class draws a light`);
  }
});

// ---- the colon and the writer of a clock -------------------------------------------------
test("a clock is written as hours, a colon of its own and minutes; an age is plain text", () => {
  at(0);
  const slot = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(slot, "0:47");
  assert.equal(slot.textContent, "0:47");
  assert.deepEqual(slot.childNodes.map(n => n.textContent), ["0", ":", "47"]);
  const colon = colonOf(slot)!;
  assert.ok(colon);
  // a minute turns: the digits change in their nodes, the colon is the same element
  clockText(slot, "0:48");
  assert.equal(slot.textContent, "0:48");
  assert.equal(colonOf(slot), colon, "the colon is not drawn again");
  clockText(slot, "1:00");
  assert.equal(slot.textContent, "1:00");
  assert.equal(colonOf(slot), colon);
  clockText(slot, "12:00");
  assert.equal(slot.textContent, "12:00");
  assert.equal(colonOf(slot), colon);
  clockText(slot, "33:57");
  assert.equal(slot.textContent, "33:57");
  assert.equal(colonOf(slot), colon, "hours past 24 carry on in the same nodes");
  // the card is no longer working: an age, and no element is left
  clockText(slot, "3d");
  assert.equal(slot.textContent, "3d");
  assert.equal(slot.children.length, 0);
  assert.equal(slot.childNodes.length, 1);
  clockText(slot, "3d");
  assert.equal(slot.childNodes.length, 1, "the same age written again changes nothing");
  // and back to a clock: a new colon
  clockText(slot, "2:07");
  assert.equal(slot.textContent, "2:07");
  assert.notEqual(colonOf(slot), colon);
  // a colon with a class beside "colon" is still the clock's colon, so a minute turning never draws it again
  const again = colonOf(slot)!;
  again.classList.add("off");
  clockText(slot, "2:08");
  assert.equal(colonOf(slot), again, "a colon that is off is still the colon");
});

// the colon is on for the first half of each second of the wall clock and off for the second half
test("the colon is on for the first half of each second and off for the second, by the wall clock", () => {
  const lit = (seconds: number) => { at(seconds); const slot = PAGE_ROOT.appendChild(h("span", "tage")); clockText(slot, "0:00"); return !off(colonOf(slot)!); };
  assert.equal(BLINK_MS, 500);
  assert.equal(lit(0), true, "on at the turn of the second");
  assert.equal(lit(0.25), true);
  assert.equal(lit(0.499), true, "on to the last millisecond of the first half");
  assert.equal(lit(0.5), false, "off from the half second");
  assert.equal(lit(0.75), false);
  assert.equal(lit(0.999), false, "off to the last millisecond of the second");
  assert.equal(lit(1), true, "on again at the next turn");
  assert.equal(lit(37.2), true);
  assert.equal(lit(37.7), false);
});

test("spinBlink switches every colon on the page together, the card's and the tickets', and lets a gone one go", () => {
  at(0);
  const slots = [0, 1, 2].map(() => { const slot = PAGE_ROOT.appendChild(h("span", "tage")); clockText(slot, "0:" + "00"); return slot; });
  const spin = PAGE_ROOT.appendChild(h("span", "cardspin on"));
  clockText(spin, "1:05");
  const all = [...slots.map(colonOf), colonOf(spin)] as FakeElement[];
  assert.ok(all.every(c => c && !off(c)), "all on at the turn of the second");
  at(0.5); spinBlink();
  assert.ok(all.every(off), "all off together at the half second");
  at(0.9); spinBlink();
  assert.ok(all.every(off), "a second wake in the same half changes nothing");
  at(1); spinBlink();
  assert.ok(all.every(c => !off(c)), "all on together at the next turn");
  // a colon drawn in the off half is off at once, in step with the rest, whenever it was drawn
  at(1.6);
  spinBlink();
  const late = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(late, "0:03");
  assert.ok(off(colonOf(late)!), "drawn at 600 ms, it is off with the others");
  assert.ok(all.every(off));
  // a row taken out of the page is let go: its colon is not switched again
  const gone = PAGE_ROOT.appendChild(h("span", "tage"));
  clockText(gone, "0:04");
  const goneColon = colonOf(gone)!;
  gone.remove();
  at(2); spinBlink();
  assert.ok(off(goneColon), "left as it was when it went");
  assert.ok(all.every(c => !off(c)));
  at(2.6); spinBlink();
  assert.ok(off(goneColon) && all.every(off));
  at(3); spinBlink();
  assert.ok(off(goneColon), "a colon the page no longer holds is not switched");
  assert.ok(all.every(c => !off(c)));
});

test("no animation or fade runs a colon: the class is the whole of it", () => {
  const whole = read("card-logic.js");
  const source = whole.slice(whole.indexOf("const CLOCK_BLINK_MS"), whole.indexOf("// ---- the card's own clock"));
  assert.ok(source.includes("function spinBlink()"), "the work clock's section was found");
  assert.doesNotMatch(source, /getAnimations|animationstart|\.startTime|clockcolon/, "no fade is set by script");
  assert.doesNotMatch(source, /setInterval|clearInterval|SPIN_STEP_MS/, "no 180 ms interval turns the work clock");
  assert.doesNotMatch(whole, /GREEN_SPIN_SECS|spinFrameOf|spinStarts|spinTs\b|spinSwaps|SPIN_FADE_MS|function cardFace\(/, "the frames and the fade between frame and clock are gone");
});

// ---- the card's own spinner ------------------------------------------------------------------
test("the card's spinner takes the clock as its own children and class, from 0:00, and keeps it as it goes", () => {
  const spin = spinner("c1");
  at(0);
  turnOn(spin, { id: "c1", ts: START, greenTs: START, state: "working", bg: true });
  assert.ok(spin.classList.contains("on"));
  assert.equal(spin.dataset.f, "0:00", "0:00 the moment the card turns green");
  assert.ok(spin.classList.contains("timed"));
  assert.equal(spin.textContent, "0:00", "the clock stands in the spinner as its own text");
  assert.ok(colonOf(spin), "its colon is an element of its own, as the ticket's is");
  // a fresh reading dates the card five minutes back: written straight away, with no fade out and in
  cardSpinning({ id: "c1", ts: START, greenTs: START - 5 * MIN, state: "working", bg: true });
  spinStamp([]);
  assert.equal(spin.dataset.f, "0:05");
  assert.equal(spin.textContent, "0:05");
  assert.ok(!spin.classList.contains("swapping"), "nothing fades between one clock and the next");
  stopClock();
  assert.ok(!spin.isConnected);
});

test("a card's spinner that goes off leaves its clock for the fade, and the timer lets go of it", () => {
  const spin = spinner("c2");
  at(0);
  turnOn(spin, { id: "c2", ts: START, greenTs: START, state: "working", bg: true });
  syncSpinner();
  assert.equal(pending().length, 1, "a green card alone starts the timer");
  setCardSpinner(spin, false);
  assert.ok(!spin.classList.contains("on"));
  assert.equal(spin.textContent, "0:00", "the clock stays in the spinner while its opacity fades out");
  syncSpinner();
  assert.equal(pending().length, 0, "no green card or row is on show, so no timer is waiting");
  made.splice(0).forEach(m => m.remove());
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
  assert.match(functionSource(logic, "spinStamp", "slideTopMarks"), /clockText\(age, spinGlyph\(r\.dataset\.id\)\)/);
  assert.match(functionSource(logic, "spinStamp", "slideTopMarks"), /cardPaint\(c, spinGlyph\(id\)\)/);
  assert.match(functionSource(logic, "cardPaint", "spinShown"), /clockText\(spin, text\)/);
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

test("the card's clock is the app's working green, in tabular digits as tall as the marks, and fades in and out with the spinner", () => {
  assert.match(rule(".cardspin.timed"), /color:var\(--green\)/);
  assert.match(rule(".cardspin.timed"), /font:600 var\(--clock-size, calc\(var\(--cardspin-s\) \* \.9\)\)\/var\(--cardspin-s\) var\(--sans\)/);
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
  assert.equal(rules.filter(([sel]) => /swapping/.test(sel)).length, 0, "no clock fades out and in between a frame and a clock any more");
  assert.match(rule(".cardspin"), /transition:opacity var\(--spin-fade\) var\(--gentle\)/);
  assert.match(rule(".cardspin::before"), /font:600 var\(--cardspin-s\)\/var\(--cardspin-s\) var\(--mono\)/);
});

// ---- the colon ------------------------------------------------------------------------------
// the colon switches off and back on once a second, to show the clock is running, on the card's
// top and on the ticket alike: the one timer puts "off" on it for the second half of each second,
// and the sheet turns that into the same 12 percent look the fade reached, at once, with no fade
// in between. it only changes its colour, so it keeps its room and the digits never move.
// the ticket keeps its own ink: green belongs to the card's top, and no rule gives a ticket's clock
// a colour of its own
const colonSheets: Record<string, string> = { "card-tokens.css": SHEET, "page.html": read("page.html") };
for (const [name, sheet] of Object.entries(colonSheets)) {
  test(`${name}: the colon is switched off and on once a second, a hard step, and holds whole with reduced motion`, () => {
    // a page's rules are those of its style blocks, the page's script not being a sheet
    const rulesOnly = /<style/.test(sheet) ? [...sheet.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n") : sheet;
    const body = rulesOnly.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(body, /\.colon\.off\{color:color-mix\(in srgb, currentColor 12%, transparent\)\}/);
    assert.match(body, /@media \(prefers-reduced-motion: reduce\)\{\.colon\.off\{color:inherit\}\}/);
    // no fade, no keyframes, no transition: the switch is a step
    assert.doesNotMatch(body, /clockcolon/, "no keyframes fade the colon any more");
    const colonRules = [...body.matchAll(/([^{}]*\.colon[^{}]*)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2].trim()]);
    // and, in the sheet the paused card's look is in, the paused ticket's and the paused clock's colon standing whole (card-tokens.css)
    const steady = /\.trow\.working\.paused \.colon\.off, \.cardspin\.timed\.paused \.colon\.off/;
    assert.deepEqual(colonRules.map(r => r[0]).filter(r => !steady.test(r)), [".colon.off", ".colon.off"], "the colon has its off look and the reduced-motion rule, and no other but the paused card's steady one");
    assert.ok(colonRules.map(r => r[0]).filter(r => steady.test(r)).length <= 1);
    for (const [, declarations] of colonRules) assert.doesNotMatch(declarations, /animation|transition|opacity|width|margin|padding|font|letter-spacing|display|visibility/,
      "only the colour changes, so the colon keeps its room");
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

// ---- a paused card ------------------------------------------------------------------------
// a handoff stops a card's workers for a moment, and the new conversation takes the work up by itself. the card
// stays green, its clock stands still (greenStop, which the board sets with greenPaused), and the pages draw a
// ticket at rest: a working row with the class "paused", the clock in its time slot in the same form as ever
// ("0:10", never "10m"), and no light across it. the pause and the wake fade by the classes "pausing" and
// "waking", for a card seen working on the list's last draw, and never on a first draw
const { ticketPaused } = sandbox;
const paused = (id: string, extra: Partial<BoardBox> = {}) =>
  working(id, { greenTs: START - 10 * MIN, greenStop: START, greenPaused: START, ...extra });
const classesOf = (row: FakeElement) => row.className.split(/\s+/);

test("ticketPaused is a green card the board says is paused, and no other", () => {
  assert.equal(ticketPaused(paused("pz1")), true);
  assert.equal(ticketPaused(working("pz2", { greenTs: START })), false, "a green card the board has not paused");
  assert.equal(ticketPaused(paused("pz3", { greenPaused: 0 })), false, "0 is the board's not paused");
  assert.equal(ticketPaused(paused("pz4", { bg: false, state: "yours", ball: "you" })), false, "a card that does not work is never paused");
  assert.equal(ticketPaused(paused("pz5", { done: true, state: "done", bg: true })), true, "a card put away while it works is paused too");
});

for (const where of ["desktop", "phone"] as const) {
  test(`${where}: a paused row is a working row at rest, its clock standing still in the form it had, with no light across it`, () => {
    at(0);
    const row0 = PAINT[where]([paused("pr1")], where === "desktop" ? [] : undefined).find(r => r.dataset.id === "pr1")!;
    const names = classesOf(row0);
    assert.ok(names.includes("working") && names.includes("paused"), "working stays, so every working rule stays");
    assert.ok(!names.includes("sweep"), "no light, even for a card that was not green at the last draw");
    assert.ok(!names.includes("pausing") && !names.includes("waking"), "a first draw plays no fade");
    const slot = find(row0, "tage")!;
    assert.equal(slot.textContent, "0:10");
    assert.ok(colonOf(slot), "the clock keeps its colon as an element of its own");
    // an hour on, the clock still reads what it stood at when the card was paused
    at(MIN * 60);
    assert.equal(age(where, paused("pr1")), "0:10", "held, not counting");
    // the card that is not paused counts on
    assert.equal(age(where, working("pr2", { greenTs: START - 10 * MIN })), "1:10");
    assert.ok(!classesOf(PAINT[where]([working("pr3", { greenTs: START })]).find(r => r.dataset.id === "pr3")!).includes("paused"));
  });
}

// the Mac's painter told what was drawn last: the cards green and the cards paused at the list's last draw
// (greenBefore and pausedBefore, which renderCarousel sets after each draw), and with the page's real fade
function pausePainter() {
  const [paint, last] = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode", "agentShown", "settledShown", "pauseRowMotion",
    `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return [paintTicketPane, (green, held) => { greenBefore = green; pausedBefore = held; }];`,
  )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, () => "todo", "none", null, testReady,
    appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown, sandbox.pauseRowMotion);
  return (pool: Partial<BoardBox>[], green: string[] | null, held: string[] | null) => {
    last(green && new Set(green), held && new Set(held));
    const pane = new FakeElement("div");
    paint(pane, pool, "todo");
    return pane.children;
  };
}

test("desktop: a row fades out its green as its card pauses and back as the work carries on, once, and never on a first draw", () => {
  at(0);
  const draw = pausePainter();
  const rowOf = (b: Partial<BoardBox>, green: string[] | null, held: string[] | null) => draw([b], green, held).find(r => r.dataset.id === b.id)!;
  timeouts.clear();
  // pausing: green at the last draw, not paused then, paused now
  const pausing = rowOf(paused("fz1"), ["fz1"], []);
  assert.ok(classesOf(pausing).includes("pausing") && classesOf(pausing).includes("paused") && classesOf(pausing).includes("working"));
  const [timer] = pending();
  assert.ok(timer && timer.ms >= 1100, "the class is taken off once the fades, which run 1053 ms at the longest, have");
  timeouts.clear(); timer.fn();
  assert.ok(!classesOf(pausing).includes("pausing") && classesOf(pausing).includes("paused"), "the fades over, the row rests");
  // none on the list's first draw, for a card already paused, for one not green before, or after a project switch
  for (const [what, green, held] of [["a first draw", null, null], ["already paused", ["fz2"], ["fz2"]], ["not green at the last draw", [], []]] as const) {
    const row0 = rowOf(paused("fz2"), green as string[] | null, held as string[] | null);
    assert.ok(!classesOf(row0).includes("pausing"), what);
    assert.equal(pending().length, 0, what + ": no timer");
  }
  // waking: paused at the last draw, green and not paused now
  const waking = rowOf(working("fz3", { greenTs: START - 600 }), ["fz3"], ["fz3"]);
  assert.ok(classesOf(waking).includes("waking") && classesOf(waking).includes("working") && !classesOf(waking).includes("paused"));
  assert.ok(!classesOf(waking).includes("sweep"), "the work carrying on is no new green: no light");
  timeouts.clear();
  // a paused card that stopped working (a reply came) is no waking: it is a plain row of its new colour
  const yours = rowOf({ id: "fz4", title: "A card", project: "lane", ball: "you", replies: 1, agentTs: START - 600, ts: START - 600, pending: 0, pendingStamps: [], state: "yours" } as Partial<BoardBox>, ["fz4"], ["fz4"]);
  assert.ok(!classesOf(yours).includes("waking") && !classesOf(yours).includes("working"));
  assert.equal(pending().length, 0);
  // a sweep still plays for a card turning green that is not paused
  assert.ok(classesOf(rowOf(working("fz5", { greenTs: START }), [], [])).includes("sweep"));
  timeouts.clear();
});

test("desktop: the cards paused at a draw are the cards the board says are paused, drawn after the list's green", () => {
  const board = HTML.desktop.slice(HTML.desktop.indexOf("function renderCarousel("));
  assert.match(board, /greenBefore = new Set\(state\.boxes\.filter\(b => ticketGreen\(b\)\)\.map\(b => b\.id\)\);\s*pausedBefore = new Set\(state\.boxes\.filter\(b => ticketPaused\(b\)\)\.map\(b => b\.id\)\);/);
});

// the phone's painter, kept across draws so a row is toggled in place, as the page does. tickets is the list's
// element: only the list that is out and still (drawer-settled) fades
function phonePainter() {
  const tickets = { classList: { contains: (name: string) => name === "drawer-settled" && settled } };
  let settled = true;
  const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
    "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
    "agentShown", "settledShown", "tickets", "pauseRowMotion",
    `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
  )(queueState, cardState, h, {}, shortAge, ticketTs, spinGlyph, clockText, "none", testReady, appendOmniRowArt, noop,
    noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown,
    tickets, sandbox.pauseRowMotion);
  const pane = new FakeElement("div");
  return {
    draw: (pool: Partial<BoardBox>[]) => { paint(pane, pool, "todo", noop); return pane.children; },
    settle: (on: boolean) => { settled = on; },
  };
}

test("phone: a row is paused and woken in place, fading only while the list is out and still", () => {
  at(0);
  timeouts.clear();
  const phone = phonePainter();
  const green = (extra: Partial<BoardBox> = {}) => working("ph1", { greenTs: START - 10 * MIN, ...extra });
  const row0 = phone.draw([green()])[0];
  assert.ok(classesOf(row0).includes("working") && !classesOf(row0).includes("paused"));
  const paused1 = phone.draw([green({ greenStop: START, greenPaused: START })])[0];
  assert.equal(paused1, row0, "the same row, toggled in place");
  assert.ok(classesOf(row0).includes("working") && classesOf(row0).includes("paused") && classesOf(row0).includes("pausing"));
  const [timer] = pending();
  assert.ok(timer && timer.ms >= 1100);
  timeouts.clear(); timer.fn();
  assert.ok(!classesOf(row0).includes("pausing") && classesOf(row0).includes("paused"));
  assert.equal(phone.draw([green({ greenStop: START, greenPaused: START })])[0], row0, "a reading that says the same changes nothing");
  assert.equal(pending().length, 0);
  phone.draw([green()]);
  assert.ok(!classesOf(row0).includes("paused") && classesOf(row0).includes("waking") && classesOf(row0).includes("working"));
  const [woke] = pending();
  timeouts.clear(); woke.fn();
  assert.ok(!classesOf(row0).includes("waking"), "the fades over, the row is a working row again");
  // a list that is not out and still (it is coming out, or was shut while the card changed) is cut, not faded
  phone.settle(false);
  phone.draw([green({ greenStop: START, greenPaused: START })]);
  assert.ok(classesOf(row0).includes("paused") && !classesOf(row0).includes("pausing"), "a cut");
  phone.draw([green()]);
  assert.ok(!classesOf(row0).includes("paused") && !classesOf(row0).includes("waking"), "a cut");
  assert.equal(pending().length, 0);
  phone.settle(true);
  // a card that stops working while paused is a plain row of its new colour: no fade
  phone.draw([green({ greenStop: START, greenPaused: START })]);
  timeouts.clear();
  const yours = { id: "ph1", title: "A card", project: "lane", ball: "you", replies: 1, agentTs: START - 60, ts: START - 60, pending: 0, pendingStamps: [], state: "yours" } as Partial<BoardBox>;
  phone.draw([yours]);
  assert.ok(!classesOf(row0).includes("working") && !classesOf(row0).includes("paused") && !classesOf(row0).includes("waking"));
  assert.equal(pending().length, 0);
});

test("a card's clock takes the pause mark when its card is paused, and gives it back when the work carries on", () => {
  at(0);
  timeouts.clear();
  const green: Partial<BoardBox> = { id: "cs1", ts: START, greenTs: START - 10 * MIN, greenStop: START, greenPaused: START, state: "working", bg: true };
  // a clock drawn paused on its first draw rests with the mark and no fade
  const first = spinner("cs1");
  cardSpinning(green); setCardSpinner(first, true, true);
  assert.ok(first.classList.contains("on") && first.classList.contains("paused") && !first.classList.contains("pausing"));
  assert.equal(pending().filter(t => t.ms === 450).length, 0);
  timeouts.clear();
  stopClock();
  // a running clock that is paused fades its mark in, and is labelled for a screen reader
  const spin = spinner("cs2");
  cardSpinning({ ...green, id: "cs2" }); setCardSpinner(spin, true, false);
  assert.ok(spin.classList.contains("on") && !spin.classList.contains("paused"));
  const labels: string[] = [];
  spin.setAttribute = (name: string, value: string) => { if (name === "aria-label") labels.push(value); };
  setCardSpinner(spin, true, true);
  assert.ok(spin.classList.contains("paused") && spin.classList.contains("pausing"));
  assert.deepEqual(labels, ["Paused"]);
  const [fade] = pending();
  assert.equal(fade.ms, 450, "the fade's class is taken off once the mark's 300 ms after 150 have run");
  timeouts.clear(); fade.fn();
  assert.ok(!spin.classList.contains("pausing") && spin.classList.contains("paused"));
  setCardSpinner(spin, true, true);
  assert.equal(pending().length, 0, "the same reading draws nothing");
  // the work carries on: the mark fades out and keeps its room until it has gone
  setCardSpinner(spin, true, false);
  assert.ok(!spin.classList.contains("paused") && spin.classList.contains("waking"), "the mark's room is kept while it fades");
  assert.deepEqual(labels, ["Paused", "working"]);
  const [gone] = pending();
  timeouts.clear(); gone.fn();
  assert.ok(!spin.classList.contains("waking"), "gone, its room goes");
  // a clock that goes out while paused keeps its mark as it fades, and the next one starts as the card is
  setCardSpinner(spin, true, true);
  timeouts.clear();
  setCardSpinner(spin, false, false);
  assert.ok(!spin.classList.contains("on") && spin.classList.contains("paused"), "the mark goes with the clock's own fade");
  setCardSpinner(spin, true, false);
  assert.ok(spin.classList.contains("on") && !spin.classList.contains("paused") && !spin.classList.contains("waking"), "a clock that was off comes on with no mark and no fade");
  timeouts.clear();
  stopClock();
});

test("with reduced motion on, a pause and a wake are cuts: no class to fade by, and no mark kept to fade out", () => {
  at(0);
  timeouts.clear();
  sandbox.matchMedia = () => ({ matches: true });
  try {
    const spin = spinner("cs3");
    cardSpinning({ id: "cs3", ts: START, greenTs: START - 600, state: "working", bg: true }); setCardSpinner(spin, true, false);
    setCardSpinner(spin, true, true);
    assert.ok(spin.classList.contains("paused") && !spin.classList.contains("pausing"));
    setCardSpinner(spin, true, false);
    assert.ok(!spin.classList.contains("paused") && !spin.classList.contains("waking"));
    assert.equal(pending().length, 0);
    const row0 = pausePainter()([paused("rm1")], ["rm1"], [])[0];
    assert.ok(classesOf(row0).includes("paused") && !classesOf(row0).includes("pausing"));
    assert.equal(pending().length, 0);
  } finally { delete sandbox.matchMedia; }
  timeouts.clear();
  stopClock();
});

test("card-tokens.css holds the paused look once: stripes, softer ink, the mark as a mask, the fades and the cuts", () => {
  const css = read("card-tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => {
    const hit = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m => m[1].trim().replace(/\s+/g, " ") === selector);
    assert.ok(hit, `no rule for ${selector}`);
    return hit![2];
  };
  // the look's values, in one place
  const tokens = rule(":root").length ? [...css.matchAll(/:root\{([^{}]*--paused-ink[^{}]*)\}/g)].map(m => m[1]) : [];
  assert.equal(tokens.length, 1, "the paused look's tokens stand in one :root rule");
  assert.match(tokens[0], /--paused-ink:#85827B/);
  assert.match(tokens[0], /--paused-green:#2F6B3C/);
  assert.match(tokens[0], /--paused-stripes:repeating-linear-gradient\(135deg, rgba\(47,107,60,\.09\) 0 1px, transparent 1px 7px\)/);
  assert.match(tokens[0], /--pause-h:\.728em/, "as tall as the digits are drawn: a round digit's height in the face");
  assert.match(tokens[0], /--pause-gap:\.32em; --pause-rsb:\.05em; --pause-lsb:\.06em/);
  assert.match(tokens[0], /rect width='3\.6' height='12' rx='1\.2'.*rect x='6\.4' width='3\.6' height='12' rx='1\.2'/, "the pause mock's two round-cornered bars");
  // the ticket: a working row with the stripes under the fading green, a softer title and clock, and no edge, frame or shade of its own
  const ticket = rule(".trow.working.paused, .trow.working.waking");
  assert.match(ticket, /var\(--paused-stripes\)/);
  assert.match(ticket, /linear-gradient\(var\(--pg\), var\(--pg\)\)/, "the green is the top layer, so it covers the stripes");
  assert.doesNotMatch(ticket, /(?:^|;)\s*(?:border[\w-]*|box-shadow|outline[\w-]*)\s*:/, "no edge, frame, ring or shade");
  assert.equal(rule(".trow.working.paused .ttl"), "color:var(--paused-ink)");
  assert.equal(rule(".trow.working.paused .tmeta .tage"), "color:var(--paused-ink)");
  assert.doesNotMatch(css, /\.trow[^{}]*paused[^{}]*(?:border-left|::before)[^{}]*\{[^{}]*(?:left|border)/, "nothing down the ticket's left side");
  // the mark beside the time on a ticket, and after the minutes in the card's clock: a mask in the working green, never a control
  const tick = rule(".trow.working.paused .tage::before, .trow.working.waking .tage::before");
  assert.match(tick, /background:var\(--paused-green\)/);
  assert.match(tick, /mask:var\(--pause-mark\)/);
  assert.match(tick, /height:var\(--pause-h\)/);
  assert.match(tick, /margin-right:calc\(var\(--pause-gap\) - var\(--pause-lsb\)\)/, "the digits stand at the row's right edge and keep their place");
  assert.match(tick, /content:"" \/ "Paused"/, "a screen reader says Paused before the time");
  const clock = rule(".cardspin.timed.paused::after, .cardspin.timed.waking::after");
  assert.match(clock, /margin-left:calc\(var\(--pause-gap\) - var\(--pause-rsb\)\)/);
  assert.match(clock, /mask:var\(--pause-mark\)/);
  assert.match(css, /\.topbar > \.cardspin\.timed:is\(\.paused, \.waking\),[^{}]*\{\s*margin-right:calc\(var\(--gap-ink\) \/ 2\);?\s*\}/, "the mark has no side room, so the clock does not give back a digit's");
  // the colon stands still beside the mark, and the clock takes no presses
  assert.match(css, /\.trow\.working\.paused \.colon\.off, \.cardspin\.timed\.paused \.colon\.off\{color:inherit\}/);
  assert.match(rule(".cardspin"), /pointer-events:none/);
  // the fades: the picked "fade", speed 1, base 600 ms
  assert.equal(rule(".trow.working.pausing"), "animation:pause-green 780ms ease");
  assert.equal(rule(".trow.working.pausing .ttl"), "animation:pause-title 780ms ease 273ms backwards");
  assert.equal(rule(".trow.working.pausing .tmeta .tage"), "animation:pause-age 780ms ease 273ms backwards");
  assert.equal(rule(".trow.working.pausing .tage::before"), "animation:pause-tick-in 300ms ease 150ms backwards");
  assert.equal(rule(".cardspin.pausing::after"), "animation:pause-mark-in 300ms ease 150ms backwards");
  assert.equal(rule(".trow.working.waking"), "animation:wake-green 600ms ease forwards");
  assert.equal(rule(".trow.working.waking .tage::before"), "animation:pause-tick-out 300ms ease forwards");
  assert.equal(rule(".cardspin.waking::after"), "animation:pause-mark-out 300ms ease forwards");
  assert.match(css, /@property --pg\{syntax:"<color>"; inherits:false; initial-value:transparent\}/);
  // with reduced motion on, every change is a cut
  const still = /@media \(prefers-reduced-motion: reduce\)\{([^@]*?\.trow\.working\.pausing[^@]*)\}\s*(?=\n|$|@|\.)/.exec(css);
  assert.ok(still, "a reduced-motion rule for the fades");
  assert.match(still![1], /animation:none/);
  assert.doesNotMatch(read("card-tokens.css"), /#432BFF/i, "no purple");
});

// ---- the page view -----------------------------------------------------------------------
// page.html loads no card-logic.js, so its rows carry their own copy of the clock: the same
// constant and the same functions, character for character, and the page's own one timeout,
// which runs only while the list is on show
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
  for (const [from, to] of [["const CLOCK_BLINK_MS = ", "\n"], ["function greenClock(since, now){", "\n}\n"],
                            ["const CLOCK_TEXT = ", "\n"], ["function colonLit(){", "\n"],
                            ["function colonSync(colon){", "\n}\n"], ["function clockText(el, text){", "\n}\n"],
                            ["function spinBlink(){", "\n}\n"]] as const)
    assert.equal(copyOf(PAGE, from, to), copyOf(LOGIC_SOURCE, from, to));
});

// the page's clock block, run as the page runs it, on the test's own clock and timeouts
const pageStart = PAGE.indexOf("const CLOCK_BLINK_MS = ");
const pageEnd = PAGE.indexOf("\nfunction renderCarousel(", pageStart);
const pageBlock = pageStart >= 0 && pageEnd > pageStart ? PAGE.slice(pageStart, pageEnd) : "";
let pageRows: ReturnType<typeof row>[] = [];
let docview = false;   // body.docview: the page view, which keeps the list hidden
const pageTimeouts = new Map<number, { fn: () => void; ms: number }>();
let pageTimeoutId = 0, pageIntervals = 0;
const pageHeard: Record<string, (() => void)[]> = {};
const pageDocument = {
  hidden: false,
  body: { classList: { contains: (name: string) => docview && name === "docview" } },
  addEventListener: (type: string, fn: () => void) => { (pageHeard[type] ||= []).push(fn); },
  querySelector: (sel: string) => sel === "#tiklist .trow.working" ? pageRows[0] || null : null,
  querySelectorAll: (sel: string) => sel === "#tiklist .trow.working" ? pageRows : [],
  createTextNode: (text: string) => new FakeText(text),
};
const pageBox: Record<string, unknown> = {
  h,
  document: pageDocument,
  setTimeout: (fn: () => void, ms: number) => { pageTimeouts.set(++pageTimeoutId, { fn, ms }); return pageTimeoutId; },
  clearTimeout: (id: number) => { pageTimeouts.delete(id); },
  setInterval: () => { pageIntervals++; return 1; },
  requestAnimationFrame: () => 1,
  Date: FakeDate,
};
vm.createContext(pageBox);
vm.runInContext(pageBlock, pageBox);
const page: { greenClock: (since: number | undefined, now: number) => string; spinNote: (b: Partial<BoardBox>) => void;
              spinGlyph: (id: string) => string; syncSpinner: () => void; clockText: (el: FakeElement, text: string) => void;
              spinBlink: () => void } = pageBox as never;
const pagePending = () => [...pageTimeouts.values()];
const pageTick = (seconds: number) => {
  at(seconds);
  const [timer] = pagePending();
  assert.ok(timer, "the page keeps a timeout to run");
  pageTimeouts.clear();
  timer.fn();
};
const pageHear = (type: string) => { for (const fn of pageHeard[type] || []) fn(); };
const pageStop = () => { pageRows = []; page.syncSpinner(); assert.equal(pagePending().length, 0, "no green row, no timeout"); };

test("the page view counts the same clock as the board, to the second", () => {
  assert.ok(pageBlock, "the page's clock was not found");
  assert.equal(vm.runInContext("CLOCK_BLINK_MS", pageBox), BLINK_MS);
  assert.doesNotMatch(pageBlock, /SPIN_FRAMES|GREEN_SPIN_SECS|setInterval|spinFrame|spinTick = 0/, "the page keeps no frame, no threshold and no interval");
  const since = [START, START - 1234, undefined, 0, NaN, START + 500];
  for (const from of since)
    for (const seconds of [0, 1, 59, 60, 119, 119.9, 120, 179, 180, 47 * 60, 59 * 60 + 59, 3600, 3900, 23 * 3600 + 59 * 60, 100 * 3600, 123 * 3600 + 45 * 60])
      assert.equal(page.greenClock(from, START + seconds), greenClock(from, START + seconds), `${from} after ${seconds} s`);
});

test("the page view's row shows the clock from 0:00, moving with no redraw, its colon switched by the one timeout", () => {
  pageRows = [row("g1")];
  at(0.1);
  page.spinNote({ id: "g1", greenTs: START } as Partial<BoardBox>);
  page.clockText(pageRows[0].age, page.spinGlyph("g1"));
  assert.equal(pageRows[0].age.textContent, "0:00", "0:00 the moment the card turns green");
  page.syncSpinner();
  assert.equal(pagePending().length, 1, "a green row starts the page's one timeout");
  assert.equal(pagePending()[0].ms, 400, "woken on the half second of the wall clock");
  assert.equal(pageIntervals, 0);
  const colon = colonOf(pageRows[0].age)!;
  assert.ok(colon, "the colon is an element of its own, as on the board");
  assert.ok(!off(colon), "on in the first half of the second");
  pageTick(0.5);
  assert.ok(off(colon), "off in the second half");
  assert.equal(pagePending()[0].ms, 500);
  pageTick(1);
  assert.ok(!off(colon), "on again at the turn of the second");
  pageTick(60);
  assert.equal(pageRows[0].age.textContent, "0:01");
  pageTick(65 * MIN);
  assert.equal(pageRows[0].age.textContent, "1:05");
  pageTick(23 * 3600 + 59 * 60);
  assert.equal(pageRows[0].age.textContent, "23:59");
  assert.equal(colonOf(pageRows[0].age), colon, "the colon is not drawn again as the minutes turn");
  pageTick(33 * 3600 + 57 * MIN);
  assert.equal(pageRows[0].age.textContent, "33:57");
  // a card the board gave no date to counts from the moment the page first drew it
  pageRows = [row("g2")];
  page.spinNote({ id: "g2" } as Partial<BoardBox>);
  pageTick(48 * 3600);
  assert.equal(pageRows[0].age.textContent, "0:00");
  pageTick(48 * 3600 + 5 * MIN);
  assert.equal(pageRows[0].age.textContent, "0:05");
  // the board says no card is green: the timeout lets go
  pageRows = [];
  pageTick(48 * 3600 + 5 * MIN + 1);
  assert.equal(pagePending().length, 0, "with no green row no timeout is set again");
});

test("the page view runs no timer in the page view or while hidden, and starts when the list is shown", () => {
  at(0);
  pageRows = [row("g5")];
  page.spinNote({ id: "g5", greenTs: START } as Partial<BoardBox>);
  // the page view: body.docview keeps the list's stage hidden, so no timer runs behind it
  docview = true;
  page.syncSpinner();
  assert.equal(pagePending().length, 0, "no timeout runs in the page view");
  assert.equal(pageIntervals, 0);
  docview = false;
  page.syncSpinner();
  assert.equal(pagePending().length, 1, "the list on show starts it");
  assert.ok(pageHeard.visibilitychange?.length, "the page hears when it is hidden and shown");
  pageDocument.hidden = true;
  pageHear("visibilitychange");
  assert.equal(pagePending().length, 0, "hidden: nothing runs");
  at(7 * MIN);
  assert.equal(pageRows[0].age.textContent, "0:00", "and nothing is written");
  pageDocument.hidden = false;
  pageHear("visibilitychange");
  assert.equal(pagePending().length, 1, "shown again: the timer starts again");
  assert.equal(pageRows[0].age.textContent, "0:07", "with the right digits");
  // a wake that finds the list gone from view sets no next wake
  docview = true;
  pageTick(8 * MIN);
  assert.equal(pagePending().length, 0);
  assert.equal(pageRows[0].age.textContent, "0:07");
  docview = false;
  pageStop();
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
  assert.equal(page.spinGlyph("g3"), "0:00", "a card that is not green keeps no hold: it counts from first sight");
});

test("the page view draws each green row from its date, and notes every card's date as it draws", () => {
  const painter = copyOf(PAGE, "function renderCarousel(state){", "\n  if (tik.dataset.sig !== sig){");
  assert.ok(painter.indexOf("spinNote(b)") > 0 && painter.indexOf("spinNote(b)") < painter.indexOf("const sig = "),
    "the dates are read before the signature decides that nothing is drawn again");
  assert.match(PAGE, /clockText\(ageSpan, busy \? spinGlyph\(b\.id\) : shortAge\(b\.agentTs\)\)/);
  assert.doesNotMatch(PAGE, /SPIN_FRAMES\[spinFrame\]\)\)/, "no row is stamped with a bare frame");
});
