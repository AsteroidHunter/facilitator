// the quit's order and its questions, with nothing running: which questions each way
// of quitting asks, and the page's "Leave site?" as a test run answers it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const { test }: typeof import("node:test") = require("node:test");
const { quitQuestions, lanesAtStake, agentsQuestion, keepsBoard, replacedLaunch, REPLACED_MS }: import("../../ts/pure/quit-order").Api =
  require("../../src/pure/quit-order");
const { LeaveQuestion, QUESTION }: import("../../ts/leave-question").Api = require("../../src/leave-question");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");
const { keyHeaders, readState, ProvenBoard }: import("../../ts/pure/agent-key").Api = require("../../src/pure/agent-key");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const http: typeof import("node:http") = require("node:http");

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
  // Restart now on the "Update ready" pop-up: the agents are the operator's and run on across it, so no agents one
  // either, but the terminal's question and the page's own "Leave site?" are asked as always
  assert.deepEqual(quitQuestions("update"), { terminal: true, agents: false, leave: true });
});

test("only a quit for a new copy of the app, or for an update, leaves the board, the operator and the agents running", () => {
  assert.equal(keepsBoard("replace"), true);
  assert.equal(keepsBoard("update"), true, "the guard is told to detach, not quit, so nothing the operator keeps ends");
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
  assert.equal(one.detail, "Quitting also stops the agents this app started, and the board. Agents listening on 1 project " +
                           "lose the board, and your phone can't reach it until you open Facilitator again. " +
                           "Workers they started carry on when you open Facilitator again.");
  assert.match(agentsQuestion(3).detail, /on 3 projects lose the board/);
  assert.match(agentsQuestion(3).detail, / Workers they started carry on when you open Facilitator again\.$/);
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

// a stand-in board that refuses a read of /state without the key, as the locked board does
async function standInBoard(key: string) {
  const seen: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.authorization);
    if (req.url !== "/state" || req.headers.authorization !== "Bearer " + key) {
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "locked" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ listening: { alpha: true }, busy: {} }));
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const origin = "http://127.0.0.1:" + (server.address() as import("node:net").AddressInfo).port;
  return { origin, seen, close: () => new Promise<void>(done => server.close(() => done())) };
}

// the guard's word that the board at this address is ready, for a board it started (owned) or one it read back
// as this folder's own server (verified)
const ready = (origin: string, more: Partial<GuardEvent> = {}): GuardEvent => ({ event: "ready", url: origin + "/", mode: "owned", ...more });
const provenAt = (origin: string, more: Partial<GuardEvent> = {}) => {
  const proven = new ProvenBoard();
  proven.onGuardEvent(ready(origin, more));
  return proven;
};

test("the agents question reads /state with the key from data/agent.key, read again at each ask", async () => {
  const key = "k".repeat(43), other = "j".repeat(43);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-quit-key-"));
  fs.mkdirSync(path.join(folder, "data"));
  const board = await standInBoard(key);
  const proven = provenAt(board.origin);
  try {
    // no key file: the locked board refuses and the question asks nothing
    assert.equal(await readState(board.origin, folder, 2000, proven), null);
    assert.equal(lanesAtStake(await readState(board.origin, folder, 2000, proven)), 0);
    fs.writeFileSync(path.join(folder, "data", "agent.key"), key + "\n");
    const state = await readState(board.origin, folder, 2000, proven);
    assert.equal(lanesAtStake(state), 1, "with the key the agent that listens is counted");
    // the board made a new key (data deleted): the next ask carries the new one, not a held one
    fs.writeFileSync(path.join(folder, "data", "agent.key"), other + "\n");
    assert.equal(await readState(board.origin, folder, 2000, proven), null, "the old key is refused");
    assert.equal(board.seen.at(-1), "Bearer " + other, "the file was read again");
  } finally {
    await board.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("the key is a bearer header only for a file of the board's key shape", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-quit-key-"));
  fs.mkdirSync(path.join(folder, "data"));
  const file = path.join(folder, "data", "agent.key");
  try {
    assert.deepEqual(keyHeaders(folder), {}, "no file");
    assert.deepEqual(keyHeaders(null), {}, "no folder");
    for (const text of ["", "short", "a b".repeat(20), "x".repeat(44), "x".repeat(42) + "\r\nHost: evil"]) {
      fs.writeFileSync(file, text);
      assert.deepEqual(keyHeaders(folder), {}, JSON.stringify(text));
    }
    fs.writeFileSync(file, "A-_".repeat(14) + "a\n");
    assert.deepEqual(keyHeaders(folder), { Authorization: "Bearer " + "A-_".repeat(14) + "a" });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("the key goes only to a board the guard has shown is this folder's, and only while that was its last word", async () => {
  const key = "k".repeat(43);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-quit-key-"));
  fs.mkdirSync(path.join(folder, "data"));
  fs.writeFileSync(path.join(folder, "data", "agent.key"), key + "\n");
  const board = await standInBoard(key);
  const other = await standInBoard(key);
  const asks = async (proven: InstanceType<typeof ProvenBoard>) => {
    const before = board.seen.length;
    const state = await readState(board.origin, folder, 2000, proven);
    assert.equal(board.seen.length, before + 1, "the call was made");
    return { state, sent: board.seen.at(-1) };
  };
  try {
    // before any ready: no key is sent, and the locked board refuses
    const none = new ProvenBoard();
    assert.deepEqual(await asks(none), { state: null, sent: undefined });
    // a ready for a board the guard only attached to and could not read back as this folder's: no key
    assert.deepEqual(await asks(provenAt(board.origin, { mode: "attached", verified: false })), { state: null, sent: undefined });
    assert.deepEqual(await asks(provenAt(board.origin, { mode: "attached" })), { state: null, sent: undefined });
    // a board the guard started, or attached to and verified as this folder's own server: the key goes
    for (const more of [{ mode: "owned" }, { mode: "attached", verified: true }, { mode: "adopted", verified: true }]) {
      const got = await asks(provenAt(board.origin, more));
      assert.equal(got.sent, "Bearer " + key, JSON.stringify(more));
      assert.equal(lanesAtStake(got.state), 1);
    }
    // a ready for another address says nothing of this one
    assert.deepEqual(await asks(provenAt(other.origin)), { state: null, sent: undefined });
    // a ready url that is not the loopback root of a usable port proves nothing
    for (const url of ["", "http://127.0.0.1:80/", board.origin, board.origin + "/x", "http://localhost:" + board.origin.split(":").pop() + "/"]) {
      const proven = new ProvenBoard();
      proven.onGuardEvent({ event: "ready", url, mode: "owned" });
      assert.deepEqual(await asks(proven), { state: null, sent: undefined }, url);
    }
    // any later word about the board takes the proof away until the next ready; the guard's pass and hello change nothing
    for (const word of ["lost", "moved", "probing", "starting", "refused", "stopped", "stopping", "stop-refused", "bye"]) {
      const proven = provenAt(board.origin);
      proven.onGuardEvent({ event: word });
      assert.deepEqual(await asks(proven), { state: null, sent: undefined }, word);
      proven.onGuardEvent(ready(board.origin));
      assert.equal((await asks(proven)).sent, "Bearer " + key, word + ", then ready again");
    }
    for (const word of ["pass", "hello"]) {
      const proven = provenAt(board.origin);
      proven.onGuardEvent({ event: word });
      assert.equal((await asks(proven)).sent, "Bearer " + key, word);
    }
    // a board that moved: the proof was for the old address
    const moved = provenAt(board.origin);
    moved.onGuardEvent(ready(other.origin));
    assert.deepEqual(await asks(moved), { state: null, sent: undefined });
    // the other board never saw a key in all of it
    assert.deepEqual(other.seen.filter(seen => seen !== undefined), []);
  } finally {
    await board.close();
    await other.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("the key's header for a call is none for an address the guard has not proven, whatever the file holds", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-quit-key-"));
  fs.mkdirSync(path.join(folder, "data"));
  fs.writeFileSync(path.join(folder, "data", "agent.key"), "k".repeat(43) + "\n");
  try {
    const proven = provenAt("http://127.0.0.1:8877");
    assert.deepEqual(proven.headers("http://127.0.0.1:8877", folder), { Authorization: "Bearer " + "k".repeat(43) });
    assert.deepEqual(proven.headers("http://127.0.0.1:8878", folder), {});
    assert.deepEqual(proven.headers(null, folder), {});
    assert.deepEqual(proven.headers("http://127.0.0.1:8877", null), {});
    assert.deepEqual(new ProvenBoard().headers("http://127.0.0.1:8877", folder), {});
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
