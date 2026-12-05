// The ring a magic box shows while its agent's page is on its way, the same on the
// Mac and the phone (magicSign in card-logic.js, .mbring in card-tokens.css):
//   download  the page's text is read from /magic/body as it comes (magicBodyRead),
//             and the share of it in, against the size the board names for it
//             (X-Magic-Size), is what the ring has filled
//   start-up  once the text is in, until the page says it has loaded, the ring is
//             full and turns; a size that is not known turns it all the while
//   look      a thin light track with a darker arc growing clockwise from the top,
//             small, in the board's ink, shown only after a short moment, and the
//             old sweep across the phone's box is gone
// No browser is started.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const ROOT = process.env.MAGIC_BOX_SOURCE_ROOT || path.join(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js");
const MagicBox: MagicBoxApi = (() => { const scope = vm.createContext({}); vm.runInContext(read("magic-box.js"), scope); return scope.MagicBox; })();

// ---- the download: the text read as it comes ------------------------------------------
// magicBodyRead, taken out of the page's code and run against a stand-in fetch
function reader(answer: (url: string, init: RequestInit) => Promise<Response>) {
  const source = LOGIC.match(/async function magicBodyRead\(url, init, onShare\)\{[\s\S]*?\n\}\n/)![0];
  const ctx = vm.createContext({ fetch: answer, TextDecoder, Number, Math, JSON });
  vm.runInContext(source + ";this.magicBodyRead = magicBodyRead;", ctx);
  return ctx.magicBodyRead as (url: string, init: RequestInit, onShare: (share: number) => void) => Promise<unknown>;
}
// an answer that comes in the pieces given, naming size as the text's size when it is given
function pieces(parts: Uint8Array[], size: number | null, status = 200) {
  const stream = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(p); c.close(); } });
  return new Response(stream, { status, headers: size === null ? {} : { "X-Magic-Size": String(size) } });
}

test("the text is read as it comes and each piece says how much of the whole is in", async () => {
  const text = JSON.stringify({ box: "1.1", kind: "html", rev: 4, html: "<p>" + "x".repeat(396) + "</p>" });
  const bytes = Buffer.from(text);
  const cut = [0, 100, 200, 300, bytes.length].map(n => Math.floor(n));
  const parts = cut.slice(1).map((end, i) => new Uint8Array(bytes.subarray(cut[i], end)));
  const shares: number[] = [];
  const asked: [string, RequestInit][] = [];
  const body = await reader(async (url, init) => { asked.push([url, init]); return pieces(parts, bytes.length); })("/magic/body?box=1.1", { cache: "no-store" }, s => shares.push(s));
  assert.deepEqual(body, JSON.parse(text));
  assert.equal(shares.length, 4, "one word for each piece");
  assert.deepEqual(shares.map(s => +s.toFixed(3)), [100, 200, 300, bytes.length].map(n => +(n / bytes.length).toFixed(3)));
  assert.equal(shares[shares.length - 1], 1, "the last piece makes it whole");
  assert.ok(shares.every((s, i) => s > 0 && s <= 1 && (!i || s > shares[i - 1])), "it only grows");
  assert.deepEqual(asked, [["/magic/body?box=1.1", { cache: "no-store" }]], "the same request as ever");
});

test("a letter cut between two pieces is read whole", async () => {
  const text = JSON.stringify({ kind: "text", text: "café — \u{1F600}" });
  const bytes = Buffer.from(text);
  const at = bytes.indexOf(0xc3) + 1;   // between the two bytes of the e with its accent
  const body = await reader(async () => pieces([new Uint8Array(bytes.subarray(0, at)), new Uint8Array(bytes.subarray(at))], bytes.length))("/x", {}, () => {});
  assert.deepEqual(body, JSON.parse(text));
});

test("the size is the board's, never a guess: an answer that names none is read whole and says it cannot tell, which turns the ring", async () => {
  const text = JSON.stringify({ kind: "html", html: "<p>a</p>" });
  const shares: (number | null)[] = [];
  const body = await reader(async () => pieces([new Uint8Array(Buffer.from(text))], null))("/x", {}, s => shares.push(s));
  assert.deepEqual(body, JSON.parse(text));
  assert.deepEqual(shares, [null], "no share at all left the ring standing empty and still");
  // and a size of nothing is none
  const heard: (number | null)[] = [];
  const zero = await reader(async () => pieces([new Uint8Array(Buffer.from(text))], 0))("/x", {}, s => heard.push(s));
  assert.deepEqual(zero, JSON.parse(text));
  assert.deepEqual(heard, [null]);
  // a board that names none, as one not restarted since the ring came: both pages keep
  // the null as the share, which turns the ring (magicSign), never a fill of nothing
  const k = ringView();
  k.view.draw({ kind: "html", box: "m1", rev: 1 }, null, true);
  k.sign(true, shares[0]);
  assert.deepEqual([(k.view.ring as Fake).classes.has("turn"), (k.view.ring as Fake).style.props["--mb-load"]], [true, "1"]);
  for (const [name, page] of [["m.html", read("m.html")], ["index.html", read("index.html")]] as const)
    assert.match(page, /magicBodyRead\("\/magic\/body\?box=" \+ encodeURIComponent\(id\), \{[^}]*\}, share => \{\n\s+ask\.share = share;/, name);
});

test("a download that fails leaves no share standing: the ring turns until the board is asked again", () => {
  // the Mac's and the phone's fetch, on nothing come: the record goes, and the ring is drawn
  // again with no share, which turns it, rather than left at the share it had reached
  assert.match(read("index.html"), /if \(!box\)\{ MB\.bodies\.delete\(id\); if \(MB\.id === id\) magicLoading\(\); return null; \}/);
  assert.match(read("m.html"), /if \(!box\)\{ PB\.bodies\.delete\(id\); if \(PB\.id === id\) phoneMagicLoading\(\); return null; \}/);
  // with the record gone the share both pages hand the ring is null
  assert.match(read("index.html"), /const ask = MB\.id === null \? null : MB\.bodies\.get\(MB\.id\);\n\s+magicSign\(MB\.view, true, ask && !ask\.box \? ask\.share : null\)/);
  assert.match(read("m.html"), /const ask = PB\.id === null \? null : PB\.bodies\.get\(PB\.id\);\n\s+magicSign\(PB\.view, PB\.drawn, ask && !ask\.box \? ask\.share : null\)/);
});

test("a share is never past the whole, whatever the size said", async () => {
  const bytes = Buffer.from(JSON.stringify({ kind: "text", text: "0123456789" }));
  const shares: number[] = [];
  await reader(async () => pieces([new Uint8Array(bytes)], 5))("/x", {}, s => shares.push(s));
  assert.deepEqual(shares, [1]);
});

test("nothing comes of an answer that is not the text: refused, cut off or not JSON", async () => {
  const text = new Uint8Array(Buffer.from('{"kind":"text"}'));
  assert.equal(await reader(async () => pieces([text], text.length, 404))("/x", {}, () => {}), null);
  assert.equal(await reader(async () => { throw new TypeError("network"); })("/x", {}, () => {}), null);
  assert.equal(await reader(async () => pieces([new Uint8Array(Buffer.from("not json"))], 8))("/x", {}, () => {}), null);
  const cut = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(text.subarray(0, 4)); c.error(new TypeError("cut")); } });
  assert.equal(await reader(async () => new Response(cut, { headers: { "X-Magic-Size": String(text.length) } }))("/x", {}, () => {}), null);
});

test("both pages read a box's text through it, and the Mac and the phone alike are told the share", () => {
  const phone = read("m.html"), board = read("index.html");
  for (const [name, page] of [["m.html", phone], ["index.html", board]] as const) {
    assert.match(page, /magicBodyRead\("\/magic\/body\?box=" \+ encodeURIComponent\(id\)/, name + " reads the text as it comes");
    assert.ok(!/fetch\("\/magic\/body/.test(page), name + " fetches the text whole");
    assert.match(page, /magicSign\(/, name + " shows the ring");
  }
  assert.match(phone, /magicSign\(PB\.view, PB\.drawn, ask && !ask\.box \? ask\.share : null\)/);
  assert.match(board, /magicSign\(MB\.view, true, ask && !ask\.box \? ask\.share : null\)/);
  assert.match(board, /loaded: \(\) => magicLoading\(\)/, "the Mac's ring goes when the page says it has loaded");
});

// ---- the board says the size ------------------------------------------------------------
test("GET /magic/body names its own size in bytes, which the ring fills against", async () => {
  const board = await startBoard({});
  try {
    const html = "<!doctype html><p>" + "café ".repeat(5000) + "</p>";
    const put = await fetch(`${board.origin}/magic?box=0&kind=html`, { method: "POST", body: html });
    assert.equal(put.status, 200);
    const got = await fetch(`${board.origin}/magic/body?box=0`);
    const raw = Buffer.from(await got.arrayBuffer());
    assert.equal(got.headers.get("x-magic-size"), String(raw.length));
    assert.ok(raw.length > html.length, "its size is the bytes, not the letters");
    assert.equal(JSON.parse(raw.toString()).html, html);
    const none = await fetch(`${board.origin}/magic/body?box=1.1`);
    assert.equal(none.headers.get("x-magic-size"), null, "an answer that is no text names no size");
  } finally { await board.stop(); }
});

// ---- the view and the ring ----------------------------------------------------------------
// magicView and magicSign run against stand-in elements, as the box's own unit tests do
type Fake = { tag: string; className: string; classes: Set<string>; style: { props: Record<string, string>; setProperty(k: string, v: string): void; removeProperty(k: string): void };
  dataset: Record<string, string>; attrs: Record<string, string>; innerHTML: string; childNodes: Fake[]; parent?: Fake;
  classList: { toggle(c: string, on?: boolean): boolean; contains(c: string): boolean; add(c: string): void; remove(c: string): void };
  setAttribute(k: string, v: string): void; addEventListener(): void; querySelector(s: string): Fake | null; appendChild(n: Fake): void; append(...n: Fake[]): void; remove(): void; isConnected: boolean;
  contentWindow?: { id: number; postMessage(): void }; clientWidth?: number };
function ringView(more: { loaded?: () => void } = {}) {
  let onMessage: ((e: { source: unknown; data: unknown }) => void) | null = null;
  let frames = 0;
  // the timers the view sets, held to be run by a test (a page's half second to say its word)
  const timers: [() => void, number][] = [];
  const node = (tag: string, cls = ""): Fake => {
    const classes = new Set(cls.split(" ").filter(Boolean));
    const n: Fake = { tag, className: cls, classes, innerHTML: "", dataset: {}, attrs: {}, childNodes: [], isConnected: true,
      style: { props: {}, setProperty(k, v) { this.props[k] = v; }, removeProperty(k) { delete this.props[k]; } },
      classList: { toggle(c, on) { const want = on === undefined ? !classes.has(c) : on; if (want) classes.add(c); else classes.delete(c); return want; },
        contains: c => classes.has(c), add: c => { classes.add(c); }, remove: c => { classes.delete(c); } },
      setAttribute(k, v) { n.attrs[k] = v; }, addEventListener() {}, querySelector() { return null; },
      appendChild(c) { n.append(c); }, append(...c) { for (const x of c) { x.parent = n; n.childNodes.push(x); } },
      remove() { if (n.parent) n.parent.childNodes = n.parent.childNodes.filter(x => x !== n); n.parent = undefined; } };
    if (tag === "iframe") { n.contentWindow = { id: frames++, postMessage() {} }; n.clientWidth = 398; }
    return n;
  };
  const body = node("div", "mbbody");
  Object.defineProperty(body, "textContent", { set() { body.childNodes = []; }, get() { return ""; } });
  const el = node("div", "magicbox");
  const ctx = vm.createContext({ MagicBox, getComputedStyle: () => ({ getPropertyValue: () => "0" }), document: { body: node("body"), activeElement: null },
    setTimeout: (f: () => void, ms: number) => { timers.push([f, ms]); }, Date, navigator: {}, fetch: () => new Promise(() => {}), h: node, JSON, Number, Math, String,
    addEventListener: (type: string, f: typeof onMessage) => { if (type === "message") onMessage = f; } });
  vm.runInContext(LOGIC.match(/function magicView\(el, hooks = \{\}\)\{[\s\S]*?\n  return view;\n\}/)![0] + ";this.magicView = magicView;" +
    LOGIC.match(/const MAGIC_RING = [\s\S]*?\nfunction magicSign\([\s\S]*?\n\}\n/)![0] + ";this.magicSign = magicSign;", ctx);
  Object.assign(el, { querySelector: (s: string) => s === ".mbbody" ? body : null, lastElementChild: null });
  const made = ctx.magicView(el, { placed() {}, keep: 2, keepLoaded: true, ...more });
  // the page says it has loaded, as its holder and the page tell the board
  const load = (run: { frame: Fake; word: string }) => { onMessage!({ source: run.frame.contentWindow, data: true }); onMessage!({ source: run.frame.contentWindow, data: run.word }); };
  // only its holder says it loaded: the page's word never follows
  const bare = (run: { frame: Fake }) => onMessage!({ source: run.frame.contentWindow, data: true });
  // the timers set for a time, run and let go
  const run = (ms: number) => { for (const t of timers.splice(0).filter(([, at]) => at === ms)) t[0](); };
  return { view: made, el, body, sign: (on: boolean, share: number | null) => ctx.magicSign(made, on, share), load, bare, run };
}

test("what the box waits for: its text, then its page, and nothing once the page has said it loaded", () => {
  const k = ringView();
  assert.equal(k.view.stage(), "", "a box with nothing in it waits for nothing");
  // a box drawn held before its body is in (the card says it holds a page): the text is what it waits for
  k.view.draw({ kind: "html", box: "m1", rev: 1 }, null, true);
  assert.equal(k.view.stage(), "text");
  // the text in, the page held to be made once the card settles: the page is
  k.view.draw({ kind: "html", box: "m1", rev: 1, html: "<p>a</p>" }, null, true);
  assert.equal(k.view.stage(), "start");
  assert.equal(k.view.load(), true);
  assert.equal(k.view.stage(), "start", "made and not yet loaded");
  k.load(k.view.page);
  assert.equal(k.view.stage(), "", "loaded");
  // a page made at once, as the Mac makes it and a light page on the phone
  k.view.draw({ kind: "html", box: "m2", rev: 1, html: "<p>b</p>" });
  assert.equal(k.view.stage(), "start");
  k.view.draw({ kind: "text", box: "m3", rev: 1, text: "words" });
  assert.equal(k.view.stage(), "", "words wait for nothing");
});

test("the arc fills as the text comes, then the ring is full and turns until the page has loaded", () => {
  const k = ringView();
  const ring = () => k.view.ring as Fake | undefined;
  assert.equal(ring(), undefined, "none is made before it is wanted");
  k.sign(true, null);
  assert.equal(k.el.classes.has("loading"), false);
  assert.equal(ring(), undefined, "a box that waits for nothing makes none");
  k.view.draw({ kind: "html", box: "m1", rev: 1 }, null, true);
  // download: the share is the fill, and it does not turn
  for (const share of [0, 0.25, 0.5, 1]) {
    k.sign(true, share);
    assert.equal(k.el.classes.has("loading"), true);
    assert.equal(ring()!.style.props["--mb-load"], String(share));
    assert.equal(ring()!.classes.has("turn"), false, "a ring that knows how far it is does not turn");
  }
  assert.ok(k.body.childNodes.includes(ring()!), "it stands in the box's body");
  assert.equal(ring()!.attrs["aria-hidden"], "true");
  // a size not known turns it all the while, as full as it can say
  k.sign(true, null);
  assert.deepEqual([ring()!.classes.has("turn"), ring()!.style.props["--mb-load"]], [true, "1"]);
  // a share is held to 0 and 1
  k.sign(true, 7); assert.equal(ring()!.style.props["--mb-load"], "1");
  k.sign(true, -3); assert.equal(ring()!.style.props["--mb-load"], "0");
  k.sign(true, 0.4);
  // start-up: the text is in, the arc is full and turns, whatever the share said
  k.view.draw({ kind: "html", box: "m1", rev: 1, html: "<p>a</p>" }, null, true);
  k.sign(true, 0.4);
  assert.deepEqual([ring()!.classes.has("turn"), ring()!.style.props["--mb-load"]], [true, "1"]);
  k.view.load();
  k.sign(true, null);
  assert.equal(ring()!.classes.has("turn"), true);
  // loaded: it goes, and the next page's ring starts empty
  k.load(k.view.page);
  k.sign(true, null);
  assert.equal(k.el.classes.has("loading"), false);
  assert.deepEqual([ring()!.classes.has("turn"), ring()!.style.props["--mb-load"]], [false, "0"]);
  k.view.draw({ kind: "html", box: "m2", rev: 1 }, null, true);
  k.sign(true, 0.1);
  assert.deepEqual([k.el.classes.has("loading"), ring()!.classes.has("turn"), ring()!.style.props["--mb-load"]], [true, false, "0.1"]);
  // a page not wanted to show it (the phone's drawer with nothing drawn) wears none
  k.sign(false, 0.1);
  assert.equal(k.el.classes.has("loading"), false);
});

test("the view keeps the ring as it empties the box, whatever the box holds next", () => {
  const k = ringView();
  k.view.draw({ kind: "html", box: "m1", rev: 1 }, null, true);
  k.sign(true, 0.3);
  const ring = k.view.ring as Fake;
  k.view.draw({ kind: "html", box: "m1", rev: 1, html: "<p>a</p>" });
  assert.ok(k.body.childNodes.includes(ring), "drawn again, the ring stays");
  assert.equal(k.body.childNodes.filter(n => n.tag === "iframe").length, 1);
  k.view.clear();
  assert.deepEqual(k.body.childNodes, [ring], "cleared, only the ring is left, and it is hidden by the box's class");
  k.sign(true, null);
  assert.equal(k.el.classes.has("loading"), false);
});

test("a page taken down after its tries is no longer on its way: the board is told, so no ring turns on the empty box", () => {
  let told = 0;
  const k = ringView({ loaded: () => { told++; k.sign(true, null); } });
  k.view.draw({ kind: "html", box: "m1", rev: 1, html: "<p>a</p>" });
  k.sign(true, null);
  assert.deepEqual([k.view.stage(), (k.view.ring as Fake).classes.has("turn")], ["start", true]);
  // each load its word does not follow makes the page afresh, three more times, then takes it down
  for (let tries = 0; tries <= 3; tries++) {
    k.bare(k.view.page);
    k.run(500);
    assert.equal(told, tries < 3 ? 0 : 1, "told only once it is taken down");
  }
  assert.equal(k.view.page, null);
  assert.equal(k.view.stage(), "");
  assert.equal(k.el.classes.has("loading"), false, "the ring goes with the page");
});

test("a share not yet known turns the ring: before the answer has begun to come, and once the text is in while the box still waits", () => {
  // both pages start a fetch's share as unknown, so a slow first byte turns the ring, never an empty still one
  assert.match(read("index.html"), /const ask = \{ rev, box: null, share: null \};/);
  assert.match(read("m.html"), /const ask = \{ asked: rev, rev, box: null, seen: null, share: null \};/);
  // the phone's text asked again after a download broke off is in before the box is drawn: the ring turns meanwhile
  assert.match(read("m.html"), /Object\.assign\(ask, \{ rev: box\.rev, box, seen \}\);\n(\s*\/\/.*\n)*\s*if \(PB\.id === id\) phoneMagicLoading\(\);\n\s*return ask;/);
});

// ---- the look ------------------------------------------------------------------------------
const CSS = read("card-tokens.css");
const ring = (selector: string) => {
  const at = CSS.indexOf(selector + "{");
  assert.ok(at >= 0, "no rule for " + selector);
  return CSS.slice(at + selector.length + 1, CSS.indexOf("}", at));
};

test("the ring is a thin light track under a darker arc from the top, small and in the board's ink", () => {
  const track = ring(".magicbox .mbtrack"), arc = ring(".magicbox .mbarc"), spin = ring(".magicbox .mbspin");
  // the ink the board's own sheet has, mixed with the card's paper: never a colour of its own
  for (const rule of [track, arc, spin]) assert.match(rule, /stroke:color-mix\(in srgb, var\(--ink\) \d+%, var\(--card\)\)/);
  const share = (rule: string) => +/var\(--ink\) (\d+)%/.exec(rule)![1];
  assert.ok(share(track) < share(arc) && share(arc) <= 80, "the arc is darker than the track");
  assert.match(ring(".magicbox .mbring svg"), /stroke-width:2\.2px/);
  // clockwise from the top: the circle starts at three o'clock and is turned a quarter back, and its dash is how much is in
  assert.match(arc, /transform:rotate\(-90deg\)/);
  assert.match(ring(".magicbox .mbarc circle"), /stroke-dasharray:100 100; stroke-dashoffset:calc\(100 - var\(--mb-load, 0\) \* 100\)/);
  assert.match(CSS, /\.magicbox \.mbring\[data-fill="0"\] \.mbarc, \.magicbox \.mbring\.turn \.mbarc\{opacity:0\}/);
  // small, the size of a toolbar icon: 1.4 of the cross's seat, less in a box too small for that, and centred
  const box = ring(".magicbox .mbring");
  assert.match(box, /width:min\(calc\(var\(--mb-x\) \* 1\.4\), 30%\)/);
  assert.match(box, /left:50%; top:50%/);
  assert.match(box, /aspect-ratio:1/);
  assert.match(box, /pointer-events:none/);
  // turning: a transform alone, round once a second or so, slower with reduced motion, never still
  assert.match(spin, /animation:mbturn 1\.1s linear infinite paused/);
  assert.match(spin, /conic-gradient\(from 0deg, transparent, #000\)/);
  assert.match(CSS, /@keyframes mbturn\{from\{transform:rotate\(-90deg\)\} to\{transform:rotate\(270deg\)\}\}/);
  assert.match(CSS, /prefers-reduced-motion: reduce\)\{\s*\.magicbox \.mbspin\{animation-duration:3\.2s !important\}/);
  assert.match(ring(".magicbox .mbring.turn .mbspin"), /animation-play-state:running/);
  // the arc goes out as the turn comes in, so one ring changes into the other
  assert.match(CSS, /\.magicbox \.mbring\.turn \.mbarc\{opacity:0\}/);
  // no purple anywhere in what the ring is drawn with
  const drawn = CSS.slice(CSS.indexOf(".magicbox.loading .mbbody::before"), CSS.indexOf("@keyframes mbturn"));
  assert.ok(!/432BFF/i.test(drawn), "the banned blue");
  assert.deepEqual(drawn.match(/#[0-9a-f]{3,8}\b/gi), ["#000", "#000"], "a colour of its own: only the mask's opaque end");
});

test("it comes only after a moment, so a page that loads at once shows none", () => {
  const shown = ring(".magicbox.loading .mbring");
  assert.match(shown, /display:block; animation:mbringin \.25s ease-out \.15s both/);
  assert.match(CSS, /@keyframes mbringin\{from\{opacity:0\} to\{opacity:1\}\}/);
  assert.match(ring(".magicbox .mbring"), /display:none/, "none when the box is not loading");
  // a ring that is not wanted is not drawn: the box wears the class only while it waits
  assert.match(LOGIC, /view\.el\.classList\.toggle\("loading", stage !== ""\)/);
});

test("the paper over the page is the box's own on both pages, and the sweep across the phone's box is gone", () => {
  assert.match(CSS, /\.magicbox\.loading \.mbbody::before\{content:""; position:absolute; inset:0; z-index:1; pointer-events:none; background:var\(--card\)\}/);
  assert.match(CSS, /\.magicbox\.loading \.mbbody\[data-kind="html"\]\{margin:0\}/);
  const phone = read("m.html");
  assert.ok(!/mbwait/.test(phone) && !/mbwait/.test(CSS), "the sweep's motion");
  assert.ok(!/#mbface\.loading \.mbbody::(before|after)/.test(phone), "the sweep's rules");
  assert.ok(!/soft light/.test(read("ts/pages/phone/8-magic-box-drawer.ts")), "the sweep's words");
  // what the phone keeps of it: the body stands where the page's frame will
  assert.match(phone, /#mbface\.loading \.mbbody\[data-kind="html"\]\{margin:0\}/);
  assert.match(phone, /#mbface\.full\.loading \.mbbody\[data-kind="html"\]\{margin-top:env\(safe-area-inset-top, 0px\)\}/);
});
