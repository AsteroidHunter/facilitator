// a held Command+T or Command+J acts once, and Return on the Quit and Terminate
// questions no longer picks Quit or Terminate. nothing here starts electron: the
// held-key rule is pure, and the two questions' buttons are read from the source
// that builds them
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { isHeldRepeat }: import("../../ts/pure/key-repeat").Api = require("../../src/pure/key-repeat");
const { commandFor }: FacilitatorTerminalKeys = require("../../../shared/terminal/keys.js");

const key = (code: string, extra = {}) => ({ type: "keyDown", code, meta: true, shift: false, control: false, alt: false, ...extra });

test("a held Command+T makes one tab and a held Command+J one flip", () => {
  for (const code of ["KeyT", "KeyJ"]) {
    const first = key(code, { isAutoRepeat: false });
    const held = key(code, { isAutoRepeat: true });
    assert.equal(isHeldRepeat(first, commandFor(first)), false, code + " first press");
    assert.equal(isHeldRepeat(held, commandFor(held)), true, code + " repeat");
    // a key let go is no repeat either
    assert.equal(isHeldRepeat({ ...held, type: "keyUp" }, commandFor(held)), false, code + " keyUp");
  }
});

test("other keys keep their repeat: a held font size or tab switch goes on", () => {
  for (const code of ["Equal", "Minus", "KeyK", "KeyW", "Digit1"]) {
    const held = key(code, { isAutoRepeat: true });
    assert.equal(isHeldRepeat(held, commandFor(held)), false, code);
  }
  assert.equal(isHeldRepeat(null, "new-tab"), false);
  assert.equal(isHeldRepeat(key("KeyT", { isAutoRepeat: true }), null), false);
});

// Cancel is the default and the Escape button. electron's mac message box gives a button
// that is both only Escape (shell/browser/ui/message_box_mac.mm), so Return picks nothing,
// as on the Leave site? question (leave-question.ts)
test("Return on Quit Facilitator? and on the terminal's Terminate question picks neither", () => {
  const ts = path.join(__dirname, "..", "..", "ts");
  for (const [file, lead] of [["main.ts", "defaultId"], ["terminal-panel.ts", "buttons: [\"Terminate\", \"Cancel\"]"]]) {
    const text = fs.readFileSync(path.join(ts, file!), "utf8");
    const line = text.split("\n").find(l => l.includes(lead!) && l.includes("cancelId: 1") && !l.includes("showMessageBox") && /defaultId: \d/.test(l) && !l.includes('"OK"'))!;
    assert.ok(line, file);
    assert.match(line, /defaultId: 1, cancelId: 1/, file);
  }
});
