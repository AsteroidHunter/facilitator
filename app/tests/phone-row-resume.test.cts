// The bottom row and the attach icon after the app returns from another app. The phone
// gives the page no keys until a tap, but the reply box still holds the caret, so the
// row stayed hidden. The page's own typingFocus and focusedFoot are cut out of m.html and
// run on a fake document; no browser, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const PHONE = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");

function fn(name: string) {
  const at = PHONE.indexOf(`function ${name}(){`);
  assert.ok(at >= 0, `missing ${name}`);
  const end = PHONE.indexOf("\n}\n", at);
  return PHONE.slice(at, end + 2);
}

function page(hasFocus: boolean) {
  const compose = { parentElement: "foot" };
  const box = { isContentEditable: false, matches: (s: string) => s === "textarea", closest: (s: string) => (s === ".compose" ? compose : null) };
  const context = { document: { activeElement: box, body: {}, hasFocus: () => hasFocus }, out: {} as Record<string, unknown> };
  vm.createContext(context);
  // no reply box listens (speech to text), which would keep the row's resting look
  vm.runInContext(`let replyListens = false;\n${fn("typingFocus")}\n${fn("focusedFoot")}\nout.typing = typingFocus(); out.foot = focusedFoot();`, context);
  return context.out;
}

test("with the keys on the page, a caret in the reply box is typing", () => {
  assert.deepEqual(page(true), { typing: true, foot: "foot" });
});

test("back from another app with no keys on the page, a caret in the reply box is not typing", () => {
  assert.deepEqual(page(false), { typing: false, foot: null });
});

test("the page re-reads the row when it gains or loses the keys or is shown again", () => {
  assert.match(PHONE, /\["focus", "blur", "pageshow"\][^\n]*addEventListener\(type, reconcile\)/);
  assert.match(PHONE, /document\.addEventListener\("visibilitychange", reconcile\)/);
});
