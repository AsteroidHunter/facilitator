// the two decisions of the first-open setup (ts/pure/setup.ts): what the installer's end
// means, and when a release build moves itself into Applications
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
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
