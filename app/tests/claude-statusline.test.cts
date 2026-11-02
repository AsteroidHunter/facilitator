// claude-statusline.py: the status line command that keeps Claude Code's two
// plan windows for the limits box. Each run is on a copy of the script in an
// app/ folder of its own, since the script writes into data/ beside that
// folder. The input is what Claude Code sends on stdin, with invented numbers.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, beforeEach, test }: typeof import("node:test") = require("node:test");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { ROOT, PYTHON }: import("./limits-fixture.cts").Api = require("./limits-fixture.cts");

const FUTURE = 4102444800;
const PAST = 1000000000;
const folders: string[] = [];
let dir: string, script: string, out: string;

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-statusline-")));
  folders.push(dir);
  fs.mkdirSync(path.join(dir, "app"));
  fs.mkdirSync(path.join(dir, "data"));
  script = path.join(dir, "app", "claude-statusline.py");
  out = path.join(dir, "data", "claude-limits.json");
  fs.copyFileSync(path.join(ROOT, "claude-statusline.py"), script);
});
after(() => { for (const d of folders) fs.rmSync(d, { recursive: true, force: true }); });

// the input of one Claude Code reply: much more than the limits, all of which stays out of the file
const session: (rate?: Record<string, unknown>) => string = rate => JSON.stringify({
  session_id: "abc-123", transcript_path: "/invented/session.jsonl", cwd: "/invented/project",
  model: { id: "claude-invented", display_name: "Invented" },
  workspace: { current_dir: "/invented/project", project_dir: "/invented/project" },
  version: "9.9.9", cost: { total_cost_usd: 1.25 }, context_window: { used_percentage: 12 },
  ...(rate === undefined ? {} : { rate_limits: rate }),
});
const run = (input: string, ...args: string[]) => {
  const done = spawnSync(PYTHON, [script, ...args], { input, encoding: "utf8", timeout: 20000 });
  assert.equal(done.status, 0, `exit ${done.status}: ${done.stderr}`);
  return done;
};
const stored = () => JSON.parse(fs.readFileSync(out, "utf8"));

test("it writes the two windows and prints nothing", () => {
  const done = run(session({
    five_hour: { used_percentage: 23.5, resets_at: FUTURE },
    seven_day: { used_percentage: 41.2, resets_at: FUTURE + 1 },
  }));
  assert.deepEqual(stored(), {
    five_hour: { used_percentage: 23.5, resets_at: FUTURE },
    seven_day: { used_percentage: 41.2, resets_at: FUTURE + 1 },
  });
  assert.equal(done.stdout, "");
  assert.deepEqual(fs.readdirSync(path.join(dir, "data")).sort(), ["claude-limits.json"], "no temporary file is left");
  assert.deepEqual(fs.readdirSync(path.join(dir, "app")).sort(), ["claude-statusline.py"], "nothing is written beside the script");
});

test("nothing else of the input reaches the file, not even inside a window", () => {
  run(session({
    five_hour: { used_percentage: 5, resets_at: FUTURE, note: "invented", model: "x" },
    seven_day: { used_percentage: 6, resets_at: FUTURE, per_model: { opus: 90 } },
    sonnet_only: { used_percentage: 99, resets_at: FUTURE },
  }));
  const text = fs.readFileSync(out, "utf8");
  assert.deepEqual(Object.keys(JSON.parse(text)), ["five_hour", "seven_day"]);
  for (const w of Object.values<object>(JSON.parse(text))) assert.deepEqual(Object.keys(w), ["used_percentage", "resets_at"]);
  assert.doesNotMatch(text, /invented|abc-123|opus|sonnet|cwd|cost/);
});

test("a window is replaced only when the input has it, and an input without limits changes nothing", () => {
  run(session({ five_hour: { used_percentage: 10, resets_at: FUTURE }, seven_day: { used_percentage: 20, resets_at: FUTURE } }));
  // only the weekly window this time
  const weekly = run(session({ seven_day: { used_percentage: 21, resets_at: FUTURE } }));
  assert.deepEqual(stored(), {
    five_hour: { used_percentage: 10, resets_at: FUTURE }, seven_day: { used_percentage: 21, resets_at: FUTURE } });
  assert.equal(weekly.stdout, "");
  const before = fs.readFileSync(out, "utf8");
  // no limits at all: an API plan, or the first moments of a session
  for (const input of [session(), session({}), session({ five_hour: null }), "", "{not json", "[]", "null", "\u0000ÿ"]) {
    const done = run(input);
    assert.equal(fs.readFileSync(out, "utf8"), before, JSON.stringify(input).slice(0, 40));
    assert.equal(done.stdout, "");
  }
  // a number that is not a number is not a window
  run(session({ five_hour: { used_percentage: true, resets_at: FUTURE }, seven_day: { used_percentage: "9" } }));
  assert.equal(fs.readFileSync(out, "utf8"), before);
});

test("with no limits yet it prints nothing and makes no file", () => {
  const done = run(session());
  assert.equal(done.stdout, "");
  assert.equal(fs.existsSync(out), false);
});

test("a window whose reset time has passed is kept as Claude Code sent it, and nothing is printed", () => {
  const done = run(session({ five_hour: { used_percentage: 80, resets_at: PAST }, seven_day: { used_percentage: 3, resets_at: FUTURE } }));
  assert.equal(done.stdout, "");
  assert.equal(stored().five_hour.used_percentage, 80);
});

test("a status line that was already there keeps working: it gets the input and its output is printed unchanged", () => {
  const input = session({ five_hour: { used_percentage: 30, resets_at: FUTURE } });
  const done = run(input, "cat");
  assert.equal(done.stdout, input, "the input reaches it unchanged, and its output is all that is printed");
  assert.equal(stored().five_hour.used_percentage, 30, "and the limits are kept all the same");
  // one that prints its own line
  const mine = run(input, `${JSON.stringify(PYTHON)} -c "import json, sys; print('on ' + json.load(sys.stdin)['model']['display_name'])"`);
  assert.equal(mine.stdout, "on Invented\n");
  // one that fails, or is not there, prints nothing and stops nothing
  assert.equal(run(input, "exit 3").stdout, "");
  assert.equal(run(input, "no-such-command-here").stdout, "");
});
