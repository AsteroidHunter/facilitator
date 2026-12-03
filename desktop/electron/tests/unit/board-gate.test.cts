// the window's gate on the board's address (ts/pure/board-gate.ts), with nothing running:
// which guard words shut it, what it lets through while shut, and what a ready does before it
// opens it (connections closed, workers cleared, a new pass, in that order, and only when no
// word about the board came meanwhile)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { BoardGate, cleanReady, toBoardPort, NOT_ABOUT_THE_BOARD }: import("../../ts/pure/board-gate").Api =
  require("../../src/pure/board-gate");

const O = "http://127.0.0.1:38167";
const ready = (url = O + "/", why = "launch"): GuardEvent => ({ event: "ready", mode: "owned", url, why });

// a gate a ready has opened
function opened() {
  const gate = new BoardGate();
  gate.onGuardEvent(ready());
  assert.equal(gate.open(gate.begin()), true);
  return gate;
}

test("the gate is shut at the start and opens only through a ready's work", () => {
  const gate = new BoardGate();
  assert.equal(gate.isClosed(), true);
  assert.equal(gate.allows(O + "/state", O), false, "nothing goes to the board before its first ready");
  gate.onGuardEvent({ event: "probing" });
  gate.onGuardEvent({ event: "starting", pid: 1 });
  assert.equal(gate.isClosed(), true);
  gate.onGuardEvent(ready());
  assert.equal(gate.isClosed(), true, "a ready alone does not open it");
  const token = gate.begin();
  assert.equal(gate.open(token), true);
  assert.equal(gate.isClosed(), false);
  assert.equal(gate.allows(O + "/state", O), true);
});

test("every guard word about the board shuts it, and the pass, hello and asks to quit do not", () => {
  for (const event of ["probing", "starting", "ready", "lost", "moved", "refused", "stopping", "stopped", "stop-refused", "bye"]) {
    const gate = opened();
    assert.equal(gate.isClosed(), false);
    gate.onGuardEvent({ event });
    assert.equal(gate.isClosed(), true, event);
    assert.equal(gate.allows(O + "/events", O), false, event);
  }
  assert.deepEqual(NOT_ABOUT_THE_BOARD, ["pass", "hello", "quit-asked", "replace-asked"]);
  for (const event of NOT_ABOUT_THE_BOARD) {
    const gate = opened();
    gate.onGuardEvent({ event, value: "never read" });
    assert.equal(gate.isClosed(), false, event);
    assert.equal(gate.allows(O + "/events", O), true, event);
    // and a ready's work already running is not undone by them
    const token = gate.begin();
    gate.onGuardEvent({ event });
    assert.equal(gate.open(token), true, event);
  }
});

test("a word about the board that comes while a ready's work runs leaves the gate shut", () => {
  const gate = new BoardGate();
  gate.onGuardEvent(ready());
  const token = gate.begin();
  gate.onGuardEvent({ event: "stopping" });
  assert.equal(gate.open(token), false);
  assert.equal(gate.isClosed(), true);
  // the next ready's own work opens it
  gate.onGuardEvent(ready());
  assert.equal(gate.open(token), false, "a token from before the stop is stale");
  assert.equal(gate.open(gate.begin()), true);
  assert.equal(gate.isClosed(), false);
});

test("while shut it cancels the board's own address over every scheme and nothing else", () => {
  const gate = new BoardGate();
  const hosts = ["127.0.0.1:38167", "localhost:38167", "[::1]:38167", "0.0.0.0:38167"];
  for (const scheme of ["http", "https", "ws", "wss"])
    for (const host of hosts)
      assert.equal(gate.allows(`${scheme}://${host}/events?x=1`, O), false, `${scheme}://${host}`);
  for (const url of ["http://127.0.0.1:38169/state",          // the phone's port, another program's port
                     "http://127.0.0.1:8877/state",
                     "https://example.com/",
                     "https://accounts.spotify.com/authorize",
                     "http://192.168.1.5:38167/",             // another machine's address on that port
                     "data:text/html,<p>board</p>",
                     "file:///Applications/Facilitator.app/x.html",
                     "devtools://devtools/bundled/inspector.html",
                     "blob:http://127.0.0.1:38167/6f1d",
                     "not a url", ""])
    assert.equal(gate.allows(url, O), true, url);
  assert.equal(gate.allows(O + "/state", null), true, "no board address: nothing to guard");
  // open: everything goes
  const open = opened();
  for (const url of [O + "/state", "ws://127.0.0.1:38167/x", "http://localhost:38167/"]) assert.equal(open.allows(url, O), true, url);
  // a move: the gate guards the address it is asked about
  const moved = "http://127.0.0.1:38171";
  const shut = new BoardGate();
  assert.equal(shut.allows(moved + "/state", moved), false);
  assert.equal(shut.allows(O + "/state", moved), true);
});

test("a request is the board's when it is on its port at a loopback name", () => {
  assert.equal(toBoardPort(O + "/", O), true);
  assert.equal(toBoardPort("http://localhost:38167/", O), true);
  assert.equal(toBoardPort("http://127.0.0.1:38168/", O), false);
  assert.equal(toBoardPort("ftp://127.0.0.1:38167/", O), false);
  assert.equal(toBoardPort("http://example.com:38167/", O), false);
  assert.equal(toBoardPort("http://127.0.0.1:38167/", "not an origin"), false);
});

test("a ready closes the connections, clears the workers, makes a pass, then opens the gate, in that order", async () => {
  const gate = new BoardGate();
  gate.onGuardEvent(ready());
  const calls: string[] = [];
  const steps = {
    closeConnections: async () => { calls.push("close"); assert.equal(gate.isClosed(), true); },
    clearWorkers: async (origin: string) => { calls.push("workers " + origin); assert.equal(gate.isClosed(), true); },
    enterPass: async (origin: string, from: string | null) => { calls.push(`pass ${origin} ${from}`); assert.equal(gate.isClosed(), true); return true; },
  };
  assert.equal(await cleanReady(gate, O, null, steps), true);
  assert.deepEqual(calls, ["close", "workers " + O, "pass " + O + " null"]);
  assert.equal(gate.isClosed(), false);
  assert.equal(gate.allows(O + "/state", O), true);
});

test("a move names the address the board left to the pass, and clears the workers of the new one", async () => {
  const gate = new BoardGate();
  gate.onGuardEvent({ event: "moved", from: 38167, to: 38171, why: "elsewhere" });
  const now = "http://127.0.0.1:38171";
  gate.onGuardEvent(ready(now + "/"));
  const calls: string[] = [];
  const ok = await cleanReady(gate, now, O, {
    closeConnections: async () => { calls.push("close"); },
    clearWorkers: async origin => { calls.push("workers " + origin); },
    enterPass: async (origin, from) => { calls.push(`pass ${origin} from ${from}`); },
  });
  assert.equal(ok, true);
  assert.deepEqual(calls, ["close", "workers " + now, `pass ${now} from ${O}`]);
  assert.equal(gate.allows(now + "/state", now), true);
});

test("a step that fails does not keep the board from loading, and the rest of the steps still run", async () => {
  for (const failing of ["closeConnections", "clearWorkers", "enterPass"]) {
    const gate = new BoardGate();
    gate.onGuardEvent(ready());
    const calls: string[] = [];
    const step = (name: string) => async () => { calls.push(name); if (name === failing) throw new Error("refused"); };
    const ok = await cleanReady(gate, O, null, {
      closeConnections: step("closeConnections"), clearWorkers: step("clearWorkers"), enterPass: step("enterPass"),
    });
    assert.equal(ok, true, failing);
    assert.deepEqual(calls, ["closeConnections", "clearWorkers", "enterPass"], failing);
    assert.equal(gate.isClosed(), false, failing);
  }
});

test("a board that stops again while the ready's work runs keeps the gate shut, and the next ready opens it", async () => {
  const gate = new BoardGate();
  gate.onGuardEvent(ready());
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const first = cleanReady(gate, O, null, {
    closeConnections: async () => {},
    clearWorkers: async () => { await held; },
    enterPass: async () => true,
  });
  gate.onGuardEvent({ event: "lost", mode: "owned" });
  release();
  assert.equal(await first, false);
  assert.equal(gate.isClosed(), true);
  gate.onGuardEvent(ready());
  assert.equal(await cleanReady(gate, O, null, {
    closeConnections: async () => {}, clearWorkers: async () => {}, enterPass: async () => true,
  }), true);
  assert.equal(gate.isClosed(), false);
});

test("two readys in a row: the earlier one's work does not open the gate over the later one's", async () => {
  const gate = new BoardGate();
  gate.onGuardEvent(ready());
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const first = cleanReady(gate, O, null, {
    closeConnections: async () => {}, clearWorkers: async () => { await held; }, enterPass: async () => { calls.push("first pass"); },
  });
  gate.onGuardEvent(ready(O + "/", "restart"));
  const second = cleanReady(gate, O, null, {
    closeConnections: async () => {}, clearWorkers: async () => {}, enterPass: async () => { calls.push("second pass"); },
  });
  assert.equal(await second, true);
  assert.equal(gate.isClosed(), false);
  release();
  assert.equal(await first, false, "the earlier ready's work is stale");
  assert.equal(gate.isClosed(), false, "and does not shut what the later one opened");
  assert.deepEqual(calls.sort(), ["first pass", "second pass"]);
});
