// The cover over the downloads the agents wait on (setupView and its words in
// card-logic.js), and both pages handing it every reading. It goes up only while a
// run is running or failed, never for a run that was over before the page saw it;
// one line names the copy downloading now and changes as the next one starts; one
// bar fills by the bytes of all of them and never moves back; once every copy is
// there it fills, says so and goes by itself, and it goes at once when the
// readings stop naming a run. It has no close: Escape does nothing, and no key
// reaches the board under it. A failed run says why in plain words, with Try
// again, and SETUP_MAY_CLOSE is the one switch that would let the person close it.
// Run in a vm with a few fake elements and a hand-turned clock; nothing here asks
// a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const SWITCH = "const SETUP_MAY_CLOSE = false;";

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
      tag, kids, on, id: "", type: "", tabIndex: 0, dataset: {}, style: {}, attrs: {}, hidden: false, isConnected: true,
      textContent: "",
      set className(v) { classes.clear(); for (const c of String(v).split(/\s+/)) if (c) classes.add(c); },
      get className() { return [...classes].join(" "); },
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c),
      },
      setAttribute(k, v) { el.attrs[k] = String(v); },
      append(...c) { kids.push(...c); },
      appendChild(c) { kids.push(c); return c; },
      addEventListener(type, fn) { on[type] = fn; },
      focus() { doc.activeElement = el; },
      contains(x) { return x === el || kids.some(k => k.contains(x)); },
      click() { if (on.click) on.click(fakeEvent({ target: el })); },
    };
    return el;
  };
  return doc;
}

// card-logic.js with that document and a clock turned by hand; source, when given,
// in place of the file's own (the switch turned)
function harness(source = LOGIC, still = false): SetupViewHarness {
  const document = fakeDocument();
  const timers: SetupViewTimer[] = [];
  const windowListeners: Record<string, (event: SetupViewFakeEvent) => void> = {};
  let now = 1000, spinners = 0, asked = 0;
  let answer: ((took: boolean) => void) | null = null;
  const context = vm.createContext({
    console, document,
    addEventListener: (type: string, fn: (event: SetupViewFakeEvent) => void) => { windowListeners[type] = fn; },
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, at: now + ms }); return timers.length; },
    clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].done = true; },
    setInterval: () => ++spinners, clearInterval() {},
    ...(still ? { matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }) } : {}),
  });
  vm.runInContext(source, context, { filename: "card-logic.js" });
  const host = document.createElement("body");
  const view = vm.runInContext("setupView", context)(host, {
    again: () => { asked++; return new Promise<boolean>(done => { answer = done; }); },
  });
  const veil = host.kids[0];
  const [box, work] = veil.kids;
  const [title, why, row] = box.kids;
  const [close, again] = row.kids;
  const [head, bar] = work.kids;
  const settle = () => new Promise<void>(done => setImmediate(done));
  return {
    context, document, windowListeners, view, veil, box, work, words: head.kids[1], bar, fill: bar.kids[0], title, why,
    close, again, asked: () => asked, spinners: () => spinners, settle,
    answerAgain: async took => { answer!(took); await settle(); },
    async pass(ms) {
      now += ms;
      for (const t of timers) if (!t.done && t.at <= now) { t.done = true; t.fn(); await settle(); }
    },
  };
}

const CLAUDE = { agent: "claude", state: "downloading" }, CODEX = { agent: "codex", state: "waiting" };
const running = (fields: object = {}) => ({ run: 4, state: "running", now: "claude", items: [CLAUDE, CODEX],
                                            done: 100, total: 1000, ...fields });

test("the line names the copy downloading now, and the copies once they are ready", () => {
  const { context } = harness();
  const line = vm.runInContext("setupLine", context);
  assert.equal(line(running()), "Downloading Facilitator's copy of Claude Code.");
  assert.equal(line(running({ now: "codex", items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] })),
    "Downloading Facilitator's copy of Codex.");
  assert.equal(line(running({ now: null, items: [{ agent: "codex", state: "waiting" }] })),
    "Downloading Facilitator's copy of Codex.", "before a copy starts, the line names the first to come");
  assert.equal(line({ run: 4, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }], done: 9, total: 9 }),
    "Facilitator's copy of Claude Code is ready.");
  assert.equal(line({ run: 4, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }],
                      done: 9, total: 9 }),
    "Facilitator's copies of Claude Code and Codex are ready.");
});

test("a failed run says why in plain words, naming the copy that stopped", () => {
  const { context } = harness();
  const failure = vm.runInContext("setupFailure", context);
  const failed = (why: string, agent = "claude") => failure({ ...running({ state: "failed", now: null }), failed: agent, why });
  assert.equal(failed("network"),
    "Facilitator's copy of Claude Code could not be downloaded. Check that the Mac is connected to the internet, then try again.");
  assert.equal(failed("server", "codex"),
    "Facilitator's copy of Codex could not be downloaded, because the download site did not answer properly. Try again in a few minutes.");
  assert.equal(failed("checksum"),
    "The download of Facilitator's copy of Claude Code did not match its fingerprint, so none of it was kept. Try again.");
  assert.equal(failed("disk"),
    "There is not enough free space on the Mac for Facilitator's copy of Claude Code. Free up some space, then try again.");
  assert.equal(failed("other"), "Facilitator's copy of Claude Code could not be set up. Try again.");
  assert.equal(failed("anything else"), failed("other"));
});

test("the bar fills by the bytes of every copy, or by the copies while their size cannot be told", () => {
  const { context } = harness();
  const fill = vm.runInContext("setupFill", context);
  assert.equal(fill(running()), 0.1);
  assert.equal(fill(running({ total: null, items: [{ agent: "claude", state: "ready" }, CODEX] })), 0.5);
  assert.equal(fill(running({ done: 2000 })), 1);
  assert.equal(fill({ ...running(), state: "ready" }), 1);
});

test("nothing goes up with no run, nor for a run that was over before the page saw it", () => {
  const h = harness();
  for (const setup of [undefined, null, {}, { run: 1, items: [] }]) {
    h.view.see(setup, false);
    assert.equal(h.view.mode(), "shut");
  }
  h.view.see({ run: 3, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }], done: 5, total: 5 }, false);
  assert.equal(h.view.mode(), "shut", "an update that needed nothing more covered the board");
  assert.equal(h.veil.classList.contains("open"), false);
});

test("the cover goes up over the board, its line changing as the next copy starts, and leaves by itself", async () => {
  const h = harness();
  const focusedBefore = h.document.createElement("textarea");
  h.document.activeElement = focusedBefore;
  h.view.see(running(), false);
  assert.equal(h.view.mode(), "work");
  assert.ok(h.veil.classList.contains("open") && h.veil.classList.contains("frost") && h.veil.classList.contains("up-veil"));
  assert.equal(h.veil.id, "setupcover");
  assert.equal(h.veil.attrs["aria-hidden"], "false");
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Claude Code.");
  assert.equal(h.words.attrs.role, "status");
  assert.equal(h.words.attrs["aria-live"], "polite", "a screen reader is not told the line as it changes");
  assert.equal(h.work.attrs["aria-modal"], "true");
  assert.equal(h.fill.style.transform, "scaleX(0.1)");
  assert.equal(h.bar.attrs["aria-valuenow"], "10");
  assert.equal(h.document.activeElement, h.work, "the focus stayed on the board under the cover");
  assert.equal(h.spinners(), 1);
  // about half way, the second copy downloading
  h.view.see(running({ now: "codex", done: 500, items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "downloading" }] }), false);
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Codex.");
  assert.equal(h.fill.style.transform, "scaleX(0.5)");
  h.view.see(running({ now: "codex", done: 300 }), false);
  assert.equal(h.fill.style.transform, "scaleX(0.5)", "the bar moved back");
  // all there: the full bar and the ready line, then away, the focus given back
  h.view.see({ run: 4, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }, { agent: "codex", state: "ready" }],
               done: 1000, total: 1000 }, false);
  assert.equal(h.view.mode(), "done");
  assert.equal(h.fill.style.transform, "scaleX(1)");
  assert.equal(h.words.textContent, "Facilitator's copies of Claude Code and Codex are ready.");
  await h.pass(1199);
  assert.equal(h.view.mode(), "done");
  await h.pass(1);
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.veil.classList.contains("open"), false);
  assert.equal(h.document.activeElement, focusedBefore);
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

test("no key reaches the board under it, and Escape does not close it", () => {
  const h = harness();
  const keyOutside = () => { const e = fakeEvent({ key: "j", target: h.document.createElement("main") }); h.windowListeners.keydown(e); return e; };
  const before = keyOutside();
  assert.equal(before.stopped || before.prevented, false, "a key was stopped with no cover up");
  h.view.see(running(), false);
  const outside = keyOutside();
  assert.ok(outside.stopped && outside.prevented, "a key reached the board under the cover");
  const escape = fakeEvent({ key: "Escape", target: h.work });
  h.windowListeners.keydown(escape);
  assert.equal(escape.stopped, false, "the cover's own key was stopped before the cover heard it");
  h.veil.on.keydown(escape);
  assert.ok(escape.stopped && escape.prevented);
  assert.equal(h.view.mode(), "work", "Escape closed the cover");
  for (const type of ["pointerdown", "mousedown", "touchstart", "touchend", "click", "wheel", "touchmove"]) {
    const press = fakeEvent({ target: h.veil });
    h.veil.on[type](press);
    assert.ok(press.stopped, type + " went past the cover to the board");
  }
  // focus that wanders off is brought back
  h.document.activeElement = h.document.createElement("textarea");
  h.document.listeners.focusin(fakeEvent({ target: h.document.activeElement }));
  assert.equal(h.document.activeElement, h.work);
});

test("a failed run says why, with Try again and no close, and Try again runs it once more", async () => {
  const h = harness();
  const failed = { ...running({ state: "failed", now: null }), failed: "claude", why: "network" };
  h.view.see(failed, false);
  assert.equal(h.view.mode(), "told");
  assert.equal(h.veil.classList.contains("frost"), false);
  assert.equal(h.title.textContent, "The download stopped");
  assert.equal(h.why.textContent,
    "Facilitator's copy of Claude Code could not be downloaded. Check that the Mac is connected to the internet, then try again.");
  assert.equal(h.again.textContent, "Try again");
  assert.ok(h.again.classList.contains("qn-glass"), "Try again is not the glass pill");
  assert.equal(h.close.hidden, true, "the failure can be closed");
  assert.equal(h.document.activeElement, h.again);
  const escape = fakeEvent({ key: "Escape", target: h.again });
  h.veil.on.keydown(escape);
  assert.equal(h.view.mode(), "told", "Escape closed the failure");
  const tab = fakeEvent({ key: "Tab", target: h.again });
  h.veil.on.keydown(tab);
  assert.ok(tab.prevented);
  assert.equal(h.document.activeElement, h.again, "Tab left the cover");
  // Try again: the work, until the board answers; a refusal brings the failure back
  h.again.click();
  assert.equal(h.asked(), 1);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.words.textContent, "Trying again.");
  assert.equal(h.fill.style.transform, "scaleX(0)");
  h.view.see({ ...failed, again: true }, false);
  assert.equal(h.words.textContent, "Trying again.");
  await h.answerAgain(false);
  assert.equal(h.view.mode(), "told");
  // taken: the operator's next run shows as it goes
  h.again.click();
  await h.answerAgain(true);
  h.view.see({ ...failed, again: true }, false);
  assert.equal(h.words.textContent, "Trying again.");
  h.view.see(running({ run: 5, done: 0 }), false);
  assert.equal(h.words.textContent, "Downloading Facilitator's copy of Claude Code.");
  // a new run that fails says so again
  h.view.see({ ...failed, run: 5, why: "disk" }, false);
  assert.equal(h.view.mode(), "told");
  assert.match(h.why.textContent, /^There is not enough free space on the Mac/);
});

test("a Try again the operator never answers brings the failure back", async () => {
  const h = harness();
  const failed = { ...running({ state: "failed", now: null }), failed: "codex", why: "checksum" };
  h.view.see(failed, false);
  h.again.click();
  await h.answerAgain(true);
  h.view.see({ ...failed, again: true }, false);
  await h.pass(29999);
  assert.equal(h.view.mode(), "work");
  await h.pass(1);
  assert.equal(h.view.mode(), "told");
});

test("a run the failure of which a start fixed since is done and goes", async () => {
  const h = harness();
  h.view.see({ ...running({ state: "failed", now: null }), failed: "claude", why: "network" }, false);
  h.view.see({ run: 4, state: "ready", now: null, items: [{ agent: "claude", state: "ready" }], done: 1000, total: 1000 }, false);
  assert.equal(h.view.mode(), "done");
  await h.pass(1200);
  assert.equal(h.view.mode(), "shut");
});

test("with reduced motion the spinner stands still", () => {
  const h = harness(LOGIC, true);
  h.view.see(running(), false);
  assert.equal(h.view.mode(), "work");
  assert.equal(h.spinners(), 0, "the spinner turned for reduced motion");
});

test("the one switch: on, the failure has Close, Escape closes it, and that run covers the board no more", () => {
  assert.ok(LOGIC.includes(SWITCH), "the switch is not where the cover says it is");
  const h = harness(LOGIC.replace(SWITCH, "const SETUP_MAY_CLOSE = true;"));
  const failed = { ...running({ state: "failed", now: null }), failed: "claude", why: "network" };
  h.view.see(failed, false);
  assert.equal(h.close.hidden, false);
  assert.equal(h.close.textContent, "Close");
  h.veil.on.keydown(fakeEvent({ key: "Escape", target: h.again }));
  assert.equal(h.view.mode(), "shut");
  h.view.see(failed, false);
  assert.equal(h.view.mode(), "shut", "the closed failure came back on the next reading");
  h.view.see(running({ run: 5 }), false);
  assert.equal(h.view.mode(), "work", "a new run did not cover the board");
});

test("both pages hand the cover every reading, and keep it from the onboarding, the update and the phone view", () => {
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]]) {
    assert.ok(page.includes("setupView(document.body, {"), name + " builds no cover");
    assert.ok(page.includes('fetch("/setup/again", { method: "POST" })'), name + " has no Try again");
    assert.ok(/#setupcover\{z-index:\d+\}/.test(page), name + " sets no layer for the cover");
  }
  for (const reading of ["state", "clock"])
    assert.ok(BOARD.includes("try { setupWatch(" + reading + "); }"), "the Mac page does not hand it every reading");
  assert.ok(BOARD.includes('setupCover.see(state.setup, !!state.onboarding || !!onboard.frame || updates.mode() !== "shut" ||'));
  assert.ok(BOARD.includes("document.body.classList.contains(\"phoneview-active\")"));
  assert.ok(BOARD.includes("updates.see(state.update, !!state.onboarding || !!onboard.frame || setupCover.isOpen());"),
    "the update's pop-up can stand over the cover");
  assert.ok(PHONE.includes("setupCover.see(data.live?.setup, false);"), "the phone does not read it from every reading");
});
