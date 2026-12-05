// the carousel's row (carouselRow in index.html and page.html): the workspace's
// other chats, the open one left out, those waiting on the reader first and newest
// first, then those waiting on the agent oldest first, then the done ones. the row
// is filtered once the pool is read, so the pool is a binding that can be written:
// a const there threw "Assignment to constant variable" whenever the row was asked
// for. each page's own function is run, with its two helpers stood in for
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

// the page's own carouselRow, cut out of it whole
function carouselRowOf(page: string) {
  const html = readFileSync(path.join(ROOT, page), "utf8");
  const start = html.indexOf("function carouselRow(state){");
  assert.ok(start >= 0, page + " has no carouselRow");
  const end = html.indexOf("\n}\n", start);
  assert.ok(end > start, page + "'s carouselRow has no end");
  return html.slice(start, end + 2);
}

const CHATS = [
  { id: "a", done: false, ball: "you", agentTs: 10, ts: 1 },
  { id: "b", done: false, ball: "you", agentTs: 30, ts: 2 },
  { id: "open", done: false, ball: "you", agentTs: 50, ts: 3 },
  { id: "c", done: false, ball: "agent", agentTs: 0, ts: 9 },
  { id: "d", done: false, ball: "agent", agentTs: 0, ts: 4 },
  { id: "e", done: true, ball: "you", agentTs: 5, ts: 5 },
];

for (const page of ["index.html", "page.html"]) {
  test(page + ": the carousel's row is the pool without the open chat, in its three groups", () => {
    const ctx = vm.createContext({ selectedId: "open", curWs: () => ({ id: "w" }), poolOf: () => CHATS.slice() });
    vm.runInContext(carouselRowOf(page), ctx);
    const row = vm.runInContext("carouselRow({ boxes: [] })", ctx);
    assert.deepEqual([...row].map(b => b.id), ["b", "a", "d", "c", "e"]);
  });
}
