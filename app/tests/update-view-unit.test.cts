// The update's pop-up and progress view (updateView and updateNext in
// card-logic.js), and the phone's heading taking a new version of the board in
// place (m.html), which never reloads the page. The update's page reloads only
// once the update is done on a board that kept running, or once a board of another
// run (another epoch) answers: an answer from the board that started the update,
// which can come once more while it stops, never reloads it. Run in a vm with a
// few fake elements and a hand-turned clock; nothing here asks a real board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const plain: (v: unknown) => any = v => JSON.parse(JSON.stringify(v));

function between(text: string, from: string, to: string) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `missing: ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `missing: ${to}`);
  return text.slice(start, end);
}

// the elements the view builds, enough of each to drive it
function fakeDocument() {
  const doc = { activeElement: null, listeners: {} } as UpdateViewFakeDocument;
  doc.addEventListener = (type, fn) => { doc.listeners[type] = fn; };
  doc.createElement = tag => {
    const classes = new Set<string>(), on: Record<string, (event: object) => void> = {}, kids: UpdateViewFakeElement[] = [];
    const el: UpdateViewFakeElement = {
      tag, kids, on, dataset: {}, style: {}, attrs: {}, hidden: false, isConnected: true, textContent: "",
      set className(v) { classes.clear(); for (const c of String(v).split(/\s+/)) if (c) classes.add(c); },
      get className() { return [...classes].join(" "); },
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c), toggle: (c, want) => (want ? classes.add(c) : classes.delete(c)),
      },
      setAttribute(k, v) { el.attrs[k] = String(v); },
      append(...c) { kids.push(...c); },
      appendChild(c) { kids.push(c); return c; },
      addEventListener(type, fn) { on[type] = fn; },
      focus() { doc.activeElement = el; },
      blur() {},
      contains(x) { return x === el || kids.some(k => k.contains(x)); },
      click() { if (on.click) on.click({}); },
    };
    return el;
  };
  return doc;
}

// card-logic.js with that document, a clock turned by hand and the view's
// four calls answered by the test
function harness(inApp = true): UpdateViewHarness {
  const document = fakeDocument();
  const timers: UpdateViewTimer[] = [];
  let now = 1000;
  class Clock extends Date {
    static override now() { return now; }
  }
  const context = vm.createContext({
    console, document, AbortController,
    Date: Clock,
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].done = true; },
    setInterval: () => 0, clearInterval() {},
  } satisfies UpdateViewSandbox);
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const host = document.createElement("body");
  const calls = { ask: 0, start: 0, later: 0, reload: 0, restart: 0 };
  const answers: unknown[] = [];
  // the person's hands and the page's other screens, the test's own: ms since a key or speech to text
  // (0 while one talks), whether the restart cover or another pop-up is up, and what the app answers to Restart now
  const page = { hands: 60000, covered: false, restart: "restarting" as string | null };
  let startWith: ((answer: unknown) => void) | null = null;
  const view = vm.runInContext("updateView", context)(host, {
    ask: async () => { calls.ask++; return answers.length ? answers.shift() : null; },
    start: () => { calls.start++; return new Promise(done => { startWith = done; }); },
    later: () => { calls.later++; },
    reload: () => { calls.reload++; },
    hands: () => page.hands,
    covered: () => page.covered,
    ...(inApp ? { restart: async () => { calls.restart++; return page.restart; } } : {}),
  });
  const veil = host.kids[0];
  const [box, work] = veil.kids;
  const [title, line, code, row] = box.kids;
  const [later, yes] = row.kids;
  const words = work.kids[0].kids[1];
  const settle = () => new Promise(done => setImmediate(done));
  return {
    context, document, view, calls, answers, page, veil, box, work, title, line, code, later, yes, words,
    answerStart: async answer => { startWith!(answer); await settle(); },
    // the clock on by ms, running every timer that falls due, each one settled
    async pass(ms) {
      now += ms;
      for (const t of timers) if (!t.done && t.at <= now) { t.done = true; t.fn(); await settle(); }
    },
    settle,
  };
}

const RUN = (epoch: string, stage: string) => ({ epoch, version: "v0.2.513", state: "running", stage });

test("the epoch wait: an answer from the board that started the update never reloads the page", () => {
  const { context } = harness();
  const next = (epoch: string, answer: object | null, quiet = 0) => plain(vm.runInContext("updateNext", context)(epoch, answer, quiet));
  assert.deepEqual(next("E0", RUN("E0", "setting-up")), { do: "stage", stage: "setting-up", epoch: "E0" });
  // the old board, answering once more after it said Restarting
  assert.deepEqual(next("E0", RUN("E0", "restarting")), { do: "stage", stage: "restarting", epoch: "E0" });
  // nobody answering: the board is restarting
  assert.deepEqual(next("E0", null, 5000), { do: "wait", stage: "restarting" });
  assert.deepEqual(next("E0", { error: "not found" }, 5000), { do: "wait", stage: "restarting" },
    "an answer that names no run is not the new board");
  // the new board: another run, which started no update
  assert.deepEqual(next("E0", { epoch: "E1", version: "v0.2.516", state: "idle" }), { do: "reload" });
  // a page-only update: the same board, done
  assert.deepEqual(next("E0", { epoch: "E0", state: "done", stage: "setting-up" }), { do: "reload" });
  assert.deepEqual(next("E0", { epoch: "E0", state: "failed", message: "This checkout has uncommitted changes." }),
    { do: "fail", message: "This checkout has uncommitted changes." });
  assert.equal(next("E0", null, 90000).do, "fail", "a board that never came back is waited on for ever");
  assert.equal(next("E0", { epoch: "E0", state: "idle" }).do, "fail");
});

test("a window that learned of the update from a reading waits on the run that answers it running", () => {
  const { context } = harness();
  const next = (epoch: string | null, answer: object | null) => plain(vm.runInContext("updateNext", context)(epoch, answer, 0));
  assert.deepEqual(next(null, RUN("E0", "downloading")), { do: "stage", stage: "downloading", epoch: "E0" });
  assert.deepEqual(next(null, { epoch: "E1", state: "idle" }), { do: "reload" }, "the update had already ended");
  assert.deepEqual(next(null, { epoch: "E0", state: "done" }), { do: "reload" });
});

test("the feasibility run, answer by answer: the page reloads on the new board's first answer and on nothing before", () => {
  const { context } = harness();
  const step = vm.runInContext("updateNext", context);
  // as in the proof's third run: two answers from the old board, one refused
  // connection, then the new board's
  const seen = [RUN("E0", "setting-up"), RUN("E0", "restarting"), null, RUN("E0", "restarting"),
                { epoch: "E1", state: "idle" }].map(answer => step("E0", answer, 0).do);
  assert.deepEqual(seen, ["stage", "stage", "wait", "stage", "reload"]);
});

test("the pop-up asks, Yes frosts the board, and the board is asked only once it has answered the yes", async () => {
  const h = harness();
  h.view.see({ offer: "v0.2.516", version: "v0.2.513" }, false);
  assert.equal(h.view.mode(), "ask");
  assert.ok(h.veil.classList.contains("open") && h.veil.classList.contains("qn-veil") && h.veil.classList.contains("sp-veil"));
  assert.ok(h.box.classList.contains("qn-glass"), "the box is not the board's glass");
  assert.equal(h.title.textContent, "Update Facilitator?");
  assert.equal(h.line.textContent, "v0.2.516 is ready. You have v0.2.513.");
  assert.equal(h.yes.textContent, "Yes");
  assert.equal(h.later.textContent, "Remind me later");
  assert.ok(h.yes.classList.contains("qn-glass"), "Yes is not the glass pill");
  assert.equal(h.document.activeElement, h.box, "a button holds the focus, so a stray Enter would start an update");

  h.yes.click();
  await h.settle();
  assert.equal(h.view.mode(), "work");
  assert.ok(h.veil.classList.contains("frost"), "the board did not frost over");
  assert.equal(h.words.textContent, "Downloading update");
  assert.equal(h.calls.start, 1);
  assert.equal(h.calls.ask, 0, "the board was asked before it had answered the yes");

  h.answers.push(RUN("E0", "downloading"));
  await h.answerStart({ ok: true, epoch: "E0" });
  assert.equal(h.calls.ask, 1);
  assert.equal(h.words.textContent, "Downloading update");
  h.answers.push(RUN("E0", "setting-up"));
  await h.pass(400);
  assert.equal(h.words.textContent, "Setting up");
  h.answers.push(RUN("E0", "updating-app"));
  await h.pass(400);
  assert.equal(h.words.textContent, "Updating the app", "the app's build has its own stage");
  assert.equal(h.work.kids[1].kids[0].style.transform, "scaleX(0.75)", "the bar stands between Setting up and Restarting");
  h.answers.push(RUN("E0", "restarting"));
  await h.pass(400);
  assert.equal(h.words.textContent, "Restarting");
  assert.equal(h.work.kids[1].kids[0].style.transform, "scaleX(0.88)");
  await h.pass(400);   // nothing answers
  assert.equal(h.words.textContent, "Restarting");
  h.answers.push(RUN("E0", "restarting"));   // the old board, once more
  await h.pass(400);
  assert.equal(h.calls.reload, 0, "the page reloaded on the old board's answer");
  h.answers.push({ epoch: "E1", version: "v0.2.516", state: "idle" });
  await h.pass(400);
  assert.equal(h.calls.reload, 0, "the bar did not fill before the reload");
  await h.pass(350);
  assert.equal(h.calls.reload, 1);
});

test("Remind me later puts the pop-up away, tells the board, and this page does not ask again", async () => {
  const h = harness();
  const offer = { offer: "v0.2.516", version: "v0.2.513" };
  h.view.see(offer, false);
  h.later.click();
  assert.equal(h.calls.later, 1);
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.veil.classList.contains("open"), false);
  h.view.see(offer, false);
  assert.equal(h.view.mode(), "shut", "the same offer came back on the next reading");
  h.view.see({ offer: "v0.2.517", version: "v0.2.513" }, false);
  assert.equal(h.view.mode(), "ask", "a newer offer is still asked");
});

test("a refusal shows the update's own line in the same box with Close, and nothing is asked again", async () => {
  const h = harness();
  const offer = { offer: "v0.2.516", version: "v0.2.513" };
  h.view.see(offer, false);
  h.yes.click();
  h.answers.push({ epoch: "E0", state: "failed", stage: "downloading", message: "This checkout has uncommitted changes." });
  await h.answerStart({ ok: true, epoch: "E0" });
  assert.equal(h.view.mode(), "told");
  assert.equal(h.veil.classList.contains("frost"), false);
  assert.equal(h.title.textContent, "The update failed");
  assert.equal(h.line.textContent, "This checkout has uncommitted changes.");
  assert.equal(h.yes.textContent, "Close");
  assert.equal(h.later.hidden, true);
  assert.equal(h.calls.reload, 0);
  h.yes.click();
  assert.equal(h.view.mode(), "shut");
  h.view.see(offer, false);
  assert.equal(h.view.mode(), "shut");
});

test("a refusal that names the command to try again shows it under the line, on a line of its own, as code", async () => {
  const h = harness();
  const offer = { offer: "v0.2.516", version: "v0.2.513" };
  const said = "The board updated, but the app could not be rebuilt. To try again, run:";
  h.view.see(offer, false);
  assert.equal(h.code.tag, "pre", "the command is not set apart as a code block");
  assert.ok(h.code.classList.contains("up-code"));
  assert.equal(h.code.hidden, true, "a code block shows under the question");
  assert.deepEqual(h.box.kids.map(kid => kid.tag), ["div", "p", "pre", "div"], "the command is not between the line and the buttons");
  h.yes.click();
  h.answers.push({ epoch: "E0", state: "failed", stage: "updating-app", message: said, command: "facilitator app restart" });
  await h.answerStart({ ok: true, epoch: "E0" });
  assert.equal(h.view.mode(), "told");
  assert.equal(h.title.textContent, "The update failed");
  assert.equal(h.line.textContent, said, "the command is in the line, not under it");
  assert.equal(h.code.textContent, "facilitator app restart");
  assert.equal(h.code.hidden, false);
  assert.equal(h.yes.textContent, "Close");
  h.yes.click();
  assert.equal(h.view.mode(), "shut");
  // the same box asks again about a newer version without the command
  h.view.see({ offer: "v0.2.517", version: "v0.2.513" }, false);
  assert.equal(h.view.mode(), "ask");
  assert.equal(h.code.hidden, true);
  // and a refusal with no command shows none
  h.yes.click();
  h.answers.push({ epoch: "E1", state: "failed", stage: "downloading", message: "This checkout has uncommitted changes." });
  await h.answerStart({ ok: true, epoch: "E1" });
  assert.equal(h.line.textContent, "This checkout has uncommitted changes.");
  assert.equal(h.code.hidden, true);
  assert.equal(h.code.textContent, "");
});

test("updateNext hands the command on with a failed answer's message, and only then", () => {
  const { context } = harness();
  const next = (answer: object) => plain(vm.runInContext("updateNext", context)("E0", answer, 0));
  assert.deepEqual(next({ epoch: "E0", state: "failed", message: "Stopped. Run:", command: "facilitator restart" }),
    { do: "fail", message: "Stopped. Run:", command: "facilitator restart" });
  assert.deepEqual(next({ epoch: "E0", state: "failed", message: "Stopped." }), { do: "fail", message: "Stopped." });
  assert.deepEqual(next({ epoch: "E0", state: "failed", command: "facilitator restart" }),
    { do: "fail", message: "The update did not finish." }, "a command with no line to go under");
});

test("nothing goes up while the onboarding covers the board, and another window's update shows its progress", async () => {
  const h = harness();
  h.view.see({ offer: "v0.2.516", version: "v0.2.513" }, true);
  assert.equal(h.view.mode(), "shut");
  h.answers.push(RUN("E0", "setting-up"));
  h.view.see({ running: true }, false);
  assert.equal(h.view.mode(), "work");
  await h.settle();
  assert.equal(h.words.textContent, "Setting up");
  assert.equal(h.calls.start, 0, "a window that only watches started an update");
  h.answers.push({ epoch: "E1", state: "idle" });
  await h.pass(400);
  await h.pass(350);
  assert.equal(h.calls.reload, 1);
});

test("on the downloaded app's board nothing is offered, and a clone's offer and Yes are as they were", async () => {
  const h = harness();
  h.view.see({ app: true, offer: "v0.5.0", version: "v0.4.102" }, false);
  assert.equal(h.view.mode(), "shut", "the app's board offered an update");
  h.view.see({ offer: "v0.5.0", version: "v0.4.102" }, false);
  assert.equal(h.view.mode(), "ask");
  assert.equal(h.title.textContent, "Update Facilitator?");
  assert.equal(h.later.hidden, false);
  h.yes.click();
  await h.settle();
  assert.equal(h.calls.start, 1, "a clone's Yes did not start the update");
});

const READY = (extra: object = {}) => ({ app: true, ready: "v0.5.0", quiet: true, version: "v0.4.102", ...extra });

test("the downloaded app's ready line comes up in its approved words, with Restart now and Later", () => {
  const h = harness();
  h.view.see(READY(), true);
  assert.equal(h.view.mode(), "shut", "it went up over the onboarding");
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "note");
  assert.ok(h.veil.classList.contains("open"));
  assert.equal(h.veil.classList.contains("frost"), false);
  assert.equal(h.title.textContent, "Update ready");
  assert.equal(h.line.textContent, "v0.5.0 is downloaded. Restart Facilitator to start using it.");
  assert.equal(h.yes.textContent, "Restart now");
  assert.equal(h.later.textContent, "Later");
  assert.equal(h.later.hidden, false, "no Later beside it");
  assert.equal(h.code.hidden, true);
  assert.equal(h.document.activeElement, h.box, "a button holds the focus, so a stray Enter would restart the app");
  assert.ok(h.yes.classList.contains("qn-glass"), "Restart now is not the glass pill");
  assert.equal(h.calls.restart, 0);
});

test("the ready line waits for a quiet moment: agents busy at the due time, quiet hours later", async () => {
  const h = harness();
  // due at 9, the board says an agent works
  h.view.see(READY({ quiet: false }), false);
  assert.equal(h.view.mode(), "shut", "it came up while agents worked");
  // each reading says the same for hours; the pop-up never comes
  for (let i = 0; i < 6; i++) {
    await h.pass(60 * 60 * 1000);
    h.view.see(READY({ quiet: false }), false);
    assert.equal(h.view.mode(), "shut");
  }
  // 3 PM: nothing runs now, and the pop-up comes up with that reading
  h.view.see(READY({ quiet: true }), false);
  assert.equal(h.view.mode(), "note", "it did not come up at the first quiet moment");
});

test("a quiet moment that comes between two readings is found by the page's own look", async () => {
  const h = harness();
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "note");
  const g = harness();
  g.page.hands = 0;
  g.view.see(READY(), false);
  g.page.hands = 60000;   // nothing else says anything: the page looks again by itself
  await g.pass(1000);
  assert.equal(g.view.mode(), "note");
});

test("never while keys or speech to text are active: the person must have been still for 5 seconds", async () => {
  const h = harness();
  h.page.hands = 1200;   // a key pressed a moment ago
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "shut", "it came up over typing");
  h.page.hands = 4999;
  await h.pass(1000);
  assert.equal(h.view.mode(), "shut", "it came up one millisecond early");
  h.page.hands = 0;      // talking into a reply box: hands is 0 for as long as it listens
  await h.pass(3000);
  assert.equal(h.view.mode(), "shut", "it came up over speech to text");
  h.page.hands = 5000;
  await h.pass(1000);
  assert.equal(h.view.mode(), "note", "it did not come up once the hands were still");
  assert.equal(h.calls.restart + h.calls.later + h.calls.start, 0, "something was done for the person");
});

test("once up it stays up: a reading that says something runs now, or keys pressed, do not take it away", async () => {
  const h = harness();
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "note");
  h.page.hands = 0;
  h.view.see(READY({ quiet: false }), false);
  await h.pass(5000);
  assert.equal(h.view.mode(), "note");
  assert.equal(h.title.textContent, "Update ready");
  h.view.see(null, false);
  assert.equal(h.view.mode(), "note", "a reading with nothing in it closed it");
});

test("Later puts it away, tells the board, restarts nothing, and the board's next day brings it back", async () => {
  const h = harness();
  h.view.see(READY(), false);
  h.later.click();
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.veil.classList.contains("open"), false);
  assert.equal(h.calls.later, 1, "the board was not told to keep it down");
  assert.equal(h.calls.restart + h.calls.start + h.calls.reload, 0, "Later restarted, updated or reloaded");
  // a reading made before the board took the Later in does not bring it back
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "shut", "the same line came back on a reading still on its way");
  await h.pass(3000);
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "shut");
  // the board keeps it down for 24 hours, so no reading carries it; then readings carry it again
  await h.pass(24 * 60 * 60 * 1000);
  h.view.see(READY({ quiet: false }), false);
  assert.equal(h.view.mode(), "shut", "due again, but agents work");
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "note", "it never came back");
  assert.equal(h.line.textContent, "v0.5.0 is downloaded. Restart Facilitator to start using it.");
  // Escape is Later too
  h.veil.on.keydown({ key: "Escape", stopPropagation() {}, preventDefault() {} });
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.calls.later, 2);
});

test("Restart now hands the restart to the app, which asks first when something runs; the box stays until it goes", async () => {
  const h = harness();
  h.view.see(READY(), false);
  h.yes.click();
  await h.settle();
  assert.equal(h.calls.restart, 1);
  assert.equal(h.calls.later + h.calls.start + h.calls.reload, 0);
  assert.equal(h.view.mode(), "note", "the box went before the app restarted");
  // the app asked Quit's question, and the answer was Cancel: nothing ended, the box is as it was
  h.page.restart = "kept";
  h.yes.click();
  await h.settle();
  assert.equal(h.calls.restart, 2, "Restart now was not answered again after a Cancel");
  assert.equal(h.view.mode(), "note");
  // the app holds no download after all: the box goes and the board is told, as Later does
  h.page.restart = "none";
  h.yes.click();
  await h.settle();
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.calls.later, 1);
});

test("a second press while the app is asking is not a second restart", async () => {
  const h = harness();
  h.view.see(READY(), false);
  h.yes.click();
  h.yes.click();
  await h.settle();
  assert.equal(h.calls.restart, 1);
});

test("never stacked: not over the restart cover or another pop-up, and not while another screen of the update is up", async () => {
  const h = harness();
  h.page.covered = true;
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "shut", "it came up over the restart cover or another pop-up");
  await h.pass(5000);
  assert.equal(h.view.mode(), "shut");
  h.page.covered = false;
  await h.pass(1000);
  assert.equal(h.view.mode(), "note", "it did not come up once the other screen had gone");
  // one box at a time: a clone's offer or the error line meanwhile builds nothing over it
  h.view.see({ offer: "v0.5.1", version: "v0.4.102" }, false);
  h.view.see({ app: true, failed: "v0.5.1", version: "v0.4.102" }, false);
  assert.equal(h.view.mode(), "note");
  assert.equal(h.title.textContent, "Update ready");
  // a window that only watches an update that runs shows the progress, never the ready line
  const g = harness();
  g.answers.push(RUN("E0", "setting-up"));
  g.view.see({ running: true, app: true, ready: "v0.5.0", quiet: true }, false);
  assert.equal(g.view.mode(), "work");
});

test("outside the app a board page has nothing to restart with, so the ready line is not shown", async () => {
  const h = harness(false);
  h.view.see(READY(), false);
  assert.equal(h.view.mode(), "shut");
  await h.pass(5000);
  assert.equal(h.view.mode(), "shut");
  // the error line is shown anywhere, as it was
  h.view.see({ app: true, failed: "v0.5.0", version: "v0.4.102" }, false);
  assert.equal(h.view.mode(), "note");
});

test("the downloaded app's error line, with the refusal's title and Close", () => {
  const h = harness();
  h.view.see({ app: true, failed: "v0.5.0", version: "v0.4.102" }, false);
  assert.equal(h.view.mode(), "note");
  assert.equal(h.title.textContent, "The update failed");
  assert.equal(h.line.textContent, "v0.5.0 could not be downloaded. Facilitator will try again tomorrow.");
  assert.equal(h.yes.textContent, "Close");
  assert.equal(h.later.hidden, true);
  h.yes.click();
  assert.equal(h.view.mode(), "shut");
  assert.equal(h.calls.later, 1);
  assert.equal(h.calls.start, 0);
  // once downloaded after all, the ready line still says so, with Restart now and Later
  h.view.see(READY(), false);
  assert.equal(h.title.textContent, "Update ready");
  assert.equal(h.later.hidden, false);
  assert.equal(h.yes.textContent, "Restart now");
});

test("the update that did not come back says to quit and reopen where the app shows it, and keeps the command elsewhere", () => {
  const { context } = harness();
  const next = (app: boolean) => plain(vm.runInContext("updateNext", context)("E0", null, 90000, app));
  assert.deepEqual(next(true), { do: "fail", message: "The board did not come back after the update. Quit and reopen Facilitator." });
  assert.deepEqual(next(false), { do: "fail", message: "The board did not come back after the update. Start it with: facilitator run" });
  assert.deepEqual(plain(vm.runInContext("updateNext", context)("E0", null, 90000)),
    { do: "fail", message: "The board did not come back after the update. Start it with: facilitator run" },
    "the line a terminal-only route shows changed");
});

test("the phone shows a new version of the board in its heading in place, and never reloads for it", () => {
  // the heading's kept copy, then the page's reading of the version (the restart cover's own block is left out)
  const block = between(PHONE, "// the heading's mark and version are the board page's own", "function setHome(on") + "\n" +
    between(PHONE, "// A NEW VERSION OF THE BOARD", "// THE BOARD RESTARTING, AND THE PAGE'S OWN CODE CHANGING");
  const listeners: Record<string, () => void> = {};
  const reloads: number[] = [];
  const heading = { textContent: "" }, mark = { style: { backgroundImage: "" }, classList: { add(){} } };
  const keep = new Map<string, string>();
  const document: { activeElement: { tagName: string }; addEventListener(type: string, fn: () => void): void;
    getElementById(id: string): unknown } = {
    activeElement: { tagName: "BODY" }, addEventListener: (type, fn) => { listeners[type] = fn; },
    getElementById: id => (id === "homeversion" ? heading : id === "homemark" ? mark : null),
  };
  const context = vm.createContext({ document, location: { reload: () => reloads.push(1) },
    localStorage: { getItem: (k: string) => keep.get(k) ?? null, setItem: (k: string, v: string) => { keep.set(k, v); },
                    removeItem: (k: string) => { keep.delete(k); } },
    setTimeout: fn => fn() } satisfies UpdateViewPhoneSandbox);
  vm.runInContext(block, context);
  const key = vm.runInContext("BRAND_KEY", context);
  const at = Date.now();
  keep.set(key, JSON.stringify({ version: "v0.2.513", mark: "data:image/png;base64,AAAA", at }));
  vm.runInContext("brandStart()", context);
  assert.equal(heading.textContent, "v0.2.513");
  const seen = vm.runInContext("versionSeen", context);
  seen("v0.2.513");
  seen("v0.2.513");
  seen(undefined);
  assert.equal(reloads.length, 0, "the version the page loaded with reloaded it");
  assert.equal(heading.textContent, "v0.2.513");
  document.activeElement = { tagName: "TEXTAREA" };
  seen("v0.2.516");
  assert.equal(heading.textContent, "v0.2.516", "the heading did not take the new version under the caret");
  document.activeElement = { tagName: "BODY" };
  seen("v0.2.517");
  assert.equal(heading.textContent, "v0.2.517");
  assert.deepEqual(JSON.parse(keep.get(key)!), { version: "v0.2.517", mark: "data:image/png;base64,AAAA", at });
  assert.equal(reloads.length, 0, "a new version reloaded the page");
  assert.deepEqual(Object.keys(listeners), [], "a new version waits on the page's focus to reload it");
});
