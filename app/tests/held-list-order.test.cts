// The card sent on held in its place in Doing while it is on screen, without a
// browser: the order left and right walk, the card taking its real place as soon as
// the reader moves away from it (grey, green or new), every other card sorting as it
// is meanwhile (a reply lifts its card at once), a card leaving Doing, and the jump
// to the card that most recently started waiting reading the real order.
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
    els: {}, lastState: state, selectedId: selected, activeProject: "lane", lastSel: {},
    // the pages' select: when the card on screen changes, the card left takes its
    // real place at once (select in index.html and m.html, held to it by the last test)
    select: (id: string) => {
      calls.push(id);
      const left = id !== sandbox.selectedId;
      sandbox.selectedId = id;
      if (left) sandbox.releaseHeldOrder();
    },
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
    // the Doing list as both pages draw it, and the step their arrows take on it:
    // the card beside this one in the list on screen, then shown through select
    shown: () => [...sandbox.viewPoolFor(state, "todo").map((b: { id: string }) => b.id)],
    real: () => [...sandbox.viewPoolFor(state, "todo", true).map((b: { id: string }) => b.id)],
    step(dx: number) {
      const pool = page.shown();
      const at = pool.indexOf(sandbox.selectedId);
      sandbox.select(pool[(at + dx + pool.length) % pool.length]);
      return sandbox.selectedId;
    },
    held: () => !!vm.runInContext("heldOrder", sandbox),
  };
  return page;
}
const card = (id: string, extra?: object) => ({ id, project: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, ...extra });
// three cards waiting on the reader, oldest first, and one the agent is on
const lane = () => ({ boxes: [
  card("a", { agentTs: 10 }), card("b", { agentTs: 20 }), card("c", { agentTs: 30 }),
  card("w", { state: "working", ball: "me", ts: 5 }),
] });
// the board's next reading of the cards, as the page is handed it: a card that changed is a new object
// in a new list, and a list the page was handed is never changed in place (the order kept for a list,
// poolOf, is kept for that list)
function change(state: { boxes: Record<string, unknown>[] }, id: string, fields: object) {
  state.boxes = state.boxes.map(b => b.id === id ? { ...b, ...fields } : b);
}
function add(state: { boxes: Record<string, unknown>[] }, ...cards: Record<string, unknown>[]) {
  state.boxes = [...state.boxes, ...cards];
}
// what a send does to its card once the board has it: the turn goes to the agent
function sent(state: { boxes: Record<string, unknown>[] }, id: string) {
  change(state, id, { ball: "me", state: "queued", ts: 99 });
}

const yours = (agentTs: number) => ({ ball: "you", state: "yours", agentTs });
const working = { ball: "me", state: "working" };
const box = (state: { boxes: Record<string, unknown>[] }, id: string) => state.boxes.find(b => b.id === id)!;
// three cards waiting on the reader and two the agent is on, the older one last
const deep = () => ({ boxes: [
  card("a", { agentTs: 10 }), card("b", { agentTs: 20 }), card("c", { agentTs: 30 }),
  card("v", { state: "working", ball: "me", ts: 6 }), card("w", { state: "working", ball: "me", ts: 5 }),
] });

test("without a send the list follows the board's order as before", () => {
  const state = lane();
  const page = logicWith(state, "b");
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.held(), false);
});

test("send on B, between A and C: B keeps its place while on screen, right gives C, and B takes its real place as it is left", () => {
  const state = lane();
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  assert.deepEqual(page.real(), ["a", "c", "b", "w"], "the board's own order sorts B down");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"], "B stays where it stood");
  page.key();
  assert.equal(page.step(1), "c", "the step off B lands on the card beside it");
  assert.equal(page.held(), false, "B is let go as C comes on screen");
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"], "B is in its real place at once");
  assert.equal(page.redraws.length, 1, "the page draws its list again at once");
  page.key();
  assert.equal(page.step(-1), "a", "left from C walks the list on screen");
});

test("send on B, then left: A, and B takes its real place", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.equal(page.step(-1), "a");
  assert.equal(page.held(), false);
  assert.deepEqual(page.shown(), ["a", "c", "b", "w"]);
  assert.equal(page.redraws.length, 1);
});

test("four steps right after a send: the first lands beside B, B then stands in its real place, and every card is reached", () => {
  const state = { boxes: [
    card("a", { agentTs: 10 }), card("b", { agentTs: 20 }), card("c", { agentTs: 30 }), card("d", { agentTs: 40 }),
    card("w", { state: "working", ball: "me", ts: 5 }),
  ] };
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "d", "w"]);
  const lists: string[][] = [];
  const steps = [1, 1, 1, 1].map(dx => { const to = page.step(dx); lists.push(page.shown()); return to; });
  assert.deepEqual(steps, ["c", "d", "b", "w"], "B is reached again where it now stands");
  for (const list of lists) assert.deepEqual(list, ["a", "c", "d", "b", "w"], "the list stands still after the first step");
  assert.equal(page.redraws.length, 1);
});

test("a reply on a card at the bottom lifts it at once while B is held", () => {
  const state = deep();
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "v", "w"]);
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "v", "w"]);
  change(state, "w", yours(40));
  assert.deepEqual(page.shown(), ["a", "b", "c", "w", "v"], "W rises to the cards waiting on the reader at once");
  change(state, "v", yours(15));
  assert.deepEqual(page.shown(), ["a", "v", "b", "c", "w"], "V rises to its place by when it was answered, B keeps its own");
  assert.equal(page.held(), true);
  assert.equal(page.step(1), "c");
  assert.deepEqual(page.shown(), page.real(), "B left, the whole list is in its real order");
});

test("B changes colour where it stands while it is on screen: queued, green, answered", () => {
  const state = deep();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.equal(page.sandbox.queueState(box(state, "b")), "queued");
  assert.deepEqual(page.shown(), ["a", "b", "c", "v", "w"]);
  change(state, "b", working);
  assert.deepEqual(page.real(), ["a", "c", "b", "v", "w"]);
  assert.deepEqual(page.shown(), ["a", "b", "c", "v", "w"], "green, B stays");
  change(state, "b", yours(50));
  assert.deepEqual(page.real(), ["a", "c", "b", "v", "w"]);
  assert.deepEqual(page.shown(), ["a", "b", "c", "v", "w"], "answered, B stays");
});

test("nothing but leaving lets B go: keys, taps and a minute on B leave it where it stood", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  for (let i = 0; i < 6; i++){ page.wait(10000); page.key(); page.tap(); }
  assert.equal(page.held(), true);
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  assert.equal(page.redraws.length, 0);
});

test("a second send on B keeps the place it was first held at", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.sandbox.holdListOrder("b");
  change(state, "b", { ts: 120 });
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
});

test("a grey card left takes its real place at once", () => {
  const state = deep();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.wait(500);
  assert.equal(page.step(1), "c");
  assert.equal(page.sandbox.queueState(box(state, "b")), "queued");
  assert.deepEqual(page.shown(), ["a", "c", "b", "v", "w"]);
});

test("a green card left takes its real place at once", () => {
  const state = deep();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  change(state, "b", working);
  page.wait(500);
  assert.equal(page.step(-1), "a");
  assert.deepEqual(page.shown(), ["a", "c", "b", "v", "w"], "B is the newest green card, first of them");
});

test("a new card made and sent on stays on top while on screen, and takes its real place as it is left", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  add(state, card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"], "the new card is on top at once, B keeps its place");
  page.sandbox.select("n");
  assert.equal(page.held(), false, "B is left");
  assert.deepEqual(page.shown(), ["n", "a", "c", "b", "w"]);
  page.sandbox.holdListOrder("n");
  change(state, "n", { ball: "me", state: "queued", replies: 1, pending: 1, ts: 120 });
  assert.deepEqual(page.shown(), ["n", "a", "c", "b", "w"], "its first send does not move it");
  change(state, "n", { state: "working", pending: 0 });
  assert.deepEqual(page.shown(), ["n", "a", "c", "b", "w"], "nor the claim");
  assert.deepEqual(page.real(), ["a", "c", "b", "n", "w"]);
  assert.equal(page.step(1), "a");
  assert.deepEqual(page.shown(), ["a", "c", "b", "n", "w"], "left, it takes its real place");
});

test("a new card sent on before the list ever drew it is held at the top too", () => {
  // the phone's list is not drawn while its drawer is shut: the send is the first the hold hears of the card
  const state = lane();
  const page = logicWith(state, "n");
  add(state, card("n", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  page.sandbox.holdListOrder("n");
  change(state, "n", { ball: "me", state: "queued", replies: 1, pending: 1, ts: 120 });
  assert.deepEqual(page.shown(), ["n", "a", "b", "c", "w"]);
});

test("new cards made while B is held go on top at once, newest first", () => {
  const state = lane();
  add(state, card("n0", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 50 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  add(state, card("n1", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 100 }));
  add(state, card("n2", { state: "new", ball: "me", replies: 0, agentTs: 0, ts: 101 }));
  assert.deepEqual(page.shown(), ["n2", "n1", "n0", "a", "b", "c", "w"]);
  assert.deepEqual(page.real(), ["n2", "n1", "n0", "a", "c", "b", "w"]);
});

test("a card closed or deleted meanwhile drops out at once, and B stays held", () => {
  const state = lane();
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  change(state, "c", { done: true, state: "done" });
  assert.deepEqual(page.shown(), ["a", "b", "w"]);
  state.boxes = state.boxes.filter(b => b.id !== "a");
  assert.deepEqual(page.shown(), ["b", "w"]);
  assert.equal(page.held(), true);
  assert.equal(page.step(1), "w", "right from B passes over the closed card");
});

test("a card that comes into Doing while B is held takes its real place", () => {
  const state = lane();
  add(state, card("d", { docked: true, state: "queued", ball: "me", ts: 50 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  change(state, "d", { docked: false });
  assert.deepEqual(page.shown(), ["a", "b", "c", "d", "w"]);
  assert.equal(page.held(), true);
});

test("a step that stays on the card on screen keeps it held", () => {
  // a lane of one card in Doing, or a click into the card already shown
  const state = { boxes: [card("b", { agentTs: 20 }), card("w", { state: "working", ball: "me", ts: 5 })] };
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.sandbox.select("b");
  assert.equal(page.held(), true);
  assert.deepEqual(page.shown(), ["b", "w"]);
  assert.equal(page.redraws.length, 0);
});

test("after a card is left, a send on the next holds that one where it stands", () => {
  const state = { boxes: [
    card("a", { agentTs: 10 }), card("b", { agentTs: 20 }), card("c", { agentTs: 30 }), card("d", { agentTs: 40 }),
    card("w", { state: "working", ball: "me", ts: 5 }),
  ] };
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  assert.equal(page.step(1), "c");
  page.sandbox.holdListOrder("c");
  change(state, "c", { ball: "me", state: "queued", ts: 100 });
  assert.deepEqual(page.real(), ["a", "d", "c", "b", "w"]);
  assert.deepEqual(page.shown(), ["a", "c", "d", "b", "w"], "C stays where it was sent on");
  assert.equal(page.step(1), "d", "the step off C lands on the card beside it");
  assert.deepEqual(page.shown(), ["a", "d", "c", "b", "w"]);
});

test("a click in the list lets B go, after the click has picked its card", () => {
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

test("a send on a docked card holds nothing and lets a held card go", () => {
  const state = lane();
  add(state, card("d", { docked: true, state: "queued", ball: "me", ts: 50 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder("b");
  sent(state, "b");
  page.sandbox.selectedId = "d";
  page.sandbox.holdListOrder("d");
  assert.equal(page.held(), false);
  assert.equal(page.redraws.length, 1);
  change(state, "d", { docked: false });
  assert.deepEqual(page.shown(), ["a", "c", "b", "d", "w"], "the card it brings into Doing takes its real place");
  page.sandbox.holdListOrder("d");
  assert.equal(page.held(), true, "the next send in Doing holds its card again");
});

test("the jump to the card that most recently started waiting reads the real order, and the card it leaves takes its real place", () => {
  // R is queued and P waits on the reader when B is sent on; then a reply lands
  // on R stamped as P's. the two tie, and the tie is the board's order, R first
  const state = { boxes: [
    card("r", { state: "queued", ball: "me", ts: 9 }), card("p", { agentTs: 5 }), card("b", { agentTs: 7 }),
  ] };
  const page = logicWith(state, "b");
  assert.deepEqual(page.shown(), ["p", "b", "r"]);
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  change(state, "r", { ball: "you", state: "yours", agentTs: 5 });
  assert.deepEqual(page.shown(), ["r", "p", "b"], "the reply lifts R at once, B keeps its place after P");
  assert.deepEqual(page.real(), ["r", "p", "b"]);
  assert.equal(page.sandbox.jumpNextYellow("b", null), "r");
  assert.equal(page.held(), false, "the double Enter's jump shows another card, so B is left");
  assert.deepEqual(page.shown(), page.real());
  // the phone hands its own list, read in the real order
  page.sandbox.selectedId = "b";
  assert.equal(page.sandbox.jumpNextYellow("b", null, page.sandbox.viewPool(state, true)), "r");
});

test("the hold belongs to its project, and a change of the waiting order lets it go", () => {
  const state = lane();
  add(state, card("x", { project: "other", agentTs: 3 }), card("y", { project: "other", agentTs: 4 }));
  const page = logicWith(state, "b");
  page.sandbox.holdListOrder(page.sandbox.selectedId);
  sent(state, "b");
  page.sandbox.activeProject = "other";
  change(state, "x", { ball: "me", state: "queued", ts: 99 });
  assert.deepEqual(page.shown(), ["y", "x"], "another project keeps its real order");
  page.sandbox.activeProject = "lane";
  assert.deepEqual(page.shown(), ["a", "b", "c", "w"]);
  vm.runInContext("waitNewestFirst = () => true", page.sandbox);
  assert.deepEqual(page.shown(), ["c", "a", "b", "w"]);
  assert.equal(page.held(), false);
});

test("both pages hold the card at a send, let it go from their list, and jump in the real order", async () => {
  const board = await readFile(path.join(ROOT, "index.html"), "utf8");
  const phone = await readFile(path.join(ROOT, "m.html"), "utf8");
  for (const [name, source] of [["index.html", board], ["m.html", phone]]) {
    assert.match(source, /captureSentView\(id\);\s*holdListOrder\(id\);/, name + ": the send holds the card");
    assert.match(source, /installHeldOrder\(document\.getElementById\("tickets"\)/, name + ": a click or tap in the list lets it go");
  }
  assert.match(phone, /jumpNextYellow\(id, null, navigationPool\(lastState, id, true\)\)/, "the phone's jump reads the real order");
  assert.match(board, /jumpNextYellow\(id, \{ focus: true \}\)/, "the board's jump reads card-logic's own real list");
});

// a function of a page's script, from its first line to the brace that closes it
function body(source: string, head: string) {
  const at = source.indexOf(head);
  assert.ok(at >= 0, head);
  return source.slice(at, source.indexOf("\n}\n", at) + 2);
}

test("both pages let the card go as the card on screen changes, and the phone's list coming out keeps it", async () => {
  const board = await readFile(path.join(ROOT, "index.html"), "utf8");
  const phone = await readFile(path.join(ROOT, "m.html"), "utf8");
  for (const [name, source] of [["index.html", board], ["m.html", phone]]) {
    const select = body(source, "function select(id, opts){");
    assert.match(select, /const left = id !== shownId;[^]*shownId = id;[^]*if \(left\) releaseHeldOrder\(\);/,
      name + ": select lets the card go when it shows another card");
  }
  assert.match(body(board, "function miniStep(dir, opts){"), /const from = miniId;[^]*if \(miniId !== from\) releaseHeldOrder\(\);/,
    "index.html: the small card's step lets the list go");
  // the phone's list coming out is no move away from the card on show: it is drawn
  // with the card where it stood, as the Mac's list stands beside the card
  const paint = body(phone, "function paintMenu(panel, v){");
  assert.match(paint, /if \(v > 0 && !panel\.classList\.contains\("live"\)\)\{\s*if \(lastState\) renderTickets\(lastState, "drawer", true\);/,
    "m.html: the list coming out is drawn as it stands");
  assert.doesNotMatch(paint, /releaseHeldOrder/, "m.html: the list coming out lets the held card go");
  assert.doesNotMatch(body(phone, "function runMenu(panel, v, release, speed = 0){"), /releaseHeldOrder/,
    "m.html: opening a menu lets the held card go");
  // the step reads its card off the list before select shows it
  // (the pinned strip's cards first, walkOrder, then the section's in its held order)
  assert.match(body(board, "function nav(dx, dy, opts){"), /const pool = walkOrder\(st, viewPool\(st\)\);[^]*select\(pick\.id, opts\)[^]*browse\(pick\.id\)/);
  assert.match(body(phone, "function cardStepTarget(dir){"), /navigationPool\(lastState\)/);
});
