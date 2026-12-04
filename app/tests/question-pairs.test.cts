// The order of Doing with question cards, without a browser: a card an agent asked
// the person something about while its work runs keeps its question cards right under
// it, answered or not, and the group moves as one. It stands in Doing as one card does: as a
// yellow card, by the turn of the question that waits on the person, while one does (a newer
// reply on another card lands above it by the same rule), and where its card belongs otherwise. The questions run in the board's own order of Doing
// (card-logic.js: sortedPool, legacyDoingOrder, questionRows). card-logic.js runs in a vm
// sandbox with a clock of its own, as held-list-order.test.cts runs it. With no question
// card the order is exactly what it was before.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

type Listener = (e?: unknown) => void;
type Boxes = { boxes: Record<string, unknown>[] };

function logicWith(state: Boxes, selected: string | null, newest?: string) {
  let seq = 0;
  const redraws: number[] = [];
  const sandbox: NextCardSandbox = {
    console, Date, setInterval, clearInterval,
    setTimeout: () => ++seq, clearTimeout: () => {},
    addEventListener: () => {},
    document: { createElement: () => ({}), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: text => String(text || "") } satisfies Pick<CardMarkdownApi, "render">,
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: state, selectedId: selected, activeProject: "lane", lastSel: {},
    // the pages' select: the card left takes its real place at once
    select: (id: string) => {
      const left = id !== sandbox.selectedId;
      sandbox.selectedId = id;
      if (left) sandbox.releaseHeldOrder();
    },
    deselect: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(require("node:fs").readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
  const list = { addEventListener: (_type: string, _fn: Listener) => {} };
  sandbox.installHeldOrder(list, () => redraws.push(1));
  // a page hands the answer in the way the Mac and the phone do
  if (newest !== undefined) vm.runInContext(`waitNewestFirst = () => ${newest}`, sandbox);
  const ids = (view: string, real = false) => [...sandbox.viewPoolFor(state, view, real).map((b: { id: string }) => b.id)];
  return {
    sandbox, redraws,
    doing: () => ids("todo"),
    real: () => ids("todo", true),
    docked: () => ids("docked"),
    deferred: () => ids("deferred"),
    // the rows a drawn Doing list hangs under the card above them: id -> last
    rows: () => Object.fromEntries([...sandbox.questionRows(sandbox.viewPoolFor(state, "todo")).entries()]
      .map(([id, row]: [string, { last: boolean }]) => [id, row.last])) as Record<string, boolean>,
    step(dx: number) {
      const pool = ids("todo");
      const at = pool.indexOf(sandbox.selectedId);
      sandbox.select(pool[(at + dx + pool.length) % pool.length]);
      return sandbox.selectedId;
    },
    held: () => !!vm.runInContext("heldOrder", sandbox),
  };
}
const card = (id: string, extra?: object) => ({ id, project: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, ...extra });
const fresh = (id: string, ts: number) => card(id, { state: "new", ball: "me", replies: 0, agentTs: 0, ts });
const green = (id: string, ts: number) => card(id, { state: "working", ball: "me", ts });
const grey = (id: string, ts: number) => card(id, { state: "queued", ball: "me", ts });
const yellow = (id: string, agentTs: number) => card(id, { agentTs });
// a question card: yellow, asking about card `to` since time `at`
const asking = (id: string, to: string, at: number, extra?: object) => card(id, { agentTs: at, asks: { to, ts: at }, ...extra });
const box = (state: Boxes, id: string) => state.boxes.find(b => b.id === id)!;
// the board's next reading of a card, as the page is handed it: the changed card is a new object in a new
// list, and a list the page was handed is never changed in place (the order kept for a list, poolOf, is
// kept for that list)
const change = (state: Boxes, id: string, fields: object) => { state.boxes = state.boxes.map(b => b.id === id ? { ...b, ...fields } : b); };

// a board with no open question, as the base's order read it (the ids come from the base's own
// sortedPool, run on this same board before this change)
const plain = () => ({ boxes: [
  card("late", { agentTs: 9 }), fresh("fresh", 50),
  card("tie-a", { agentTs: 5 }), card("tie-b", { agentTs: 5 }), card("early", { agentTs: 2 }),
  grey("q1", 30), grey("q2", 40), green("w1", 10), green("w2", 20),
  card("d1", { state: "done", done: true, ts: 1 }), card("d2", { state: "done", done: true, ts: 2 }),
  fresh("newer", 60),
  card("k1", { docked: true, dockedTs: 100, agentTs: 8 }), card("k2", { docked: true, dockedTs: 100, agentTs: 3 }),
  card("p1", { parked: true, state: "parked", parkedTs: 100, agentTs: 8 }),
] });

test("with no open question the order is exactly what the base gave, oldest first and newest first", () => {
  const oldest = logicWith(plain(), null);
  assert.deepEqual(oldest.sandbox.poolOf!(oldest.sandbox.lastState).map((b: { id: string }) => b.id),
    ["newer", "fresh", "early", "tie-a", "tie-b", "late", "q2", "q1", "w2", "w1", "k2", "k1", "p1", "d2", "d1"]);
  const newest = logicWith(plain(), null, "true");
  assert.deepEqual(newest.sandbox.poolOf!(newest.sandbox.lastState).map((b: { id: string }) => b.id),
    ["newer", "fresh", "late", "tie-a", "tie-b", "early", "q2", "q1", "w2", "w1", "k2", "k1", "p1", "d2", "d1"]);
  assert.deepEqual(oldest.rows(), {}, "no row hangs under another");
});

test("one question: new cards, the yellow cards with the working card and its question card among them by the question's turn, the grey, the green", () => {
  const state = { boxes: [
    yellow("y1", 10), yellow("y2", 20), grey("g1", 30), green("other", 7), fresh("n1", 50), fresh("n2", 60),
    green("w", 5), asking("qq", "w", 100),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["n2", "n1", "y1", "y2", "w", "qq", "g1", "other"]);
  assert.deepEqual(page.rows(), { qq: true }, "the one question is the last under its card");
  assert.deepEqual(page.sandbox.questionRows(page.sandbox.viewPoolFor(state, "docked")).size, 0);
});

test("three questions hang oldest first under their card, and only the third is last", () => {
  const state = { boxes: [
    yellow("y1", 10), green("w", 5),
    asking("q1", "w", 100), asking("q2", "w", 90), asking("q3", "w", 110),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y1", "w", "q2", "q1", "q3"]);
  assert.deepEqual(page.rows(), { q2: false, q1: false, q3: true });
});

test("questions asked at the same time keep the list's order", () => {
  const state = { boxes: [green("w", 5), asking("a", "w", 100), asking("b", "w", 100)] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["w", "a", "b"]);
  assert.deepEqual(page.rows(), { a: false, b: true });
});

test("two working cards with questions: the one asked about last goes first when waiting cards run newest first, last otherwise", () => {
  const make = () => ({ boxes: [
    yellow("y1", 10), green("w1", 5), green("w2", 6),
    asking("a1", "w1", 100), asking("a2", "w1", 150), asking("b1", "w2", 200),
  ] });
  assert.deepEqual(logicWith(make(), null).doing(), ["y1", "w1", "a1", "a2", "w2", "b1"], "oldest first when the setting is not on");
  assert.deepEqual(logicWith(make(), null, "false").doing(), ["y1", "w1", "a1", "a2", "w2", "b1"]);
  const newest = logicWith(make(), null, "true");
  assert.deepEqual(newest.doing(), ["w2", "b1", "w1", "a2", "a1", "y1"], "the group with the latest question first, and the questions in the board's own order");
  assert.deepEqual(newest.rows(), { b1: true, a2: false, a1: true });
});

test("a working card that is yellow again keeps its questions under it, and new cards stay above", () => {
  const state = { boxes: [yellow("w", 5), asking("qq", "w", 100), yellow("y1", 1), fresh("n", 50)] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["n", "y1", "w", "qq"]);
});

test("the working card in Docked, Deferred or Done: the question card is an ordinary yellow card in Doing", () => {
  for (const [kind, parent] of [
    ["docked", card("w", { docked: true, dockedTs: 5 })],
    ["deferred", card("w", { parked: true, state: "parked", parkedTs: 5 })],
    ["done", card("w", { state: "done", done: true, doneTs: 5 })],
  ] as const) {
    const state = { boxes: [yellow("y1", 10), yellow("y2", 20), asking("qq", "w", 15), parent, green("g", 5)] };
    const page = logicWith(state, null);
    assert.deepEqual(page.doing(), ["y1", "qq", "y2", "g"], `${kind}: sorted by its turn among the yellow cards`);
    assert.deepEqual(page.rows(), {}, `${kind}: no row hangs`);
    const section = page.sandbox.viewPoolFor(state, kind);
    assert.deepEqual(section.map((b: { id: string }) => b.id), ["w"], `${kind}: the working card stands in its own section`);
    assert.equal(page.sandbox.questionRows(section).size, 0, `${kind}: its section shows no pair`);
  }
});

test("the question card in Deferred: the working card stays in its own place and the card shows as an ordinary one there", () => {
  const state = { boxes: [yellow("y1", 10), green("w", 5), asking("qq", "w", 15, { parked: true, state: "parked", parkedTs: 9 })] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y1", "w"]);
  assert.deepEqual(page.deferred(), ["qq"]);
  assert.deepEqual(page.rows(), {});
});

test("a question card that asks about a question card is drawn as an ordinary card", () => {
  const state = { boxes: [
    yellow("y1", 10), green("w", 5),
    asking("mid", "w", 100), asking("top", "mid", 120), yellow("y2", 20),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y1", "y2", "w", "mid", "top"], "mid hangs under w, whose group stands by mid's turn, and top stands among the yellow cards by its turn");
  assert.deepEqual(page.rows(), { mid: true });
});

test("a card that asks about itself, or two that ask about each other, hang under nothing", () => {
  const state = { boxes: [yellow("y1", 10), asking("self", "self", 100), asking("x", "y", 110), asking("y", "x", 120)] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y1", "self", "x", "y"]);
  assert.deepEqual(page.rows(), {});
});

test("a working card of another project or outside the page's workspace draws no pair", () => {
  const other = { boxes: [yellow("y1", 10), asking("qq", "w", 100), card("w", { project: "elsewhere", state: "working", ball: "me" })] };
  const page = logicWith(other, null);
  assert.deepEqual(page.doing(), ["y1", "qq"], "the card it asks about is not in this project");
  assert.deepEqual(page.rows(), {});

  const state = { boxes: [yellow("y1", 10), green("w", 5), asking("qq", "w", 100)] };
  const scoped = logicWith(state, null);
  vm.runInContext("poolScope = () => b => b.id !== 'w'", scoped.sandbox);
  assert.deepEqual(scoped.doing(), ["y1", "qq"], "an ordinary yellow card, by its turn");
  assert.deepEqual(scoped.rows(), {});
});

test("a question card sent on stays under its working card, the group in its place while on screen and after", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), asking("qq", "w", 100), yellow("b", 20)] };
  const page = logicWith(state, "qq");
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"], "the group stands among the yellow cards by its question's turn");
  page.sandbox.holdListOrder("qq");
  // the person writes on qq: the board gives it the turn to the agent; the question stays on it
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.deepEqual(page.real(), ["a", "b", "w", "qq"], "the board's own order: a, b, then the green w with its grey question under it");
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"], "the group keeps its place while qq is on screen");
  assert.deepEqual(page.rows(), { qq: true }, "and qq is still drawn under w");
  assert.equal(page.held(), true);
  assert.equal(page.step(1), "a", "a step right walks the list on screen");
  assert.equal(page.held(), false, "qq is let go");
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"], "the group moves, whole, to where w belongs");
  assert.deepEqual(page.rows(), { qq: true }, "qq stays nested");
});

test("the step left from a held question card lands on its working card, and then the group has moved whole", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), asking("qq", "w", 100), yellow("b", 20)] };
  const page = logicWith(state, "qq");
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.equal(page.step(-1), "w");
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"]);
});

test("a question answered on another device while the card is not held stays nested, and the group moves down at once", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), asking("qq", "w", 100)] };
  const page = logicWith(state, "a");
  assert.deepEqual(page.doing(), ["a", "w", "qq"]);
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.deepEqual(page.doing(), ["a", "w", "qq"], "no question waits: the group stands where the green w belongs");
  assert.deepEqual(page.rows(), { qq: true });
});

test("stays nested after the reader's answer: an answered question card still hangs under its card, grey or green", () => {
  const state = { boxes: [yellow("y", 10), green("w", 5), asking("q1", "w", 100, { state: "queued", ball: "me", ts: 150 }),
    asking("q2", "w", 90, { state: "working", ball: "me", ts: 160 })] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y", "w", "q1", "q2"], "no question waits: the group stands where the green w belongs, grey before green");
  assert.deepEqual(Object.keys(page.rows()).sort(), ["q1", "q2"], "both are drawn under w");
});

test("cluster order: the questions run in the board's Doing order, yellow oldest first, then grey, then green, newest first", () => {
  const state = { boxes: [
    green("w", 5),
    asking("gr", "w", 100, { state: "queued", ball: "me", ts: 150 }),
    asking("gn", "w", 100, { state: "working", ball: "me", ts: 160 }),
    asking("y2", "w", 130), asking("y1", "w", 120),
    asking("gr2", "w", 100, { state: "queued", ball: "me", ts: 170 }),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["w", "y1", "y2", "gr2", "gr", "gn"]);
  assert.deepEqual(page.rows(), { y1: false, y2: false, gr2: false, gr: false, gn: true });
  const newest = logicWith(state, null, "true");
  assert.deepEqual(newest.doing(), ["w", "y2", "y1", "gr2", "gr", "gn"], "waiting newest first reverses only the yellow ones");
});

test("a cluster stands in Doing as one yellow card while one question in it waits, by that question's turn, and goes back to its card's place when none does", () => {
  const make = (yellowOne: boolean) => ({ boxes: [
    yellow("y1", 10), green("other", 7), fresh("n", 50), grey("g1", 30), green("w", 5),
    asking("qa", "w", 100, { state: "queued", ball: "me", ts: 150 }),
    yellowOne ? asking("qb", "w", 110) : asking("qb", "w", 110, { state: "working", ball: "me", ts: 160 }),
  ] });
  assert.deepEqual(logicWith(make(true), null).doing(), ["n", "y1", "w", "qb", "qa", "g1", "other"],
    "under the new card, among the cards that wait by the waiting question's turn, the waiting question first in its group");
  assert.deepEqual(logicWith(make(false), null).doing(), ["n", "y1", "g1", "other", "w", "qa", "qb"],
    "no question waits: the group stands among the green cards, where w belongs");
});

test("two clusters: the one with a waiting question stands among the yellow cards, the one with none among the green", () => {
  const state = { boxes: [
    green("w1", 9), asking("a", "w1", 100, { state: "queued", ball: "me", ts: 150 }),
    green("w2", 5), asking("b", "w2", 120),
    yellow("y", 10),
  ] };
  assert.deepEqual(logicWith(state, null).doing(), ["y", "w2", "b", "w1", "a"]);
});

test("a question card marked Done leaves the cluster; one in Docked or Deferred leaves it while it is there", () => {
  const base = () => [green("w", 5), asking("qq", "w", 100, { state: "queued", ball: "me", ts: 150 }), yellow("y", 10)];
  assert.deepEqual(logicWith({ boxes: base() }, null).doing(), ["y", "w", "qq"]);
  const done = base(); Object.assign(done[1], { state: "done", done: true, doneTs: 200 });
  const page = logicWith({ boxes: done }, null);
  assert.deepEqual(page.doing(), ["y", "w"]);
  assert.deepEqual(page.rows(), {});
  const docked = base(); Object.assign(docked[1], { docked: true, dockedTs: 200 });
  assert.deepEqual(logicWith({ boxes: docked }, null).doing(), ["y", "w"]);
  const away = base(); Object.assign(away[0], { docked: true, dockedTs: 200 });
  const gone = logicWith({ boxes: away }, null);
  assert.deepEqual(gone.doing(), ["y", "qq"], "the working card out of Doing: the question card stands alone");
  assert.deepEqual(gone.rows(), {});
});

test("short rows: an answered question the agent has not taken up (grey) is short; one still waiting for an answer (yellow) and one being worked on (green) are full size", () => {
  const state = { boxes: [green("w", 5), asking("wait", "w", 100),
    asking("sent", "w", 110, { state: "queued", ball: "me", ts: 150 }),
    asking("busy", "w", 120, { state: "working", ball: "me", ts: 160 })] };
  const page = logicWith(state, null);
  const rows = Object.fromEntries([...page.sandbox.questionRows(page.sandbox.viewPoolFor(state, "todo")).entries()]
    .map(([id, row]: [string, { short: boolean }]) => [id, row.short]));
  assert.deepEqual(rows, { wait: false, sent: true, busy: false });
});

// the copy kept for a held card feeds the order alone: whether a card hangs under another is read
// from the card as the board has it now
test("a held question card taken out from under its card stands on its own at once, and goes back under at once when put under it again", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), asking("qq", "w", 100), yellow("b", 20)] };
  const page = logicWith(state, "qq");
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.deepEqual(page.rows(), { qq: true });
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"]);
  change(state, "qq", { asks: undefined });
  assert.deepEqual(page.rows(), {}, "taken out: no row hangs under a card");
  assert.deepEqual(page.doing(), ["a", "b", "qq", "w"]);
  assert.equal(page.held(), true, "the card is still held");
  change(state, "qq", { asks: { to: "w", ts: 100 } });
  assert.deepEqual(page.rows(), { qq: true }, "put under again: back under at once");
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"]);
});

test("a held card put under a card joins it at once", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), yellow("qq", 100), yellow("b", 20)] };
  const page = logicWith(state, "qq");
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.deepEqual(page.rows(), {});
  change(state, "qq", { asks: { to: "w", ts: 300 } });
  assert.deepEqual(page.rows(), { qq: true });
  assert.deepEqual(page.doing(), ["a", "b", "w", "qq"]);
});

test("a held question card taken out leaves a pinned card's strip at once", () => {
  const state = { boxes: [yellow("a", 10), green("w", 5), asking("qq", "w", 100)] };
  change(state, "w", { pinnedTs: 50 });
  const page = logicWith(state, "qq");
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  const ids = () => [...page.sandbox.pinnedStrip(state).cards.map((b: { id: string }) => b.id)];
  assert.deepEqual(ids(), ["w", "qq"]);
  change(state, "qq", { asks: undefined });
  assert.deepEqual(ids(), ["w"]);
});
