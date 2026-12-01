// With the phone's card list out, a chord the list does not answer itself does
// what it does with the list shut (the list's keydown listener in m.html hands
// it to the page's own action table). Five such keys used to do nothing there:
// Command + T, Control + Shift + up and down, Control + Shift + Enter, Control + R
// and Control + U. Control + Enter alone is the system's and does nothing in the
// list. The list's own keys, its plain keys and the settings drawer
// are as they were. The page's real listeners run in a VM (hotkey-pages.cts);
// no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { phonePage }: import("./hotkey-pages.cts").Api = require("./hotkey-pages.cts");

const FIXED: [string, string[]][] = [
  ["cmd+t", ["create"]],
  ["ctrl+shift+up", ["history c1 1"]],
  ["ctrl+shift+enter", ["advance c1"]],
  ["ctrl+r", ["browse c2", "ticket in view c2"]],
  ["ctrl+u", ["fetch /testing?box=c1 POST"]],
];

test("the five chords the list has no entry for do what they do with the list shut, once", () => {
  for (const place of ["card list", "card list button"]) {
    for (const [key, want] of FIXED) {
      const f = phonePage();
      const { e, calls } = f.press(place, key);
      assert.deepEqual(calls, want, `${place} ${key}`);
      assert.equal(e.defaultPrevented, true, `${place} ${key}`);
      // and with the list shut the same key does the same
      const g = phonePage();
      assert.deepEqual(g.press("card", key).calls.filter(c => !c.startsWith("ticket")), want.filter(c => !c.startsWith("ticket")), `${key} with the list shut`);
    }
  }
});

test("Control + Enter alone does nothing with the list out or shut, and is left uncancelled", () => {
  for (const place of ["card list", "card list button", "card"]) {
    const f = phonePage();
    const { e, calls } = f.press(place, "ctrl+enter");
    assert.deepEqual(calls, [], place);
    assert.equal(e.defaultPrevented, false, place);
  }
});

test("the list stays out for the keys that do not leave the card list", () => {
  for (const key of ["ctrl+shift+up", "ctrl+shift+enter", "ctrl+r", "ctrl+u"]) {
    const f = phonePage();
    f.press("card list", key);
    assert.equal(f.ctx.drawerOpen(), true, key);
  }
  // Command + T opens the new card, which the list goes down for, as it does with a tap
  const f = phonePage();
  f.press("card list", "cmd+t");
  assert.equal(f.ctx.drawerOpen(), false);
});

test("the list's own keys answer as they did", () => {
  const cases: [string, string[]][] = [
    ["cmd+2", ["tab two"]],
    ["ctrl+shift+right", ["navigate 1", "ticket in view c1"]],
    ["ctrl+s", ["scroll"]],
    ["ctrl+shift+]", ["section c1 docked"]],
    ["ctrl+shift+'", ["view docked"]],
    ["down", ["browse c2", "ticket in view c2"]],
    ["escape", ["hide"]],
    ["ctrl+shift+,", ["hide"]],
  ];
  for (const [key, want] of cases) {
    const f = phonePage();
    const { calls } = f.press("card list", key);
    assert.deepEqual(calls, want, key);
  }
});

test("plain left, right and the bracket keys still do not reach the card with the list out", () => {
  for (const key of ["right", "]"]) {
    const f = phonePage();
    const { e, calls } = f.press("card list", key);
    assert.deepEqual(calls, [], key);
    assert.equal(e.defaultPrevented, false, key);
  }
});

test("the settings drawer keeps every key, the five included", () => {
  for (const place of ["settings", "settings field"]) {
    for (const key of ["cmd+t", "ctrl+shift+up", "ctrl+shift+enter", "ctrl+r", "ctrl+u", "cmd+2", "ctrl+shift+]", "ctrl+s"]) {
      const f = phonePage();
      const { calls } = f.press(place, key);
      assert.deepEqual(calls, [], `${place} ${key}`);
    }
  }
});

test("the home page has no card list and keeps the card keys off", () => {
  for (const key of ["cmd+t", "ctrl+shift+up", "ctrl+shift+enter", "ctrl+r", "ctrl+u"]) {
    const f = phonePage();
    assert.deepEqual(f.press("home", key).calls, [], key);
  }
  assert.deepEqual(phonePage().press("home", "cmd+2").calls, ["tab two"]);
});

// ---- Control + Shift + P: pin or unpin the card on screen ----------------------
// the real pin toggle (togglePin in card-logic.js) runs, as the hold menu's Pin
// does; only the request it sends is caught, in full
const PIN = "ctrl+shift+p";
function pinning(f: HotkeyPagesPhone) {
  const asked: string[] = [];
  f.ctx.fetch = (url: string, init?: { method?: string }) => { asked.push(String(url) + " " + (init && init.method)); return new Promise(() => {}); };
  return asked;
}

test("the key pins the card on screen and unpins a pinned one, with the list shut or out, as the hold menu does", () => {
  for (const place of ["card", "card button", "copy button", "card list", "card list button"]) {
    const f = phonePage(), asked = pinning(f);
    const { e } = f.press(place, PIN);
    assert.deepEqual(asked, ["/pin?box=c1&v=1 POST"], `${place} did not pin`);
    assert.equal(e.defaultPrevented, true, `${place}: the key was left to the browser`);
    const g = phonePage(), again = pinning(g);
    g.ctx.lastState.boxes[0].pinnedTs = 123;
    g.press(place, PIN);
    assert.deepEqual(again, ["/pin?box=c1&v=0 POST"], `${place} did not unpin`);
  }
  const f = phonePage(), keyed = pinning(f);
  f.press("card", PIN);
  const g = phonePage(), byMenu = pinning(g);
  g.ctx.setPin("c1", true);
  assert.deepEqual(keyed, byMenu, "the key asks for what the hold menu's Pin asks for");
});

test("with the list out the key pins and leaves the list out", () => {
  const f = phonePage();
  pinning(f);
  f.press("card list", PIN);
  assert.equal(f.ctx.drawerOpen(), true);
});

test("a card in Done is not pinned, and one the board has not made yet keeps its pin for later", () => {
  const f = phonePage(), asked = pinning(f);
  Object.assign(f.ctx.lastState.boxes[0], { done: true, state: "done" });
  f.press("card", PIN);
  assert.deepEqual(asked, []);
  const g = phonePage(), sent = pinning(g), kept: unknown[] = [];
  g.ctx.standKeep = (stand: string, change: (kept: { later?: unknown[] }) => void) => { const k: { later?: unknown[] } = {}; change(k); kept.push([stand, k.later]); };
  g.ctx.lastState.boxes.push({ id: "p~new", project: "one", bucket: "meta", state: "new" });
  g.ctx.els["p~new"] = g.a.el;
  g.ctx.selectedId = "p~new";
  g.press("card", PIN);
  assert.deepEqual(sent, []);
  assert.deepEqual(JSON.parse(JSON.stringify(kept)), [["p~new", [{ kind: "pin", id: "p~new", args: ["pin", true] }]]]);
});

test("typing in the reply box or a renamed title pins the card, with the list shut or out, and the box keeps its words", () => {
  for (const place of ["composer", "title"]) {
    const f = phonePage(), asked = pinning(f);
    f.a.parts.ta.value = "a half-written reply";
    const { e, calls } = f.press(place, PIN);
    assert.deepEqual(asked, ["/pin?box=c1&v=1 POST"], `${place} did not pin`);
    assert.deepEqual(calls, [], `${place} did something else`);
    assert.equal(e.defaultPrevented, true, `${place}: the key was left to the field, which selects a line up with it`);
    assert.equal(f.a.parts.ta.value, "a half-written reply", `${place}: the words changed`);
    const g = phonePage(), again = pinning(g);
    g.ctx.lastState.boxes[0].pinnedTs = 123;
    g.press(place, PIN);
    assert.deepEqual(again, ["/pin?box=c1&v=0 POST"], `${place} did not unpin`);
  }
  // the list out, the reply box still holding the caret
  const f = phonePage(), asked = pinning(f);
  f.ctx.showMenu(f.tickets);
  f.a.parts.ta.focus();
  const { e } = f.send(f.a.parts.ta, PIN);
  assert.deepEqual(asked, ["/pin?box=c1&v=1 POST"], "the list out, the reply box did not pin");
  assert.equal(e.defaultPrevented, true);
  assert.equal(f.ctx.drawerOpen(), true, "the list was put away");
});

test("in the settings' fields the key stays the field's own", () => {
  const f = phonePage(), asked = pinning(f);
  const { e, calls } = f.press("settings field", PIN);
  assert.deepEqual(asked, []);
  assert.deepEqual(calls, []);
  assert.equal(e.defaultPrevented, false, "the settings field's key was taken");
});

test("with no card open, the settings out, the home page up or a swipe under way it does nothing and is left alone", () => {
  const held: Record<string, [string, (f: HotkeyPagesPhone) => void]> = {
    "no card": ["card", f => { f.ctx.selectedId = null; }],
    settings: ["settings", () => {}],
    home: ["home", () => {}],
    swipe: ["card", f => { f.doc.body.classList.add("carddrag"); }],
    "swipe, reply box": ["composer", f => { f.doc.body.classList.add("carddrag"); }],
  };
  for (const [name, [place, hold]] of Object.entries(held)) {
    const f = phonePage(), asked = pinning(f);
    hold(f);
    const { e, calls } = f.press(place, PIN);
    assert.deepEqual(asked, [], name);
    assert.deepEqual(calls, [], name);
    assert.equal(e.defaultPrevented, false, name);
  }
});

test("Command, Option, a missing modifier or a repeat is not the pin key", () => {
  for (const over of [{ metaKey: true }, { altKey: true }, { repeat: true }, { shiftKey: false }, { ctrlKey: false }]) {
    const f = phonePage(), asked = pinning(f);
    const { e } = f.press("card", PIN, over);
    assert.deepEqual(asked, [], JSON.stringify(over));
    assert.equal(e.defaultPrevented, false, JSON.stringify(over));
  }
});
