// Settings, Default orchestrator: the Harness, Model and Effort picks (orchestratorView and orchestratorPicks in
// card-logic.js), the same on the Mac board and the phone. The functions are card-logic.js's own, run in a vm over a
// stand-in for settingsPick that records each list a pick shows and lets the test make a choice, on the lists the
// board really answers (agent_names.choices, asked of Python), and the pages' own wiring is run in a vm too, over
// small fakes of the store, the board and the elements. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
// what a vm's page code hands back, as this realm's own objects, which deepEqual can compare
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let n = 0; n < 30; n++) await new Promise(resolve => setImmediate(resolve)); };

type Entry = { value: string; name: string; harness?: string };
type Choices = { harnesses: Entry[]; first: string; models: Entry[]; efforts: Record<string, Entry[]> };
type Picks = { harness: string; model: string; effort: string };
type View = Picks & { harnesses: Entry[] | null; models: Entry[] | null; efforts: Entry[] | null };
type Api = { show(choices: Choices | null, kept: Partial<Picks>): void; close(): void };

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} ... ${to} is not in the page`);
  return source.slice(start, end);
}

// what the board answers to GET /agent-models, as Python makes it for these agents
function boardChoices(agents: string[]): Choices {
  const code = "import json, sys; sys.path.insert(0, 'app'); import agent_names; " +
    `print(json.dumps(agent_names.choices(${JSON.stringify(agents)})))`;
  return JSON.parse(execFileSync("python3", ["-B", "-c", code], { cwd: path.resolve(ROOT, ".."), encoding: "utf8" }));
}
const BOTH = boardChoices(["claude", "codex"]);
const CODEX_ONLY = boardChoices(["codex"]);

const BLOCK = between(LOGIC, "// ---- the default orchestrator's harness, model and effort", "// ---- the auto-handoff threshold");

type Pick = { choose(value: string): void; shown: [Entry[] | null, string | null | undefined][]; closed: number };
function stand() {
  const picks: Record<string, Pick> = {};
  const context = vm.createContext({
    settingsPick: (button: { id: string }, opts: { choose(value: string): void }) => {
      const mine: Pick = { choose: opts.choose, shown: [], closed: 0 };
      picks[button.id] = mine;
      return { show: (entries: Entry[] | null, value: string | null | undefined) => mine.shown.push([entries, value]), close: () => { mine.closed++; } };
    },
  });
  vm.runInContext(BLOCK + "\nglobalThis.view = orchestratorView; globalThis.make = orchestratorPicks;", context);
  const view = (choices: Choices | null, saved: Picks): View => (context as { view(c: Choices | null, s: Picks): View }).view(choices, saved);
  const make = (save: (picks: Picks) => void): Api =>
    (context as { make(b: object, o: object): Api }).make({ harness: { id: "harness" }, model: { id: "model" }, effort: { id: "effort" } }, { save });
  return { picks, view, make };
}
const names = (list: Entry[] | null) => (list || []).map(e => e.name);
const values = (list: Entry[] | null) => (list || []).map(e => e.value);
const LEVELS = ["Default", "Low", "Medium", "High", "Extra high", "Max"];

test("the board's lists are what the picks show: Default first in each, the model list of the harness shown, the effort list of the model", () => {
  const { view } = stand();
  const none = view(BOTH, { harness: "", model: "", effort: "" });
  assert.deepEqual(names(none.harnesses), ["Default", "Claude Code", "Codex"]);
  assert.deepEqual([none.harness, none.model, none.effort], ["", "", ""]);
  // Default is the first harness, Claude Code: its models, and the efforts of its default model
  assert.deepEqual(names(none.models), ["Default", ...BOTH.models.filter(m => m.harness === "claude").map(m => m.name)]);
  assert.ok(names(none.models).includes("Opus 5.5") && names(none.models).includes("Haiku 5.5") && !names(none.models).some(n => n.startsWith("GPT")));
  assert.deepEqual(names(none.efforts), LEVELS);
  const codex = view(BOTH, { harness: "codex", model: "", effort: "" });
  assert.deepEqual(names(codex.models), ["Default", "GPT-6 Astra", "GPT-6.1 Sol", "GPT-6.1 Terra", "GPT-6 Luna"]);
  assert.deepEqual(names(codex.efforts), LEVELS.slice(0, -1), "Max is Codex's own for GPT-6 Luna alone");
  const luna = view(BOTH, { harness: "codex", model: "gpt-6-luna", effort: "max" });
  assert.deepEqual([luna.model, luna.effort, names(luna.efforts)], ["gpt-6-luna", "max", LEVELS]);
});

test("Codex alone: Default is Codex and its models are listed under Default", () => {
  const { view } = stand();
  const shown = view(CODEX_ONLY, { harness: "", model: "gpt-6.1-sol", effort: "high" });
  assert.deepEqual(names(shown.harnesses), ["Default", "Codex"]);
  assert.deepEqual([shown.harness, shown.model, shown.effort], ["", "gpt-6.1-sol", "high"], "Default is Codex, so no harness is shown but Default");
  assert.equal(names(shown.models)[0], "Default");
});

test("a model saved before the harness was keeps its own harness shown, and one of Default's harness leaves Default shown", () => {
  const { view } = stand();
  const old = view(BOTH, { harness: "", model: "gpt-6.1-sol", effort: "" });
  assert.deepEqual([old.harness, old.model], ["codex", "gpt-6.1-sol"]);
  const claude = view(BOTH, { harness: "", model: "claude-opus-5-5", effort: "" });
  assert.deepEqual([claude.harness, claude.model], ["", "claude-opus-5-5"]);
});

test("a saved pick the lists do not hold is shown as Default: a model of the other harness, a level the model does not accept, a harness not chosen at setup", () => {
  const { view } = stand();
  assert.deepEqual([view(BOTH, { harness: "claude", model: "gpt-6.1-sol", effort: "" }).harness,
                    view(BOTH, { harness: "claude", model: "gpt-6.1-sol", effort: "" }).model], ["claude", ""]);
  assert.equal(view(BOTH, { harness: "codex", model: "", effort: "max" }).effort, "", "Max is not a level of GPT-6 Astra");
  assert.equal(view(BOTH, { harness: "codex", model: "gpt-6-luna", effort: "max" }).effort, "max");
  assert.equal(view(CODEX_ONLY, { harness: "claude", model: "", effort: "" }).harness, "");
  assert.equal(view(BOTH, { harness: "", model: "", effort: "ultra" }).effort, "");
  assert.equal(view(BOTH, { harness: "bard", model: "made-up", effort: "x" }).harness, "");
});

test("before the board's lists have come, nothing is listed and Default is shown", () => {
  const { view } = stand();
  const nothing = view(null, { harness: "codex", model: "gpt-6.1-sol", effort: "low" });
  assert.deepEqual([nothing.harnesses, nothing.models, nothing.efforts, nothing.harness, nothing.model, nothing.effort], [null, null, null, "", "", ""]);
});

test("each pick shows its list and value, and the three are shown again as one", () => {
  const { picks, make } = stand();
  const api = make(() => {});
  api.show(BOTH, { harness: "codex", model: "gpt-6.1-sol", effort: "low" });
  assert.deepEqual(names(picks.harness.shown.at(-1)![0]), ["Default", "Claude Code", "Codex"]);
  assert.equal(picks.harness.shown.at(-1)![1], "codex");
  assert.equal(picks.model.shown.at(-1)![1], "gpt-6.1-sol");
  assert.equal(picks.effort.shown.at(-1)![1], "low");
  api.show(null, {});          // a reading of the settings alone keeps the lists it had
  assert.deepEqual([picks.harness.shown.at(-1)![1], picks.model.shown.at(-1)![1], picks.effort.shown.at(-1)![1]], ["", "", ""]);
  assert.deepEqual(names(picks.model.shown.at(-1)![0]), ["Default", ...names(BOTH.models).filter(n => /^(Fable|Opus|Sonnet|Haiku)/.test(n))]);
  api.close();
  assert.deepEqual([picks.harness.closed, picks.model.closed, picks.effort.closed], [1, 1, 1]);
});

test("changing the harness resets a model and an effort the new harness cannot run to Default, and saves the three together", () => {
  const { picks, make } = stand();
  const saved: Picks[] = [];
  const api = make(p => saved.push(plain(p)));
  api.show(BOTH, { harness: "claude", model: "claude-sonnet-5-5", effort: "max" });
  picks.harness.choose("codex");
  assert.deepEqual(saved.at(-1), { harness: "codex", model: "", effort: "" });
  assert.deepEqual([picks.harness.shown.at(-1)![1], picks.model.shown.at(-1)![1], picks.effort.shown.at(-1)![1]], ["codex", "", ""]);
  // an effort the new harness's default model still accepts stays
  api.show(BOTH, { harness: "claude", model: "claude-sonnet-5-5", effort: "high" });
  picks.harness.choose("codex");
  assert.deepEqual(saved.at(-1), { harness: "codex", model: "", effort: "high" });
  // and back to Default, which is Claude Code: the Codex model is gone, the effort stays
  picks.harness.choose("");
  assert.deepEqual(saved.at(-1), { harness: "", model: "", effort: "high" });
});

test("a harness of Default chosen while a model saved before the harness shows Codex goes to Default with the model, not back to Codex", () => {
  const { picks, make } = stand();
  const saved: Picks[] = [];
  const api = make(p => saved.push(plain(p)));
  api.show(BOTH, { harness: "", model: "gpt-6.1-sol", effort: "low" });
  assert.equal(picks.harness.shown.at(-1)![1], "codex");
  picks.harness.choose("");
  assert.deepEqual(saved.at(-1), { harness: "", model: "", effort: "low" });
  assert.equal(picks.harness.shown.at(-1)![1], "");
});

test("a model chosen keeps the harness shown, saved as the choice of it, and takes an effort it does not accept back to Default", () => {
  const { picks, make } = stand();
  const saved: Picks[] = [];
  const api = make(p => saved.push(plain(p)));
  // a model saved before the harness was: choosing another of its harness's models saves the harness too, so
  // Default for the model after it cannot send the project to Claude Code
  api.show(BOTH, { harness: "", model: "gpt-6.1-sol", effort: "low" });
  picks.model.choose("gpt-6-luna");
  assert.deepEqual(saved.at(-1), { harness: "codex", model: "gpt-6-luna", effort: "low" });
  api.show(BOTH, { harness: "codex", model: "gpt-6-luna", effort: "max" });
  picks.model.choose("gpt-6.1-sol");
  assert.deepEqual(saved.at(-1), { harness: "codex", model: "gpt-6.1-sol", effort: "" }, "GPT-6.1 Sol has no Max");
  picks.model.choose("");
  assert.deepEqual(saved.at(-1), { harness: "codex", model: "", effort: "" });
});

test("an effort chosen is saved with the harness and model shown", () => {
  const { picks, make } = stand();
  const saved: Picks[] = [];
  const api = make(p => saved.push(plain(p)));
  api.show(BOTH, {});
  picks.effort.choose("medium");
  assert.deepEqual(saved.at(-1), { harness: "", model: "", effort: "medium" });
  picks.effort.choose("");
  assert.deepEqual(saved.at(-1), { harness: "", model: "", effort: "" });
  assert.equal(picks.effort.shown.at(-1)![1], "");
});

// ---- the pages' wiring -----------------------------------------------------------------
test("the Mac page saves the three picks to the board's settings together, and shows what the board's settings say when they change", () => {
  const store = new Map<string, string>([["agentmodel", "gpt-6.1-sol"], ["agenteffort", "low"]]);
  const changed: ((keys: string[]) => void)[] = [];
  const made: { buttons: Record<string, { id: string }>; save: (picks: Picks) => void; shown: [Choices | null, Partial<Picks>][] }[] = [];
  const context = vm.createContext({
    document: { getElementById: (id: string) => ({ id }) },
    settingsStore: { getItem: (k: string) => store.has(k) ? store.get(k) : null, setItem: (k: string, v: string) => store.set(k, String(v)),
                     removeItem: (k: string) => store.delete(k), onChange: (fn: (keys: string[]) => void) => changed.push(fn) },
    fetch: async () => ({ ok: true, json: async () => BOTH }),
    orchestratorPicks: (buttons: Record<string, { id: string }>, opts: { save: (picks: Picks) => void }) => {
      const entry = { buttons, save: opts.save, shown: [] as [Choices | null, Partial<Picks>][] };
      made.push(entry);
      return { show: (choices: Choices | null, kept: Partial<Picks>) => entry.shown.push([choices, plain(kept)]), close() {} };
    },
  });
  const code = between(MAC, "  // Default orchestrator, Harness, Model and Effort:", "  // Default orchestrator, Auto-handoff:");
  vm.runInContext("(function(){" + code + "\n globalThis.readModels = readModels; globalThis.showOrchestrator = showOrchestrator; })()", context);
  const mac = made[0];
  assert.deepEqual(Object.fromEntries(Object.entries(mac.buttons).map(([k, v]) => [k, v.id])), { harness: "setharness", model: "setmodel", effort: "seteffort" });
  mac.save({ harness: "codex", model: "gpt-6-luna", effort: "max" });
  assert.deepEqual([store.get("agentharness"), store.get("agentmodel"), store.get("agenteffort")], ["codex", "gpt-6-luna", "max"]);
  mac.save({ harness: "", model: "", effort: "" });
  assert.deepEqual([store.has("agentharness"), store.has("agentmodel"), store.has("agenteffort")], [false, false, false], "Default is kept as a value");
  store.set("agentharness", "codex");
  for (const fn of changed) fn(["agentharness"]);     // the phone, or another window, saved another
  assert.deepEqual(mac.shown.at(-1)![1], { harness: "codex", model: "", effort: "" });
  const before = mac.shown.length;
  for (const fn of changed) fn(["autohandoff"]);
  assert.equal(mac.shown.length, before, "a setting that is none of the three is shown");
});

test("the Mac page reads the lists when it opens and shows them with what the board keeps; closing Settings puts the lists away", () => {
  const board = readFileSync(path.join(ROOT, "ts", "pages", "board", "5-board.ts"), "utf8");
  assert.match(board, /showOrchestrator\(\);\s*readModels\(\);/);
  assert.match(board, /signIns\.close\(\);\s*orchestrator\.close\(\);/);
  assert.ok(MAC.includes('fetch("/agent-models")'));
  assert.ok(!MAC.includes("showModel("), "the old model row's code is left");
});

test("the phone posts the three picks to the board's settings in one write, reads the lists and the settings when its section opens, and a refused write goes back", async () => {
  const board: { values: Record<string, string>; calls: [string, string, unknown][]; refuse: boolean } = { values: { agentmodel: "claude-haiku-5-5" }, calls: [], refuse: false };
  const made: { save: (picks: Picks) => void; shown: [Choices | null, Partial<Picks>][] }[] = [];
  const item: { events: Record<string, () => void>; addEventListener(type: string, fn: () => void): void } =
    { events: {}, addEventListener(type, fn) { this.events[type] = fn; } };
  const context = vm.createContext({
    document: { getElementById: (id: string) => ({ id }),
                querySelector: (sel: string) => (sel === '#setpage .sp-item[data-section="agents"]' ? item : null) },
    orchestratorPicks: (buttons: object, opts: { save: (picks: Picks) => void }) => {
      const entry = { save: opts.save, shown: [] as [Choices | null, Partial<Picks>][] };
      made.push(entry);
      return { show: (choices: Choices | null, kept: Partial<Picks>) => entry.shown.push([choices, plain(kept)]), close() {} };
    },
    fetch: async (url: string, init: { method?: string; body?: string } = {}) => {
      board.calls.push([url, init.method || "GET", init.body ? JSON.parse(init.body) : null]);
      if (url === "/agent-models") return { ok: true, json: async () => BOTH };
      if (init.method === "POST") {
        if (board.refuse) return { ok: false, status: 500 };
        for (const [k, v] of Object.entries(JSON.parse(init.body!) as Record<string, string | null>)) {
          if (v === null) delete board.values[k]; else board.values[k] = v;
        }
      }
      return { ok: true, json: async () => ({ rev: 1, values: { ...board.values } }) };
    },
  });
  vm.runInContext(between(PHONE, "// Default orchestrator, Harness, Model and Effort:", "// Default orchestrator, the rows saying whether"), context);
  await settle();
  const phone = made[0];
  assert.deepEqual(board.calls.map(c => c[0]).sort(), ["/agent-models", "/settings"]);
  assert.deepEqual(phone.shown.at(-1), [BOTH, { harness: "", model: "claude-haiku-5-5", effort: "" }]);
  phone.save({ harness: "codex", model: "gpt-6-luna", effort: "max" });
  await settle();
  assert.deepEqual(board.calls.at(-1), ["/settings", "POST", { agentharness: "codex", agentmodel: "gpt-6-luna", agenteffort: "max" }]);
  assert.deepEqual(phone.shown.at(-1)![1], { harness: "codex", model: "gpt-6-luna", effort: "max" });
  phone.save({ harness: "", model: "", effort: "" });
  await settle();
  assert.deepEqual(board.calls.at(-1), ["/settings", "POST", { agentharness: null, agentmodel: null, agenteffort: null }]);
  assert.deepEqual(Object.keys(board.values), []);
  // saved on the Mac meanwhile: shown when the section opens
  board.values = { agentharness: "codex", agenteffort: "low" };
  item.events.click();
  await settle();
  assert.deepEqual(phone.shown.at(-1)![1], { harness: "codex", model: "", effort: "low" });
  // a write the board does not take goes back to what it keeps
  board.refuse = true;
  phone.save({ harness: "claude", model: "", effort: "" });
  await settle();
  assert.deepEqual(phone.shown.at(-1), [BOTH, { harness: "codex", model: "", effort: "low" }]);
});
