// A press on a card's title in a message, without a browser: card-logic.js's window handler
// (installCardLinks) run against a small fake window. A tap with a finger opens the card whatever
// keys a keyboard paired with the phone holds down (with Control held there, every tap on a title
// once opened nothing); a mouse click with a key held is still left to the browser; and each press
// is told to the page with whether it opened and why not, in the words the board's log takes
// (linkpress, server.py).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const noop = () => {};
const sandbox: Record<string, any> = {
  document: { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {} },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", "card-logic.js"), "utf8"), sandbox);

interface Press { type: string; pointerType?: string; timeStamp: number; button?: number; ctrlKey?: boolean;
  metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; target?: unknown; prevented?: boolean; stopped?: boolean }

// a window with the handler on it, a title on the page naming card m12, and what the page heard
function page(options: { opens?: boolean; picked?: boolean } = {}) {
  const heard: Record<string, ((e: any) => void)[]> = {};
  const win = {
    addEventListener: (type: string, fn: (e: any) => void) => { (heard[type] ||= []).push(fn); },
    getSelection: () => ({ isCollapsed: !options.picked, anchorNode: "words" }),
  };
  const link = { dataset: { card: "m12" }, contains: (node: unknown) => node === "words" };
  const title = { closest: (sel: string) => sel.startsWith(".cardlink") ? link : null };
  const opened: string[] = [], told: [string, Record<string, unknown>][] = [];
  sandbox.__open = (id: string) => { opened.push(id); return options.opens !== false; };
  sandbox.__told = (id: string, press: Record<string, unknown>) => { told.push([id, { ...press }]); };
  vm.runInContext("cardLinkOpen = globalThis.__open; cardLinkPressed = globalThis.__told;", sandbox);
  sandbox.installCardLinks(win);
  const fire = (e: Press) => {
    const event = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: title,
      preventDefault() { event.prevented = true; }, stopImmediatePropagation() { event.stopped = true; }, ...e } as Press &
      { preventDefault: () => void; stopImmediatePropagation: () => void };
    for (const fn of heard[e.type] || []) fn(event);
    return event;
  };
  return { fire, opened, told };
}

test("a finger's tap opens the card with Control, Command, Shift or Option held on a paired keyboard", () => {
  for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"] as const) {
    const p = page();
    const click = p.fire({ type: "click", pointerType: "touch", timeStamp: 100, [key]: true });
    assert.deepEqual(p.opened, ["m12"], key);
    assert.ok(click.prevented && click.stopped, `${key}: the tap is the link's, and no other handler takes it`);
    assert.deepEqual(p.told, [["m12", { opened: true, why: "", keys: key.slice(0, -3), finger: true }]], key);
  }
  const several = page();
  several.fire({ type: "click", pointerType: "touch", timeStamp: 100, ctrlKey: true, shiftKey: true });
  assert.deepEqual(several.opened, ["m12"]);
  assert.equal(several.told[0][1].keys, "several");
});

test("a click that does not say what made it is a finger's when a finger was just let go (Safari's click)", () => {
  const p = page();
  p.fire({ type: "pointerup", pointerType: "touch", timeStamp: 1000 });
  p.fire({ type: "click", timeStamp: 1040, ctrlKey: true });
  assert.deepEqual(p.opened, ["m12"], "a tap with Control held after a touch's lift opens the card");
  assert.equal(p.told[0][1].finger, true);
  const pen = page();
  pen.fire({ type: "pointerup", pointerType: "pen", timeStamp: 1000 });
  pen.fire({ type: "click", timeStamp: 1300, ctrlKey: true });
  assert.deepEqual(pen.opened, ["m12"]);
  // a click that names the mouse just after a finger was let go is still the finger's
  const named = page();
  named.fire({ type: "pointerup", pointerType: "touch", timeStamp: 1000 });
  named.fire({ type: "click", pointerType: "mouse", timeStamp: 1030, ctrlKey: true });
  assert.deepEqual(named.opened, ["m12"], "the lift says what made the click");
  assert.equal(named.told[0][1].finger, true);
  // long after the finger was let go, a click with a key held is not the finger's
  const late = page();
  late.fire({ type: "pointerup", pointerType: "touch", timeStamp: 1000 });
  late.fire({ type: "click", timeStamp: 2500, ctrlKey: true });
  assert.deepEqual(late.opened, []);
  // nor after a mouse's lift
  const mouse = page();
  mouse.fire({ type: "pointerup", pointerType: "mouse", timeStamp: 1000 });
  mouse.fire({ type: "click", timeStamp: 1010, ctrlKey: true });
  assert.deepEqual(mouse.opened, []);
});

test("a mouse click with a key held is still the browser's, and is told as keys", () => {
  for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"] as const) {
    const p = page();
    const click = p.fire({ type: "click", pointerType: "mouse", timeStamp: 100, [key]: true });
    assert.deepEqual(p.opened, [], key);
    assert.ok(!click.prevented && !click.stopped, `${key}: the click is left to the page and the browser`);
    assert.equal(p.told[0][1].why, "keys", key);
    assert.equal(p.told[0][1].finger, false, key);
  }
});

test("a plain click or tap opens the card, as before", () => {
  for (const pointerType of ["mouse", "touch", ""]) {
    const p = page();
    const click = p.fire({ type: "click", pointerType, timeStamp: 100 });
    assert.deepEqual(p.opened, ["m12"], pointerType || "no pointer named");
    assert.ok(click.prevented && click.stopped);
    assert.deepEqual(p.told, [["m12", { opened: true, why: "", keys: "", finger: pointerType === "touch" }]]);
  }
  // another button than the first is not a press, and nothing is told
  const right = page();
  right.fire({ type: "click", pointerType: "mouse", timeStamp: 100, button: 2 });
  assert.deepEqual(right.opened, []);
  assert.deepEqual(right.told, []);
});

test("a drag that picked the title's words is a pick, and a card the page cannot open is told so", () => {
  const picked = page({ picked: true });
  const click = picked.fire({ type: "click", pointerType: "touch", timeStamp: 100, ctrlKey: true });
  assert.deepEqual(picked.opened, []);
  assert.ok(!click.prevented);
  assert.equal(picked.told[0][1].why, "picked");
  const refused = page({ opens: false });
  refused.fire({ type: "click", pointerType: "touch", timeStamp: 100 });
  assert.deepEqual(refused.opened, ["m12"], "asked to open it");
  assert.deepEqual(refused.told[0][1], { opened: false, why: "page", keys: "", finger: true });
});

test("a press is put in the words the board's log takes, and an id it would refuse is not sent", () => {
  const report = (id: string, press: Record<string, unknown>) => {
    const r = sandbox.cardLinkPressReport(id, press);
    return r === null ? null : { ...r };
  };
  assert.deepEqual(report("m2721", { opened: false, why: "keys", keys: "ctrl", finger: false }),
    { kind: "linkpress", box: "m2721", open: "no", why: "keys", keys: "ctrl", finger: "no" });
  assert.deepEqual(report("m12", { opened: true, why: "", keys: "", finger: true }),
    { kind: "linkpress", box: "m12", open: "yes", why: "none", keys: "none", finger: "yes" });
  assert.deepEqual(report("1.1", { opened: true, why: "", keys: "several", finger: true }),
    { kind: "linkpress", box: "1.1", open: "yes", why: "none", keys: "several", finger: "yes" });
  assert.deepEqual(report("m12", { opened: true, why: "", keys: "", finger: false, from: "box" }),
    { kind: "linkpress", box: "m12", open: "yes", why: "none", keys: "none", finger: "no", from: "box" });
  assert.equal(report("m1\" onclick", { opened: true, why: "", keys: "", finger: true }), null);
  assert.equal(report("https://example.org", { opened: true, why: "", keys: "", finger: true }), null);
  assert.equal(report("m" + "1".repeat(40), { opened: true, why: "", keys: "", finger: true }), null);
});
