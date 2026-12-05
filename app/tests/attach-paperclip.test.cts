// The attach button at the left of a card's typing box wears Feather's
// paperclip (MIT) on the Mac board, the phone and the onboarding page, drawn at
// the plus's 17px, 1.9 stroke, round caps and currentColor. The plus stays as
// the new-card plus under the Mac ticket list and on the phone's new-card button.
// Source reads only: no browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), ONBOARDING = read("onboarding.html"), GATE = read("m-gate.html");

const FEATHER_PATH = "M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48";
const DRAWN: (p: string) => string = p => '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + p + '"></path></svg>';
const PLUS_PATH = "M12 5v14M5 12h14";

const pages = { "the Mac board": MAC, "the phone": PHONE, "the onboarding page": ONBOARDING };

for (const [name, text] of Object.entries(pages)) {
  test(name + " draws the attach button as Feather's paperclip at the plus's size and weight", () => {
    const line = text.split("\n").find(l => /^\s*const CLIP_ICON = /.test(l));
    assert.ok(line, "CLIP_ICON is defined");
    assert.ok(line.includes("'" + DRAWN(FEATHER_PATH) + "'"), "the path is Feather's, unchanged, in the plus's svg");
    assert.equal((text.match(/clip\.innerHTML = /g) || []).length, 1, "one place fills the attach button");
    assert.match(text, /clip\.innerHTML = CLIP_ICON;/);
  });
}

test("the Mac board's new-card plus keeps its plus", () => {
  const line = MAC.split("\n").find(l => /^const PLUS_ICON = /.test(l));
  assert.ok(line!.includes("'" + DRAWN(PLUS_PATH) + "'"));
  assert.match(MAC, /tikNew\.innerHTML = PLUS_ICON;/);
});

test("the phone's bottom-row new-card button keeps its plus", () => {
  assert.match(PHONE, /<button id="tikadd"[^>]*><svg[^>]*><path d="M12 5v14M5 12h14"\/><\/svg><\/button>/);
  assert.doesNotMatch(PHONE, /PLUS_ICON/);
});

test("the gate page's sample typing box shows the paperclip too", () => {
  const box = GATE.slice(GATE.indexOf('<span class="clipbtn">'), GATE.indexOf('<div class="compose">'));
  assert.ok(box.includes(DRAWN(FEATHER_PATH)));
  assert.doesNotMatch(box, /M12 5v14/);
});

test("Feather is credited with its MIT licence line", () => {
  const notices = fs.readFileSync(path.join(__dirname, "..", "..", "THIRD-PARTY-NOTICES.md"), "utf8");
  assert.match(notices, /## Feather icons/);
  assert.match(notices, /Feather is distributed under the MIT License/);
  assert.match(notices, /Copyright \(c\) 2013-2017 Cole Bemis/);
});

// ---- speech to text and the paperclip -------------------------------------------
// On the Mac a held paperclip talks into the reply box (dictation.js), but only while
// the board's reading says a speech to text key is kept. With no key, a tap and a held
// press both reach the paperclip's own click, which opens the file picker as it always
// has. The phone's paperclip is never held (dictation-unit.test.cts).

test("both pages keep the paperclip's own press and click, and arm the hold from the reading alone", () => {
  assert.match(MAC, /clip\.addEventListener\("pointerdown", e => \{ if \(ComposeFormat\.focused\(ta\)\) e\.preventDefault\(\); \}\);\n\s*clip\.addEventListener\("click", \(\) => clipfile\.click\(\)\);/);
  assert.match(PHONE, /clip\.addEventListener\("click", \(\) => \{\n\s*const held = plusHeld \|\| nameHeld \|\| titleEl\.isContentEditable;\n\s*plusHeld = nameHeld = false;\n\s*if \(!held && pickPhase !== "closing"\) pickOpen\(clipfile\);/);
  assert.match(MAC, /dictation\.setOn\(!!state\.speech\)/);
  assert.match(PHONE, /phoneDictation\.setOn\(!!data\.speech\)/);
  // the hold's listeners go on the page in one place, and only when it is turned on
  const code = read("dictation.js");
  const wire = code.slice(code.indexOf("function wire("), code.indexOf("function settings("));
  assert.deepEqual(wire.match(/addEventListener\([^)]*\)/g), ["addEventListener(type, fn, capture)"]);
  assert.match(wire, /if \(want\) target\.addEventListener\(type, fn, capture\);/);
});

// a page's document with one paperclip on it: a press, a pointer up and a click go
// through the document's capture listeners first, then to the paperclip's own click,
// which opens the picker, unless a listener stopped it
function paperclipPage(on: boolean) {
  const Dictation: DictationApi = require(path.join(__dirname, "..", "dictation.js"));
  let now = 0, opened = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const kept: { type: string; fn: (event: any) => void }[] = [];
  const clip: any = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 20, bottom: 20 }) };
  clip.closest = (sel: string) => (sel === ".clipbtn" ? clip : null);
  const doc: any = { hidden: false, body: { classList: { toggle() {} } },
    addEventListener: (type: string, fn: any) => kept.push({ type, fn }), removeEventListener() {} };
  const win: any = { addEventListener() {}, removeEventListener() {}, performance: { now: () => now },
    setTimeout: (fn: () => void, ms: number) => timers.push({ at: now + ms, fn }), clearTimeout() {},
    fetch: async () => ({ ok: false, status: 409, json: async () => ({ kind: "no-key" }) }),
    navigator: {}, ComposeFormat: { listening() {}, insertWords() {}, unType() {} } };
  const wiring = Dictation.wire({ platform: "mac", focusedBox: () => null, clipBox: () => ({ box: "b1", ta: {} as any }),
    shown: () => "b1", note() {} }, { doc, win });
  if (on) wiring.setOn(true);
  const fire = (type: string, extra: any = {}) => {
    const event: any = { pointerId: 1, button: 0, isPrimary: true, clientX: 5, clientY: 5, target: clip, stopped: false,
      preventDefault() {}, stopImmediatePropagation() { event.stopped = true; }, ...extra };
    for (const k of kept) if (k.type === type) k.fn(event);
    if (type === "click" && !event.stopped) opened++;
  };
  const wait = (ms: number) => {
    now += ms;
    for (const t of timers.splice(0)) if (t.at <= now) t.fn(); else timers.push(t);
  };
  const press = (ms: number) => { fire("pointerdown"); wait(ms); fire("pointerup"); fire("click"); };
  return { press, opened: () => opened, listeners: () => kept.length };
}

test("with no key, a tap and a held press on the paperclip both open the picker", () => {
  const page = paperclipPage(false);
  assert.equal(page.listeners(), 0, "nothing of speech to text is on the page");
  page.press(80);
  assert.equal(page.opened(), 1, "a tap opens the picker");
  page.press(1500);
  assert.equal(page.opened(), 2, "and so does a press held past the hold's time");
  // with a key, the held press listens instead and only the tap opens the picker
  const armed = paperclipPage(true);
  armed.press(80);
  armed.press(1500);
  assert.equal(armed.opened(), 1);
});
