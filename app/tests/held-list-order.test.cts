// The list held still after a send, without a browser: the order left and right
// walk, its catch-up on a click in the list and after a quiet spell, a card leaving
// Doing, a new card going above the held cards at once, and the jump to the card that
// has waited longest reading the real order.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

type Listener = (e?: unknown) => void;
// card-logic.js in a sandbox with a clock of its own: timers run only when the
// test moves the clock on, and the page's own listeners are kept to be fired
function logicWith(state: { boxes: Record<string, unknown>[] }, selected: string | null) {
  let now = 0, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const windowListeners: Record<string, Listener[]> = {};
  const listListeners: Record<string, Listener[]> = {};
  const redraws: number[] = [];
  const calls: string[] = [];
  const sandbox: NextCardSandbox = {
    console, Date, setInterval, clearInterval,
    setTimeout: (fn: () => void, ms = 0) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id: number | null) => { if (id != null) timers.delete(id); },
    addEventListener: (type: string, fn: Listener) => { (windowListeners[type] ||= []).push(fn); },
    document: { createElement: () => ({}), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: text => String(text || "") } satisfies Pick<CardMarkdownApi, "render">,
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: state, selectedId: selected, activeOwner: "lane", lastSel: {},
    select: (id: string) => { calls.push(id); sandbox.selectedId = id; },
    deselect: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(require("node:fs").readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
  const list = { addEventListener: (type: string, fn: Listener) => { (listListeners[type] ||= []).push(fn); } };
  sandbox.installHeldOrder(list, () => redraws.push(now));
  const page = {
    sandbox, calls, redraws,
    // the clock moves on, and every timer due by then runs in turn
    wait(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
    key() { for (const fn of windowListeners.keydown || []) fn({}); },
    tap() { for (const fn of windowListeners.pointerdown || []) fn({}); },
    clickInList() { page.tap(); for (const fn of listListeners.click || []) fn({}); page.wait(0); },
    // the Doing list as both pages draw it, and the step their arrows take on it
    shown: () => [...sandbox.viewPoolFor(state, "todo").map((b: { id: string }) => b.id)],
    real: () => [...sandbox.viewPoolFor(state, "todo", true).map((b: { id: string }) => b.id)],
    step(dx: number) {
      const pool = page.shown();
      const at = pool.indexOf(sandbox.selectedId);
      sandbox.selectedId = pool[(at + dx + pool.length) % pool.length];
      return sandbox.selectedId;
    },
    held: () => !!vm.runInContext("heldOrder", sandbox),
  };
  return page;
}
const card = (id: string, extra?: object) => ({ id, owner: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, ...extra });
// three cards waiting on the reader, oldest first, and one the agent is on
const lane = () => ({ boxes: [
  card("a", { agentTs: 10 }), card("b", { agentTs: 20 }), card("c", { agentTs: 30 }),
  card("w", { state: "working", ball: "me", ts: 5 }),
] });
// what a send does to its card once the board has it: the turn goes to the agent
function sent(state: { boxes: Record<string, unknown>[] }, id: string) {
  Object.assign(state.boxes.find(b => b.id === id)!, { ball: "me", state: "queued", ts: 99 });
}

test("the quiet spell is one named constant of 30 seconds", () => {
  const { sandbox } = logicWith(lane(), "b");
  assert.equal(vm.runInContext("HELD_ORDER_IDLE_MS", sandbox), 30000);
});

test("send on B, between A and C: right gives C, then left gives B", () => {
  const state = lane();
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  assert.deepEqual(page.real(), ["a", "c", "b", "w"], "the board's own order sorts B down");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"], "the list keeps the order on screen");
  page.key();
  assert.equal(page.step(1), "c");
  page.key();
  assert.equal(page.step(-1), "b");
});

test("without a send the list follows the board's order as before", () => {
  const state = lane();
  const page = logicWith(state, "b");
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.held(), false);
});

test("cards change colour where they stand, and a second send keeps the order first taken", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  // a reply lands on the card the agent was on: it turns yellow in place
  Object.assign(state.boxes.find(b => b.id === "w")!, { ball: "you", state: "yours", agentTs: 1 });
  assert.deepEqual(page.real(), ["w", "a", "c", "b"]);
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  page.step(1);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "c");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
});

test("a click in the list catches it up, after the click has picked its card", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  page.clickInList();
  assert.equal(page.held(), false);
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.redraws.length, 1, "the page draws its list again at once");
  // a click with nothing held draws nothing
  page.clickInList();
  assert.equal(page.redraws.length, 1);
});

test("30 seconds after the latest send catch it up; another send starts the wait again", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  page.wait(20000);
  page.step(1);
  page.sandbox.holdListOrder("c");
  sent(state, "c");
  Object.assign(state.boxes.find(b => b.id === "b")!, { state: "working" });
  page.wait(29999);
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"], "still held 29.999 seconds after the send on C");
  page.wait(1);
  assert.equal(page.held(), false);
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.redraws.length, 1);
});

test("keys and taps on another card do not keep a green card in its old place", () => {
  // send on B, step to C and keep typing and tapping there: B, green now, takes
  // its real place 30 seconds after the send, as the list catches up
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  Object.assign(state.boxes.find(b => b.id === "b")!, { state: "working" });
  page.key();
  assert.equal(page.step(1), "c");
  for (let i = 0; i < 5; i++){ page.wait(5000); page.key(); page.tap(); }
  page.wait(4999);
  assert.equal(page.held(), true, "held still 29.999 seconds after the send");
  page.wait(1);
  assert.equal(page.held(), false, "the keys and taps on C do not hold the list past 30 seconds");
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.redraws.length, 1, "the page draws its list again at once");
  page.key();
  page.tap();
  page.wait(60000);
  assert.equal(page.redraws.length, 1, "nothing is held again until the next send");
});

test("a card closed or deleted meanwhile drops out of the held order at once", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  Object.assign(state.boxes.find(b => b.id === "c")!, { done: true, state: "done" });
  assert.deepEqual(page.shown(), ["a", "b", "w"]);
  assert.equal(page.step(1), "w", "right from B passes over the closed card");
  state.boxes = state.boxes.filter(b => b.id !== "a");
  assert.deepEqual(page.shown(), ["b", "w"]);
  assert.equal(page.held(), true, "the rest of the list stays held");
});

test("a new card goes above the held cards at once, and the held cards stay where they are", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  state.boxes.push(card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "the new card is on top, the held cards keep their order");
  assert.equal(page.held(), true);
  page.clickInList();
  assert.deepEqual(page.shown(), ["n", "a", "c", "b", "w"], "when the list catches up the new card is still on top");
});

test("with no hold running a new card is on top, as the board's own order has it", () => {
  const state = lane();
  const page = logicWith(state, "b");
  state.boxes.push(card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  assert.equal(page.held(), false);
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"]);
});

test("several new cards made during a hold keep the board's order, newest on top, above the held cards", () => {
  // n0 was already in the list when B was sent on, so it is held; n1 and n2 come after
  const state = lane();
  state.boxes.push(card("n0", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 50 }));
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["n0", "a", "b", "c", "w"]);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  state.boxes.push(card("n1", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  state.boxes.push(card("n2", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 101 }));
  assert.deepEqual(page.shown(), ["n2", "n1", "n0", "a", "b", "c", "w"]);
  assert.deepEqual(page.real(), ["n2", "n1", "n0", "a", "c", "b", "w"]);
});

test("a new card made during a hold, then sent on, stays on top until the hold ends", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.wait(2000);
  // the card is made and the list draws it, then the reader sends the first message on it
  state.boxes.push(card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"]);
  page.sandbox.selectedId = "n";
  page.sandbox.holdListOrder("n");
  Object.assign(state.boxes.find(b => b.id === "n")!, { ball: "me", state: "queued", replies: 1, pending: 1, ts: 120 });
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "the first send does not move the card");
  // the agent claims it and answers: it changes colour where it stands
  Object.assign(state.boxes.find(b => b.id === "n")!, { state: "working", pending: 0 });
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "the claim does not move it");
  Object.assign(state.boxes.find(b => b.id === "n")!, { ball: "you", state: "yours", agentTs: 130 });
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "the reply does not move it");
  assert.equal(page.held(), true);
  page.wait(29999);
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "still held 29.999 seconds after the send on the new card");
  page.wait(1);
  assert.equal(page.held(), false);
  assert.deepEqual(page.shown(), page.real(), "then the list is in the board's real order");
});

test("a new card sent on before the list ever drew it is held at the top too", () => {
  // the phone's list is not drawn while its drawer is shut: the send is the first the hold hears of the card
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  state.boxes.push(card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  page.sandbox.selectedId = "n";
  page.sandbox.holdListOrder("n");
  Object.assign(state.boxes.find(b => b.id === "n")!, { ball: "me", state: "queued", replies: 1, pending: 1, ts: 120 });
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"]);
});

test("new cards made one after another during a hold each go on top, and a send on one moves none", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  state.boxes.push(card("n1", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  assert.deepEqual(page.shown(), ["n1", "a", "b", "c", "w"]);
  state.boxes.push(card("n2", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 101 }));
  assert.deepEqual(page.shown(), ["n2", "n1", "a", "b", "c", "w"]);
  page.sandbox.holdListOrder("n1");
  Object.assign(state.boxes.find(b => b.id === "n1")!, { ball: "me", state: "queued", replies: 1, pending: 1, ts: 120 });
  assert.deepEqual(page.shown(), ["n2", "n1", "a", "b", "c", "w"]);
});

test("a card that is not new and comes into Doing during a hold still waits below the held cards", () => {
  const state = lane();
  state.boxes.push(card("d", { docked: true, state: "queued", ball: "me", ts: 50 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  Object.assign(state.boxes.find(b => b.id === "d")!, { docked: false });
  assert.deepEqual(page.shown(), ["a", "b", "c", "w", "d"]);
  assert.equal(page.held(), true);
  page.clickInList();
  assert.deepEqual(page.shown(), ["a", "c", "b", "d", "w"]);
});

test("a send on a docked card holds nothing and lets a held list go", () => {
  const state = lane();
  state.boxes.push(card("d", { docked: true, state: "queued", ball: "me", ts: 50 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.sandbox.selectedId = "d";
  page.sandbox.holdListOrder("d");
  assert.equal(page.held(), false);
  assert.equal(page.redraws.length, 1);
  Object.assign(state.boxes.find(b => b.id === "d")!, { docked: false });
  assert.deepEqual(page.shown(), ["a", "c", "b", "d", "w"], "the card it brings into Doing takes its real place");
  page.sandbox.holdListOrder("d");
  assert.equal(page.held(), true, "the next send in Doing holds the list again");
});

test("the jump to the card that has waited longest reads the real order and leaves the list held", () => {
  // R is queued and P waits on the reader when B is sent on; then a reply lands
  // on R stamped as P's. the two tie, and the tie is the board's order, R first
  const state = { boxes: [
    card("r", { state: "queued", ball: "me", ts: 9 }), card("p", { agentTs: 5 }), card("b", { agentTs: 7 }),
  ] };
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["p", "b", "r"]);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  Object.assign(state.boxes.find(b => b.id === "r")!, { ball: "you", state: "yours", agentTs: 5 });
  assert.deepEqual(page.shown(), ["p", "b", "r"]);
  assert.deepEqual(page.real(), ["r", "p", "b"]);
  assert.equal(page.sandbox.jumpNextYellow("b", null), "r");
  assert.equal(page.held(), true);
  // the phone hands its own list, read in the real order
  page.sandbox.selectedId = "b";
  assert.equal(page.sandbox.jumpNextYellow("b", null, page.sandbox.viewPool(state, true)), "r");
});

test("the hold belongs to its project, and a change of the waiting order lets it go", () => {
  const state = lane();
  state.boxes.push(card("x", { owner: "other", agentTs: 3 }), card("y", { owner: "other", agentTs: 4 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  page.sandbox.activeOwner = "other";
  Object.assign(state.boxes.find(b => b.id === "x")!, { ball: "me", state: "queued", ts: 99 });
  assert.deepEqual(page.shown(), ["y", "x"], "another project keeps its real order");
  page.sandbox.activeOwner = "lane";
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  vm.runInContext("waitNewestFirst = () => true", page.sandbox);
  assert.deepEqual(page.shown(), ["c", "a", "b", "w"]);
  assert.equal(page.held(), false);
});

test("both pages hold the list at a send, catch it up from their list, and jump in the real order", async () => {
  const board = await readFile(path.join(ROOT, "index.html"), "utf8");
  const phone = await readFile(path.join(ROOT, "m.html"), "utf8");
  for (const [name, source] of [["index.html", board], ["m.html", phone]]) {
    assert.match(source, /captureSentView\(id\);\s*holdListOrder\(id\);/, name + ": the send holds the list");
    assert.match(source, /installHeldOrder\(document\.getElementById\("tickets"\)/, name + ": the list catches it up");
  }
  assert.match(phone, /jumpNextYellow\(id, null, navigationPool\(lastState, id, true\)\)/, "the phone's jump reads the real order");
  assert.match(board, /jumpNextYellow\(id, \{ focus: true \}\)/, "the board's jump reads card-logic's own real list");
});
