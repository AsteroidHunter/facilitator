// The GitHub test workflow runs the tests that need no browser as jobs side by
// side: the Node tests in one and the Python tests in parts, as the matrix in
// tests.yml lists them and no-browser-tests.cjs picks them. Run as one job they
// took over two hours, past the job's hour, so every run was
// cancelled before it ended. These check that the jobs hold every chosen file
// exactly once, and that by the seconds test-times.json keeps, no job comes
// near its time limit.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..", "..");
const WORKFLOWS: string = path.join(ROOT, ".github", "workflows");
const workflow: string = fs.readFileSync(path.join(WORKFLOWS, "tests.yml"), "utf8");

// what no-browser-tests.cjs prints and how it ends, given its words and its input
function pick(args: string[], input = ""): { status: number | null; out: string; err: string } {
  const got = spawnSync(process.execPath, [path.join(WORKFLOWS, "no-browser-tests.cjs"), ...args], { cwd: ROOT, encoding: "utf8", input });
  return { status: got.status, out: got.stdout, err: got.stderr };
}
function files(args: string[]): string[] {
  const got = pick(args);
  assert.equal(got.status, 0, got.err);
  return got.out.split("\n").filter(Boolean);
}

// each job's test files: one for each entry of the matrix (node, or python and its part), or,
// with no matrix, every Node and every Python test in one job
function jobs(): { name: string; files: string[] }[] {
  const listed = /^ +tests: \[([^\]\n]*)\]$/m.exec(workflow);
  if (!listed) return [{ name: "no-browser", files: [...files(["node"]), ...files(["python"])] }];
  return listed[1].split(",").map((entry) => entry.trim()).map((entry) => ({ name: entry, files: files(entry.split(/\s+/)) }));
}

test("the jobs hold every chosen test file, each once", () => {
  const every = [...files(["node"]), ...files(["python"])].sort();
  const held = jobs().flatMap((job) => job.files).sort();
  assert.ok(every.length > 0);
  assert.deepEqual(held, every);
});

test("by the seconds test-times.json keeps, every job ends well inside its time limit", () => {
  const limit = /^ +timeout-minutes: (\d+)$/m.exec(workflow);
  assert.ok(limit, "the test job has no timeout-minutes");
  const budget = 0.75 * Number(limit[1]) * 60;
  const kept: Record<string, number> = JSON.parse(fs.readFileSync(path.join(WORKFLOWS, "test-times.json"), "utf8"));
  // a file with no seconds kept counts as the average of its kind, as no-browser-tests.cjs counts it
  const kind = (name: string): string => (name.endsWith(".py") ? "python" : "node");
  const usual: Record<string, number> = {};
  for (const which of ["node", "python"]) {
    const known = Object.keys(kept).filter((name) => kind(name) === which);
    usual[which] = known.reduce((sum, name) => sum + kept[name], 0) / Math.max(known.length, 1);
  }
  for (const job of jobs()) {
    const seconds = job.files.reduce((sum, name) => sum + (kept[name] ?? usual[kind(name)]), 0);
    assert.ok(seconds <= budget, `the job ${job.name} would take about ${Math.round(seconds / 60)} minutes of its ` +
      `${limit[1]}: add a Python part to the matrix in tests.yml, or more minutes when one file takes that long`);
  }
});

test("a part that is not one of its count is refused", () => {
  for (const words of [["python", "0/3"], ["python", "4/3"], ["python", "two"], ["browser"]]) {
    const got = pick(words);
    assert.equal(got.status, 2, words.join(" "));
    assert.match(got.err, /^usage: /);
  }
});

test("times reads each file's seconds from a run's log, job by job, and leaves out one a job never finished", () => {
  const log = [
    "no-browser (node)\tNode tests\t\uFEFF2026-12-06T09:13:09.0000000Z ##[group]app/tests/answered-panel.test.cts",
    "no-browser (python 1/3)\tPython tests\t2026-12-06T09:13:10.0000000Z ##[group]tests/test_operator_handoff.py",
    "no-browser (python 2/3)\tPython tests\t2026-12-06T09:13:11.0000000Z ##[group]tests/test_agent_typing.py",
    "no-browser (node)\tNode tests\t2026-12-06T09:13:45.5000000Z ok 1 - a line of a test",
    "no-browser (node)\tNode tests\t2026-12-06T09:13:45.5000000Z ##[endgroup]",
    "no-browser (python 2/3)\tPython tests\t2026-12-06T09:14:12.2000000Z ##[endgroup]",
    "no-browser (python 1/3)\tPython tests\t2026-12-06T10:13:06.1622170Z ##[error]The operation was canceled.",
  ].join("\n");
  const got = pick(["times"], log);
  assert.equal(got.status, 0, got.err);
  assert.deepEqual(JSON.parse(got.out), { "app/tests/answered-panel.test.cts": 36.5, "app/tests/test_agent_typing.py": 61.2 });
});
