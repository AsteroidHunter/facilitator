// The Auto-handoff row: a field in the Default orchestrator section of the Mac's settings page and of
// the phone's settings drawer, under Effort, for how full a conversation's context window
// is, in percent, when the operator hands it off to a new conversation. It takes a whole
// number from 10 to 80, and it is the board's autohandoff setting: the number's digits,
// absent for the default, 33 (agent_names.py holds the same range, for the board and the
// operator). The rows are read from each page's #setsrc; handoffField is card-logic.js's
// own, run in a vm over a fake input that records what each event's default was let do;
// and each page's own wiring is run in a vm with the store, the board and the elements
// replaced by small fakes. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { isSetting }: BoardSettingsModule = require("../board-settings.js");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const settle = async () => { for (let n = 0; n < 20; n++) await new Promise(resolve => setImmediate(resolve)); };

type Save = (value: string | null) => void;
type Field = { show(value: string | null | undefined): void };
type MacElement = { id: string; checked: boolean; events: Record<string, () => void>; closest(): object;
                    setAttribute(): void; addEventListener(type: string, fn: () => void): void };

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} ... ${to} is not in the page`);
  return source.slice(start, end);
}

function agents(setsrc: string) {
  const found = [...setsrc.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)];
  const at = found.findIndex(m => m[1] === "agents");
  assert.ok(at >= 0, "no Default orchestrator section");
  return { label: found[at][2], html: setsrc.slice(found[at].index, at + 1 < found.length ? found[at + 1].index : undefined) };
}

const VIEWS = {
  mac: () => between(MAC, '<div id="setsrc"', '<div id="appframe"'),
  phone: () => between(PHONE, '<div id="setsrc">', '<div id="setfoot">'),
};

for (const [name, setsrc] of Object.entries(VIEWS)) {
  test(`the ${name} settings hold the Auto-handoff field in Default orchestrator, under Effort, with a % and no other words`, () => {
    const section = agents(setsrc());
    assert.equal(section.label, "Default orchestrator");
    // the agents' sign-in rows (agentSignInRows, settings-sign-in-rows.test.cts; Gemini's is the third, hidden: test_gemini_hidden.py),
    // then Harness, Model, Effort and Auto-handoff
    assert.equal([...section.html.matchAll(/class="setrow/g)].length, 7, "Default orchestrator holds a row more or less than the three agents', Harness, Model, Effort and Auto-handoff");
    assert.equal([...section.html.matchAll(/class="setrow agentrow"/g)].length, 3);
    assert.match(section.html, /<div class="setrow">\s*<label class="setlabel" for="sethandoff"><span>Auto-handoff<\/span><\/label>\s*<span class="setnum"><input type="text" id="sethandoff" class="setfield" inputmode="numeric" enterkeyhint="done" maxlength="2" autocomplete="off" spellcheck="false"><span class="setnumunit" aria-hidden="true">%<\/span><\/span>\s*<\/div>/,
      "the row is not a number field with its name and a % after it");
    assert.ok(section.html.indexOf('id="seteffort"') < section.html.indexOf('id="sethandoff"'), "the row is not under Effort");
    assert.ok(section.html.indexOf('id="setagent-codex"') < section.html.indexOf('id="setharness"'), "the agents' rows are not above Harness");
    assert.doesNotMatch(section.html, /sethandofflabel|sethandoffname|setpick" aria-labelledby="sethandoff/, "the list's markup is left");
    // the agents' rows hold their words in card-logic.js, and no help paragraph
    assert.doesNotMatch(section.html, /sethelp|#432BFF|—|…/i);
  });
}

test("the phone's field types at 16px, so iOS does not zoom the page in on it", () => {
  assert.match(PHONE, /#sethandoff, #sethandoff \+ \.setnumunit\{font-size:16px\}/);
});

test("the setting is one of the board's settings, kept and refused to agents as the agent model is", () => {
  assert.equal(isSetting("autohandoff"), true);
  const server = readFileSync(path.join(ROOT, "server.py"), "utf8");
  assert.match(between(server, "SETTINGS_KEY = re.compile(", "SPOTIFY_FIELDS"), /\|autohandoff\|/);
  assert.match(server, /HANDOFF_SETTING = "autohandoff"/);
  assert.match(server, /if q\.agent and HANDOFF_SETTING in changes:/);
});

test("the range is agent_names.py's, 10 to 80 with the default, 33, and the list of choices is gone", () => {
  const names = readFileSync(path.join(ROOT, "agent_names.py"), "utf8");
  assert.match(names, /HANDOFF_DEFAULT = 33\nHANDOFF_LOWEST = 10\nHANDOFF_HIGHEST = 80\n/);
  assert.match(LOGIC, /const HANDOFF_DEFAULT = "33";\nconst HANDOFF_LOWEST = 10;\nconst HANDOFF_HIGHEST = 80;\n/);
  assert.doesNotMatch(names, /HANDOFF_CHOICES/);
  assert.doesNotMatch(LOGIC, /HANDOFF_PERCENTS|handoffPick|% of context/);
  for (const page of [MAC, PHONE]) assert.doesNotMatch(page, /handoffPick|% of context/);
});

// ---- handoffField, card-logic.js's own, over a fake input ----------------------------
type Happened = { prevented: boolean; stopped: boolean };
type FakeEvent = Happened & { preventDefault(): void; stopPropagation(): void } & Record<string, unknown>;
type FakeInput = {
  value: string; selectionStart: number | null; selectionEnd: number | null; maxLength: number;
  events: Record<string, (e: FakeEvent) => void>;
  addEventListener(type: string, fn: (e: FakeEvent) => void): void;
  setSelectionRange(from: number, to: number): void;
};

function field() {
  const sandbox: Record<string, unknown> = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement: () => ({}), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: unknown) => String(text || "") },
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: { boxes: [] }, selectedId: null, activeProject: "lane", lastSel: {},
    select() {}, deselect() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  const input: FakeInput = {
    value: "", selectionStart: 0, selectionEnd: 0, maxLength: 2, events: {},
    addEventListener(type, fn) { this.events[type] = fn; },
    setSelectionRange(from, to) { this.selectionStart = from; this.selectionEnd = to; },
  };
  const saved: (string | null)[] = [];
  const row = (sandbox.handoffField as (input: unknown, opts: { save: Save }) => Field)(input, { save: value => saved.push(value) });
  const fire = (type: string, fields: Record<string, unknown> = {}): Happened => {
    const e: FakeEvent = { prevented: false, stopped: false, cancelable: true, isComposing: false, keyCode: 0, repeat: false, ...fields,
                           preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    input.events[type](e);
    return { prevented: e.prevented, stopped: e.stopped };
  };
  // a key typed as a browser types it: the key goes down, then the text goes in unless
  // the field's beforeinput refused it, and the input event follows
  const type = (text: string) => {
    for (const ch of text) {
      fire("keydown", { key: ch });
      if (fire("beforeinput", { inputType: "insertText", data: ch }).prevented) continue;
      if (input.value.length >= input.maxLength) continue;
      input.value += ch;
      input.selectionStart = input.selectionEnd = input.value.length;
      fire("input");
    }
  };
  // a paste of text over the whole field, or at its end
  const paste = (text: string, over = true) => {
    if (over) { input.selectionStart = 0; input.selectionEnd = input.value.length; }
    const refused = fire("paste", { clipboardData: { getData: (kind: string) => (kind === "text/plain" ? text : "") } }).prevented;
    if (!refused) {
      input.value = input.value.slice(0, input.selectionStart!) + text + input.value.slice(input.selectionEnd!);
      fire("input");
    }
    return !refused;
  };
  const clear = () => { input.value = ""; input.selectionStart = input.selectionEnd = 0; fire("input"); };
  const key = (name: string, fields: Record<string, unknown> = {}) => fire("keydown", { key: name, ...fields });
  return { row, input, saved, fire, type, paste, clear, key, enter: () => key("Enter"), blur: () => fire("blur") };
}

test("the field shows the saved number, the default for none and for anything outside 10 to 80", () => {
  const f = field();
  const shown = (value: string | null | undefined) => { f.row.show(value); return f.input.value; };
  assert.equal(shown(null), "33");
  assert.equal(shown(undefined), "33");
  assert.equal(shown("55"), "55");
  assert.equal(shown("10"), "10");
  assert.equal(shown("80"), "80");
  assert.equal(shown("45"), "45", "a value the old list saved shows as it was");
  // a value saved under the old range, 1 to 99, outside the new one shows the default
  for (const wrong of ["1", "7", "07", "9", "81", "85", "90", "99", "0", "100", "150", "", "abc", "5.5", "-5", " 50"]) {
    assert.equal(shown(wrong), "33", `${JSON.stringify(wrong)} is not the default`);
  }
  assert.deepEqual(f.saved, [], "showing a value saved one");
});

test("only digits go in: a letter, a dot, a minus or anything else typed does nothing", () => {
  const f = field();
  f.row.show(null);
  f.clear();
  for (const ch of ["a", "Z", ".", ",", "-", "+", "e", "E", " ", "%", "٣", "½"]) {
    assert.equal(f.fire("beforeinput", { inputType: "insertText", data: ch }).prevented, true, `${ch} was let in`);
  }
  f.type("5a.-x5");
  assert.equal(f.input.value, "55");
  // a deletion has no text and goes ahead
  assert.equal(f.fire("beforeinput", { inputType: "deleteContentBackward", data: null }).prevented, false);
  assert.equal(f.fire("beforeinput", { inputType: "insertText", data: "7" }).prevented, false);
});

test("a paste holding anything but digits, or more than two digits, is refused", () => {
  const f = field();
  f.row.show("40");
  for (const wrong of ["5a", "5.5", "-5", " 55", "55 ", "5%", "abc", "", "123"]) {
    assert.equal(f.paste(wrong), false, `${JSON.stringify(wrong)} was pasted`);
    assert.equal(f.input.value, "40");
  }
  assert.equal(f.paste("55"), true);
  assert.equal(f.input.value, "55");
  f.clear();
  f.type("5");
  assert.equal(f.paste("9", false), true);
  assert.equal(f.input.value, "59");
  assert.equal(f.paste("1", false), false, "a paste past the second digit was let in");
  // text that got past the keys some other way (a drop, a word the keyboard finished) goes back out
  f.input.value = "5x";
  f.fire("input");
  assert.equal(f.input.value, "59");
});

test("Enter, Tab and a press elsewhere save a number from 10 to 80 as its digits, and 33 as none", () => {
  const f = field();
  f.row.show(null);
  f.clear(); f.type("55"); f.enter();
  assert.deepEqual(f.saved, ["55"]);
  assert.equal(f.input.value, "55");
  f.clear(); f.type("40"); f.blur();         // Tab, or a press anywhere else
  assert.deepEqual(f.saved, ["55", "40"]);
  f.clear(); f.type("33"); f.enter();
  assert.deepEqual(f.saved, ["55", "40", null], "the default is not saved as none");
  f.clear(); f.type("10"); f.enter();
  assert.equal(f.input.value, "10");
  f.clear(); f.type("80"); f.blur();
  assert.equal(f.input.value, "80");
  assert.deepEqual(f.saved, ["55", "40", null, "10", "80"]);
  // the same number again saves nothing
  f.enter(); f.blur();
  f.clear(); f.type("80"); f.enter();
  assert.equal(f.saved.length, 5);
  // Enter is the field's own
  assert.deepEqual(f.enter(), { prevented: true, stopped: true });
});

test("an empty field, 0, or a number out of the range is not saved and the saved number comes back", () => {
  const f = field();
  f.row.show("40");
  f.clear(); f.enter();
  assert.equal(f.input.value, "40");
  f.clear(); f.type("0"); f.blur();
  assert.equal(f.input.value, "40");
  f.clear(); f.type("00"); f.enter();
  assert.equal(f.input.value, "40");
  f.input.value = "100"; f.enter();         // more digits than the field takes
  assert.equal(f.input.value, "40");
  // just outside each end, and the old range's ends
  for (const wrong of ["9", "81", "1", "99", "07"]) {
    f.clear(); f.type(wrong); f.enter();
    assert.equal(f.input.value, "40", `${wrong} was kept on Enter`);
    f.clear(); f.type(wrong); f.blur();
    assert.equal(f.input.value, "40", `${wrong} was kept on Tab`);
  }
  assert.deepEqual(f.saved, []);
});

test("Up adds one and Down takes one, changing only the number shown, within 10 to 80", () => {
  const f = field();
  f.row.show("55");
  assert.deepEqual(f.key("ArrowUp"), { prevented: true, stopped: true }, "the arrow moves the caret, a card or a section");
  assert.equal(f.input.value, "56");
  f.key("ArrowDown"); f.key("ArrowDown");
  assert.equal(f.input.value, "54");
  assert.deepEqual(f.saved, [], "an arrow saved the number");
  assert.equal(f.input.selectionStart, 2);
  f.enter();
  assert.deepEqual(f.saved, ["54"]);
  // from what is typed, and from the saved number when nothing is
  f.clear(); f.type("28"); f.key("ArrowUp");
  assert.equal(f.input.value, "29");
  f.clear(); f.key("ArrowDown");
  assert.equal(f.input.value, "53");
  // from a number typed outside the range, to the range's nearer end
  f.clear(); f.type("0"); f.key("ArrowUp");
  assert.equal(f.input.value, "10");
  f.clear(); f.type("5"); f.key("ArrowDown");
  assert.equal(f.input.value, "10");
  f.clear(); f.type("95"); f.key("ArrowDown");
  assert.equal(f.input.value, "80");
  f.blur();
  assert.deepEqual(f.saved, ["54", "80"]);
});

test("a held arrow keeps going at the key's repeat and stops at each end of the range", () => {
  const f = field();
  f.row.show("70");
  f.key("ArrowUp");
  for (let n = 0; n < 5; n++) f.key("ArrowUp", { repeat: true });
  assert.equal(f.input.value, "76");
  for (let n = 0; n < 10; n++) f.key("ArrowUp", { repeat: true });
  assert.equal(f.input.value, "80", "Up went past 80");
  f.key("ArrowUp");
  assert.equal(f.input.value, "80");
  f.clear(); f.type("15");
  f.key("ArrowDown");
  for (let n = 0; n < 10; n++) f.key("ArrowDown", { repeat: true });
  assert.equal(f.input.value, "10", "Down went under 10");
  f.key("ArrowDown");
  assert.equal(f.input.value, "10");
  f.blur();
  assert.deepEqual(f.saved, ["10"]);
  // a key the keyboard is still composing is left to it
  f.key("ArrowUp", { isComposing: true });
  assert.equal(f.input.value, "10");
});

test("a number read off the board while one is being typed waits for it to be saved or put back", () => {
  const f = field();
  f.row.show("40");
  f.clear(); f.type("3");
  f.row.show("70");                         // another window, or the phone, saved another
  assert.equal(f.input.value, "3", "the board's number went over what is being typed");
  f.clear(); f.blur();
  assert.equal(f.input.value, "70", "the board's number did not come back");
  f.key("ArrowUp");
  f.row.show("20");
  assert.equal(f.input.value, "71");
  f.enter();
  assert.deepEqual(f.saved, ["71"]);
  f.row.show("20");
  assert.equal(f.input.value, "20");
});

// ---- the Mac page's wiring --------------------------------------------------------
function macPage(stored: Record<string, string> = {}) {
  const store = new Map(Object.entries(stored));
  const changed: ((keys: string[]) => void)[] = [];
  const row: { save: Save | null; shown: (string | null | undefined)[]; input: unknown } = { save: null, shown: [], input: null };
  const elements = new Map<string, MacElement>();
  const element = (id: string): MacElement => {
    if (!elements.has(id)) {
      const made: MacElement = { id, checked: false, events: {}, closest: () => ({}), setAttribute() {},
                                 addEventListener(type, fn) { made.events[type] = fn; } };
      elements.set(id, made);
    }
    return elements.get(id)!;
  };
  let hooks: { onOpen(): void; onClose(): void } | null = null;
  const context = vm.createContext({
    document: { getElementById: element, body: { classList: { add() {}, remove() {} } } },
    settingsStore: { getItem: (k: string) => store.has(k) ? store.get(k) : null, setItem: (k: string, v: string) => store.set(k, String(v)),
                     removeItem: (k: string) => store.delete(k), onChange: (fn: (keys: string[]) => void) => changed.push(fn) },
    window: { addEventListener() {} },   // the page listens for the app's login and focus events
    agentSignInRows: () => ({ read() {}, close() {}, lines: () => [], begin() {}, press() {}, stop() {}, isOpen: () => false }),
    // the Updates row and the Open at Login row of General (updateCheckRow, loginRow), tested in update-check-row.test.cts and general-section.test.cts
    updateCheckRow: () => ({ reset() {}, running: () => false }), loginRow: () => ({ read() {} }),
    // the phone's setup items of the bar and General (phoneSetupItems), tested in phone-setup-button.test.cts
    phoneSetupItems: () => ({ shown: () => false, asking: () => false }),
    settingsOverlay: (host: unknown, source: unknown, opts: { onOpen(): void; onClose(): void }) => { hooks = opts; return { open: () => opts.onOpen(), page: { shows: () => false, focus() {} } }; },
    ComposeFormat: { enabled: () => false, setEnabled() {}, onChange() {}, preload() {} },
    waitNewestFirst: () => false, lastState: null, renderCarousel() {},
    fetch: async () => ({ ok: false }),
    feedbackBox: () => ({ setReady() {} }),
    feedbackOverlay: () => ({ open() {}, close() {}, seat() {} }),
    settingsPick: () => ({ show() {}, close() {} }),
    orchestratorPicks: () => ({ show() {}, close() {} }),     // the harness, model and effort picks, tested in orchestrator-picks.test.cts
    approvedAddressesField: () => ({ show() {} }),     // tested in approved-addresses.test.cts
    handoffField: (input: unknown, opts: { save: Save }) => {
      row.input = input;
      row.save = opts.save;
      return { show: (value: string | null | undefined) => row.shown.push(value) };
    },
    controlShiftEnter: () => false, bareControlEnter: () => false,
    SENT_CURSES: { on: false, switch: null }, sentCursesRead() {},
  });
  vm.runInContext(between(MAC, "// ---- settings ----", "function buildHandles()"), context);
  return { store, row, changed, open() { element("setbtn").events.click(); }, close() { hooks!.onClose(); } };
}

test("on the Mac page the field shows the board's setting, and a number saved is kept with the board's settings", () => {
  const page = macPage();
  assert.equal((page.row.input as { id: string }).id, "sethandoff");
  assert.deepEqual(page.row.shown, [null], "the field did not show the board's setting as the page started");
  page.row.save!("55");
  assert.equal(page.store.get("autohandoff"), "55");
  page.row.save!(null);
  assert.equal(page.store.has("autohandoff"), false, "the default is kept as a value");

  const kept = macPage({ autohandoff: "80" });
  assert.deepEqual(kept.row.shown, ["80"]);
  kept.store.set("autohandoff", "45");        // another window, or the phone, saved another
  kept.open();
  assert.equal(kept.row.shown.at(-1), "45", "opening Settings does not show the board's number");
  kept.store.set("autohandoff", "70");
  for (const fn of kept.changed) fn(["autohandoff"]);
  assert.equal(kept.row.shown.at(-1), "70", "a change read off the board is not shown");
  kept.close();
});

// ---- the phone's wiring -----------------------------------------------------------
function phonePage({ values = {}, refuse = false }: { values?: Record<string, string>; refuse?: boolean } = {}) {
  const board: { values: Record<string, string>; calls: [string, string, unknown][]; refuse: boolean } = { values: { ...values }, calls: [], refuse };
  const row: { save: Save | null; shown: (string | null | undefined)[]; input: unknown } = { save: null, shown: [], input: null };
  const item: { events: Record<string, () => void>; addEventListener(type: string, fn: () => void): void } =
    { events: {}, addEventListener(type, fn) { this.events[type] = fn; } };
  const context = vm.createContext({
    document: {
      getElementById: (id: string) => ({ id }),
      querySelector: (sel: string) => (sel === '#setpage .sp-item[data-section="agents"]' ? item : null),
    },
    approvedAddressesField: () => ({ show() {} }),     // tested in approved-addresses.test.cts
    handoffField: (input: unknown, opts: { save: Save }) => {
      row.input = input;
      row.save = opts.save;
      return { show: (value: string | null | undefined) => row.shown.push(value) };
    },
    fetch: async (url: string, init: { method?: string; body?: string } = {}) => {
      board.calls.push([url, init.method || "GET", init.body ? JSON.parse(init.body) : null]);
      if (init.method === "POST") {
        if (board.refuse) return { ok: false, status: 500 };
        for (const [k, v] of Object.entries(JSON.parse(init.body!) as Record<string, string | null>)) {
          if (v === null) delete board.values[k]; else board.values[k] = v;
        }
      }
      return { ok: true, json: async () => ({ rev: 1, values: { ...board.values } }) };
    },
  });
  vm.runInContext(between(PHONE, "// Default orchestrator, Auto-handoff:", "// the profile the Mac keeps"), context);
  return { board, row, async openSection() { item.events.click(); await settle(); } };
}

test("on the phone the field reads the board's setting and a number saved writes it back", async () => {
  const page = phonePage();
  await settle();
  assert.equal((page.row.input as { id: string }).id, "sethandoff");
  assert.deepEqual(page.board.calls, [["/settings", "GET", null]]);
  assert.deepEqual(page.row.shown, [null]);
  page.row.save!("55");
  await settle();
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { autohandoff: "55" }]);
  assert.equal(page.board.values.autohandoff, "55");
  assert.equal(page.row.shown.at(-1), "55");
  page.row.save!(null);
  await settle();
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { autohandoff: null }]);
  assert.equal("autohandoff" in page.board.values, false);
  assert.equal(page.row.shown.at(-1), null);
});

test("on the phone a number saved on the Mac shows when Default orchestrator opens, and a refused one goes back", async () => {
  const page = phonePage({ values: { autohandoff: "40" } });
  await settle();
  assert.equal(page.row.shown.at(-1), "40");
  page.board.values.autohandoff = "60";       // saved on the Mac
  await page.openSection();
  assert.equal(page.row.shown.at(-1), "60", "opening Default orchestrator does not read the board again");

  const refused = phonePage({ values: { autohandoff: "40" }, refuse: true });
  await settle();
  refused.row.save!("75");
  await settle();
  assert.equal(refused.row.shown.at(-1), "40", "a number the board did not keep stays shown");
});
