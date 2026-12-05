// A message sent with files still on their way leaves the row at once and goes to
// the board when its files are stored (card-logic.js: the sends that wait on their
// files, and the upload engine under them). The real script is run here against a
// small stand-in for the page, a fake XMLHttpRequest that the test answers by hand,
// and a store of the browser's kind that two "pages" share, so a reload is a second
// page reading what the first wrote. Pinned: the record stands from the press; the
// message is let go only when every file is stored, and the card's later sends wait
// behind it, in order, while other cards are not held; a large file goes up in
// pieces and goes on from the byte the board holds after a stop and after a reload;
// tries back off, with more of them for a large file, and a piece that lands starts
// the count again; a message that cannot go is marked not sent, and stays so across a
// reload; the arrow tries it again and the cross gives its words and files back. No
// browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { outgoing }: ComposeFormatApi = require("../compose-format.js");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const tick = (ms = 8) => new Promise(resolve => setTimeout(resolve, ms));
const MIB = 1024 * 1024;

class Classes {
  declare set: Set<string>;
  constructor() { this.set = new Set(); }
  add(...names: string[]) { for (const n of names) this.set.add(n); }
  remove(...names: string[]) { for (const n of names) this.set.delete(n); }
  contains(name: string) { return this.set.has(name); }
  toggle(name: string, on?: boolean) { const want = on === undefined ? !this.set.has(name) : !!on; if (want) this.set.add(name); else this.set.delete(name); return want; }
}
class Node {
  declare tag: string;
  declare children: Node[];
  declare parent: Node | null;
  declare style: Record<string, string>;
  declare attrs: Record<string, string>;
  declare classList: Classes;
  declare textContent: string;
  constructor(tag: string) { this.tag = tag; this.children = []; this.parent = null; this.style = {}; this.attrs = {}; this.classList = new Classes(); this.textContent = ""; }
  set className(value: unknown) { this.classList.set = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.set].join(" "); }
  append(...kids: Node[]) { for (const kid of kids) { kid.remove(); kid.parent = this; this.children.push(kid); } }
  appendChild(kid: Node) { this.append(kid); return kid; }
  insertBefore(kid: Node, before: Node) { kid.remove(); kid.parent = this; this.children.splice(this.children.indexOf(before), 0, kid); return kid; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
  setAttribute(name: string, value: unknown) { this.attrs[name] = String(value); }
  addEventListener() {}
  set innerHTML(html: string) {
    this.children = [];
    for (const m of String(html).matchAll(/<circle class="(\w+)"/g)) { const c = new Node("circle"); c.className = m[1]; this.append(c); }
  }
  all(cls: string, out: Node[] = []) { for (const c of this.children) { if (c.classList.contains(cls)) out.push(c); c.all(cls, out); } return out; }
  querySelector(sel: string) { return this.all(sel.slice(1))[0] || null; }
  querySelectorAll(sel: string) { return this.all(sel.slice(1)); }
  animate() { return { finished: Promise.resolve(), cancel() {} }; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64 }; }
  get offsetHeight() { return 72; }
}
// the request the page makes, answered by hand. a body is the file or a piece of it
class XHR {
  declare static all: XHR[];
  declare upload: Record<string, (event: { loaded: number; total: number; lengthComputable: boolean }) => void>;
  declare method: string;
  declare url: string;
  declare body: { size: number };
  declare aborted: boolean;
  declare status: number;
  declare responseText: string;
  declare onload: () => void;
  declare onerror: () => void;
  constructor() { this.upload = {}; XHR.all.push(this); }
  open(method: string, url: string) { this.method = method; this.url = url; }
  send(body: { size: number }) { this.body = body; }
  abort() { this.aborted = true; }
  progress(loaded: number) { this.upload.onprogress({ loaded, total: this.body.size, lengthComputable: true }); }
  reply(status: number, body: unknown) { this.status = status; this.responseText = JSON.stringify(body); this.onload(); }
  cut() { this.onerror(); }
  get query() { return new URLSearchParams(this.url.split("?")[1]); }
}
XHR.all = [];

// the browser's store, shared by the pages of one test: the real one in card-logic.js, in memory
interface Page {
  ctx: import("node:vm").Context;
  els: Record<string, Record<string, unknown>>;
  asked: string[];
  drawn: string[];
  ready: { op: string; text: string }[];
  delays: number[];
  realBackoff: (tries: number) => number;
  fire(type: string): void;
  ask: (url: string) => { status: number; body: unknown };
}
function makePage(store?: unknown): Page {
  XHR.all = [];
  const listeners: Record<string, (() => void)[]> = {};
  const listen = (type: string, fn: () => void) => { (listeners[type] ||= []).push(fn); };
  const page = { asked: [] as string[], drawn: [] as string[], ready: [] as { op: string; text: string }[], delays: [] as number[],
    ask: (_url: string): { status: number; body: unknown } => ({ status: 404, body: { error: "no upload under that id" } }) } as Page;
  const ctx = vm.createContext({
    setTimeout, clearTimeout, Date, Promise, Set, Map, JSON, Math, Array, Object, URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
    crypto: require("node:crypto").webcrypto, XMLHttpRequest: XHR, AbortSignal, URLSearchParams,
    Image: class extends Node { constructor() { super("img"); } },
    fetch: async (url: string) => {
      page.asked.push(url);
      const answer = page.ask(url);
      return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
    },
    document: { createElement: (tag: string) => new Node(tag), createElementNS: (_ns: string, tag: string) => new Node(tag),
      addEventListener: listen, hidden: false, querySelectorAll: () => [] },
    window: { addEventListener: listen },
    getComputedStyle: () => ({ paddingTop: "8px", paddingBottom: "12px" }),
    ComposeFormat: { focused: () => false, outgoing, dictated: () => false },
    els: {},
  });
  vm.runInContext(read("card-markdown.js"), ctx);
  vm.runInContext(read("card-logic.js"), ctx);
  // the delay of every wait is written down and then taken out, so the test runs at once
  page.realBackoff = ctx.backoffMs;
  ctx.backoffMs = (tries: number) => { page.delays.push(tries); return 0; };
  ctx.outboxStoreUse(store || ctx.outboxMemoryStore());
  // how the page draws a record and lets one go
  const outbox = vm.runInContext("outboxPage", ctx);
  Object.assign(outbox, { layout: "phone", redraw: (rec: { op: string; state: string }) => page.drawn.push(rec.op + ":" + rec.state),
    ready: (rec: { op: string }, text: string) => page.ready.push({ op: rec.op, text }), restored: () => "yes" });
  page.ctx = ctx;
  page.els = ctx.els;
  page.fire = (type: string) => { for (const fn of listeners[type] || []) fn(); };
  return page;
}
const file = (name: string, size: number, type = "") => ({ name, size, type, slice(from: number, to: number) { return { size: to - from, from, to }; } });
// a card with only what the tray reads off it
function card(page: Page, id = "c1") {
  const el: Record<string, unknown> = { ta: { value: "" }, tray: new Node("div"), trayItems: [], trayHold: null, sentItems: [], tick() {} };
  page.els[id] = el;
  return el as { trayItems: TrayItemLike[]; ta: { value: string }; tray: Node };
}
interface TrayItemLike { key: string; name: string; state: string; url?: string; sent: number; total: number; tries: number; file: unknown; lost?: boolean; failedAt?: number }
const OK = (name: string) => ({ url: "/uploads/17000-" + name });
const state = (page: Page, op: string): string => vm.runInContext("OUTBOX", page.ctx).find((r: { op: string }) => r.op === op)?.state;
const items = (page: Page, op: string): TrayItemLike[] => vm.runInContext("OUTBOX", page.ctx).find((r: { op: string }) => r.op === op)?.items;

// ---- the press -------------------------------------------------------------------------
test("a press with files still going takes the files out of the tray into a record, and their uploads go on", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const [item] = el.trayItems;
  const xhr = XHR.all[0];
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "have a look");
  page.ctx.outboxAttached(rec);
  assert.deepEqual(el.trayItems, [], "the tray gives up its file with the press");
  assert.equal(rec.typed, "have a look");
  assert.deepEqual(rec.items, [item], "the very file whose upload is going");
  assert.equal(rec.state, "up");
  assert.equal(XHR.all.length, 1, "no second upload begins");
  assert.equal(xhr.aborted, undefined, "the upload that was going is not stopped");
  assert.equal(page.ready.length, 0, "nothing is let go while a file is on its way");
  xhr.progress(1500);
  assert.equal(item.sent, 1500, "its progress is the record's now");
  xhr.reply(200, OK("clip.mp4"));
  await tick();
  assert.equal(rec.state, "ready");
  assert.deepEqual(page.ready, [{ op: "op-1", text: "/uploads/17000-clip.mp4\n\nhave a look" }],
    "let go once, as the one message with its file, the file lines ahead of the words as the phone puts them");
});

test("a message is not let go until every file is stored, and the files are stored one at a time in the order picked", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("a.png", 3000, "image/png"), file("b.pdf", 3000, "application/pdf")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "two files");
  page.ctx.outboxAttached(rec);
  assert.equal(XHR.all.length, 1, "the second waits for the first");
  XHR.all[0].reply(200, OK("a.png"));
  await tick();
  assert.equal(page.ready.length, 0, "one of two is not the message");
  assert.equal(XHR.all.length, 2);
  XHR.all[1].reply(200, OK("b.pdf"));
  await tick();
  assert.deepEqual(page.ready.map(r => r.text), ["/uploads/17000-a.png\n\n/uploads/17000-b.pdf\n\ntwo files"]);
});

test("the record is written to the store at the press, and cleared once the message is done", async () => {
  const page = makePage(), el = card(page);
  const kept = page.ctx.outboxMemoryStore();
  page.ctx.outboxStoreUse(kept);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  page.ctx.outboxAttached(rec);
  await tick();
  const [saved] = await kept.all();
  assert.equal(saved.op, "op-1");
  assert.equal(saved.typed, "words");
  assert.equal(saved.state, "up");
  assert.equal(saved.files[0].name, "clip.mp4");
  assert.ok(await kept.getBlob(saved.files[0].key), "the file's bytes are kept beside it");
  XHR.all[0].reply(200, OK("clip.mp4"));
  await tick();
  assert.equal((await kept.getBlob(saved.files[0].key)), null, "a stored file's bytes are let go");
  page.ctx.outboxDone("op-1");
  await tick();
  assert.equal((await kept.all()).length, 0, "nothing of a message that has gone is kept");
});

test("where the dictation begins is kept with the record, and is there again for the page that reads it back", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const words = "About the clip, I think it is good";
  first.ctx.outboxStart(el, "c1", "op-1", words, { dictated: true, from: words.indexOf("I think") });
  await tick();
  const [saved] = await store.all();
  assert.deepEqual(saved.extra, { dictated: true, from: 16 }, "the stored record lost where the dictation begins");
  const second = makePage(store);
  await second.ctx.outboxLoad();
  const [back] = vm.runInContext("OUTBOX", second.ctx);
  assert.deepEqual([back.typed, back.extra.dictated, back.extra.from], [words, true, 16]);
  assert.equal(words.slice(back.extra.from), "I think it is good");
  // a record from an older page has none
  const older = makePage(), olderEl = card(older);
  older.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const bare = older.ctx.outboxStart(olderEl, "c1", "op-2", words, { dictated: true });
  assert.equal(bare.extra.from, undefined);
});

// ---- order -----------------------------------------------------------------------------
test("a send behind one that waits on its files goes after it, whatever it holds, and another card is not held", async () => {
  const page = makePage(), el = card(page), other = card(page, "c2");
  page.ctx.trayAdd("c1", [file("video.mp4", 3000, "video/mp4")]);
  const first = page.ctx.outboxStart(el, "c1", "first", "see the video below");
  page.ctx.outboxAttached(first);
  assert.equal(page.ctx.outboxAhead("c1"), true, "the card has a send ahead");
  // the second is a send with no file of its own, pressed behind the first
  const second = page.ctx.outboxStart(el, "c1", "second", "and this is the rest");
  page.ctx.outboxAttached(second);
  assert.equal(second.state, "ready", "it has nothing to wait for but the one before it");
  assert.equal(page.ready.length, 0, "it does not go ahead of the video");
  // a send of another card goes at once
  const third = page.ctx.outboxStart(other, "c2", "third", "elsewhere");
  page.ctx.outboxAttached(third);
  assert.deepEqual(page.ready.map(r => r.op), ["third"], "another card is not held up");
  XHR.all[0].reply(200, OK("video.mp4"));
  await tick();
  assert.deepEqual(page.ready.map(r => r.op), ["third", "first"], "the first goes when its file is in");
  assert.equal(page.ctx.outboxAhead("c1"), true, "and the second still waits until the first has gone");
  page.ctx.outboxDone("first");
  assert.deepEqual(page.ready.map(r => r.op), ["third", "first", "second"], "the second goes after it");
});

test("a send that waits for the last spoken words goes only when the card has nothing ahead of it", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("video.mp4", 3000, "video/mp4")]);
  const first = page.ctx.outboxStart(el, "c1", "first", "video");
  page.ctx.outboxAttached(first);
  const ran: string[] = [];
  page.ctx.outboxWhenClear("c1", () => ran.push("words"));
  assert.equal(ran.length, 0);
  XHR.all[0].reply(200, OK("video.mp4"));
  await tick();
  page.ctx.outboxDone("first");
  assert.deepEqual(ran, ["words"]);
  page.ctx.outboxWhenClear("c1", () => ran.push("now"));
  assert.deepEqual(ran, ["words", "now"], "with nothing ahead it goes at once");
});

test("a file that failed stays in the tray when the rest is sent", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("notes.zip", 10, "application/zip"), file("clip.mp4", 3000, "video/mp4")]);
  assert.equal(el.trayItems[0].state, "refused");
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  assert.deepEqual(rec.items.map((it: TrayItemLike) => it.name), ["clip.mp4"]);
  assert.deepEqual(el.trayItems.map(it => it.name), ["notes.zip"], "the refused square is not lost");
});

test("a file whose tries ran out in the tray goes with the message on a new round, and the words wait for it", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  for (let i = 0; i < 5; i++) { await tick(20); XHR.all.at(-1)!.cut(); }
  await tick(20);
  assert.equal(el.trayItems[0].state, "failed", "the tray gave up on it before the press");
  assert.equal(page.ctx.trayOwed(el), true, "the press takes the send that waits on its files");
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "see the clip");
  page.ctx.outboxAttached(rec);
  assert.deepEqual(el.trayItems, [], "the file left the tray with the words");
  assert.equal(rec.items[0].tries, 0, "a new round of tries");
  assert.equal(rec.state, "up");
  await tick(20);
  XHR.all.at(-1)!.reply(200, OK("clip.mp4"));
  await tick();
  assert.deepEqual(page.ready, [{ op: "op-1", text: "/uploads/17000-clip.mp4\n\nsee the clip" }], "the words went without their file");
});

// ---- pieces ----------------------------------------------------------------------------
test("a large file goes up a piece at a time, each from where the board's copy ends", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mp4", 5 * MIB + 100, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  const first = XHR.all[0];
  assert.deepEqual([first.query.get("offset"), first.query.get("total"), first.body.size], ["0", String(5 * MIB + 100), 2 * MIB]);
  first.progress(MIB);
  assert.equal(rec.items[0].sent, MIB);
  first.reply(200, { received: 2 * MIB });
  assert.equal(XHR.all.length, 2, "the next piece goes at once");
  assert.deepEqual([XHR.all[1].query.get("offset"), XHR.all[1].body.size], ["2097152", 2 * MIB]);
  XHR.all[1].reply(200, { received: 4 * MIB });
  assert.deepEqual([XHR.all[2].query.get("offset"), XHR.all[2].body.size], [String(4 * MIB), MIB + 100], "the last piece is what is left");
  XHR.all[2].reply(200, OK("big.mp4"));
  await tick();
  assert.equal(rec.state, "ready");
  assert.equal(page.ready.length, 1);
});

test("a file of two MiB or less goes as one request, as it always did", () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("small.mp4", 2 * MIB, "video/mp4")]);
  assert.equal(XHR.all[0].url.includes("offset"), false);
  assert.match(XHR.all[0].url, /^\/upload\?name=small\.mp4&op=/);
});

test("a piece that did not follow on is sent again from where the board says its copy ends", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mp4", 5 * MIB, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  XHR.all[0].reply(200, { received: 2 * MIB });
  XHR.all[1].reply(409, { error: "no", received: MIB });
  assert.equal(XHR.all[2].query.get("offset"), String(MIB), "from the byte the board holds");
  assert.equal(rec.items[0].state, "up", "no try was spent on it");
});

// ---- stops and tries -------------------------------------------------------------------
test("an upload that is cut asks the board how far it got and goes on from there", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mp4", 6 * MIB, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  XHR.all[0].reply(200, { received: 2 * MIB });
  XHR.all[1].cut();
  assert.equal(rec.items[0].state, "wait", "it waits out a backoff");
  page.ask = () => ({ status: 200, body: { received: 3 * MIB } });
  await tick(30);
  assert.match(page.asked.at(-1)!, /^\/upload\?op=/, "the board is asked before the file is sent again");
  const next = XHR.all.at(-1)!;
  assert.deepEqual([next.query.get("offset"), next.body.size], [String(3 * MIB), 2 * MIB], "the next piece starts at the board's byte");
});

test("an upload the board has no record of starts again from the first byte", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mp4", 6 * MIB, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  XHR.all[0].cut();
  await tick(30);
  assert.equal(XHR.all.at(-1)!.query.get("offset"), "0");
  assert.equal(rec.items[0].state, "up");
});

test("a file the board has stored while the answer was lost is not sent again", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  page.ctx.outboxAttached(rec);
  XHR.all[0].cut();
  page.ask = () => ({ status: 200, body: OK("clip.mp4") });
  await tick(30);
  assert.equal(XHR.all.length, 1, "no second copy");
  assert.equal(rec.items[0].state, "done");
  assert.equal(page.ready.length, 1);
});

test("tries back off with growing waits, and a small file gives up after five", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  page.ctx.outboxAttached(rec);
  for (let i = 0; i < 5; i++) { await tick(20); XHR.all.at(-1)!.cut(); }
  await tick(20);
  assert.deepEqual(page.delays, [1, 2, 3, 4], "a longer wait before each try; the fifth failure ends them");
  assert.equal(rec.items[0].state, "failed");
  assert.equal(rec.state, "failed", "the message is marked not sent");
  assert.equal(page.ready.length, 0);
});

test("the wait before a try doubles with jitter and stops growing at thirty seconds", () => {
  const page = makePage();
  for (const [tries, base] of [[1, 1500], [2, 3000], [3, 6000], [4, 12000], [5, 24000], [6, 30000], [12, 30000]]) {
    const seen = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const ms = page.realBackoff(tries);
      assert.ok(ms >= base * 0.8 && ms <= base * 1.2, `${tries}: ${ms}`);
      seen.add(ms);
    }
    assert.ok(seen.size > 1, "the waits are not all alike");
  }
});

test("a large file is given more tries than a small one, and a piece that lands starts the count again", async () => {
  const page = makePage();
  assert.equal(page.ctx.upTries(3000), 5);
  assert.equal(page.ctx.upTries(100 * MIB), 17);
  assert.equal(page.ctx.upTries(2000 * MIB), 20, "and never more than twenty");
  const el = card(page);
  page.ctx.trayAdd("c1", [file("big.mp4", 60 * MIB, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  const it = rec.items[0];
  // twelve tries are cut in a row, and a piece lands among them: none is lost to the count
  XHR.all[0].reply(200, { received: 2 * MIB });
  for (let i = 0; i < 11; i++) { XHR.all.at(-1)!.cut(); await tick(20); page.ask = () => ({ status: 404, body: {} }); }
  assert.equal(it.tries, 11);
  assert.equal(it.state, "up", "eleven failed tries in a row are inside what a 60 MiB file is given (12)");
  XHR.all.at(-1)!.reply(200, { received: 4 * MIB });
  assert.equal(it.tries, 0, "the piece the board took starts the count again");
});

test("the app coming back, or the network, tries a waiting file at once, and a file that gave up in this page once more", async () => {
  const page = makePage(), el = card(page);
  page.ctx.backoffMs = () => 60000;   // a wait nobody sits through
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  page.ctx.outboxAttached(rec);
  XHR.all[0].cut();
  assert.equal(rec.items[0].state, "wait");
  const before = XHR.all.length;
  page.fire("online");
  await tick(20);
  assert.ok(XHR.all.length > before, "the wait is cut short by the network coming back");
  // five cuts in a row: the message is not sent
  for (let i = 0; i < 3; i++) { XHR.all.at(-1)!.cut(); page.fire("online"); await tick(20); }
  XHR.all.at(-1)!.cut();
  assert.equal(rec.state, "failed");
  const gave = XHR.all.length;
  page.fire("online");
  await tick(20);
  assert.ok(XHR.all.length > gave, "a message that gave up in this page is tried once more when the network is back");
  assert.equal(rec.state, "up");
});

// ---- not sent --------------------------------------------------------------------------
test("a file the board refuses marks the message not sent, with nothing to try again; the cross gives it back", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "my words");
  page.ctx.outboxAttached(rec);
  XHR.all[0].reply(415, { error: "That file is not an MP4 video, whatever its name says, so it was not attached." });
  await tick();
  assert.equal(rec.state, "failed");
  assert.equal(rec.why, "refused");
  assert.equal(page.ctx.outboxRetriable(rec), false);
  assert.equal(page.ready.length, 0, "it is not sent");
  let back: { typed: string; stored: unknown[]; files: unknown[] } | null = null;
  assert.equal(page.ctx.outboxAct("op-1", "cross", { back: (_rec: unknown, b: typeof back) => { back = b; } }), true);
  assert.equal(back!.typed, "my words");
  assert.equal(back!.files.length, 1, "its file comes back as the file, to be put in the tray");
  assert.equal(page.ctx.outboxAhead("c1"), false);
});

test("a message that ran out of tries stays not sent across a reload, with its file kept; the arrow tries it again", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = first.ctx.outboxStart(el, "c1", "op-1", "my words");
  first.ctx.outboxAttached(rec);
  await tick();
  for (let i = 0; i < 5; i++) { await tick(20); XHR.all.at(-1)!.cut(); }
  await tick(20);
  assert.equal(rec.state, "failed");
  // the page is reloaded: a second page reads what the first wrote
  const second = makePage(store);
  const el2 = card(second);
  void el2;
  await second.ctx.outboxLoad();
  assert.equal(state(second, "op-1"), "failed", "still not sent");
  assert.equal(XHR.all.length, 0, "and nothing is sent on its own: it waits for the reader");
  second.fire("online");
  await tick(20);
  assert.equal(XHR.all.length, 0, "not even when the network comes back, since the reader was told it had failed");
  assert.equal(second.ctx.outboxRetriable(vm.runInContext("OUTBOX[0]", second.ctx)), true, "the arrow is there to press");
  assert.equal(second.ctx.outboxAct("op-1", "retry", {}), true);
  await tick(20);
  assert.equal(XHR.all.length, 1, "the arrow sends the file again");
  assert.equal(state(second, "op-1"), "up");
  XHR.all[0].reply(200, OK("clip.mp4"));
  await tick();
  assert.deepEqual(second.ready.map(r => r.text), ["/uploads/17000-clip.mp4\n\nmy words"]);
});

test("a message whose file bytes were not kept is marked not sent, with the cross to take its words back", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = first.ctx.outboxStart(el, "c1", "op-1", "my words");
  first.ctx.outboxAttached(rec);
  await tick();
  const [saved] = await store.all();
  await store.delBlob(saved.files[0].key);   // the browser did not keep it
  const second = makePage(store);
  await second.ctx.outboxLoad();
  const loaded = vm.runInContext("OUTBOX[0]", second.ctx);
  assert.equal(loaded.state, "failed");
  assert.equal(loaded.why, "lost");
  assert.equal(second.ctx.outboxRetriable(loaded), false);
});

// ---- after a reload ----------------------------------------------------------------------
test("a send reloaded in the middle of a large upload asks the board and goes on from its byte", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("big.mp4", 6 * MIB, "video/mp4")]);
  const rec = first.ctx.outboxStart(el, "c1", "op-1", "my words");
  first.ctx.outboxAttached(rec);
  XHR.all[0].reply(200, { received: 2 * MIB });
  await tick();
  // the page goes; the board holds 2 MiB, and a little more of the piece that was going
  const second = makePage(store);
  second.ask = () => ({ status: 200, body: { received: 2 * MIB } });
  await second.ctx.outboxLoad();
  await tick(20);
  assert.match(second.asked[0], /^\/upload\?op=/, "the board is asked first");
  assert.equal(XHR.all[0].query.get("offset"), String(2 * MIB));
  assert.equal(XHR.all[0].body.size, 2 * MIB);
  XHR.all[0].reply(200, { received: 4 * MIB });
  XHR.all[1].reply(200, OK("big.mp4"));
  await tick();
  assert.deepEqual(second.ready.map(r => r.op), ["op-1"]);
});

test("a send whose files were all stored before the reload is let go by the page that reads it back", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = first.ctx.outboxStart(el, "c1", "op-1", "my words");
  // not drawn by its page yet: nothing is let go
  XHR.all[0].reply(200, OK("clip.mp4"));
  await tick();
  assert.equal(first.ready.length, 0);
  const second = makePage(store);
  await second.ctx.outboxLoad();
  assert.deepEqual(second.ready.map(r => r.text), ["/uploads/17000-clip.mp4\n\nmy words"]);
  assert.equal(rec.released, undefined);
});

test("a record the page is not ready to draw waits for its card, and one it has no use for is dropped", async () => {
  const first = makePage(), el = card(first);
  const store = first.ctx.outboxMemoryStore();
  first.ctx.outboxStoreUse(store);
  first.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  first.ctx.outboxStart(el, "c1", "op-1", "my words");
  await tick();
  const second = makePage(store);
  let answer = "wait";
  Object.assign(vm.runInContext("outboxPage", second.ctx), { restored: () => answer });
  await second.ctx.outboxLoad();
  await tick(20);
  XHR.all[0].reply(200, OK("clip.mp4"));
  await tick();
  assert.equal(second.ready.length, 0, "not let go before it is drawn");
  answer = "yes";
  second.ctx.outboxAttach();
  assert.deepEqual(second.ready.map(r => r.op), ["op-1"]);
  second.ctx.outboxDone("op-1");
  await tick();
  assert.equal((await store.all()).length, 0);
  // a record for a card the page has no use for
  const third = makePage(store);
  const el3 = card(third);
  third.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  third.ctx.outboxStart(el3, "c1", "op-2", "other");
  await tick();
  const fourth = makePage(store);
  Object.assign(vm.runInContext("outboxPage", fourth.ctx), { restored: () => "drop" });
  await fourth.ctx.outboxLoad();
  await tick();
  assert.equal((await store.all()).length, 0, "dropped from the store");
});

test("a card that is gone takes its waiting sends with it, and stops their uploads", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  page.ctx.outboxAttached(rec);
  page.ctx.outboxCards(new Set(["c2"]));
  assert.equal(XHR.all[0].aborted, true);
  assert.equal(page.ctx.outboxAhead("c1"), false);
});

// ---- what the bubble says ----------------------------------------------------------------
test("how far a message's files have gone is read off the files themselves, and no words are made of it", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("a.mp4", 4000, "video/mp4"), file("b.mp4", 6000, "video/mp4")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "words");
  assert.equal(page.ctx.outboxWords, undefined, "there is no line of words for a message's files any more");
  const [a, b] = rec.items;
  assert.deepEqual([a.state, a.sent, a.total], ["up", 0, 4000]);
  XHR.all[0].progress(2000);
  assert.equal(a.sent, 2000, "the ring of the square is drawn from this");
  XHR.all[0].reply(200, OK("a.mp4"));
  await tick();
  assert.deepEqual([a.state, a.sent], ["done", 4000]);
  XHR.all[1].cut();
  assert.equal(b.state, "wait", "a cut try waits, and its ring turns");
  assert.equal(rec.state, "up");
  b.state = "failed";
  page.ctx.outboxSettle(rec);
  assert.equal(rec.state, "failed");
  assert.equal(page.ctx.outboxRetriable(rec), true, "the failed file's square wears the arrow, and the cross");
  const drawings: string = vm.runInContext("PEND_RETRY + PEND_CROSS", page.ctx);
  assert.equal(drawings.split("<path").length - 1, 4, "Lucide's rotate-cw and x");
  assert.equal(/Sending|Not sent|Try again|Remove|<text|<title/.test(drawings), false, "the drawings carry no word");
});

// ---- the send itself ---------------------------------------------------------------------
test("a message that waited on its files is tried again on its own, always under the id it was drawn with, and never posted twice", async () => {
  const page = makePage();
  const seen: { url: string; body: string }[] = [];
  let cuts = 2;
  page.ctx.fetch = async (url: string, init: { body: string }) => {
    seen.push({ url, body: init.body });
    if (cuts-- > 0) throw new TypeError("Load failed");
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const item = { text: "words\n/uploads/17000-clip.mp4", route: "/send?box=c1", op: "op-1", durable: true };
  assert.equal(await page.ctx.sentTry(item), "landed");
  assert.equal(seen.length, 3, "two cut tries, and the third landed");
  assert.deepEqual([...new Set(seen.map(r => r.url))], ["/send?box=c1&op=op-1"], "every try names the same operation");
  assert.deepEqual([...new Set(seen.map(r => r.body))], ["words\n/uploads/17000-clip.mp4"], "and carries the same words");
  assert.deepEqual(page.delays, [1, 2], "with a longer wait before each");
  // a send with no files is tried once, as it always was
  seen.length = 0; cuts = 2; page.delays.length = 0;
  assert.equal(await page.ctx.sentTry({ text: "plain", route: "/send?box=c1", op: "op-2" }), "failed");
  assert.equal(seen.length, 1);
  // a board that never answers: the tries run out and the message is marked not sent, with the id kept for the arrow
  seen.length = 0; cuts = 1000;
  assert.equal(await page.ctx.sentTry(item), "failed");
  assert.equal(seen.length, 8);
  // and a refusal is final
  page.ctx.fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: "no" }) });
  const refused = { ...item };
  assert.equal(await page.ctx.sentTry(refused), "refused");
});

test("a message let go once its files were in answers its own marks: the record takes neither the arrow nor the cross", () => {
  const page = makePage();
  const backs: string[] = [];
  const acts = { back: (rec: { op: string }) => { backs.push(rec.op); } };
  const outbox: { op: string }[] = vm.runInContext("OUTBOX", page.ctx);
  // still waiting on a file that did not go: the marks are the record's
  const waiting = page.ctx.outboxNew("op-waiting", "c1", "words", {});
  waiting.state = "failed"; waiting.attached = true;
  outbox.push(waiting);
  assert.equal(page.ctx.outboxAct("op-waiting", "cross", acts), true);
  assert.deepEqual(backs, ["op-waiting"], "the cross on a waiting message did not take it back");
  // let go to the page (the Mac posts it, and keeps the record until the board has it): a send that then did
  // not get through wears the page's own arrow and cross, which the record must leave to the page
  const sent = page.ctx.outboxNew("op-let-go", "c1", "words\n/uploads/17000-clip.mp4", {});
  sent.state = "ready"; sent.attached = true; sent.released = true;
  outbox.push(sent);
  assert.equal(page.ctx.outboxAct("op-let-go", "retry", acts), false, "the record took the arrow of a send it had let go");
  assert.equal(page.ctx.outboxAct("op-let-go", "cross", acts), false, "the record took the cross of a send it had let go");
  assert.deepEqual(backs, ["op-waiting"], "the words were given back by the record as well as by the page");
  assert.ok(outbox.some(r => r.op === "op-let-go"), "the record was dropped before the board had the message");
});

test("a board that keeps a piece as a whole file is sent the file whole, under an upload id of its own, and so is every large file after it", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mov", 5 * MIB, "video/quicktime")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  const first = XHR.all[0];
  assert.equal(first.query.get("offset"), "0");
  // a board from before pieces reads no offset and keeps the first piece as the file
  first.reply(200, { url: "/uploads/17000-big.mov" });
  assert.equal(rec.items[0].state, "up", "a piece kept as the file was taken for the file");
  assert.equal(XHR.all.length, 2, "the file did not go again");
  const whole = XHR.all[1];
  assert.equal(whole.url.includes("offset"), false, "it went again in pieces");
  assert.equal(whole.body.size, 5 * MIB, "it did not go whole");
  assert.notEqual(whole.query.get("op"), first.query.get("op"), "under the piece's upload id the board answers with the piece");
  whole.reply(200, OK("big.mov"));
  await tick();
  assert.equal(rec.items[0].url, "/uploads/17000-big.mov");
  assert.equal(rec.state, "ready");
  assert.match(page.ready[0].text, /\/uploads\/17000-big\.mov/);
  // the next large file goes whole from the start
  page.ctx.trayAdd("c1", [file("second.mov", 4 * MIB, "video/quicktime")]);
  assert.equal(XHR.all[2].url.includes("offset"), false);
  assert.equal(XHR.all[2].body.size, 4 * MIB);
});

test("a board whose receipt holds less than the file is sent the file whole, and the cut copy is never taken", async () => {
  const page = makePage(), el = card(page);
  page.ctx.trayAdd("c1", [file("big.mov", 5 * MIB, "video/quicktime")]);
  const rec = page.ctx.outboxStart(el, "c1", "op-1", "big");
  page.ctx.outboxAttached(rec);
  // the piece was kept as a file and its answer lost on the way
  XHR.all[0].cut();
  page.ask = () => ({ status: 200, body: { url: "/uploads/17000-big.mov", size: 2 * MIB } });
  await tick(30);
  assert.equal(rec.items[0].state, "up", "the cut copy was taken for the file");
  const whole = XHR.all.at(-1)!;
  assert.equal(whole.url.includes("offset"), false);
  assert.equal(whole.body.size, 5 * MIB);
  assert.notEqual(whole.query.get("op"), XHR.all[0].query.get("op"));
  // a stored file as large as this one is this one, as ever
  const small = makePage(), el2 = card(small);
  small.ctx.trayAdd("c1", [file("clip.mp4", 3000, "video/mp4")]);
  const rec2 = small.ctx.outboxStart(el2, "c1", "op-2", "words");
  small.ctx.outboxAttached(rec2);
  XHR.all[0].cut();
  small.ask = () => ({ status: 200, body: { url: "/uploads/17000-clip.mp4", size: 3000 } });
  await tick(30);
  assert.equal(rec2.items[0].state, "done");
});
