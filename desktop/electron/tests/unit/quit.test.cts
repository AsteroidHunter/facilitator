// the quit's order and its questions, with nothing running: which questions each way
// of quitting asks, and the page's "Leave site?" as a test run answers it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const { test }: typeof import("node:test") = require("node:test");
const { quitQuestions, lanesAtStake, agentsQuestion, keepsBoard, replacedLaunch, REPLACED_MS }: import("../../ts/pure/quit-order").Api =
  require("../../src/pure/quit-order");
const { LeaveQuestion, QUESTION }: import("../../ts/leave-question").Api = require("../../src/leave-question");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");

test("which questions each way of quitting asks", () => {
  // the app's own Quit, from its menu, the Dock or the menu bar item: all three
  assert.deepEqual(quitQuestions("menu"), { terminal: true, agents: true, leave: true });
  // a signal: none
  assert.deepEqual(quitQuestions("signal"), { terminal: false, agents: false, leave: false });
  // facilitator stop, which the person typed, and the Mac ending its session: not the agents one
  assert.deepEqual(quitQuestions("quit-asked"), { terminal: true, agents: false, leave: true });
  assert.deepEqual(quitQuestions("shutdown"), { terminal: true, agents: false, leave: true });
  assert.deepEqual(quitQuestions("anything else"), quitQuestions("menu"));
  // facilitator restart bringing in a new copy: the board keeps running, so no agents one
  assert.deepEqual(quitQuestions("replace"), { terminal: true, agents: false, leave: true });
});

test("only a quit for a new copy of the app leaves the board running", () => {
  assert.equal(keepsBoard("replace"), true);
  for (const start of ["menu", "signal", "quit-asked", "shutdown", "anything else"]) assert.equal(keepsBoard(start), false);
});

test("a launch right after a replace starts as the old window was, and only then", () => {
  const now = 1_000_000_000;
  assert.deepEqual(replacedLaunch(JSON.stringify({ t: now - 5000, hidden: true }), now), { hidden: true });
  assert.deepEqual(replacedLaunch(JSON.stringify({ t: now - 5000, hidden: false }), now), { hidden: false });
  assert.deepEqual(replacedLaunch(JSON.stringify({ t: now - 5000 }), now), { hidden: false });
  assert.equal(replacedLaunch(JSON.stringify({ t: now - REPLACED_MS - 1, hidden: true }), now), null, "too old");
  assert.equal(replacedLaunch(JSON.stringify({ t: now + 60000, hidden: true }), now), null, "from the future");
  for (const text of [null, "", "{", "[]", JSON.stringify({ hidden: true }), JSON.stringify({ t: "soon" })])
    assert.equal(replacedLaunch(text, now), null, String(text));
});

test("the agents question counts the projects an agent listens on or holds a card of", () => {
  assert.equal(lanesAtStake(null), 0);
  assert.equal(lanesAtStake({ listening: { alpha: false }, busy: { alpha: null } }), 0);
  assert.equal(lanesAtStake({ listening: { alpha: true, beta: false }, busy: { beta: "m4", gamma: null } }), 2);
  assert.equal(lanesAtStake({ listening: { alpha: true }, busy: { alpha: "m1" } }), 1);
  const one = agentsQuestion(1);
  assert.equal(one.message, "Quit Facilitator?");
  assert.equal(one.detail, "The board stops: the agents listening on 1 project lose it, and your phone cannot reach it " +
                           "until you open Facilitator again.");
  assert.match(agentsQuestion(3).detail, /on 3 projects lose it/);
  assert.deepEqual(one.buttons, ["Quit", "Cancel"]);
  assert.equal(one.checkboxLabel, "Don't ask again");
});

test("the page's question: Chrome's words, Cancel the default", () => {
  assert.equal(QUESTION.message, "Leave site?");
  assert.equal(QUESTION.detail, "Changes you made may not be saved.");
  assert.deepEqual(QUESTION.buttons, ["Leave", "Cancel"]);
  assert.equal(QUESTION.defaultId, 1);
  assert.equal(QUESTION.cancelId, 1);
});

test("a test run's answers: stay with none queued, the queued one otherwise; a signal's quit leaves unasked", () => {
  const lines: LogLine[] = [];
  const win = { isDestroyed: () => false, isVisible: () => false } as Electron.BrowserWindow;
  let why = "reload";
  let ask = true;
  let presented = 0;
  const q = new LeaveQuestion(win, { log: l => lines.push(l), answers: [], present: () => { presented += 1; },
                                     why: () => why, ask: () => ask });
  const page = new EventEmitter();
  q.wire(page as Electron.WebContents);
  const fire = () => {
    let prevented = false;
    page.emit("will-prevent-unload", { preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(fire(), false, "nothing queued: the page stays");
  q.answers!.push("leave");
  assert.equal(fire(), true, "leave lets the unload go ahead");
  q.answers!.push("stay");
  why = "navigate";
  assert.equal(fire(), false);
  why = "quit";
  ask = false;
  assert.equal(fire(), true, "a signal's quit leaves without asking");
  assert.equal(q.count, 4);
  assert.deepEqual(lines, [
    { kind: "leave", answer: "stay", why: "reload", asked: undefined },
    { kind: "leave", answer: "leave", why: "reload", asked: undefined },
    { kind: "leave", answer: "stay", why: "navigate", asked: undefined },
    { kind: "leave", answer: "leave", why: "quit", asked: false },
  ]);
  assert.equal(presented, 0, "a test run never puts the window up for a sheet it does not show");
  assert.deepEqual(q.last, { ...q.last, why: "quit", answer: "leave", asked: false });
});

test("the test channel's leave verb", () => {
  const p: (c: unknown) => ReturnType<typeof parseCommand> = c => parseCommand(JSON.stringify(c));
  assert.deepEqual(p({ do: "leave" }), { verb: "leave" });
  assert.deepEqual(p({ do: "leave", answer: "stay" }), { verb: "leave", answer: "stay" });
  assert.deepEqual(p({ do: "leave", answer: "leave" }), { verb: "leave", answer: "leave" });
  assert.ok(p({ do: "leave", answer: "cancel" }).error);
  assert.deepEqual(p({ do: "quit-question" }), { verb: "quit-question" });
  assert.deepEqual(p({ do: "quit-question", answer: "quit", dontAsk: true }),
                   { verb: "quit-question", answer: "quit", dontAsk: true });
  assert.deepEqual(p({ do: "quit-question", answer: "cancel" }), { verb: "quit-question", answer: "cancel", dontAsk: false });
  assert.ok(p({ do: "quit-question", answer: "stay" }).error);
  assert.ok(p({ do: "quit-question", answer: "quit", dontAsk: "yes" }).error);
});
