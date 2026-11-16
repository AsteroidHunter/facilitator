// the RunAsNode fuse stays off in every build, with no app built or run: the build
// script's fuseConfig (scripts/build.mjs) is read out of the script and called for both
// of its answers, and every flipFuses in the script takes its fuses from it. the agents' adapters
// are run by the board's operator, as child processes of its own on the copy of Node the app
// carries, so the app is never a node of its own; tests/electron-only.test.cts reads the fuses
// back from a built app
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");

const SCRIPT = fs.readFileSync(path.resolve(__dirname, "..", "..", "scripts", "build.mjs"), "utf8");

// fuseConfig as the script has it, with @electron/fuses' two names standing for themselves
function fuseConfig(): (inspect: boolean) => Record<string, unknown> {
  const found = /^function fuseConfig\(inspect\) \{\n[\s\S]*?\n\}\n/m.exec(SCRIPT);
  assert.ok(found, "the build script has its fuseConfig");
  const names = new Proxy({}, { get: (_, name) => String(name) });
  return new Function("FuseVersion", "FuseV1Options", `${found[0]}; return fuseConfig;`)(names, names);
}

test("RunAsNode is off for every build, inspect on or off", () => {
  const config = fuseConfig();
  for (const inspect of [true, false]) {
    const fuses = config(inspect);
    assert.equal(fuses.RunAsNode, false, `RunAsNode with inspect ${inspect}`);
    assert.equal(fuses.EnableNodeOptionsEnvironmentVariable, false);
    assert.equal(fuses.strictlyRequireAllFuses, true);
  }
});

test("every flipFuses in the build script takes fuseConfig, and nothing else names RunAsNode", () => {
  const flips = SCRIPT.match(/flipFuses\([^\n;]*;/g) || [];
  assert.ok(flips.length >= 3, "the test, release and personal builds each flip their fuses");
  for (const flip of flips) assert.match(flip, /^flipFuses\([A-Za-z_]+, fuseConfig\((true|false|[A-Z]+\.inspect)\)\);$/);
  const named = SCRIPT.split("\n").filter(line => line.includes("RunAsNode") && !line.includes("FUSE_NAMES"));
  assert.deepEqual(named.map(line => line.trim()), ["[FuseV1Options.RunAsNode]: false,"]);
});
