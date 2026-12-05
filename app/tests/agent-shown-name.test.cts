// The name a person sees for an agent: the page code's shownName (card-logic.js) against
// the board's agent_names.shown_name (app/agent_names.py), on the same cases
// (fixtures/shown-names.json), with no browser. claude-opus-5-5-xhigh-irm-19-1, the real
// name the board stores and the agents use, is shown opus-19-1; a worker's path is shown part
// by part; a name in an older form is shown short too (opus-irm-19-3 is opus-19-3, opus-irm15.2
// is opus-15-2); a class and any other name are shown as stored. The Python side runs the same file (test_agent_code_names.py),
// and here the Python rule itself is asked each case too, so a case changed on one side
// only fails on the other. agentShown prefers the shown name the server sent beside the
// real one, and makes it from the real one for a board that sent none.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const noop = () => {};
const sandbox: Record<string, any> = {
  document: { createElement: () => ({}), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: {} },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox);
const { shownName, agentShown } = sandbox;

const cases: { real: string; shown: string; why: string }[] =
  JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "shown-names.json"), "utf8")).cases;

test("the page's shownName gives each case's shown name", () => {
  assert.ok(cases.length > 30, "the cases were read");
  for (const c of cases) assert.equal(shownName(c.real), c.shown, c.why + ": " + JSON.stringify(c.real));
});

test("the board's shown_name gives the same name for each case", () => {
  const script = "import json, sys\nsys.path.insert(0, sys.argv[1])\nimport agent_names\n" +
    "print(json.dumps([agent_names.shown_name(r) for r in json.loads(sys.stdin.read())]))";
  const out = execFileSync(PYTHON, ["-I", "-c", script, ROOT], { input: JSON.stringify(cases.map(c => c.real)), encoding: "utf8" });
  const shown: string[] = JSON.parse(out);
  assert.equal(shown.length, cases.length);
  cases.forEach((c, i) => assert.equal(shown[i], shownName(c.real), c.why + ": " + JSON.stringify(c.real)));
});

test("what is no string is shown as nothing", () => {
  for (const name of [null, undefined, 5, true, ["opus-irm-19-1"], {}]) assert.equal(shownName(name), "", String(name));
});

test("a shown name that is shown again is the same", () => {
  for (const c of cases) assert.equal(shownName(c.shown), c.shown, c.why);
});

test("agentShown takes the shown name the server sent, else makes it from the real one", () => {
  assert.equal(agentShown("opus-19-1", "claude-opus-5-5-xhigh-irm-19-1"), "opus-19-1");
  // what the server sent is what shows, whatever the real name is
  assert.equal(agentShown("shown by the board", "claude-opus-5-5-xhigh-irm-19-1"), "shown by the board");
  assert.equal(agentShown("", ""), "");
  // a board from before the shown field sends none
  assert.equal(agentShown(undefined, "claude-opus-5-5-xhigh-irm-19-1"), "opus-19-1");
  assert.equal(agentShown(undefined, "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-3"), "opus-19-1/sonnet-19-3");
  // and an older form is made short too
  assert.equal(agentShown(undefined, "opus-irm15.2"), "opus-15-2");
  assert.equal(agentShown(undefined, "opus-irm-19-3"), "opus-19-3");
  assert.equal(agentShown(undefined, "opus-irm-19-3/sonnet-irm-19-4"), "opus-19-3/sonnet-19-4");
  assert.equal(agentShown(undefined, undefined), "");
});
