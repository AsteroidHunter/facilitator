// the debugging switches a start removes (ts/pure/profile.ts, debugSwitchesRemoved): the
// downloaded build (layout "app") drops --remote-debugging-port and --remote-debugging-pipe,
// and the test build (no layout) and Facilitator Uno keep them. main.js asking for them
// before the app is ready is read from its text, since it runs only under electron
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { debugSwitchesRemoved, layoutOf }: import("../../ts/pure/profile").Api = require("../../src/pure/profile");

const MAIN = path.join(__dirname, "..", "..", "src", "main.js");

test("the downloaded build removes the debugging port and pipe; the test build and Uno keep them", () => {
  assert.deepEqual(debugSwitchesRemoved("app"), ["remote-debugging-port", "remote-debugging-pipe"]);
  // every Playwright driver test starts the test build (no layout) with --remote-debugging-port=0
  assert.deepEqual(debugSwitchesRemoved(null), []);
  assert.deepEqual(debugSwitchesRemoved("uno"), []);
});

test("the layout read from a bundle's facilitator-app.json picks the same answer", () => {
  assert.deepEqual(debugSwitchesRemoved(layoutOf(JSON.stringify({ layout: "app" }))), ["remote-debugging-port", "remote-debugging-pipe"]);
  assert.deepEqual(debugSwitchesRemoved(layoutOf(JSON.stringify({ layout: "uno" }))), []);
  // a missing, unreadable or unknown file is the test build's answer, so nothing is removed
  for (const text of [null, "", "broken", "[]", "null", JSON.stringify({}), JSON.stringify({ layout: "checkout" })])
    assert.deepEqual(debugSwitchesRemoved(layoutOf(text)), [], String(text));
});

test("main.js removes the switches once the layout is read, before the profile, the lock and ready", () => {
  const main = fs.readFileSync(MAIN, "utf8");
  const at = (text: string) => {
    const i = main.indexOf(text);
    assert.ok(i >= 0, `main.js has no ${text}`);
    return i;
  };
  assert.equal(main.split("removeSwitch(").length - 1, 1, "removeSwitch is called somewhere else too");
  const removal = at("for (const name of debugSwitchesRemoved(layout)) app.commandLine.removeSwitch(name);");
  assert.ok(at("const layout = layoutOf(bakedText);") < removal, "the layout is read first");
  assert.ok(removal < at("const profile = chooseProfile("), "the profile is chosen before the removal");
  assert.ok(removal < at("app.requestSingleInstanceLock()"), "the lock is taken before the removal");
  assert.ok(removal < at("function run() {"), "run() comes before the removal");
  assert.ok(removal < at("app.whenReady()"), "the app is ready before the removal");
  // the check on the layout lives in the pure function, not in main.js
  assert.doesNotMatch(main, /layout === "app"/);
});
