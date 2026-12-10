// The white screen for a board that says nothing at all, and the count under
// its words. A page open that has had no answer within 8 seconds gets the
// screen from the phone's worker (Tailscale off, the Mac's Wi-Fi off, the Mac
// asleep), and an answer that has started is never cut. The screen says "Your
// board isn't answering", and under it "Trying again in 3 seconds", 2, then 1;
// just before zero the count fades out and the card spinner fades in to the left
// of "Trying again" while the try runs; a failed try counts again and an answered
// one opens the app. A phone with no connection says "Your phone is offline" and
// "Waiting for a connection ..." instead, with no count, and the board's words come
// back with the connection; a page the board turned away says so, and a page whose
// script threw says it did not start (downWords). The T of "Trying" stands under
// the Y of "Your": one box, no indent, the face and the spinner hung outside the
// text. Both copies of the screen are held to this: the worker's own (m-sw.js)
// and m.html's. Everything runs in node:vm on a fake clock against fake pages; no
// browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const WORDS = "Your board isn't answering";
const read: (name: string) => Promise<string> = name => readFile(path.join(ROOT, name), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

// ---- a clock the test moves by hand ------------------------------------------------------

function fakeClock(start = 1_000_000): PhoneServerDownRetryClock {
  let now = start, seq = 0;
  const timers = new Map<number, PhoneServerDownRetryTimer>();
  const armed: number[] = [];
  const clock: PhoneServerDownRetryClock = {
    get now() { return now; },
    armed,
    pending: () => timers.size,
    setTimeout(fn, ms = 0, ...args) {
      const id = ++seq;
      armed.push(ms);
      timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args, seq: id });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    // run every timer due by then, in order, letting promises settle between them
    async advance(ms) {
      const until = now + ms;
      for (;;) {
        await flush();
        let next = null;
        for (const [id, timer] of timers) {
          if (timer.at > until) continue;
          if (!next || timer.at < next.timer.at || (timer.at === next.timer.at && timer.seq < next.timer.seq)) next = { id, timer };
        }
        if (!next) break;
        timers.delete(next.id);
        now = next.timer.at;
        next.timer.fn(...next.timer.args);
      }
      now = until;
      await flush();
    },
  };
  clock.Date = class extends Date { static override now() { return now; } };
  return clock;
}

const timerGlobals: (clock: PhoneServerDownRetryClock) => PhoneServerDownRetryTimerGlobals = clock => ({
  setTimeout: (...args) => clock.setTimeout(...args),
  clearTimeout: id => clock.clearTimeout(id),
  Date: clock.Date,
});

// ---- the two copies ------------------------------------------------------------------------

async function loadWorker(clock: PhoneServerDownRetryClock, fetchImpl: PhoneServerDownWorkerFetch): Promise<PhoneServerDownRetryWorker> {
  const handlers: PhoneServerDownWorkerHandlers = {};
  const context = {
    URL, AbortSignal, AbortController, Promise, Response, Headers, ...timerGlobals(clock),
    fetch: fetchImpl,
    caches: { keys: async () => [], open: async () => ({ addAll: async () => {} }), match: async () => undefined },
    self: {
      location: { origin: "https://board.test" },
      addEventListener: (type: string, fn: PhoneServerDownWorkerHandler) => { handlers[type] = fn; },
      skipWaiting() {}, registration: {}, clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(await read("m-sw.js"), context, { filename: "m-sw.js" });
  return { handlers, context };
}

// the worker's answer to a page open, with whether and when it has settled
function openApp(handlers: PhoneServerDownWorkerHandlers, clock: PhoneServerDownRetryClock, url = "https://board.test/m?box=1.1") {
  let answered: Promise<Response> | undefined;
  handlers.fetch({ request: { url, mode: "navigate", method: "GET" }, respondWith: promise => { answered = promise; } });
  assert.ok(answered, "the worker left the page open alone");
  const seen: PhoneServerDownRetrySeen = { settled: false, at: null, value: undefined };
  answered.then(value => { seen.settled = true; seen.at = clock.now; seen.value = value; });
  return seen;
}

// the text of one top-level function, from its first line to the brace that closes it
function functionText(source: string, head: string, file: string) {
  const start = source.indexOf(head);
  assert.notEqual(start, -1, `${file} has no ${head}`);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `${file}: ${head} does not end`);
  return source.slice(start, end + 2);
}

async function downPageText() {
  const clock = fakeClock();
  const { handlers } = await loadWorker(clock, async () => { throw new TypeError("Failed to fetch"); });
  const seen = openApp(handlers, clock);
  // a request that is lost is asked again (askOpen) and the screen comes when the tries are used, about 3.3 seconds on
  await clock.advance(7000);
  assert.equal(seen.settled, true);
  return seen.value!.text();
}

// each copy of the count, made on the clock given
const COPIES: PhoneServerDownRetryCopy[] = [
  ["m-sw.js", async clock => (await loadWorker(clock, async () => { throw new TypeError("no"); })).context.downRetry],
  ["m.html", async clock => vm.runInNewContext(
    functionText(await read("m.html"), "function downRetry(line, ask){", "m.html") + "\n;downRetry",
    { ...timerGlobals(clock), Promise }, { filename: "m.html downRetry" })],
];

// the count's line: its class list and its "in N seconds" words
function fakeLine(words = " in 3 seconds"): PhoneServerDownRetryLine {
  const classes = new Set<string>();
  const inWords = { textContent: words };
  return {
    classes, inWords,
    classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
    querySelector: selector => (selector === ".in" ? inWords : null),
  };
}

// the white screen's two lines and class list as downWords sets them: the text after the face
// and the text before the count
function fakeScreen(): PhoneDownScreenFake {
  const first = { textContent: "Your board isn't answering" }, second = { textContent: "Trying again" };
  const classes = new Set<string>();
  return {
    classes,
    said: () => [first.textContent, second.textContent],
    querySelector: selector => (selector === "p" ? { lastChild: first }
      : selector === ".retry" ? { childNodes: [{ textContent: "" }, second, { textContent: " in 3 seconds" }] } : null),
    classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); return !!on; } },
  };
}

// ---- the 8 second limit on the page open's first answer ------------------------------------

test("a page open with no answer at all for 8 seconds gets the server-down screen", async () => {
  const clock = fakeClock();
  const asked: PhoneServerDownWorkerRequest[] = [];
  const { handlers } = await loadWorker(clock, request => { asked.push(request); return new Promise(() => {}); });
  const seen = openApp(handlers, clock);
  const began = clock.now;
  await clock.advance(7999);
  assert.equal(seen.settled, false, "the screen came before 8 seconds of silence");
  await clock.advance(1);
  assert.equal(seen.settled, true, "the page open is still waiting on a Mac that never answered");
  assert.equal(seen.at! - began, 8000);
  assert.equal(seen.value!.status, 503);
  assert.equal(seen.value!.headers.get("cache-control"), "no-store");
  const page = await seen.value!.text();
  assert.ok(page.includes('<div id="serverdown"') && page.includes(WORDS), "the answer is not the server-down screen");
  assert.ok(page.includes("Trying again"), "the screen has no count under its words");
  assert.equal(page, await downPageText(), "the screen for silence is not the one for a failed request");
  assert.equal(asked.length, 1, "the page open was asked of the Mac more than once");
  assert.equal(asked[0].mode, "navigate", "the navigation was not passed on as it came");
});

test("an answer that starts before 8 seconds is never cut, however slowly the rest comes", async () => {
  for (const at of [50, 3000, 7999]) {
    const clock = fakeClock();
    let bodyRead = 0;
    const real = { status: 200, ok: true, text: async () => { bodyRead++; return ""; } };
    const { handlers } = await loadWorker(clock, () => new Promise(resolve => clock.setTimeout(resolve, at, real)));
    const seen = openApp(handlers, clock);
    const began = clock.now;
    assert.ok(clock.armed.includes(8000), "no 8 second limit is armed while the answer has not started");
    await clock.advance(at);
    assert.equal(seen.settled, true, `an answer at ${at} ms was held back`);
    assert.equal(seen.at! - began, at, "a working start was made to wait longer than its answer");
    assert.equal(seen.value, real, `an answer at ${at} ms did not reach the page as it came`);
    assert.equal(clock.pending(), 0, "the limit was left running after the answer started");
    await clock.advance(120000);
    assert.equal(bodyRead, 0, "the worker read the page's body instead of handing it on");
  }
  // the old rules stand inside the limit: a failure is the screen at once, a proxy's 502 is the screen
  const clock = fakeClock();
  const { handlers } = await loadWorker(clock, () => new Promise((_, reject) => clock.setTimeout(reject, 300, new TypeError("refused"))));
  const failed = openApp(handlers, clock);
  await clock.advance(300);
  assert.equal(failed.settled, false, "one lost request was given the screen");
  await clock.advance(4000);
  assert.equal(failed.settled, true, "a request lost on every try was not given the screen");
  assert.equal(failed.value!.status, 503);
  const gateway = fakeClock();
  const behind = await loadWorker(gateway, () => new Promise(resolve => gateway.setTimeout(resolve, 7000, { status: 502, ok: false })));
  const proxied = openApp(behind.handlers, gateway);
  await gateway.advance(7000);
  assert.equal(proxied.value!.status, 503, "a 502 inside the limit is not the screen");
});

// ---- the count -----------------------------------------------------------------------------

test("the two copies of the count are the same text, and the worker's screen runs it", async () => {
  const worker = functionText(await read("m-sw.js"), "function downRetry(line, ask){", "m-sw.js");
  const page = functionText(await read("m.html"), "function downRetry(line, ask){", "m.html");
  assert.equal(page, worker, "m.html's count differs from the worker's");
  assert.ok((await downPageText()).includes(worker), "the worker's screen does not carry the count");
});

test("the count runs 3, 2, 1 a second apart, fades just before zero, and tries at zero", async () => {
  for (const [name, load] of COPIES) {
    const clock = fakeClock();
    const downRetry = await load(clock);
    const line = fakeLine("");
    const asks: PhoneServerDownRetryAsk[] = [];
    const retry = downRetry(line, () => new Promise(resolve => asks.push({ at: clock.now, resolve })));
    const t0 = clock.now;
    const state = () => [clock.now - t0, line.inWords.textContent, line.classes.has("trying"), asks.length];
    retry.start();
    const timeline = [state()];
    for (const step of [999, 1, 999, 1, 739, 1, 259, 1]) { await clock.advance(step); timeline.push(state()); }
    assert.deepEqual(timeline, [
      [0, " in 3 seconds", false, 0],
      [999, " in 3 seconds", false, 0],
      [1000, " in 2 seconds", false, 0],
      [1999, " in 2 seconds", false, 0],
      [2000, " in 1 second", false, 0],
      [2739, " in 1 second", false, 0],
      [2740, " in 1 second", true, 0],    // the fade starts 260 ms before zero
      [2999, " in 1 second", true, 0],
      [3000, " in 1 second", true, 1],    // and the try at zero
    ], `${name}: the count's words and times`);
    assert.equal(asks[0].at - t0, 3000);

    // refused at once: the spinner is seen for a whole turn, then the count again
    asks[0].resolve(false);
    await clock.advance(799);
    assert.deepEqual(state().slice(2), [true, 1], `${name}: the count came back before the spinner had turned once`);
    await clock.advance(1);
    assert.deepEqual(state(), [3800, " in 3 seconds", false, 1], `${name}: a failed try did not start the count again`);
    await clock.advance(2740);
    assert.deepEqual(state(), [6540, " in 1 second", true, 1]);
    await clock.advance(260);
    assert.deepEqual(state(), [6800, " in 1 second", true, 2]);

    // a try left unanswered for 5 seconds: the count starts again the moment it fails
    await clock.advance(5000);
    asks[1].resolve(false);
    await clock.advance(0);
    assert.deepEqual(state(), [11800, " in 3 seconds", false, 2], `${name}: a slow failure held the count back`);

    // answered: the spinner stays, nothing more is tried
    await clock.advance(3000);
    assert.equal(asks.length, 3);
    asks[2].resolve(true);
    await clock.advance(60000);
    assert.deepEqual(state().slice(1), [" in 1 second", true, 3], `${name}: an answered try was followed by another`);
  }
});

test("now() tries at once, a stopped count stays stopped, and a stale try cannot restart one", async () => {
  for (const [name, load] of COPIES) {
    const clock = fakeClock();
    const downRetry = await load(clock);
    const line = fakeLine();
    const asks: PhoneServerDownRetryAsk[] = [];
    const retry = downRetry(line, () => new Promise(resolve => asks.push({ at: clock.now, resolve })));
    const t0 = clock.now;
    retry.now();
    assert.equal(asks.length, 0, `${name}: a count that was never started tried`);
    retry.start();
    await clock.advance(1500);
    retry.now();
    assert.equal(asks.length, 1, `${name}: now() did not try at once`);
    assert.equal(asks[0].at - t0, 1500);
    assert.equal(line.classes.has("trying"), true, `${name}: the spinner is not shown while trying`);
    retry.now();
    assert.equal(asks.length, 1, `${name}: now() made a second try while one was under way`);
    await clock.advance(5000);
    assert.equal(asks.length, 1, `${name}: the count went on during a try`);

    // stopped during a try: its failure starts nothing
    retry.stop();
    assert.equal(line.classes.has("trying"), false);
    asks[0].resolve(false);
    await clock.advance(20000);
    assert.equal(asks.length, 1, `${name}: a stopped count tried again`);
    assert.equal(clock.pending(), 0, `${name}: a stopped count left a timer`);

    // started again while an older try is still out: that try's end leaves the new count alone
    retry.start();
    await clock.advance(3000);
    assert.equal(asks.length, 2);
    retry.stop();
    retry.start();
    const restarted = clock.now;
    await clock.advance(100);
    asks[1].resolve(false);
    await clock.advance(900);
    assert.equal(line.inWords.textContent, " in 2 seconds", `${name}: a stale try reset the new count`);
    await clock.advance(2000);
    assert.equal(asks.length, 3);
    assert.equal(asks[2].at - restarted, 3000, `${name}: the new count did not try at its own zero`);
  }
});

// ---- the screen's rules and markup -----------------------------------------------------------

// the rules of the screen as one list: selector, the at-rule it sits in, its declarations
function rulesOf(css: string) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: PhoneServerDownRetryRule[] = [];
  let at = 0;
  const walk: (within: string | null) => void = within => {
    while (at < text.length) {
      const open = text.indexOf("{", at), close = text.indexOf("}", at);
      if (close !== -1 && (open === -1 || close < open)) { at = close + 1; return; }
      if (open === -1) { at = text.length; return; }
      const selector = text.slice(at, open).trim();
      at = open + 1;
      if (selector.startsWith("@")) { walk(selector); continue; }
      const end = text.indexOf("}", at);
      const decls = new Map<string, string>();
      for (const part of text.slice(at, end).split(";")) {
        const colon = part.indexOf(":");
        if (colon > 0) decls.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
      }
      at = end + 1;
      rules.push({ selector, within, decls });
    }
  };
  walk(null);
  return rules;
}

async function screens() {
  const html = await read("m.html");
  const page = await downPageText();
  const pick = (source: string, pattern: RegExp, what: string) => { const found = source.match(pattern); assert.ok(found, `no ${what}`); return found[0]; };
  const RULES = / {2}#serverdown\{[\s\S]*?#serverdown \.in, #serverdown \.spin\{transition:none\}\n {2}\}\n/;
  const MARKUP = /<div id="serverdown"[\s\S]*?<\/div><\/div>/;
  return [
    ["m.html", pick(html, RULES, "m.html screen rules"), pick(html, MARKUP, "m.html screen markup")],
    ["m-sw.js", pick(page, RULES, "worker screen rules"), pick(page, MARKUP, "worker screen markup")],
  ];
}

test("the T of Trying and the Y of Your share one left edge: one box, no indent, marks outside the text", async () => {
  for (const [name, css, markup] of await screens()) {
    // markup: the words and the count are the two lines of one box, each line's
    // own words its first text, nothing but an out-of-line mark before them
    const lines = markup.match(/^<div id="serverdown" role="alert"><div class="say">(<p>[\s\S]*?<\/p>)(<p class="retry"[\s\S]*?<\/p>)<\/div><\/div>$/);
    assert.ok(lines, `${name}: the words and the count are not two lines of one box`);
    assert.match(lines[1], /^<p><svg [^>]*>[\s\S]*<\/svg>Your board isn't answering<\/p>$/, `${name}: the Y is not the first letter of its line`);
    assert.match(lines[2], /^<p class="retry" aria-live="off"><span class="spin" aria-hidden="true"><\/span>Trying again<span class="in"> in 3 seconds<\/span><\/p>$/,
      `${name}: the T is not the first letter of its line`);

    const rules = rulesOf(css);
    const rule = (selector: string, within: string | null = null) => {
      const found = rules.find(r => r.selector === selector && r.within === within);
      assert.ok(found, `${name}: no rule for ${selector}`);
      return found.decls;
    };
    const box = rule("#serverdown .say"), line = rule("#serverdown p"), count = rule("#serverdown .retry");
    const marks = rule("#serverdown svg, #serverdown .spin");
    assert.equal(box.get("text-align"), "left", `${name}: the lines do not start at the box's left edge`);
    assert.equal(line.get("margin"), "0");
    for (const [what, decls] of [["the box", box], ["a line", line], ["the count", count]] as const) {
      for (const property of ["text-indent", "padding", "padding-left", "padding-inline-start", "margin-left", "margin-inline-start", "left", "right", "inset", "transform"]) {
        if (what === "the box" && property === "padding-left") continue;   // the margin the marks hang in
        assert.equal(decls.has(property), false, `${name}: ${what} sets ${property}, which moves its first letter`);
      }
    }
    // the count is a line of no height where it stands, under the words, drawn past that edge: no
    // offset of its own, so its left edge is the box's content edge, the words' edge. it is in the
    // flow, so the box is as wide as the wider of the two lines and the pair stand in the middle
    // of the screen, and no taller than one line, so the words stay at its middle
    assert.equal(count.get("height"), "0", `${name}: the count has a height`);
    assert.equal(count.get("overflow"), "visible", `${name}: the count's words are cut at its edge`);
    assert.notEqual(count.get("position"), "absolute", `${name}: the count is out of the flow, so a longer second line stands past the middle`);
    for (const property of ["top", "bottom", "margin", "margin-top"]) assert.equal(count.has(property), false, `${name}: the count sets ${property}`);
    // the face and the spinner hang to the left of the text's edge, out of the lines
    assert.equal(marks.get("position"), "absolute", `${name}: a mark sits in the line and pushes its words`);
    assert.equal(marks.get("right"), "100%", `${name}: a mark is not to the left of its line`);
    assert.equal(marks.get("width"), "1em");
    assert.equal(marks.get("margin-right"), ".4em");
    // the box's margin is the mark and its gap, so the words stand where they always stood
    assert.equal(box.get("padding-left"), "1.4em");
    assert.equal(rules.some(r => r.decls.has("text-indent")), false, `${name}: something in the screen is indented`);
  }
});

test("just before zero the count fades and the card spinner fades in, held still for reduced motion", async () => {
  const worker = functionText(await read("m-sw.js"), "function downRetry(line, ask){", "m-sw.js");
  const fade = Number(worker.match(/FADE_MS = (\d+)/)![1]);
  const turn = Number(worker.match(/TURN_MS = (\d+)/)![1]);
  const gap = Number(worker.match(/GAP_S = (\d+)/)![1]);
  const logic = await read("card-logic.js");
  const firstFrame = JSON.parse(logic.match(/const SPIN_FRAMES = (\[[^\]]*\])/)![1])[0];
  const home = await read("home-widgets.css");
  for (const [name, css, markup] of await screens()) {
    const rules = rulesOf(css);
    const rule = (selector: string, within: string | null = null) => {
      const found = rules.find(r => r.selector === selector && r.within === within);
      assert.ok(found, `${name}: no rule for ${selector} ${within || ""}`);
      return found.decls;
    };
    assert.equal(rule("#serverdown .spin").get("opacity"), "0", `${name}: the spinner shows while counting`);
    assert.match(rule("#serverdown").get("font")!, /var\(--mono\)$/, `${name}: the screen's words are not in the board's mono`);
    assert.equal(rule("#serverdown .trying .spin").get("opacity"), "1", `${name}: the spinner does not come in`);
    assert.equal(rule("#serverdown .trying .in").get("opacity"), "0", `${name}: "in N seconds" does not fade out`);
    const transition = rule("#serverdown .in, #serverdown .spin").get("transition");
    assert.equal(transition, "opacity .26s cubic-bezier(.42,.06,.38,1)", `${name}: not the card spinner's fade`);
    assert.equal(Math.round(parseFloat(transition.split(" ")[1]) * 1000), fade, `${name}: the fade is not the count's FADE_MS`);
    // the board's spinner: its first frame, in the mono face, turning in four steps
    const glyph = rule("#serverdown .spin::before");
    assert.equal(glyph.get("content"), JSON.stringify(firstFrame), `${name}: the mark is not the card spinner's`);
    assert.match(glyph.get("font")!, /^600 1em\/1em var\(--mono\)$/);
    assert.equal(glyph.get("animation"), "downturn .8s steps(1) infinite");
    assert.equal(Math.round(parseFloat(glyph.get("animation")!.split(" ")[1]) * 1000), turn, `${name}: a whole turn is not TURN_MS`);
    // one spinner on every waiting screen: the card spinner's four frames in turn (SPIN_FRAMES), as the
    // restart cover and the update panel draw them, and no bar turned on its side by a rotation
    const frames: string[] = JSON.parse(logic.match(/const SPIN_FRAMES = (\[[^\]]*\])/)![1]);
    frames.forEach((frame, n) => assert.equal(rule(`${n * 25}%`, "@keyframes downturn").get("content"), JSON.stringify(frame), `${name}: frame ${n} is not the card spinner's`));
    assert.equal(rules.some(r => r.within === "@keyframes downturn" && r.decls.has("transform")), false, `${name}: the mark is turned, not drawn in frames`);
    assert.match(home, /\.tk-refresh\.on::before\{animation:pv-spin \.8s steps\(1\) infinite\}/, "Home's marker does not step the card spinner's frames");
    assert.equal(/tk-refresh-turn/.test(home), false, "Home's marker is turned by a rotation");
    // reduced motion: a still mark, and the words simply change
    const calm = "@media (prefers-reduced-motion: reduce)";
    assert.equal(rule("#serverdown .spin::before", calm).get("animation"), "none", `${name}: the spinner turns for reduced motion`);
    assert.equal(rule("#serverdown .in, #serverdown .spin", calm).get("transition"), "none");
    // no purple and no accent: the screen's only colours are its white and the ink
    assert.equal(/accent|purple/i.test(css), false, `${name}: the screen names an accent`);
    assert.deepEqual([...new Set(css.match(/#[0-9A-Fa-f]{3,8}\b/g))], ["#FFFFFF"], `${name}: a colour other than white`);
    // the words the screen first shows are the count's own first words, for its gap
    const line = fakeLine("");
    const clock = fakeClock();
    (await COPIES[0][1](clock))(line, async () => false).start();
    assert.equal(markup.match(/<span class="in">([^<]*)<\/span>/)![1], line.inWords.textContent);
    assert.equal(line.inWords.textContent, ` in ${gap} seconds`);
  }
});

// ---- recovery --------------------------------------------------------------------------------

// the worker's screen with its own script running, on the clock given
async function runDownPage(clock: PhoneServerDownRetryClock, fetchImpl: PhoneServerDownRetryPageFetch,
                           navigatorState: { onLine?: boolean; standalone?: boolean } = {}, hostname = "board.tail1234.ts.net") {
  const script = (await downPageText()).match(/<script>([\s\S]*?)<\/script>/)![1];
  const line = fakeLine();
  const screen = fakeScreen();
  const nav = { standalone: false, onLine: true, ...navigatorState };
  const on: PhoneServerDownRetryListeners = {}, onDocument: PhoneServerDownRetryListeners = {};
  // every listener the screen adds to an event runs when it fires, as in a browser
  const added: Record<string, ((event?: unknown) => void)[]> = {};
  const properties: [string, string][] = [];
  const page = { reloads: 0, line, screen, nav, on, onDocument, properties };
  const context: PhoneServerDownRetryPageContext = {
    ...timerGlobals(clock), Promise, AbortController, DOMException, URLSearchParams,
    navigator: nav, screen: { height: 812 },
    location: { href: "https://board.test/m?box=1.1", search: "", hostname, reload: () => { page.reloads++; } },
    fetch: fetchImpl,
    document: {
      hidden: false,
      documentElement: { style: { setProperty(name: string, value: string) { properties.push([name, value]); } } },
      head: { appendChild() {} },
      createElement: () => ({ addEventListener() {} }),
      querySelector: selector => (selector === "#serverdown .retry" ? line : null),
      getElementById: id => (id === "serverdown" ? screen : null),
      addEventListener: (type: string, fn: (event?: unknown) => void) => { onDocument[type] = fn; },
    },
    addEventListener: (type: string, fn: (event?: unknown) => void) => {
      (added[type] ||= []).push(fn);
      on[type] = event => { for (const each of added[type]) each(event); };
    },
  };
  vm.runInNewContext(script, context, { filename: "down screen" });
  return page;
}

test("the worker's screen tries the app page itself and reloads into the app only when it comes back", async () => {
  const clock = fakeClock();
  const tries: PhoneServerDownRetryTry[] = [];
  const page = await runDownPage(clock, (url, init) => new Promise((resolve, reject) => {
    tries.push({ url, init, at: clock.now, resolve, reject });
    init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  }));
  assert.equal(page.line.inWords.textContent, " in 3 seconds");
  await clock.advance(2999);
  assert.equal(tries.length, 0, "the screen tried before its count reached zero");
  await clock.advance(1);
  assert.equal(tries.length, 1);
  assert.equal(tries[0].url, "https://board.test/m?box=1.1", "the try is not the page the reload would open");
  assert.equal(tries[0].init.cache, "no-store");

  // the Mac refuses, then answers through a proxy with 502, then with a broken page: never a reload
  tries[0].reject(new TypeError("Failed to fetch"));
  await clock.advance(800);
  assert.equal(page.line.inWords.textContent, " in 3 seconds");
  assert.equal(page.line.classes.has("trying"), false);
  for (const status of [502, 503, 504, 500, 404]) {
    await clock.advance(3000);
    const now = tries.at(-1);
    now!.resolve({ ok: false, status });
    await clock.advance(800);
    assert.equal(page.reloads, 0, `a ${status} reloaded the screen into a broken page`);
  }
  // the Mac says nothing: the try is given the same 8 seconds and then let go
  await clock.advance(3000);
  const silent = tries.at(-1);
  await clock.advance(7999);
  assert.equal(silent!.init.signal.aborted, false, "the try was let go before 8 seconds");
  await clock.advance(1);
  assert.equal(silent!.init.signal.aborted, true, "a try the Mac never answers was waited on for ever");
  await clock.advance(0);
  assert.equal(page.line.inWords.textContent, " in 3 seconds", "the count did not start again after a silent try");
  assert.equal(page.reloads, 0);

  // the phone comes back on screen, or online: a try at once
  const before = tries.length;
  await clock.advance(1000);
  page.onDocument.visibilitychange();
  assert.equal(tries.length, before + 1, "coming back on screen did not try at once");
  tries.at(-1)!.reject(new TypeError("Failed to fetch"));
  await clock.advance(1000);
  page.on.online();
  assert.equal(tries.length, before + 2, "coming back online did not try at once");

  // the Mac answers with the page: the screen reloads into the app, still saying Trying again
  tries.at(-1)!.resolve({ ok: true, status: 200 });
  await clock.advance(0);
  assert.equal(page.reloads, 1, "an answered try did not open the app");
  assert.equal(page.line.classes.has("trying"), true);
  assert.equal(tries.at(-1)!.init.signal.aborted, true, "the page's words were waited for instead of reloading");
  const after = tries.length;
  await clock.advance(60000);
  assert.equal(tries.length, after, "the screen went on trying after the app was opened");
});

test("the screen's words are one function in both copies, and say what each state knows", async () => {
  const mine = functionText(await read("m.html"), "function downWords(screen, mode){", "m.html");
  const theirs = functionText(await downPageText(), "function downWords(screen, mode){", "worker screen");
  assert.equal(mine, theirs, "the two copies of the screen's words differ");
  assert.equal(functionText(await read("m-sw.js"), "function downWords(screen, mode){", "m-sw.js"), mine);
  const words = vm.runInNewContext(mine + "\n;downWords", {}) as (screen: PhoneDownScreenFake, mode: string) => void;
  const cases: [string, string[], boolean][] = [
    ["board", ["Your board isn't answering", "Trying again"], false],
    ["page", ["This page didn't start", "Trying again"], false],
    ["phone", ["Your phone is offline", "Waiting for a connection\u00a0..."], true],
    ["signin", ["This phone needs to sign in again", "Close the app and open it again"], true],
    // a 403 on a reading is no refusal the board gives a reading (bridge_gate.py), so what refused it is not
    // said, no step is offered, and the screen goes on trying
    ["refused", ["This phone's request was refused", "Trying again"], false],
    ["anything else", ["Your board isn't answering", "Trying again"], false],
  ];
  for (const [mode, said, still] of cases) {
    const screen = fakeScreen();
    words(screen, mode);
    assert.deepEqual(screen.said(), said, mode);
    assert.equal(screen.classes.has("still"), still, `${mode}: the count and spinner`);
    // a line that waits with nothing moving beside it ends with a no-break space and three dots, which is the
    // offline line alone; one with a count or a spinner beside it ends with no dots, and none ends with a full stop
    assert.equal(said[1].endsWith("\u00a0..."), mode === "phone", `${mode}: the dots on "${said[1]}"`);
    for (const line of said) assert.doesNotMatch(line.replace(/\u00a0\.\.\.$/, ""), /\.$|…/, `${mode}: a full stop on "${line}"`);
  }
  // the same screen goes from one state to the next and back, leaving nothing of the last
  const screen = fakeScreen();
  words(screen, "phone");
  words(screen, "board");
  assert.deepEqual(screen.said(), ["Your board isn't answering", "Trying again"]);
  assert.equal(screen.classes.has("still"), false);
});

test("the worker's screen says the phone is offline while it has no connection, and the board's words come back with it", async () => {
  const clock = fakeClock();
  const page = await runDownPage(clock, () => new Promise(() => {}));
  assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"]);
  page.nav.onLine = false;
  page.on.offline();
  assert.deepEqual(page.screen.said(), ["Your phone is offline", "Waiting for a connection\u00a0..."]);
  assert.equal(page.screen.classes.has("still"), true);
  page.nav.onLine = true;
  page.on.online();
  assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"], "the board's words did not come back");
  assert.equal(page.screen.classes.has("still"), false);
  // a screen opened while the phone has no connection says so from its first moment
  const offline = fakeClock();
  const first = await runDownPage(offline, () => new Promise(() => {}), { onLine: false });
  assert.deepEqual(first.screen.said(), ["Your phone is offline", "Waiting for a connection\u00a0..."]);
});

test("the offline words are for a page that reaches the board over the network, never one on the Mac's own address", async () => {
  const mine = functionText(await read("m.html"), "function downOffline(){", "m.html");
  assert.equal(functionText(await downPageText(), "function downOffline(){", "worker screen"), mine, "the two copies differ");
  assert.equal(functionText(await read("m-sw.js"), "function downOffline(){", "m-sw.js"), mine);
  const check = (onLine: boolean, hostname: string) =>
    (vm.runInNewContext(mine + "\n;downOffline", { navigator: { onLine }, location: { hostname } }) as () => boolean)();
  for (const hostname of ["board.tail1234.ts.net", "192.168.1.20", "100.64.0.7", "localhost.example.com", "127.example.com"])
    assert.equal(check(false, hostname), true, `${hostname} reaches the board over the network`);
  for (const hostname of ["127.0.0.1", "127.1.2.3", "localhost", "[::1]"])
    assert.equal(check(false, hostname), false, `${hostname} reaches the board with no network, so Wi-Fi being off says nothing of it`);
  assert.equal(check(true, "board.tail1234.ts.net"), false, "an online phone was called offline");
  // the worker's own screen: a page on the Mac's own address keeps the board's words with no connection
  for (const hostname of ["127.0.0.1", "localhost"]) {
    const page = await runDownPage(fakeClock(), () => new Promise(() => {}), { onLine: false }, hostname);
    assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"], hostname);
    page.on.offline();
    assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"], `${hostname} after the offline event`);
    assert.equal(page.screen.classes.has("still"), false);
  }
});

test("the worker's screen runs as the installed app: the page's own screen.height is read, and the count tries and reloads", async () => {
  // an installed iPhone app (navigator.standalone) is measured by the screen. the screen's own element once had
  // the name screen, and the line reading screen.height then threw before anything ran
  const clock = fakeClock();
  const tries: PhoneServerDownRetryTry[] = [];
  const page = await runDownPage(clock, (url, init) => new Promise((resolve, reject) => {
    tries.push({ url, init, at: clock.now, resolve, reject });
  }), { standalone: true });
  assert.deepEqual(page.properties, [["--screen-h", "812px"]], "the installed app was not measured by the screen");
  assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"]);
  assert.equal(page.line.inWords.textContent, " in 3 seconds");
  await clock.advance(3000);
  assert.equal(tries.length, 1, "the installed app's screen never tried");
  assert.equal(tries[0].url, "https://board.test/m?box=1.1");
  tries[0].resolve({ ok: true, status: 200 });
  await clock.advance(0);
  assert.equal(page.reloads, 1, "the installed app's screen did not open the app when it answered");
  // and offline in the installed app: the same words, the same listeners
  const offline = await runDownPage(fakeClock(), () => new Promise(() => {}), { standalone: true, onLine: false });
  assert.deepEqual(offline.screen.said(), ["Your phone is offline", "Waiting for a connection\u00a0..."]);
});

// m.html's own: the link rules, the count and the reading schedule taken out of the page and run
async function runPageLink(clock: PhoneServerDownRetryClock) {
  const html = await read("m.html");
  const from = html.indexOf("let opening = true, openedAt = Date.now();");
  assert.notEqual(from, -1, "m.html has no opening rule");
  const to = html.indexOf("\n}\n", html.indexOf("function linkUp(asked){", from)) + 3;
  const source = [
    "let pollTimer = null, pollGap = 1200; const POLL_MS = 1200;",
    "const poll = () => __page.poll(); const wakeOps = () => {}; const cardsMoving = () => false;",
    // what the guard block at the top of the page makes: the white screen's cause and its words, the Mac's
    // narrow view (none here) and whether a board has been drawn
    "let downWhy = null; const macHost = null; const boardDrawn = () => __page.drawn;",
    // the hold behind the white screen (coverHold, card-logic.js), which the test writes down: every call it gets, and whether
    // the screen was up at that moment
    "const coverHold = __page.hold;",
    functionText(html, "function downOffline(){", "m.html"),
    functionText(html, "function downFace(){", "m.html"),
    functionText(html, "function downScreen(on", "m.html"),
    functionText(html, "function pageReload(", "m.html"),
    functionText(html, "function schedulePoll(ms){", "m.html"),
    html.slice(from, to),
    functionText(html, "function resume(){", "m.html"),
    "__page.link = { linkOpened, linkDown, linkUp, schedulePoll, resume, get openedAt(){ return openedAt; }, get pollTimer(){ return pollTimer; }, get downWhy(){ return downWhy; } };",
  ].join("\n");
  const classes = new Set<string>();
  const line = fakeLine();
  const screen = fakeScreen();
  const nav = { onLine: true };
  const place = { hostname: "board.tail1234.ts.net", search: "" };
  const page: PhoneServerDownRetryLinkPage = { line, screen, nav, place, drawn: false, polls: [], reloads: 0, kept: new Map(), down: () => classes.has("down") };
  page.poll = () => new Promise(resolve => page.polls.push({ at: clock.now, resolve }));
  page.holds = [];
  page.hold = {
    on: (who, cover) => { page.holds!.push(`on ${who} ${classes.has("down") ? "shown" : "hidden"} ${cover === screen ? "screen" : "other"}`); },
    off: who => { page.holds!.push(`off ${who} ${classes.has("down") ? "shown" : "hidden"}`); },
  };
  const context: PhoneServerDownRetryLinkContext = {
    ...timerGlobals(clock), Promise, URLSearchParams, AbortController, __page: page, navigator: nav,
    // a phone with no worker to ask for the page: the page asks the board itself, which answers (or does not), and then reloads
    fetch: async () => { if (page.boardGives === false) throw new TypeError("Failed to fetch"); return { ok: true }; },
    location: Object.assign(place, { reload: () => { page.reloads++; } }),
    sessionStorage: {
      getItem: key => (page.kept.has(key) ? page.kept.get(key)! : null),
      setItem: (key, value) => { page.kept.set(key, String(value)); },
      removeItem: key => { page.kept.delete(key); },
    },
    document: {
      hidden: false,
      body: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } },
      querySelector: selector => (selector === "#serverdown .retry" ? line : null),
      getElementById: id => (id === "serverdown" ? screen : null),
    },
  };
  vm.runInNewContext(source, context, { filename: "m.html link" });
  return page as Required<PhoneServerDownRetryLinkPage>;
}

// the opening's readings not answered, as a board that is down is: the rule's tries (DOWN_TRIES_MIN over
// DOWN_SPAN_MS, THE RULE FOR "THE BOARD IS DOWN"), the first now and one a second on, and the screen comes
// with the last. Before this rule the first reading not answered brought it
async function boardGone(link: PhoneServerDownRetryLink, clock: PhoneServerDownRetryClock) {
  const asked = link.openedAt;
  for (let i = 0; i < 4; i++) {
    link.linkDown(asked, null);
    if (i < 3) await clock.advance(1000);
  }
}

test("m.html: the white screen's count runs the readings, and an answered one opens the app", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  await boardGone(link, clock);
  assert.equal(page.down(), true, "the opening's failed reading did not bring the screen up");
  assert.equal(page.line.inWords.textContent, " in 3 seconds");
  link.schedulePoll(2400);
  assert.equal(link.pollTimer, null, "a reading was scheduled beside the count");
  await clock.advance(3000);
  assert.equal(page.polls.length, 1, "the count's zero made no reading");

  // the reading fails: the screen stays and counts again
  link.linkDown(clock.now, null);
  page.polls[0].resolve();
  await clock.advance(800);
  assert.equal(page.down(), true);
  assert.equal(page.line.inWords.textContent, " in 3 seconds");
  assert.equal(page.line.classes.has("trying"), false);
  await clock.advance(3000);
  assert.equal(page.polls.length, 2);

  // the reading is answered: the screen goes, the count stops, readings go back to their own schedule
  link.linkUp(clock.now);
  page.polls[1].resolve();
  await clock.advance(60000);
  assert.equal(page.down(), false, "the screen stayed after the board answered");
  assert.equal(page.polls.length, 2, "the count went on after the board answered");

  // opened again with the board gone: coming back tries at once, through the count, once
  link.linkOpened();
  await boardGone(link, clock);
  await clock.advance(1000);
  link.resume();
  assert.equal(page.polls.length, 3, "coming back to the white screen did not try at once");
  assert.equal(page.line.classes.has("trying"), true);
  link.resume();
  assert.equal(page.polls.length, 3, "a second wake made a second reading beside the try");
  link.linkUp(clock.now);
  page.polls[2].resolve();
  await clock.advance(10000);
  link.resume();
  assert.equal(page.polls.length, 4, "with the screen gone a wake no longer reads");
  // and readings are back on their own schedule
  link.schedulePoll(1200);
  assert.notEqual(link.pollTimer, null, "readings did not go back to their own schedule");
});

test("m.html: a page the board turns away again before its first board says so on the white screen, and it goes when a reading is taken", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  // the first 401 opens the page again, as it always did, and brings no screen
  link.linkDown(link.openedAt, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 1);
  assert.equal(page.down(), false, "the first 401 brought the white screen up over the page's own reload");
  // refused again with no board drawn: the screen says the sign-in is not taken, and says how, with no count
  link.linkDown(link.openedAt, { status: 401 });
  assert.equal(page.reloads, 1, "a page refused again opened itself again");
  assert.equal(page.down(), true, "a page refused twice was left on the globe with no words");
  assert.deepEqual(page.screen.said(), ["This phone needs to sign in again", "Close the app and open it again"]);
  assert.equal(page.screen.classes.has("still"), true, "a refusal that waits on the person kept its count");
  // the count goes on reading in the background, and a refusal keeps the screen
  await clock.advance(3000);
  assert.equal(page.polls.length, 1, "the screen stopped reading");
  link.linkDown(clock.now, { status: 401 });
  page.polls[0].resolve();
  await clock.advance(800);
  assert.equal(page.down(), true, "a refused reading took the screen away");
  // a 403 on a reading is not one the board gives a reading, so the screen says only that the request was
  // refused, offers nothing to do (a reopened app makes the request the same way), and goes on trying
  link.linkDown(clock.now, { status: 403 });
  assert.deepEqual(page.screen.said(), ["This phone's request was refused", "Trying again"]);
  assert.equal(page.screen.classes.has("still"), false, "a refusal that goes on trying lost its count");
  // the board not answering at all is the board's own words again, with the count back
  link.linkDown(clock.now, null);
  assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"]);
  assert.equal(page.screen.classes.has("still"), false);
  // and the screen goes when a reading is taken
  link.linkUp(clock.now);
  assert.equal(page.down(), false);
  assert.equal(link.downWhy, null);
  // a 403 on a fresh open says it at once
  link.linkOpened();
  link.linkDown(link.openedAt, { status: 403 });
  assert.equal(page.down(), true);
  assert.deepEqual(page.screen.said(), ["This phone's request was refused", "Trying again"]);
});

test("m.html: the white screen holds the page from the moment it is up and lets go as it goes, from every place that puts it up or takes it away", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  // the opening's reading is not answered: the screen is up at once, with no fade, and the page is held from its first frame
  await boardGone(link, clock);
  assert.equal(page.down(), true);
  assert.deepEqual(page.holds, ["on down shown screen"], "the page was not held behind the screen the moment it came up");
  // another reading not answered while it is up changes nothing
  link.linkDown(clock.now, null);
  assert.deepEqual(page.holds, ["on down shown screen"], "the hold was begun again under a screen that stood");
  // a reading is answered: the page is let go of as the screen goes, before it does
  link.linkUp(clock.now);
  assert.equal(page.down(), false);
  assert.deepEqual(page.holds.slice(1), ["off down shown"], "the page was not let go of as the screen went");
  // a page the board turns away on a fresh open: the screen says so, and holds the page as well
  link.linkOpened();
  link.linkDown(link.openedAt, { status: 403 });
  assert.equal(page.down(), true);
  assert.deepEqual(page.holds.slice(2), ["on down shown screen"], "a refused page's screen did not hold the page");
  link.linkUp(clock.now);
  assert.deepEqual(page.holds.slice(3), ["off down shown"]);
  assert.equal(page.down(), false);
  // the same with a refusal that is a sign-in ended (the first one opens the page again, the second shows the screen)
  link.linkOpened();
  link.linkDown(link.openedAt, { status: 401 });
  await clock.advance(0);
  assert.deepEqual(page.holds.slice(4), [], "the first 401 held the page behind no screen");
  link.linkDown(link.openedAt, { status: 401 });
  assert.deepEqual(page.holds.slice(4), ["on down shown screen"]);
  link.linkUp(clock.now);
  assert.deepEqual(page.holds.slice(5), ["off down shown"]);
  // every hold has its let go: the calls pair up
  assert.equal(page.holds.filter(h => h.startsWith("on ")).length, page.holds.filter(h => h.startsWith("off ")).length);
  // the sources: no place adds or removes the body's class itself, so none is left out
  const html = await read("m.html");
  const places = html.match(/document\.body\.classList\.(add|remove)\("down"\)/g) || [];
  assert.equal(places.length, 2, "a place besides downScreen adds or removes the body's down class");
});

test("m.html: the white screen says the phone is offline while it has no connection, and the board's words come back with it", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  page.nav.onLine = false;
  await boardGone(link, clock);
  assert.equal(page.down(), true);
  assert.deepEqual(page.screen.said(), ["Your phone is offline", "Waiting for a connection\u00a0..."]);
  assert.equal(page.screen.classes.has("still"), true, "a screen that waits for a connection kept its count");
  page.nav.onLine = true;
  link.linkDown(clock.now, null);
  assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"]);
  assert.equal(page.screen.classes.has("still"), false);
});

test("m.html: the page in the Mac's narrow view, on the Mac's own address, keeps the board's words with no Wi-Fi", async () => {
  for (const hostname of ["127.0.0.1", "localhost"]) {
    const clock = fakeClock();
    const page = await runPageLink(clock);
    page.place.hostname = hostname;
    page.nav.onLine = false;
    await boardGone(page.link, clock);
    assert.equal(page.down(), true);
    assert.deepEqual(page.screen.said(), ["Your board isn't answering", "Trying again"], `${hostname} said the phone was offline`);
    assert.equal(page.screen.classes.has("still"), false);
  }
});

test("m.html: a 401 is a sign-in that has ended and opens the page again, once, and a 403 is the board answering", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  // an app in use: a board is drawn, so a refusal brings no white screen
  page.drawn = true;
  // the board's door answers the open with the password page
  link.linkDown(link.openedAt, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 1, "a 401 did not open the page again");
  assert.equal(page.down(), false, "a 401 brought the white screen up");
  // refused again before a good reading: no second open, and the refusal is still an answer
  link.linkDown(link.openedAt, { status: 401 });
  assert.equal(page.reloads, 1, "a page refused again opened itself again");
  assert.equal(page.down(), false);
  // a good reading lets the mark go (readBoard), so a later ended sign-in opens the page again
  const html = await read("m.html");
  const reading = functionText(html, "async function readBoard(){", "m.html");
  assert.match(reading, /linkUp\(asked\);\s*try \{ sessionStorage\.removeItem\(SIGNIN_RELOAD_MARK\); \} catch \(_\) \{\}/,
    "a good reading does not let the mark go");
  page.kept.clear();
  link.linkDown(clock.now, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 2, "a sign-in that ended again did not open the page again");
  // a 403 is the board refusing one request, not the sign-in: nothing opens again
  page.kept.clear();
  link.linkOpened();
  link.linkDown(link.openedAt, { status: 403 });
  assert.equal(page.reloads, 2, "a 403 opened the page again");
  assert.equal(page.down(), false, "a 403 brought the white screen up");
});

test("m.html: a sign-in reload that could not get the page lets the mark go, so the next 401 tries again", async () => {
  const clock = fakeClock();
  const page = await runPageLink(clock);
  const { link } = page;
  page.drawn = true;
  page.boardGives = false;
  link.linkDown(link.openedAt, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 0, "the page reloaded into a board that did not answer");
  assert.equal(page.kept.size, 0, "the mark stayed though no open was made, so a later 401 would never try again");
  page.boardGives = true;
  link.linkDown(clock.now, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 1, "the next 401 did not open the page again");
  // and once it has, a refusal again is only an answer: no second open
  link.linkDown(clock.now, { status: 401 });
  await clock.advance(0);
  assert.equal(page.reloads, 1);
});

test("on the Mac's own address the worker's screen still hears the board first, and reloads only when the page comes back", async () => {
  for (const hostname of ["127.0.0.1", "localhost"]) {
    const clock = fakeClock();
    const tries: PhoneServerDownRetryTry[] = [];
    const page = await runDownPage(clock, (url, init) => new Promise((resolve, reject) => {
      tries.push({ url, init, at: clock.now, resolve, reject });
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }), {}, hostname);
    await clock.advance(3000);
    assert.equal(tries.length, 1, `${hostname}: the screen did not ask the board for the page`);
    assert.equal(page.reloads, 0, `${hostname}: the screen reloaded before the board answered`);
    tries[0].reject(new TypeError("Failed to fetch"));
    await clock.advance(800);
    assert.equal(page.reloads, 0, `${hostname}: a board that did not answer was reloaded into`);
    await clock.advance(3000);
    tries.at(-1)!.resolve({ ok: true, status: 200 });
    await clock.advance(0);
    assert.equal(page.reloads, 1, `${hostname}: an answered try did not open the app`);
  }
});
