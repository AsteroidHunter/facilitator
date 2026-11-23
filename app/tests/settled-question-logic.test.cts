// A settled question card in the pages' logic, without a browser. Its lane's agent has said the
// person's answer is in, so the board reads it as at rest: grey, the ball with the agent, and settled
// on the reading (server.py: _post_settle). card-logic.js reads it with nothing new to learn: it is
// not the person's turn, so it does not lift its group to the top of Doing, its group sinks to the
// foot of Doing as a green card with no question card does, it counts in no "waiting on you" test
// (awaitsYou, laneUnread, the jump to the next yellow card), it stays a short row stepped in under
// its card, and the person's send takes the mark off at once. card-logic.js runs in a vm sandbox
// with a clock of its own, as question-pairs.test.cts runs it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");

type Boxes = { boxes: object[] };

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
    els: {}, lastState: state, selectedId: selected, activeProject: "lane", lastSel: {}, seenReplies: {},
    select: (id: string) => { sandbox.selectedId = id; },
    deselect: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(require("node:fs").readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
  sandbox.installHeldOrder({ addEventListener: () => {} }, () => {});
  const ids = (view: string, real = false) => [...sandbox.viewPoolFor(state, view, real).map((b: { id: string }) => b.id)];
  return {
    sandbox,
    doing: () => ids("todo"),
    // the rows a drawn Doing list hangs under the card above them: id -> [last, short]
    rows: () => Object.fromEntries([...sandbox.questionRows(sandbox.viewPoolFor(state, "todo")).entries()]
      .map(([id, row]: [string, { last: boolean; short: boolean }]) => [id, [row.last, row.short]])) as Record<string, boolean[]>,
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
// the same card once its agent has settled it, as the board reads it: grey, the ball not the person's, settled
const settled = (id: string, to: string, at: number, extra?: object) =>
  asking(id, to, at, { state: "queued", ball: "me", settled: at + 50, ...extra });

test("a yellow question lifts its group to the top, and once it is settled the group sinks to the foot of Doing with the other green cards", () => {
  const board = (q: object) => ({ boxes: [
    yellow("y1", 10), yellow("y2", 20), grey("g1", 30), green("other", 7), fresh("n1", 50), fresh("n2", 60),
    green("w", 5), q,
  ] });
  const open = logicWith(board(asking("qq", "w", 100)), null);
  assert.deepEqual(open.doing(), ["n2", "n1", "w", "qq", "y1", "y2", "g1", "other"], "yellow: the group stands under the new cards");
  const done = logicWith(board(settled("qq", "w", 100)), null);
  assert.deepEqual(done.doing(), ["n2", "n1", "y1", "y2", "g1", "other", "w", "qq"], "settled: the group stands among the green cards, at the foot");
  assert.deepEqual(open.rows(), { qq: [true, false] }, "a question waiting on the reader is a full ticket");
  assert.deepEqual(done.rows(), { qq: [true, true] }, "a settled one is a short row under its card");
});

test("one question settled and one still yellow keeps the group on top; with every question settled or answered it sinks", () => {
  const board = (a: object, b: object) => ({ boxes: [yellow("y1", 10), green("w", 5), a, b] });
  assert.deepEqual(logicWith(board(settled("a", "w", 100), asking("b", "w", 110)), null).doing(), ["w", "b", "a", "y1"],
    "one is still on the reader: the group is on top, the question waiting on the reader first under its card");
  assert.deepEqual(logicWith(board(settled("a", "w", 100), settled("b", "w", 110)), null).doing(), ["y1", "w", "a", "b"],
    "both settled: the group sinks, its questions under it in the board's order");
  const mixed = logicWith(board(settled("a", "w", 100), asking("b", "w", 110, { state: "queued", ball: "me" })), null);
  assert.deepEqual(mixed.doing(), ["y1", "w", "a", "b"], "one settled and one answered, none yellow: the group sinks");
  assert.deepEqual(mixed.rows(), { a: [false, true], b: [true, true] });
});

test("a settled question card counts in no waiting-on-the-reader test and is not picked as the next yellow card", () => {
  const state = { boxes: [green("w", 5), settled("qq", "w", 100)] };
  const page = logicWith(state, null);
  const qq = state.boxes[1];
  assert.equal(page.sandbox.cardState(qq), "queued");
  assert.equal(page.sandbox.awaitsYou(qq), false, "not in the count of cards awaiting the reader");
  assert.equal(page.sandbox.laneUnread(state, "lane"), false, "no dot on the project for it");
  assert.equal(page.sandbox.ticketQueued(qq), true);
  const open = { boxes: [green("w", 5), asking("qq", "w", 100)] };
  const waiting = logicWith(open, null);
  assert.equal(waiting.sandbox.awaitsYou(open.boxes[1]), true, "the same card unsettled is");
  assert.equal(waiting.sandbox.laneUnread(open, "lane"), true);
  // the settled one is no card to jump to after a send: the page picks cards still on the ball "you"
  assert.ok(!(qq as { ball: string }).ball.startsWith("you"));
});

test("a question card settled while its group was out of Doing stands as an ordinary grey card", () => {
  for (const [kind, parent] of [
    ["docked", card("w", { docked: true, dockedTs: 5 })],
    ["done", card("w", { state: "done", done: true, doneTs: 5 })],
  ] as const) {
    const state = { boxes: [yellow("y1", 10), settled("qq", "w", 15), parent, green("g", 5)] };
    const page = logicWith(state, null);
    assert.deepEqual(page.doing(), ["y1", "qq", "g"], `${kind}: grey, by its turn among the cards after the yellow`);
    assert.deepEqual(page.rows(), {}, `${kind}: no row hangs`);
  }
});

test("the person's send takes the mark off at once, and a send that never lands gives it back", () => {
  const state = { boxes: [green("w", 5), settled("qq", "w", 100)] };
  const page = logicWith(state, "qq");
  const qq = state.boxes[1] as { state: string; ball: string; pending: number; settled?: number };
  const mark = qq.settled;
  assert.ok(mark);
  page.sandbox.sendHoldPress("qq", "send-op-00000001");
  page.sandbox.holdSendsPass(state, 1000);
  assert.equal(qq.settled, undefined, "the white row goes grey with the press");
  assert.equal(qq.state, "queued");
  assert.equal(qq.ball, "me");
  assert.ok(qq.pending > 0, "the reader's message is counted as waiting on the agent");
  page.sandbox.sendHoldDone("qq", "send-op-00000001", false);
  assert.equal(qq.settled, mark, "refused: the board still has it settled");
  assert.equal(qq.pending, 0);
});
