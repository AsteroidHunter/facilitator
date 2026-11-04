// The Text size setting of Settings, Appearance, on the Mac board and the phone:
// seven small circles in a row, each bigger than the last, the chosen one filled, and a
// reset icon that goes back to the middle one (the fourth, today's size). The choice is
// kept by each device on its own and worn as one number (--ts) on the page's root
// that only the sizes of the words read. The helpers in card-logic.js are loaded in
// a sandbox with a fake window, fake buttons and a fake storage, so what is drawn,
// what a press, a drag, a finger and a key do, what is kept, what is worn and what
// follows another page is read without a browser. The two pages' sources are read
// for the one row, the one call and the rules that keep the scale to the words.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js"), TOKENS = read("card-tokens.css"), MAC = read("index.html"), PHONE = read("m.html");

const noop = () => {};
type Handler = (event: any) => void;
// an element as the helpers touch it: attributes, a style, children, a class list, the
// listeners hung on it (kept, so a test can send it a press, a key or a touch), and a
// box for the row to measure; focus() and setPointerCapture() are counted
function elementOf(tag: string, left = 0, width = 700) {
  const listeners: Record<string, Handler[]> = {};
  const attrs: Record<string, string> = {};
  const classes = new Set<string>();
  const el = {
    tag, attrs, classes, children: [] as any[], style: {} as Record<string, string>, tabIndex: 0, type: "",
    focused: 0, captured: [] as number[],
    classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } },
    setAttribute: (name: string, value: string) => { attrs[name] = String(value); },
    appendChild(child: any) { el.children.push(child); return child; },
    addEventListener: (type: string, fn: Handler) => { (listeners[type] = listeners[type] || []).push(fn); },
    getBoundingClientRect: () => ({ left, width, top: 0, height: 44 }),
    setPointerCapture: (id: number) => { el.captured.push(id); },
    focus: () => { el.focused++; },
    send(type: string, event: Record<string, unknown> = {}) {
      const sent: any = { type, prevented: false, preventDefault() { sent.prevented = true; }, ...event };
      for (const fn of listeners[type] || []) fn(sent);
      return sent;
    },
  };
  return el;
}
// a window with a root that takes custom properties, a storage, a document that makes
// elements and the calls the helpers make on it; its listeners are kept so a test can
// send the page an event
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
    document: {
      documentElement: { style: { setProperty: (name: string, value: string) => { props[name] = value; } } },
      createElement: (tag: string) => elementOf(tag),
    },
    get localStorage() { if (broken) throw new Error("storage is off"); return storage; },
    addEventListener: (type: string, fn: Handler) => { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent: (event: { type: string }) => { sent.push(event.type); return true; },
  };
  const hear = (type: string, event: Record<string, unknown>) => { for (const fn of listeners[type] || []) fn(event); };
  return { win, kept, props, sent, hear };
}
// the row as the page has it: the control the circles go into, 700 wide from 100 so
// each of the seven cells is 100 wide, and the reset icon's button
function rowOf() {
  const control = elementOf("div", 100, 700), reset = elementOf("button");
  const checked = () => control.children.findIndex((b: any) => b.attrs["aria-checked"] === "true") + 1;
  const cell = (stop: number) => 100 + (stop - 0.5) * 100;      // the middle of a cell, in x
  return { control, reset, checked, cell };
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
  const row = rowOf();
  sandbox.fresh = fresh.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, fresh)");
  assert.equal(fresh.props["--ts"], "1");
  assert.equal(row.checked(), 4, "the middle circle is not the one chosen");
  assert.deepEqual(fresh.sent, [], "a start asked the page to be measured again");
  assert.deepEqual(fitted, [], "a start fitted the titles again");

  const kept = windowOf({ textsize: "7" });
  const second = rowOf();
  sandbox.kept = kept.win; sandbox.second = second.control; sandbox.secondReset = second.reset;
  run("textSizeStart(second, secondReset, kept)");
  assert.equal(kept.props["--ts"], "1.3");
  assert.equal(second.checked(), 7);
  assert.equal(second.reset.classes.has("atmid"), false, "Reset is drawn as at the middle while it is not");

  // an old or damaged value is today's size, and is left where it is
  const damaged = windowOf({ textsize: "huge" });
  const third = rowOf();
  sandbox.damaged = damaged.win; sandbox.third = third.control; sandbox.thirdReset = third.reset;
  run("textSizeStart(third, thirdReset, damaged)");
  assert.equal(damaged.props["--ts"], "1");
  assert.equal(damaged.kept.textsize, "huge");
  assert.equal(third.checked(), 4);
});

test("seven circles, one for each stop, each bigger than the last, the middle one chosen and Reset at rest", () => {
  const { run, sandbox } = load();
  const win = windowOf();
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  const buttons = row.control.children;
  assert.equal(buttons.length, 7);
  assert.deepEqual(buttons.map((b: any) => b.attrs["aria-label"]), ["85 percent", "90 percent", "95 percent", "100 percent", "110 percent", "120 percent", "130 percent"]);
  assert.deepEqual(buttons.map((b: any) => b.attrs.role), Array(7).fill("radio"));
  assert.deepEqual(buttons.map((b: any) => b.type), Array(7).fill("button"), "a circle would submit a form");
  const sizes = buttons.map((b: any) => b.children.length === 1 && b.children[0].tag === "i" ? parseFloat(b.children[0].style.width) : NaN);
  assert.deepEqual(sizes, [5, 6.5, 8, 9.5, 11, 12.5, 14], "the circles are not the small set");
  assert.deepEqual(buttons.map((b: any) => b.children[0].style.height), buttons.map((b: any) => b.children[0].style.width), "a circle is not round");
  assert.deepEqual(buttons.map((b: any) => b.attrs["aria-checked"]), ["false", "false", "false", "true", "false", "false", "false"]);
  assert.deepEqual(buttons.map((b: any) => b.tabIndex), [-1, -1, -1, 0, -1, -1, -1], "one circle is the Tab stop");
  assert.equal(row.reset.classes.has("atmid"), true, "Reset is not drawn as at rest on today's size");
  assert.equal(win.props["--ts"], "1");
});

test("a press on a circle is kept, worn at once and measured again; today's size takes the key away", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" }, b: { titleEl: "title b" }, c: {} });
  const one = windowOf({ other: "kept" });
  const row = rowOf();
  sandbox.one = one.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, one)");

  row.control.send("pointerdown", { button: 0, pointerId: 1, pointerType: "mouse", clientX: row.cell(6), clientY: 20 });
  row.control.send("pointerup", { pointerId: 1, pointerType: "mouse", clientX: row.cell(6), clientY: 20 });
  assert.equal(one.kept.textsize, "6");
  assert.equal(one.props["--ts"], "1.2");
  assert.equal(row.checked(), 6);
  assert.equal(row.reset.classes.has("atmid"), false);
  assert.deepEqual(fitted, ["title a", "title b"], "every card's title is fitted again, and a card with none is left");
  assert.deepEqual(one.sent, ["resize"], "the page was not asked to measure again");
  assert.deepEqual(row.control.captured, [1], "the press did not take the pointer");
  assert.equal(row.control.children[5].focused, 1, "the circle pressed does not take the focus");

  row.control.children[0].send("click");                      // a key or a script on the circle itself
  assert.equal(one.kept.textsize, "1");
  assert.equal(one.props["--ts"], "0.85");

  row.control.send("pointerdown", { button: 0, pointerId: 2, pointerType: "mouse", clientX: row.cell(4), clientY: 20 });
  row.control.send("pointerup", { pointerId: 2, pointerType: "mouse", clientX: row.cell(4), clientY: 20 });
  assert.equal("textsize" in one.kept, false, "today's size leaves a key behind");
  assert.equal(one.props["--ts"], "1");
  assert.equal(row.reset.classes.has("atmid"), true);
  assert.equal(one.kept.other, "kept", "another key of the page's was touched");

  // another button of the mouse is not a choice
  const before = fitted.length;
  row.control.send("pointerdown", { button: 2, pointerId: 3, pointerType: "mouse", clientX: row.cell(7), clientY: 20 });
  assert.equal(row.checked(), 4);
  assert.equal(fitted.length, before);
  // choosing the stop already chosen changes nothing and measures nothing again
  row.control.send("pointerdown", { button: 0, pointerId: 4, pointerType: "mouse", clientX: row.cell(4), clientY: 20 });
  assert.equal(fitted.length, before, "the stop already chosen measured the page again");
});

test("a mouse dragged along the row follows it, and stops following when it is let go", () => {
  const { run, sandbox } = load();
  const win = windowOf();
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  const at = (type: string, x: number) => row.control.send(type, { button: 0, pointerId: 9, pointerType: "mouse", clientX: x, clientY: 20 });

  row.control.send("pointermove", { pointerId: 9, pointerType: "mouse", clientX: row.cell(7), clientY: 20 });
  assert.equal(row.checked(), 4, "a mouse only passing over the row chose");
  at("pointerdown", row.cell(2));
  assert.equal(row.checked(), 2);
  at("pointermove", row.cell(5));
  assert.equal(row.checked(), 5);
  at("pointermove", 100 + 700 + 300);                        // far past the right end
  assert.equal(row.checked(), 7, "past the end is not the last circle");
  at("pointermove", 100 - 300);                              // far past the left end
  assert.equal(row.checked(), 1, "past the start is not the first circle");
  at("pointerup", row.cell(1));
  at("pointermove", row.cell(6));
  assert.equal(row.checked(), 1, "a mouse let go went on choosing");
  assert.equal(win.kept.textsize, "1");
});

test("a finger that taps chooses as it lifts, one drawn sideways follows, and one going up or down chooses nothing", () => {
  const { run, sandbox } = load();
  const win = windowOf();
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  const touch = (type: string, x: number, y: number, id = 1) => row.control.send(type, { button: 0, pointerId: id, pointerType: "touch", clientX: x, clientY: y });

  // a tap: nothing at the press, the circle under it at the lift
  touch("pointerdown", row.cell(7), 20);
  assert.equal(row.checked(), 4, "a finger chose before it had lifted");
  touch("pointerup", row.cell(7), 20);
  assert.equal(row.checked(), 7);
  assert.equal(row.control.children[6].focused, 0, "a tap with a finger took the focus");

  // sideways: the finger is followed, and the lift adds nothing
  touch("pointerdown", row.cell(7), 20, 2);
  touch("pointermove", row.cell(7) - 2, 21, 2);              // less than a slop of movement
  assert.equal(row.checked(), 7);
  touch("pointermove", row.cell(5), 22, 2);
  assert.equal(row.checked(), 5);
  touch("pointermove", row.cell(2), 22, 2);
  assert.equal(row.checked(), 2);
  touch("pointerup", row.cell(2), 22, 2);
  assert.equal(row.checked(), 2);

  // up or down: the page scrolls (the browser sends a cancel) and the choice stays
  touch("pointerdown", row.cell(6), 20, 3);
  touch("pointermove", row.cell(6) + 5, 60, 3);              // more down than across, though 5 across
  touch("pointermove", row.cell(6) + 8, 120, 3);
  touch("pointercancel", row.cell(6) + 8, 120, 3);
  assert.equal(row.checked(), 2, "a finger going down moved the choice");
  touch("pointerdown", row.cell(6), 20, 4);
  touch("pointermove", row.cell(6), 70, 4);
  touch("pointerup", row.cell(6), 70, 4);
  assert.equal(row.checked(), 2, "a finger lifted after going down moved the choice");
  touch("pointerdown", row.cell(6), 20, 5);
  touch("pointercancel", row.cell(6), 20, 5);
  assert.equal(row.checked(), 2, "a cancelled touch chose");
  // a second finger's events are not the first's
  touch("pointerdown", row.cell(3), 20, 6);
  touch("pointermove", row.cell(1), 20, 7);
  assert.equal(row.checked(), 2);
  touch("pointerup", row.cell(3), 20, 6);
  assert.equal(row.checked(), 3);
  assert.equal(win.kept.textsize, "3");
});

test("the arrow keys, Home and End move the choice a circle at a time and keep the focus on it", () => {
  const { run, sandbox } = load();
  const win = windowOf();
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  const key = (name: string) => row.control.send("keydown", { key: name });

  assert.equal(key("ArrowRight").prevented, true);
  assert.equal(row.checked(), 5);
  assert.equal(row.control.children[4].focused, 1, "the focus did not follow the choice");
  key("ArrowUp"); assert.equal(row.checked(), 6);
  key("ArrowLeft"); assert.equal(row.checked(), 5);
  key("ArrowDown"); assert.equal(row.checked(), 4);
  assert.equal("textsize" in win.kept, false, "today's size by key left a key behind");
  key("End"); assert.equal(row.checked(), 7);
  key("ArrowRight"); assert.equal(row.checked(), 7, "the choice went past the last circle");
  assert.equal(win.kept.textsize, "7");
  key("Home"); assert.equal(row.checked(), 1);
  key("ArrowLeft"); assert.equal(row.checked(), 1, "the choice went before the first circle");
  assert.equal(win.props["--ts"], "0.85");
  // the keys the row has no use for are left to the page
  for (const other of ["Tab", "Enter", " ", "a", "Escape", "PageUp"]) {
    assert.equal(key(other).prevented, false, other);
    assert.equal(row.checked(), 1, other);
  }
});

test("Reset goes back to today's size, and rests while it is there", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" } });
  const win = windowOf({ textsize: "6" });
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  assert.equal(row.checked(), 6);
  assert.equal(row.reset.classes.has("atmid"), false);

  row.reset.send("click");
  assert.equal(row.checked(), 4);
  assert.equal(win.props["--ts"], "1");
  assert.equal("textsize" in win.kept, false, "Reset left a key behind");
  assert.equal(row.reset.classes.has("atmid"), true);
  assert.deepEqual(fitted, ["title a"], "Reset did not measure the titles again");
  assert.deepEqual(win.sent, ["resize"]);

  row.reset.send("click");                                   // at rest already: nothing happens
  assert.deepEqual(fitted, ["title a"]);
  assert.deepEqual(win.sent, ["resize"]);
});

test("a change another page of this origin makes is worn here, and no other key is", () => {
  const { run, sandbox, fitted } = load({ a: { titleEl: "title a" } });
  const win = windowOf({ textsize: "2" });
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  assert.equal(win.props["--ts"], "0.9");

  win.kept.textsize = "5";                      // the other page wrote it
  win.hear("storage", { key: "textsize" });
  assert.equal(win.props["--ts"], "1.1");
  assert.equal(row.checked(), 5, "the circles do not follow");
  assert.deepEqual(fitted, ["title a"]);
  assert.deepEqual(win.sent, ["resize"]);

  delete win.kept.textsize;                     // and took it away
  win.hear("storage", { key: "textsize" });
  assert.equal(win.props["--ts"], "1");
  assert.equal(row.checked(), 4);
  assert.equal(row.reset.classes.has("atmid"), true);

  win.kept.textsize = "7";
  win.hear("storage", { key: "selbox" });
  assert.equal(win.props["--ts"], "1", "another key's change moved the size");
  win.hear("storage", { key: null });           // the storage was cleared or replaced
  assert.equal(win.props["--ts"], "1.3");
  assert.equal(row.checked(), 7);
});

test("storage that cannot be read or written leaves the page at today's size and the circles working", () => {
  const { run, sandbox } = load();
  const win = windowOf({}, true);
  const row = rowOf();
  sandbox.win = win.win; sandbox.control = row.control; sandbox.reset = row.reset;
  run("textSizeStart(control, reset, win)");
  assert.equal(win.props["--ts"], "1");
  row.control.children[6].send("click");
  assert.equal(win.props["--ts"], "1.3", "the choice is not worn while it cannot be kept");
  assert.equal(row.checked(), 7);
  row.reset.send("click");
  assert.equal(win.props["--ts"], "1");
});

test("a page with no row still wears the size that was kept", () => {
  const { run, sandbox } = load();
  const win = windowOf({ textsize: "3" });
  sandbox.win = win.win;
  run("textSizeStart(null, null, win)");
  assert.equal(win.props["--ts"], "0.95");
});

test("both pages carry the one Text size row in Appearance, call the one start, and keep it out of the board's settings", () => {
  // the reset icon: Lucide's undo-2 drawn like the Settings icons (17px, stroke 1.8, round ends),
  // named for a screen reader as "Reset text size" and for a hover as "Reset", the Mac's own way
  // (data-tip, the hover labels') and the phone page's (title)
  const icon = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
  const rowOfPage = (hover: string) => new RegExp('<div class="setrow setsize">\\s*<div class="setlabel" id="settextsizelabel"><span>Text size</span></div>\\s*<div class="textsize" id="settextsize" role="radiogroup" aria-labelledby="settextsizelabel"></div>\\s*<button type="button" class="textsizereset" id="settextsizereset" aria-label="Reset text size" ' + hover + '>' + icon.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '</button>\\s*</div>');
  for (const [name, page, hover] of [["index.html", MAC, 'data-tip="Reset"'], ["m.html", PHONE, 'title="Reset"']] as const) {
    assert.equal(page.match(/id="settextsize"/g)?.length, 1, `${name} does not carry the circles once`);
    assert.equal(page.match(/id="settextsizereset"/g)?.length, 1, `${name} does not carry Reset once`);
    assert.doesNotMatch(page, /type="range" id="settextsize"|setslide/, `${name} still carries the slider`);
    const group = page.slice(page.indexOf('<div data-section="appearance"'), page.indexOf('<div data-section="editor"'));
    assert.match(group, rowOfPage(hover), `${name}'s Appearance does not hold the row, with Reset as an icon`);
    assert.doesNotMatch(group.slice(group.indexOf("textsizereset"), group.indexOf("</button>", group.indexOf("textsizereset"))), />\s*Reset\s*</, `${name} still has a Reset button with words`);
  }
  for (const [name, file] of [["the Mac board", "ts/pages/board/4-board.ts"], ["the phone", "ts/pages/phone/6-phone.ts"]] as const)
    assert.equal(read(file).match(/textSizeStart\(document\.getElementById<HTMLElement>\("settextsize"\), document\.getElementById<HTMLElement>\("settextsizereset"\)\);/g)?.length, 1, `${name} does not start it once`);
  // the phone's drawer leaves a press that begins on the circles to them, and no longer asks for a range input
  assert.match(read("ts/pages/phone/6-phone.ts"), /if \(target\?\.closest\?\.\("\.textsize"\)\)\{ panel = null; return; \}/);
  assert.doesNotMatch(read("ts/pages/phone/6-phone.ts"), /closest\?\.\('input\[type="range"\]'\)/);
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

test("the circles and Reset are drawn in the board's ink and greys, never its accent or a violet", () => {
  const from = TOKENS.indexOf("/* a choice among a few steps is a row of small circles");
  const rules = TOKENS.slice(from, TOKENS.indexOf("/* a choice in words is a field"));
  assert.ok(from > 0 && rules.includes(".textsizereset"), "the circles' rules were not found");
  assert.ok(rules.includes(".textsize button[aria-checked=\"true\"] i{background:var(--ink); border-color:var(--ink)}"), "the chosen circle is not the ink's");
  assert.match(rules, /\.textsize i\{[^}]*border:1\.5px solid var\(--sub\)/, "the other circles are not the board's grey");
  // the one press shade (a tenth of black, --press) tints the icon under a pointer or a press; no other literal colour is here
  assert.match(rules, /\.textsizereset:active\{background:color-mix\(in srgb, #000 var\(--press\), transparent\)\}/);
  assert.doesNotMatch(rules.replaceAll("color-mix(in srgb, #000 var(--press), transparent)", ""), /--accent|432BFF|EEEBFF|violet|purple|#[0-9a-f]{3,6}\b/i, "a colour that is not the board's own");
  // nothing of the slider it replaced is left in the board's rules
  assert.doesNotMatch(TOKENS, /input\[type="range"\]|--rtrack|\.setslide/);
  // the words, the circles and Reset share a line on the Mac and the circles take a line of their own where it is narrow
  assert.match(TOKENS, /\.sp-pane \.setrow\.setsize\{display:grid; grid-template-columns:minmax\(0, 1fr\) auto auto;/);
  assert.match(TOKENS, /\.sp-page\[data-narrow\] \.setsize \.textsize\{grid-column:1 \/ -1; grid-row:2; justify-self:center;\s*width:calc\(100% \+ 14px\); max-width:224px; margin:0 -7px\}/);
  assert.match(TOKENS, /\.textsize\{[^}]*touch-action:pan-y/, "a finger going up or down is not left to the page");
});

test("the circles are a compact set: 140px across and as tall as a switch on the Mac, in 32px buttons for a thumb on the phone, and Reset is a small icon button", () => {
  const rules = TOKENS.slice(TOKENS.indexOf("/* a choice among a few steps is a row of small circles"), TOKENS.indexOf("/* a choice in words is a field"));
  assert.ok(rules.length > 100, "the circles' rules were not found");
  assert.match(rules, /\.sp-pane \.setsize \.textsize\{grid-column:2; grid-row:1; width:140px\}/, "the Mac's set is not seven 20px cells");
  // a button is 32px high and its 4px over the row's padding on each side leave the row 24px high, a switch's height
  assert.match(rules, /\.textsize button\{[^}]*flex:1 1 0;[^}]*height:32px; margin:-4px 0;/);
  assert.match(TOKENS, /\.sp-pane \.setrow input\[type="checkbox"\]\{[^}]*width:46px;\s*height:24px;/, "the switch the circles are matched to has changed");
  // the icon: a 32px button holding a 17px mark, 24px of the row's height, with no box, no words and the sub ink at rest
  assert.match(rules, /\.textsizereset\{all:unset;[^}]*width:32px; height:32px; margin:-4px -7px;/);
  assert.match(rules, /\.textsizereset svg\{display:block; width:17px; height:17px\}/);
  assert.match(rules, /\.textsizereset\.atmid\{color:var\(--sub\)\}/);
  assert.doesNotMatch(rules, /\.textsizereset\{[^}]*(?:border:|background:var\(--card\)|font:)/, "Reset still draws as a button with a box and words");
});
