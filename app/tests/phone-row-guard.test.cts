// While the phone's reply box has the cursor, a mouse press on the bare row around
// the send arrow (the row, the box's frame, or the card's lower part at or below the
// row's top) is cancelled so the keyboard stays up; a press above the row, on the
// textarea, the send arrow or the paperclip is left alone here (the arrow refuses its
// own). The mouse press is the one refused, not the pointer press: an iPhone moves the
// focus at the mouse press, and a refused pointer press holds that mouse press back
// without keeping the caret (WebKit bugs 316402 and 322721). Source reads and a fake
// run of the handler's body only: no browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const PHONE: string = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const HEAD = 'pendwrap.addEventListener("mousedown", e => {';
const BARE = "const bareRow = (e) => {";
const count: (s: string) => number = s => PHONE.split(s).length - 1;
const body: (head: string) => string = head => {
  const at = PHONE.indexOf(head);
  return PHONE.slice(at + head.length, PHONE.indexOf("\n  });", at));
};

test("the row guard is in the phone page once, on the mouse press, behind the focus check", () => {
  assert.equal(count(HEAD), 1);
  assert.equal(count(BARE), 1);
  assert.match(body(HEAD), /if \(ComposeFormat\.focused\(ta\) && bareRow\(e\)\) e\.preventDefault\(\);/);
});

test("no pointer press on the arrow or the row is refused any more, so their mouse press comes", () => {
  assert.equal(count('send.addEventListener("pointerdown", () => {'), 1);
  assert.equal(count('pendwrap.addEventListener("pointerdown", e => {'), 1);
  assert.doesNotMatch(body('send.addEventListener("pointerdown", () => {'), /preventDefault/);
  assert.doesNotMatch(body('pendwrap.addEventListener("pointerdown", e => {'), /preventDefault/);
});

test("the arrow refuses its own mouse press while the box has the cursor, and the paperclip's guard and the drawer's row line are still there", () => {
  const arrow = body('send.addEventListener("mousedown", e => {');
  assert.match(arrow, /const keep = ComposeFormat\.focused\(ta\);\s*if \(keep\) e\.preventDefault\(\);/);
  assert.equal(count('clip.addEventListener("pointerdown", e => {'), 1);
  assert.ok(PHONE.includes('else if (target?.closest?.(".bottombar")){ panel = null; return; }'));
});

type Fake = { target: unknown; clientY: number; prevented: boolean; preventDefault(): void };

function run(focused: boolean, pick: (o: Record<string, object>) => object, clientY: number): boolean {
  const at = PHONE.indexOf(BARE);
  const bare = PHONE.slice(at, PHONE.indexOf("\n  };", at) + 4);
  const o = { bottombar: { getBoundingClientRect: () => ({ top: 100 }) }, compose: {}, pendwrap: {}, ta: {}, send: {}, clip: {} };
  const fn = new Function("bottombar", "compose", "pendwrap", "ta", "ComposeFormat", "e", bare + "\n" + body(HEAD));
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
