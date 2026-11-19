// Facilitator Uno at start (ts/pure/uno.ts): what each kind of build does as it starts,
// the folder a downloaded copy looks for before it steps aside (W1), the words W1 and W2,
// the record naming a Uno board's cloned folder, and main.js asking the table for each
// start step, read from its text since it runs only under electron
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const uno: import("../../ts/pure/uno").Api = require("../../src/pure/uno");

const { startSteps, releaseBlocked, unoFolder, appDataFor, unoCheckoutOf, UNO_NAME, UNO_RECORD, STEP_ASIDE, NOT_SET_UP } = uno;
const MAIN = path.join(__dirname, "..", "..", "src", "main.js");

test("each kind of build's start steps, as the architecture's table has them", () => {
  // the test build (no layout) runs the board from the folder a test run names, as it is.
  // no kind has an agent host step: every one carries Node, which the app puts in
  // place at every start (node-copy.js), and the board's operator runs the agents on it
  const fromFolder = { stepAside: false, settingsFolder: null, program: null, setupMissing: null,
                       moveCheck: false, selfMove: false, updates: false };
  assert.deepEqual(startSteps(null), fromFolder);
  // a layout that no build bakes any more is the test build's too
  assert.deepEqual(startSteps("checkout" as unknown as Layout), fromFolder);
  // a release build: W1 first, electron's own folder, the program from the bundle, the setup
  // screen (with the move at first open), the 7-day check and its Trash, the move into
  // Applications and its own updates
  assert.deepEqual(startSteps("app"), { stepAside: true, settingsFolder: null, program: "bundle", setupMissing: "setup",
                                        moveCheck: true, selfMove: true, updates: true });
  // Uno: its own folder, the program already there, W2 in place of the setup screen, and
  // never the 7-day check with its Trash, the move into Applications, updates or W1
  assert.deepEqual(startSteps("uno"), { stepAside: false, settingsFolder: "Facilitator Uno", program: "present",
                                        setupMissing: "not-set-up", moveCheck: false, selfMove: false, updates: false });
  // each call is a table of its own: changing one changes no other start
  const first = startSteps("uno");
  first.moveCheck = true;
  assert.equal(startSteps("uno").moveCheck, false);
});

test("only a downloaded copy steps aside, and only on an account that has Uno's folder", () => {
  assert.equal(releaseBlocked("app", true), true);
  assert.equal(releaseBlocked("app", false), false);
  for (const layout of ["uno", null] as Layout[]) {
    assert.equal(releaseBlocked(layout, true), false, String(layout));
    assert.equal(releaseBlocked(layout, false), false, String(layout));
  }
});

test("Uno's folder, and where a start looks for it: a test run beside its profile, never the account's", () => {
  assert.equal(UNO_NAME, "Facilitator Uno");
  assert.equal(unoFolder("/Users/o/Library/Application Support"), "/Users/o/Library/Application Support/Facilitator Uno");
  assert.equal(appDataFor("", "/Users/o/Library/Application Support"), "/Users/o/Library/Application Support");
  assert.equal(appDataFor("/tmp/f x/Application Support/Facilitator", "/Users/o/Library/Application Support"),
               "/tmp/f x/Application Support");
  assert.equal(appDataFor("/tmp/f x/profile/", "/Users/o/Library/Application Support"), "/tmp/f x");
  assert.equal(unoFolder(appDataFor("/tmp/f x/Application Support/Facilitator", "/Users/o/Library/Application Support")),
               "/tmp/f x/Application Support/Facilitator Uno");
});

test("W1 and W2 are the specified words exactly", () => {
  assert.equal(STEP_ASIDE, "Facilitator Uno is set up on this Mac account, so this copy of Facilitator won't open here.");
  assert.equal(NOT_SET_UP, "Facilitator Uno isn't set up yet. Set it up from your cloned folder, as desktop/electron/README.md says.");
});

test("a Uno board's record names its cloned folder, as app/uno.py writes it", () => {
  assert.equal(UNO_RECORD, "uno.json");
  assert.equal(unoCheckoutOf(JSON.stringify({ version: 1, checkout: "/Users/o/PycharmProjects/f x/facilitator" }, null, 2) + "\n"),
               "/Users/o/PycharmProjects/f x/facilitator");
  for (const bad of [null, "", "broken", "[]", "null", "{}", JSON.stringify({ version: 2, checkout: "/a" }),
                     JSON.stringify({ version: "1", checkout: "/a" }), JSON.stringify({ version: 1 }),
                     JSON.stringify({ version: 1, checkout: "relative/f" }), JSON.stringify({ version: 1, checkout: 3 }),
                     JSON.stringify([1, "/a"])])
    assert.equal(unoCheckoutOf(bad), null, String(bad));
});

test("main.js steps aside first, sets Uno's folder before the lock, and asks the table for every start step", () => {
  const main = fs.readFileSync(MAIN, "utf8");
  const at = (text: string) => {
    const i = main.indexOf(text);
    assert.ok(i >= 0, `main.js has no ${text}`);
    return i;
  };
  // W1 before any path is set or the lock is taken
  const aside = at("if (stepAsideForUno()) {");
  assert.ok(aside < at('app.setPath("userData"'), "a path is set before W1");
  assert.ok(aside < at("app.requestSingleInstanceLock()"), "the lock is taken before W1");
  assert.ok(aside < at("function run() {"));
  // its own folder from the table, before the lock; a test profile is set first and wins
  const own = at('const dir = path.join(app.getPath("appData"), steps.settingsFolder);');
  assert.ok(at('} else if (steps.settingsFolder) {') < own);
  assert.ok(at('if (profile.kind === "test" || profile.kind === "scratch") {') < at("} else if (steps.settingsFolder) {"));
  assert.ok(own < at("app.requestSingleInstanceLock()"));
  // the steps of the start: one table, asked by each step
  assert.match(main, /const steps = startSteps\(layout\);/);
  assert.match(main, /if \(steps\.program && !config\.error\) prepareThenStart\(\)/);
  assert.match(main, /port: config\.port, log, program: steps\.program \}\);/);
  assert.match(main, /if \(steps\.moveCheck\) \{\n\s+const \{ checkMoveFrom \} = require\("\.\/board-folder"\);\n\s+checkMoveFrom\(/);
  assert.equal(main.split("checkMoveFrom(").length - 1, 1, "checkMoveFrom is called somewhere else too");
  assert.match(main, /if \(!got\.setupNeeded\) startBoard\(\);\n\s+else if \(steps\.setupMissing === "setup"\) onSetupNeeded\(\);\n\s+else notSetUp\(\);/);
  assert.equal(main.split("onSetupNeeded();").length - 1, 1, "the setup screen is shown from somewhere else too");
  assert.match(main, /status\.show\("error", NOT_SET_UP, begin\);/);
  assert.match(main, /if \(!steps\.selfMove \|\| !movesToApplications\(/);
  // Node is put in place before the program copy and before the guard, for every kind of build
  assert.match(main, /if \(steps\.program === "bundle" && !await nodeInPlace\(\)\) return;\n\s+const got = await prepareBoardFolder\(/);
  assert.match(main, /nodeInPlace\(\)\.then\(ok => \{ if \(ok && !\(guard && guard\.alive\(\)\)\) launchGuard\(\); \}/);
  assert.doesNotMatch(main, /agentHost|AgentHost|agent-host|agent-shim/);
  // the layout itself is asked nowhere else for a start step
  assert.doesNotMatch(main, /layout === "app"/);
});
