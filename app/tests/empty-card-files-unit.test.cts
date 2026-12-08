// A new card holding a file is never asked for as empty, whatever happened to the row
// that drew the file, and one left truly empty still goes (handMadeHolds, trayDrop,
// trayUnpark, trayCarry, standLanded and the sends that wait on their files in
// card-logic.js). The tray is the real one, loaded with card-markdown.js and card-logic.js
// in a sandbox: its squares are stand-in elements and its uploads go to a stand-in
// XMLHttpRequest that never answers, the way a picture stays on its way over a dead link.
//
// The phone took a new card's row down while its picture was still on its way (the
// upload was let go and the card was asked for in the same moment, Dec 7 10:13 AM): the
// empty card check read only the row's tray, so the card counted as empty and the
// board deleted it. A card's files now count wherever they are: in its row, waiting for
// the row built again, or with a send that waits on them. A card whose row was built
// again with them is judged at the reader's next leaving of it, whatever order the reader
// takes: emptied there it goes, still holding something it stays.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test, beforeEach }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(APP, name), "utf8");
const noop = () => {};
const store = new Map<string, string>();
const asked: { url: string; init: { method?: string } }[] = [];
const uploads: { url: string; aborted: boolean }[] = [];

// an element as far as the tray reads one: classes, children, attributes, listeners
function fake(tag = "div"): any {
  const el: any = {
    tagName: tag.toUpperCase(), children: [] as any[], parent: null, style: { setProperty: noop, removeProperty: noop },
    dataset: {}, className: "", textContent: "", innerHTML: "", attrs: {} as Record<string, string>, on: {} as Record<string, ((e: unknown) => void)[]>,
    offsetHeight: 0, isConnected: true,
    append(...kids: any[]) { for (const kid of kids) el.appendChild(kid); },
    appendChild(kid: any) { if (kid.parent) kid.remove(); kid.parent = el; el.children.push(kid); return kid; },
    insertBefore(kid: any, ref: any) {
      if (kid.parent) kid.remove();
      kid.parent = el;
      const at = el.children.indexOf(ref);
      el.children.splice(at < 0 ? el.children.length : at, 0, kid);
      return kid;
    },
    remove() { if (el.parent) { el.parent.children = el.parent.children.filter((c: any) => c !== el); el.parent = null; } },
    setAttribute(name: string, value: unknown) { el.attrs[name] = String(value); },
    removeAttribute(name: string) { delete el.attrs[name]; },
    getAttribute(name: string) { return name in el.attrs ? el.attrs[name] : null; },
    addEventListener(type: string, fn: (e: unknown) => void) { (el.on[type] ||= []).push(fn); },
    click() { for (const fn of el.on.click || []) fn({ stopPropagation: noop }); },
    querySelectorAll(selector: string) {
      const cls = selector.replace(/^\./, ""), out: any[] = [];
      const walk = (node: any) => { for (const child of node.children) { if (child.classList.contains(cls)) out.push(child); walk(child); } };
      walk(el);
      return out;
    },
    querySelector(selector: string) {
      const found = el.querySelectorAll(selector)[0];
      if (found) return found;
      // the progress ring is written as markup: its arc is one more element
      if (selector === ".arc" && /class="arc"/.test(el.innerHTML)) { const arc = fake("circle"); arc.className = "arc"; el.appendChild(arc); return arc; }
      return null;
    },
    animate() { return { finished: Promise.resolve(), cancel: noop }; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; },
  };
  el.classList = {
    contains: (c: string) => el.className.split(/\s+/).includes(c),
    add: (...cs: string[]) => { for (const c of cs) if (!el.classList.contains(c)) el.className = (el.className + " " + c).trim(); },
    remove: (...cs: string[]) => { el.className = el.className.split(/\s+/).filter((c: string) => !cs.includes(c)).join(" "); },
    toggle: (c: string, on?: boolean) => { if (on ?? !el.classList.contains(c)) el.classList.add(c); else el.classList.remove(c); },
  };
  return el;
}
class FakeUpload {
  rec = { url: "", aborted: false };
  upload: Record<string, unknown> = {};
  open(_method: string, url: string) { this.rec.url = url; uploads.push(this.rec); }
  send() {}
  abort() { this.rec.aborted = true; }
}

const sandbox: DraftStoreSandbox = {
  document: { createElement: fake, createElementNS: (_ns: string, tag: string) => fake(tag), getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: fake("body") },
  addEventListener: noop, removeEventListener: noop,
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, navigator: {}, location: {},
  getComputedStyle: () => ({ paddingTop: "0px", paddingBottom: "0px" }),
  crypto: { randomUUID: () => "op-" + Math.random().toString(16).slice(2) },
  Image: function Image() { return fake("img"); },
  URL: { createObjectURL: () => "blob:fixture", revokeObjectURL: noop },
  XMLHttpRequest: FakeUpload,
  AbortSignal,
  localStorage: {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  fetch: (url: string, init: { method?: string }) => { asked.push({ url, init }); return Promise.resolve({ ok: true, status: 200 }); },
  poll: noop,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-markdown.js"), sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const S = sandbox;
const run = (code: string) => vm.runInContext(code, sandbox);

// a card's row as both pages build it, as far as the tray and the empty card check read one
function row(id: string) {
  const el = { ta: { value: "" }, titleEl: { isContentEditable: false, textContent: "" }, tray: fake("div"),
    trayItems: [] as any[], trayHold: null, sentItems: [] as unknown[], sentHeld: [] as unknown[], tick: noop };
  S.els[id] = el;
  return el;
}
// the page taking the row down, as the phone's dropCard does: its uploads let go, the row gone
function takeDown(id: string) {
  S.trayDrop(S.els[id]);
  delete S.els[id];
}
// the page building the card's row again from the board's record, as both pages' makeBox do
function rebuild(id: string) {
  const el = row(id);
  S.trayUnpark(el, id);
  S.draftRestore(el, id);
  return el;
}
const cross = (it: any) => it.sq.children.find((c: any) => c.classList.contains("tsqx")).click();
const picture = () => ({ name: "screenshot.png", type: "image/png", size: 109425 });
const settle = () => new Promise(resolve => setImmediate(resolve));
const discards = () => asked.filter(a => a.url.startsWith("/discard")).map(a => decodeURIComponent(a.url.split("box=")[1]));

beforeEach(() => {
  store.clear();
  asked.length = 0;
  uploads.length = 0;
  S.els = {};
  S.macPhoneInactive = false;
  run("handMade.clear(); OUTBOX.length = 0; if (typeof trayParked !== 'undefined') trayParked.clear(); if (typeof handMadeAway !== 'undefined') handMadeAway.clear()");
});

test("a new card whose picture is on its way is kept when its row is taken down and the card is left", async () => {
  row("m2951");
  S.handMadeNote("m2951");
  S.trayAdd("m2951", [picture()]);
  assert.equal(uploads.length, 1, "the picture did not start up");
  takeDown("m2951");
  assert.equal(uploads[0].aborted, true, "taking the row down let the upload go");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), [], "the card holding a picture was asked for as empty");
});

test("the files a card holds count whatever state they are in, and a truly empty card still goes", async () => {
  for (const [id, state] of [["m1", "up"], ["m2", "wait"], ["m3", "failed"], ["m4", "refused"]]) {
    const el = row(id);
    S.handMadeNote(id);
    S.trayAdd(id, [picture()]);
    el.trayItems[0].state = state;
    takeDown(id);
  }
  row("m5");
  S.handMadeNote("m5");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m5"]);
});

test("a file taken out with the cross leaves the card empty, and it goes as before", async () => {
  const el = row("m7");
  S.handMadeNote("m7");
  S.trayAdd("m7", [picture()]);
  S.trayRemove(el, el.trayItems[0]);
  assert.equal(uploads[0].aborted, true);
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m7"]);
});

test("a file put in a card before the board made it counts for the board's card", async () => {
  const stand = "p~3e8b1c47-9a02-4d6f-b5c8-1f7e2a90d364";
  const el = row(stand);
  S.handMadeNote(stand);
  S.trayAdd(stand, [picture()]);
  // the board's answer lands: the stand-in's row and record become the board's card
  run(`standLanded(${JSON.stringify(stand)}, "m9"); handMade.delete(${JSON.stringify(stand)}); handMadeNote("m9")`);
  S.els.m9 = el; delete S.els[stand];
  takeDown("m9");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), [], "the card's picture was left with its stand-in's id");
});

test("a picture put in the board's own copy goes on in the row the card keeps", async () => {
  const copy = row("m11"), kept = fake("div");
  S.trayAdd("m11", [picture()]);
  const it = copy.trayItems[0];
  const keptRow = { ...row("p~kept"), tray: kept };
  S.els["p~kept"] = keptRow;
  S.trayCarry(copy, keptRow);
  assert.equal(copy.trayItems.length, 0);
  assert.deepEqual(keptRow.trayItems, [it], "the file did not move to the row the card keeps");
  assert.equal(it.sq.parent, kept, "its square is not in the kept row's tray");
  takeDown("m11");
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].aborted, false, "taking the copy down let the moved upload go");
  // its cross is the kept row's own now
  cross(it);
  assert.equal(keptRow.trayItems.length, 0, "the moved square's cross did not take it out of the row it is in");
  assert.equal(uploads[0].aborted, true);
});

test("both pages carry the copy's files over before taking the copy down", () => {
  const body = (source: string, header: string) => {
    const from = source.indexOf(header);
    assert.ok(from >= 0, header);
    return source.slice(from, source.indexOf("\n}\n", from));
  };
  const phone = body(read("m.html"), "function landStand(op, rec, result){");
  assert.match(phone, /if \(els\[stand\]\) trayCarry\(els\[real\], els\[stand\]\);\s*dropCard\(real, true\);/);
  const board = body(read("index.html"), "function macCreateLanded(op, result){");
  assert.match(board, /trayCarry\(twin, els\[stand\]\);\s*trayDrop\(twin\);/);
});

test("a picture whose row was taken down as it uploaded stands in the row built again, not uploaded, and keeps the card", async () => {
  row("m21");
  S.handMadeNote("m21");
  S.trayAdd("m21", [picture()]);
  takeDown("m21");
  assert.equal(uploads[0].aborted, true, "taking the row down did not let the upload go");
  const again = rebuild("m21");
  assert.equal(again.trayItems.length, 1, "the row built again holds no picture");
  const it = again.trayItems[0];
  assert.equal(it.sq.parent, again.tray, "its square is not in the tray of the row built again");
  assert.equal(it.state, "failed");
  assert.ok(it.sq.classList.contains("failed") && it.sq.classList.contains("tappable"), "the square does not wear the mark to try again");
  // a tap tries it again: the board is asked how much of it landed
  it.face.click();
  assert.notEqual(it.state, "failed");
  assert.ok(asked.some(a => a.url.startsWith("/upload?op=")), "a tap on the square did not try the picture again");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), [], "the card holding a picture was asked for as empty");
});

// the moves between the take-down and the reader coming back to the card, in the orders the pages
// make them: the leavings each page judges at, with the cards on screen at each (handMadeLeave)
const ORDERS: [string, (id: string) => void][] = [
  // the reader goes straight back to the card when its row is built again
  ["straight back", id => { S.handMadeLeave(["3"]); rebuild(id); S.handMadeLeave([id]); }],
  // the Mac board: the take-down moves the reader off every card, and the reading that builds the row
  // again judges the cards at its end (apply calls handMadeMoved) before the reader picks the card
  ["the Mac board's reading", id => { S.handMadeLeave([]); rebuild(id); S.handMadeLeave([]); S.handMadeLeave([id]); }],
  // the phone: the row is built again while the reader looks at other cards, then the reader comes back
  ["other cards first", id => { S.handMadeLeave(["3"]); rebuild(id); S.handMadeLeave(["4"]); S.handMadeLeave(["3"]); S.handMadeLeave([id]); }],
];

test("a picture whose row was taken down, crossed out in the row built again, leaves the card empty, and it goes at the reader's next leaving, whatever the order", async () => {
  for (const [order, back] of ORDERS) {
    asked.length = 0;
    const id = "m22-" + order.replace(/\W+/g, "-");
    row(id);
    S.handMadeNote(id);
    S.trayAdd(id, [picture()]);
    takeDown(id);
    back(id);
    await settle();
    assert.deepEqual(discards(), [], order + ": the card holding a picture was asked for");
    const again = S.els[id];
    assert.equal(again.trayItems.length, 1, order + ": the row built again holds no picture");
    cross(again.trayItems[0]);
    assert.equal(again.trayItems.length, 0);
    S.handMadeLeave(["3"]);
    await settle();
    assert.deepEqual(discards(), [id], order + ": the emptied card was not asked for when the reader left it");
  }
});

test("a card whose row built again still holds the picture stays, whatever the order, and when the page goes away", async () => {
  for (const [order, back] of ORDERS) {
    asked.length = 0;
    const id = "m27-" + order.replace(/\W+/g, "-");
    row(id);
    S.handMadeNote(id);
    S.trayAdd(id, [picture()]);
    takeDown(id);
    back(id);
    S.handMadeLeave(["3"]);
    S.handMadeLeave([], null, true);
    await settle();
    assert.deepEqual(discards(), [], order + ": the card holding a picture was asked for");
  }
  // built again while the reader is elsewhere, and the page goes away before the reader is back
  row("m28");
  S.handMadeNote("m28");
  S.trayAdd("m28", [picture()]);
  takeDown("m28");
  rebuild("m28");
  S.handMadeLeave([], null, true);
  await settle();
  assert.deepEqual(discards(), [], "the card holding a picture was asked for as the page went away");
});

test("a picture in a row taken down before the board made the card stands in the board's card's row", async () => {
  const stand = "p~7d1e60aa-37b4-4d2c-9a43-52f0c1b6e8d3";
  row(stand);
  S.handMadeNote(stand);
  S.trayAdd(stand, [picture()]);
  takeDown(stand);
  run(`standLanded(${JSON.stringify(stand)}, "m23"); handMade.delete(${JSON.stringify(stand)}); handMadeNote("m23")`);
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), [], "the board's card holding a picture was asked for as empty");
  assert.equal(rebuild("m23").trayItems.length, 1, "the picture did not come to the board's card's row");
});

test("a send waiting on its picture keeps the card while it waits, whatever happened to the row", async () => {
  const el = row("m24");
  S.handMadeNote("m24");
  S.trayAdd("m24", [picture()]);
  S.outboxStart(el, "m24", "op-m24", "");   // the send press: the picture goes with the message, still on its way
  assert.equal(el.trayItems.length, 0);
  takeDown("m24");
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), [], "the card with a send waiting on its picture was asked for as empty");
});

test("a picture sent, the send taken back with its cross and the picture crossed out leaves the card empty, and it goes", async () => {
  const el = row("m25");
  S.handMadeNote("m25");
  S.trayAdd("m25", [picture()]);
  const rec = S.outboxStart(el, "m25", "op-m25", "");
  S.outboxReturn(el, "m25", S.outboxTakeBack(rec));   // the cross on the message waiting on its picture
  assert.equal(el.trayItems.length, 1, "the picture did not come back to the row");
  cross(el.trayItems[0]);
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m25"]);
});

test("a picture that went with its message, the message then taken back and its words cleared, leaves the card empty, and it goes", async () => {
  const el = row("m26");
  S.handMadeNote("m26");
  S.trayAdd("m26", [picture()]);
  S.trayLanded(el, el.trayItems[0], 200, { url: "/files/m26/screenshot.png" });   // stored on the board
  // the send, as both pages make it once its files are stored: the files leave the tray with the words
  S.trayTake(el);
  S.draftClear("m26");
  assert.equal(el.trayItems.length, 0);
  // the message is taken back: its words come back into the row, and the reader clears them
  el.ta.value = "";
  S.handMadeLeave([]);
  await settle();
  assert.deepEqual(discards(), ["m26"]);
});

test("both pages give a card's row built again its files before its kept draft", () => {
  const body = (source: string, header: string) => {
    const from = source.indexOf(header);
    assert.ok(from >= 0, header);
    return source.slice(from, source.indexOf("\n}\n", from));
  };
  assert.match(body(read("m.html"), "function makeBox(b){"), /trayUnpark\(card, b\.id\);\s*if \(!macHost\) draftRestore\(card, b\.id\);/);
  assert.match(body(read("index.html"), "function makeBox(b, i, state){"), /trayUnpark\(sentCard, b\.id\);\s*draftRestore\(sentCard, b\.id\);/);
});
