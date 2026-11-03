// The Text size setting of Settings, Appearance, on the Mac board and the phone:
// seven stops with the fourth today's size, kept by each device on its own, worn
// as one number (--ts) on the page's root that only the sizes of the words read.
// The helpers in card-logic.js are loaded in a sandbox with a fake window and
// storage, so what is kept, what is worn and what follows another page is read
// without a browser. The two pages' sources are read for the one row, the one
// call and the rules that keep the scale to the words.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js"), TOKENS = read("card-tokens.css"), MAC = read("index.html"), PHONE = read("m.html");

const noop = () => {};
type Handler = (event: Record<string, unknown>) => void;
// a window with a root that takes custom properties, a storage and the calls the
// helpers make on it; its listeners are kept so a test can send the page an event
function windowOf(initial: Record<string, string> = {}, broken = false) {
  const kept: Record<string, string> = { ...initial };
  const props: Record<string, string> = {};
  const listeners: Record<string, Handler[]> = {};
  const sent: string[] = [];
  const storage = {
    getItem: (key: string) => { if (broken) throw new Error("storage is off"); return key in kept ? kept[key] : null; },
    setItem: (key: string, value: string) => { if (broken) throw new Error("storage is off"); kept[key] = String(value); },
    removeItem: (key: string) => { if (broken) throw new Error("storage is off"); delete kept[key]; },
  };
  const win = {
    document: { documentElement: { style: { setProperty: (name: string, value: string) => { props[name] = value; } } } },
    get localStorage() { if (broken) throw new Error("storage is off"); return storage; },
    addEventListener: (type: string, fn: Handler) => { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent: (event: { type: string }) => { sent.push(event.type); return true; },
  };
  const hear = (type: string, event: Record<string, unknown>) => { for (const fn of listeners[type] || []) fn(event); };
  return { win, kept, props, sent, hear };
}
// a slider as the page has it: a value, and the listeners its owner hangs on it
function sliderOf(value = "4") {
  const listeners: Record<string, Handler[]> = {};
  return {
    value, addEventListener: (type: string, fn: Handler) => { (listeners[type] = listeners[type] || []).push(fn); },
    move(to: string) { this.value = to; for (const fn of listeners.input || []) fn({}); },
  };
}
// card-logic.js, run in a context of its own; the title fit is swapped for a
// recorder, since what is asked of it is whether a card's title is fitted again
function load(cards: Record<string, unknown> = {}) {
  const fitted: unknown[] = [];
  const sandbox: Record<string, any> = {
    console, setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop, requestAnimationFrame: noop,
    document: { createElement: () => ({}), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop },
    localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
    Event: class { type: string; constructor(type: string) { this.type = type; } },
    els: cards,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox);
  sandbox.fitTitle = (title: unknown) => { fitted.push(title); };
  return { sandbox, fitted, run: (code: string) => vm.runInContext(code, sandbox) };
}

test("seven stops, the fourth today's size, from about 85% to about 130%", () => {
  const { run } = load();
  const stops: number[] = JSON.parse(JSON.stringify(run("TEXT_SIZE_STOPS")));
  assert.deepEqual(stops, [0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3]);
  assert.equal(run("TEXT_SIZE_MIDDLE"), 4);
  assert.equal(stops[run("TEXT_SIZE_MIDDLE") - 1], 1, "the middle stop is not exactly today's sizes");
  assert.ok(stops.every((value, i) => i === 0 || value > stops[i - 1]), "the stops do not grow");
  for (let stop = 1; stop <= 7; stop++) assert.equal(run(`textSizeScale(${stop})`), stops[stop - 1]);
});

test("a kept value names a stop from 1 to 7, and anything else is today's size", () => {
  const { run } = load();
  for (let stop = 1; stop <= 7; stop++) assert.equal(run(`textSizeStop("${stop}")`), stop);
  for (const odd of [null, undefined, "", "0", "8", "10", "-1", "4.5", "4 ", " 4", "abc", "on", "1e0", "NaN"])
    assert.equal(run(`textSizeStop(${JSON.stringify(odd) ?? "undefined"})`), 4, JSON.stringify(odd));
  assert.equal(run("textSizeScale(0)"), 1);
  assert.equal(run("textSizeScale(99)"), 1);
});

test("a page with nothing kept wears today's size, and one with a kept stop wears that stop", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" } });
  const fresh = windowOf();
  const slider = sliderOf("1");
  sandbox.fresh = fresh.win; sandbox.slider = slider;
  run("textSizeStart(slider, fresh)");
  assert.equal(fresh.props["--ts"], "1");
  assert.equal(slider.value, "4", "the slider does not show today's size");
  assert.deepEqual(fresh.sent, [], "a start asked the page to be measured again");
  assert.deepEqual(fitted, [], "a start fitted the titles again");

  const kept = windowOf({ textsize: "7" });
  const second = sliderOf();
  sandbox.kept = kept.win; sandbox.second = second;
  run("textSizeStart(second, kept)");
  assert.equal(kept.props["--ts"], "1.3");
  assert.equal(second.value, "7");

  // an old or damaged value is today's size, and is left where it is
  const damaged = windowOf({ textsize: "huge" });
  sandbox.damaged = damaged.win; sandbox.third = sliderOf();
  run("textSizeStart(third, damaged)");
  assert.equal(damaged.props["--ts"], "1");
  assert.equal(damaged.kept.textsize, "huge");
});

test("a move of the slider is kept, worn at once and measured again; today's size takes the key away", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" }, b: { titleEl: "title b" }, c: {} });
  const one = windowOf({ other: "kept" });
  const slider = sliderOf();
  sandbox.one = one.win; sandbox.slider = slider;
  run("textSizeStart(slider, one)");

  slider.move("6");
  assert.equal(one.kept.textsize, "6");
  assert.equal(one.props["--ts"], "1.2");
  assert.deepEqual(fitted, ["title a", "title b"], "every card's title is fitted again, and a card with none is left");
  assert.deepEqual(one.sent, ["resize"], "the page was not asked to measure again");

  slider.move("1");
  assert.equal(one.kept.textsize, "1");
  assert.equal(one.props["--ts"], "0.85");

  slider.move("4");
  assert.equal("textsize" in one.kept, false, "today's size leaves a key behind");
  assert.equal(one.props["--ts"], "1");
  assert.equal(one.kept.other, "kept", "another key of the page's was touched");
});

test("a change another page of this origin makes is worn here, and no other key is", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" } });
  const win = windowOf({ textsize: "2" });
  const slider = sliderOf();
  sandbox.win = win.win; sandbox.slider = slider;
  run("textSizeStart(slider, win)");
  assert.equal(win.props["--ts"], "0.9");

  win.kept.textsize = "5";                      // the other page wrote it
  win.hear("storage", { key: "textsize" });
  assert.equal(win.props["--ts"], "1.1");
  assert.equal(slider.value, "5", "the slider does not follow");
  assert.deepEqual(fitted, ["title a"]);
  assert.deepEqual(win.sent, ["resize"]);

  delete win.kept.textsize;                     // and took it away
  win.hear("storage", { key: "textsize" });
  assert.equal(win.props["--ts"], "1");
  assert.equal(slider.value, "4");

  win.kept.textsize = "7";
  win.hear("storage", { key: "selbox" });
  assert.equal(win.props["--ts"], "1", "another key's change moved the size");
  win.hear("storage", { key: null });           // the storage was cleared or replaced
  assert.equal(win.props["--ts"], "1.3");
});

test("storage that cannot be read or written leaves the page at today's size and the slider working", () => {
  const { run, sandbox } = load();
  const win = windowOf({}, true);
  const slider = sliderOf();
  sandbox.win = win.win; sandbox.slider = slider;
  run("textSizeStart(slider, win)");
  assert.equal(win.props["--ts"], "1");
  slider.move("7");
  assert.equal(win.props["--ts"], "1.3", "the move is not worn while it cannot be kept");
});

test("both pages carry the one Text size row in Appearance, call the one start, and keep it out of the board's settings", () => {
  const row = /<div class="setrow setslide">\s*<label class="setlabel" for="settextsize"><span>Text size<\/span><\/label>\s*<input type="range" id="settextsize" min="1" max="7" step="1" value="4">\s*<\/div>/;
  for (const [name, page] of [["index.html", MAC], ["m.html", PHONE]] as const) {
    assert.equal(page.match(/id="settextsize"/g)?.length, 1, `${name} does not carry the slider once`);
    const group = page.slice(page.indexOf('<div data-section="appearance"'), page.indexOf('<div data-section="editor"'));
    assert.match(group, row, `${name}'s Appearance does not hold the row`);
  }
  for (const [name, file] of [["the Mac board", "ts/pages/board/4-board.ts"], ["the phone", "ts/pages/phone/6-phone.ts"]] as const)
    assert.equal(read(file).match(/textSizeStart\(document\.getElementById<HTMLInputElement>\("settextsize"\)\);/g)?.length, 1, `${name} does not start it once`);
  // the key is the device's own: not one the board's settings store takes
  const key = (LOGIC.match(/const TEXT_SIZE_KEY = "([^"]+)";/) || [])[1];
  assert.equal(key, "textsize");
  const store = read("board-settings.js");
  const pattern = new RegExp(((store.match(/const SETTINGS_KEY = new RegExp\(([^;]+)\);/) || [])[1] || "")
    .replace(/^"|", "u"$/g, "").replace(/"\s*\+\s*"/g, "").replace(/\\\\/g, "\\"), "u");
  assert.equal(pattern.test(key), false, "the board's settings store would take the text size");
  assert.equal(pattern.test("bgcolor"), true, "the pattern read out of board-settings.js is not the store's");
});

test("--ts is one number on the root, and only the sizes of the words read it", () => {
  assert.match(TOKENS, /:root\{--ts:1\}/);
  // the words: a card's title, its prose, the messages, the typing box, the card list
  const words: [string, string, RegExp][] = [
    ["the Mac title", MAC, /body\.focus \.box\.sel \.title\{[^}]*font:625 calc\(30px \* var\(--ts\)\)\/1\.25 var\(--inter\)/],
    ["the Mac answer", MAC, /body\.focus \.box\.sel \.reply\{[^}]*font-size:calc\(18px \* var\(--ts\)\); line-height:1\.55/],
    ["the Mac messages", MAC, /--answ-font:400 calc\(15px \* var\(--ts\)\)\/calc\(20px \* var\(--ts\)\) var\(--inter\); --answ-line:calc\(20px \* var\(--ts\)\);/],
    ["the Mac typing box", MAC, /body\.focus \.box\.sel textarea\{[^}]*font-size:calc\(17px \* var\(--ts\)\); line-height:1\.5/],
    ["the Mac typing box with formatting", MAC, /body\.focus \.box\.sel \.cffield\{\s*font-size:calc\(17px \* var\(--ts\)\); line-height:1\.5/],
    ["the Mac card list", MAC, /\.ttl\{flex:1; min-width:0; font:500 calc\(17px \* var\(--ts\)\)\/1\.3 var\(--sans\)/],
    ["the Mac card list's age", MAC, /\.tmeta \.tage\{font:600 calc\(12\.5px \* var\(--ts\)\) var\(--mono\)/],
    ["the Mac card list's engine", MAC, /\.tmeta \.teng\{font:400 calc\(10\.5px \* var\(--ts\)\) var\(--mono\)/],
    ["the Mac card list's empty note", MAC, /\.tempty\{font:italic calc\(12\.5px \* var\(--ts\)\) var\(--sans\)/],
    ["the phone title", PHONE, /\.title\{[^}]*font:625 calc\(24 \* var\(--u\) \* var\(--ts\)\)\/calc\(1\.25 \* 24px \* var\(--ts\)\) var\(--inter\)/],
    ["the phone answer", PHONE, /\.reply\{[^}]*font-size:calc\(17 \* var\(--u\) \* var\(--ts\)\); line-height:calc\(1\.55 \* var\(--ln\)\)/],
    ["the phone messages", PHONE, /--answ-font:400 calc\(15 \* var\(--u\) \* var\(--ts\)\)\/calc\(21px \* var\(--ts\)\) var\(--inter\); --answ-line:calc\(21 \* var\(--u\) \* var\(--ts\)\);/],
    ["the phone typing box", PHONE, /textarea\{[^}]*font:calc\(17 \* var\(--u\) \* var\(--ts\)\)\/1\.5 var\(--sans\)/],
    ["the phone typing box with formatting", PHONE, /\.cffield\{[^}]*font:calc\(17 \* var\(--u\) \* var\(--ts\)\)\/1\.5 var\(--sans\)/],
    ["the phone card list", PHONE, /\.ttl\{[^}]*font:500 calc\(15 \* var\(--u\) \* var\(--ts\)\)\/calc\(1\.3 \* var\(--ln\)\) var\(--sans\)/],
    ["the typing box's fenced code", read("compose-format.js"), /"\.cf-codeblock": \{\s*fontFamily: [^\n]*fontSize: "calc\(12\.5 \* var\(--u, 1px\) \* var\(--ts, 1\)\)"/],
    ["the answer's code on both", TOKENS, /\.reply \.codeblock, \.answmsg \.codeblock\{font-size:calc\(12\.5 \* var\(--u\) \* var\(--ts\)\)\}/],
  ];
  for (const [what, source, pattern] of words) assert.ok(pattern.test(source), `${what} does not take the text size`);
  // nothing else does: --ts stands only in a font size or a font shorthand's size, and in
  // the one rule that gives it its value
  for (const [name, source] of [["index.html", MAC], ["m.html", PHONE], ["card-tokens.css", TOKENS]] as const) {
    for (const line of source.split("\n").filter(text => text.includes("var(--ts)"))) {
      const asked = [...line.matchAll(/([a-z-]+):[^;{}]*var\(--ts\)/g)].map(m => m[1]);
      for (const property of asked)
        assert.ok(["font", "font-size", "--answ-font", "--answ-line", "--ts"].includes(property), `${name} reads --ts for ${property}: ${line.trim()}`);
    }
  }
});

test("the slider is drawn in the board's ink and greys, never its accent or a violet", () => {
  const rules = TOKENS.split("\n").filter(text => /input\[type="range"\]|\.setslide|--rtrack/.test(text)).join("\n");
  assert.ok(rules.includes("--rtrack"), "the slider's rules were not found");
  assert.doesNotMatch(rules, /--accent|432BFF|EEEBFF|violet|purple/i);
  assert.match(rules, /--rtrack:var\(--line\)/);
  assert.match(rules, /\.sp-mac \.setrow input\[type="range"\]\{--rtrack:#D6D6D6\}/, "the Mac's grey is not the switch's");
});
