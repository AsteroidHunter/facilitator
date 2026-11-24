// The attachment rail on the desktop board: a file added by plus, paste or drop
// stands in the rail of squares over the typing row, as on the phone, instead of
// writing its /uploads/ address into the box. The rail's script and rules are
// shared (card-logic.js, card-tokens.css), so the real script is run here against
// a small stand-in for the page, and the desktop's own send and composer
// functions are cut out of index.html and run beside it. No browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
// what a send takes from the row is the composer's own rule, used as it is
const { outgoing, withWords, dictated }: ComposeFormatApi = require("../compose-format.js");

const ROOT = process.env.RAIL_SOURCE_ROOT || path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const tick = (ms = 8) => new Promise(resolve => setTimeout(resolve, ms));

// ---- a stand-in for the parts of the page the rail touches ---------------------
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
  declare handlers: Record<string, MacAttachRailListener[]>;
  declare classList: Classes;
  declare textContent: string;
  constructor(tag: string) { this.tag = tag; this.children = []; this.parent = null; this.style = {}; this.attrs = {};
    this.handlers = {}; this.classList = new Classes(); this.textContent = ""; }
  set className(value: unknown) { this.classList.set = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.set].join(" "); }
  append(...kids: Node[]) { for (const kid of kids) { kid.remove(); kid.parent = this; this.children.push(kid); } }
  appendChild(kid: Node) { this.append(kid); return kid; }
  insertBefore(kid: Node, before: Node) { kid.remove(); kid.parent = this; this.children.splice(this.children.indexOf(before), 0, kid); return kid; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
  setAttribute(name: string, value: unknown) { this.attrs[name] = String(value); if (name === "class") this.className = value; }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
  addEventListener(type: string, fn: MacAttachRailListener) { (this.handlers[type] ||= []).push(fn); }
  fire(type: string) { for (const fn of this.handlers[type] || []) fn({ stopPropagation() {}, preventDefault() {} }); }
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
class XHR {
  declare static all: XHR[];
  declare upload: Record<string, (event: { loaded: number; total: number; lengthComputable: boolean }) => void>;
  declare method: string;
  declare url: string;
  declare body: unknown;
  declare aborted: boolean;
  declare status: number;
  declare responseText: string;
  declare onload: () => void;
  declare onerror: () => void;
  constructor() { this.upload = {}; XHR.all.push(this); }
  open(method: string, url: string) { this.method = method; this.url = url; }
  send(body: unknown) { this.body = body; }
  abort() { this.aborted = true; }
  progress(loaded: number, total: number) { this.upload.onprogress({ loaded, total, lengthComputable: true }); }
  reply(status: number, body: unknown) { this.status = status; this.responseText = JSON.stringify(body); this.onload(); }
  cut() { this.onerror(); }
}
XHR.all = [];

function page() {
  XHR.all = [];
  const ctx = vm.createContext({
    setTimeout, clearTimeout, Date, Promise, Set, Map, JSON, Math, URL: { createObjectURL: f => "blob:" + f.name, revokeObjectURL() {} },
    crypto: require("node:crypto").webcrypto, XMLHttpRequest: XHR, AbortSignal,
    Image: class extends Node { constructor() { super("img"); } },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    document: { createElement: tag => new Node(tag), createElementNS: (ns, tag) => new Node(tag),
      addEventListener() {} },
    window: { addEventListener() {} },
    getComputedStyle: () => ({ paddingTop: "8px", paddingBottom: "12px" }),
    ComposeFormat: { focused: () => false, outgoing, withWords, dictated },
    els: {},
  } satisfies MacAttachRailWindow);
  vm.runInContext(read("card-markdown.js"), ctx);
  vm.runInContext(read("card-logic.js"), ctx);
  ctx.backoffMs = () => 0;
  return ctx;
}
// a card with only what the rail reads off it
function card(ctx: import("node:vm").Context, id = "c1") {
  const el: MacAttachRailCard<Node> = { ta: { value: "" }, tray: new Node("div"), trayItems: [], trayHold: null, ticks: 0, tick() { this.ticks++; } };
  ctx.els[id] = el;
  return el;
}
const file = (name: string, size = 3000, type = "") => ({ name, size, type });
const squares: (el: MacAttachRailCard<Node>) => Node[] = el => el.tray.children.filter(c => c.classList.contains("tsq"));
const OK: (name: string) => { url: string } = name => ({ url: "/uploads/17000-" + name });

// ---- the rail, run for the desktop's card ----------------------------------------
test("a picture and a PDF added to a desktop card stand as squares and upload in turn", async () => {
  const ctx = page(), el = card(ctx);
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png"), file("brief.pdf", 9000, "application/pdf")]);
  assert.ok(el.tray.classList.contains("on"), "the rail stands over the row");
  assert.equal(squares(el).length, 2);
  assert.equal(el.ta.value, "", "nothing is written into the box");
  assert.equal(XHR.all.length, 1, "one file at a time");
  assert.match(XHR.all[0].url, /^\/upload\?name=shot\.png&op=/);
  // the first square wears the ring, the second waits its turn
  assert.deepEqual(el.trayItems.map(it => it.state), ["up", "queued"]);
  XHR.all[0].progress(1000, 4000);
  const arc = el.trayItems[0].arc;
  assert.equal(Number(arc!.style.strokeDashoffset).toFixed(2), (65.97 * 0.75).toFixed(2), "the ring follows the bytes");
  XHR.all[0].reply(200, OK("shot.png"));
  assert.deepEqual(el.trayItems.map(it => it.state), ["done", "up"]);
  assert.match(XHR.all[1].url, /^\/upload\?name=brief\.pdf&op=/);
  XHR.all[1].reply(200, OK("brief.pdf"));
  assert.deepEqual(el.trayItems.map(it => it.state), ["done", "done"]);
  assert.equal(el.ta.value, "", "still nothing in the box once they have landed");
});

test("the rail says nothing in words: a square carries its kind, its size and a mark, nothing else", () => {
  const ctx = page(), el = card(ctx);
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png"), file("notes.zip", 10, "application/zip")]);
  const words: string[] = [];
  const walk: (node: Node) => void = node => { if (node.textContent) words.push(node.textContent); node.children.forEach(walk); };
  walk(el.tray);
  assert.deepEqual(words.sort(), ["!", "!", "1 KB", "4 KB", "PNG", "ZIP"], "a kind, a size and the mark's bang per square");
  assert.ok(el.tray.children.every(c => c.classList.contains("tsq")), "only squares stand in the rail");
});

test("a file the board would refuse wears the mark and is never sent", () => {
  const ctx = page(), el = card(ctx);
  ctx.trayAdd("c1", [file("notes.zip", 10, "application/zip")]);
  assert.equal(el.trayItems[0].state, "refused");
  assert.equal(XHR.all.length, 0);
  assert.ok(squares(el)[0].classList.contains("refused"), "the square wears the red mark's class");
});

test("an upload cut five times wears the mark and waits for a tap, then tries again on the tap", async () => {
  const ctx = page(), el = card(ctx);
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  for (let i = 0; i < 5; i++) { await tick(); XHR.all.at(-1)!.cut(); }
  await tick();
  assert.equal(el.trayItems[0].state, "failed");
  assert.ok(squares(el)[0].classList.contains("failed"));
  const before = XHR.all.length;
  el.trayItems[0].face!.fire("click");
  await tick();
  assert.ok(XHR.all.length > before, "a tap starts another round");
});

test("the cross takes a square out and lets its upload go", () => {
  const ctx = page(), el = card(ctx);
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png"), file("brief.pdf", 9000, "application/pdf")]);
  const first = el.trayItems[0];
  first.sq!.children.find(c => c.classList.contains("tsqx"))!.fire("click");
  assert.equal(XHR.all[0].aborted, true);
  assert.deepEqual(el.trayItems.map(it => it.name), ["brief.pdf"]);
});

test("the message carries the uploaded files as the board keeps them, pictures on one line first", () => {
  const ctx = page(), el = card(ctx);
  el.trayItems = [
    { state: "done", kind: "image", url: "/uploads/1-a.png" },
    { state: "done", kind: "document", url: "/uploads/2-b.pdf" },
    { state: "done", kind: "image", url: "/uploads/3-c.jpg" },
    { state: "failed", kind: "image", url: "" },
  ] as MacAttachRailItem<Node>[];
  assert.equal(ctx.trayMessage(el, "see these"),
    "/uploads/1-a.png /uploads/3-c.jpg\n\n/uploads/2-b.pdf\n\nsee these");
  assert.equal(ctx.trayMessage(el, ""), "/uploads/1-a.png /uploads/3-c.jpg\n\n/uploads/2-b.pdf");
});

// ---- the desktop's own send, cut out of index.html ---------------------------------
function cut(source: string, header: string, end = "\n}\n") {
  const from = source.indexOf(header);
  assert.ok(from >= 0, `index.html must ship ${header}`);
  return source.slice(from, source.indexOf(end, from) + end.length);
}
function desk() {
  const ctx = page(), el = card(ctx), sent: { text: string; route: string }[] = [], calls: MacAttachRailSendOptions[] = [];
  Object.assign(ctx, {
    boxDone: () => false, captureSentView: () => () => false, armSentMotion: () => null,
    sentLaunch: (_el: unknown, text: string, route: string) => { sent.push({ text, route }); return { landed() {} }; },
    sentTry: async () => "landed", sentLanded() {}, sentFailed() {}, undone() {}, poll() {}, cancelAutoNext() {},
    scheduleDesktopAdvance() {}, clearEnterAgain() {}, renderCarousel() {}, histExit() {},
    hist: null, lastState: {}, boardAdvance() {},
    arrowAgainFor: () => false, askEnterAdvance: () => false, armEnterAgain: () => ({ id: "c1" }),
    controlShiftEnter: () => false, bareControlEnter: () => false,
    // speech to text, off here: none waiting on a box and no words held for a card (dictation, speechHeard)
    dictation: null, speechHeard: () => false,
    // no project open, so a send holds no list order (holdListOrder)
    activeProject: null,
    // a card that stands in Doing, and the box page's own caret redraw (sectionShown, queueFatCaret)
    sectionShown: () => "doing", queueFatCaret() {},
  });
  el.send = { disabled: false };
  const source = read("index.html");
  vm.runInContext(cut(source, "function deskMessage(el, typed){"), ctx);
  vm.runInContext(cut(source, "function deskRoute(id, dictated, stays){"), ctx);
  vm.runInContext(cut(source, "async function doSend(id, opts){"), ctx);
  vm.runInContext(cut(source, "function composerArrow(id){"), ctx);
  vm.runInContext(cut(source, "function composerEnter(e, id){"), ctx);
  const send = ctx.doSend;
  ctx.doSend = (id: string, opts: MacAttachRailSendOptions) => { calls.push(opts); return send(id, opts); };
  return { ctx, el, sent, calls };
}
const landed = async (xhr: XHR, name: string) => { xhr.reply(200, OK(name)); await tick(); };

test("sending words alone is what it always was", async () => {
  const { ctx, el, sent } = desk();
  el.ta.value = "\n  plain words \n";
  await ctx.doSend("c1", { advance: false });
  // the end and the blank lines at the start are trimmed, and the first line
  // keeps its own indent, which can be a block of code (ComposeFormat.outgoing)
  assert.deepEqual(sent.map(s => s.text), ["  plain words"]);
  assert.equal(sent[0].route, "/send?box=c1");
  assert.equal(el.ta.value, "");
});

test("sending a picture and a PDF with words delivers their /uploads/ lines after the words, and clears the rail", async () => {
  const { ctx, el, sent } = desk();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png"), file("brief.pdf", 9000, "application/pdf")]);
  await landed(XHR.all[0], "shot.png");
  await landed(XHR.all[1], "brief.pdf");
  el.ta.value = "have a look";
  await ctx.doSend("c1", { advance: false });
  assert.deepEqual(sent.map(s => s.text), ["have a look\n/uploads/17000-shot.png\n/uploads/17000-brief.pdf"]);
  assert.deepEqual(el.trayItems, [], "the files go with the words");
  assert.equal(el.ta.value, "");
});

test("files alone can be sent, with the box empty", async () => {
  const { ctx, el, sent } = desk();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  await landed(XHR.all[0], "shot.png");
  await ctx.doSend("c1", { advance: false });
  assert.deepEqual(sent.map(s => s.text), ["/uploads/17000-shot.png"]);
});

test("a send pressed while a file is still going leaves the row at once, and goes after its file has landed", async () => {
  const { ctx, el, sent, calls } = desk();
  const goes: string[] = [], drawn: { text: string; route: string; extra?: { op: string; durable: boolean; pend: unknown } }[] = [];
  Object.assign(vm.runInContext("outboxPage", ctx), { ready: (_rec: unknown, text: string) => goes.push(text) });
  ctx.sentLaunch = (_el: unknown, text: string, route: string, _dictated: unknown, extra?: { op: string; durable: boolean; pend: unknown }) => {
    drawn.push({ text, route, extra }); return { landed() {} };
  };
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  el.ta.value = "on its way";
  await ctx.doSend("c1", { advance: false });
  assert.equal(el.ta.value, "", "the words leave the row at the press");
  assert.deepEqual(el.trayItems, [], "and the file leaves the tray with them");
  assert.equal(el.trayHold, null, "nothing holds the send in the row");
  assert.deepEqual(sent, [], "nothing is posted before its file is stored");
  assert.equal(drawn.length, 1);
  assert.deepEqual([drawn[0].text, drawn[0].route], ["on its way", "/send?box=c1"], "the message stands in the card with its words");
  assert.equal(drawn[0].extra!.durable, true);
  assert.ok(drawn[0].extra!.pend, "its file's marks stand under the words");
  assert.equal(XHR.all.length, 1, "the file's upload goes on where it was");
  assert.equal(XHR.all[0].aborted, undefined);
  assert.deepEqual(goes, []);
  await landed(XHR.all[0], "shot.png");
  assert.deepEqual(goes, ["on its way\n/uploads/17000-shot.png"], "it is let go as the one message with its file");
  assert.equal(calls.length, 1, "the press is the only send asked of the page");
});

// the Mac board's own pieces of the same flow, cut out of index.html: a message that left the row
// at the press is posted as a send that waited for its last words once its files are stored, and
// the card's later sends go after it
function deskOutbox() {
  const { ctx, el, sent, calls } = desk();
  const items: { text: string; route: string; op: string; durable?: boolean; held?: boolean; pend?: unknown; landed?: () => void }[] = [], tried: { text: string; route: string; op: string }[] = [];
  const source = read("index.html");
  for (const header of ["function deskRelease(rec, text){", "function deskBack(rec, back){", "function deskRestored(rec) {"])
    vm.runInContext(cut(source, header), ctx);
  el.sentItems = [];
  ctx.sentLaunch = (_el: unknown, text: string, route: string, _dictated: unknown, extra: object) => {
    const item = { text, route, op: "unset", ...extra } as typeof items[number];
    items.push(item); el.sentItems!.push(item);
    return item;
  };
  ctx.sentTry = async (item: { text: string; route: string; op: string }) => { tried.push({ text: item.text, route: item.route, op: item.op }); return "landed"; };
  ctx.sentAway = (_el: unknown, item: unknown) => { el.sentItems = el.sentItems!.filter((m: unknown) => m !== item); };
  Object.assign(vm.runInContext("outboxPage", ctx), { layout: "desk", ready: ctx.deskRelease, restored: ctx.deskRestored });
  return { ctx, el, sent, calls, items, tried };
}

test("a message that left the row with its file still going is posted as one message once the file is stored, and its record goes when the board has it", async () => {
  const { ctx, el, items, tried } = deskOutbox();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  el.ta.value = "on its way";
  await ctx.doSend("c1", { advance: false });
  assert.equal(items.length, 1, "its bubble stands at the press");
  assert.equal(tried.length, 0, "nothing is posted yet");
  assert.equal(ctx.outboxAhead("c1"), true);
  await landed(XHR.all[0], "shot.png");
  await tick();
  assert.deepEqual(tried.map(t => [t.text, t.route, t.op === items[0].op]), [["on its way\n/uploads/17000-shot.png", "/send?box=c1", true]],
    "posted as the one message, under the id it was drawn with at the press");
  assert.equal(items[0].pend, undefined, "its row shows the files as the board keeps them, not their marks");
  assert.equal(ctx.outboxAhead("c1"), false, "and nothing of it is kept once the board has it");
});

test("a send pressed behind one that waits on its files is drawn at once and posted after it", async () => {
  const { ctx, el, items, tried } = deskOutbox();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  el.ta.value = "see the picture";
  await ctx.doSend("c1", { advance: false });
  el.ta.value = "and then this";
  await ctx.doSend("c1", { advance: false });
  assert.equal(el.ta.value, "", "the second leaves the row too");
  assert.equal(items.length, 2, "both stand in the card");
  assert.equal(tried.length, 0, "the second does not go ahead of the picture");
  await landed(XHR.all[0], "shot.png");
  await tick();
  assert.deepEqual(tried.map(t => t.text), ["see the picture\n/uploads/17000-shot.png", "and then this"], "in the order they were pressed");
});

test("the cross on a message waiting on its files gives its words back, after what the row holds now, and lets its file go", async () => {
  const { ctx, el, items } = deskOutbox();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  el.ta.value = "first words";
  await ctx.doSend("c1", { advance: false });
  el.ta.value = "typed since";
  assert.equal(ctx.outboxAct(items[0].op, "cross", { back: ctx.deskBack }), true);
  assert.equal(XHR.all[0].aborted, true, "the upload is let go");
  assert.equal(el.sentItems!.length, 0, "the bubble goes");
  assert.equal(el.ta.value, "typed since\n\nfirst words", "the words come back after what was typed since, never over it");
  assert.equal(ctx.outboxAhead("c1"), false);
});

test("the rail sends the very text the box used to carry once an address was written into it", async () => {
  // the old path is still in card-logic.js (attach): run it, and run the rail, on the same words and files
  const old = page(), box = { value: "have a look", selectionStart: 11, selectionEnd: 11, selectionDirection: "none",
    setSelectionRange() {}, dispatchEvent() {} };
  const names = ["shot.png", "brief.pdf", "second.jpg"];
  Object.assign(old, { uploadAttachment: async f => "/uploads/17000-" + f.name, attachmentNotice() {}, Event: class Event {} } satisfies MacAttachRailOldPage);
  await old.attach(names.map(n => file(n, 4000)), box);
  const was = box.value.trim();

  const { ctx, el, sent } = desk();
  ctx.trayAdd("c1", names.map(n => file(n, 4000)));
  for (let i = 0; i < names.length; i++) await landed(XHR.all[i], names[i]);
  el.ta.value = "have a look";
  await ctx.doSend("c1", { advance: false });
  assert.deepEqual(sent.map(s => s.text), [was]);
  assert.equal(was, "have a look\n/uploads/17000-shot.png\n/uploads/17000-brief.pdf\n/uploads/17000-second.jpg");
});

test("a file that did not upload stays in the rail when the rest is sent", async () => {
  const { ctx, el, sent } = desk();
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png"), file("notes.zip", 10, "application/zip")]);
  await landed(XHR.all[0], "shot.png");
  el.ta.value = "words";
  await ctx.doSend("c1", { advance: false });
  assert.deepEqual(sent.map(s => s.text), ["words\n/uploads/17000-shot.png"]);
  assert.deepEqual(el.trayItems.map(it => it.name), ["notes.zip"], "the refused square is not lost");
});

test("the arrow and Enter send files alone, and press nothing with an empty box and rail", async () => {
  const { ctx, el, calls } = desk();
  ctx.composerArrow("c1");
  ctx.composerEnter({ key: "Enter", preventDefault() {} }, "c1");
  assert.equal(calls.length, 0, "nothing to send");
  ctx.trayAdd("c1", [file("shot.png", 4000, "image/png")]);
  await landed(XHR.all[0], "shot.png");
  ctx.composerArrow("c1");
  assert.equal(calls.length, 1);
  ctx.trayAdd("c1", [file("again.png", 4000, "image/png")]);
  await landed(XHR.all[1], "again.png");
  ctx.composerEnter({ key: "Enter", preventDefault() {} }, "c1");
  assert.equal(calls.length, 2);
});

// ---- the page, read as written -----------------------------------------------------
test("the desktop card seats the rail over the row and adds files through it from plus, paste and drop", () => {
  const html = read("index.html");
  assert.ok(html.includes('const tray = h("div", "tray");'));
  assert.ok(html.includes("pendwrap.append(meta, sentwrap, tray, bottombar);"));
  assert.ok(!html.includes("composebox"), "the tray and the row are held in a box of their own");
  assert.ok(html.includes("wireAttachmentTransfer(ta, files => trayAdd(b.id, files));"), "paste and drop go to the rail");
  const change = html.slice(html.indexOf('clipfile.addEventListener("change"'), html.indexOf("head.addEventListener(\"click\"", html.indexOf('clipfile.addEventListener("change"')));
  assert.match(change, /trayAdd\(b\.id, files\)/, "the plus goes to the rail");
  assert.ok(!/\battach\(files, ta\)/.test(html), "no picker still writes the address into the box");
  assert.ok(!/wireAttachmentTransfer\(ta\);/.test(html), "no drop still writes the address into the box");
  assert.match(html, /tray, trayItems: \[\], trayHold: null/);
  assert.ok(html.includes("trayDrop(els[id]);"), "a card that goes takes its rail with it");
  assert.match(html, /traySendable\(els\[b\.id\]\) \|\| arrowAgainFor\(b\.id\)/, "the send square shows for files alone");
});

test("the rail's script and rules are the shared ones, kept once", () => {
  const logic = read("card-logic.js"), tokens = read("card-tokens.css"), phone = read("m.html"), desk = read("index.html");
  for (const name of ["trayAdd", "trayMessage", "trayTake", "trayDrop", "trayHoldSend", "backoffMs"])
    assert.ok(logic.includes(`function ${name}(`), `card-logic.js ships ${name}`);
  for (const name of ["trayAdd", "traySquare", "trayLeave", "trayDraw", "backoffMs"])
    for (const [where, text] of [["m.html", phone], ["index.html", desk]])
      assert.ok(!text.includes(`function ${name}(`), `${where} no longer carries its own ${name}`);
  assert.ok(!phone.includes("const TRAY_") && !desk.includes("const TRAY_"));
  for (const rule of [".tray{", ".tray.on{", ".tsq{", ".tsqface{", ".tsqring{", ".tsqbang{", ".tsqx{"])
    assert.ok(tokens.includes(rule), `card-tokens.css ships ${rule}`);
  for (const rule of [".tray{", ".tsq{", ".tsqface{", ".tsqx{", ".tsqbang{"])
    for (const [where, text] of [["m.html", phone], ["index.html", desk]])
      assert.ok(!new RegExp("^\\s*" + rule.replace(/[.{]/g, "\\$&"), "m").test(text), `${where} keeps no copy of ${rule}`);
});

test("the rail's rules add no accent, no purple and no text", () => {
  const tokens = read("card-tokens.css");
  const from = tokens.indexOf("/* ---- the files picked for the next message");
  assert.ok(from > 0, "the rail's rules stand under their own heading");
  const to = tokens.indexOf("/* ---- ", from + 1);   // the next section's heading, or the file's end
  const rules = tokens.slice(from, to > 0 ? to : undefined);
  assert.ok(!/--accent/.test(rules), "no --accent");
  // every literal colour is a warm grey, white or the dark of the card's ink: none has green below both red and blue
  const colours = [...rules.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map(m => {
    const hex = m[1].length === 3 ? [...m[1]].map(c => c + c).join("") : m[1];
    return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  }).concat([...rules.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)].map(m => m.slice(1, 4).map(Number)));
  assert.ok(colours.length >= 4, "the rail's own colours were found");
  for (const [r, g, b] of colours) assert.ok(!(g < r - 8 && g < b - 8), `rgb(${r},${g},${b}) leans purple`);
  assert.ok(!/purple|violet|indigo|lavender|magenta/i.test(rules), "no purple by name");
  const contents = [...rules.matchAll(/(?<![-\w])content\s*:\s*([^;}]*)/g)].map(m => m[1].trim());
  assert.deepEqual(contents, ['""'], "the only generated content is the cross's empty hit area");
});
