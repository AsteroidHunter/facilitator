// A box page that holds the keys and is then hidden, dropped or replaced hands
// them to the board's own document at once. In WebKit, blurring inside the
// frame does not move the keyboard back, because the focused frame stays the
// page's, so the board focuses its own body (no scrolling, no field, so the
// phone's keyboard stays shut). Worked on a stand-in document, from the source.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const logic = fs.readFileSync(path.join(process.env.MAGIC_BOX_SOURCE_ROOT || path.join(__dirname, ".."), "card-logic.js"), "utf8");

function boardKeysFn() {
  const start = logic.indexOf("const boardKeys = () =>");
  assert.ok(start > 0, "the board has a way to take the keys back into its own frame");
  const end = logic.indexOf("\n  };\n", start) + 5;
  return logic.slice(start, end);
}

test("boardKeys focuses the board's own body, without scrolling and without a field", () => {
  const calls: { opts: unknown; tab: string | null }[] = [];
  const attrs = new Map<string, string>();
  const doc: { activeElement: unknown; body: object } = { activeElement: "frame", body: {} };
  Object.assign(doc.body, {
    hasAttribute: (n: string) => attrs.has(n), setAttribute: (n: string, v: string) => attrs.set(n, v),
    removeAttribute: (n: string) => attrs.delete(n),
    focus(opts: unknown) { calls.push({ opts, tab: attrs.get("tabindex") ?? null }); doc.activeElement = doc.body; },
  });
  const ctx = vm.createContext({ document: doc });
  vm.runInContext(boardKeysFn() + ";this.run = boardKeys;", ctx);
  (ctx as { run: () => void }).run();
  assert.equal(doc.activeElement, doc.body, "the board's document holds the focus");
  assert.equal(JSON.stringify(calls), JSON.stringify([{ opts: { preventScroll: true }, tab: "-1" }]), "focused once, focusable for the moment, no scroll");
  assert.equal(attrs.size, 0, "and the body is as it was");
  // a body the board had made focusable keeps its own tabindex
  attrs.set("tabindex", "0"); calls.length = 0;
  (ctx as { run: () => void }).run();
  assert.equal(attrs.get("tabindex"), "0");
});

test("a page that holds the keys hands them to the board whichever way it goes", () => {
  const hide = logic.slice(logic.indexOf("const hide = (run, on) =>"), logic.indexOf("const hush ="));
  assert.match(hide, /document\.activeElement === run\.frame\)\{\s*run\.frame\.blur\(\);\s*boardKeys\(\);/, "hidden");
  const drop = logic.slice(logic.indexOf("const drop ="), logic.indexOf("function keep(run)"));
  assert.match(drop, /const held = document\.activeElement === run\.frame;[\s\S]*run\.frame\.remove\(\)[\s\S]*if \(held\) boardKeys\(\);/, "dropped or replaced");
});
