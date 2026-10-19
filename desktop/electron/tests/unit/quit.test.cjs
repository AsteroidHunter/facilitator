// the quit's order and its questions, with nothing running: which questions each way
// of quitting asks, and the page's "Leave site?" as a test run answers it
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { quitQuestions } = require("../../src/pure/quit-order");
const { LeaveQuestion, QUESTION } = require("../../src/leave-question");
const { parseCommand } = require("../../src/pure/commands");

test("a quit from the app asks the terminal's and the page's questions; a signal asks none", () => {
  assert.deepEqual(quitQuestions("menu"), { terminal: true, leave: true });
  assert.deepEqual(quitQuestions("signal"), { terminal: false, leave: false });
  assert.deepEqual(quitQuestions("anything else"), quitQuestions("menu"));
});

test("the page's question: Chrome's words, Cancel the default", () => {
  assert.equal(QUESTION.message, "Leave site?");
  assert.equal(QUESTION.detail, "Changes you made may not be saved.");
  assert.deepEqual(QUESTION.buttons, ["Leave", "Cancel"]);
  assert.equal(QUESTION.defaultId, 1);
  assert.equal(QUESTION.cancelId, 1);
});

test("a test run's answers: stay with none queued, the queued one otherwise; a signal's quit leaves unasked", () => {
  const lines = [];
  const win = { isDestroyed: () => false, isVisible: () => false };
  let why = "reload";
  let ask = true;
  let presented = 0;
  const q = new LeaveQuestion(win, { log: l => lines.push(l), answers: [], present: () => { presented += 1; },
                                     why: () => why, ask: () => ask });
  const page = new EventEmitter();
  q.wire(page);
  const fire = () => {
    let prevented = false;
    page.emit("will-prevent-unload", { preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(fire(), false, "nothing queued: the page stays");
  q.answers.push("leave");
  assert.equal(fire(), true, "leave lets the unload go ahead");
  q.answers.push("stay");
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
  const p = c => parseCommand(JSON.stringify(c));
  assert.deepEqual(p({ do: "leave" }), { verb: "leave" });
  assert.deepEqual(p({ do: "leave", answer: "stay" }), { verb: "leave", answer: "stay" });
  assert.deepEqual(p({ do: "leave", answer: "leave" }), { verb: "leave", answer: "leave" });
  assert.ok(p({ do: "leave", answer: "cancel" }).error);
});
