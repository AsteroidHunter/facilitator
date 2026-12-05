// The sign for a sent message whose last dictated words are still coming ("Transcribing ..."), without a
// browser: the timing rules (it shows 300 ms after the bubble has landed with the words still missing, it
// stays at least 500 ms, it gives way to Delivered once the board has saved the message, and a wait shorter
// than the first shows nothing), the sign's own text (a word, a real no-break space, three dots standing
// still), the mark's place in the sheet, how the late words arrive (fade and a 6 px rise over 380 ms after
// 70 percent of the bubble's change, where a changed word still rolls), what the Mac's board and the
// phone hand the shared code, and the record button's ring stopping at the send. Read off the real
// card-logic.js, card-tokens.css, index.html and m.html with a stand-in dom and a clock the test moves;
// nothing here claims how it looks (the frames in the job's report do)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const CSS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const sheet = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

type Timer = { at: number; fn: () => void; id: number };
// the shared code in a context of its own, with a clock that moves only when told, and a stand-in
// panel that holds what the mark and the sign read and write
function load(reduce = true) {
  let now = 1_000_000, ids = 0;
  const timers: Timer[] = [];
  const context: vm.Context = vm.createContext({
    console,
    Date: { now: () => now },
    setTimeout: (fn: () => void, ms: number) => { const id = ++ids; timers.push({ at: now + ms, fn, id }); return id; },
    clearTimeout: (id: number) => { const at = timers.findIndex(t => t.id === id); if (at >= 0) timers.splice(at, 1); },
    matchMedia: () => ({ matches: reduce }),
    document: {},
    getComputedStyle: () => ({ display: "block" }),
  });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const advance = (ms: number) => {
    const to = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > to) break;
      timers.shift();
      now = Math.max(now, next.at);
      next.fn();
    }
    now = to;
  };
  return { context, advance, pending: () => timers.length, at: () => now, run: (source: string) => vm.runInContext(source, context) };
}
function panelOf(msgs: Record<string, unknown>[], flying = false) {
  const classes = new Set<string>(flying ? ["sentflight"] : []);
  const attrs: Record<string, string> = {};
  return {
    isConnected: true, dataset: {} as Record<string, string>, sentMsgs: msgs,
    classList: { contains: (n: string) => classes.has(n), add: (n: string) => classes.add(n), remove: (n: string) => classes.delete(n),
      toggle: (n: string, on?: boolean) => { if (on === undefined ? !classes.has(n) : on) classes.add(n); else classes.delete(n); } },
    setAttribute: (n: string, v: string) => { attrs[n] = v; },
    getAttribute: (n: string) => attrs[n],
    classes, attrs,
  };
}
const late = (extra: Record<string, unknown> = {}) => ({ text: "so the plan", op: "o1", stage: "local", via: "dictation", late: true, ...extra });
const saved = (extra: Record<string, unknown> = {}) => ({ text: "so the plan works", op: "o1", stage: "sent", via: "dictation", ...extra });
const SIGN = "Transcribing ...";

test("the sign is a word, a real no-break space and three dots, kept on one line", () => {
  const { run } = load();
  assert.equal(run("SENT_SIGN"), SIGN);
  assert.equal(run("SENT_SIGN_WORD"), "Transcribing", "the word carries no space of its own");
  assert.equal([...run("SENT_SIGN") as string].map(c => c.codePointAt(0)!.toString(16)).join(" "),
    [..."Transcribing"].map(c => c.codePointAt(0)!.toString(16)).join(" ") + " a0 2e 2e 2e",
    "the word, one no-break space, three full stops: no ordinary space to collapse or wrap at");
  assert.ok(!/ /.test(run("SENT_SIGN") as string), "no ordinary space anywhere in it");
  // the mark's place in the sheet never wraps and takes the quiet mono, as Delivered does
  const rule = /\.answered\[data-mark\]::after\{([^}]*)\}/.exec(sheet)!;
  assert.match(rule[1], /content:attr\(data-mark\)/);
  assert.match(rule[1], /white-space:nowrap/, "the sign and its dots stay on one line on the Mac and the phone");
  assert.match(rule[1], /font:calc\(10\.5 \* var\(--u\)\)\/1\.35 var\(--mono\)/);
  assert.match(rule[1], /color:var\(--sub\)/);
  // the dots stand still: nothing animates the mark's text but its own coming in
  assert.ok(!/data-mark[^{]*\{[^}]*animation:[^}]*dot/.test(sheet), "no moving dots");
  assert.ok(!/@keyframes dot\b/.test(sheet), "and no keyframes for any");
});

test("the sign shows 300 ms after the bubble has landed with the words still missing, and not before", () => {
  const { context, advance, run } = load();
  const panel = panelOf([late()]);
  context.sentMarks(panel, panel.sentMsgs, false);
  assert.equal(panel.dataset.mark, undefined, "nothing on the landing itself");
  advance(299);
  assert.equal(panel.dataset.mark, undefined, "nothing at 299 ms");
  advance(7);
  assert.equal(panel.dataset.mark, SIGN, "the sign stands in the mark's slot at 300 ms (the timer's own 5 ms of slack)");
  assert.equal(panel.dataset.tag, SIGN);
  assert.equal(panel.attrs["aria-label"], "your messages waiting for a reply, getting your last words", "its label is the dictation's own words");
  assert.equal(run("SENT_SIGN_AFTER_MS"), 300);
  assert.equal(run("SENT_SIGN_LEAST_MS"), 500);
});

test("words that land inside the 300 ms show no sign at all, and Delivered comes as it always did", () => {
  const { context, advance } = load();
  const panel = panelOf([late()]);
  context.sentMarks(panel, panel.sentMsgs, false);
  advance(200);
  panel.sentMsgs = [{ ...late(), late: undefined, text: "so the plan works" }];   // the words are in (sentFill)
  context.sentMarks(panel, panel.sentMsgs, true);
  advance(1000);
  assert.equal(panel.dataset.mark, undefined, "never shown: the words came first and the board has not saved it");
  panel.sentMsgs = [saved()];
  context.sentMarks(panel, panel.sentMsgs, true);
  assert.equal(panel.dataset.mark, "Delivered");
});

test("once on show it stays at least 500 ms, and gives way to Delivered after that, not before", () => {
  const { context, advance } = load();
  const panel = panelOf([late()]);
  context.sentMarks(panel, panel.sentMsgs, false);
  advance(306);
  assert.equal(panel.dataset.mark, SIGN);
  // the words land and the board saves the message 100 ms after the sign came
  advance(100);
  panel.sentMsgs = [saved()];
  context.sentMarks(panel, panel.sentMsgs, true);
  assert.equal(panel.dataset.mark, SIGN, "still the sign at 100 ms: it never flashes");
  advance(395);
  assert.equal(panel.dataset.mark, SIGN, "still at 501 ms after it came in the board's own count: 100 + 395 < 500 + slack");
  advance(20);
  assert.equal(panel.dataset.mark, "Delivered", "Delivered once 500 ms have gone");
  assert.equal(panel.signAt, undefined, "and the sign is spent");
});

test("the sign holds while the words are in and the board has not saved the message, and drops for one that is not getting through", () => {
  const { context, advance } = load();
  const a = panelOf([late()]);
  context.sentMarks(a, a.sentMsgs, false);
  advance(306);
  advance(2000);
  assert.equal(a.dataset.mark, SIGN, "a long wait stays shown, as long as the words are coming");
  a.sentMsgs = [late({ late: undefined, text: "so the plan works" })];
  context.sentMarks(a, a.sentMsgs, true);
  assert.equal(a.dataset.mark, SIGN, "the words are in but the board has not saved them: no gap between the two words");
  // a message the page cannot send wears its row's badge and the sign has nothing left to say
  a.sentMsgs = [late({ late: undefined, text: "so the plan works", badge: "fail" })];
  context.sentMarks(a, a.sentMsgs, true);
  assert.equal(a.dataset.mark, undefined, "the failed send's mark is its row's");
});

test("the clock starts when the bubble is on its seat, not while it flies", () => {
  const { context, advance } = load();
  const panel = panelOf([late()], true);
  context.sentMarks(panel, panel.sentMsgs, false);
  advance(650);
  assert.equal(panel.dataset.mark, undefined, "nothing in the air");
  assert.equal(panel.signLand, undefined);
  panel.classList.remove("sentflight");
  context.sentMarks(panel, panel.sentMsgs, true);   // the flight's landing starts it
  advance(299);
  assert.equal(panel.dataset.mark, undefined);
  advance(10);
  assert.equal(panel.dataset.mark, SIGN, "300 ms after the landing");
});

test("a message with all its words, a typed one among them, never shows the sign", () => {
  const { context, advance } = load();
  const panel = panelOf([{ text: "typed words", op: "t1", stage: "local" }]);
  context.sentMarks(panel, panel.sentMsgs, false);
  advance(5000);
  assert.equal(panel.dataset.mark, undefined);
  // a typed message waiting behind a dictated one in one bubble: the sign stays while any message in it waits
  const joined = panelOf([late(), { text: "typed", op: "t2", stage: "sent" }]);
  context.sentMarks(joined, joined.sentMsgs, false);
  advance(306);
  assert.equal(joined.dataset.mark, SIGN, "the joined bubble shows it while any message in it still waits");
  joined.sentMsgs = [saved(), { text: "typed", op: "t2", stage: "sent" }];
  context.sentMarks(joined, joined.sentMsgs, true);
  advance(600);
  assert.equal(joined.dataset.mark, "Delivered", "and Delivered once all have gone");
});

test("the bubble's change key sees a message's words still coming, so the draw that ends the wait is made", () => {
  const { context } = load();
  assert.notEqual(context.sentKeyOf([late()]), context.sentKeyOf([late({ late: undefined })]));
});

test("sentFill takes the late words as fading words for the one draw, and ends the wait", () => {
  const { context } = load();
  const item = { text: "so the plan", op: "o1", stage: "local", held: true, late: true };
  const seen: Record<string, unknown>[] = [];
  const el = { sentItems: [item] };
  Object.assign(context, {
    sendHoldDone() {}, sentBox: () => "b1", sentCurseFree: () => null, sentRefsFor: () => null, draftCardOf: () => "b1", draftSave() {},
    syncSent() { seen.push({ ...item }); },
  });
  assert.equal(context.sentFill(el, item, "so the plan works", true, "/send?box=b1", 0), true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].lateIn, true, "the draw knows the words are late ones");
  assert.equal(seen[0].late, undefined, "and the wait is over");
  assert.equal(item.held, undefined);
  assert.equal((item as Record<string, unknown>).lateIn, undefined, "the flag is the draw's own: gone after it");
  assert.equal(item.text, "so the plan works");
  // an item whose words were never late draws without the flag
  const plain = { text: "a", op: "o2", stage: "local", held: true };
  const el2 = { sentItems: [plain] };
  context.sentFill(el2, plain, "a b", false, "/send?box=b1");
  assert.equal(seen[1].lateIn, undefined);
});

test("sentFill brings in the bubble only of a send pressed before any of its words had come", () => {
  const { context } = load();
  const arrived: unknown[][] = [];
  Object.assign(context, {
    sendHoldDone() {}, sentBox: () => "b1", sentCurseFree: () => null, sentRefsFor: () => null, draftCardOf: () => "b1", draftSave() {},
    syncSent() {}, sentArrived: (...args: unknown[]) => { arrived.push(args); },
  });
  // no words at the press: no bubble while it waited, so the one drawn now rises in
  const blank = { text: "", op: "o1", stage: "local", held: true };
  const el = { sentItems: [blank] };
  assert.equal(context.sentFill(el, blank, "so the plan works", true, "/send?box=b1", 0), true);
  assert.equal(arrived.length, 1, "the blank send's bubble comes in");
  assert.equal(arrived[0][0], el);
  assert.equal(arrived[0][1], "o1", "named by its own message");
  const spaces = { text: " \n", op: "o2", stage: "local", held: true };
  context.sentFill({ sentItems: [spaces] }, spaces, "so", true, "/send?box=b1", 0);
  assert.equal(arrived.length, 2, "only spaces at the press is no words too");
  // a bubble drawn at the press, late words or a typed send behind, is already there: no second entrance
  const grown = { text: "so the plan", op: "o3", stage: "local", held: true, late: true };
  context.sentFill({ sentItems: [grown] }, grown, "so the plan works", true, "/send?box=b1", 0);
  const typed = { text: "ok", op: "o4", stage: "local", held: true };
  context.sentFill({ sentItems: [typed] }, typed, "ok", false, "/send?box=b1");
  assert.equal(arrived.length, 2, "a bubble that stood gets none");
  // a send no longer on the card draws nothing
  const gone = { text: "", op: "o5", stage: "local", held: true };
  assert.equal(context.sentFill({ sentItems: [] }, gone, "words", true, "/send?box=b1", 0), false);
  assert.equal(arrived.length, 2);
});

test("the bubble a blank send gets rises in with the board's arrival motion, alone and landed only", () => {
  const { context, advance, run } = load();
  const answered = (msgs: Record<string, unknown>[], flying = false) => { const p = panelOf(msgs, flying); p.classList.add("answered"); return p; };
  const own = answered([{ text: "so the plan works", op: "o1" }]);
  const joined = answered([{ text: "earlier", op: "o0" }, { text: "so", op: "o2" }]);
  const flying = answered([{ text: "so", op: "o3" }], true);
  const el = { sentwrap: { children: [joined, own, flying] } };
  context.sentArrived(el, "o1");
  assert.ok(own.classes.has("arrive"), "its own bubble rises in");
  advance(run("SENT_ARRIVE_MS") as number + 60);
  assert.ok(!own.classes.has("arrive"), "and the motion's class goes after it");
  context.sentArrived(el, "o2");
  assert.ok(!joined.classes.has("arrive"), "a bubble it joined, holding others, is left as it stands");
  context.sentArrived(el, "o3");
  assert.ok(!flying.classes.has("arrive"), "a bubble in flight has its own motion");
  context.sentArrived(el, undefined);
  context.sentArrived(el, "o9");
  assert.ok(![own, joined, flying].some(p => p.classes.has("arrive")), "no message named, or none of its own: nothing moves");
});

// ---- how late words arrive --------------------------------------------------------------------
type Run = { keys: Record<string, unknown>[]; opts: Record<string, unknown> };
function copy(runs: Run[]) {
  const node: Record<string, unknown> = {
    style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 }),
    querySelector: () => null, querySelectorAll: () => [],
    animate(keys: Record<string, unknown>[], opts: Record<string, unknown>) { const run = { keys, opts } as Run & { id?: string; effect: unknown }; run.effect = { getTiming: () => opts }; runs.push(run); return run; },
  };
  return node;
}

test("late words wait for 70 percent of the bubble's change, then fade in and rise 6 px over 380 ms, on the gentle curve", () => {
  const { context, run } = load();
  assert.equal(run("SENT_LATE_AT"), 0.7);
  assert.equal(run("SENT_LATE_MS"), 380);
  assert.equal(run("SENT_LATE_RISE"), 6);
  assert.equal(run("SENT_LATE_EASE"), "cubic-bezier(.42,.06,.38,1)");
  // the change lasts as long as its latest part: the bubble's own length, or the wait and the fade
  assert.equal(context.sentLateTotal(200, true), Math.max(200, 140 + 380));
  assert.equal(context.sentLateTotal(650, true), Math.max(650, 455 + 380));
  assert.equal(context.sentLateTotal(200, false), 200, "a change with no late words is as long as it was");
  // this stand-in lays out no words, so the copies change whole: the one that stands fades and rises
  const runs: Run[] = [];
  const was = copy(runs), now = copy(runs);
  const out = context.sentRoll(was, now, 200, true);
  assert.equal(out.total, 520);
  const fade = runs.find(r => r.keys.some(k => k.opacity === 1 && k.offset === 1))!;
  assert.ok(fade, "the words that stand come in");
  assert.equal(fade.opts.duration, 520);
  assert.deepEqual(JSON.parse(JSON.stringify(fade.keys.map(k => [k.opacity, k.translate, k.offset]))),
    [[0, "0px 6px", 0], [0, "0px 6px", 140 / 520], [1, "0px 0px", 1]], "still until 70 percent of the bubble's change, then up from 6 px");
  assert.equal(fade.keys[1].easing, "cubic-bezier(.42,.06,.38,1)");
  assert.ok(runs.some(r => r.keys.some(k => k.opacity === 0 && k.offset === 1)), "the words as they stood give way as they do");
});

test("a word is told from another by its letters alone, so a capital or a comma on a word heard early is the same word", () => {
  const { context } = load();
  assert.equal(context.sentWordKey("So"), context.sentWordKey("so"));
  assert.equal(context.sentWordKey("plan,"), "plan");
  assert.equal(context.sentWordKey("Mac."), "mac");
  assert.notEqual(context.sentWordKey("plan"), context.sentWordKey("plans"));
  assert.equal(context.sentWordKey("..."), "...", "a word of marks only keeps them: it is told from another by them");
});

test("a change with no late words still rolls whole, as it always did", () => {
  const { context } = load();
  const runs: Run[] = [];
  const out = context.sentRoll(copy(runs), copy(runs), 200);
  assert.equal(out.total, 200);
  assert.ok(runs.every(r => r.keys.every(k => typeof k.transform === "string" && k.opacity === undefined)), "only the roll's transforms");
});

test("the late words' flag reaches the roll in the air and on a landed bubble", () => {
  const src = LOGIC;
  assert.match(src, /const late = \(panel\.sentMsgs \|\| \[\]\)\.some\(m => m\.lateIn\);/);
  assert.match(src, /was\.flight\.reword\(late\)/, "in the air");
  assert.match(src, /sentRoll\(was\.copy, copy, length, late\)/, "after the landing");
  assert.match(src, /motion\.reword = late => \{/);
  assert.match(src, /sentRoll\(shown, copy, swap\.length, late\)/);
});

// ---- the pages -----------------------------------------------------------------------------------
test("the Mac's board says the words are late only for a bubble that is drawn, and the record button's ring stops with it", () => {
  const board = MAC;
  const lateAt = (needle: string) => board.indexOf(needle);
  // the board's own card and its small card
  const sets = [...board.matchAll(/item\.late = true;/g)].length;
  assert.equal(sets, 2, "both places that hold a send for dictated words set it");
  assert.equal([...board.matchAll(/dictation\.sentOut\(to\)/g)].length, 2);
  assert.ok(lateAt("item.held = true;   // not tried until its last words are in") > 0);
  for (const m of board.matchAll(/if \(coming && \/\\S\/\.test\(press\.text\)\)\{\s*item\.late = true;[^\n]*\n\s*dictation\.sentOut\(to\);/g))
    assert.ok(m[0].includes("sentOut"), "words and the ring in one place: no bubble, no sign, the ring keeps turning");
  assert.equal([...board.matchAll(/if \(coming && \/\\S\/\.test\(press\.text\)\)\{\s*item\.late = true;/g)].length, 2);
  // late means the send's own words were still coming at the press: a typed send held only behind an
  // earlier dictated one is not late, and its bubble gets no sign and the ring keeps turning
  assert.equal([...board.matchAll(/const coming = dictation\.pending\(to\);[^\n]*\n\s*const press = wordsHeldMessage\(held, grey, coming\);/g)].length, 2,
    "both presses read whether their own words are coming, once, before the message is made");
  assert.doesNotMatch(board, /wordsHeldMessage\(held, grey, dictation\.pending\(to\)\)/);
});

test("the phone hands the shared code the same, from its held operation", () => {
  assert.match(PHONE, /\.\.\.\(op\.hold && op\.coming && \/\\S\/\.test\(op\.text\) \? \{ late: true \} : \{\}\)/, "a held send's row is late");
  assert.match(PHONE, /if \(coming && \/\\S\/\.test\(press\.text\)\) phoneDictation\.sentOut\(to\);/);
  // the draw's flag is set after the operations are saved, so it is never kept
  const fill = PHONE.slice(PHONE.indexOf("function fillHeldSend("));
  const body = fill.slice(0, fill.indexOf("\n}\n"));
  assert.ok(body.indexOf("saveOps();") < body.indexOf("op.lateIn = true"), "lateIn is never saved");
  assert.match(body, /try \{ if \(own\) drawSent\(own, id\); \} finally \{ delete op\.lateIn; \}/);
  // a held send is late only when its own words were coming at the press, not one held behind another's
  const send = PHONE.slice(PHONE.indexOf("function doSend("));
  const press = send.slice(0, send.indexOf("\n}\n"));
  assert.match(press, /const coming = phoneDictation\.pending\(to\);[^\n]*\n\s*const press = wordsHeldMessage\(held, grey, coming\);/);
  assert.match(press, /hold: true, \.\.\.\(coming \? \{ coming: true \} : \{\}\),/, "the operation keeps it, as it keeps hold");
  assert.match(body, /const came = !!op\.hold && !!op\.coming && \/\\S\/\.test\(op\.text\);/);
  assert.ok(body.indexOf("const came") < body.indexOf("op.text = said.text;"), "read off the words drawn at the press");
  assert.ok(body.indexOf("delete op.coming;") > 0 && body.indexOf("delete op.coming;") < body.indexOf("saveOps();\n  // the words"),
    "let go with hold, before the operations are saved");
  // a reload puts the hold down and its flag with it
  assert.match(PHONE, /if \(op\.kind === "send"\)\{ delete op\.hold; delete op\.coming; \}/);
  // the bubble first drawn when the words come, for a press made before any, rises in as on the board
  assert.match(body, /const first = !\/\\S\/\.test\(op\.text\);/);
  assert.ok(body.indexOf("const first") < body.indexOf("op.text = said.text;"), "read before the words are put in");
  assert.match(body, /try \{ if \(own\) drawSent\(own, id\); \} finally \{ delete op\.lateIn; \}\n\s*if \(own && first\) sentArrived\(own, op\.id\);/,
    "after the draw that makes it");
});

test("the record button: the ring stops and the paperclip stands dimmed, on the Mac and the phone", () => {
  // held where it stands as it fades, not put back to its start: a paused turn draws no frames either
  assert.match(sheet, /\.clipbtn\.coming\.sentout svg\.recring\{opacity:0; animation-play-state:paused\}/);
  assert.doesNotMatch(sheet, /\.sentout svg\.recring\{[^}]*animation:none/);
  assert.match(MAC, /body\.focus \.box\.sel \.clipbtn\.coming\.sentout svg:not\(\.recring\)\{opacity:\.35\}/);
  assert.match(PHONE, /\.clipbtn\.coming\.sentout svg:not\(\.recring\)\{opacity:\.35\}/);
  // the same dim the send square wears when it cannot be pressed
  assert.match(MAC, /\.sendbtn:disabled\{opacity:\.35;/);
});
