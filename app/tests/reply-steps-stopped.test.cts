// The Stopped box (card-logic.js: stepsBlock, stepAnswerBox, stepPickSet, stepPickClear, sentFailed,
// sentBack; 5-board.ts's deskPick; 6-phone.ts's phonePick, tryOp, loadOps; card-tokens.css: .blk .ans
// and .abtn), the second half of the auto-block display. A step the agent waits on
// for the person's OK is the board's replySteps with state "waiting": the line is not faint and
// wears the alert, the list is open, the waiting step is a row open on its command with the red mark
// and "blocked", and under the command stands the box: the explanation (the board's explain, plain
// text, no line at all when there is none) and the buttons "Allow it" and "Ask for another way". A
// tap sends the words on the button as the person's message, via=allow or via=another and the step
// it answers, and turns both buttons off with the tapped one pressed; the board's own answer (allow,
// another, or words for typed words) is the one that stands once it has come.
// Run the way reply-steps-unit.test.cts runs: card-logic.js and card-markdown.js in a context of
// their own against a stand-in of the few node calls the drawing makes, the two pages' own send code
// taken out of index.html and m.html and run on doubles, and the style sheet read as text. What the
// pages show was looked at in the copy board's frames (the job folder of the build).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
const MARKDOWN = fs.readFileSync(path.join(APP, "card-markdown.js"), "utf8");
const SHEET = fs.readFileSync(path.join(APP, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const BOARD = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(APP, "m.html"), "utf8");
const noop = () => {};

function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const line = (source: string, start: string) => between(source, start, "\n") + "\n";

// every string the drawing hands to innerHTML or insertAdjacentHTML, so a test can say that nothing a
// step holds was ever one of them
const markup: string[] = [];
function node(tag = "div"): any {
  const self: any = { tagName: tag.toUpperCase(), nodeType: 1, className: "", children: [], parentNode: null,
                      attributes: {}, dataset: {}, listeners: {}, own: "", html: "", disabled: false, type: "" };
  const clear = () => { for (const child of self.children) child.parentNode = null; self.children = []; };
  Object.defineProperty(self, "textContent", {
    get: () => self.own + self.children.map((child: any) => child.textContent).join(""),
    set: (text: string) => { clear(); self.own = String(text); },
  });
  Object.defineProperty(self, "innerHTML", {
    get: () => self.html,
    set: (html: string) => { markup.push(html); clear(); self.own = ""; self.html = html; },
  });
  Object.defineProperty(self, "firstChild", { get: () => self.children[0] || null });
  Object.defineProperty(self, "lastElementChild", { get: () => self.children[self.children.length - 1] || null });
  self.appendChild = (child: any) => { child.parentNode = self; self.children.push(child); return child; };
  self.insertAdjacentHTML = (where: string, html: string) => { markup.push(html); const svg = node("svg"); svg.html = html; self.appendChild(svg); };
  self.setAttribute = (name: string, value: unknown) => { self.attributes[name] = String(value); };
  self.getAttribute = (name: string) => name in self.attributes ? self.attributes[name] : null;
  self.hasAttribute = (name: string) => name in self.attributes;
  self.toggleAttribute = (name: string, force: boolean) => { if (force) self.attributes[name] = ""; else delete self.attributes[name]; return force; };
  self.addEventListener = (type: string, fn: (e: unknown) => void) => { (self.listeners[type] ||= []).push(fn); };
  let stopped = 0;
  // a tap on a button that is off is no tap at all, as in a browser
  self.click = () => { if (self.disabled) return; for (const fn of self.listeners.click || []) fn({ stopPropagation: () => { stopped++; }, target: self }); };
  Object.defineProperty(self, "stopped", { get: () => stopped });
  return self;
}
function page(layout?: string): Record<string, any> {
  const globals: Record<string, any> = {
    document: { createElement: node, createTextNode: (text: string) => Object.assign(node("#text"), { nodeType: 3, own: text, data: text }),
                getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: node() },
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
    requestAnimationFrame: () => 0, performance: { now: () => 0 }, matchMedia: () => ({ matches: false }),
    console, localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
    lastState: { boxes: [] },
  };
  globals.window = globals; globals.globalThis = globals;
  vm.createContext(globals);
  vm.runInContext(MARKDOWN, globals);
  vm.runInContext(LOGIC, globals);
  // the phone's page says its layout at load (6-phone.ts); the Mac board's is the default
  if (layout) vm.runInContext(`outboxPage.layout = ${JSON.stringify(layout)}`, globals);
  return globals;
}
const mac = page(), phoneSide = page("phone");
const { replyDraw, replyRefsFollow, histDraw } = mac;

const step = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: "Delete the build folder", command: "rm -rf build", tool: "Bash", reason: "Destructive or Unwanted Actions",
  state: "carried", ...over,
});
const waiting = (id: string, over: Record<string, unknown> = {}) =>
  step(id, { state: "waiting", explain: "Deletes the dist and build folders for good.", ...over });
const steps = (...list: any[]) => {
  const n = list.length, stopped = list.some(s => s.state === "waiting");
  return { head: n + " step" + (n === 1 ? "" : "s") + " blocked, work " + (stopped ? "stopped" : "carried on"), alone: true, steps: list };
};
const card = (extra: Record<string, unknown> = {}): Record<string, any> => ({ id: "m1", replyId: "m1:1", ...extra });
const seat = () => ({ reply: node() });
const walk = (from: any, test: (n: any) => boolean, out: any[] = []): any[] => {
  for (const child of from.children) { if (test(child)) out.push(child); walk(child, test, out); }
  return out;
};
const named = (from: any, cls: string) => walk(from, n => n.className.split(/\s+/).includes(cls));
const blockOf = (el: any) => named(el.reply, "blk")[0] || null;
const rowsOf = (el: any) => named(el.reply, "kr");
const headOf = (el: any) => named(el.reply, "abh")[0];
const open = (n: any) => n.getAttribute("aria-expanded") === "true";
const buttons = (el: any) => named(el.reply, "abtn");
const pressed = (b: any) => b.getAttribute("aria-pressed");
// what the page was asked to send (stepAnswerPage.send), in the context given
function listen(ctx: Record<string, any>) {
  const sent: any[] = [];
  vm.runInContext("stepAnswerPage", ctx).send = (...args: unknown[]) => { sent.push(args); };
  return sent;
}
const picks = (ctx: Record<string, any>) => vm.runInContext("stepPicks", ctx) as Map<string, string>;
// what a context's value is, as plain data, so a value made inside it compares with one made here
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
// the tap on a button, as stepAnswerBox makes it: the pick is marked, then the page is asked to send
const tapped = (ctx: Record<string, any>, card: string, stepId: string, via: string, text: string) => {
  vm.runInContext("stepPickSet", ctx)(card, stepId, via);
  ctx.phonePick(card, stepId, via, text);
};

test("a waiting step is the Stopped box: the alert line, not faint, the list open, the step's row open on its command, then the box with two live buttons", () => {
  const el = seat();
  replyDraw(el, card({ replySteps: steps(step("t1"), waiting("t2"), step("t3")) }), "3 steps blocked, work stopped");
  assert.equal(el.reply.html, "", "a reply of steps alone draws no words above the line");
  const blk = blockOf(el);
  assert.equal(named(blk, "t")[0].textContent, "3 steps blocked, work stopped");
  assert.match(headOf(el).html, /M12 3\.6l9\.4 16\.2H2\.6z/, "the alert, not the information mark");
  assert.equal(named(blk, "ab")[0].hasAttribute("data-faint"), false, "a stopped line is never faint");
  assert.equal(open(headOf(el)), true, "the list starts open");
  assert.deepEqual(rowsOf(el).map(open), [false, true, false], "only the waiting step's row is open");
  const [one, two, three] = rowsOf(el);
  assert.match(two.html, /class="mk stop"/, "the waiting step wears the red mark");
  assert.match(one.html, /class="mk"/);
  assert.doesNotMatch(one.html, /class="mk stop"/);
  assert.equal(named(two, "st")[0].textContent, "blocked");
  assert.equal(named(two, "st")[0].className, "st stopped");
  assert.equal(named(one, "st")[0].textContent, "carried on", "on the Mac the other rows say where they stand");
  assert.equal(named(three, "st")[0].className, "st");
  const wrap = named(blk, "codeblockwrap");
  assert.equal(wrap.length, 1, "only the open row's command is built");
  assert.equal(named(wrap[0], "codelang")[0].textContent, "Destructive or Unwanted Actions");
  const ans = named(blk, "ans")[0];
  assert.ok(ans, "the box");
  assert.equal(named(ans, "ax")[0].textContent, "Deletes the dist and build folders for good.");
  assert.deepEqual(buttons(el).map(b => b.textContent), ["Allow it", "Ask for another way"]);
  assert.deepEqual(buttons(el).map(b => b.className), ["abtn main", "abtn"]);
  assert.deepEqual(buttons(el).map(b => b.disabled), [false, false]);
  assert.deepEqual(buttons(el).map(pressed), ["false", "false"]);
  assert.ok(buttons(el)[0].parentNode.className === "abar" && buttons(el)[0].parentNode.parentNode === ans);
});

test("on the phone the rows are narrow: the waiting step says blocked and the others say nothing of where they stand", () => {
  const el = seat();
  phoneSide.replyDraw(el, card({ replySteps: steps(step("t1"), waiting("t2")) }), "");
  assert.deepEqual(rowsOf(el).map(r => named(r, "st").map(s => s.textContent)), [[], ["blocked"]]);
});

test("a Carried-on display is as it was: the info mark, faint while closed, closed, no word on any row", () => {
  const el = seat();
  const reading = { ...steps(step("t1"), step("t2")), alone: false };
  replyDraw(el, card({ replySteps: reading }), "Done.");
  assert.match(headOf(el).html, /<circle cx="12" cy="12" r="9"\/><path d="M12 11v5\.2/);
  assert.equal(named(blockOf(el), "ab")[0].hasAttribute("data-faint"), true);
  assert.equal(open(headOf(el)), false);
  assert.equal(named(blockOf(el), "st").length, 0);
  assert.equal(named(blockOf(el), "ans").length, 0);
  assert.equal(named(blockOf(el), "abtn").length, 0);
});

test("no explanation, no text line: the box is the buttons alone, for a missing, an empty and a blank explanation", () => {
  for (const explain of [null, undefined, "", "   \n "]) {
    const el = seat();
    replyDraw(el, card({ replySteps: steps(waiting("t1", { explain })) }), "");
    assert.equal(named(blockOf(el), "ans").length, 1, "the box stands");
    assert.equal(named(blockOf(el), "ax").length, 0, "no line of text, and no placeholder in its place: " + JSON.stringify(explain));
    assert.deepEqual(buttons(el).map(b => b.textContent), ["Allow it", "Ask for another way"]);
  }
});

test("the explanation goes in as plain text, never as markdown or html", () => {
  const el = seat();
  const from = markup.length;
  const explain = "Deletes <b>the dist</b> folder & **more** [[a card]] `now`.";
  replyDraw(el, card({ replySteps: steps(waiting("t1", { explain, name: "<img src=x onerror=1>", command: "echo '<script>1</script>'" })) }), "");
  assert.equal(named(blockOf(el), "ax")[0].textContent, explain);
  for (const html of markup.slice(from)) assert.ok(!html.includes("<b>") && !html.includes("<img") && !html.includes("<script>"), html.slice(0, 80));
  assert.equal(walk(blockOf(el), n => ["B", "IMG", "SCRIPT"].includes(n.tagName)).length, 0);
});

test("the board's answer turns both buttons off and presses the right one: allow, another, and words with none", () => {
  const cases: [string | undefined, string[]][] = [[undefined, ["false", "false"]], ["allow", ["true", "false"]],
    ["another", ["false", "true"]], ["words", ["false", "false"]]];
  for (const [answer, want] of cases) {
    const el = seat();
    replyDraw(el, card({ replySteps: steps(waiting("t1", answer ? { answer } : {})) }), "");
    assert.deepEqual(buttons(el).map(pressed), want, "answer " + answer);
    assert.deepEqual(buttons(el).map(b => b.disabled), answer ? [true, true] : [false, false], "answer " + answer);
  }
});

test("a tap on a button sends its words with the step it answers, turns both off, and a second tap does nothing", () => {
  const sent = listen(mac);
  const el = seat();
  replyDraw(el, card({ id: "m3", replySteps: steps(waiting("t9")) }), "");
  const [allow, other] = buttons(el);
  allow.click();
  assert.deepEqual(sent, [["m3", "t9", "allow", "Allow it"]]);
  assert.deepEqual(buttons(el).map(pressed), ["true", "false"]);
  assert.deepEqual(buttons(el).map(b => b.disabled), [true, true]);
  assert.equal(allow.stopped, 1, "the tap goes no further than the button");
  other.click();
  allow.click();
  assert.equal(sent.length, 1, "a button that is off sends nothing");
  // the other button, on a box of its own
  const el2 = seat();
  replyDraw(el2, card({ id: "m4", replySteps: steps(waiting("t8")) }), "");
  buttons(el2)[1].click();
  assert.deepEqual(sent.at(-1), ["m4", "t8", "another", "Ask for another way"]);
  assert.deepEqual(buttons(el2).map(pressed), ["false", "true"]);
});

test("the pick stands when the card is drawn again before the board has said, and the board's own answer then wins", () => {
  listen(mac);
  const el = seat();
  const b = card({ id: "m5", replySteps: steps(waiting("t1")) });
  replyDraw(el, b, "");
  buttons(el)[0].click();
  // a reading asked before the tap landed brings the step unanswered: drawn again, it is still pressed and off
  replyDraw(el, b, "");
  assert.deepEqual(buttons(el).map(pressed), ["true", "false"]);
  assert.deepEqual(buttons(el).map(x => x.disabled), [true, true]);
  // the board says the person typed words instead (another device, or typed first): its word stands
  replyDraw(el, card({ id: "m5", replySteps: steps(waiting("t1", { answer: "words" })) }), "");
  assert.deepEqual(buttons(el).map(pressed), ["false", "false"]);
  assert.deepEqual(buttons(el).map(x => x.disabled), [true, true]);
});

test("a send the board turned down, or one taken back, lets the buttons go live again; a send that did not get through does not", () => {
  const sent = listen(mac);
  const el = seat();
  const reading = card({ id: "m6", replySteps: steps(waiting("t1")) });
  replyDraw(el, reading, "");
  buttons(el)[0].click();
  assert.equal(picks(mac).size > 0, true);
  const ctx = mac;
  // the page's own list for the card: the item the press made, sent held out, not through
  const item: any = { text: "Allow it", op: "o1", ts: 1, stage: "local", route: "/send?box=m6&via=allow&step=t1", pick: { card: "m6", step: "t1" } };
  const cardParts: any = { sentItems: [item], sentHeld: [], sendsOut: 1, ta: { value: "half typed" }, tick: noop,
    sentwrap: null, box: null };
  Object.assign(ctx, { syncSent: noop, sendHoldDone: noop, draftSave: noop, draftCardOf: () => null, sentBox: () => "m6", outboxForget: noop });
  vm.runInContext("sentSettled = sentSettled", ctx);
  // not through (the board unreachable): the bubble waits under its mark and the buttons stay off
  ctx.sentFailed(cardParts, item, false);
  assert.deepEqual(buttons(el).map(x => x.disabled), [true, true], "still on its way to the board");
  assert.equal(sent.length, 1);
  // taken back (the cross): no words go to the typing row, and the buttons are live
  ctx.sentBack(cardParts, item);
  assert.equal(cardParts.ta.value, "half typed", "a button has no words to give back");
  assert.deepEqual(buttons(el).map(x => x.disabled), [false, false]);
  assert.deepEqual(buttons(el).map(pressed), ["false", "false"]);
  // pressed again, then the board's refusal
  buttons(el)[1].click();
  assert.deepEqual(buttons(el).map(x => x.disabled), [true, true]);
  const again: any = { ...item, op: "o2", stage: "local" };
  cardParts.sentItems = [again];
  ctx.sentFailed(cardParts, again, true);
  assert.deepEqual(buttons(el).map(x => x.disabled), [false, false], "the board refused it: the step is not waiting");
  // a send of words keeps what it always did: the words go back in the typing row
  const typed: any = { text: "my words", op: "o3", ts: 1, stage: "local", route: "/send?box=m6" };
  cardParts.sentItems = [typed]; cardParts.sentHeld = [typed];
  ctx.sentBack(cardParts, typed);
  assert.equal(cardParts.ta.value, "half typed\n\nmy words");
});

test("a button's bubble is not kept in the draft: a reload gives no 'Allow it' back in the typing row", () => {
  const ctx = mac;
  const item: any = { text: "Allow it", stage: "local", pick: { card: "m1", step: "t1" } };
  const words: any = { text: "unsent words", stage: "local" };
  const el: any = { sentItems: [item, words], sentHeld: [] };
  assert.deepEqual(plain(ctx.draftUnsent(el)), ["unsent words"]);
});

test("a page of the history is read only: the explanation without buttons, and nothing in the box when there was none", () => {
  const list: any = ["", "", "Done."];
  list.meta = [
    { id: "m9:1", ...steps(waiting("h1")) },
    { id: "m9:2", ...steps(waiting("h2", { explain: null })) },
    { id: "m9:3" },
  ];
  const el = seat();
  histDraw(el, "m9", list, 3);
  assert.equal(el.reply.html, "", "steps alone: no words");
  assert.equal(named(blockOf(el), "t")[0].textContent, "1 step blocked, work stopped");
  assert.equal(open(headOf(el)), true, "a stopped page opens as the live one did");
  assert.equal(named(blockOf(el), "ax")[0].textContent, "Deletes the dist and build folders for good.");
  assert.equal(buttons(el).length, 0, "no buttons on a page of the history");
  histDraw(el, "m9", list, 2);
  assert.equal(named(blockOf(el), "ans").length, 0, "no explanation, no buttons: no box at all");
  assert.equal(named(blockOf(el), "kr").length, 1);
  assert.match(named(blockOf(el), "st")[0].textContent, /blocked/);
});

test("folds the reader moved stay as the reader left them when the card is drawn again, the Stopped defaults included", () => {
  const el = seat();
  const b = card({ id: "m12", replyId: "m12:1", replySteps: steps(step("a"), waiting("b")) });
  replyDraw(el, b, "");
  assert.deepEqual(rowsOf(el).map(open), [false, true]);
  rowsOf(el)[1].click();   // the reader closes the waiting row
  rowsOf(el)[0].click();   // and opens the other
  replyDraw(el, b, "");
  assert.deepEqual(rowsOf(el).map(open), [true, false]);
  headOf(el).click();      // closes the list
  replyDraw(el, b, "");
  assert.equal(open(headOf(el)), false);
  assert.equal(named(blockOf(el), "ab")[0].hasAttribute("data-faint"), false, "a stopped line stays in the card's own ink, closed too");
  // a closed row's box is built the first time it opens: the buttons are there when the reader opens it
  headOf(el).click();
  rowsOf(el)[1].click();
  assert.equal(buttons(el).length, 2);
});

test("the Mac's small card shows no steps, and no buttons", () => {
  const el = seat();
  replyDraw(el, card({ replySteps: steps(waiting("t1")) }), "1 step blocked, work stopped", true);
  assert.match(el.reply.html, /1 step blocked, work stopped/);
  assert.equal(blockOf(el), null);
  assert.equal(buttons(el).length, 0);
});

// ---- the Mac board's send of a button (5-board.ts: deskPick) -----------------------------------------
test("the Mac sends a button's words under its own operation by /send with via and step, and the card does not move on", async () => {
  const code = between(BOARD, "async function deskPick(", "Object.assign(stepAnswerPage");
  const calls: any[] = [];
  const item: any = {};
  let result = "landed";
  const ctx: any = {
    els: { m1: { sentItems: [] } }, lastState: {}, hist: null,
    captureSentView: () => () => true, holdListOrder: (id: string) => calls.push(["hold", id]),
    sentLaunch: (el: unknown, text: string, route: string, dictated: boolean, extra: any) => { calls.push(["launch", text, route, dictated, extra]); Object.assign(item, extra); return item; },
    sentTry: async () => result, sentLanded: () => calls.push(["landed"]), sentFailed: (_: unknown, __: unknown, refused: boolean) => calls.push(["failed", refused]),
    renderCarousel: () => calls.push(["carousel"]), histExit: () => calls.push(["histExit"]), poll: () => calls.push(["poll"]),
    stepPickClear: (...a: unknown[]) => calls.push(["clear", ...a]),
    document: { hidden: false }, encodeURIComponent,
    scheduleDesktopAdvance: () => calls.push(["advance"]), cancelAutoNext: () => calls.push(["cancel"]),
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  await ctx.deskPick("m1", "t1", "allow", "Allow it");
  assert.deepEqual(calls[0], ["hold", "m1"]);
  assert.deepEqual(calls[1].slice(0, 4), ["launch", "Allow it", "/send?box=m1&via=allow&step=t1", false]);
  assert.deepEqual(plain(calls[1][4]), { pick: { card: "m1", step: "t1" } });
  item.landed && item.landed();
  assert.ok(calls.some(c => c[0] === "landed"));
  assert.ok(calls.some(c => c[0] === "poll"), "the board is read at once");
  assert.ok(!calls.some(c => c[0] === "advance" || c[0] === "cancel"), "the person stays to see the agent go on");
  // a step id with odd characters is escaped in the route
  calls.length = 0;
  await ctx.deskPick("m1", "toolu_01/a b&c", "another", "Ask for another way");
  assert.equal(calls[1][2], "/send?box=m1&via=another&step=toolu_01%2Fa%20b%26c");
  // the board turning it down is the page's refusal; a card not on the page gives the buttons back
  calls.length = 0; result = "refused";
  await ctx.deskPick("m1", "t1", "allow", "Allow it");
  assert.deepEqual(calls.at(-1), ["failed", true]);
  calls.length = 0;
  await ctx.deskPick("gone", "t1", "allow", "Allow it");
  assert.deepEqual(calls, [["clear", "gone", "t1"]]);
  // the page wires it as the way a button is sent
  assert.match(BOARD, /Object\.assign\(stepAnswerPage, \{ send: deskPick \}\);/);
});

// ---- the phone's send of a button (6-phone.ts: phonePick, tryOp, loadOps) -----------------------------
const MINUTE = 60 * 1000;
function phone(kept: any[] = [], macHost = false) {
  let now = 1_800_000_000_000;
  const stored = new Map([["pendops", JSON.stringify(kept)]]);
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let timer = 0;
  const sent: { url: string; body: any }[] = [], landed: string[] = [], drawn: any[] = [], calls: any[] = [];
  let answer: (url: string) => unknown = () => { throw new TypeError("Load failed"); };   // the board out of reach
  const ctx: any = vm.createContext({
    Date: { now: () => now },
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
    setTimeout(fn: () => void, ms: number) { timers.set(++timer, { fn, ms }); return timer; },
    clearTimeout: (id: number) => timers.delete(id),
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => "minted-" + (++timer) },
    async fetch(url: string, init: any) { sent.push({ url, body: init && init.body }); return answer(url); },
    document: { getElementById: () => ({ classList: { toggle() {} }, setAttribute() {} }) },
    tracePhone() { return null; }, endPhoneTrace() {}, phoneTraceState: () => ({}), askReceipt: async () => null,
    outboxOf: () => null, outboxAct: () => false, outboxDone() {}, sentCurseFree: () => null, sentRefsFor: () => null,
    phoneEnterAgain: null, clearPhoneEnterAgain() {}, letGoTitleCatch() {}, drawerNote() {},
    // the card's line is a small notice (flagNote, card-logic.js); the fixture keeps the words on the card's entry
    flagNote: (id: string, text: string) => { ctx.els[id].meta.textContent = text; },
    lastRev: null, poll() {}, lastState: null, renderTickets() {},
    sendHoldPress: (box: string, op: string) => calls.push(["hold", box, op]), sendHoldDone() {},
    composeBack() {},   // the line a send moved at the press, stepped back (compose-lines-unit.test.cts)
    captureSentView: () => () => false, holdListOrder: (id: string) => calls.push(["order", id]), hist: null, histExit() {},
    ensureCard: (id: string) => ctx.els[id] || null, draftSave() {},
    macHost,
    els: { 1: { sentItems: [], ta: { value: "typing" }, tick() {}, meta: { textContent: "" } } },
  });
  vm.runInContext(line(LOGIC, "const RETRY_MIN_MS") + block(LOGIC, "function backoffMs(") +
    line(LOGIC, "const OP_CERTAIN_MS") + line(LOGIC, "const OP_TRY_MS") + block(LOGIC, "function newOpId(") +
    between(LOGIC, "// ---- a card made before the board has it", "// The card on screen stands raised"), ctx);
  // the page's pick memory, which stepPickSet and stepPickClear (card-logic.js) keep and paint from
  vm.runInContext(between(LOGIC, "const stepPicks = new Map", "const stepAnswerPage"), ctx);
  vm.runInContext(block(PHONE, "function sentOf(") + block(PHONE, "function opPlace(") + block(LOGIC, "function sentFromQuery(") + block(PHONE, "function opBadge(") +
    between(PHONE, "function resendOp(", "// a new answer that waited") + block(PHONE, "function takeBack(") +
    between(PHONE, "function phonePick(", "Object.assign(stepAnswerPage"), ctx);
  vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making"), ctx);
  ctx.drawSent = (el: unknown, id: string) => drawn.push(ctx.sentOf(el, id).map((r: any) => ({ text: r.text, op: r.op, badge: r.badge })));
  ctx.landSend = (op: any) => landed.push(op.id);
  return {
    ctx, sent, landed, drawn, calls, timers,
    ops: () => vm.runInContext("ops", ctx) as any[],
    stored: (): any[] => JSON.parse(stored.get("pendops") || "[]"),
    answerWith(fn: (url: string) => unknown) { answer = fn; },
    tick(ms: number) { now += ms; },
    async settle() { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); },
    async wake() {
      for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); }
      await this.settle();
    },
  };
}
const ok = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
const refused = () => ({ ok: false, status: 409, json: async () => ({ error: "no step waiting for an answer has that id", pick: false }) });
const query = (url: string) => new URLSearchParams(url.split("?")[1]);

test("the phone's tap is an operation that carries via and step on every try, and is kept with them across a reload", async () => {
  const p = phone();
  tapped(p.ctx, "1", "toolu_9", "allow", "Allow it");
  await p.settle();
  const [op] = p.ops();
  assert.deepEqual([op.kind, op.box, op.text, op.via, op.step], ["send", "1", "Allow it", "allow", "toolu_9"]);
  assert.equal(op.advance, false, "the card does not move on to the next");
  assert.deepEqual(p.calls.filter(c => c[0] === "hold").map(c => c[1]), ["1"]);
  assert.equal(p.sent.length, 1);
  assert.equal(query(p.sent[0].url).get("via"), "allow");
  assert.equal(query(p.sent[0].url).get("step"), "toolu_9");
  assert.equal(query(p.sent[0].url).get("op"), op.id);
  assert.equal(p.sent[0].url.split("?")[0], "/send");
  assert.equal(p.sent[0].body, "Allow it");
  assert.deepEqual(plain(p.drawn.at(-1)).map((r: any) => [r.text, r.op]), [["Allow it", op.id]], "the reader's bubble stands at once");
  assert.equal(picks(p.ctx).size, 1);
  // the board out of reach: the same words go again, under the same id, with the same via and step
  p.tick(2 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 2);
  assert.equal(p.sent[1].url, p.sent[0].url);
  assert.equal(p.sent[1].body, "Allow it");
  // kept on the phone with via and step
  assert.deepEqual(p.stored().map(o => [o.via, o.step]), [["allow", "toolu_9"]]);
  // a reload: the operation is read back, goes out again by the same route, and its buttons stand pressed
  const q = phone(p.stored());
  q.ctx.loadOps();
  assert.equal(picks(q.ctx).get("1\ntoolu_9"), "allow");
  q.answerWith(ok);
  q.ctx.wakeOps();
  await q.settle();
  assert.equal(q.sent.length, 1);
  assert.equal(q.sent[0].url, `/send?box=1&op=${op.id}&via=allow&step=toolu_9`);
  assert.deepEqual(q.landed, [op.id]);
});

test("the phone's other button, in the Mac's narrow window, says where it came from as every send does", async () => {
  const p = phone([], true);
  p.answerWith(ok);
  tapped(p.ctx, "1", "t2", "another", "Ask for another way");
  await p.settle();
  const url = p.sent[0].url, op = query(url).get("op");
  assert.equal(url, `/send?box=1&op=${op}&via=another&step=t2&device=mac-narrow`);
  assert.equal(p.sent[0].body, "Ask for another way");
});

test("a dictated send and a plain one are as they were, and a failed tap kept across a reload does not press the buttons", async () => {
  const p = phone();
  p.answerWith(ok);
  p.ctx.mintOp("send", { box: "1", text: "spoken", via: "dictation" });
  p.ctx.mintOp("send", { box: "1", text: "typed" });
  p.ctx.runOps("send:1");
  await p.settle();
  assert.deepEqual(p.sent.map(s => s.url.replace(/op=[^&]+/, "op=X")), ["/send?box=1&op=X&via=dictation", "/send?box=1&op=X"]);
  const q = phone([{ id: "kept-1", kind: "send", box: "1", text: "Allow it", via: "allow", step: "t3", ts: 1_800_000_000_000,
                     tries: 1, waiting: false, asked: 0, state: "failed", by: "board", refused: true }]);
  q.ctx.loadOps();
  assert.equal(picks(q.ctx).size, 0, "the board turned it down: not pressed");
});

test("the board's refusal of a tap, and the cross on it, give the buttons back; a send of words gives its words back", async () => {
  const p = phone();
  p.answerWith(refused);
  tapped(p.ctx, "1", "t4", "allow", "Allow it");
  assert.equal(picks(p.ctx).size, 1, "pressed from the tap");
  await p.settle();
  const [op] = p.ops();
  assert.equal(op.state, "failed");
  assert.equal(op.refused, true);
  assert.equal(picks(p.ctx).size, 0, "the step is not waiting: the buttons are live again");
  // the cross takes the bubble away and gives no words to the typing row
  p.ctx.takeBack(op);
  assert.equal(p.ops().length, 0);
  assert.equal(p.ctx.els[1].ta.value, "typing");
  // a tap not yet through is taken back from the unsure state the same way
  const q = phone();
  tapped(q.ctx, "1", "t5", "another", "Ask for another way");
  await q.settle();
  assert.equal(picks(q.ctx).size, 1);
  q.ctx.takeBack(q.ops()[0]);
  assert.equal(picks(q.ctx).size, 0);
  assert.equal(q.ctx.els[1].ta.value, "typing");
  // words
  const w = phone();
  w.ctx.mintOp("send", { box: "1", text: "my words" });
  w.ctx.takeBack(w.ops()[0]);
  assert.equal(w.ctx.els[1].ta.value, "typing\n\nmy words");
});

test("fifty unconfirmed messages hold a tap too: nothing is sent, the buttons stay live and the card says why", () => {
  const kept = Array.from({ length: 50 }, (_, i) => ({ id: "k" + i, kind: "send", box: "1", text: "x", ts: 1_800_000_000_000,
    tries: 0, waiting: false, asked: 0, state: "pending" }));
  const p = phone(kept);
  p.ctx.loadOps();
  p.ctx.phonePick("1", "t6", "allow", "Allow it");   // no pick was marked here; phonePick lets go of one
  vm.runInContext("stepPickSet", p.ctx)("1", "t6", "allow");
  p.ctx.phonePick("1", "t6", "allow", "Allow it");
  assert.equal(p.ops().length, 50);
  assert.equal(picks(p.ctx).size, 0, "the tap could not be kept: the buttons are live");
  assert.match(p.ctx.els[1].meta.textContent, /^send held/);
});

// ---- the sheet (card-tokens.css) -----------------------------------------------------------------------
function rule(selector: string): Record<string, string> | null {
  const outside = SHEET.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  for (const [, sel, body] of outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (sel.trim().split(/\s*,\s*/).includes(selector)) {
      return Object.fromEntries(body.split(";").map(d => d.split(/:(.*)/s)).filter(d => d[1] !== undefined).map(([k, v]) => [k.trim(), v.trim()]));
    }
  }
  return null;
}
// the block's rules end where the new-project veil's (.pv) begin: the sheet carries other rules after them
const addedFrom = SHEET.indexOf(".blk .mk.stop");
const added = SHEET.slice(addedFrom, SHEET.indexOf("\n.pv{", addedFrom));

test("the box and the buttons have the saved settings: radius 12, padding 14, a white box with a hairline, two buttons side by side or stacked", () => {
  const blk = rule(".blk")!;
  assert.equal(blk["--ab-rad"], "calc(12 * var(--u))");
  assert.equal(blk["--ab-pad"], "calc(14 * var(--u))");
  const ans = rule(".blk .ans")!;
  assert.equal(ans.padding, "var(--ab-pad)");
  assert.equal(ans["border-radius"], "var(--ab-rad)");
  assert.equal(ans.background, "#fff");
  assert.match(ans.border, /^var\(--edge\) solid var\(--line\)$/);
  assert.equal(ans["margin-top"], "calc(12 * var(--u))");
  assert.match(ans["box-shadow"], /0 1px 2px rgba\(60,45,20,\.06\)/);
  const bar = rule(".blk .abar")!;
  assert.equal(bar.display, "grid");
  assert.match(bar["grid-template-columns"], /repeat\(auto-fit, minmax\(min\(130px, 100%\), 1fr\)\)/, "side by side when they fit, stacked when not");
  const btn = rule(".blk .abtn")!;
  assert.equal(btn["min-height"], "44px", "a real touch target");
  assert.match(btn.font, /^600 \.95em\/1\.2/);
  assert.equal(rule(".blk .abtn.main")!.background, "var(--ink)", "Allow it is ink-filled");
  assert.equal(rule(".blk .abtn.main")!.color, "#fff");
  assert.match(rule('.blk .abtn[aria-pressed="true"]')!["box-shadow"], /0 0 0 2px #fff, 0 0 0 3\.5px var\(--ink\)/, "the pressed one has a ring");
  assert.equal(rule(".blk .ax")!.font, "400 1em/1.45 var(--inter)");
});

test("a box with the explanation alone (a history page) has the same space under it as above it", () => {
  assert.equal(rule(".blk .ax")!.margin, "0 0 calc(12 * var(--u))", "above the buttons, the explanation keeps its gap");
  assert.equal(rule(".blk .ax:last-child")!["margin-bottom"], "0", "with no buttons under it, only the box's padding is under it");
});

test("red is on the blocked step only: its mark and its word; the chevron and the other rows stay as they were", () => {
  assert.equal(rule(".blk .mk.stop")!.color, "var(--must)");
  assert.equal(rule(".blk .mk.stop circle")!.fill, "var(--must)");
  assert.equal(rule(".blk .mk.stop path")!.stroke, "#fff");
  assert.equal(rule(".blk .kr .st.stopped")!.color, "var(--must)");
  assert.equal(rule(".blk .kr .st")!.color, "var(--sub)");
  assert.equal(rule(".blk .kr .st")!.flex, "none");
  assert.equal(rule(".blk .ab[data-faint]")!.opacity, "var(--ab-fo)", "faint is for the Carried-on line, which the drawing alone sets");
});

test("a button that is off is not tappable, the pressed one keeps its ink and the other fades", () => {
  assert.equal(rule(".blk .abtn:disabled")!.cursor, "default");
  assert.equal(rule('.blk .abtn:disabled:not([aria-pressed="true"])')!.opacity, ".45");
});

test("nothing added here is purple, and every rule stays inside the block", () => {
  assert.ok(!/#432BFF/i.test(added));
  for (const [, sel] of added.matchAll(/([^{}@]+)\{/g)) {
    for (const one of sel.split(",").map(s => s.trim())) assert.ok(/^\.blk/.test(one), "a rule outside the block: " + one);
  }
});

test("both pages wire the buttons to their own send, and the phone's retry names the button", () => {
  assert.match(BOARD, /async function deskPick\(/);
  assert.match(PHONE, /function phonePick\(/);
  assert.match(PHONE, /Object\.assign\(stepAnswerPage, \{ send: phonePick \}\);/);
  assert.match(PHONE, /\(stepPick\(op\) \? "&via=" \+ op\.via \+ "&step=" \+ encodeURIComponent\(op\.step\) : ""\)/);
  assert.match(LOGIC, /const stepAnswerPage = \{ send\(\)\{\} \};/);
});
