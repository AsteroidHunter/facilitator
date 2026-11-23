// The cover over the downloads the agents wait on (setupView and its words in
// card-logic.js), and both pages handing it every reading. It goes up only while a
// run is running or failed, never for a run that was over before the page saw it;
// each reading is settled by what the board says now, whatever the page saw
// before: a ready run takes the cover down on any page, a page that never saw that
// run start included, and a Try again the board answers 409 has the page read the
// board again and follow it. One line names the copy downloading now and changes as
// the next one starts, a product's name never split, no line ending in a full stop,
// and a run of updates only says "Updating Facilitator" (an update that failed
// is not told, so the cover goes); one box of squares fills one by one by the bytes of
// all of them and never moves back, and is never still: a wave runs along the squares
// while no share can be told or the share is below a tenth (CSS: .busy), and the
// filled squares dip and rise while the copy unpacks (.unpack), slower, never stopped,
// for reduced motion. While
// the copies download it has no close: Escape does nothing, no key reaches the board under it, a press keeps the focus
// on the cover, and a Command key keeps its default for the app. A failed run says
// why in plain words, with Close beside Try again: Close and Escape put that run
// away, the board usable under it, on every page of the board in that browser, and a
// new run covers the board again. SETUP_MAY_CLOSE is the one switch for that Close;
// off, the failure has none.
// Run in a vm with a few fake elements and a hand-turned clock; nothing here asks
// a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const TOKENS = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const SWITCH = "const SETUP_MAY_CLOSE = true;";
const NBSP = "\u00a0";
// the words as a person reads them: the no-break space that holds a name together is a space
const plain = (text: string) => text.split(NBSP).join(" ");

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
      hasAttribute(k) {
        const data = /^data-(.+)$/.exec(k);
        return k in el.attrs || (!!data && data[1].replace(/-(.)/g, (_, c: string) => c.toUpperCase()) in el.dataset);
      },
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

// the bar's fill as the older bar's transform said it: the share, which is the squares' opacities added and
// divided by their number (the fill of one square is its own part of the share)
function shareOf(bar: SetupViewFakeElement): SetupViewFakeElement {
  const share = () => {
    const sum = bar.kids.reduce((all, sq) => all + Number(sq.style.opacity ?? 0), 0);
    return "scaleX(" + Number((sum / bar.kids.length).toFixed(4)) + ")";
  };
  return { style: { get transform() { return share(); } } } as unknown as SetupViewFakeElement;
}

// card-logic.js with that document and a clock turned by hand; source, when given,
// in place of the file's own (the switch turned), and globals beside them (a
// browser's localStorage, shared by the pages of one board)
function harness(source = LOGIC, globals: Record<string, unknown> = {}): SetupViewHarness {
  const document = fakeDocument();
  const timers: SetupViewTimer[] = [];
  const windowListeners: Record<string, (event: SetupViewFakeEvent) => void> = {};
  let now = 1000, spinners = 0, asked = 0, refreshed = 0;
  let answer: ((status: number) => void) | null = null;
  const context = vm.createContext({
    console, document,
    addEventListener: (type: string, fn: (event: SetupViewFakeEvent) => void) => { windowListeners[type] = fn; },
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, at: now + ms }); return timers.length; },
    clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].done = true; },
    setInterval: () => ++spinners, clearInterval() {},
    ...globals,
  });
  vm.runInContext(source, context, { filename: "card-logic.js" });
  const host = document.createElement("body");
  const view = vm.runInContext("setupView", context)(host, {
    again: () => { asked++; return new Promise<number>(done => { answer = done; }); },
    refresh: () => { refreshed++; },
  });
  const veil = host.kids[0];
  const [box, work] = veil.kids;
  const [title, why, row] = box.kids;
  const [close, again] = row.kids;
  const [words, bar] = work.kids;
  const settle = () => new Promise<void>(done => setImmediate(done));
  return {
    context, document, host, windowListeners, view, veil, box, work, words, bar, fill: shareOf(bar), title, why,
    close, again, asked: () => asked, refreshed: () => refreshed, spinners: () => spinners, settle,
    answerAgain: async status => { answer!(status); await settle(); },
    async pass(ms) {
      now += ms;
      for (const t of timers) if (!t.done && t.at <= now) { t.done = true; t.fn(); await settle(); }
    },
  };
}

const CLAUDE = { agent: "claude", state: "downloading" }, CODEX = { agent: "codex", state: "waiting" };
const running = (fields: object = {}) => ({ run: 4, state: "running", now: "claude", items: [CLAUDE, CODEX],
                                            done: 100, total: 1000, ...fields });
const ready = (run: number) => ({ run, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }],
                                  done: 1000, total: 1000 });
const failed = (fields: object = {}) => ({ ...running({ state: "failed", now: null }), failed: "claude", why: "network", ...fields });
const NETWORK = "Facilitator's copy of Claude Code could not be downloaded. Check that the Mac is connected to the internet, then try again.";

test("the line names the copy downloading now, and the copies once they are ready, a name never split", () => {
  const { context } = harness();
  const line = (setup: object) => vm.runInContext("setupLine", context)(setup);
  assert.equal(line(running()), "Downloading Facilitator's copy of Claude" + NBSP + "Code", "Claude Code can be split over two lines");
  assert.equal(plain(line(running())), "Downloading Facilitator's copy of Claude Code");
  assert.equal(line(running({ now: "codex", items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] })),
    "Downloading Facilitator's copy of Codex");
  assert.equal(line(running({ now: null, items: [{ agent: "codex", state: "waiting" }] })),
    "Downloading Facilitator's copy of Codex", "before a copy starts, the line names the first to come");
  assert.equal(plain(line(ready(4))), "Facilitator's copy of Claude Code is ready");
  assert.equal(plain(line({ ...ready(4), items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }] })),
    "Facilitator's copies of Claude Code and Codex are ready");
});

test("a failed run says why in plain words, naming the copy that stopped", () => {
  const { context } = harness();
  const failure = (why: string, agent = "claude") => plain(vm.runInContext("setupFailure", context)(failed({ failed: agent, why })));
  assert.equal(failure("network"), NETWORK);
  assert.equal(failure("server", "codex"),
    "Facilitator's copy of Codex could not be downloaded, because the download site did not answer properly. Try again in a few minutes.");
  assert.equal(failure("checksum"),
    "The download of Facilitator's copy of Claude Code did not match its fingerprint, so none of it was kept. Try again.");
  assert.equal(failure("disk"),
    "There is not enough free space on the Mac for Facilitator's copy of Claude Code. Free up some space, then try again.");
  assert.equal(failure("other"), "Facilitator's copy of Claude Code could not be set up. Try again.");
  assert.equal(failure("anything else"), failure("other"));
});

test("the bar fills by the bytes of every copy, and has no share while no size or no byte is known", () => {
  const { context } = harness();
  const fill = vm.runInContext("setupFill", context);
  assert.equal(fill(running()), 0.1);
  assert.equal(fill(running({ done: 2000 })), 1);
  assert.equal(fill(ready(4)), 1);
  assert.equal(fill(running({ total: null, done: 0 })), null, "a size that cannot be told gave a share");
  assert.equal(fill(running({ total: null, done: 500, items: [{ agent: "claude", state: "ready" }, CODEX] })), null,
    "the copies done stood for the bytes");
  assert.equal(fill(running({ done: 0 })), null, "no byte yet gave a share of nothing, a bar that looks still");
  assert.equal(fill(running({ total: 0, done: 0 })), null);
});

test("the bar moves whatever is known: a stripe with no share, the fill with one, and the value only when told", () => {
  const h = harness();
  const busy = () => h.bar.classList.contains("busy");
  // sizing the copies, before anything has come: no size, no byte
  h.view.see(running({ total: null, done: 0, now: null, items: [{ agent: "claude", state: "waiting" }, CODEX] }), false);
  assert.ok(busy(), "the bar stood still before the first byte, the size unknown");
  assert.equal(h.bar.attrs["aria-valuenow"], undefined, "a bar of no known value said a value");
  // sized, the copy connecting: the size is known and no byte is in yet
  h.view.see(running({ done: 0 }), false);
  assert.ok(busy(), "the bar stood still with the size known and no byte in");
  // the first bytes, a share too thin for the light to be seen: the stripe runs on
  h.view.see(running({ done: 30 }), false);
  assert.ok(busy(), "a fill of three in a hundred, its light too thin to see, stood for the bar moving");
  assert.equal(h.bar.attrs["aria-valuenow"], undefined);
  // a tenth in: the share, no stripe
  h.view.see(running({ done: 100 }), false);
  assert.ok(!busy(), "the stripe stayed once there was a share");
  assert.equal(h.fill.style.transform, "scaleX(0.1)");
  assert.equal(h.bar.attrs["aria-valuenow"], "10");
  // the same share heard again, as the unpacking goes on: the fill stays, and the CSS keeps its light running
  h.view.see(running({ done: 100 }), false);
  assert.ok(!busy());
  assert.equal(h.fill.style.transform, "scaleX(0.1)");
  // a size that cannot be told, the whole run: the stripe, not the copies done
  h.view.see(running({ by: "bbbbbbbb", total: null, done: 700, now: "codex", items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] }), false);
  assert.ok(busy(), "the bar stood at the copies done, no stripe");
  assert.equal(h.bar.attrs["aria-valuenow"], undefined);
  // trying again has no reading to take a share from: the stripe
  h.view.see(failed(), false);
  h.again.click();
  assert.equal(h.words.textContent, "Trying again");
  assert.ok(busy(), "the bar stood still while trying again");
  // and at ready it is the full, still bar
  h.view.see({ ...ready(9), items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }] }, false);
  assert.ok(!busy(), "the stripe ran at ready");
  assert.equal(h.fill.style.transform, "scaleX(1)");
  assert.equal(h.bar.attrs["aria-valuenow"], "100");
});

test("no line the cover says while it works ends with a full stop", () => {
  const { context } = harness();
  const line = (setup: object) => vm.runInContext("setupLine", context)(setup);
  const both = [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }];
  for (const said of [line(running()), line(running({ now: null })), line(running({ now: "codex" })), line(ready(4)),
                      line({ ...ready(4), items: both }), vm.runInContext("SETUP_TRYING", context)]) {
    assert.ok(said.length > 5 && !/[.!]$/.test(said), "a one-off line ends with a full stop: " + said);
  }
});

test("nothing goes up with no run, nor for a run that was over before the page saw it", () => {
  const h = harness();
  for (const setup of [undefined, null, {}, { run: 1, items: [] }]) {
    h.view.see(setup, false);
    assert.equal(h.view.mode(), "shut");
  }
  h.view.see(ready(3), false);
  assert.equal(h.view.mode(), "shut", "an update that needed nothing more covered the board");
  assert.equal(h.veil.classList.contains("open"), false);
});

test("the cover goes up over the board with no spinner, its line changing as the next copy starts, and leaves by itself", async () => {
  const h = harness();
  const focusedBefore = h.document.createElement("textarea");
  h.document.activeElement = focusedBefore;
  h.view.see(running(), false);
  assert.equal(h.view.mode(), "work");
  assert.ok(h.veil.classList.contains("open") && h.veil.classList.contains("su-veil") && h.veil.classList.contains("up-veil"));
  assert.equal(h.veil.id, "setupcover");
  assert.equal(h.veil.attrs["aria-hidden"], "false");
  assert.deepEqual(h.work.kids.map(k => k.className), ["up-head su-words", "su-bar"], "something stands beside the line");
  assert.equal(h.spinners(), 0, "a spinner turns beside the line");
  assert.equal(plain(h.words.textContent), "Downloading Facilitator's copy of Claude Code");
  assert.equal(h.words.attrs.role, "status");
  assert.equal(h.words.attrs["aria-live"], "polite", "a screen reader is not told the line as it changes");
  assert.equal(h.work.attrs["aria-modal"], "true");
  assert.equal(h.fill.style.transform, "scaleX(0.1)");
  assert.equal(h.bar.attrs["aria-valuenow"], "10");
  assert.equal(h.document.activeElement, h.work, "the focus stayed on the board under the cover");
  // about half way, the second copy downloading
  h.view.see(running({ now: "codex", done: 500, items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] }), false);
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Codex");
  assert.equal(h.fill.style.transform, "scaleX(0.5)");
  h.view.see(running({ now: "codex", done: 300 }), false);
  assert.equal(h.fill.style.transform, "scaleX(0.5)", "the bar moved back");
  // all there: the full bar and the ready line, then away, the focus given back
  h.view.see({ ...ready(4), items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }] }, false);
  assert.equal(h.view.mode(), "done");
  assert.equal(h.fill.style.transform, "scaleX(1)");
  assert.ok(h.veil.classList.contains("full"), "the bar glides to full, so it reads short at ready");
  assert.equal(plain(h.words.textContent), "Facilitator's copies of Claude Code and Codex are ready");
  await h.pass(1199);
  assert.equal(h.view.mode(), "done");
  await h.pass(1);
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.veil.classList.contains("open"), false);
  assert.equal(h.veil.classList.contains("full"), false);
  assert.equal(h.document.activeElement, focusedBefore);
});

test("a run of an operator that replaced another is a new run, its bar from its own start", () => {
  const h = harness();
  h.view.see(running({ by: "aaaaaaaa", run: 1, done: 800 }), false);
  assert.equal(h.fill.style.transform, "scaleX(0.8)");
  h.view.see(running({ by: "bbbbbbbb", run: 1, done: 100 }), false);
  assert.equal(h.fill.style.transform, "scaleX(0.1)", "the new operator's run kept the old one's bar");
  h.view.see(running({ by: "bbbbbbbb", run: 1, done: 50 }), false);
  assert.equal(h.fill.style.transform, "scaleX(0.1)", "the bar moved back within one run");
});

test("the board under it is inert while it shows, and given back exactly as it was", () => {
  const h = harness();
  const main = h.document.createElement("main"), aside = h.document.createElement("aside");
  const script = h.document.createElement("script");
  aside.inert = true;
  h.host.append(main, aside, script);
  h.view.see(running(), false);
  assert.equal(main.inert, true, "the board under the cover can still be pressed");
  assert.equal(h.veil.inert, false);
  assert.equal(script.inert, false);
  h.view.see(null, false);
  assert.equal(main.inert, false, "the board stayed inert after the cover went");
  assert.equal(aside.inert, true, "what was inert before was changed");
  // the Mac's phone view takes the window while the cover shows: it keeps what it found
  h.view.see(running(), false);
  main.dataset.phoneInert = "1";
  h.view.see(running(), true);
  assert.equal(main.inert, true, "the phone view's own inert was taken off");
  assert.equal(main.dataset.phoneInert, "0", "the phone view would give back the cover's inert");
});

test("a page that opens while a run is half way shows it as it stands", () => {
  const h = harness();
  h.view.see(running({ now: "codex", done: 520, items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] }), false);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Codex");
  assert.equal(h.fill.style.transform, "scaleX(0.52)");
});

test("a failure is cleared by a ready run the page never saw start", async () => {
  // the phone shows the failure; Try again on the Mac works while the phone is locked
  const h = harness();
  h.view.see(failed(), false);
  assert.equal(h.view.mode(), "told");
  h.view.see(ready(5), false);
  assert.equal(h.view.mode(), "done", "the failure stayed up for a run the board says is ready");
  assert.equal(plain(h.words.textContent), "Facilitator's copy of Claude Code is ready");
  await h.pass(1200);
  assert.equal(h.view.mode(), "shut");
  // and a running run it never saw start shows as it stands
  h.view.see(failed({ run: 6 }), false);
  h.view.see(running({ run: 7, done: 600 }), false);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.fill.style.transform, "scaleX(0.6)");
});

test("a Try again whose run is missed going is settled by the ready run, never told as a failure", async () => {
  const h = harness();
  h.view.see(failed(), false);
  h.again.click();
  assert.equal(h.asked(), 1);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.words.textContent, "Trying again");
  await h.answerAgain(200);
  h.view.see(ready(5), false);            // the page missed run 5 running
  assert.equal(h.view.mode(), "done");
  await h.pass(1200);
  assert.equal(h.view.mode(), "shut");
  await h.pass(30000);
  assert.equal(h.view.mode(), "shut", "the ready run came back as a failure");
  assert.ok(!/could not be set up/.test(h.why.textContent));
});

test("a Try again answered 409 reads the board again and follows it", async () => {
  const h = harness();
  h.view.see(failed(), false);
  h.again.click();
  await h.answerAgain(409);
  assert.equal(h.refreshed(), 1, "the board was not read again");
  assert.equal(h.view.mode(), "work", "the failure came back for a run going or done");
  h.view.see(running({ run: 5, done: 300 }), false);
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Claude" + NBSP + "Code");
  h.view.see(ready(5), false);
  assert.equal(h.view.mode(), "done");
  // a 409 whose fresh reading is already ready
  const g = harness();
  g.view.see(failed(), false);
  g.again.click();
  await g.answerAgain(409);
  g.view.see(ready(5), false);
  assert.equal(g.view.mode(), "done");
});

test("a failed run says why, with Close beside Try again, and a refused Try again says it again", async () => {
  const h = harness();
  h.view.see(failed(), false);
  assert.equal(h.view.mode(), "told");
  assert.equal(h.title.textContent, "The download failed");
  assert.equal(plain(h.why.textContent), NETWORK);
  assert.equal(h.again.textContent, "Try again");
  assert.ok(h.again.classList.contains("qn-glass"), "Try again is not the glass pill");
  assert.equal(h.close.hidden, false, "the failure has no Close");
  assert.equal(h.close.textContent, "Close");
  assert.deepEqual(h.box.kids[2].kids, [h.close, h.again], "Close does not stand beside Try again");
  assert.equal(h.document.activeElement, h.again);
  // Tab and Shift-Tab go between the two buttons and never leave the cover
  const tab = fakeEvent({ key: "Tab", target: h.again });
  h.veil.on.keydown(tab);
  assert.ok(tab.prevented);
  assert.equal(h.document.activeElement, h.close, "Tab did not reach Close");
  h.veil.on.keydown(fakeEvent({ key: "Tab", target: h.close }));
  assert.equal(h.document.activeElement, h.again, "Tab left the cover");
  h.veil.on.keydown(fakeEvent({ key: "Tab", shiftKey: true, target: h.again }));
  assert.equal(h.document.activeElement, h.close);
  h.document.activeElement = h.again;
  h.again.click();
  assert.equal(h.words.textContent, "Trying again");
  await h.answerAgain(0);         // nothing answered
  assert.equal(h.view.mode(), "told");
  // taken: the board says so until the operator answers; then it says the run failed and nothing
  // new comes: the failure, after a while
  h.again.click();
  await h.answerAgain(200);
  h.view.see(failed({ again: true }), false);
  assert.equal(h.words.textContent, "Trying again");
  h.view.see(failed(), false);
  assert.equal(h.words.textContent, "Trying again");
  await h.pass(29999);
  assert.equal(h.view.mode(), "work");
  await h.pass(1);
  assert.equal(h.view.mode(), "told");
  // a new run that fails says so, with its own reason
  h.view.see(failed({ run: 5, why: "disk" }), false);
  assert.equal(h.view.mode(), "told");
  assert.match(h.why.textContent, /^There is not enough free space on the Mac/);
});

test("it goes at once when the readings stop naming a run, and gives way to whatever holds the screen", () => {
  const h = harness();
  h.view.see(running(), false);
  h.view.see(null, false);
  assert.equal(h.view.mode(), "shut", "an operator that went away left the board covered");
  h.view.see(running(), true);
  assert.equal(h.view.mode(), "shut", "the cover stood over the onboarding or the update");
  h.view.see(running(), false);
  assert.equal(h.view.mode(), "work");
  h.view.see(running(), true);
  assert.equal(h.view.mode(), "shut");
});

test("no key reaches the board under it, Escape does not close it, and a Command key keeps its default", () => {
  const h = harness();
  const keyOutside = (fields: Partial<SetupViewFakeEvent> = {}) => {
    const e = fakeEvent({ key: "j", target: h.document.createElement("main"), ...fields });
    h.windowListeners.keydown(e);
    return e;
  };
  const before = keyOutside();
  assert.equal(before.stopped || before.prevented, false, "a key was stopped with no cover up");
  h.view.see(running(), false);
  h.document.activeElement = h.document.createElement("body");
  const outside = keyOutside();
  assert.ok(outside.stopped && outside.prevented, "a key reached the board under the cover");
  assert.equal(h.document.activeElement, h.work, "the focus was not brought back to the cover");
  for (const key of ["q", "h", "w"]) {
    const command = keyOutside({ key, metaKey: true });
    assert.ok(command.stopped, "Command-" + key + " reached the board");
    assert.equal(command.prevented, false, "Command-" + key + " was kept from the app");
  }
  const inside = fakeEvent({ key: "q", metaKey: true, target: h.work });
  h.windowListeners.keydown(inside);
  h.veil.on.keydown(inside);
  assert.ok(inside.stopped && !inside.prevented, "Command-q was kept from the app");
  const escape = fakeEvent({ key: "Escape", target: h.work });
  h.windowListeners.keydown(escape);
  assert.equal(escape.stopped, false, "the cover's own key was stopped before the cover heard it");
  h.veil.on.keydown(escape);
  assert.ok(escape.stopped && escape.prevented);
  assert.equal(h.view.mode(), "work", "Escape closed the cover");
  for (const type of ["pointerdown", "touchstart", "touchend", "wheel", "touchmove"]) {
    const press = fakeEvent({ target: h.veil });
    h.veil.on[type](press);
    assert.ok(press.stopped, type + " went past the cover to the board");
  }
});

test("a press anywhere on the cover keeps the focus on it", () => {
  const h = harness();
  h.view.see(running(), false);
  const down = fakeEvent({ target: h.veil });
  h.veil.on.mousedown(down);
  assert.ok(down.stopped && down.prevented, "a press on the veil could move the focus off the cover");
  assert.equal(h.document.activeElement, h.work);
  h.document.activeElement = h.document.createElement("body");   // a press that moved it all the same
  h.veil.on.click(fakeEvent({ target: h.veil }));
  assert.equal(h.document.activeElement, h.work);
  // on the failure, the focus goes back to Try again, and a press on a button is the button's own
  h.view.see(failed(), false);
  h.veil.on.mousedown(fakeEvent({ target: h.box }));
  assert.equal(h.document.activeElement, h.again);
  const onButton = fakeEvent({ target: h.again });
  h.veil.on.mousedown(onButton);
  assert.equal(onButton.prevented, false, "a press on Try again was kept from it");
  // focus that wanders off is brought back
  h.document.activeElement = h.document.createElement("textarea");
  h.document.listeners.focusin(fakeEvent({ target: h.document.activeElement }));
  assert.equal(h.document.activeElement, h.again);
});

test("one opaque surface in both views, one bar width for the run, and nothing glides for reduced motion", () => {
  const rule = (selector: string) => {
    const at = TOKENS.indexOf(selector + "{");
    assert.ok(at >= 0, "no rule for " + selector);
    return TOKENS.slice(at, TOKENS.indexOf("}", at));
  };
  const surface = rule(".sp-veil.up-veil.su-veil.open, .sp-veil.up-veil.su-veil.open.frost");
  assert.match(surface, /background-color:var\(--paper\); backdrop-filter:none/, "the board shows through the cover");
  assert.match(rule(".su-veil .su-work"), /width:min\(480px, calc\(100vw - 120px\)\)/, "the bar's width follows the line");
  assert.match(rule(".su-veil .su-work .up-bar"), /width:100%/);
  // the bar of the downloads is the box of squares: 240px by 22px, 3px apart, a wave with no share, a dip when all
  // is brought, green and still at ready, 2.4 times slower for reduced motion
  assert.match(rule(".su-bar"), /width:min\(240px, 100%\); height:22px/);
  assert.match(rule(".su-bar"), /gap:3px/);
  assert.match(rule(".su-bar.busy i"), /animation:su-wave calc\(1\.6s \* var\(--t\)\)/, "no wave runs without a share");
  assert.match(rule(".su-bar.busy i"), /animation-delay:calc\(\(var\(--n\) - 1 - var\(--i\)\)/, "the wave travels left to right, like the fill");
  assert.match(rule(".su-bar.unpack i"), /animation-delay:calc\(\(var\(--n\) - 1 - var\(--i\)\)/, "the dip travels left to right too");
  assert.match(rule(".su-bar.unpack i"), /animation:su-dip/, "nothing moves while the copy unpacks");
  assert.match(rule(".su-veil.full .su-bar i"), /background:var\(--green\)/);
  assert.match(TOKENS, /\.su-bar\.busy i\{animation:su-wave calc\(1\.6s \* 2\.4\) ease-in-out infinite !important/, "the wave stops for reduced motion");
  assert.match(TOKENS, /\.su-bar\.unpack i\{animation:su-dip calc\(1\.6s \* 2\.4\) ease-in-out infinite !important/);
  assert.match(rule(".su-veil.full .up-fill"), /transition:none/);
  // the bar moves: a light along the fill, a stripe along the whole bar with no share, never still
  assert.match(rule(".su-veil .up-fill::after"), /animation:su-light 1\.8s linear infinite/, "nothing runs along the fill");
  assert.match(rule(".su-veil .up-bar.busy .up-fill"), /animation:su-stripe 1\.5s linear infinite/, "no stripe runs without a share");
  assert.match(rule(".su-veil .up-bar.busy .up-fill"), /transform:none/);
  assert.match(TOKENS, /@keyframes su-light\{/);
  assert.match(TOKENS, /@keyframes su-stripe\{/);
  assert.match(rule(".su-veil .up-bar.busy .up-fill::after, .su-veil.full .up-fill::after"), /display:none/, "the light ran at ready");
  // reduced motion: slower, never off, said over both pages' own animation:none !important
  const calmer = TOKENS.slice(TOKENS.indexOf("@media (prefers-reduced-motion: reduce){\n  .sp-veil.up-veil.su-veil.open"));
  assert.match(calmer, /\.su-veil \.up-fill::after\{animation:su-light 4\.5s linear infinite !important\}/, "the light stops for reduced motion");
  assert.match(calmer, /\.su-veil \.up-bar\.busy \.up-fill\{animation:su-stripe 3\.6s linear infinite !important\}/, "the stripe stops for reduced motion");
  assert.ok(BOARD.includes("*{animation:none !important"), "the board no longer switches animations off, so the exception here is moot");
  assert.ok(PHONE.includes("animation:none !important"), "the phone no longer switches animations off");
  assert.ok(!/:has\(/.test(TOKENS.slice(TOKENS.indexOf(".su-veil .up-fill{position"), TOKENS.indexOf("/* ---- the board restarting"))), "a :has() rule");
  assert.match(rule(".su-words"), /text-wrap:balance/);
  const calm = TOKENS.slice(TOKENS.indexOf("@media (prefers-reduced-motion: reduce){\n  .sp-veil.up-veil.su-veil.open"));
  assert.match(calm.slice(0, 200), /transition-duration:0s/);
  assert.match(TOKENS, /@media \(prefers-reduced-motion: reduce\)\{\n {2}\.sp-veil\.up-veil\.open\.frost, \.up-fill\{transition-duration:0s\}/,
    "the bar glides for reduced motion");
});

test("Close puts a failed run away, the board usable under it, and a new run covers the board again", () => {
  assert.ok(LOGIC.includes(SWITCH), "the switch is not on where the cover says it is");
  const h = harness();
  const main = h.host.appendChild(h.document.createElement("main"));
  const draft = h.document.createElement("textarea");
  h.document.activeElement = draft;
  h.view.see(failed(), false);
  assert.equal(main.inert, true);
  h.close.click();
  assert.equal(h.view.mode(), "shut", "Close left the failure up");
  assert.equal(h.veil.classList.contains("open"), false);
  assert.equal(h.veil.attrs["aria-hidden"], "true");
  assert.equal(main.inert, false, "the board stayed inert after Close");
  assert.equal(h.document.activeElement, draft, "the focus did not go back to the board");
  const key = fakeEvent({ key: "j", target: main });
  h.windowListeners.keydown(key);
  assert.ok(!key.stopped && !key.prevented, "a key was kept from the board after Close");
  // the same run, as every reading names it, and a Try again asked for on another page
  h.view.see(failed(), false);
  h.view.see(failed({ again: true }), false);
  assert.equal(h.view.mode(), "shut", "the closed failure came back on the next reading");
  // the operator's next run covers the board again, and its own failure has Close
  h.view.see(running({ run: 5 }), false);
  assert.equal(h.view.mode(), "work", "a new run did not cover the board");
  assert.equal(main.inert, true);
  h.veil.on.keydown(fakeEvent({ key: "Escape", target: h.work }));
  assert.equal(h.view.mode(), "work", "Escape closed the downloads");
  h.view.see(failed({ run: 5, why: "disk" }), false);
  assert.equal(h.view.mode(), "told");
  const escape = fakeEvent({ key: "Escape", target: h.again });
  h.veil.on.keydown(escape);
  assert.ok(escape.prevented);
  assert.equal(h.view.mode(), "shut", "Escape did not close the failure");
  h.view.see(failed({ run: 5, why: "disk" }), false);
  assert.equal(h.view.mode(), "shut");
  // a run of an operator that replaced this one is a new run too
  h.view.see(failed({ by: "cccccccc", run: 5 }), false);
  assert.equal(h.view.mode(), "told", "a new operator's failed run stayed put away");
});

test("a failure closed on one page stays closed on the board's other pages in that browser", () => {
  const kept = new Map<string, string>();
  const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); } };
  // the Mac board and its narrow view, the phone page in the same window
  const mac = harness(LOGIC, { localStorage }), narrow = harness(LOGIC, { localStorage });
  mac.view.see(failed(), false);
  narrow.view.see(failed(), false);
  mac.close.click();
  assert.equal(kept.get("setupclosed"), "/4");
  assert.equal(narrow.view.mode(), "told");
  narrow.windowListeners.storage(fakeEvent({ key: "setupclosed", newValue: "/4" }));
  assert.equal(narrow.view.mode(), "shut", "the narrow view kept up the failure closed on the Mac board");
  narrow.view.see(failed(), false);
  assert.equal(narrow.view.mode(), "shut");
  // a page opened again, and the next run's failure, which covers the board again
  const reopened = harness(LOGIC, { localStorage });
  reopened.view.see(failed(), false);
  assert.equal(reopened.view.mode(), "shut", "a page opened again showed the closed failure");
  reopened.view.see(failed({ run: 5 }), false);
  assert.equal(reopened.view.mode(), "told");
  reopened.windowListeners.storage(fakeEvent({ key: "setupclosed", newValue: "/4" }));
  reopened.windowListeners.storage(fakeEvent({ key: "textsize", newValue: "/5" }));
  assert.equal(reopened.view.mode(), "told", "another run's close, or another key, took this failure down");
});

test("the one switch: off, the failure has no Close and Escape keeps it", () => {
  const h = harness(LOGIC.replace(SWITCH, "const SETUP_MAY_CLOSE = false;"));
  h.view.see(failed(), false);
  assert.equal(h.close.hidden, true, "the failure can be closed");
  h.veil.on.keydown(fakeEvent({ key: "Escape", target: h.again }));
  assert.equal(h.view.mode(), "told", "Escape closed the failure");
  const tab = fakeEvent({ key: "Tab", target: h.again });
  h.veil.on.keydown(tab);
  assert.equal(h.document.activeElement, h.again, "Tab left the cover");
});

test("both pages hand the cover every reading, and keep it from the onboarding, the update and the phone view", () => {
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]]) {
    assert.ok(page.includes("setupView(document.body, {"), name + " builds no cover");
    assert.ok(page.includes('fetch("/setup/again", { method: "POST" }).then(r => r.status).catch(() => 0)'), name + " has no Try again");
    assert.ok(page.includes("refresh: () => poll(),"), name + " cannot read the board again for the cover");
    assert.ok(/#setupcover\{z-index:\d+\}/.test(page), name + " sets no layer for the cover");
  }
  for (const reading of ["state", "clock"])
    assert.ok(BOARD.includes("try { setupWatch(" + reading + "); }"), "the Mac page does not hand it every reading");
  // the Mac page's move into the app (appMoveView) is one more screen it keeps back for
  assert.ok(BOARD.includes('setupCover.see(state.setup, !!state.onboarding || !!onboard.frame || updates.mode() !== "shut" || appMoves.isOpen() ||'));
  assert.ok(BOARD.includes("document.body.classList.contains(\"phoneview-active\")"));
  assert.ok(BOARD.includes("updates.see(state.update, !!state.onboarding || !!onboard.frame || setupCover.isOpen() || appMoves.isOpen());"),
    "the update's pop-up can stand over the cover");
  assert.ok(PHONE.includes("setupCover.see(data.live?.setup, false);"), "the phone does not read it from every reading");
});

test("an agent's crash notice waits for the cover, and the board restarting stands over it", () => {
  // the Mac page also waits for its move into the app (appMoveView); the phone has none
  for (const [name, page, calls, held_by] of [["index.html", BOARD, 2, "if (!setupCover.isOpen() && !appMoves.isOpen()) crashNotices("],
                                              ["m.html", PHONE, 1, "if (!setupCover.isOpen()) crashNotices("]] as const) {
    const all = page.split("crashNotices(").length - 1;
    const held = page.split(held_by).length - 1;
    assert.equal(all, calls, name + " hands crash notices on in another place");
    assert.equal(held, calls, name + " opens a crash notice over the cover, where it cannot be pressed");
  }
  const layer = (page: string, id: string) => Number(new RegExp("#" + id + "\\{z-index:(\\d+)\\}").exec(page)![1]);
  assert.ok(layer(BOARD, "setupcover") < layer(BOARD, "restarting"), "the cover stands over the board restarting on the Mac");
  assert.ok(layer(PHONE, "setupcover") < layer(PHONE, "restarting"), "the cover stands over the board restarting on the phone");
});

test("a run of updates says Updating Facilitator, a first download keeps its words, and a mixed run says the first's", () => {
  const h = harness();
  const line = vm.runInContext("setupLine", h.context);
  const UPD = { agent: "claude", state: "downloading", update: true }, UPD2 = { agent: "codex", state: "waiting", update: true };
  assert.equal(line(running({ items: [UPD, UPD2] })), "Updating Facilitator", "no space, no ellipsis, no full stop");
  assert.equal(line(running({ items: [UPD] , now: "claude" })), "Updating Facilitator");
  assert.equal(plain(line(running({ now: "codex", items: [{ ...CLAUDE, state: "ready", update: true }, { agent: "codex", state: "downloading" }] }))),
    "Downloading Facilitator's copy of Codex", "a first download among them keeps the first download's words");
  // the update downloading first in a mixed run is never named as a download: the line names the first download
  // still to come, and once no first download is left to come, the update's words
  assert.equal(plain(line(running({ now: "claude", items: [UPD, { agent: "codex", state: "waiting" }] }))),
    "Downloading Facilitator's copy of Codex", "an update was named as a download");
  assert.equal(line(running({ now: "codex", items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading", update: true }] })),
    "Updating Facilitator", "a first download that is there was named once only the update was left");
  assert.equal(plain(line(running())), "Downloading Facilitator's copy of Claude Code", "an item with no update key is a first download");
  assert.equal(plain(line({ ...ready(5), items: [{ agent: "claude", state: "ready", update: true }] })), "Facilitator's copy of Claude Code is ready",
    "an update's ready line is today's");
  h.view.see(running({ items: [UPD, UPD2] }), false);
  assert.equal(h.words.textContent, "Updating Facilitator");
  assert.equal(h.words.textContent.endsWith("."), false);
  // an update that failed is not told (agents.Downloads.report): the phone's readings name no run, the Mac's say
  // null, and the cover goes with no failure box over the board
  h.view.see(undefined, false);
  assert.equal(h.view.mode(), "shut", "a failed update left the board covered on the phone");
  assert.ok(!h.veil.classList.contains("open"));
  h.view.see(running({ items: [UPD] }), false);
  assert.equal(h.view.mode(), "work");
  h.view.see(null, false);
  assert.equal(h.view.mode(), "shut", "a failed update left the board covered on the Mac");
});

test("the bar is a box of fourteen squares that fill one by one, wave while no share is told, and dip while unpacking", () => {
  const h = harness();
  assert.equal(h.bar.kids.length, 14);
  h.view.see(running({ total: null, done: 0 }), false);
  assert.ok(h.bar.classList.contains("busy") && !h.bar.classList.contains("unpack"));
  h.view.see(running({ done: 500 }), false);
  assert.deepEqual(h.bar.kids.map(k => k.style.opacity), [...Array(7).fill("1"), ...Array(7).fill("0")], "half the squares are filled");
  h.view.see(running({ done: 536 }), false);
  assert.equal(h.bar.kids[7].style.opacity, "0.504", "a square fills part by part");
  assert.ok(!h.bar.classList.contains("busy") && !h.bar.classList.contains("unpack"));
  h.view.see(running({ done: 1000 }), false);
  assert.ok(h.bar.classList.contains("unpack"), "all the bytes are brought and nothing moved");
  assert.ok(h.bar.kids.every(k => k.style.opacity === "1"));
  h.view.see(ready(4), false);
  assert.ok(!h.bar.classList.contains("unpack") && !h.bar.classList.contains("busy"));
  assert.ok(h.veil.classList.contains("full"));
});
