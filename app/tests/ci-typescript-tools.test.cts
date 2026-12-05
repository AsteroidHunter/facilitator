// The GitHub test workflow runs every test in app/tests that needs no browser,
// and typescript-output.test.cts is one of them: it runs the TypeScript build
// check, which reads the packages in tools/typescript/node_modules. A runner
// starts with none, so the workflow has to install them before it runs the
// Node tests, from the lockfile and without install scripts, the command that
// test itself gives for a Mac that lacks them.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..", "..");
const WORKFLOWS: string = path.join(ROOT, ".github", "workflows");

// the workflow's steps, each as its text from its own "- name:" line
const steps: string[] = fs.readFileSync(path.join(WORKFLOWS, "tests.yml"), "utf8").split(/\n(?=      - name: )/).slice(1);
const named: (name: string) => number = name => steps.findIndex(step => step.startsWith(`      - name: ${name}\n`));

test("the workflow runs the build check's test, so it installs the tools that test reads", () => {
  const picked = spawnSync(process.execPath, [path.join(WORKFLOWS, "no-browser-tests.cjs"), "node"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(picked.status, 0, picked.stderr);
  assert.ok(picked.stdout.split("\n").includes("app/tests/typescript-output.test.cts"),
    "the workflow no longer runs the build check's test; this check goes with it");
  const run: number = named("Node tests");
  assert.notEqual(run, -1, "the workflow has no step named Node tests");
  const install: number = steps.findIndex(step => /^ +(run: )?npm --prefix tools\/typescript ci\b[^\n]*--ignore-scripts/m.test(step));
  assert.notEqual(install, -1, "the workflow never installs tools/typescript from its lockfile (npm ci, --ignore-scripts)");
  assert.ok(install < run, "the workflow installs the tools after it has run the Node tests");
});
