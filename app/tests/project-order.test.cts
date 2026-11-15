// The projects' one order, projectOrder in card-logic.js, which the Mac's pill
// list, its home page's list and faint names, and the phone's list all stand
// in: the project the pill names first, then the rest by their newest
// message, the reader's and the agents' alike. The shared code runs in a VM
// on a small board; no browser starts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const LOGIC = readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

interface OrderCard {
  id: string;
  project: string;
  replies?: number;
  pending?: number;
  agentTs?: number;
  ts?: number;
}
interface OrderBoard {
  boxes: OrderCard[];
  projects?: { id: string; sample?: boolean }[];
  tabs?: { order: string[]; closed: string[] };
}
interface OrderLogic {
  projectOrder(state: OrderBoard, projects: string[], lead: string | null): string[];
  allRowsOf(state: OrderBoard): string[];
  tabShut(state: OrderBoard, lane: string): boolean;
}

function logic(): OrderLogic {
  const context = vm.createContext({ Date, Math, JSON, Promise, setTimeout, clearTimeout });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  return context as unknown as OrderLogic;
}

const now = 1_800_000_000;
// ash's agent replied a minute ago, birch's reader wrote an hour ago and waits,
// cedar's agent replied a day ago, and dune's only card was made just now
// with nothing on it
const board: () => OrderBoard = () => ({
  boxes: [
    { id: "a1", project: "ash", replies: 1, agentTs: now - 60, ts: now - 60 },
    { id: "b1", project: "birch", replies: 0, pending: 1, agentTs: 0, ts: now - 3600 },
    { id: "c1", project: "cedar", replies: 2, agentTs: now - 86400, ts: now - 86400 },
    { id: "d1", project: "dune", replies: 0, pending: 0, agentTs: 0, ts: now },
  ],
  projects: [{ id: "elm" }],
  tabs: { order: ["elm", "dune", "cedar", "birch", "ash"], closed: [] },
});

test("the project the pill names stands first, and the rest follow by their newest message, the reader's and the agents' alike", () => {
  const c = logic(), st = board(), all = c.allRowsOf(st);
  // the saved order sets nothing: the lanes stand as the board lists them
  assert.deepEqual([...all], ["ash", "birch", "cedar", "dune", "elm"]);
  assert.deepEqual([...c.projectOrder(st, all, "cedar")], ["cedar", "ash", "birch", "dune", "elm"]);
  assert.deepEqual([...c.projectOrder(st, all, "elm")], ["elm", "ash", "birch", "cedar", "dune"]);
  // with no project in the pill (a new project choosing its folder, or the phone's Home) all of them sort
  assert.deepEqual([...c.projectOrder(st, all, null)], ["ash", "birch", "cedar", "dune", "elm"]);
  // a project the pill names that is not in the list (closed, or gone) is not put back
  assert.deepEqual([...c.projectOrder(st, ["birch", "cedar"], "ash")], ["birch", "cedar"]);
});

test("a message moves its project at once, an agent's or the reader's, and a card made with nothing on it moves nothing", () => {
  const c = logic(), st = board(), all = c.allRowsOf(st);
  // the reader writes on cedar: it is the newest
  st.boxes.push({ id: "c2", project: "cedar", replies: 0, pending: 1, agentTs: 0, ts: now + 10 });
  assert.deepEqual([...c.projectOrder(st, all, "birch")], ["birch", "cedar", "ash", "dune", "elm"]);
  // an agent answers on dune: newer still
  st.boxes.push({ id: "d2", project: "dune", replies: 1, agentTs: now + 20, ts: now + 20 });
  assert.deepEqual([...c.projectOrder(st, all, "birch")], ["birch", "dune", "cedar", "ash", "elm"]);
  // a new card on elm with no message counts nothing, however new
  st.boxes.push({ id: "e1", project: "elm", replies: 0, pending: 0, agentTs: 0, ts: now + 30 });
  assert.equal(c.projectOrder(st, all, "birch").at(-1), "elm");
  // the quick card (q) never counts
  st.boxes.push({ id: "q", project: "elm", replies: 3, agentTs: now + 40, ts: now + 40 });
  assert.equal(c.projectOrder(st, all, "birch").at(-1), "elm");
});

test("a board from before keeps loading: a saved order and stale ids in it set nothing, and the closed projects stay closed", () => {
  const c = logic(), st = board();
  st.tabs = { order: ["gone", "elm", "cedar", "nowhere"], closed: ["birch"] };
  const open = c.allRowsOf(st).filter(lane => !c.tabShut(st, lane));
  assert.deepEqual([...open], ["ash", "cedar", "dune", "elm"]);
  assert.deepEqual([...c.projectOrder(st, open, "dune")], ["dune", "ash", "cedar", "elm"]);
  // a record of the wrong shape, as an old or hand-edited state may hold, reads as none
  for (const tabs of [undefined, { order: "elm", closed: null }, { order: [], closed: [] }] as unknown as OrderBoard["tabs"][]) {
    const odd = { ...board(), tabs };
    assert.deepEqual([...c.allRowsOf(odd)], ["ash", "birch", "cedar", "dune", "elm"]);
    assert.equal(c.tabShut(odd, "ash"), false);
  }
});
