// What the desktop board's ticket list (index.html, paintTicketPane) does to a
// section when the board is read again, checked without a browser. The rows are
// kept by card, as the phone's list keeps its own: a reading draws again only the
// rows whose face changed (its colour, title, agent, marks) and leaves every other
// row's node where it stands. The open card's mark and each row's age are not part
// of the signature: they are written in place, on every reading, so a step through
// the list and an age turning over ("now", "5m", "3h", "2d") draw nothing again. The
// real paintTicketPane runs over a fake section with card-logic.js's own shortAge,
// ticketTs, queueState and testReady on a clock the test turns. Nothing here
// renders a pixel.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HTML = read("index.html");

// how many times a node's text was written, for the age written in place
let textWrites = 0;
// ---- a small document -------------------------------------------------------------
class FakeElement {
  declare tagName: string;
  declare className: string;
  declare dataset: Record<string, string>;
  declare style: Record<string, string>;
  declare children: FakeElement[];
  declare parentElement: FakeElement | null;
  declare scrollTop: number;
  declare reveals?: number;
  declare _text: string;
  declare classList: TicketRowClassList;
  declare animations: { playState: string }[];
  constructor(tag: string, className = "", text = "") {
    this.tagName = String(tag).toUpperCase();
    this.className = className || "";
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parentElement = null;
    this.scrollTop = 0;
    this.animations = [];
    this._text = String(text ?? "");
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      add: (...n) => { this.className = [...new Set([...names(), ...n])].join(" "); },
      remove: (...n: string[]) => { this.className = names().filter(x => !n.includes(x)).join(" "); },
      contains: n => names().includes(n),
      toggle: (n, force) => {
        const want = force === undefined ? !names().includes(n) : !!force;
        this.className = (want ? [...new Set([...names(), n])] : names().filter(x => x !== n)).join(" ");
        return want;
      },
    };
  }
  get textContent() { return this._text; }
  set textContent(v: unknown) { this._text = String(v ?? ""); this.children = []; textWrites++; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling(): FakeElement | null { const kin = this.parentElement?.children; return kin ? kin[kin.indexOf(this) + 1] || null : null; }
  remove() {
    if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  insertBefore(child: FakeElement, ref: FakeElement | null) {
    child.remove();
    child.parentElement = this;
    if (ref) this.children.splice(this.children.indexOf(ref), 0, child); else this.children.push(child);
    return child;
  }
  appendChild(child: FakeElement) { child.remove(); child.parentElement = this; this.children.push(child); return child; }
  replaceChild(next: FakeElement, prev: FakeElement) {
    this.children[this.children.indexOf(prev)] = next;
    next.parentElement = this; prev.parentElement = null;
    return prev;
  }
  setAttribute() {}
  addEventListener() {}
  get offsetHeight() { return 64; }
  getBoundingClientRect() {
    const top = (this.parentElement ? this.parentElement.children.indexOf(this) : 0) * 72 - (this.parentElement?.scrollTop || 0);
    return { left: 0, right: 300, width: 300, top, bottom: top + 64, height: 64 };
  }
  querySelector(selector: string) {
    if (selector !== ".trow.on") throw new Error(`unsupported selector: ${selector}`);
    return this.children.find(c => c.classList.contains("trow") && c.classList.contains("on")) || null;
  }
  scrollIntoView() { if (this.parentElement) this.parentElement.reveals = (this.parentElement.reveals || 0) + 1; }
  // a glide (glideFrom) plays on the row's own animation: kept here until the test lets it land
  animate(_frames: unknown, _options: unknown) { const run = { playState: "running" }; this.animations.push(run); return run; }
}
const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);
const noop = () => {};

// card-logic.js on a clock the test turns, so shortAge reads the same now as
// the rows are drawn with
const clock = { now: Date.UTC(2026, 9, 12, 12, 0, 0) };
class ClockDate extends Date { static override now() { return clock.now; } }
const sandbox: TicketLogicSandbox = {
  Date: ClockDate,
  document: { createElement: tag => new FakeElement(tag), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: new FakeElement("body") },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {}, getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { cardState, queueState, testReady, appendOmniRowArt, shortAge, ticketTs, glideFrom } = sandbox;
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
// the board's real painter, with the page's globals handed in. seen holds what
// the reader has read of each card; selected is the open card
function painter({ seen = {}, selected = "none", task = null }: { seen?: Record<string, number>; selected?: string; task?: string | null } = {}) {
  // the painter reads the same clock, should it ever read the time itself
  return new Function("Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "select", "onFold", "unfoldTicket", "questionRows", "questionNode",
    "agentShown", "settledShown", "glideFrom", "rowGlides", `${functionSource(HTML, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
  )(ClockDate, queueState, cardState, h, seen, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => "done", selected, task, testReady,
    appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown, glideFrom, rowGlides);
}

// a section that counts its rebuilds: each rebuild writes a new data-sig
function section() {
  const pane = new FakeElement("div");
  let sig = pane.dataset.sig, rebuilds = 0;
  return {
    pane,
    paint(paint: (pane: FakeElement, pool: Partial<BoardBox>[], view: string) => void, pool: Partial<BoardBox>[], view = "done") {
      paint(pane, pool, view);
      if (pane.dataset.sig !== sig) { rebuilds++; sig = pane.dataset.sig; return true; }
      return false;
    },
    get rebuilds() { return rebuilds; },
  };
}

const NOW = () => clock.now / 1000;
const MIN = 60, HOUR = 3600, DAY = 86400;
const done = (n: number, ageSec: number): Partial<BoardBox> => ({ id: "m" + n, title: "Card " + n, project: "lane", ball: "you", bg: false, writing: false,
  task: "", pending: 0, pendingStamps: [], replies: 1, agent: "claude", done: true, state: "done", agentTs: NOW() - ageSec });
const ages = (pane: FakeElement) => pane.children.map(r => r.children[0].children.find(c => c.className === "tmeta")!.children[0].textContent);

test("the same rows with only minutes passing keep their signature and their nodes while no shown age changes", () => {
  // ages chosen so no row crosses an hour or a day in the next five minutes
  const pool = [done(1, 3 * HOUR + 20 * MIN), done(2, 5 * DAY + 2 * HOUR), done(3, 7 * HOUR + 1 * MIN), done(4, 2 * DAY + 10 * HOUR)];
  const s = section(), paint = painter();
  assert.equal(s.paint(paint, pool), true, "the first paint draws the section");
  const first = s.pane.dataset.sig, rows = [...s.pane.children];
  assert.deepEqual(ages(s.pane), ["3h", "5d", "7h", "2d"]);
  textWrites = 0;
  for (let step = 0; step < 250; step++) {   // 250 polls at 1.2 s: five minutes
    clock.now += 1200;
    assert.equal(s.paint(paint, pool), false, `no rebuild at ${step * 1.2} s`);
  }
  assert.equal(s.pane.dataset.sig, first);
  assert.equal(textWrites, 0, "nothing was written");
  assert.ok(s.pane.children.every((r, i) => r === rows[i]), "the rows on screen are the very same nodes");
});

test("a row's shown age turning over is written in place, and draws nothing again", () => {
  // the third row is 3h59m30s old: it reads 4h thirty seconds from now
  const pool = [done(1, 2 * DAY), done(2, 6 * HOUR + 10 * MIN), done(3, 4 * HOUR - 30)];
  const s = section(), paint = painter();
  s.paint(paint, pool);
  const rows = [...s.pane.children];
  assert.deepEqual(ages(s.pane), ["2d", "6h", "3h"]);
  clock.now += 25 * 1000;
  assert.equal(s.paint(paint, pool), false);
  assert.deepEqual(ages(s.pane), ["2d", "6h", "3h"]);
  clock.now += 10 * 1000;
  textWrites = 0;
  assert.equal(s.paint(paint, pool), false, "3h to 4h is no change to the rows");
  assert.deepEqual(ages(s.pane), ["2d", "6h", "4h"], "and the reader sees it");
  assert.equal(textWrites, 1, "one age written");
  assert.ok(s.pane.children.every((r, i) => r === rows[i]));
  // the clock's own pass (drawClock) finds the same ages in the section's list
  const entries = (s.pane as unknown as { ages: { id: string; text: string }[] }).ages;
  assert.deepEqual(entries.map(e => e.id + e.text), ["m12d", "m26h", "m34h"]);
});

test("a row under an hour old still reads each minute", () => {
  const pool = [done(1, 30), done(2, 5 * DAY)];
  const s = section(), paint = painter();
  s.paint(paint, pool);
  const rows = [...s.pane.children];
  assert.deepEqual(ages(s.pane), ["now", "5d"]);
  clock.now += 31 * 1000;
  s.paint(paint, pool);
  assert.deepEqual(ages(s.pane), ["1m", "5d"]);
  for (let m = 2; m <= 59; m++) {
    clock.now += 30 * 1000;
    s.paint(paint, pool);
    assert.equal(ages(s.pane)[0], (m - 1) + "m", `still inside minute ${m - 1}`);
    clock.now += 30 * 1000;
    s.paint(paint, pool);
    assert.equal(ages(s.pane)[0], m + "m");
  }
  clock.now += 60 * 1000;
  s.paint(paint, pool);
  assert.equal(ages(s.pane)[0], "1h", "59m to 1h");
  clock.now += 30 * MIN * 1000;
  textWrites = 0;
  s.paint(paint, pool);
  assert.equal(textWrites, 0, "an hour-old row keeps 1h for the rest of the hour");
  assert.ok(s.pane.children.every((r, i) => r === rows[i]), "no row was drawn again");
});

test("a section the size of the person's Done is never drawn again by time passing, and writes only the ages that changed", () => {
  // 411 done rows aged a few hours to two months, spread by the second
  const pool = Array.from({ length: 411 }, (_, i) => done(i + 1, 2 * HOUR + (i * 15013) % (60 * DAY)));
  const s = section(), paint = painter();
  s.paint(paint, pool);
  const rows = [...s.pane.children];
  let changes = 0, polls = 0, shown = pool.map(b => shortAge(ticketTs(b)));
  textWrites = 0;
  for (let t = 0; t < 10 * MIN; t += 1.2) {   // ten minutes of 1.2 s polls
    clock.now += 1200; polls++;
    assert.equal(s.paint(paint, pool), false, "the section is not drawn again");
    const now = pool.map(b => shortAge(ticketTs(b)));
    changes += now.filter((a, i) => a !== shown[i]).length;
    shown = now;
    assert.deepEqual(ages(s.pane), now, "every age reads what shortAge says now");
  }
  assert.equal(textWrites, changes, "one write for each age that turned over, and none else");
  assert.ok(changes < polls / 5, `${changes} writes in ${polls} polls`);
  assert.ok(s.pane.children.every((r, i) => r === rows[i]), "the rows on screen are the very same nodes");
});

test("everything else a row shows still draws it again, and only that row", () => {
  const base: () => Partial<BoardBox>[] = () => [done(1, 3 * HOUR), { ...done(2, 3 * HOUR), done: false, state: "yours" }, done(3, 9 * HOUR)];
  const s = section(), paint = painter();
  s.paint(paint, base(), "todo");
  const cases: Record<string, (p: Partial<BoardBox>[]) => void> = {
    "a title": p => { p[1].title = "Renamed"; },
    "the ball": p => { p[1].ball = "me"; },
    "a job working": p => { p[1].bg = true; },
    "a claim": p => { p[1].writing = true; },
    "a queued message": p => { p[1].pending = 1; },
    "the testing marker": p => { p[1].testing = true; },
    // the board can turn a row green with none of the flags above moving: a
    // due card (deferred wears working's green) or a progress note
    "the board's state alone": p => { p[1].state = "working"; },
  };
  let before = s.pane.dataset.sig;
  for (const [what, change] of Object.entries(cases)) {
    const rows = [...s.pane.children];
    const pool = base(); change(pool);
    assert.equal(s.paint(paint, pool, "todo"), true, what);
    assert.ok(s.pane.children[1] !== rows[1] && s.pane.children[0] === rows[0] && s.pane.children[2] === rows[2], what + ": only its row is drawn again");
    assert.equal(s.paint(paint, base(), "todo"), true, what + " undone");
    assert.equal(s.pane.dataset.sig, before);
  }
  // the order and a row gone move rows and draw none again
  const rows = [...s.pane.children];
  const swapped = base().reverse();
  assert.equal(s.paint(paint, swapped, "todo"), true, "the order");
  assert.deepEqual(s.pane.children.map(r => r.dataset.id), ["m3", "m2", "m1"]);
  assert.ok(s.pane.children.every(r => rows.includes(r)), "the same nodes, moved");
  assert.equal(s.paint(paint, swapped.slice(1), "todo"), true, "a row gone");
  assert.deepEqual(s.pane.children.map(r => r.dataset.id), ["m2", "m1"]);
  // and the state alone recolours the row, as the minute used to within a minute
  const green = base(); green[1].state = "working";
  s.paint(paint, green, "todo");
  assert.ok(s.pane.children[1].classList.contains("working"));
  assert.equal(ages(s.pane)[1], SPIN[0], "a working row shows the spinner, which turns on its own timer");
  clock.now += 2 * HOUR * 1000;
  s.paint(paint, green, "todo");
  assert.equal(ages(s.pane)[0], "5h", "the done row went 3h to 5h, written in place");
});

test("the open card's mark moves between rows with no signature change, and the selected task still draws the section", () => {
  const pool = [done(1, 3 * HOUR), done(2, 4 * HOUR)];
  const s = section();
  s.paint(painter(), pool);
  const rows = [...s.pane.children], sig = s.pane.dataset.sig;
  assert.equal(s.paint(painter({ selected: "m2" }), pool), false, "a selection leaves the signature alone");
  assert.ok(s.pane.children[1].classList.contains("on") && !s.pane.children[0].classList.contains("on"));
  assert.ok(s.pane.children.every((r, i) => r === rows[i]), "no row is drawn again");
  assert.equal(s.paint(painter({ selected: "m1" }), pool), false);
  assert.ok(s.pane.children[0].classList.contains("on") && !s.pane.children[1].classList.contains("on"), "the mark left the other row");
  assert.equal(s.pane.dataset.sig, sig);
  assert.equal(s.paint(painter({ selected: "none" }), pool), false);
  assert.ok(s.pane.children.every(r => !r.classList.contains("on")), "no card open, no row marked");
  assert.equal(s.paint(painter({ selected: "m2", task: "t1" }), pool), true, "a selected task");
  assert.equal(s.paint(painter({ selected: "m2", task: "t1", seen: { m1: 1 } }), pool), true, "a read mark");
  assert.equal(s.paint(painter({ selected: "m2", task: "t1", seen: { m1: 1 } }), pool), false, "nothing new");
  // no agent's name is on a ticket, so a card's agent or the lane's agent draws nothing again
  pool[1].agent = "codex";
  assert.equal(s.paint(painter({ selected: "m2", task: "t1", seen: { m1: 1 } }), pool, "done"), false, "the agent's name is not on the row");
});

test("a rebuild keeps the section's scroll and glides the rows that moved", () => {
  const pool = Array.from({ length: 12 }, (_, i) => done(i + 1, (i + 2) * DAY));
  const s = section(), paint = painter();
  s.paint(paint, pool);
  s.pane.reveals = 0;
  s.pane.scrollTop = 300;
  clock.now += 1200;
  assert.equal(s.paint(paint, pool), false);
  assert.equal(s.pane.scrollTop, 300);
  const rows = [...s.pane.children];
  const moved = [pool[5], ...pool.slice(0, 5), ...pool.slice(6)];   // the sixth card rises to the top
  assert.equal(s.paint(paint, moved), true);
  assert.equal(s.pane.scrollTop, 300, "the reader's place in the section is kept");
  assert.equal(s.pane.reveals, 0, "an ordinary rebuild reveals nothing");
  assert.ok(s.pane.children.every(r => rows.includes(r)), "the rows are the same nodes, moved");
  const glides = s.pane.children.filter(r => r.animations.length).map(r => r.dataset.id);
  assert.deepEqual(glides, ["m6", "m1", "m2", "m3", "m4", "m5"], "the rows that changed place glide; the rest stay put");
  assert.ok(s.pane.children.every(r => !r.style.transform && !r.style.translate), "the glide leaves the transform to the selected row's lift");
});

test("a newly selected row is revealed in the section on show, once, and the mark set at the click does not reveal it again", () => {
  const pool = Array.from({ length: 12 }, (_, i) => done(i + 1, (i + 2) * DAY));
  const s = section();
  s.paint(painter(), pool);
  s.pane.reveals = 0;
  s.paint(painter({ selected: "m9" }), pool);
  assert.equal(s.pane.children[8].classList.contains("on"), true);
  assert.equal(s.pane.reveals, 1, "a selection new to this render is revealed");
  s.paint(painter({ selected: "m9" }), pool);
  assert.equal(s.pane.reveals, 1, "and not again");
  // select() flips the row's class at the click and reveals it itself
  s.pane.children[3].classList.add("on");
  s.pane.children[8].classList.remove!("on");
  s.paint(painter({ selected: "m4" }), pool);
  assert.equal(s.pane.reveals, 1, "a row already marked is not revealed by the reading");
  assert.equal(s.pane.children.filter(r => r.classList.contains("on")).length, 1);
});

// a card leaves the list and the rows under it glide up; the board's reading of
// that move lands while they are still gliding. a row taken out and put back
// then started its glide over from where the page last drew it, which trails the
// screen, and the ticket dropped back down before it rose again
test("a reading that lands mid-glide keeps the gliding rows and their glide", () => {
  const todo: () => Partial<BoardBox>[] = () => Array.from({ length: 6 }, (_, i) => ({ ...done(i + 1, (i + 2) * DAY), done: false, state: "yours" }));
  const s = section();
  s.paint(painter({ selected: "m2" }), todo(), "todo");
  // the second card is moved away while it is open: the list loses it at once
  s.paint(painter({ selected: "m2" }), todo().filter(b => b.id !== "m2"), "todo");
  const still = s.pane.children[0], gliding = s.pane.children.slice(1);
  assert.deepEqual(gliding.map(r => r.dataset.id), ["m3", "m4", "m5", "m6"]);
  assert.ok(gliding.every(r => r.animations.length === 1), "the rows under it glide up");
  assert.equal(still.animations.length, 0, "the row above it stays put");
  // the reading: the next card is open now and two titles have changed, one in a gliding row
  const reading = todo().filter(b => b.id !== "m2");
  reading[2].title = "Renamed while gliding";
  reading[0].title = "Renamed at rest";
  assert.equal(s.paint(painter({ selected: "m3" }), reading, "todo"), true, "the reading is drawn");
  assert.ok(s.pane.children.slice(1).every((r, i) => r === gliding[i]), "the gliding rows are the very same nodes");
  assert.ok(gliding.every(r => r.animations.length === 1 && r.animations[0].playState === "running"), "their glide is left running, not started over");
  assert.ok(gliding[0].classList.contains("on"), "the open card's row is marked");
  assert.equal(gliding[1].children[0].children.find(c => c.className === "ttl")!.textContent, "Renamed while gliding");
  assert.notEqual(s.pane.children[0], still, "a row at rest that changed is drawn anew, as before");
  // once the glide has landed, a reading draws again only the rows that changed
  for (const r of s.pane.children) for (const run of r.animations) run.playState = "finished";
  const after = [...s.pane.children];
  reading[3].title = "Renamed after the glide";
  assert.equal(s.paint(painter({ selected: "m4" }), reading, "todo"), true);
  assert.ok(s.pane.children.every((r, i) => (r === after[i]) === (i !== 3)), "only the changed row at rest is drawn anew");
});

// a card a handoff pauses stays green: the board holds its clock still and says since when it is paused
// (greenPaused). the row is a working row that rests in a look of its own (card-tokens.css), so the paused
// bit is in the row's face: pausing and waking draw that one row again and leave the others where they stand
test("a card the board pauses, or wakes, draws its row again as a working row that rests, and only that row", () => {
  const green = (n: number, extra: Partial<BoardBox> = {}): Partial<BoardBox> => ({ ...done(n, 3 * HOUR), done: false, state: "working", bg: true, greenTs: NOW() - 10 * MIN, ...extra });
  const pool = (extra: Partial<BoardBox> = {}) => [done(1, 3 * HOUR), green(2, extra), done(3, 9 * HOUR)];
  const s = section(), paint = painter();
  s.paint(paint, pool(), "todo");
  const rows = [...s.pane.children];
  assert.ok(rows[1].classList.contains("working") && !rows[1].classList.contains("paused"));
  const held = { greenStop: NOW() - 5, greenPaused: NOW() - 5 };
  assert.equal(s.paint(paint, pool(held), "todo"), true, "the paused bit changes the face");
  const paused = [...s.pane.children];
  assert.ok(paused[0] === rows[0] && paused[2] === rows[2], "the other rows stay where they stand");
  assert.notEqual(paused[1], rows[1], "its row is drawn again");
  assert.ok(paused[1].classList.contains("working") && paused[1].classList.contains("paused"), "working stays, so every working rule stays");
  assert.ok(!paused[1].classList.contains("sweep"), "no light crosses a paused row");
  assert.equal(s.paint(paint, pool(held), "todo"), false, "a reading that says the same keeps the row");
  assert.equal(s.paint(paint, pool({ greenStop: NOW() - 5, greenPaused: NOW() - 1 }), "todo"), false, "a later stamp is the same pause");
  assert.equal(s.paint(paint, pool(), "todo"), true, "the work carries on: the row is drawn again");
  assert.ok(s.pane.children[1].classList.contains("working") && !s.pane.children[1].classList.contains("paused"));
  // a greenPaused of 0 is the board's "not paused"
  assert.equal(s.paint(paint, pool({ greenPaused: 0 }), "todo"), false);
  // a card that does not work is never a paused row, whatever the reading carries
  const idle = pool(); idle[0].greenPaused = NOW();
  s.paint(paint, idle, "todo");
  assert.ok(!s.pane.children[0].classList.contains("paused") && !s.pane.children[0].classList.contains("working"));
});
