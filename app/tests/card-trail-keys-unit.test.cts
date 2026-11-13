// The two keys for back and forward through the cards a window has shown, without a browser:
// command+shift+comma steps back and command+shift+period steps forward, read by the physical
// key, from a typing box as well, and both pages' action tables answer them with the trail's
// own calls.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");

function logic() {
  const context = vm.createContext({ Date, setInterval, clearInterval, setTimeout, clearTimeout });
  vm.runInContext(SOURCE, context, { filename: "card-logic.js" });
  return {
    resolve: vm.runInContext("cardShortcut", context),
    dispatch: vm.runInContext("dispatchCardShortcut", context),
  };
}
function key(code: string, extra: Record<string, unknown> = {}) {
  return { key: code === "Comma" ? "<" : ">", code, metaKey: true, shiftKey: true, ctrlKey: false,
    altKey: false, defaultPrevented: false, isComposing: false, repeat: false,
    target: { closest: () => ({}) },   // as if the caret were in a reply box
    ...extra };
}
const plain = (hit: any) => hit && { action: hit.action, value: hit.value };

test("command+shift+comma is back and command+shift+period is forward", () => {
  const { resolve } = logic();
  assert.deepEqual(plain(resolve(key("Comma"))), { action: "cardTrail", value: -1 });
  assert.deepEqual(plain(resolve(key("Period"))), { action: "cardTrail", value: 1 });
});

test("the physical key decides, not the character", () => {
  const { resolve } = logic();
  assert.deepEqual(plain(resolve(key("Comma", { key: "," }))), { action: "cardTrail", value: -1 });
  assert.deepEqual(plain(resolve(key("Period", { key: "ю" }))), { action: "cardTrail", value: 1 });
  assert.equal(resolve(key("Slash")), null);
});

test("control, option, a missing shift or command, or a composing input method do nothing", () => {
  const { resolve } = logic();
  for (const code of ["Comma", "Period"]) {
    for (const extra of [{ ctrlKey: true }, { altKey: true }, { shiftKey: false },
      { metaKey: false }, { isComposing: true }, { metaKey: false, ctrlKey: true }]) {
      const hit = resolve(key(code, extra));
      assert.ok(!hit || hit.action !== "cardTrail", code + " " + JSON.stringify(extra));
    }
  }
});

test("the key reaches the page's action with the caret in a reply box", () => {
  const { dispatch } = logic();
  const calls: number[] = [];
  const actions = { cardTrail: (_e: unknown, hit: { value: number }) => calls.push(hit.value) };
  assert.equal(dispatch(key("Comma"), actions), true);
  assert.equal(dispatch(key("Period"), actions), true);
  assert.equal(dispatch(key("Period", { ctrlKey: true }), actions), false);
  assert.deepEqual(calls, [-1, 1]);
});

test("both pages' action tables call the trail's back and forward", () => {
  for (const [file, table] of [["board/5-board.ts", "boardShortcutActions"], ["phone/6-phone.ts", "phoneShortcutActions"]]) {
    const src = fs.readFileSync(path.join(APP, "ts", "pages", file), "utf8");
    const from = src.indexOf("const " + table);
    assert.ok(from > 0, table);
    const body = src.slice(from);
    const at = body.indexOf("cardTrail(e, shortcut){");
    assert.ok(at > 0, table + " has a cardTrail action");
    const entry = body.slice(at, at + 200);
    assert.match(entry, /e\.preventDefault\(\)/);
    assert.match(entry, /cardTrailBack\(\)/);
    assert.match(entry, /cardTrailForward\(\)/);
  }
});
