// The phone page while the board restarts, and when the page's own files change
// under it (THE BOARD RESTARTING: restartCover in card-logic.js, and m.html's use
// of it). The white screen over the whole page says "Your board isn't answering"
// with "Trying again" under it after two readings in a row the board did not
// answer, the board having been silent for 5 s since the first (longer than a
// restart takes), never after one, and never a reason, since the page does not know one;
// it says "Your board is restarting" with "Back in a moment" only when an answered
// reading names another run of the board, which is a restart the page has heard of.
// It goes when a reading is answered, once it has stood a second. A new mark
// of the page's files reloads the page once nothing is being typed, no input method
// is composing and no reply box listens, after "Facilitator was updated." and
// "Reloading", and only once for each new mark. A new version of the board does
// not reload the page: the version shown in the heading, and the copy of it kept in
// the phone, take it in place. Its two lines stand
// as the server-down screen's do, a line drawing beside the first and the card's
// spinner beside the second, turning while the screen is up and until it has
// faded; in the Mac's narrow view it is the same, over the whole window the page
// fills. The first tests run the cover and the page's functions on their own; one
// runs the page's reading code (the block from "reading the board" up to
// resume()) against answers this test writes, so what is checked is what a reading
// does; the last two run the reloads with the page's speech to text wiring on
// dictation.js itself. Every clock is the test's own. No browser and no server,
// and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const SHEET = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const AWAY = ["Your board isn't answering", "Trying again"];
const OFFLINE = ["Your phone is offline", "Waiting for a connection"];
const RESTART = ["Your board is restarting", "Back in a moment"];
const UPDATED = ["Facilitator was updated.", "Reloading"];

function between(text: string, from: string, to: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `no block from ${from}`);
  return text.slice(a, b);
}
// the cover itself, the last block of card-logic.js
function coverBlock(){
  const a = LOGIC.indexOf("// ---- the board restarting, and the page's own new code");
  assert.ok(a >= 0, "card-logic.js has no cover");
  return LOGIC.slice(a);
}
// the heading's mark and version and the copy kept in the phone (brandPaint, brandVersion),
// and the phone's use of the cover with the version's reading beside it
const BRAND_BLOCK = () => between(HTML, "// the heading's mark and version are the board page's own", "function setHome(on");
const PHONE_BLOCK = () => BRAND_BLOCK() + "\n" + between(HTML, "// A NEW VERSION OF THE BOARD", "// the fetch and the render each get");

// the cover as restartCover hands it to its page (RestartCoverApi in card-logic.d.ts)
interface CoverApi {
  away(): void; longAway(): boolean; answered(run: string | null | undefined): void; codeSeen(mark: string | null | undefined): void;
  listens(on: boolean): void; retry(): void; reloading(): boolean; waiting(): boolean; listening(): boolean;
}
type Listener = (e: FakeEvent) => void;
interface FakeEvent {
  type: string; prevented: boolean; stopped: boolean; immediate?: boolean; isTrusted?: boolean; cancelable?: boolean; metaKey?: boolean;
  preventDefault(): void; stopPropagation(): void; stopImmediatePropagation(): void;
}
function event(type: string): FakeEvent{
  return { type, prevented: false, stopped: false, cancelable: true,
    preventDefault(){ this.prevented = true; }, stopPropagation(){ this.stopped = true; },
    stopImmediatePropagation(){ this.stopped = true; this.immediate = true; } };
}
function clock(){
  let now = 1_000_000, next = 1;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  return {
    now: () => now,
    setTimeout(fn: () => void, ms = 0){ const id = next++; timers.set(id, { at: now + Math.max(0, ms), fn }); return id; },
    clearTimeout(id?: number | null){ if (id != null) timers.delete(id); },
    setInterval(fn: () => void, ms = 0){ const id = next++; timers.set(id, { at: now + Math.max(1, ms), fn, every: Math.max(1, ms) }); return id; },
    clearInterval(id?: number | null){ if (id != null) timers.delete(id); },
    running: () => timers.size,
    advance(ms: number){
      const end = now + ms;
      for (;;){
        let due: [number, { at: number; fn: () => void; every?: number }] | null = null;
        for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        if (due[1].every) due[1].at += due[1].every; else timers.delete(due[0]);
        now = due[1].at - (due[1].every || 0);
        due[1].fn();
      }
      now = end;
    },
  };
}

// the few parts of the page's markup the cover's code makes and moves: an element
// with its classes, its attributes, its data, its words, its drawn markup and the
// elements in it
type FakeNode = {
  tag: string; id: string; className: string; text: string; html: string; kids: FakeNode[]; parent: FakeNode | null;
  dataset: Record<string, string>; attrs: Record<string, string>; on: Record<string, Listener>;
  classList: { add(...k: string[]): void; remove(...k: string[]): void; contains(k: string): boolean; toggle(k: string, on?: boolean): void };
  innerHTML: string;
  readonly firstElementChild: FakeNode | null; readonly lastElementChild: FakeNode | null;
  setAttribute(k: string, v: string): void;
  appendChild(kid: FakeNode): FakeNode; replaceChildren(...kids: FakeNode[]): void; prepend(kid: FakeNode): void;
  insertBefore(kid: FakeNode, before: FakeNode | null): void;
  addEventListener(type: string, fn: Listener): void;
};
function node(tag: string, className = "", text = ""): FakeNode{
  const classes = new Set(className.split(" ").filter(Boolean));
  const el: FakeNode = {
    tag, id: "", className, text, html: "", kids: [], parent: null, dataset: {}, attrs: {}, on: {},
    classList: { add: (...k) => { for (const c of k) classes.add(c); }, remove: (...k) => { for (const c of k) classes.delete(c); },
                 contains: k => classes.has(k),
                 toggle: (k, on = !classes.has(k)) => { if (on) classes.add(k); else classes.delete(k); } },
    get innerHTML(){ return el.html; },
    set innerHTML(v){ el.html = v; },
    get firstElementChild(){ return el.kids[0] ?? null; },
    get lastElementChild(){ return el.kids[el.kids.length - 1] ?? null; },
    setAttribute(k, v){ el.attrs[k] = String(v); },
    appendChild(kid){ el.insertBefore(kid, null); return kid; },
    replaceChildren(...kids){ for (const k of el.kids) k.parent = null; el.kids = []; for (const k of kids) el.insertBefore(k, null); },
    prepend(kid){ el.insertBefore(kid, el.kids[0] ?? null); },
    insertBefore(kid, before){
      if (kid.parent) kid.parent.kids.splice(kid.parent.kids.indexOf(kid), 1);
      const at = before ? el.kids.indexOf(before) : -1;
      el.kids.splice(at < 0 ? el.kids.length : at, 0, kid);
      kid.parent = el;
    },
    addEventListener(type, fn){ el.on[type] = fn; },
  };
  return el;
}

// a page: its body, the box with the caret, the tab's storage, its history entry
// and its reloads, all fakes the test reads. the cover is the one the page made
function fakes(kept = new Map<string, string>()){
  const c = clock();
  const body = node("body");
  const listeners: Record<string, Listener[]> = {};
  // the device's connection, which the browser says is gone only when it is, and the events it fires
  const navigator = { onLine: true };
  const windowListeners: Record<string, Listener[]> = {};
  const history = { state: null as Record<string, unknown> | null, replaced: 0,
    replaceState(state: Record<string, unknown>){ this.state = state; this.replaced++; } };
  // the heading's version and mark (#homeversion, #homemark), and what the phone keeps for it
  const heading = { version: { textContent: "" }, mark: { style: { backgroundImage: "" }, classList: { add(){} } } };
  const brand = new Map<string, string>();
  const cover = () => body.kids.find(k => k.id === "restarting")!;
  const say = () => cover().firstElementChild!;
  const spinner = () => say().kids.flatMap(p => p.kids).find(k => k.className === "cardspin") ?? null;
  const page = {
    clock: c, kept, history, reloads: 0, body, cover, heading, brand, navigator,
    // the address the page is on: a phone reaches the board over the network, by a tailnet name
    place: { hostname: "board.tail1234.ts.net", href: "https://board.tail1234.ts.net/m", reload(){ page.reloads++; } },
    // the page's own reload (pageReload, m-sw.js): it asks for the page first and reloads only when the board has given
    // it, and says so, as a promise. what it says is the test's to set; the reload is made before the call returns, as a
    // reload that is made at once is
    reloadGives: true, asked: 0,
    pageReload: () => { page.asked++; if (page.reloadGives) page.place.reload(); return Promise.resolve(page.reloadGives); },
    window: { addEventListener(type: string, fn: Listener){ (windowListeners[type] ||= []).push(fn); } },
    fireWindow(type: string, e: FakeEvent = event(type)){ for (const fn of windowListeners[type] || []){ fn(e); if (e.immediate) break; } },
    on: () => cover().classList.contains("on"),
    said: () => cover().classList.contains("said"),
    // each line's words, the drawing beside the first, and the spinner: the line it
    // stands in, whether it is on, its frame
    lines: () => say().kids.map(p => p.text),
    icon: () => say().kids[0]?.kids.find(k => k.className === "ic") ?? null,
    spinner,
    spinLine: () => say().kids.findIndex(p => p.kids.includes(spinner()!)),
    document: {
      hidden: false,
      body,
      activeElement: { tagName: "BODY", isContentEditable: false } as { tagName: string; isContentEditable: boolean },
      addEventListener(type: string, fn: Listener){ (listeners[type] ||= []).push(fn); },
      getElementById: (id: string) => (id === "restarting" ? cover() : id === "homeversion" ? heading.version
        : id === "homemark" ? heading.mark : null),
    },
    fire(type: string){ for (const fn of listeners[type] || []) fn(event(type)); },
    // an event of the test's own making, to every listener of its type
    emit(type: string, e: unknown){ for (const fn of listeners[type] || []) fn(e as FakeEvent); },
    typing(on: boolean){ page.document.activeElement = { tagName: on ? "TEXTAREA" : "BODY", isContentEditable: false }; },
  };
  return page;
}
// the card spinner as card-logic.js makes it, and its frames and step
const FRAMES = ["|", "/", "-", "\\"];
function sandbox(page: ReturnType<typeof fakes>, macHost: unknown = null){
  return {
    macHost, pageReload: () => page.pageReload(),
    navigator: page.navigator, window: page.window,
    markCovers(){},   // the body's mark for a full-screen overlay (markCovers, card-logic.js), which no test here reads
    h: (tag: string, cls?: string | null, text?: string) => node(tag, cls || "", text ?? ""),
    makeCardSpinner: () => { const spin = node("span", "cardspin"); spin.dataset.f = FRAMES[0]; return spin; },
    SPIN_FRAMES: FRAMES, SPIN_STEP_MS: 180,
    setInterval: page.clock.setInterval, clearInterval: page.clock.clearInterval,
    document: page.document,
    sessionStorage: { getItem: (k: string) => page.kept.get(k) ?? null, setItem: (k: string, v: string) => { page.kept.set(k, String(v)); },
                      removeItem: (k: string) => { page.kept.delete(k); } },
    localStorage: { getItem: (k: string) => page.brand.get(k) ?? null, setItem: (k: string, v: string) => { page.brand.set(k, String(v)); },
                    removeItem: (k: string) => { page.brand.delete(k); } },
    history: page.history,
    location: page.place,
    setTimeout: page.clock.setTimeout, clearTimeout: page.clock.clearTimeout,
    Date: { now: page.clock.now },
    // the same clock for the page's own (performance.now), which a reading drawn stamps (readingAt, the input trail's rm)
    performance: { now: page.clock.now },
  };
}

// the cover, and the version's reload and the cover as m.html uses them
function pageParts(kept?: Map<string, string>, macHost: unknown = null){
  const page = fakes(kept);
  const ctx = vm.createContext(sandbox(page, macHost));
  vm.runInContext(coverBlock() + "\n" + PHONE_BLOCK() + "\n" +
    "globalThis.probe = { boardAway, restart, versionSeen, brandStart, BRAND_KEY, AWAY_READS, AWAY_MS, COVER_MIN_MS, COVER_FADE_MS,\n" +
    "  RELOAD_SAY_MS, AWAY_WORDS, RESTART_WORDS, UPDATED_WORDS, COVER_ICONS, PAGE_RELOAD_MARK };", ctx, { filename: "m.html" });
  const p = ctx.probe as {
    boardAway(response: { status: number } | null): void; restart: CoverApi; versionSeen(version: string): void;
    brandStart(): void; BRAND_KEY: string;
    AWAY_READS: number; AWAY_MS: number; COVER_MIN_MS: number; COVER_FADE_MS: number; RELOAD_SAY_MS: number;
    AWAY_WORDS: string[]; RESTART_WORDS: string[]; UPDATED_WORDS: string[]; COVER_ICONS: Record<string, string>; PAGE_RELOAD_MARK: string;
  };
  return { page, p, answered: (run: string | null) => p.restart.answered(run), codeSeen: (mark: string) => p.restart.codeSeen(mark) };
}

test("the lines are the chosen ones, and the measures are as stated", () => {
  const { p } = pageParts();
  assert.deepEqual([...p.AWAY_WORDS], AWAY);
  assert.deepEqual([...p.RESTART_WORDS], RESTART);
  assert.deepEqual([...p.UPDATED_WORDS], UPDATED);
  assert.equal(p.AWAY_READS, 2);
  assert.equal(p.AWAY_MS, 5000);
  assert.equal(p.COVER_MIN_MS, 1000);
  assert.equal(p.COVER_FADE_MS, 300);
  assert.equal(p.RELOAD_SAY_MS, 1000);
  assert.equal(p.PAGE_RELOAD_MARK, "facilitator-page-reload");
});

test("the cover's words are in the board's mono, the update's too, and none of them ends in dots", () => {
  const { page, p, answered, codeSeen } = pageParts();
  answered("E1");
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  assert.equal(page.cover().classList.contains("mono"), true, "the board's words are not in the mono");
  page.navigator.onLine = false;
  page.fireWindow("offline");
  assert.deepEqual(page.lines(), OFFLINE);
  assert.equal(page.cover().classList.contains("mono"), true, "the offline words are not in the mono");
  page.navigator.onLine = true;
  answered("E2");
  assert.deepEqual(page.lines(), RESTART);
  assert.equal(page.cover().classList.contains("mono"), true, "the restart words are not in the mono");
  page.clock.advance(1000);
  codeSeen("A"); codeSeen("B");
  page.clock.advance(0);
  assert.deepEqual(page.lines(), UPDATED);
  assert.equal(page.cover().classList.contains("mono"), true, "the update's words are not in the mono");
  // a spinner turns beside the second line of every one of them, so no line ends in dots
  for (const words of [AWAY, OFFLINE, RESTART, UPDATED]) assert.doesNotMatch(words.join(" "), /…|\.\.\./);
  assert.match(between(SHEET, "\n#restarting.mono{", "}"), /font-family:var\(--mono\)/);
});

test("the two drawings are the mock's: Lucide's rotate-cw and the face with stars for eyes", () => {
  const { p } = pageParts();
  const frame = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  for (const icon of Object.values(p.COVER_ICONS)) assert.ok(icon.startsWith(frame) && icon.endsWith("</svg>"), "not drawn in the down face's style");
  assert.equal(p.COVER_ICONS.restart, frame + '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>');
  assert.equal(p.COVER_ICONS.updated, frame + '<circle cx="12" cy="12" r="10" /><path d="M8 14.6c1 1.3 2.4 2 4 2s3-.7 4-2" />' +
    '<path d="M8.30 6.70 9.03 8.59 11.06 8.70 9.49 9.99 10.00 11.95 8.30 10.85 6.60 11.95 7.11 9.99 5.54 8.70 7.57 8.59Z" fill="currentColor" stroke-width="1" />' +
    '<path d="M15.70 6.70 16.43 8.59 18.46 8.70 16.89 9.99 17.40 11.95 15.70 10.85 14.00 11.95 14.51 9.99 12.94 8.70 14.97 8.59Z" fill="currentColor" stroke-width="1" /></svg>');
});

test("one reading not answered never brings the cover up, a second in a row does once the board has been silent for 5 s", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  p.boardAway(null);
  assert.equal(page.on(), false, "one stray failure brought the cover up");
  page.clock.advance(5000);
  answered("E1");
  p.boardAway(null);
  assert.equal(page.on(), false, "an answer between two failures did not start the count again");
  p.boardAway(null);
  assert.equal(page.on(), false, "two readings not answered, with no silence behind them, brought the cover up");
  page.clock.advance(4999);
  p.boardAway(null);
  assert.equal(page.on(), false, "the cover came up before the board had been silent for 5 s");
  page.clock.advance(1);
  p.boardAway(null);
  assert.equal(page.on(), true);
  assert.deepEqual(page.lines(), AWAY);
  // a refusal is the board answering: it starts the count again
  const second = pageParts();
  second.p.boardAway(null);
  second.p.boardAway({ status: 403 });
  second.p.boardAway(null);
  assert.equal(second.page.on(), false, "a 403 was counted as the board away");
  second.p.boardAway({ status: 401 });
  second.p.boardAway(null);
  assert.equal(second.page.on(), false, "a 401 was counted as the board away");
  second.page.clock.advance(5000);
  second.p.boardAway({ status: 502 });
  assert.equal(second.page.on(), true, "a proxy's 502 is the board away");
});

// a planned restart takes up to about 4.4 s from the signal to the new board's first answer: a board that is back by
// then is never said to be away, and the page's red line (longAway) says the same, on the board's page too
test("readings not answered for 4.4 s and then an answer bring no cover, 6 s of them do", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  // as the phone's back-off spaces them, 2.4 s apart, and the answer at 4.4 s
  p.boardAway(null);
  page.clock.advance(2400);
  p.boardAway(null);
  page.clock.advance(2000);
  assert.equal(page.on(), false, "the cover came up before the board had been silent for 5 s");
  assert.equal(p.restart.longAway(), false);
  answered("E2");
  assert.equal(p.restart.longAway(), false, "an answer did not clear the time the board went quiet");
  assert.equal(page.on(), true, "the restart the page heard of was not named");
  assert.deepEqual(page.lines(), RESTART);
  page.clock.advance(1000);
  assert.equal(page.on(), false);
  // the count starts again from the answer: readings 1.2 s apart, 4.8 s in all, are no cover either
  for (let i = 0; i < 5; i++){
    if (i) page.clock.advance(1200);
    p.boardAway(null);
  }
  assert.equal(page.on(), false);
  assert.equal(p.restart.longAway(), false);
  answered("E2");
  // 6 s with no answer: the cover comes up at the first reading not answered once 5 s have gone, and not before
  p.boardAway(null);
  page.clock.advance(2400);
  p.boardAway(null);
  page.clock.advance(2399);
  p.boardAway(null);
  assert.equal(page.on(), false, "the cover came up 4.799 s into a board that did not answer");
  assert.equal(p.restart.longAway(), false);
  page.clock.advance(1201);
  assert.equal(p.restart.longAway(), true, "the board silent for 6 s was not long away");
  assert.equal(page.on(), false, "the cover came up with no reading to bring it");
  p.boardAway(null);
  assert.equal(page.on(), true, "the cover did not come up after 6 s of readings not answered");
  assert.deepEqual(page.lines(), AWAY);
  // an answer clears it, and a refusal is an answer
  answered("E2");
  assert.equal(p.restart.longAway(), false);
  p.boardAway(null);
  page.clock.advance(6000);
  assert.equal(p.restart.longAway(), true);
  p.boardAway({ status: 401 });
  assert.equal(p.restart.longAway(), false, "a refusal did not count as the board answering");
});

test("the cover goes when a reading is answered, once it has stood a second", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.equal(page.on(), true);
  page.clock.advance(300);
  answered("E1");
  assert.equal(page.on(), true, "the cover was a flicker");
  page.clock.advance(699);
  assert.equal(page.on(), true);
  page.clock.advance(1);
  assert.equal(page.on(), false, "the cover stayed after the board answered");
  // up for longer than the second, it goes with the answer
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  page.clock.advance(20000);
  p.boardAway(null);
  assert.equal(page.on(), true);
  answered("E1");
  assert.equal(page.on(), false);
});

test("an answered reading from another run of the board brings the cover up for its second", () => {
  const { page, answered } = pageParts();
  answered("E1");
  answered("E1");
  assert.equal(page.on(), false, "the first run heard brought the cover up");
  answered("E2");
  assert.equal(page.on(), true, "a restart quicker than two readings went unseen");
  assert.deepEqual(page.lines(), RESTART);
  page.clock.advance(999);
  assert.equal(page.on(), true);
  page.clock.advance(1);
  assert.equal(page.on(), false);
  // a reading with no run named (an older board) says nothing of a restart
  answered(null);
  assert.equal(page.on(), false);
});

test("readings not answered say only that the board isn't answering, whatever else is guessed", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  p.boardAway(null);
  page.clock.advance(5000);
  p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  for (let i = 0; i < 10; i++){
    p.boardAway(i % 2 ? { status: 502 } : null);
    assert.deepEqual(page.lines(), AWAY, "the words changed while the board stayed unanswered");
  }
  for (const line of page.lines()) assert.doesNotMatch(line, /restart|update|sign|server|down/i, "a reason the page cannot know was given");
  // the board answers with the run it had: the cover goes on the words it had, never on a reason
  page.clock.advance(20000);
  answered("E1");
  assert.equal(page.on(), false);
  assert.deepEqual(page.lines(), AWAY);
  // a board that answers as a new run is a restart the page has heard of, and says so
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  answered("E2");
  assert.deepEqual(page.lines(), RESTART);
  // and goes back to the plain words when it stops answering again
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  assert.equal(page.on(), true);
});

test("the cover is made of the same unanswered words on every page, and only the epoch names a restart", () => {
  const away = /away\(\)\{[^}]*\}/.exec(coverBlock());
  assert.ok(away, "the cover has no away()");
  assert.match(away![0], /show\(offline\(\) \? OFFLINE_WORDS : AWAY_WORDS\)/);
  assert.doesNotMatch(away![0], /RESTART_WORDS/, "unanswered readings name a restart");
  const names = [...coverBlock().matchAll(/show\(RESTART_WORDS\)/g)];
  assert.equal(names.length, 1, "the restart words are shown where more than a run changed");
  assert.match(coverBlock(), /named !== run[^\n]*show\(RESTART_WORDS\)/);
});

test("a device with no connection says so, and the board's words come back with the connection", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  p.boardAway(null);
  page.navigator.onLine = false;
  page.clock.advance(5000);
  p.boardAway(null);
  assert.equal(page.on(), true);
  assert.deepEqual(page.lines(), OFFLINE);
  assert.doesNotMatch(page.lines().join(" "), /restart/i);
  // the connection comes back and the board still does not answer
  page.navigator.onLine = true;
  page.fireWindow("online");
  assert.deepEqual(page.lines(), AWAY);
  assert.equal(page.spinLine(), 1, "the words lost their spinner line in the change");
  // and goes again
  page.navigator.onLine = false;
  page.fireWindow("offline");
  assert.deepEqual(page.lines(), OFFLINE);
  // a cover that comes up while the connection is out says it from the start
  const second = pageParts();
  second.page.navigator.onLine = false;
  second.p.boardAway(null); second.page.clock.advance(5000); second.p.boardAway(null);
  assert.deepEqual(second.page.lines(), OFFLINE);
  // the phone page in the Mac's narrow view is on the Mac's own address, which reaches the board with no
  // network: the Mac having no Wi-Fi says nothing of the board, so the board's words stand
  for (const hostname of ["127.0.0.1", "localhost", "[::1]"]) {
    const narrow = pageParts(undefined, { listen(){} });
    narrow.page.place.hostname = hostname;
    narrow.page.navigator.onLine = false;
    narrow.p.boardAway(null); narrow.page.clock.advance(5000); narrow.p.boardAway(null);
    assert.deepEqual(narrow.page.lines(), AWAY, `${hostname} said the device was offline`);
    narrow.page.fireWindow("offline");
    assert.deepEqual(narrow.page.lines(), AWAY, `${hostname} said the device was offline when it went`);
  }
});

test("the words changing with the connection never hold a cover up, and the other words are left alone", () => {
  const { page, p, answered } = pageParts();
  answered("E1");
  page.navigator.onLine = false;
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  page.clock.advance(300);
  // the board answers as the connection returns: the cover has its second to stand, and goes on it
  answered("E1");
  page.navigator.onLine = true;
  page.fireWindow("online");
  assert.equal(page.on(), true);
  page.clock.advance(699);
  assert.equal(page.on(), true);
  page.clock.advance(1);
  assert.equal(page.on(), false, "the connection returning kept a cover that had its answer");
  // words that are not about the board away are not rewritten by the connection
  answered("E2");
  assert.deepEqual(page.lines(), RESTART);
  page.navigator.onLine = false;
  page.fireWindow("offline");
  assert.deepEqual(page.lines(), RESTART, "a restart the page heard of was called an offline phone");
  // no connection, no word of one: the cover for a page with no navigator at all is the board's
  const bare = pageParts();
  delete (bare.page.navigator as { onLine?: boolean }).onLine;
  bare.p.boardAway(null); bare.page.clock.advance(5000); bare.p.boardAway(null);
  assert.deepEqual(bare.page.lines(), AWAY);
});

test("the cover is the page's own child of the body, takes the touches on it and moves no focus", () => {
  const { page } = pageParts();
  const cover = page.cover();
  assert.equal(cover.parent, page.body);
  assert.equal(cover.attrs.role, "status");
  assert.equal(cover.attrs["aria-live"], "polite");
  assert.equal(cover.attrs.tabindex, undefined);
  // a touch, a swipe or the wheel that lands on it once it holds (coverHold) is taken whole: the window's own listeners are
  // passive and let it through to the cover
  for (const type of ["touchstart", "touchmove", "wheel", "mousedown", "click"]){
    const e = event(type);
    cover.on[type](e);
    assert.equal(e.prevented, true, `${type} on the cover went on to the page`);
    assert.equal(e.stopped, true, `${type} on the cover reached the page's own listeners`);
  }
  const down = event("pointerdown");
  cover.on.pointerdown(down);
  assert.equal(down.stopped, true);
  // the cover is made by the script, so no page carries markup of its own for it
  assert.doesNotMatch(HTML, /id="restarting"/);
  assert.doesNotMatch(BOARD, /id="restarting"/);
});

test("the cover is laid out as the server-down screen is, and moves as the mock's calm motion", () => {
  const rule = (sel: string) => between(SHEET, "\n" + sel + "{", "}");
  const cover = rule("#restarting");
  assert.match(cover, /position:fixed; left:0; right:0; top:0; height:var\(--screen-h, var\(--root-h, 100%\)\)/);
  assert.match(cover, /align-items:center; justify-content:center; padding:0 24px/);
  assert.match(cover, /background:#FFFFFF; color:var\(--ink\); font:400 17px\/1\.4 var\(--sans\)/);
  assert.doesNotMatch(SHEET.slice(SHEET.indexOf("/* ---- the board restarting")), /#432BFF/i);
  // the down screen's .say: one left edge, the drawing and the spinner hanging left of it,
  // each a 1em square .225em down with a .4em gap: 17px, 6.8px, 1.4 at 17px words
  assert.match(rule("#restarting .say"), /position:relative; padding-left:1\.4em; text-align:left/);
  assert.match(rule("#restarting p"), /margin:0; position:relative; white-space:nowrap/);
  assert.match(rule("#restarting p + p"), /height:0; overflow:visible/);
  assert.match(rule("#restarting .ic, #restarting .cardspin"), /position:absolute; right:100%; top:\.225em; width:1em; height:1em; margin-right:\.4em/);
  assert.match(rule("#restarting .cardspin"), /--cardspin-s:1em; transition:none/);
  // white first: .5s on the ease in, .3s on the ease out; the words .275s in, rising 3px over .5s
  assert.match(cover, /opacity:0; visibility:hidden; pointer-events:none;\s+transition:opacity \.3s cubic-bezier\(\.4,0,\.6,1\), visibility 0s linear \.3s/);
  assert.match(rule("#restarting.on"), /opacity:1; visibility:visible; transition:opacity \.5s cubic-bezier\(\.25,\.1,\.25,1\)/);
  // it takes the pointer only once it has fully faded in and holds the page (.held, put on by restartCover), so a tap
  // while it fades in lands on the page under it
  assert.doesNotMatch(rule("#restarting.on"), /pointer-events/, "the cover took the pointer from the first frame of its fade in");
  assert.match(rule("#restarting.held"), /pointer-events:auto/);
  assert.match(rule("#restarting .say"), /opacity:0; transform:translateY\(3px\)/);
  assert.match(rule("#restarting.said .say"), /opacity:1; transform:none;\s+transition:opacity \.5s cubic-bezier\(\.2,\.8,\.2,1\) \.275s, transform \.5s cubic-bezier\(\.2,\.8,\.2,1\) \.275s/);
  assert.match(between(SHEET, "@media (prefers-reduced-motion: reduce){\n  #restarting", "}"), /transition:none !important/);
});

test("the cover stands just under the startup curtain on the phone and on the Mac, over the page's own layers", () => {
  const z = (text: string) => Number(/z-index:(\d+)/.exec(text)![1]);
  const phone = z(between(HTML, "  #restarting{", "}"));
  assert.equal(phone, 39);
  assert.ok(phone < z(between(HTML, "  #loading{", "}")) && phone < z(between(HTML, "  #serverdown{", "}")),
    "the cover stood over the curtain or the server-down screen");
  for (const layer of ["  #settings{", "  #projshade{", "  #signoutask{"]){
    const found = /z-index:(\d+)/.exec(between(HTML, layer, "}"));
    assert.ok(!found || phone > Number(found[1]), `${layer.trim()} stood over the cover`);
  }
  // and so does the small notice the phone rises over its row of buttons (card-tokens.css)
  assert.ok(phone > z(between(SHEET, "#noticelayer.phone{", "}")), "the small notice stood over the cover");
  const mac = z(between(BOARD, "  #restarting{", "}"));
  assert.ok(mac < z(between(BOARD, "  #loading{", "}")), "the board's cover stood over its curtain");
  assert.ok(mac > z(between(BOARD, "  body.pagewarn #pagewarn{", "}")), "the confirmation stood over the cover");
  // in the narrow view the board's own page is hidden under the phone page, its cover with it
  // (the move into the Mac app's cover alone stays up over the narrow view, 6a7aa0bf)
  assert.match(BOARD, /body\.phoneview-active > :not\(#phoneview\):not\(#phoneviewstatus\):not\(#appmovecover\):not\(script\)\{visibility:hidden !important\}/);
});

test("the two lines carry the drawing beside the first and the spinner beside the second, turning until the cover has faded", () => {
  const { page, p, answered, codeSeen } = pageParts();
  answered("E1");
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  assert.equal(page.icon()!.innerHTML, p.COVER_ICONS.restart);
  assert.equal(page.spinLine(), 1);
  assert.equal(page.said(), true, "the words were not put in with the white");
  const spin = page.spinner()!;
  assert.equal(spin.classList.contains("on"), true, "the spinner was not on with the cover");
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++){ seen.add(spin.dataset.f); page.clock.advance(180); }
  assert.equal(seen.size, 4, "the spinner did not turn through its four frames");
  // the board answers: the cover fades with its words standing, and the spinner turns until it has
  page.clock.advance(1000);
  answered("E1");
  assert.equal(page.on(), false);
  assert.equal(page.said(), true, "the words went before the white");
  assert.equal(spin.classList.contains("on"), true, "the spinner went before the cover had faded");
  page.clock.advance(p.COVER_FADE_MS);
  assert.equal(spin.classList.contains("on"), false, "the spinner stayed on after the cover had faded");
  assert.equal(page.said(), false, "the words stood after the cover had faded");
  assert.equal(page.clock.running(), 0, "a timer still runs for a cover that has gone");
  // the reload's lines: the face with stars for eyes, the same spinner
  codeSeen("A");
  codeSeen("B");
  assert.deepEqual(page.lines(), UPDATED);
  assert.equal(page.icon()!.innerHTML, p.COVER_ICONS.updated);
  assert.equal(page.spinLine(), 1);
  assert.equal(page.spinner(), spin, "a second spinner was made");
  assert.equal(spin.classList.contains("on"), true);
});

test("in the Mac's narrow view the cover is the phone's, over the whole window", () => {
  const { page, p, answered } = pageParts(undefined, { listen(){} });
  assert.equal(page.cover().parent, page.body, "the narrow view's cover was put in the card");
  answered("E1");
  p.boardAway(null); page.clock.advance(5000); p.boardAway(null);
  assert.deepEqual(page.lines(), AWAY);
  assert.equal(page.spinLine(), 1);
  // the rules it had in the card are gone
  assert.doesNotMatch(HTML, /#pane > #restarting/);
});

test("a page that is not on screen holds its reload, which goes ahead once when it is shown", () => {
  const { page, codeSeen } = pageParts();
  codeSeen("A");
  page.document.hidden = true;
  codeSeen("B");
  page.clock.advance(5000);
  codeSeen("C");
  page.clock.advance(5000);
  assert.equal(page.on(), false, "the cover came up on a page nobody sees");
  assert.equal(page.reloads, 0, "a hidden page reloaded");
  page.document.hidden = false;
  page.fire("visibilitychange");
  page.clock.advance(0);
  assert.deepEqual(page.lines(), UPDATED);
  page.clock.advance(1000);
  assert.equal(page.reloads, 1);
  assert.equal(page.kept.get("facilitator-page-reload"), "C");
  page.fire("visibilitychange");
  page.clock.advance(5000);
  assert.equal(page.reloads, 1, "shown twice, reloaded twice");
});

test("a new mark of the page's files reloads it once nothing is typed or composed, after the lines", () => {
  const { page, p, answered, codeSeen } = pageParts();
  codeSeen("A");
  codeSeen("A");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the mark the page loaded with reloaded it");
  page.typing(true);
  codeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded under the caret");
  assert.equal(page.on(), false, "the lines covered the card while a box held the caret");
  // the caret goes while an input method is still composing: still nothing
  page.fire("compositionstart");
  page.typing(false);
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded in the middle of a composition");
  page.fire("compositionend");
  page.clock.advance(0);
  assert.equal(page.on(), true);
  assert.deepEqual(page.lines(), UPDATED);
  assert.equal(page.kept.get("facilitator-page-reload"), "B");
  assert.equal(page.history.state?.phonePage, "board", "a notification's address would open its card again");
  // the board going away now does not take the lines' place
  p.boardAway(null); p.boardAway(null);
  assert.deepEqual(page.lines(), UPDATED);
  page.clock.advance(999);
  assert.equal(page.reloads, 0, "the lines were not on screen for their second");
  page.clock.advance(1);
  assert.equal(page.reloads, 1);
  answered("E1");
  codeSeen("B");
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 1, "asked to reload twice for one mark");
  assert.equal(page.on(), true, "the lines went before the reload");
});

test("a page told a mark it has already reloaded for does not reload for it again", () => {
  const kept = new Map([["facilitator-page-reload", "B"]]);
  const { page, codeSeen } = pageParts(kept);
  codeSeen("A");
  codeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "a page still on the old files reloaded over and over");
  assert.equal(page.on(), false);
  codeSeen("C");
  page.clock.advance(1000);
  assert.equal(page.reloads, 1, "a mark not yet reloaded for was passed over");
  assert.equal(kept.get("facilitator-page-reload"), "C");
});

// what the phone keeps of the heading (brandPaint): the version, the mark's picture, and when it was read
function keepBrand(page: ReturnType<typeof fakes>, p: { BRAND_KEY: string; brandStart(): void }, version: string){
  const mark = "data:image/png;base64,AAAA";
  const at = page.clock.now();
  page.brand.set(p.BRAND_KEY, JSON.stringify({ version, mark, at }));
  p.brandStart();   // the page's start: the heading is painted from the kept copy
  return { mark, at };
}
const keptCopy = (page: ReturnType<typeof fakes>, p: { BRAND_KEY: string }) => JSON.parse(page.brand.get(p.BRAND_KEY)!);

test("a new version alone does not reload the page: the heading and its kept copy take it in place", () => {
  const { page, p } = pageParts();
  const { mark, at } = keepBrand(page, p, "v0.4.1");
  assert.equal(page.heading.version.textContent, "v0.4.1", "the heading was not painted from the kept copy");
  p.versionSeen("v0.4.1");
  assert.equal(page.heading.version.textContent, "v0.4.1");
  p.versionSeen("v0.4.2");
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "a new version alone reloaded the page");
  assert.equal(page.on(), false, "the lines came up for a version alone");
  assert.equal(page.heading.version.textContent, "v0.4.2", "the heading kept the old version");
  assert.deepEqual(keptCopy(page, p), { version: "v0.4.2", mark, at }, "the kept copy did not take the version, or lost its mark or its age");
  // another after it, and a reading that names the one already shown, change nothing more
  p.versionSeen("v0.4.2");
  p.versionSeen("v0.4.3");
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0);
  assert.equal(page.heading.version.textContent, "v0.4.3");
  assert.equal(keptCopy(page, p).version, "v0.4.3");
  // a reading with no version, or a mistaken one, leaves the heading as it is
  p.versionSeen(undefined as unknown as string);
  p.versionSeen("");
  assert.equal(page.heading.version.textContent, "v0.4.3");
});

test("a page that comes up on a kept copy of an older version shows the version its first reading names", () => {
  // a reload for the page's own new files comes up with the new version already on the board
  const { page, p } = pageParts();
  keepBrand(page, p, "v0.4.1");
  p.versionSeen("v0.4.2");
  assert.equal(page.heading.version.textContent, "v0.4.2", "the heading stayed on the kept copy's old version");
  assert.equal(keptCopy(page, p).version, "v0.4.2");
  assert.equal(page.reloads, 0);
  // a phone that keeps no copy has the word alone in its heading: nothing is invented, and nothing reloads
  const bare = pageParts();
  bare.p.versionSeen("v0.4.1");
  bare.p.versionSeen("v0.4.2");
  bare.page.clock.advance(5000);
  assert.equal(bare.page.heading.version.textContent, "");
  assert.equal(bare.page.brand.size, 0);
  assert.equal(bare.page.reloads, 0);
});

test("a new mark of the page's files reloads once, and a new version heard with it adds no second reload", () => {
  const { page, p, codeSeen } = pageParts();
  keepBrand(page, p, "v0.4.1");
  codeSeen("A");
  p.versionSeen("v0.4.1");
  codeSeen("B");
  p.versionSeen("v0.4.2");
  assert.equal(page.reloads, 0, "the page reloaded before its lines were seen");
  assert.deepEqual(page.lines(), UPDATED);
  assert.equal(page.heading.version.textContent, "v0.4.2");
  page.clock.advance(1000);
  assert.equal(page.reloads, 1, "new files did not reload the page");
  page.fire("focusout");
  page.clock.advance(5000);
  assert.equal(page.reloads, 1, "the new version reloaded the page a second time");
  // the same files with a new version after them: no reload at all
  const alone = pageParts();
  keepBrand(alone.page, alone.p, "v0.4.1");
  alone.codeSeen("A");
  alone.p.versionSeen("v0.4.1");
  alone.codeSeen("A");
  alone.p.versionSeen("v0.4.2");
  alone.page.clock.advance(5000);
  assert.equal(alone.page.reloads, 0);
  assert.equal(alone.page.heading.version.textContent, "v0.4.2");
});

// the page's reading code, with each answer the test's own: a reading the board
// answers, with its run and its mark, or one it does not
test("the page's readings bring the cover up and down and reload it onto new files", async () => {
  const page = fakes();
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const answers: (Record<string, unknown> | null)[] = [];
  const whiteScreen = { querySelector: () => ({ lastChild: { textContent: "" }, childNodes: [{ textContent: "" }, { textContent: "" }] }),
                        classList: { toggle(){} } };
  const reading = (epoch: string, mark: string) => ({ rev: 7, changed: false, now: 1, incidentSchema: 8, version: "v0.4.1",
    epoch, page: mark, live: {} });
  const ctx = vm.createContext({
    ...sandbox(page),
    console, TextDecoder, AbortController, AbortSignal, Response,
    document: { ...page.document, body: Object.assign(page.body, { classList: { ...page.body.classList, ...flags } }),
                querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }),
                // the white screen's words (downWords), which a reading not answered at the opening sets
                getElementById: (id: string) => (id === "serverdown" ? whiteScreen : page.document.getElementById(id)) },
    URLSearchParams,
    window: {}, phoneDeveloperMode: false,
    tracePhone: () => ({}), endPhoneTrace(){}, noteDoing(){}, askIds: () => [], reconcileOps(){},
    validateProjects(){}, holdFlags: (state: unknown) => state, apply(){}, renderTickets(){}, syncSelectedHistory(){},
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, downScreen(){}, wakeOps(){},
    cardsMoving: () => false, listMoving: () => false, stampText: () => "", speechWatch(){}, sentCatchUp(){},
    remoteFaded: () => false, showRemoteFade(){}, reportProblem(_kind: string, e: Error){ throw e; },
    // the cover over the downloads the agents wait on (setupView, setup-view-unit.test.cts), never up here,
    // and the pop-ups and page checks a reading can carry, which these readings never do
    setupView: () => ({ see(){}, isOpen: () => false }), crashNotices(){}, magicChecks(){},
    async fetch(url: string){
      // the page's own reload (pageReload, which m.html's reading code carries) asks the board for the page itself, there being
      // no worker here to ask, and the board gives it
      if (url === page.place.href) return { ok: true };
      assert.match(url, /^\/m\/state\?/);
      const next = answers.shift();
      if (!next) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(next), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  vm.runInContext(coverBlock() + "\n" + BRAND_BLOCK() + "\n" +
    "let lastState = null, pollFails = 0, wantBox = null, validProjects = new Set(), activeProject = \"facilitator\"," +
    " selectedId = null, opsStarted = true;\n" +
    // what the guard block at the top of the page makes: the white screen's cause and words, no narrow view, no board drawn
    "let downWhy = null; const macHost = null; const boardDrawn = () => false;\n" +
    between(HTML, "function downOffline(){", "\n}\n") + "\n}\n" +
    between(HTML, "function downFace(){", "\n}\n") + "\n}\n" +
    between(HTML, "function downWords(screen, mode){", "\n}\n") + "\n}\n" +
    between(HTML, "// ---- reading the board", "// waking up: the phone was locked") +
    "\nglobalThis.probe = { poll };", ctx, { filename: "m.html" });
  const poll = (ctx.probe as { poll(): Promise<void> }).poll;
  const read = async (answer: Record<string, unknown> | null) => { answers.push(answer); await poll(); };
  const on = () => page.cover().classList.contains("on");

  await read(reading("E1", "A"));
  assert.equal(on(), false);
  await read(null);
  assert.equal(on(), false, "one reading not answered brought the cover up");
  await read(null);
  assert.equal(on(), false, "two readings not answered, with the board silent for no time, brought the cover up");
  page.clock.advance(5000);
  await read(null);
  assert.equal(on(), true);
  assert.deepEqual(page.lines(), AWAY);
  page.clock.advance(5000);
  await read(reading("E2", "A"));
  assert.equal(on(), false, "the board answered and the cover stayed");
  // new files with no restart: the lines, then one reload, made once the board has given the page
  await read(reading("E2", "B"));
  assert.deepEqual(page.lines(), UPDATED);
  assert.equal(on(), true);
  page.clock.advance(1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.reloads, 1);
  await read(reading("E2", "B"));
  page.clock.advance(5000);
  assert.equal(page.reloads, 1);
});

// ---- a reply box listening ---------------------------------------------------------

// the page's reload code and its speech to text wiring, as m.html has them, on
// dictation.js itself, with a made-up microphone and board: the board answers the
// first audio post with faint words and the end with the finished phrase. A long press
// on the reply box listens without putting the caret in it, so nothing is typed
const D: DictationApi = require(path.join(ROOT, "dictation.js"));
// a box that keeps its words, as the page's reply box does, and what the browser's typing and the page's events do to it
interface BoxFake { typeIn(text: string): void; dispatchEvent(e: FakeEvent): boolean }
async function listeningPhone(real = false){
  const page = fakes();
  const doc = page.document as typeof page.document & { body: unknown };
  doc.body = Object.assign(page.body, { classList: { ...page.body.classList, contains: () => false, toggle(){} } });
  const winListeners: Record<string, ((e: unknown) => void)[]> = {};
  const calls: [string, string | null][] = [];
  const stubCompose = {
    focused: () => false, fieldOf: () => null, unType: () => true,
    listening: (_ta: unknown, state: { words: string } | null) => { calls.push(["faint", state ? state.words : null]); },
    insertWords: (_ta: unknown, text: string) => { calls.push(["text", text]); return true; },
    shownText: () => "",
  };
  // with real: compose-format.js itself puts the words in a box that keeps them, and the browser's own typing (execCommand) comes
  // back as the trusted input events a hold has to let through when they are the page's own
  const drafts: string[] = [];
  let ctxOf: import("node:vm").Context | null = null;
  const realCompose = (box: BoxFake) => {
    const own = vm.createContext({
      document: doc, window: {}, Event: class { type: string; bubbles: boolean; isTrusted = false; stopped = false; immediate = false;
        constructor(type: string, init: { bubbles?: boolean } = {}){ this.type = type; this.bubbles = !!init.bubbles; } },
      holdOwn: <T,>(fn: () => T): T => (vm.runInContext("holdOwn", ctxOf!) as (f: () => T) => T)(fn),
    });
    vm.runInContext(fs.readFileSync(path.join(ROOT, "compose-format.js"), "utf8"), own, { filename: "compose-format.js" });
    const api = own.ComposeFormat as Pick<ComposeFormatApi, "focused" | "fieldOf" | "insertWords" | "placeOf" | "shownText" | "unType">;
    (doc as unknown as { execCommand: unknown }).execCommand = (cmd: string, _ui: boolean, text: string) => {
      if (cmd !== "insertText") return false;
      box.typeIn(text);
      const e = event("input");
      e.isTrusted = true;
      box.dispatchEvent(e);
      return true;
    };
    // the faint words are drawn on the page, which this test does not have: the stub says them
    return { ...stubCompose, ...api, listening: stubCompose.listening };
  };
  class TextArea {
    readOnly = false; value = ""; selectionStart = 0; selectionEnd = 0; selectionDirection = "none";
    setSelectionRange(a: number, b: number){ this.selectionStart = a; this.selectionEnd = b; }
    setRangeText(text: string, from: number, to: number, mode: string){
      this.value = this.value.slice(0, from) + text + this.value.slice(to);
      if (mode === "end") this.selectionStart = this.selectionEnd = from + text.length;
    }
    typeIn(text: string){ this.setRangeText(text, this.selectionStart, this.selectionEnd, "end"); }
    // an input event comes to the window's capture listeners first (the hold's), and then to the page's, which keeps the draft
    dispatchEvent(e: FakeEvent){
      page.fireWindow("input", e);
      if (!e.stopped) drafts.push(this.value);
      return !e.prevented;
    }
  }
  const ta = new TextArea();
  const compose = real ? realCompose(ta as unknown as BoxFake) : stubCompose;
  // the words in the box before the listening starts, with the caret at their end, where its words will go
  if (real){ ta.value = "abc"; ta.selectionStart = ta.selectionEnd = 3; }
  const nodes: { port: { onmessage: ((e: { data: Float32Array }) => void) | null; postMessage(): void } }[] = [];
  class Context {
    state = "suspended"; sampleRate = 48000; destination = {};
    audioWorklet = { addModule: async () => {} };
    resume(){ this.state = "running"; return Promise.resolve(); }
    suspend(){ this.state = "suspended"; return Promise.resolve(); }
    createMediaStreamSource(){ return { connect(){}, disconnect(){} }; }
  }
  class WorkletNode {
    port = { onmessage: null, postMessage(){} };
    constructor(){ nodes.push(this); }
    connect(){}
    disconnect(){}
  }
  const asked: string[] = [];
  const win = {
    addEventListener(type: string, fn: (e: unknown) => void){ (winListeners[type] ||= []).push(fn); },
    removeEventListener(){},
    performance: { now: page.clock.now },
    setTimeout: page.clock.setTimeout, clearTimeout: page.clock.clearTimeout,
    ComposeFormat: compose, AudioContext: Context, AudioWorkletNode: WorkletNode,
    navigator: {
      permissions: { query: async () => ({ state: "granted" }) },
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop(){} }] }) },
    },
    async fetch(url: string){
      asked.push(url);
      const data = url.startsWith("/speech/start") ? { session: "s1" }
        : url.startsWith("/speech/end") ? { events: [{ kind: "final", text: "So the build is green and the tests pass.", n: 2 }], done: true }
        : url.endsWith("seq=0") ? { events: [{ kind: "update", text: "So the build is green and the", n: 1 }] } : { events: [] };
      return { ok: true, status: 200, json: async () => data };
    },
  };
  const field = { closest: (sel: string) => (sel.includes("textarea") ? field : null) };
  const clip = { classList: { add(){}, remove(){}, contains: () => false }, getAttribute: () => null, setAttribute(){}, removeAttribute(){} };
  const notes: string[] = [];
  const ctx = vm.createContext({
    ...sandbox(page),
    Dictation: { ...D, wire: (wired: DictationPage) => D.wire(wired, { doc: doc as unknown as Document, win: win as unknown as Window & typeof globalThis }) },
    ComposeFormat: compose, HTMLTextAreaElement: TextArea,
    // the event the page makes to tell itself a box's words changed
    Event: class { constructor(type: string){ Object.assign(this, event(type)); } }, navigator: {}, pickPhase: "", shownId: "b1",
    els: { b1: { ta, clip, bottombar: { contains: (at: unknown) => at === field }, titleEl: { isContentEditable: false } } },
    toastNote: (text: string) => { notes.push(text); },
    replyListening(){},   // the typing row keeps its resting look while a reply box listens (replyListening, m.html), which is not drawn here
    // the board's sound switch, read as the page starts and as each hold starts: not muted here
    fetch: async (url: string) => { assert.equal(url, "/settings"); return { ok: true, json: async () => ({ values: {} }) }; },
    // the window the page's count of its active minutes listens on (activityStart, card-logic.js);
    // the page has no visibilityState, so it never looks
    // (and the hold's own listeners, on the window's capture pass: they stand in the page's window listeners, which fireWindow runs)
    window: { document: doc, addEventListener: page.window.addEventListener },
  });
  ctxOf = ctx;
  vm.runInContext(coverBlock() + "\n" + PHONE_BLOCK() + "\n" +
    // the phone's audio session (phoneAudio), which the microphone's steps hand the session to
    between(HTML, "// the phone's audio session, whose type is this page's to set", "// the turn off mark asks before it signs out") + "\n" +
    between(HTML, "// ---- speech to text ---", "// Editor, Speech to text:") + "\n" +
    // what the page tells the hold behind its cover: the reply box that has the caret and how to end a listening
    between(HTML, "// the page's word to the hold behind a cover (coverHold, card-logic.js), once", "// the white screen up or away") + "\n" +
    "globalThis.probe = { restart, versionSeen, speechWatch, brandStart, BRAND_KEY };", ctx, { filename: "m.html" });
  const p = ctx.probe as { restart: CoverApi; versionSeen(version: string): void; speechWatch(data: { speech: boolean }): void;
    brandStart(): void; BRAND_KEY: string };
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
  const finger = { pointerType: "touch", pointerId: 1, button: 0, isPrimary: true, clientX: 5, clientY: 5 };
  p.speechWatch({ speech: true });
  // a finger held on the reply box: a hold, with no caret in the box
  page.emit("pointerdown", { ...finger, target: field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  for (const node of nodes) node.port.onmessage?.({ data: new Float32Array(4800) });
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(calls.at(-1), ["faint", "So the build is green and the"], "the words stand faint at the caret");
  const letGo = async () => {
    page.emit("pointerup", { pointerId: 1 });
    await settle();
  };
  return { page, p, calls, asked, notes, letGo, ta, drafts, words: () => calls.filter(c => c[0] === "text").map(c => c[1]), settle,
    hold: () => vm.runInContext("coverHold", ctx) as { held(): boolean } };
}

// the page's cover holds the page once it has fully faded in (coverHold, card-logic.js): a listening that runs then is ended
// as letting go ends it, and the words it had heard land in the box all the same, under the hold, and stay
test("a listening running when the cover holds ends as a release ends it, its last words land in the box after and are kept in the draft", async () => {
  for (const caretInBox of [false, true]){
    const h = await listeningPhone(true);
    const { page, p, ta, drafts, hold } = h;
    // a finger held on the box listens with no caret in it; with the caret in it (the Mac's held space) the words go in
    // with the browser's own typing, whose trusted input events the hold must not take for the person's
    if (caretInBox) page.document.activeElement = ta as unknown as typeof page.document.activeElement;
    p.restart.away(); page.clock.advance(5000); p.restart.away();
    assert.equal(page.on(), true);
    // while the cover fades in the listening goes on and nothing is held
    assert.equal(hold().held(), false, "the hold began with the cover's first frame");
    assert.equal(h.asked.some(url => url.startsWith("/speech/end")), false, "the listening ended while the cover faded in");
    // the white has fully faded in: the opacity's transition ends on the cover itself (this page has no getAnimations)
    page.cover().on.transitionend({ target: page.cover(), propertyName: "opacity" } as unknown as FakeEvent);
    assert.equal(hold().held(), true, "the cover did not hold the page at the end of its fade in");
    assert.equal(page.cover().classList.contains("held"), true);
    await h.settle();
    assert.equal(h.asked.some(url => url.startsWith("/speech/end")), true, "the listening was not ended as a release ends it");
    assert.equal(ta.value, "abc So the build is green and the tests pass.", "the words the listening heard did not land in the box under the hold");
    assert.equal(drafts.at(-1), ta.value, "the words that landed were not told to the page, so the draft would not keep them");
    // a stray input after them, with the caret in the box, is put back to the words that landed, not to what the box held when
    // the hold began; with no caret in a box there is none to put back
    if (!caretInBox) continue;
    const kept = ta.value;
    ta.typeIn("kana");
    const stray = event("input");
    stray.isTrusted = true;
    const heard = drafts.length;
    ta.dispatchEvent(stray);
    page.clock.advance(0);
    assert.equal(ta.value, kept, "a stray input after the last words took them away");
    assert.equal(drafts.length, heard + 1, "the page was not told once that the box was put back");
    assert.equal(drafts.at(-1), kept);
  }
});

test("a new mark of the page's files heard while a reply box listens waits until its words have landed", async () => {
  const { page, p, calls, letGo, words, notes } = await listeningPhone();
  p.restart.codeSeen("A");
  p.restart.codeSeen("B");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded while a reply box listened");
  assert.equal(page.cover().classList.contains("on"), false, "the lines covered the card while a reply box listened");
  await letGo();
  assert.deepEqual(words(), ["So the build is green and the tests pass."], "the finished phrase is in the box");
  assert.deepEqual(calls.at(-1), ["faint", null]);
  assert.equal(page.reloads, 0);
  page.clock.advance(0);
  assert.equal(page.cover().classList.contains("on"), true, "the lines did not come once the listening was over");
  assert.deepEqual(page.lines(), UPDATED);
  page.clock.advance(1000);
  assert.equal(page.reloads, 1, "the page did not reload once the listening was over");
  assert.deepEqual(notes, []);
});

test("a new version heard while a reply box listens never reloads the page, and its words land as they did", async () => {
  const { page, p, letGo, words } = await listeningPhone();
  keepBrand(page, p, "v0.4.1");
  p.restart.codeSeen("A");
  p.versionSeen("v0.4.1");
  p.versionSeen("v0.4.2");
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded while a reply box listened");
  assert.equal(page.heading.version.textContent, "v0.4.2", "the heading did not take the version while a reply box listened");
  await letGo();
  assert.deepEqual(words(), ["So the build is green and the tests pass."]);
  page.clock.advance(5000);
  assert.equal(page.reloads, 0, "the page reloaded for a version once the listening was over");
  assert.equal(page.cover().classList.contains("on"), false);
});

// a reload that fetches the page first (pageReload) can find the board not giving it
test("a reload that could not get the page leaves the cover on the board not answering and asks again, and reloads once it can", async () => {
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const { page, answered, codeSeen } = pageParts();
  codeSeen("A");
  page.reloadGives = false;
  codeSeen("B");
  assert.deepEqual(page.lines(), UPDATED, "the cover did not say the page was updated first");
  page.clock.advance(1000);
  await settle();
  assert.equal(page.asked, 1, "the page was not asked for when the lines had stood their second");
  assert.equal(page.reloads, 0, "the page reloaded into a board that did not give it");
  assert.deepEqual(page.lines(), AWAY, "the cover did not say the board is not answering");
  assert.equal(page.on(), true);
  // it asks again every 3 seconds, and stays on those words
  page.clock.advance(2999);
  await settle();
  assert.equal(page.asked, 1, "it asked again before 3 seconds");
  page.clock.advance(1);
  await settle();
  assert.equal(page.asked, 2, "it did not ask again");
  assert.deepEqual(page.lines(), AWAY);
  // readings answered meanwhile do not take the cover away: the page has not reloaded yet
  answered("E1");
  page.clock.advance(1500);
  assert.equal(page.on(), true, "the cover went before the page had reloaded");
  // the device loses its connection: the words follow it, and come back with it
  page.navigator.onLine = false;
  page.fireWindow("offline");
  assert.deepEqual(page.lines(), OFFLINE);
  page.navigator.onLine = true;
  page.fireWindow("online");
  assert.deepEqual(page.lines(), AWAY);
  // the board gives the page: the page reloads, once
  page.reloadGives = true;
  page.clock.advance(1500);
  await settle();
  assert.equal(page.reloads, 1, "the page did not reload when the board gave it");
  page.clock.advance(60000);
  await settle();
  assert.equal(page.reloads, 1, "the page asked and reloaded again");
  assert.equal(page.asked, 3);
});

test("a reload that answers nothing (the Mac's) is a reload made: the cover does not ask again", async () => {
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const { page, codeSeen } = pageParts();
  codeSeen("A");
  page.pageReload = () => { page.reloads++; return undefined as unknown as Promise<boolean>; };
  codeSeen("B");
  page.clock.advance(1000);
  await settle();
  const reloads = page.reloads;
  page.clock.advance(60000);
  await settle();
  assert.equal(page.reloads, reloads, "a reload that was made was made again");
});
