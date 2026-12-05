// While the phone's reply box has the cursor, a press on the bare row around the
// send arrow (the row, the box's frame, or the card's lower part at or below the
// row's top) is cancelled so the keyboard stays up; a press above the row, on
// the textarea, the send arrow or the paperclip is left alone. Source reads and
// a fake run of the handler's body only: no browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const PHONE: string = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const HEAD = 'pendwrap.addEventListener("pointerdown", e => {';
const count: (s: string) => number = s => PHONE.split(s).length - 1;

test("the row guard is in the phone page once, behind the focus check", () => {
  assert.equal(count(HEAD), 1);
  const at = PHONE.indexOf(HEAD);
  const body = PHONE.slice(at, PHONE.indexOf("\n  });", at));
  assert.match(body, /if \(!ComposeFormat\.focused\(ta\)\) return;/);
});

test("the arrow's guard, the paperclip's guard and the drawer's row line are still there", () => {
  assert.equal(count('send.addEventListener("pointerdown", e => {'), 1);
  assert.equal(count('clip.addEventListener("pointerdown", e => {'), 1);
  assert.ok(PHONE.includes('else if (target?.closest?.(".bottombar")){ panel = null; return; }'));
});

type Fake = { target: unknown; clientY: number; prevented: boolean; preventDefault(): void };

function run(focused: boolean, pick: (o: Record<string, object>) => object, clientY: number): boolean {
  const at = PHONE.indexOf(HEAD) + HEAD.length;
  const src = PHONE.slice(at, PHONE.indexOf("\n  });", at));
  const o = { bottombar: { getBoundingClientRect: () => ({ top: 100 }) }, compose: {}, pendwrap: {}, ta: {}, send: {}, clip: {} };
  const fn = new Function("bottombar", "compose", "pendwrap", "ta", "ComposeFormat", "e", src);
  const e: Fake = { target: pick(o), clientY, prevented: false, preventDefault() { this.prevented = true; } };
  fn(o.bottombar, o.compose, o.pendwrap, o.ta, { focused: () => focused }, e);
  return e.prevented;
}

test("the row, the box's frame and the card at or below the row's top are cancelled while the box has the cursor", () => {
  assert.equal(run(true, o => o.bottombar, 120), true);
  assert.equal(run(true, o => o.compose, 120), true);
  assert.equal(run(true, o => o.pendwrap, 100), true);
  assert.equal(run(true, o => o.pendwrap, 140), true);
});

test("a press above the row, on the textarea, the arrow or the paperclip is left alone", () => {
  assert.equal(run(true, o => o.pendwrap, 99), false);
  assert.equal(run(true, o => o.ta, 120), false);
  assert.equal(run(true, o => o.send, 120), false);
  assert.equal(run(true, o => o.clip, 120), false);
});

test("nothing is cancelled when the box does not have the cursor", () => {
  assert.equal(run(false, o => o.bottombar, 120), false);
  assert.equal(run(false, o => o.compose, 120), false);
  assert.equal(run(false, o => o.pendwrap, 140), false);
});
