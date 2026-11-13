// the two decisions of the first-open setup (ts/pure/setup.ts): what the installer's end
// means, and when a release build moves itself into Applications; and the board's first
// page after the setup moved in a board set up earlier, which is asked to open on home
// (main.js's own setupDone, boardPage and commit, run in a vm)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { setupOutcome, BUTTONS, movesToApplications }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");

test("exit 0 starts the board, exit 3 is Check again, every other end is Try again", () => {
  assert.equal(setupOutcome(0), "done");
  assert.equal(setupOutcome(3), "check-again");
  for (const code of [1, 2, 130, 127, 255, null, undefined]) assert.equal(setupOutcome(code), "try-again", String(code));
  assert.deepEqual(BUTTONS, { "check-again": "Check again", "try-again": "Try again" });
});

test("only a release build, outside a test run and outside Applications, moves itself", () => {
  const yes = { layout: "app", testRun: false, inApplications: false };
  assert.equal(movesToApplications(yes), true);
  assert.equal(movesToApplications({ ...yes, inApplications: true }), false);
  assert.equal(movesToApplications({ ...yes, testRun: true }), false);
  for (const layout of ["checkout", null]) assert.equal(movesToApplications({ ...yes, layout }), false, String(layout));
});

test("the test channel's setup verb takes state, type, lines and again", () => {
  assert.deepEqual(parseCommand('{"do":"setup"}'), { verb: "setup", op: "state" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"type","text":"y"}'), { verb: "setup", op: "type", text: "y" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"lines"}'), { verb: "setup", op: "lines" });
  assert.ok(parseCommand('{"do":"setup","op":"type"}').error);
  assert.ok(parseCommand('{"do":"setup","op":"boom"}').error);
  assert.deepEqual(parseCommand('{"do":"capture","path":"/tmp/a.png","view":"setup"}'), { verb: "capture", path: "/tmp/a.png", view: "setup" });
});

const MAIN = fs.readFileSync(path.join(__dirname, "..", "..", "src", "main.js"), "utf8");
function between(start: string, end: string) {
  const a = MAIN.indexOf(start), b = MAIN.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return MAIN.slice(a, b);
}

test("a board the setup moved in asks for home at its first page, and the pages after it do not", () => {
  // the setup ends well: the move wrote the setup marker itself, or the setup's own steps ran
  const ended = (moved: boolean) => {
    const pages: string[] = [];
    const c = vm.createContext({
      origin: "http://127.0.0.1:8877", homeOnce: false, leaving: false, lockRetries: 1, config: { folder: "/board" },
      path, JSON, Date, Error, String, fs: { existsSync: () => moved, writeFileSync() {} }, log() {},
      startBoard() { pages.push(vm.runInContext("boardPage()", c)); },
    });
    vm.runInContext(between("function boardPage() {", "// the board's lock turned the window away"), c);
    vm.runInContext(between("function setupDone() {", "function startBoard() {"), c);
    vm.runInContext("setupDone()", c);
    return { c, pages };
  };
  const moved = ended(true);
  assert.deepEqual(moved.pages, ["http://127.0.0.1:8877/?home"]);
  // the page committing at the board's address ends the ask: a reload, a restart and the
  // next open are the board's plain page
  const commit: (event: null, url: string) => void = vm.runInContext(
    "(" + between('wc.on("did-navigate", ', "const trigger = triggerFor").slice('wc.on("did-navigate", '.length) + "})", moved.c);
  commit(null, "http://127.0.0.1:8877/?home");
  assert.equal(vm.runInContext("boardPage()", moved.c), "http://127.0.0.1:8877/");
  // the setup's own steps, with no board moved in, open the board as before
  assert.deepEqual(ended(false).pages, ["http://127.0.0.1:8877/"]);
  // every load of the board's page before it commits asks the same: the first, the one
  // after the lock turned the window away, and the retries of one that failed
  for (const [start, end] of [["async function loadBoard(", "function leaveWhy()"],
                              ['wc.on("did-fail-load"', 'wc.on("render-process-gone"']]) {
    const part = between(start, end);
    assert.match(part, /boardPage\(\)/, start);
    assert.doesNotMatch(part, /load(URL)?\(origin \+ "\/"\)/, start);
  }
});
