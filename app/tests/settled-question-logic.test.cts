// A settled card in the pages' logic, without a browser. Its lane's agent has said the card's last
// reply leaves the person nothing to do there (a question card: that the reader's answer is in), so the board reads
// it as at rest: grey, the ball with the agent, and settled on the reading (server.py: _post_settle).
// card-logic.js reads it with nothing new to learn: it is not the person's turn, so it does not make its
// group a yellow one, it counts in no "waiting on you" test (awaitsYou, the jump to the next
// yellow card), it stays a short row (stepped in under its card for a question card), and the person's
// send takes the mark off at once. Doing runs new, waiting
// on the reader (yellow, a group with a question waiting on the reader among them), grey, the settled cards together as one run, then the green cards; a settled card with
// a green question card under it stands with the green cards. A reply that landed settled is as unread as
// any reply (laneUnread). card-logic.js runs in a vm sandbox with a clock of its own, as
// question-pairs.test.cts runs it.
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
// a settled card of any kind, as the board reads it: grey, the ball not the person's, settled, last changed at ts
const rest = (id: string, ts: number, extra?: object) => card(id, { state: "queued", ball: "me", settled: ts + 50, ts, ...extra });

test("a yellow question stands its group among the yellow cards, and once it is settled the group sinks to the foot of Doing with the other green cards", () => {
  const board = (q: object) => ({ boxes: [
    yellow("y1", 10), yellow("y2", 20), grey("g1", 30), green("other", 7), fresh("n1", 50), fresh("n2", 60),
    green("w", 5), q,
  ] });
  const open = logicWith(board(asking("qq", "w", 100)), null);
  assert.deepEqual(open.doing(), ["n2", "n1", "y1", "y2", "w", "qq", "g1", "other"], "yellow: the group stands among the yellow cards by its question's turn, under the new cards");
  const done = logicWith(board(settled("qq", "w", 100)), null);
  assert.deepEqual(done.doing(), ["n2", "n1", "y1", "y2", "g1", "other", "w", "qq"], "settled: the group stands among the green cards, at the foot");
  assert.deepEqual(open.rows(), { qq: [true, false] }, "a question waiting on the reader is a full ticket");
  assert.deepEqual(done.rows(), { qq: [true, true] }, "a settled one is a short row under its card");
});

test("one question settled and one still yellow keeps the group among the yellow cards; with every question settled or answered it sinks", () => {
  const board = (a: object, b: object) => ({ boxes: [yellow("y1", 10), green("w", 5), a, b] });
  assert.deepEqual(logicWith(board(settled("a", "w", 100), asking("b", "w", 110)), null).doing(), ["y1", "w", "b", "a"],
    "one is still on the reader: the group is among the yellow cards by that question's turn, the question waiting on the reader first under its card");
  assert.deepEqual(logicWith(board(settled("a", "w", 100), settled("b", "w", 110)), null).doing(), ["y1", "w", "a", "b"],
    "both settled: the group sinks, its questions under it in the board's order");
  const mixed = logicWith(board(settled("a", "w", 100), asking("b", "w", 110, { state: "queued", ball: "me" })), null);
  assert.deepEqual(mixed.doing(), ["y1", "w", "b", "a"], "one settled and one answered, none yellow: the group sinks, the grey one above the settled one");
  assert.deepEqual(mixed.rows(), { b: [false, true], a: [true, true] });
});

test("a settled question card counts in no waiting-on-the-reader test and is not picked as the next yellow card", () => {
  const state = { boxes: [green("w", 5), settled("qq", "w", 100)] };
  const page = logicWith(state, null);
  const qq = state.boxes[1];
  assert.equal(page.sandbox.cardState(qq), "queued");
  assert.equal(page.sandbox.awaitsYou(qq), false, "not in the count of cards awaiting the reader");
  assert.equal(page.sandbox.laneUnread(state, "lane"), true, "a reply that landed settled is as unread as any reply: the dot shows");
  vm.runInContext('seenReplies["qq"] = 1', page.sandbox);   // the reader opens the card: card-logic.js keeps what the reader has read
  assert.equal(page.sandbox.laneUnread(state, "lane"), false, "and goes once the reader has opened the card");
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

// ---- a settled card of any kind -------------------------------------------------------------------------

test("a settled card is shown as settled only while it reads grey", () => {
  const page = logicWith({ boxes: [] }, null);
  const { settledShown } = page.sandbox;
  assert.equal(settledShown(rest("a", 5)), true);
  assert.equal(settledShown(card("b")), false, "a plain yellow card");
  assert.equal(settledShown(card("c", { settled: 55 })), false, "a mark left on a card that is yellow again shows nothing");
  assert.equal(settledShown(rest("d", 5, { state: "working" })), false, "nor on one that is green");
  assert.equal(settledShown(rest("e", 5, { docked: true })), true, "Docked keeps it");
  assert.equal(settledShown(rest("f", 5, { parked: true })), true, "so does Deferred");
  assert.equal(settledShown(null), false);
});

test("Doing runs new, yellow, grey, the settled cards as one run, then the green cards, each newest first", () => {
  const state = { boxes: [
    green("gr1", 30), green("gr2", 40), rest("s1", 10), rest("s2", 20), grey("g1", 15), grey("g2", 25),
    yellow("y1", 10), yellow("y2", 20), fresh("n1", 50), fresh("n2", 60),
  ] };
  assert.deepEqual(logicWith(state, null).doing(), ["n2", "n1", "y1", "y2", "g2", "g1", "s2", "s1", "gr2", "gr1"],
    "the settled run sits under the grey cards and above the green ones, and a green card is never above a settled one");
  assert.deepEqual(logicWith(state, null).sandbox.viewPoolFor(state, "todo", true).map((b: { id: string }) => b.id),
    ["n2", "n1", "y1", "y2", "g2", "g1", "s2", "s1", "gr2", "gr1"], "the order the jump reads is the same");
});

test("a settled card is no card waiting on the reader: not counted, not jumped to, and a send turns it grey where it stood", () => {
  const state = { boxes: [yellow("y1", 10), rest("s", 20), grey("g", 5)] };
  const page = logicWith(state, "s");
  assert.equal(page.sandbox.awaitsYou(state.boxes[1]), false);
  assert.equal(page.sandbox.awaitsYou(state.boxes[0]), true);
  page.sandbox.holdListOrder("s");
  page.sandbox.sendHoldPress("s", "send-op-00000002");
  page.sandbox.holdSendsPass(state, 1000);
  const s = state.boxes[1] as { settled?: number; state: string; pending: number };
  assert.equal(s.settled, undefined, "the reader's words end the mark on screen at once");
  assert.equal(s.state, "queued");
  assert.ok(s.pending > 0);
  assert.deepEqual(page.doing(), ["y1", "g", "s"], "it keeps its place in the settled run, by its copy, until the reader moves away");
  page.sandbox.sendHoldDone("s", "send-op-00000002", false);
  assert.ok((state.boxes[1] as { settled?: number }).settled, "a send that never lands gives the mark back");
});

test("a settled parent with a green question card under it stands with the green cards, by its own time", () => {
  const state = { boxes: [
    yellow("y1", 10), grey("g1", 15), rest("s1", 20), green("gr-new", 90), green("gr-old", 5),
    rest("p", 50), asking("w", "p", 60, { state: "working", ball: "me", ts: 60 }),
  ] };
  const page = logicWith(state, null);
  assert.deepEqual(page.doing(), ["y1", "g1", "s1", "gr-new", "p", "w", "gr-old"],
    "p stands among the green cards by its own time (50), its green question under it, and not in the settled run");
  assert.deepEqual(page.rows(), { w: [true, false] }, "the green question card is a full row");
});

test("every kind of group stands where its card does, and a yellow question makes any group a yellow one", () => {
  const board = (parent: object, kid: object) => ({ boxes: [yellow("y1", 10), grey("g1", 30), rest("s1", 40), green("gr", 50), fresh("n", 70), parent, kid] });
  const doing = (parent: object, kid: object) => logicWith(board(parent, kid), null).doing();
  // yellow parent: the waiting band, by the parent, whatever stands under it
  for (const kid of [asking("k", "p", 100, { state: "queued", ball: "me" }), asking("k", "p", 100, { state: "working", ball: "me" }), settled("k", "p", 100)])
    assert.deepEqual(doing(yellow("p", 20), kid), ["n", "y1", "p", "k", "g1", "s1", "gr"], "yellow parent: waiting band");
  // grey parent: the grey band
  for (const kid of [asking("k", "p", 100, { state: "queued", ball: "me" }), asking("k", "p", 100, { state: "working", ball: "me" }), settled("k", "p", 100)])
    assert.deepEqual(doing(grey("p", 35), kid), ["n", "y1", "p", "k", "g1", "s1", "gr"], "grey parent: grey band, newest first");
  // green parent: the foot with the green cards
  for (const kid of [asking("k", "p", 100, { state: "queued", ball: "me" }), asking("k", "p", 100, { state: "working", ball: "me" }), settled("k", "p", 100)])
    assert.deepEqual(doing(green("p", 45), kid), ["n", "y1", "g1", "s1", "gr", "p", "k"], "green parent: the foot");
  // settled parent with only grey or settled cards under it: the settled run
  for (const kid of [asking("k", "p", 100, { state: "queued", ball: "me" }), settled("k", "p", 100)])
    assert.deepEqual(doing(rest("p", 45), kid), ["n", "y1", "g1", "p", "k", "s1", "gr"], "settled parent: the settled run, newest first");
  // settled parent with a green question card under it: with the green cards
  assert.deepEqual(doing(rest("p", 55), asking("k", "p", 100, { state: "working", ball: "me" })), ["n", "y1", "g1", "s1", "p", "k", "gr"],
    "settled parent with work under it: among the green cards, newest first");
  // a yellow question under any parent stands the group among the yellow cards, by that question's turn
  // (or the yellow parent's own, when that is earlier): never above a card that waited longer
  for (const parent of [yellow("p", 20), grey("p", 35), rest("p", 45), green("p", 45)])
    assert.deepEqual(doing(parent, asking("k", "p", 100)).slice(0, 4), ["n", "y1", "p", "k"], "a yellow question makes any group a yellow one");
  // inside a group: yellow, grey, settled, green
  const group = logicWith({ boxes: [green("p", 45),
    asking("kg", "p", 100, { state: "working", ball: "me", ts: 4 }), settled("ks", "p", 100, { ts: 3 }),
    asking("kq", "p", 100, { state: "queued", ball: "me", ts: 2 }), asking("ky", "p", 100)] }, null).doing();
  assert.deepEqual(group, ["p", "ky", "kq", "ks", "kg"], "yellow first, then grey, then settled, then green");
});

test("Docked, Deferred and Done order by arrival whatever is settled; the card only looks different", () => {
  const state = { boxes: [
    rest("a", 1, { docked: true, dockedTs: 10 }), grey("b", 2), card("c", { docked: true, dockedTs: 20 }),
    rest("d", 3, { parked: true, state: "parked", parkedTs: 5 }), rest("e", 4, { parked: true, state: "parked", parkedTs: 9 }),
  ] };
  const page = logicWith(state, null);
  const ids = (view: string) => [...page.sandbox.viewPoolFor(state, view).map((b: { id: string }) => b.id)];
  assert.deepEqual(ids("docked"), ["c", "a"], "newest arrival first");
  assert.deepEqual(ids("deferred"), ["e", "d"]);
  assert.deepEqual(ids("todo"), ["b"]);
});
