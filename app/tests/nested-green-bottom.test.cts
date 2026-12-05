// The order inside a parent's list of nested (question) cards, without a browser: every card with work
// running on it (green) stands below every card that is not, the cards that are not green in the order
// the board's Doing gives them, then the green ones in theirs. A nested card turning green moves down
// and one that stops being green moves back up. A parent with no green card nested under it, the order
// of the top level and the place of each group are as they were. Both pages draw this order
// (card-logic.js: sortedPool, questionRows). card-logic.js runs in a vm sandbox with a clock of its own,
// as question-pairs.test.cts runs it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

type Boxes = { boxes: Record<string, unknown>[] };

function logicWith(state: Boxes, selected: string | null) {
  let seq = 0;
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
  const list = { addEventListener: (_type: string, _fn: (e?: unknown) => void) => {} };
  sandbox.installHeldOrder(list, () => {});
  const ids = (view: string, real = false) => [...sandbox.viewPoolFor(state, view, real).map((b: { id: string }) => b.id)];
  return {
    sandbox,
    doing: () => ids("todo"),
    real: () => ids("todo", true),
    // the rows a drawn Doing list hangs under the card above them: id -> last
    rows: () => Object.fromEntries([...sandbox.questionRows(sandbox.viewPoolFor(state, "todo")).entries()]
      .map(([id, row]: [string, { last: boolean }]) => [id, row.last])) as Record<string, boolean>,
  };
}
const card = (id: string, extra?: object) => ({ id, project: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, ...extra });
const fresh = (id: string, ts: number) => card(id, { state: "new", ball: "me", replies: 0, agentTs: 0, ts });
const green = (id: string, ts: number) => card(id, { state: "working", ball: "me", ts });
const grey = (id: string, ts: number) => card(id, { state: "queued", ball: "me", ts });
const yellow = (id: string, agentTs: number) => card(id, { agentTs });
// a card nested under card `to`, as each of these is made: yellow, grey, settled, green, new
const asking = (id: string, to: string, at: number, extra?: object) => card(id, { agentTs: at, asks: { to, ts: at }, ...extra });
const nestedGreen = (id: string, to: string, at: number, ts: number) => asking(id, to, at, { state: "working", ball: "me", ts });
const nestedGrey = (id: string, to: string, at: number, ts: number) => asking(id, to, at, { state: "queued", ball: "me", ts });
const nestedSettled = (id: string, to: string, at: number, ts: number) => asking(id, to, at, { state: "queued", ball: "me", ts, settled: true });
const nestedNew = (id: string, to: string, at: number, ts: number) => asking(id, to, at, { state: "new", ball: "me", replies: 0, agentTs: 0, ts });
const box = (state: Boxes, id: string) => state.boxes.find(b => b.id === id)!;
// the board's next reading of a card, as the page is handed it: the changed card is a new object in a new
// list, and a list the page was handed is never changed in place (the order kept for a list, poolOf, is
// kept for that list)
const change = (state: Boxes, id: string, fields: object) => { state.boxes = state.boxes.map(b => b.id === id ? { ...b, ...fields } : b); };
const turn = (state: Boxes, id: string, how: "green" | "grey") =>
  change(state, id, how === "green" ? { state: "working", ball: "me" } : { state: "queued", ball: "me" });

// a parent with nested cards of every colour, the green ones given out of order on purpose
const mixed = () => ({ boxes: [
  green("P", 5),
  nestedGreen("g1", "P", 100, 50), nestedGrey("plain", "P", 100, 60), nestedGreen("g2", "P", 100, 70),
  nestedSettled("set", "P", 100, 40), asking("y1", "P", 130), nestedGreen("g3", "P", 100, 30), asking("y2", "P", 120),
  nestedNew("n", "P", 0, 80),
] });

test("a parent's nested cards: every card that is not green first in the board's order, then the green ones in theirs", () => {
  const page = logicWith(mixed(), null);
  // new, then yellow oldest first, grey, settled, and the green ones newest first
  assert.deepEqual(page.doing(), ["P", "n", "y2", "y1", "plain", "set", "g2", "g1", "g3"]);
  const rows = page.rows();
  assert.deepEqual(Object.keys(rows), ["n", "y2", "y1", "plain", "set", "g2", "g1", "g3"], "every one is drawn under P");
  assert.deepEqual(Object.entries(rows).filter(([, last]) => last).map(([id]) => id), ["g3"], "only the lowest is the last row");
});

test("the green cards stand below the others when waiting cards run newest first too, and each part keeps its own order", () => {
  const page = logicWith(mixed(), null);
  vm.runInContext("waitNewestFirst = () => true", page.sandbox);
  assert.deepEqual(page.doing(), ["P", "n", "y1", "y2", "plain", "set", "g2", "g1", "g3"]);
});

test("a nested card turning green moves down, and moves back up when its work stops", () => {
  const state = { boxes: [
    green("P", 5), nestedGrey("a", "P", 100, 60), nestedGrey("b", "P", 100, 50), nestedGrey("c", "P", 100, 40),
    nestedGreen("w", "P", 100, 30),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["P", "a", "b", "c", "w"]);
  turn(state, "a", "green");
  assert.deepEqual(page.doing(), ["P", "b", "c", "a", "w"], "a is green now: below b and c, in the green order (newest first) above w");
  turn(state, "c", "green");
  assert.deepEqual(page.doing(), ["P", "b", "a", "c", "w"]);
  turn(state, "a", "grey");
  turn(state, "c", "grey");
  assert.deepEqual(page.doing(), ["P", "a", "b", "c", "w"], "back where the board's order puts them");
  assert.deepEqual(page.rows(), { a: false, b: false, c: false, w: true });
});

test("a yellow nested card that starts work goes below the grey ones and comes back above them", () => {
  const state = { boxes: [green("P", 5), asking("y", "P", 100, { ts: 90 }), nestedGrey("a", "P", 100, 60), nestedGreen("w", "P", 100, 30)] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["P", "y", "a", "w"]);
  turn(state, "y", "green");
  assert.deepEqual(page.doing(), ["P", "a", "y", "w"], "green now: below a, and above w, the green cards newest first");
  change(state, "y", { state: "yours", ball: "you" });
  assert.deepEqual(page.doing(), ["P", "y", "a", "w"]);
});

test("a parent with no green card nested under it keeps the order it had", () => {
  const state = { boxes: [
    yellow("top", 3), grey("loose", 20),
    green("P", 5), asking("y1", "P", 130), nestedGrey("a", "P", 100, 60), nestedSettled("s", "P", 100, 40), asking("y2", "P", 120),
    green("Q", 4), nestedGrey("b", "Q", 100, 70),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["top", "P", "y2", "y1", "a", "s", "loose", "Q", "b"],
    "P stands among the yellow cards by its first waiting question, Q among the green cards, each group's cards in the board's order");
  assert.deepEqual(page.real(), page.doing());
});

test("the top level and the place of each group are those the board gave, with a green card nested or not", () => {
  const top = () => [yellow("late", 9), fresh("fresh", 50), grey("q1", 30), green("w1", 10), green("other", 7)];
  const grey2 = () => grey("P2", 25);
  // a grey card with a green card nested under it stands among the grey cards, as before: its green card does not take the group down
  const board = (kid: Record<string, unknown>) => ({ boxes: [...top(), grey2(), kid, green("P", 5), nestedGrey("a", "P", 100, 60), nestedGreen("b", "P", 100, 50)] });
  const withGreen = logicWith(board(nestedGreen("gk", "P2", 100, 20)), null).doing();
  assert.deepEqual(withGreen, ["fresh", "late", "q1", "P2", "gk", "w1", "other", "P", "a", "b"]);
  const withGrey = logicWith(board(nestedGrey("gk", "P2", 100, 20)), null).doing();
  assert.deepEqual(withGrey, ["fresh", "late", "q1", "P2", "gk", "w1", "other", "P", "a", "b"], "the same places with a grey card nested instead");
  // the same cards with nothing nested: the top level reads the same
  const flat = logicWith({ boxes: [...top(), grey2(), green("P", 5)] }, null).doing();
  assert.deepEqual(flat, ["fresh", "late", "q1", "P2", "w1", "other", "P"]);
  assert.deepEqual(withGreen.filter(id => !["gk", "a", "b"].includes(id)), flat, "every card that is not nested stands where it did");
});

test("a group's place does not move because a green card is nested in it: a waiting one stands it among the yellow cards", () => {
  const state = { boxes: [
    yellow("y", 10), fresh("n", 50),
    green("P", 5), nestedGreen("g", "P", 100, 70), asking("qq", "P", 120),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["n", "y", "P", "qq", "g"], "after the new card, among the yellow cards by its waiting question's turn, that question first and its green card last");
});

test("a card sent on and held where it stood goes below the others as soon as it turns green", () => {
  const state = { boxes: [yellow("a", 10), green("P", 5), asking("qq", "P", 100), nestedGrey("k", "P", 90, 60), asking("r", "P", 110)] };
  const page = logicWith(state, "qq");
  assert.deepEqual(page.doing(), ["a", "P", "qq", "r", "k"]);
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { ball: "me", state: "queued", ts: 200 });
  assert.deepEqual(page.doing(), ["a", "P", "qq", "r", "k"], "grey and held: still where it stood");
  turn(state, "qq", "green");
  assert.deepEqual(page.doing(), ["a", "P", "r", "k", "qq"], "green now: below every card that is not green, and its group still held in its place");
  assert.deepEqual(page.rows(), { r: false, k: false, qq: true });
  page.sandbox.select("a");
  assert.deepEqual(page.doing(), page.real(), "the hold is let go with the card left");
  assert.deepEqual(page.doing(), ["a", "P", "r", "k", "qq"], "r is still yellow, so the group stands among the yellow cards, and qq is last in it");
});

test("a held card that was green when it was sent stays down while it turns grey", () => {
  const state = { boxes: [green("P", 5), asking("r", "P", 110), nestedGreen("qq", "P", 100, 70), nestedGrey("k", "P", 90, 60)] };
  const page = logicWith(state, "qq");
  assert.deepEqual(page.doing(), ["P", "r", "k", "qq"]);
  page.sandbox.holdListOrder("qq");
  change(state, "qq", { state: "queued", ball: "me", ts: 200 });
  assert.deepEqual(page.doing(), ["P", "r", "k", "qq"], "it stays where it stood, below k");
  assert.deepEqual(page.real(), ["P", "r", "qq", "k"], "the board's own order has the newer grey card first");
});
