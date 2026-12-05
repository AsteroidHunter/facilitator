// Control + Shift + ' and ; step the board's ticket list to the next or previous
// section, as they do the phone's card list. The Mac page's own key handlers and
// its setView are cut out of index.html as shipped (see hotkey-pages.cts) and run
// over card-logic.js as shipped; only the drawing of the list is a spy. No
// browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { macPage, between }: import("./hotkey-pages.cts").Api = require("./hotkey-pages.cts");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const MAC = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const VIEWS = ["todo", "docked", "deferred", "done"];
const NEXT = "ctrl+shift+'", PREVIOUS = "ctrl+shift+;";

// the Mac page with its list on show at `view`
function board(view = "todo") {
  const f = macPage() as MacListSectionKeysBoard, drawn: [string, boolean][] = [];
  Object.assign(f.ctx, {
    cancelAutoNext() {}, paintViewTabs() {}, apply() {},
    moveTicketSheet: (v: string, animate: boolean) => drawn.push([v, animate]),
  });
  vm.runInContext(between(MAC, "function setView(v){", '{\n  document.getElementById("tv-todo")'), f.ctx);
  f.ctx.setTicketViewOf("one", view);
  f.drawn = drawn;
  f.view = () => f.ctx.curView();
  return f;
}

test("next and previous step through the four sections, as a tap on a name does", () => {
  for (const [key, step] of [[NEXT, 1], [PREVIOUS, -1]] as [string, number][]) {
    for (const start of VIEWS) {
      const target = VIEWS[VIEWS.indexOf(start) + step];
      if (!target) continue;
      const keyed = board(start), tapped = board(start);
      const { e } = keyed.press("board", key);
      tapped.ctx.setView(target);
      assert.equal(e.defaultPrevented, true, `${start} ${key}`);
      assert.equal(keyed.view(), target, `${start} ${key}`);
      assert.deepEqual(keyed.drawn, tapped.drawn, `${start} ${key} travels as a tap does`);
      assert.deepEqual(keyed.drawn, [[target, true]]);
    }
  }
});

test("three presses cross the whole list and three of the other bring it back", () => {
  const f = board("todo"), seen: string[] = [];
  for (let i = 0; i < 3; i++) { f.press("board", NEXT); seen.push(f.view()); }
  for (let i = 0; i < 3; i++) { f.press("board", PREVIOUS); seen.push(f.view()); }
  assert.deepEqual(seen, ["docked", "deferred", "done", "deferred", "docked", "todo"]);
});

test("at Doing the previous key and at Done the next key do nothing and never wrap", () => {
  for (const [start, key] of [["todo", PREVIOUS], ["done", NEXT]]) {
    const f = board(start);
    for (let i = 0; i < 3; i++) {
      const { e } = f.press("board", key);
      assert.equal(e.defaultPrevented, true, "the key is taken, as the faded name still takes its click");
    }
    assert.equal(f.view(), start);
    assert.deepEqual(f.drawn, []);
  }
});

test("the keys step the list from nothing focused, the reply box and the title", () => {
  for (const place of ["board", "composer", "title"]) {
    for (const [key, to] of [[NEXT, "deferred"], [PREVIOUS, "todo"]]) {
      const f = board("docked");
      const { e } = f.press(place, key);
      assert.equal(f.view(), to, `${place} ${key}`);
      assert.equal(e.defaultPrevented, true, `${place} ${key} was left to the box`);
    }
  }
});

test("a button focused on the card, the small card clicked into and no card selected still step the list", () => {
  for (const place of ["card button", "small card clicked"]) {
    const f = board("docked");
    f.press(place, NEXT);
    assert.equal(f.view(), "deferred", place);
  }
  const f = board("todo");
  f.ctx.selectedId = null;
  f.press("board", NEXT);
  assert.equal(f.view(), "docked");
});

test("a box that is not the card's own keeps the keys", () => {
  for (const place of ["small card box", "small card title", "goal editor", "file editor", "another card's title"]) {
    for (const key of [NEXT, PREVIOUS]) {
      const f = board("docked");
      const { e } = f.press(place, key);
      assert.equal(f.view(), "docked", `${place} ${key}`);
      assert.equal(e.defaultPrevented, false, `${place} ${key} was taken from the box`);
      assert.deepEqual(f.drawn, []);
    }
  }
});

test("with the list put away the keys do nothing and are not taken", () => {
  for (const place of ["board", "composer", "title"]) {
    for (const key of [NEXT, PREVIOUS]) {
      const f = board("docked");
      f.doc.byId("tickets")!.classList.add("region-off");
      const { e } = f.press(place, key);
      assert.equal(f.view(), "docked", `${place} ${key}`);
      assert.equal(e.defaultPrevented, false, `${place} ${key}`);
      assert.deepEqual(f.drawn, []);
    }
  }
  // and the same press steps it once the list is back
  const f = board("docked");
  f.doc.byId("tickets")!.classList.add("region-off");
  f.press("board", NEXT);
  f.doc.byId("tickets")!.classList.remove("region-off");
  f.press("board", NEXT);
  assert.equal(f.view(), "deferred");
});

test("an open picture, a new tab choosing its folder, a blank page and the settings leave the list alone", () => {
  const held: Record<string, (f: HotkeyPagesMac) => void> = {
    picture: f => { f.ctx.p3Zoom = {}; },
    "new tab": f => { f.ctx.draft = { screen: "home", from: "one" }; },
    settings: f => { f.ctx.setOpen = true; },
    "home page": f => { f.ctx.homeOpen = true; },
  };
  for (const [name, hold] of Object.entries(held)) {
    const f = board("docked");
    hold(f);
    const { e } = f.press("board", NEXT);
    assert.equal(f.view(), "docked", name);
    assert.equal(e.defaultPrevented, false, name);
  }
  const blank = macPage({ page: "blank" });
  assert.equal(blank.press("board", NEXT).e.defaultPrevented, false, "blank page");
});

test("Command, Option, a missing modifier or a repeat is nothing", () => {
  for (const over of [{ metaKey: true }, { altKey: true }, { repeat: true }, { shiftKey: false }, { ctrlKey: false }]) {
    for (const key of [NEXT, PREVIOUS]) {
      const f = board("docked");
      const { e } = f.press("board", key, over);
      assert.equal(f.view(), "docked", `${key} with ${Object.keys(over)}`);
      assert.equal(e.defaultPrevented, false);
    }
  }
});

test("each project keeps its own section, and the section chords and other keys are as they were", () => {
  const f = board("todo");
  f.press("board", NEXT);
  assert.equal(f.ctx.ticketViewOf("one"), "docked");
  assert.equal(f.ctx.ticketViewOf("two"), "todo");
  const chord = f.press("board", "ctrl+shift+]");
  assert.deepEqual(chord.calls, ["section c1 docked"]);
  assert.equal(f.view(), "docked", "a section chord moves the card, not the list");
  assert.deepEqual(f.press("board", "ctrl+shift+,").calls, []);
});

test("the table entry and the Mac action are the same ones the phone uses", () => {
  const f = board();
  assert.deepEqual(JSON.parse(JSON.stringify(f.ctx.cardShortcut({ key: "\"", code: "Quote", ctrlKey: true, shiftKey: true,
    metaKey: false, altKey: false, repeat: false, isComposing: false, defaultPrevented: false }))), { action: "drawerSection", value: 1 });
  assert.match(MAC, /drawerSection\(e, shortcut\)\{/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8"), /Only the phone's list answers them/);
});

// ---- Control + Shift + P: pin or unpin the card on screen ----------------------
// the real pin toggle (togglePin in card-logic.js) runs; only the request it
// sends is caught, in full, so the test sees which way it asked
const PIN = "ctrl+shift+p";
function pinning(f: HotkeyPagesMac) {
  const asked: string[] = [];
  f.ctx.fetch = (url: string, init?: { method?: string }) => { asked.push(String(url) + " " + (init && init.method)); return new Promise(() => {}); };
  return asked;
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("control shift P is the pin key: the table names it for the card and the small card, and Command, Option and a repeat are not it", () => {
  const f = board();
  const key = { key: "P", code: "KeyP", ctrlKey: true, shiftKey: true, metaKey: false, altKey: false, repeat: false,
    isComposing: false, defaultPrevented: false };
  assert.deepEqual(plain(f.ctx.cardShortcut(key)), { action: "pin", value: true });
  assert.deepEqual(plain(f.ctx.cardShortcut({ ...key, key: "p" })), { action: "pin", value: true }, "caps lock off");
  // a layout that types another letter on that key still has it
  assert.deepEqual(plain(f.ctx.cardShortcut({ ...key, key: "з" })), { action: "pin", value: true });
  assert.deepEqual(plain(f.ctx.cardShortcut(key, "mini")), { action: "pin", value: true }, "the small card's own set lacks the pin key");
  // a key the composer's editor already cancelled on its way up still counts, as the section chords do
  assert.deepEqual(plain(f.ctx.cardShortcut({ ...key, defaultPrevented: true })), { action: "pin", value: true });
  for (const scope of ["card", "mini"]) {
    for (const over of [{ metaKey: true }, { altKey: true }, { repeat: true }, { isComposing: true },
                        { shiftKey: false }, { ctrlKey: false }]) {
      assert.notEqual(f.ctx.cardShortcut({ ...key, ...over }, scope)?.action, "pin", `${scope} ${JSON.stringify(over)}`);
    }
  }
  // the neighbours are as they were
  assert.equal(f.ctx.cardShortcut({ ...key, key: "M", code: "KeyM" })?.action, "diagnostic");
  assert.equal(f.ctx.cardShortcut({ ...key, key: "W", code: "KeyW" })?.action, "bubble");
});

test("the key pins the card on screen, and on a pinned card it unpins, as the pin's own click does", () => {
  for (const place of ["board", "card button", "copy button", "sent box button", "section name"]) {
    const f = board(), asked = pinning(f);
    const { e } = f.press(place, PIN);
    assert.deepEqual(asked, ["/pin?box=c1&v=1 POST"], `${place} did not pin`);
    assert.equal(e.defaultPrevented, true, `${place}: the key was left to the browser`);
    const g = board(), again = pinning(g);
    g.ctx.lastState.boxes[0].pinnedTs = 123;
    g.press(place, PIN);
    assert.deepEqual(again, ["/pin?box=c1&v=0 POST"], `${place} did not unpin`);
  }
  // the same request the pin's click makes
  const f = board(), keyed = pinning(f);
  f.press("board", PIN);
  const g = board(), byClick = pinning(g);
  g.ctx.togglePin("c1");
  assert.deepEqual(keyed, byClick);
});

test("a card browsed to with the arrows, not selected, is the card the key pins", () => {
  const f = board(), asked = pinning(f);
  f.ctx.browsing = true;
  f.ctx.selectedId = "c2";
  f.press("board", PIN);
  assert.deepEqual(asked, ["/pin?box=c2&v=1 POST"]);
});

test("a card in Done is not pinned by the key, and a card the board has not made yet keeps its pin for later", () => {
  const f = board(), asked = pinning(f);
  Object.assign(f.ctx.lastState.boxes[0], { done: true, state: "done" });
  f.press("board", PIN);
  assert.deepEqual(asked, [], "a card in Done cannot be pinned");
  // not made yet: the pin waits on the device (standHold), nothing is asked of the board
  const g = board(), sent = pinning(g), kept: unknown[] = [];
  g.ctx.standKeep = (stand: string, change: (kept: { later?: unknown[] }) => void) => { const k: { later?: unknown[] } = {}; change(k); kept.push([stand, k.later]); };
  g.ctx.lastState.boxes.push({ id: "p~new", project: "one", bucket: "meta", state: "new" });
  g.ctx.els["p~new"] = g.a.el;
  g.ctx.selectedId = "p~new";
  g.press("board", PIN);
  assert.deepEqual(sent, [], "a request went to a card the board has not made");
  assert.deepEqual(plain(kept), [["p~new", [{ kind: "pin", id: "p~new", args: ["pin", true] }]]]);
});

test("typing in the card's box or renamed title pins it, and the box keeps its words", () => {
  for (const place of ["composer", "title"]) {
    const f = board(), asked = pinning(f);
    f.a.parts.ta.value = "a half-written reply";
    const { e, calls } = f.press(place, PIN);
    assert.deepEqual(asked, ["/pin?box=c1&v=1 POST"], `${place} did not pin`);
    assert.deepEqual(calls, [], `${place} did something else`);
    assert.equal(e.defaultPrevented, true, `${place}: the key was left to the box, which selects a line up with it`);
    assert.equal(f.a.parts.ta.value, "a half-written reply", `${place}: the words changed`);
    const g = board(), again = pinning(g);
    g.ctx.lastState.boxes[0].pinnedTs = 123;
    g.press(place, PIN);
    assert.deepEqual(again, ["/pin?box=c1&v=0 POST"], `${place} did not unpin`);
  }
});

test("typing in the small card's box or title pins the card it shows, and its own words stay", () => {
  for (const place of ["small card box", "small card title"]) {
    const f = board(), asked = pinning(f);
    f.mta.value = "a half-written note";
    const { e, calls } = f.press(place, PIN);
    assert.deepEqual(asked, ["/pin?box=m1&v=1 POST"], `${place} did not pin`);
    assert.deepEqual(calls, [], `${place} did something else`);
    assert.equal(e.defaultPrevented, true, `${place}: the key was left to the box`);
    assert.equal(e.cancelBubble, true, `${place}: the key went on to the large card`);
    assert.equal(f.mta.value, "a half-written note", `${place}: the words changed`);
    assert.deepEqual(f.sent, [], `${place}: something was sent`);
    const g = board(), again = pinning(g);
    g.ctx.lastState.boxes.find((b: { id: string }) => b.id === "m1").pinnedTs = 123;
    g.press(place, PIN);
    assert.deepEqual(again, ["/pin?box=m1&v=0 POST"], `${place} did not unpin`);
  }
  // clicked into with nothing typed, it is the small card's as well
  const f = board(), asked = pinning(f);
  f.press("small card clicked", PIN);
  assert.deepEqual(asked, ["/pin?box=m1&v=1 POST"]);
});

test("in any other field the key stays the field's own", () => {
  for (const place of ["goal editor", "file editor", "another card's title"]) {
    const f = board(), asked = pinning(f);
    const { e, calls } = f.press(place, PIN);
    assert.deepEqual(asked, [], `${place} pinned the card`);
    assert.deepEqual(calls, [], `${place} did something else`);
    assert.equal(e.defaultPrevented, false, `${place}: the key was taken from the field, which selects a line up with it`);
  }
});

test("with no card open, a picture, a new tab, the settings, the home page or a blank page, it does nothing and is left alone", () => {
  const held: Record<string, (f: HotkeyPagesMac) => void> = {
    "no card": f => { f.ctx.selectedId = null; },
    picture: f => { f.ctx.p3Zoom = {}; },
    "new tab": f => { f.ctx.draft = { screen: "home", from: "one" }; },
    settings: f => { f.ctx.setOpen = true; },
    "home page": f => { f.ctx.homeOpen = true; },
  };
  for (const place of ["board", "composer", "title"]) {
    for (const [name, hold] of Object.entries(held)) {
      const f = board(), asked = pinning(f);
      hold(f);
      const { e, calls } = f.press(place, PIN);
      assert.deepEqual(asked, [], `${place}, ${name}`);
      assert.deepEqual(calls, [], `${place}, ${name}`);
      assert.equal(e.defaultPrevented, false, `${place}, ${name}`);
    }
  }
  const blank = macPage({ page: "blank" }), asked = pinning(blank);
  assert.equal(blank.press("board", PIN).e.defaultPrevented, false, "blank page");
  assert.deepEqual(asked, []);
});

test("Command, Option, a missing modifier or a repeat is not the pin key", () => {
  for (const over of [{ metaKey: true }, { altKey: true }, { repeat: true }, { shiftKey: false }, { ctrlKey: false }]) {
    const f = board(), asked = pinning(f);
    const { e } = f.press("board", PIN, over);
    assert.deepEqual(asked, [], JSON.stringify(over));
    assert.equal(e.defaultPrevented, false, JSON.stringify(over));
  }
});

test("the other keys keep their jobs beside it: section chords, the bubbles and the list's section keys", () => {
  const f = board();
  assert.deepEqual(f.press("board", "ctrl+shift+]").calls, ["section c1 docked"]);
  assert.equal(f.press("board", NEXT).e.defaultPrevented, true);
  assert.deepEqual(f.press("board", "ctrl+shift+w").calls, []);
});
