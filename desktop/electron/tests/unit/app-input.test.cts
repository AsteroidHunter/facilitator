// what the app tells the board page for its active minutes (app/card-logic.js,
// "the active minutes"): input in the terminal panel or the find bar, which are views
// of their own the page cannot see into, and whether the board window is the one in
// front. The forwarding rule is a pure function and is tested alone; the wiring in the
// views, the window and the page's preload is read from the source, since nothing
// here starts the app. The forward carries no data (not the key, not where, not which
// view), goes at most once in ten seconds, and a pointer moving over a view is not input
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { inputForwarder, FORWARD_EVERY_MS, INPUT_KINDS }: import("../../ts/pure/app-input").Api = require("../../src/pure/app-input");

const SRC = path.join(__dirname, "..", "..", "src");
const read: (name: string) => string = name => fs.readFileSync(path.join(SRC, name), "utf8");
const PAGE = fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "app", "card-logic.js"), "utf8");

function forwarder() {
  const calls: unknown[][] = [];
  const clock = { now: 5_000 };
  const heard = inputForwarder((...args: unknown[]) => { calls.push(args); }, () => clock.now);
  return { calls, clock, heard };
}

test("a key, a press, a wheel or a touch is forwarded once, with no data", () => {
  const f = forwarder();
  assert.equal(f.heard({ type: "keyDown" }), true);
  assert.deepEqual(f.calls, [[]], "the forward carried something");
  for (const type of INPUT_KINDS) {
    const each = forwarder();
    assert.equal(each.heard({ type }), true, type);
    assert.deepEqual(each.calls, [[]], type);
  }
  assert.deepEqual([...INPUT_KINDS].sort(), ["char", "gestureScrollBegin", "keyDown", "mouseDown", "mouseWheel", "pointerDown",
    "rawKeyDown", "touchStart"]);
});

test("a pointer moving over a view, entering it, a key let go and anything that is not an event are not input", () => {
  const f = forwarder();
  for (const type of ["mouseMove", "mouseEnter", "mouseLeave", "mouseUp", "keyUp", "pointerMove", "pointerRawUpdate", "touchMove",
                      "gestureScrollUpdate", "contextMenu", "undefined", "", "KEYDOWN"])
    assert.equal(f.heard({ type }), false, type);
  for (const odd of [null, undefined, {}, { type: 5 }, { type: null }, { type: ["keyDown"] }, "keyDown" as never])
    assert.equal(f.heard(odd as { type?: string }), false, JSON.stringify(odd));
  assert.deepEqual(f.calls, []);
});

test("at most one forward in ten seconds, then the next input goes", () => {
  const f = forwarder();
  assert.equal(FORWARD_EVERY_MS, 10_000);
  assert.equal(f.heard({ type: "keyDown" }), true);
  for (const wait of [1, 500, 4000, 9_998]) {
    f.clock.now += wait;
    assert.equal(f.heard({ type: "char" }), false, `after ${wait}`);
    f.clock.now -= wait;
  }
  f.clock.now += 9_999;
  assert.equal(f.heard({ type: "keyDown" }), false);
  f.clock.now += 1;
  assert.equal(f.heard({ type: "keyDown" }), true);
  assert.equal(f.calls.length, 2);
  // a long quiet spell is no debt: the next input goes at once
  f.clock.now += 3_600_000;
  assert.equal(f.heard({ type: "mouseDown" }), true);
  assert.equal(f.calls.length, 3);
});

test("each view keeps its own count, and the default clock is the monotonic one", () => {
  const a = forwarder(), b = forwarder();
  assert.equal(a.heard({ type: "keyDown" }), true);
  assert.equal(b.heard({ type: "keyDown" }), true);
  const calls: number[] = [];
  const real = inputForwarder(() => { calls.push(1); });
  real({ type: "keyDown" });
  real({ type: "keyDown" });
  assert.equal(calls.length, 1);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "ts", "pure", "app-input.ts"), "utf8"), /performance\.now\(\)/);
});

test("the terminal panel and the find bar forward their views' input, and nothing else of it", () => {
  for (const file of ["terminal-panel.js", "find-bar.js"]) {
    const source = read(file);
    assert.match(source, /require\("\.\/pure\/app-input"\)/, file);
    assert.match(source, /const heard = inputForwarder\(\(\) => \{ if \(!this\.win\.isDestroyed\(\)\) this\.win\.webContents\.send\("facilitator-app-input"\); \}\);/, file);
    assert.match(source, /wc\.on\("input-event", \(event, input\) => \{ heard\(input\); \}\);/, file);
    // the event is sent with no argument: not the key, not the view
    assert.equal((source.match(/send\("facilitator-app-input"/g) || []).length, 1, file);
    assert.doesNotMatch(source, /send\("facilitator-app-input",/, file);
  }
});

test("the board window tells its page its focus as it changes and after each load, true or false and nothing else", () => {
  const source = read("board-window.js");
  assert.match(source, /win\.on\("focus", \(\) => this\.tellFocus\(true\)\);/);
  assert.match(source, /win\.on\("blur", \(\) => this\.tellFocus\(false\)\);/);
  assert.match(source, /win\.webContents\.on\("did-finish-load", \(\) => this\.tellFocus\(win\.isFocused\(\)\)\);/);
  assert.match(source, /tellFocus\(on\) \{\s*if \(this\.alive\(\)\) this\.win\.webContents\.send\("facilitator-window-focus", on\);\s*\}/);
});

test("the page's preload turns each into a plain event with no data, and the page listens for exactly those", () => {
  const preload = read(path.join("board", "board-preload.js"));
  assert.match(preload, /ipcRenderer\.on\("facilitator-window-focus", \(event, on\) => \{\s*window\.dispatchEvent\(new Event\(on === true \? "facilitator-window-focus" : "facilitator-window-blur"\)\);/);
  assert.match(preload, /ipcRenderer\.on\("facilitator-app-input", \(\) => \{\s*window\.dispatchEvent\(new Event\("facilitator-app-input"\)\);/);
  assert.doesNotMatch(preload.slice(preload.indexOf('ipcRenderer.on("facilitator-window-focus"')), /CustomEvent|detail/, "an event carries data");
  const section = PAGE.slice(PAGE.indexOf("// ---- the active minutes"), PAGE.indexOf("// ---- end of the active minutes"));
  for (const name of ["facilitator-window-focus", "facilitator-window-blur", "facilitator-app-input"])
    assert.ok(section.includes(`"${name}"`), `the page does not listen for ${name}`);
});
