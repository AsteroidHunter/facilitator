// the javascript the board, the phone and the mac app run is its typescript source
// with the types deleted (tools/typescript): every output must be exactly its source
// erased, and every page's inline scripts as many as its sources, so a source changed
// without its output, or an output changed without its source, fails here. the tools
// are a development install of their own, and this says how to get them
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..", "..");
const TOOLS: string = path.join(ROOT, "tools", "typescript");

test("every output is its typescript source with the types deleted", () => {
  assert.ok(fs.existsSync(path.join(TOOLS, "node_modules", "typescript")),
    "the typescript tools are not installed: npm --prefix tools/typescript ci --ignore-scripts --no-audit --no-fund");
  const done = spawnSync(process.execPath, [path.join(TOOLS, "build.mts"), "--check"], { cwd: ROOT, encoding: "utf8" });
  const said: string = (done.stdout || "").trim().split("\n").pop() || "{}";
  const got: { ok?: boolean; problems?: string[] } = JSON.parse(said);
  assert.deepEqual(got.problems, [], (done.stderr || "") + said);
  assert.equal(done.status, 0, (done.stderr || "") + said);
});
