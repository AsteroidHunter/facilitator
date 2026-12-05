// The cover over the board while a Chrome-version board moves into the Mac app (appMoveView and its
// words in card-logic.js, the board's readings handing it appMove, and its own watch of GET
// /app-move). It covers the board at once with the "Facilitator is now a Mac app!" block over one
// line naming the step and one bar, and cannot be dismissed while the move runs: Escape does
// nothing, and no key or press reaches the board. After the app opens, the line says the cards and
// settings are moving in, until the port answers with the app's board, which turns this window
// away (401), and the cover ends on its last message with no buttons; nothing answering for 90
// seconds says it is taking a while. A failure says why, with Try again and Close (Close alone
// when the app has a board of its own): Close puts that run away, here and on every page of the
// board in the browser (localStorage "appmoveclosed"), and a new run covers the board again.
// Run in a vm with a few fake elements and a hand-turned clock; nothing here asks a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");

// the words, exactly, as approved; the step lines end with no full stop
const W1 = "Facilitator is now a Mac app!";
const W2 = [
  "This is the biggest update yet and it brings:",
  "- Natively run agents: you no longer need to manually run Claude or codex on the terminal!",
  "- Reminders and follow-ups: ask an agent to remind you at a set time, or to start something once another card's work is done, and the board makes it happen.",
  "- Automatic handoffs: when an agent's conversation fills up, it writes a handoff doc and a fresh agent carries on right where it left off.",
].join("\n");
const LINES = {
  downloading: "Downloading the Facilitator app",
  checking: "Checking the app's signature",
  installing: "Putting Facilitator in your Applications folder",
  opening: "Opening Facilitator",
  moving: "Moving your cards and settings into the app",
  slow: "This is taking a while. If Facilitator did not open, open it from your Applications folder.",
};
const FINAL_TITLE = "Your board is in the Facilitator app";
const FINAL_LINE = "Open Facilitator from your Applications folder from now on. This window no longer shows the board, so you can close it.";
const FAILED = "Moving into the app failed";
const WHY: Record<string, string> = {
  network: "The Facilitator app could not be downloaded. Check that the Mac is connected to the internet, then try again.",
  server: "The Facilitator app could not be downloaded, because the download site did not answer properly. Try again in a few minutes.",
  checksum: "The download of the Facilitator app did not match its fingerprint, so none of it was kept. Try again.",
  disk: "There is not enough free space on the Mac for the Facilitator app. Free up some space, then try again.",
  signature: "The downloaded app is not signed by Facilitator's developer, so none of it was kept. Try again.",
  install: "The Facilitator app could not be put in your Applications folder. Try again.",
  "other-app": "Your Applications folder already holds a different app named Facilitator, so nothing was installed. Move it to the Trash, then try again.",
  "holds-board": "The Facilitator app on this Mac already has a board of its own, so this board was not moved into it.",
  open: "Facilitator is in your Applications folder but did not open. Try again.",
  closed: "Facilitator closed before it moved your board in. Try again to open it.",
  move: "Facilitator could not move your board in. Its window says why and has its own Try again.",
  other: "The Facilitator app could not be set up. Try again.",
};

function fakeEvent(fields: Partial<SetupViewFakeEvent> = {}): SetupViewFakeEvent {
  const e = { stopped: false, prevented: false, ...fields } as SetupViewFakeEvent;
  e.stopPropagation = () => { e.stopped = true; };
  e.preventDefault = () => { e.prevented = true; };
  return e;
}

function fakeDocument() {
  const doc = { activeElement: null, listeners: {} } as SetupViewFakeDocument;
  doc.addEventListener = (type, fn) => { doc.listeners[type] = fn; };
  doc.createElement = tag => {
    const classes = new Set<string>(), on: Record<string, (event: SetupViewFakeEvent) => void> = {}, kids: SetupViewFakeElement[] = [];
    const el: SetupViewFakeElement = {
      tag, tagName: tag.toUpperCase(), inert: false, kids, on, parent: null, id: "", type: "", tabIndex: 0, dataset: {},
      style: {}, attrs: {}, hidden: false, isConnected: true, textContent: "",
      get children() { return kids; },
      hasAttribute(k) { return k in el.attrs; },
      set className(v) { classes.clear(); for (const c of String(v).split(/\s+/)) if (c) classes.add(c); },
      get className() { return [...classes].join(" "); },
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c),
      },
      closest(selector) { return selector === tag ? el : el.parent ? el.parent.closest(selector) : null; },
      setAttribute(k, v) { el.attrs[k] = String(v); },
      removeAttribute(k) { delete el.attrs[k]; },
      append(...c) { for (const k of c) k.parent = el; kids.push(...c); },
      appendChild(c) { c.parent = el; kids.push(c); return c; },
      addEventListener(type, fn) { on[type] = fn; },
      focus() { doc.activeElement = el; },
      contains(x) { return x === el || kids.some(k => k.contains(x)); },
      click() { if (on.click) on.click(fakeEvent({ target: el })); },
    };
    return el;
  };
  return doc;
}

// card-logic.js with that document and a clock turned by hand: setTimeout and Date.now follow it, and
// the board's answers to GET /app-move are whatever the test queues (null: nothing answered)
function harness(globals: Record<string, unknown> = {}): AppMoveHarness {
  const document = fakeDocument();
  const timers: SetupViewTimer[] = [];
  const windowListeners: Record<string, (event: SetupViewFakeEvent) => void> = {};
  let now = 1000, asked = 0, againAsked = 0, refreshed = 0;
  const answers: (AppMoveAnswerFake | null)[] = [];
  let again: ((status: number) => void) | null = null;
  const stored: Record<string, string> = {};
  const context = vm.createContext({
    console, document,
    Date: { now: () => now },
    localStorage: { getItem: (k: string) => (k in stored ? stored[k] : null), setItem: (k: string, v: string) => { stored[k] = String(v); } },
    addEventListener: (type: string, fn: (event: SetupViewFakeEvent) => void) => { windowListeners[type] = fn; },
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, at: now + ms }); return timers.length; },
    clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].done = true; },
    setInterval: () => 0, clearInterval() {},
    ...globals,
  });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const host = document.createElement("body");
  const view = vm.runInContext("appMoveView", context)(host, {
    ask: () => { asked++; return Promise.resolve(answers.length ? answers.shift() : null); },
    again: () => { againAsked++; return new Promise<number>(done => { again = done; }); },
    refresh: () => { refreshed++; },
  });
  const veil = host.kids[0];
  const [work, box] = veil.kids;
  const [block, words, bar] = work.kids;
  const [title, lead, list] = block.kids;
  const [boxTitle, why, row] = box.kids;
  const [close, tryAgain] = row.kids;
  const settle = () => new Promise<void>(done => setImmediate(done));
  return {
    context, document, host, windowListeners, view, veil, work, box, block, title, lead, list, words, bar, fill: bar.kids[0],
    boxTitle, why, row, close, tryAgain, stored,
    answer: (...next) => { answers.push(...next); },
    asked: () => asked, againAsked: () => againAsked, refreshed: () => refreshed,
    answerAgain: async status => { again!(status); await settle(); },
    settle,
    async pass(ms) {
      const to = now + ms;
      while (true) {
        const due = timers.filter(t => !t.done && t.at <= to).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        due.done = true;
        due.fn();
        await settle();
      }
      now = to;
    },
    clock: () => now,
  };
}

const move = (fields: object = {}) => ({ run: 3, state: "running", stage: "downloading", done: 100, total: 1000, why: null, ...fields });
const failed = (why: string, fields: object = {}) => move({ state: "failed", stage: null, why, ...fields });
const text = (el: SetupViewFakeElement) => el.textContent;

test("the block's words are the approved ones, exactly: the title and the three points", () => {
  const h = harness();
  h.view.see(move(), false);
  assert.equal(text(h.title), W1);
  assert.equal(h.lead.textContent, W2.split("\n")[0]);
  assert.deepEqual(h.list.kids.map(text).map(line => "- " + line), W2.split("\n").slice(1));
  assert.equal([text(h.lead), ...h.list.kids.map(k => "- " + text(k))].join("\n"), W2);
  assert.equal(vm.runInContext("appMoveBlock()", h.context), W2, "the block as one text");
  assert.equal(vm.runInContext("APP_MOVE_TITLE", h.context), W1);
});

test("one line names the step, from the stage the board reports, and the app's moving in", () => {
  const h = harness();
  const line = (reading: object) => vm.runInContext("appMoveLine", h.context)(reading);
  assert.equal(line({ state: "wanted" }), LINES.downloading);
  assert.equal(line(move({ stage: "downloading" })), LINES.downloading);
  assert.equal(line(move({ stage: "checking" })), LINES.checking);
  assert.equal(line(move({ stage: "installing" })), LINES.installing);
  assert.equal(line(move({ stage: "opening" })), LINES.opening);
  assert.equal(line(move({ state: "opened", stage: null })), LINES.moving);
  assert.equal(line(move({ state: "moved", stage: null })), LINES.moving);
  assert.equal(line(move({ stage: "something new" })), LINES.downloading, "a stage this page does not know shows the first line");
});

test("the bar fills with the download and then by the steps, and reads full only at the end", () => {
  const h = harness();
  const fill = (reading: object) => vm.runInContext("appMoveFill", h.context)(reading);
  assert.equal(fill({ state: "wanted" }), 0);
  assert.equal(fill(move({ done: 0, total: 1000 })), 0);
  assert.ok(fill(move({ done: 500, total: 1000 })) > 0 && fill(move({ done: 500, total: 1000 })) < fill(move({ done: 1000, total: 1000 })));
  assert.ok(fill(move({ done: 1000, total: 1000 })) < 1, "a finished download reads as a finished move");
  assert.equal(fill(move({ done: 5, total: null })), 0, "a size that cannot be told is guessed");
  const steps = ["downloading", "checking", "installing", "opening"].map(stage => fill(move({ stage, done: 1000, total: 1000 })));
  assert.deepEqual([...steps].sort((a, b) => a - b), steps, "a later step stands earlier on the bar");
  assert.ok(fill(move({ state: "opened", stage: null })) >= steps[3]);
  assert.equal(fill(move({ state: "moved", stage: null })), 1);
});

test("what the cover does with each answer of the board, as one rule", () => {
  const h = harness();
  // what comes out of the vm has that context's own Object, so it is compared as JSON
  const next = (seen: object | null, answer: object | null, quiet = 0) =>
    JSON.parse(JSON.stringify(vm.runInContext("appMoveNext", h.context)(seen, answer, quiet)));
  const reading = (fields: object) => ({ status: 200, body: { epoch: "e", ...fields } });
  // running stages follow what the board says
  for (const [stage, line] of [["downloading", LINES.downloading], ["checking", LINES.checking], ["installing", LINES.installing], ["opening", LINES.opening]])
    assert.deepEqual(next(move(), reading(move({ stage }))), { do: "line", line, reading: move({ stage }) }, String(stage));
  // opened, and the old board still answering: the app is on its way
  assert.equal(next(move({ state: "opened", stage: null }), reading(move({ state: "opened", stage: null }))).line, LINES.moving);
  // opened, then nothing answering: W7, then W8 after 90 seconds
  const opened = move({ state: "opened", stage: null });
  assert.deepEqual(next(opened, null, 0), { do: "line", line: LINES.moving });
  assert.deepEqual(next(opened, null, 89999), { do: "line", line: LINES.moving });
  assert.deepEqual(next(opened, null, 90000), { do: "line", line: LINES.slow });
  // opened, then 401: the app's board answers, which does not let this window in: the end
  assert.deepEqual(next(opened, { status: 401, body: null }), { do: "final" });
  // 401 before the app opened, or any other status: the cover shuts or waits
  assert.deepEqual(next(move(), { status: 401, body: null }), { do: "shut" });
  assert.deepEqual(next(move(), null, 120000), { do: "hold" }, "the board down for a moment while it restarts onto the new code");
  assert.deepEqual(next(move(), { status: 500, body: null }), { do: "hold" });
  // a failure, with its cause
  assert.deepEqual(next(move(), reading(failed("network"))), { do: "fail", reading: failed("network") });
  // the board answers with no move at all: the move is over for this board
  assert.deepEqual(next(opened, reading({})), { do: "final" });
  assert.deepEqual(next(move(), reading({})), { do: "shut" });
  assert.deepEqual(next(null, reading({})), { do: "shut" });
});

test("it covers the board at once with the block, the line and the bar, and nothing under it can be pressed", () => {
  const h = harness();
  const before = h.document.createElement("textarea");
  h.document.activeElement = before;
  const main = h.document.createElement("main");
  h.host.append(main);
  h.view.see(move({ state: "wanted", stage: null, done: 0, total: null }), false);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.view.isOpen(), true);
  assert.ok(h.veil.classList.contains("open") && h.veil.classList.contains("su-veil") && h.veil.classList.contains("up-veil"));
  assert.equal(h.veil.id, "appmovecover");
  assert.equal(h.veil.attrs["aria-hidden"], "false");
  assert.deepEqual(h.work.kids.map(k => k.className), ["am-block", "up-head su-words", "up-bar"], "the block stands above the line");
  assert.equal(h.words.textContent, LINES.downloading);
  assert.equal(h.words.attrs.role, "status");
  assert.equal(h.document.activeElement, h.work, "the focus stayed on the board under the cover");
  assert.equal(main.inert, true);
  h.view.see(move({ stage: "checking", done: 1000 }), false);
  assert.equal(h.words.textContent, LINES.checking);
  h.view.see(move({ stage: "installing", done: 1000 }), false);
  assert.equal(h.words.textContent, LINES.installing);
});

test("it cannot be dismissed while it runs: Escape does nothing, and no key or press reaches the board", () => {
  const h = harness();
  h.view.see(move(), false);
  const escape = fakeEvent({ key: "Escape", target: h.work });
  h.veil.on.keydown(escape);
  assert.equal(h.view.mode(), "work");
  assert.ok(escape.stopped, "Escape reached the board");
  const letter = fakeEvent({ key: "a", target: h.work });
  h.veil.on.keydown(letter);
  assert.ok(letter.stopped);
  for (const type of ["mousedown", "click"]) {
    const press = fakeEvent({ target: h.words });
    h.veil.on[type](press);
    assert.ok(press.stopped, type + " reached the board");
  }
  assert.equal(h.document.activeElement, h.work);
  // a key pressed with the focus elsewhere never reaches the board either
  h.document.activeElement = h.document.createElement("textarea");
  const stray = fakeEvent({ key: "x", target: h.document.activeElement });
  const listener = h.windowListeners.keydown;
  assert.ok(listener, "no key hook on the window");
  listener(stray);
  assert.ok(stray.stopped && stray.prevented);
  assert.equal(h.document.activeElement, h.work, "the focus was not brought back");
  // a Command key keeps its default for the app
  const quit = fakeEvent({ key: "q", metaKey: true, target: h.document.activeElement });
  h.document.activeElement = h.document.createElement("textarea");
  listener(quit);
  assert.equal(quit.prevented, false);
  // and a reading that names no move does not take it down while the app is moving in
  h.view.see(move({ state: "opened", stage: null }), false);
  h.view.see(null, false);
  assert.equal(h.view.mode(), "work");
});

test("the bar never goes back within a run, and a new run starts it again", () => {
  const h = harness();
  h.view.see(move({ run: 3, stage: "checking", done: 1000 }), false);
  const far = h.fill.style.transform;
  h.view.see(move({ run: 3, stage: "downloading", done: 100 }), false);
  assert.equal(h.fill.style.transform, far, "the bar moved back");
  h.view.see(move({ run: 4, stage: "downloading", done: 100 }), false);
  assert.notEqual(h.fill.style.transform, far, "a new run kept the old bar");
});

test("once the app opens it says the cards and settings are moving in, asks the port, and ends when the app's board turns this window away", async () => {
  const h = harness();
  h.view.see(move({ state: "opened", stage: null }), false);
  assert.equal(h.words.textContent, LINES.moving);
  assert.equal(h.view.mode(), "work");
  // the old board still answers while the app starts
  h.answer({ status: 200, body: { epoch: "e", ...move({ state: "opened", stage: null }) } });
  await h.pass(1000);
  assert.ok(h.asked() >= 1, "the page never asked the port");
  assert.equal(h.words.textContent, LINES.moving);
  // nothing answers: after 90 seconds of that, it says it is taking a while
  await h.pass(60000);
  assert.equal(h.words.textContent, LINES.moving);
  await h.pass(31000);
  assert.equal(h.words.textContent, LINES.slow);
  // and the app's board, which does not let this window in
  h.answer({ status: 401, body: null });
  await h.pass(1000);
  assert.equal(h.view.mode(), "final");
  assert.equal(h.view.isOpen(), true);
  assert.equal(h.boxTitle.textContent, FINAL_TITLE);
  assert.equal(h.why.textContent, FINAL_LINE);
  assert.equal(h.row.hidden, true, "the last message has buttons");
  // the row is a flex box (.up-row), which a hidden attribute alone does not take off the page
  assert.match(fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8"), /\.am-veil \.up-row\[hidden\]\{display:none\}/,
    "the last message shows Close and Try again");
  assert.ok(!h.veil.classList.contains("frost"), "the work stands over the message");
  const asked = h.asked();
  await h.pass(5000);
  assert.equal(h.asked(), asked, "it asked on after it was over");
  // nothing takes the message down: not Escape, not a reading that names no move, not another page's Close
  h.veil.on.keydown(fakeEvent({ key: "Escape", target: h.box }));
  h.view.see(null, false);
  h.view.see(move({ state: "running" }), false);
  assert.equal(h.view.mode(), "final");
  assert.equal(h.row.kids.filter(k => !k.hidden).length === 0 || h.row.hidden, true);
});

test("a 401 before the app opened shuts the cover, and the board answering with no move after it opened is the end", async () => {
  const h = harness();
  h.view.see(move({ state: "opened", stage: null }), false);
  h.answer({ status: 200, body: { epoch: "e" } });
  await h.pass(1000);
  assert.equal(h.view.mode(), "final", "the move is over for a board that names none, once the app was opened");
  const g = harness();
  g.view.see(move({ stage: "downloading" }), false);
  g.view.see(move({ state: "opened", stage: null }), false);
  g.answer({ status: 401, body: null });
  await g.pass(1000);
  assert.equal(g.view.mode(), "final");
});

test("a failure says why in plain words for every cause, with Try again and Close", () => {
  const h = harness();
  for (const [why, words] of Object.entries(WHY)) {
    const g = harness();
    g.view.see(failed(why), false);
    assert.equal(g.view.mode(), "told", why);
    assert.equal(g.boxTitle.textContent, FAILED, why);
    assert.equal(g.why.textContent, words, why);
    assert.equal(g.close.textContent, "Close");
    assert.equal(g.close.hidden, false, why);
    assert.equal(g.tryAgain.textContent, "Try again");
    // the app's own board holding cards: nothing a second try can change, so Close alone
    assert.equal(g.tryAgain.hidden, why === "holds-board", why);
    assert.ok(!g.veil.classList.contains("frost"), why);
  }
  h.view.see(failed("a cause this page never heard of"), false);
  assert.equal(h.why.textContent, WHY.other);
});

test("Close puts that run away on every page of the board in the browser, and a new run covers it again", async () => {
  const h = harness();
  h.view.see(failed("network", { run: 7 }), false);
  h.close.click();
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.stored.appmoveclosed, "7");
  assert.equal(h.view.isOpen(), false);
  h.view.see(failed("network", { run: 7 }), false);
  assert.equal(h.view.mode(), "shut", "the closed run covered the board again");
  h.view.see(failed("network", { run: 8 }), false);
  assert.equal(h.view.mode(), "told", "a new run did not cover the board");
  // Escape closes a failure too
  h.veil.on.keydown(fakeEvent({ key: "Escape", target: h.box }));
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.stored.appmoveclosed, "8");
  // a page opened after: the same run stays closed, in the same browser
  const g = harness();
  g.stored.appmoveclosed = "9";
  g.view.see(failed("server", { run: 9 }), false);
  assert.equal(g.view.mode(), "shut");
  // another page closing the run takes this page's failure down too
  const k = harness();
  k.view.see(failed("server", { run: 10 }), false);
  k.windowListeners.storage(fakeEvent({ key: "appmoveclosed", newValue: "10" }));
  assert.equal(k.view.mode(), "shut");
});

test("Try again asks the board, shows the work meanwhile, and follows a board that says a move is running already", async () => {
  const h = harness();
  h.view.see(failed("network", { run: 2 }), false);
  h.tryAgain.click();
  assert.equal(h.againAsked(), 1);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.words.textContent, LINES.downloading);
  await h.answerAgain(200);
  h.view.see(move({ run: 3, stage: "downloading" }), false);
  assert.equal(h.view.mode(), "work");
  // a 409: a move is running or done already; the board is read again and followed
  const g = harness();
  g.view.see(failed("network", { run: 2 }), false);
  g.tryAgain.click();
  await g.answerAgain(409);
  assert.equal(g.refreshed(), 1);
  // nothing answered: the failure again
  const k = harness();
  k.view.see(failed("network", { run: 2 }), false);
  k.tryAgain.click();
  await k.answerAgain(0);
  assert.equal(k.view.mode(), "told");
});

test("something else holding the screen takes the cover away, and a board with no move shows none", () => {
  const h = harness();
  h.view.see(move(), true);
  assert.equal(h.view.mode(), "shut");
  h.view.see(move(), false);
  assert.equal(h.view.mode(), "work");
  h.view.see(move(), true);
  assert.equal(h.view.mode(), "shut");
  h.view.see(undefined, false);
  h.view.see({}, false);
  assert.equal(h.view.mode(), "shut");
});

test("only the Mac board page wires it, above the board's own screens and holding back the update's and the download's", () => {
  assert.match(BOARD, /appMoveView\(document\.body/, "the board page does not build it");
  assert.match(BOARD, /appMoves\.see\(state\.appMove/, "the board page does not hand it each reading");
  // over the Mac's narrow view too (#phoneview, the phone's document in a frame, which has no cover of
  // its own for the move): a Chrome window made narrow or tall still cannot reach the board, and still
  // ends on the last message; under the startup curtain
  const z = (selector: string) => Number(new RegExp(selector + "\\{[^}]*z-index:(\\d+)").exec(BOARD)![1]);
  assert.ok(z("#appmovecover") > z("#phoneview") && z("#appmovecover") < z("#loading"), "it stands under the narrow view");
  const watch = BOARD.slice(BOARD.indexOf("function appMoveWatch(state){"), BOARD.indexOf("\n}\n", BOARD.indexOf("function appMoveWatch(state){")));
  assert.match(watch, /appMoves\.see\(state\.appMove, !!state\.onboarding \|\| !!onboard\.frame\)/);
  assert.doesNotMatch(watch, /phoneview-active/, "the narrow view takes the cover away");
  const hidden = /body\.phoneview-active > ([^{]+)\{visibility:hidden/.exec(BOARD);
  assert.ok(hidden && hidden[1].includes(":not(#appmovecover)"), "the narrow view hides the cover with the rest of the board");
  assert.doesNotMatch(PHONE, /appMove/, "the phone page shows it");
  assert.match(BOARD, /updates\.see\(state\.update,[^;\n]*appMoves\.isOpen\(\)/, "the update's pop-up is not held back while it shows");
  assert.match(BOARD, /setupCover\.see\(state\.setup,[^;]*appMoves\.isOpen\(\)/, "the download's cover is not held back while it shows");
});

test("the cover says when it asks the port itself: once the app opened, and on its last message", async () => {
  const h = harness();
  h.view.see(move({ stage: "downloading" }), false);
  assert.equal(h.view.asksPort(), false, "it asks the port while the board it reads still runs");
  h.view.see(move({ state: "opened", stage: null }), false);
  assert.equal(h.view.asksPort(), true);
  h.answer({ status: 401, body: null });
  await h.pass(1000);
  assert.equal(h.view.mode(), "final");
  assert.equal(h.view.asksPort(), true, "the last message is not the cover's to give up");
  const g = harness();
  g.view.see(failed("network"), false);
  assert.equal(g.view.asksPort(), false, "a failure leaves the board's own reading to decide");
  g.view.see(move({ state: "opened", stage: null }), true);
  assert.equal(g.view.asksPort(), false, "a cover held back asks nothing");
});

// the board page's own reading, which the app's board turns away (401) once the move is done, opens the
// page again once (lockRefused): over the cover's last message that would put up the board's locked
// page in its place, so it waits while the cover asks the port itself
const LOCK_BLOCK = (() => {
  const from = BOARD.indexOf("const LOCK_RELOAD_MARK");
  const to = BOARD.indexOf("async function lockChecked", from);
  assert.ok(from > 0 && to > from, "the board page's lockRefused is not where it was");
  return BOARD.slice(from, to);
})();

function lockPage(asksPort: () => boolean) {
  const stored: Record<string, string> = {};
  const reloads: number[] = [];
  const context = vm.createContext({
    sessionStorage: { getItem: (k: string) => (k in stored ? stored[k] : null), setItem: (k: string, v: string) => { stored[k] = String(v); } },
    location: { reload: () => { reloads.push(1); } },
    appMoves: { asksPort },
  });
  vm.runInContext(LOCK_BLOCK + "\nthis.refused = lockRefused;", context);
  return { refused: context.refused as () => Error, reloads, stored };
}

test("the board page does not open itself again over the cover while it asks the port itself", () => {
  let asks = true;
  const page = lockPage(() => asks);
  const error = page.refused();
  assert.equal(error.message, "the board's lock refused this window");
  assert.equal(page.reloads.length, 0, "the page reloaded over the move's last message");
  // with the cover not asking (no move, or a failure shown), the page opens itself again once, as before
  asks = false;
  page.refused();
  page.refused();
  assert.equal(page.reloads.length, 1);
});
