// the editor bundle (app/cm-markdown.js) is committed, and must be exactly what
// tools/typescript/cm-markdown.mts builds from its entry file with the pinned esbuild
// and packages, so a change made to the bundle by hand, or to its entry file or a pin
// without a rebuild, fails here. the tools are a development install of their own,
// and this says how to get them
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..", "..");
const TOOLS: string = path.join(ROOT, "tools", "typescript");

test("the editor bundle is its build, byte for byte", () => {
  assert.ok(fs.existsSync(path.join(TOOLS, "node_modules", "esbuild")),
    "the typescript tools are not installed: npm --prefix tools/typescript ci --ignore-scripts --no-audit --no-fund");
  const done = spawnSync(process.execPath, [path.join(TOOLS, "cm-markdown.mts"), "--check"], { cwd: ROOT, encoding: "utf8" });
  const said: string = (done.stdout || "").trim().split("\n").pop() || "{}";
  const got: { ok?: boolean; problems?: string[] } = JSON.parse(said);
  assert.deepEqual(got.problems, [], (done.stderr || "") + said);
  assert.equal(done.status, 0, (done.stderr || "") + said);
});
