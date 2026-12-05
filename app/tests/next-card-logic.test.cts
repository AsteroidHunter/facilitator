// Departure selection without a browser; integration is in next-card-after-leaving-doing.test.cjs.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

// ---- the rule, on its own ---------------------------------------------------------
function logicWith(state: object | null, selected: string | null) {
  const calls: { select?: string; hop?: boolean; deselect?: boolean }[] = [];
  const sandbox: NextCardSandbox = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement: () => ({}), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: text => String(text || "") } satisfies Pick<CardMarkdownApi, "render">,
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: state, selectedId: selected, activeProject: "lane", lastSel: {},
    select: (id: string, opts?: { hop?: boolean }) => calls.push({ select: id, hop: !!(opts && opts.hop) }),
    deselect: () => calls.push({ deselect: true }),
  };
  vm.createContext(sandbox);
  vm.runInContext(require("node:fs").readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
  return { sandbox, calls };
}
const card = (id: string, extra?: object) => ({ id, project: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, ...extra });

test("the card below takes the screen, else the card above, else nothing", () => {
  const { sandbox } = logicWith(null, null);
  const next = (id: string, order: string[]) => sandbox.doingNeighbour(id, order);
  const list = ["a", "b", "c", "d", "e"];
  assert.equal(next("a", list), "b", "the top card");
  assert.equal(next("c", list), "d", "a middle card");
  assert.equal(next("d", list), "e", "the second to last card");
  assert.equal(next("e", list), "d", "the last card");
  assert.equal(next("a", ["a"]), null, "the only card");
});

test("the standing boxes are never landed on, and a card outside the list opens the top of it", () => {
  const { sandbox } = logicWith(null, null);
  const next = (id: string, order: string[]) => sandbox.doingNeighbour(id, order);
  assert.equal(next("a", ["a", "0", "c"]), "c", "the box below is passed over");
  assert.equal(next("c", ["a", "0", "c"]), "a", "the box above is passed over");
  assert.equal(next("a", ["a", "0", "t0"]), null, "a list of standing boxes alone");
  assert.equal(next("z", ["a", "b"]), "a", "a card that was not in Doing");
  assert.equal(next("z", ["0", "b"]), "b", "a card that was not in Doing, past a standing box");
  assert.equal(next("z", []), null, "no Doing list at all");
});

test("the list is taken in the order the lists draw it, before the card leaves", () => {
  const state = { boxes: [
    card("old", { agentTs: 1 }), card("mid", { agentTs: 5 }), card("new", { agentTs: 9 }),
    card("gone", { agentTs: 7, parked: true, state: "parked" }),
    card("finished", { agentTs: 8, done: true, state: "done" }),
  ] };
  const { sandbox } = logicWith(state, null);
  assert.deepEqual([...sandbox.doingOrder(state)], ["old", "mid", "new"]);
  assert.deepEqual([...sandbox.doingOrder(null)], []);
});

test("the waiting group runs oldest turn first and the other groups keep their order, and the jump reads it from the newest end", () => {
  const state = { boxes: [
    card("late", { agentTs: 9 }),
    card("fresh", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 50 }),
    card("bare", { agentTs: 0, ts: 0 }),
    card("tie-a", { agentTs: 5 }),
    card("tie-b", { agentTs: 5 }),
    card("early", { agentTs: 2 }),
    card("ts-only", { agentTs: 0, ts: 7 }),
    card("q1", { state: "queued", ball: "me", ts: 30 }), card("q2", { state: "queued", ball: "me", ts: 40 }),
    card("w1", { state: "working", ball: "me", ts: 10 }), card("w2", { state: "working", ball: "me", ts: 20 }),
    card("d1", { state: "done", done: true, ts: 1 }), card("d2", { state: "done", done: true, ts: 2 }),
    card("newer", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 60 }),
  ] };
  const { sandbox, calls } = logicWith(state, null);
  const order = [...sandbox.poolOf!(state).map(b => b.id)];
  assert.deepEqual(order, ["newer", "fresh", "early", "tie-a", "tie-b", "ts-only", "late", "bare", "q2", "q1", "w2", "w1", "d2", "d1"]);
  // the jump after a send reads the same stamp from the other end, so it lands on the foot of the group
  // that has a stamp: the card that most recently started waiting, and not the one that has waited longest
  const list = sandbox.viewPoolFor(state, "todo");
  assert.equal(sandbox.jumpNextYellow("late", null, list), "ts-only");
  assert.equal(sandbox.jumpNextYellow("ts-only", null, list), "late");
  assert.equal(sandbox.jumpNextYellow("early", null, list), "late");
  assert.deepEqual(calls.map(c => c.select), ["ts-only", "late", "late"]);
});

test("the jump after a send lands on the card that most recently started waiting, not the one that has waited longest", () => {
  // three cards wait on the reader at different times, listed oldest turn first as the board lists them,
  // and the reader sends on a fourth that is waiting too
  const state = { boxes: [
    card("oldest", { agentTs: 100 }), card("middle", { agentTs: 200 }), card("newest", { agentTs: 300 }),
    card("source", { agentTs: 150 }),
    card("green", { state: "working", ball: "me", agentTs: 900, ts: 900 }),
    card("grey", { state: "queued", ball: "me", agentTs: 800, ts: 800 }),
  ] };
  const { sandbox, calls } = logicWith(state, "source");
  const list = sandbox.viewPoolFor(state, "todo");
  assert.deepEqual([...sandbox.poolOf!(state).map(b => b.id)].slice(0, 4), ["oldest", "source", "middle", "newest"], "the list is not oldest turn first");
  assert.equal(sandbox.jumpNextYellow("source", null, list), "newest");
  // the card on screen is never its own target: the newest waiting card, sent on, leaves the middle one
  assert.equal(sandbox.jumpNextYellow("newest", null, list), "middle", "the card sent from was picked");
  // from the page's own list, the same card
  vm.runInContext("lastState = " + JSON.stringify(state), sandbox);
  assert.equal(sandbox.jumpNextYellow("source", { focus: true }), "newest");
  // the card that waits on the agent, or is being worked on, is never the one that most recently started
  Object.assign(state.boxes[2], { ball: "me", state: "queued" });
  vm.runInContext("lastState = " + JSON.stringify(state), sandbox);
  assert.equal(sandbox.jumpNextYellow("source", null), "middle");
  assert.deepEqual(calls.map(c => c.select), ["newest", "middle", "newest", "middle"]);
  assert.deepEqual(calls[2], { select: "newest", hop: false });
});

test("the jump after a send: equal turns keep the list's order, a card with no stamp goes last, and with no other card waiting nothing moves", () => {
  const state = { boxes: [
    card("bare", { agentTs: 0, ts: 0 }), card("tie-a", { agentTs: 5 }), card("tie-b", { agentTs: 5 }),
    card("ts-only", { agentTs: 0, ts: 4 }), card("source", { agentTs: 1 }),
  ] };
  const { sandbox, calls } = logicWith(state, "source");
  const list = ["bare", "tie-a", "tie-b", "ts-only", "source"].map(id => state.boxes.find(b => b.id === id)!);
  assert.equal(sandbox.jumpNextYellow("source", null, list), "tie-a", "equal stamps did not keep the list's order");
  assert.equal(sandbox.jumpNextYellow("source", null, [list[0], list[3], list[4]]), "ts-only", "a card with only its own ts was not read by it");
  assert.equal(sandbox.jumpNextYellow("source", null, [list[0], list[4]]), "bare", "a card that cannot be aged is still a card to land on when it is the only one");
  assert.equal(sandbox.jumpNextYellow("source", null, [list[4]]), undefined, "a lone card moved");
  assert.deepEqual(calls.map(c => c.select), ["tie-a", "ts-only", "bare"]);
});

// the page repainted from the board's next reading: the changed card is a new object in a new list, and
// a list the page was handed is never changed in place (the order kept for a list, poolOf, is kept for that list)
const repaint = (state: { boxes: Record<string, unknown>[] }, id: string, fields: object) => {
  state.boxes = state.boxes.map(b => b.id === id ? { ...b, ...fields } : b);
};

test("the hop lands from the list taken at the tap, whatever the page has repainted since", () => {
  const state = { boxes: ["a", "b", "c", "d"].map(id => card(id, { agentTs: 10 + "abcd".indexOf(id) })) };
  const { sandbox, calls } = logicWith(state, "b");
  const order = sandbox.doingOrder(state);
  assert.deepEqual(order, ["a", "b", "c", "d"]);
  // the card has already been painted out of Doing by the time the hop runs
  repaint(state, "b", { parked: true, state: "parked" });
  sandbox.selectNextCard("b", order);
  assert.deepEqual(calls, [{ select: "c", hop: true }]);
  // the card below left Doing while the close was on its way: the next one down takes it
  calls.length = 0;
  sandbox.selectedId = "b";
  repaint(state, "c", { done: true, state: "done" });
  sandbox.selectNextCard("b", order);
  assert.deepEqual(calls, [{ select: "d", hop: true }]);
  // nothing below is left: the card above
  calls.length = 0;
  sandbox.selectedId = "b";
  repaint(state, "d", { parked: true, state: "parked" });
  sandbox.selectNextCard("b", order);
  assert.deepEqual(calls, [{ select: "a", hop: true }]);
  // Doing is empty: the next section opens, skipping the moved card
  calls.length = 0;
  sandbox.selectedId = "b";
  repaint(state, "a", { done: true, state: "done" });
  sandbox.selectNextCard("b", order);
  assert.deepEqual(calls, [{ select: "d", hop: true }]);
  assert.equal(sandbox.curView(), "deferred");
});

test("a card that is not the one on screen leaving Doing moves nothing on screen", () => {
  const state = { boxes: ["a", "b", "c"].map(id => card(id)) };
  const { sandbox, calls } = logicWith(state, "c");
  sandbox.selectNextCard("a", sandbox.doingOrder(state));
  assert.deepEqual(calls, []);
});

test("no page asks for the next card without the list from before the card left", async () => {
  const pages = ["index.html", "m.html", "card-logic.js"];
  for (const name of pages) {
    const source = await readFile(path.join(ROOT, name), "utf8");
    assert.doesNotMatch(source, /selectNextCard\([^,)]*\)/, name);
  }
});

// ---- pinned cards stand in the strip, so the hop passes them over -------------------
// the card leaves the way each action takes it (done, dock, defer, the Bin), after the list is taken
const LEAVES: Record<string, object | null> = {
  done: { done: true, state: "done" }, dock: { docked: true }, defer: { parked: true, state: "parked" }, bin: null,
};
function hopFrom(state: { boxes: Record<string, unknown>[] }, id: string, how: string, newest = false) {
  const { sandbox, calls } = logicWith(state, id);
  if (newest) vm.runInContext("waitNewestFirst = () => true", sandbox);
  const { order, section } = sandbox.cardDeparture(state, id);
  const leave = LEAVES[how];
  if (leave) repaint(state, id, leave); else state.boxes = state.boxes.filter(b => b.id !== id);
  sandbox.selectNextCard(id, order, section);
  return calls.map(c => c.deselect ? "nothing" : c.select);
}
// the Dec 4 list: two waiting cards, a pinned one that sorts right after them, then a fourth
const dec4 = () => ({ boxes: [
  card("frame", { agentTs: 330 }), card("main", { agentTs: 320 }),
  card("omni", { agentTs: 250, pinnedTs: 100 }), card("mock", { agentTs: 200 }),
] });

test("done on a card opens the card drawn below it, not the pinned ticket that sorts there (newest turn first)", () => {
  const state = dec4();
  const { sandbox } = logicWith(state, "main");
  vm.runInContext("waitNewestFirst = () => true", sandbox);
  assert.deepEqual([...sandbox.viewPoolFor(state, "todo").map((b: { id: string }) => b.id)], ["frame", "main", "omni", "mock"], "the sort order");
  assert.deepEqual([...sandbox.cardDeparture(state, "main").order], ["omni", "frame", "main", "mock"], "the drawn order");
  assert.deepEqual(hopFrom(dec4(), "main", "done", true), ["mock"]);
  assert.deepEqual(hopFrom(dec4(), "frame", "done", true), ["main"], "the first card under the strip");
});

test("dock, defer and the Bin follow the same rule as done", () => {
  for (const how of ["dock", "defer", "bin"]) {
    assert.deepEqual(hopFrom(dec4(), "main", how, true), ["mock"], how);
    assert.deepEqual(hopFrom(dec4(), "mock", how, true), ["main"], how + " on the last card");
  }
});

test("the card above opens when the last card of the list leaves, and never a pinned one while another card is left", () => {
  const state = { boxes: [card("a", { agentTs: 10 }), card("p", { agentTs: 5, pinnedTs: 7 }), card("b", { agentTs: 20 })] };
  assert.deepEqual(hopFrom(JSON.parse(JSON.stringify(state)), "b", "done"), ["a"]);
  assert.deepEqual(hopFrom(JSON.parse(JSON.stringify(state)), "a", "done"), ["b"]);
});

test("a pinned card opens only when the list holds no other card (the last of the strip, as the one above)", () => {
  const state = { boxes: [card("only", { agentTs: 10 }), card("p1", { agentTs: 5, pinnedTs: 7 }), card("p2", { agentTs: 6, pinnedTs: 9 })] };
  assert.deepEqual(hopFrom(JSON.parse(JSON.stringify(state)), "only", "done"), ["p2"]);
  assert.deepEqual(hopFrom(JSON.parse(JSON.stringify(state)), "only", "bin"), ["p2"]);
});

test("done on a pinned card opens the first card under the strip", () => {
  const out = hopFrom(dec4(), "omni", "done", true);
  assert.deepEqual(out, ["frame"]);
  assert.deepEqual(hopFrom(dec4(), "omni", "dock", true), ["frame"]);
  // a pinned card that is the only card left in Doing: the next section opens, as before
  const lone = { boxes: [card("p", { pinnedTs: 5 }), card("gone", { parked: true, state: "parked" })] };
  assert.deepEqual(hopFrom(lone, "p", "done"), ["gone"]);
});

test("an empty Doing opens the next section, and an empty board opens nothing", () => {
  assert.deepEqual(hopFrom({ boxes: [card("a"), card("later", { parked: true, state: "parked" })] }, "a", "done"), ["later"]);
  assert.deepEqual(hopFrom({ boxes: [card("a")] }, "a", "bin"), ["nothing"]);
});

test("oldest turn first and the pinned card sorted anywhere give the same drawn neighbour", () => {
  const mk = () => ({ boxes: [card("x", { agentTs: 1 }), card("y", { agentTs: 2 }), card("omni", { agentTs: 3, pinnedTs: 4 }), card("z", { agentTs: 4 })] });
  assert.deepEqual(hopFrom(mk(), "y", "done"), ["z"], "a pinned card sorted right below");
  assert.deepEqual(hopFrom(mk(), "x", "done"), ["y"]);
  assert.deepEqual(hopFrom(mk(), "z", "done"), ["y"], "the last card");
  const green = { boxes: [card("g1", { state: "working", ball: "me", ts: 5 }), card("w", { agentTs: 9 }), card("omni", { agentTs: 3, pinnedTs: 4 })] };
  assert.deepEqual(hopFrom(green, "w", "done"), ["g1"]);
});
