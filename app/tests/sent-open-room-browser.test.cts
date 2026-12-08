// An opened waiting message stands as tall as the room under the title allows, on
// the Mac board, on the phone and in the small card beside the board. A message
// that fits shows whole; a longer one ends on the foot of a whole line, wears the
// board's own scroll fades at the edges it can still be scrolled to, and the
// answer and the title stay where they were.
//
//   whole     a 15-line message that has been read, opened, stands as tall as its
//             words (the clip's height is its words' height) on the Mac at two text
//             sizes and on the phone; a one-line message has no arrow, no stop and
//             no bands
//   long      a 45-line message opened stands from under the title down to the typing
//             bar: no line is sliced at rest (the clip ends on the foot of a line),
//             the down band is on and the up band off; scrolled half way both are on;
//             at the end the down band is off, the up band on and the last line whole;
//             its arrow and its word (Delivered) stay in the window the whole time
//   still     opening it moves nothing else: the first line of the answer, the answer's
//             scroll and margin and the title's box are the same to the pixel
//   runs      every frame of the open run and of the fold run: the clip's height moves
//             one way, no mask is drawn on any frame of a run, the dissolve at the cut
//             never lets go and comes back, neither end jumps (in a 1280 by 800 window
//             too, where the stage is drawn smaller), and the height the run lands on
//             is the height at rest a moment later
//   moves     folded by its arrow it is the two-line preview with its fade again; a
//             message sent while it stands open folds it and flies in; a reply landing
//             while it stands open takes it into the panel over the new answer
//   small     the small card beside the board: a wheel over the open message's words
//             scrolls its seat (it did nothing), the seat wears the fades, and at the
//             end of the seat the arrow is in view
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already running
// (CHROME_CDP_URL, for example http://127.0.0.1:9223), connected to and never
// started, and every tab made in the background. Nothing here launches, activates
// or brings a browser forward, and the pages are made silent. Every card, message
// and answer below is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, clearLane, open, pickDesktopCard, pickPhoneCard, origin } = fixture;
const LANE = "facilitator";

const LONG = "> 2. The dividers in the ticket list are drawn in a warm tone, so next to the white cards they look muddy. " +
  "A neutral line, or none between the rows, would read cleaner.\n\n" +
  "Sketch a few kinds of dividers as a mock on a nested card, and give me some sliders for their weight " +
  "and colour.\n\n" +
  "In the same mock, show the dividers on the card too (I would like to see it on the Mac and the phone both). " +
  "The phone matters most because the new look has to sit on frosted glass, or on some of it at the least.";
const PARA = "Okay so the thing I keep running into is that when I open the board in the morning the list of cards in " +
  "Doing is longer than what I can hold in my head, and I end up scrolling up and down trying to remember which " +
  "ones are waiting on me and which ones are waiting on an agent. ";
const VLONG = [
  PARA + "I think the colour helps a little but not enough, and the order changes every time something lands, so " +
    "the card I was looking at a second ago jumps somewhere else.",
  "What I would like is something calmer. Maybe the cards that wait on me stay at the top in the order they came " +
    "in, and everything an agent is working on sits below them and does not move until it is done. I do not know " +
    "if that is the right split, so think about it and tell me what you would do differently.",
  PARA + "Also the phone has the same problem but worse, because the screen is small and every jump costs me my " +
    "place. On the phone I mostly read, so maybe the phone can keep the order fixed for the whole time the page " +
    "is open and only re-sort when I pull down.",
  "One more thing: the little dots next to the titles are hard to tell apart. I would rather have words or no " +
    "marks at all than five shades of the same grey. Look at how a good mail app shows unread and flagged, it is " +
    "one bold title and one colour, nothing else.",
  "Last, I want to be able to say park this for later without opening the card. A swipe on the phone and a key on " +
    "the Mac. Do not build anything yet, write it up first and show me a mock of the list both ways, the way it is " +
    "now and the way you would do it, side by side, at my window size.",
].join("\n\n");
const REPLY_LONG = ["Here is where the list stands and what I would change, in order of what you see first."]
  .concat(Array.from({ length: 12 }, (_, i) => `${i + 1}. The rows in this part of the list are drawn the way they ` +
    "were set up in the autumn, with the title first and the state after it, and a change here would keep every " +
    "row the height it is now so nothing else moves.")).join("\n\n");

// a call as the lane's agent makes it (the unlocked copy reads no Origin as an agent), or as the board's own
// page sends the person's words
async function call(who: "agent" | "person", method: string, route: string, body?: string): Promise<any> {
  const headers: Record<string, string> = who === "person" ? { Origin: origin(), "Sec-Fetch-Site": "same-origin" } : {};
  const answer = await fetch(origin() + route, { method, body, headers });
  return { status: answer.status, body: await answer.json().catch(() => null) };
}
async function send(id: string, words: string) {
  assert.equal((await call("person", "POST", "/send?box=" + id, words)).status, 200);
}
// the lane's next claim taken and confirmed, so the message it holds says Read. the lane hands out no other card
// while one it handed is unanswered, so the cards a set left claimed are answered before the next set is made
const claimed = new Set<string>();
async function read(id: string, agent: string) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const got = (await call("agent", "GET", `/wait?project=${LANE}&agent=${agent}&timeout=10`)).body;
    if (!got || !got.box) continue;
    assert.equal((await call("agent", "POST", `/ack?project=${LANE}&token=${got.ack}`)).status, 200);
    // a card of an earlier set that still has words waiting is handed first: it is answered and the wait goes on
    if (got.box !== id) { await reply(got.box, "Answered."); continue; }
    claimed.add(id);
    return got.ack as string;   // the claim's receipt, which lets the agent say it is writing
  }
  throw new Error("the lane was never handed " + id);
}
async function create(title: string): Promise<string> {
  const made = await call("agent", "POST", "/create?project=" + LANE, title);
  assert.equal(made.status, 200);
  return made.body.id;
}
async function reply(id: string, words: string) {
  assert.equal((await call("agent", "POST", "/reply?box=" + id, words)).status, 200);
}

// the cards, each the shape of one the reader has seen: a reply standing with a 15-line message read and a one-line message
// delivered; a long reply with a 45-line message delivered; a short reply with a one-line message delivered
async function cards() {
  for (const id of claimed) await reply(id, "Answered.");
  claimed.clear();
  await clearLane();
  const agent = "opus";
  const long = await create("Dividers in the list");
  await send(long, "Three comments, answer briefly");
  await read(long, agent);
  await reply(long, "Short answers: the dividers are drawn at 8 percent ink, the card edge is a hairline, and the list " +
    "keeps its rows the same height. Tell me which of the three to change first.");
  await send(long, LONG);
  await read(long, agent);
  await send(long, "Move all of that to a nested card and let us carry on here");
  const vlong = await create("Calmer list of cards");
  await reply(vlong, REPLY_LONG);
  await send(vlong, VLONG);
  const short = await create("Check the release notes");
  await reply(short, "The notes are ready.");
  await send(short, "Looks good, go ahead");
  return { long, vlong, short };
}

async function textSize(page: any, stop: number) {
  await page.evaluate((s: number) => (globalThis as any).textSizeApply(s, true), stop);
  await settle(700);
}

// the first waiting bubble of the card, as it stands: its cut, its stop, its bands, whether a line of its words is
// sliced by the cut's foot or head, whether its arrow and its word are in the window, and what must not move
function probe(page: any, id: string): Promise<any> {
  return page.evaluate((cardId: string) => {
    const box = document.querySelector("#box-" + cardId) as HTMLElement;
    const panel = box.querySelector(".sentwrap .answered.sent") as HTMLElement;
    const clip = panel.querySelector(".answclip") as HTMLElement;
    const cr = clip.getBoundingClientRect();
    const range = document.createRange();
    const cuts: string[] = [];
    const walk = (node: Node) => {
      for (const kid of [...node.childNodes]) {
        if (kid.nodeType === 3) {
          if (!/\S/.test(kid.textContent || "")) continue;
          range.selectNodeContents(kid);
          for (const r of range.getClientRects()) {
            if (r.top < cr.bottom - 1 && r.bottom > cr.bottom + 1) cuts.push("foot");
            if (r.top < cr.top - 1 && r.bottom > cr.top + 1) cuts.push("head");
          }
        } else if (kid.nodeType === 1) walk(kid);
      }
    };
    walk(clip);
    const win = (el: Element | null) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + .5; };
    const view = box.querySelector(".replyview") as HTMLElement;
    const reply = box.querySelector(".reply") as HTMLElement;
    const first = [...reply.children].find(n => n.getBoundingClientRect().height > 2);
    const title = box.querySelector(".title") as HTMLElement;
    const grey = panel.getBoundingClientRect();
    const pend = box.querySelector(".pendwrap") as HTMLElement;
    // the room the card's foot leaves under the title: a seat of the same kind, taller than any card, is let stand
    // beside it for a moment, hidden, and held at its cap
    const air = () => {
      const probe = document.createElement("div");
      probe.className = pend.className;
      probe.style.cssText = "height:9999px; visibility:hidden; pointer-events:none";
      pend.parentElement!.appendChild(probe);
      const cap = probe.offsetHeight;
      const room = (probe.offsetParent as HTMLElement).clientHeight;
      probe.remove();
      return room - cap;
    };
    const mask = getComputedStyle(clip).maskImage;
    const after = getComputedStyle(clip, "::after");
    return {
      cls: panel.className, client: clip.clientHeight, scroll: clip.scrollHeight, top: Math.round(clip.scrollTop),
      stop: clip.style.getPropertyValue("--sent-stop"),
      up: parseFloat(clip.style.getPropertyValue("--upband")) || 0, down: parseFloat(clip.style.getPropertyValue("--downband")) || 0,
      cuts, arrow: win(panel.querySelector(".answfoot")),
      word: /Delivered|Read/.test(getComputedStyle(panel, "::after").content),
      mask: !!mask && mask !== "none", after: +after.opacity, hasArrow: !!panel.querySelector(".answfoot") && getComputedStyle(panel.querySelector(".answfoot")!).display !== "none",
      titleBox: JSON.stringify(title.getBoundingClientRect()), firstLine: first ? first.getBoundingClientRect().top : null,
      viewTop: view.scrollTop, viewMargin: view.style.marginTop + "|" + view.style.marginBottom,
      gap: grey.top - title.getBoundingClientRect().bottom,
      // the room the seat leaves under the title (the card's body less the seat's cap: the title's air and the white the
      // panel over the answer stands under it), in the page's own pixels, and the screen's pixels to those
      air: air(),
      scale: panel.getBoundingClientRect().width / panel.offsetWidth,
    };
  }, id);
}

// the first waiting bubble's arrow, pressed
async function press(page: any, id: string, phone: boolean) {
  const at = await page.evaluate((cardId: string) => {
    const f = document.querySelector(`#box-${cardId} .sentwrap .answered.sent .answfoot`)!.getBoundingClientRect();
    return { x: f.left + f.width / 2, y: f.top + f.height / 2 };
  }, id);
  if (phone) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
}
async function wheel(page: any, id: string, delta: number) {
  const at = await page.evaluate((cardId: string) => {
    const r = (document.querySelector(`#box-${cardId} .sentwrap .answered.sent`) as HTMLElement).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 200) };
  }, id);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel({ deltaY: delta });
  await settle(500);
}
// every frame of a run of the first waiting bubble, read in the page itself so a slow machine cannot miss one
function startFrames(page: any, id: string) {
  return page.evaluate((cardId: string) => {
    const w = window as any;
    w.__frames = [];
    const tick = () => {
      if (!w.__frames) return;
      const panel = document.querySelector(`#box-${cardId} .sentwrap .answered.sent`) as HTMLElement;
      const clip = panel.querySelector(".answclip") as HTMLElement;
      const mask = getComputedStyle(clip).maskImage;
      w.__frames.push({ motion: panel.classList.contains("motion"), h: clip.getBoundingClientRect().height,
        mask: !!mask && mask !== "none", after: +getComputedStyle(clip, "::after").opacity });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, id);
}
function stopFrames(page: any): Promise<{ motion: boolean; h: number; mask: boolean; after: number }[]> {
  return page.evaluate(() => { const w = window as any; const out = w.__frames; w.__frames = null; return out; });
}

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

type Surface = { name: string; phone: boolean; size: number; window?: { width: number; height: number } };
const SURFACES: readonly Surface[] = [
  { name: "the Mac board at text size 4", phone: false, size: 4 },
  { name: "the Mac board at text size 5", phone: false, size: 5 },
  { name: "the phone", phone: true, size: 4 },
];
// a window short of the board's own size, where the Mac board draws its stage smaller (1280 by 800 draws it at
// 0.9): a run whose ends were written in the screen's pixels stopped a tenth short and jumped the rest on landing
const SHORT_WINDOW: Surface = { name: "the Mac board in a 1280 by 800 window", phone: false, size: 5, window: { width: 1280, height: 800 } };

async function surface(s: Surface, id: string) {
  if (s.phone) {
    const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
    await pickPhoneCard(tab.page, id);
    return tab;
  }
  const tab = await open("/", s.window || DESKTOP, { quiet: true });
  await pickDesktopCard(tab.page, id);
  await textSize(tab.page, s.size);
  return tab;
}
async function waitSeat(page: any, id: string) {
  await until(page, (cardId: string) => {
    const wrap = document.querySelector(`#box-${cardId} .sentwrap`);
    const bubbles = wrap ? [...wrap.children].filter(n => n.classList.contains("answered")) : [];
    return bubbles.length > 0 && !wrap!.querySelector(".sentgoo, .sentmorph, .sentflight, .motion");
  }, "the waiting messages to stand still", 15000, id);
  await settle(500);
}

test("a message that fits opens whole, and a one-line message has no arrow, stop or band", async () => {
  const { long, short } = await cards();
  for (const s of SURFACES) {
    const tab = await surface(s, long);
    try {
      await waitSeat(tab.page, long);
      const shut = await probe(tab.page, long);
      assert.match(shut.cls, /\bmore\b/, s.name + ": the 15-line message has no arrow");
      assert.ok(shut.client < shut.scroll, s.name + ": the preview shows all of it");
      await press(tab.page, long, s.phone);
      await settle(1500);
      const opened = await probe(tab.page, long);
      assert.match(opened.cls, /\bopen\b/, s.name + ": the press did not open it");
      assert.ok(Math.abs(opened.client - opened.scroll) <= 1, `${s.name}: the 15-line message opened is cut: ${opened.client} of ${opened.scroll}`);
      assert.deepEqual(opened.cuts, [], s.name + ": a line of it is sliced");
      assert.equal(opened.stop, "", s.name + ": a stop was written for a message that fits");
      assert.ok(opened.arrow && opened.word, s.name + ": its arrow or its word is out of the window");
    } finally { await tab.page.close(); }
  }
  // a one-line message: no arrow, no stop, no band
  const tab = await open("/", DESKTOP, { quiet: true });
  try {
    await pickDesktopCard(tab.page, short);
    await waitSeat(tab.page, short);
    const one = await probe(tab.page, short);
    assert.ok(!/\bmore\b/.test(one.cls) && !one.hasArrow, "a one-line message wears an arrow");
    assert.equal(one.stop, "");
    assert.equal(one.up + one.down, 0, "a one-line message wears a band");
    assert.equal(one.mask, false, "a one-line message at rest wears a mask");
  } finally { await tab.page.close(); }
});

test("a 45-line message opened stands under the title, ends on a whole line, scrolls with fades and moves nothing else", async () => {
  const { vlong } = await cards();
  for (const s of SURFACES) {
    const tab = await surface(s, vlong);
    try {
      await waitSeat(tab.page, vlong);
      const before = await probe(tab.page, vlong);
      await press(tab.page, vlong, s.phone);
      await settle(1500);
      const at = await probe(tab.page, vlong);
      assert.match(at.cls, /\bopen\b/, s.name + ": the press did not open it");
      // standing from under the title down to the bar: far taller than the preview and than half the card
      assert.ok(at.client > 220, `${s.name}: the opened message stands only ${at.client}px tall`);
      assert.ok(at.gap > 0, s.name + ": the opened message covers the title");
      // never closer to the title than the panel over the answer stands: the seat's cap leaves that white (--first-gap-panel)
      // on top of the title's air, and the grey stands at or below the cap
      assert.ok(at.air > 20, `${s.name}: the seat leaves only ${at.air}px under the title`);
      assert.ok(at.gap / at.scale >= at.air - 1, `${s.name}: the opened message stands ${at.gap / at.scale}px under the title, closer than ${at.air}`);
      assert.deepEqual(at.cuts, [], s.name + ": a line is sliced at rest");
      assert.ok(at.down > 0 && at.up === 0, `${s.name}: the fades at rest are ${at.up} and ${at.down}`);
      assert.ok(at.arrow && at.word, s.name + ": its arrow or its word is out of the window");
      assert.equal(at.mask, true, s.name + ": no fade is drawn at rest");
      // nothing else moved
      assert.equal(at.titleBox, before.titleBox, s.name + ": the title moved");
      assert.equal(at.firstLine, before.firstLine, s.name + ": the answer's first line moved");
      assert.equal(at.viewTop, before.viewTop, s.name + ": the answer scrolled");
      assert.equal(at.viewMargin, before.viewMargin, s.name + ": the answer's margins changed");
      // half way: both fades; the end: the foot's off, the head's on, the last line whole
      await wheel(tab.page, vlong, 160);
      const mid = await probe(tab.page, vlong);
      assert.ok(mid.top > 0 && mid.up > 0 && mid.down > 0, `${s.name}: the fades half way are ${mid.up} and ${mid.down} at ${mid.top}`);
      assert.ok(mid.arrow && mid.word, s.name + ": its arrow or its word left the window while it scrolled");
      for (let i = 0; i < 8; i++) await wheel(tab.page, vlong, 600);
      const end = await probe(tab.page, vlong);
      assert.ok(end.up > 0 && end.down === 0, `${s.name}: the fades at the end are ${end.up} and ${end.down}`);
      assert.deepEqual(end.cuts, [], s.name + ": the last line is sliced at the end");
      assert.ok(end.arrow && end.word, s.name + ": its arrow or its word left the window at the end");
    } finally { await tab.page.close(); }
  }
});

test("every frame of the open run and the fold run moves the height one way, draws no mask and lands where it rests", async () => {
  const { vlong } = await cards();
  for (const s of [...SURFACES, SHORT_WINDOW]) {
    const tab = await surface(s, vlong);
    try {
      await waitSeat(tab.page, vlong);
      for (const way of ["open", "fold"] as const) {
        await startFrames(tab.page, vlong);
        await settle(150);
        await press(tab.page, vlong, s.phone);
        await settle(1500);
        const frames = await stopFrames(tab.page);
        const run = frames.filter(f => f.motion);
        assert.ok(run.length >= 5, `${s.name}: the ${way} run drew ${run.length} frames`);
        assert.equal(run.filter(f => f.mask).length, 0, `${s.name}: a mask is drawn on a frame of the ${way} run`);
        assert.ok(run.every(f => f.after >= .99), `${s.name}: the dissolve at the cut let go during the ${way} run`);
        let up = 0, down = 0;
        for (let i = 1; i < frames.length; i++) {
          if (frames[i].h > frames[i - 1].h + .05) up++;
          if (frames[i].h < frames[i - 1].h - .05) down++;
        }
        assert.ok(way === "open" ? down === 0 && up > 0 : up === 0 && down > 0, `${s.name}: the ${way} run went both ways (${up} up, ${down} down)`);
        // no jump at either end: the run starts where the bubble stood and its last frame is where it comes to rest
        // (a run written in the screen's pixels on a stage drawn smaller jumped 26px at 1280 by 800)
        const first = frames.findIndex(f => f.motion), last = frames.map(f => f.motion).lastIndexOf(true);
        const start = first > 0 ? frames[first].h - frames[first - 1].h : 0;
        const end = last + 1 < frames.length ? frames[last + 1].h - frames[last].h : 0;
        assert.ok(Math.abs(start) <= 2 && Math.abs(end) <= 2, `${s.name}: the ${way} run jumped ${start.toFixed(1)}px as it set off and ${end.toFixed(1)}px as it landed`);
        const landed = frames[frames.length - 1].h;
        const at = await probe(tab.page, vlong);
        const rest = at.client;
        // the frames are the screen's pixels and the clip's height the page's own: a stage drawn smaller is that
        // scale of it (the scale is read off whole pixels, so one within a fiftieth of 1 is 1)
        const k = Math.abs(at.scale - 1) < .02 ? 1 : at.scale;
        assert.ok(Math.abs(landed / k - rest) < 1, `${s.name}: the ${way} run landed at ${landed} and rests at ${rest}`);
        if (way === "open") assert.ok(rest > 220);
      }
    } finally { await tab.page.close(); }
  }
});

test("folded by its arrow it is the preview with its fade; a send folds it; a reply takes it into the panel", async () => {
  const { long, vlong } = await cards();
  const tab = await open("/", DESKTOP, { quiet: true });
  try {
    await pickDesktopCard(tab.page, vlong);
    await waitSeat(tab.page, vlong);
    await press(tab.page, vlong, false);
    await settle(1500);
    await press(tab.page, vlong, false);
    await settle(1500);
    const shut = await probe(tab.page, vlong);
    assert.match(shut.cls, /\bmore\b/);
    assert.ok(!/\bopen\b/.test(shut.cls), "the arrow did not fold it");
    assert.equal(shut.after, 1, "the folded preview has no fade");
    assert.ok(shut.client < 80, "the folded preview is not two lines: " + shut.client);
    // a message typed while it stands open: it folds, and the new one comes in
    await press(tab.page, vlong, false);
    await settle(1500);
    assert.match((await probe(tab.page, vlong)).cls, /\bopen\b/);
    const field = await tab.page.evaluate((cardId: string) => {
      const e = document.querySelector(`#box-${cardId} .cm-content, #box-${cardId} textarea`)!.getBoundingClientRect();
      return { x: e.left + 20, y: e.top + e.height / 2 };
    }, vlong);
    await tab.page.mouse.click(field.x, field.y);
    await settle(300);
    await tab.page.keyboard.type("One more short thing");
    await tab.page.keyboard.press("Enter");
    await until(tab.page, (cardId: string) => {
      const wrap = document.querySelector(`#box-${cardId} .sentwrap`)!;
      return !wrap.querySelector(".open, .motion, .sentflight, .sentgoo, .sentmorph") && /One more short thing/.test(wrap.textContent || "");
    }, "the open message to fold and the new one to land", 15000, vlong);
    // the reply landing while the 15-line message stands open
    await pickDesktopCard(tab.page, long);
    await waitSeat(tab.page, long);
    await press(tab.page, long, false);
    await settle(1500);
    assert.match((await probe(tab.page, long)).cls, /\bopen\b/);
    await reply(long, "Got all three. The mock is in a nested card now.");
    await until(tab.page, (cardId: string) => {
      const box = document.querySelector(`#box-${cardId}`)!;
      const wrap = box.querySelector(".sentwrap")!;
      const panel = box.querySelector(".answwrap .answered");
      return !wrap.querySelector(".open") && !!panel && /dividers in the ticket list/.test(panel.textContent || "");
    }, "the read message to move into the panel over the new answer", 20000, long);
  } finally { await tab.page.close(); }
});

test("in the small card a wheel over the open message scrolls its seat, which wears the fades", async () => {
  const { long } = await cards();
  const tab = await open("/", DESKTOP, { quiet: true });
  try {
    // the small card is hidden unless the board's setting shows it, and shows the card this tab names; the fixture
    // clears the tab's own store on every load, so the choice is written after it, on each new document
    await tab.page.evaluate(async () => { await (globalThis as any).boardSettings.setItem("show.facilitator.magic2", "1"); });
    await tab.page.evaluateOnNewDocument((cardId: string) => { try { localStorage.setItem("minibox.facilitator", cardId); } catch (error) {} }, long);
    await settle(1200);
    await tab.page.reload({ waitUntil: "domcontentloaded" });
    await until(tab.page, () => !!document.querySelector("#magic2 .mbox:not(.off) .sentwrap .answered.sent.more"), "the small card's waiting message", 30000);
    await settle(800);
    const state = () => tab.page.evaluate(() => {
      const seat = document.querySelector("#magic2 .mbox:not(.off) .sentwrap") as HTMLElement;
      const panel = seat.querySelector(".answered.sent.open, .answered.sent.more") as HTMLElement;
      const arrow = panel.querySelector(".answfoot")!.getBoundingClientRect(), sr = seat.getBoundingClientRect();
      const mask = getComputedStyle(seat).maskImage;
      return { cls: panel.className, top: Math.round(seat.scrollTop), up: parseFloat(seat.style.getPropertyValue("--upband")) || 0,
        down: parseFloat(seat.style.getPropertyValue("--downband")) || 0, mask: !!mask && mask !== "none",
        arrowIn: arrow.height > 0 && arrow.top >= sr.top - 1 && arrow.bottom <= sr.bottom + 1,
        rect: { x: panel.getBoundingClientRect().left, y: panel.getBoundingClientRect().top, w: panel.getBoundingClientRect().width } };
    });
    const arrow = await tab.page.evaluate(() => {
      const f = document.querySelector("#magic2 .mbox:not(.off) .sentwrap .answered.sent.more .answfoot")!.getBoundingClientRect();
      return { x: f.left + f.width / 2, y: f.top + f.height / 2 };
    });
    await tab.page.mouse.click(arrow.x, arrow.y);
    await settle(1500);
    const opened = await state();
    assert.match(opened.cls, /\bopen\b/, "the press did not open the small card's message");
    assert.ok(opened.down > 0, "the seat wears no fade at its foot at rest: " + opened.down);
    assert.equal(opened.mask, true);
    await tab.page.mouse.move(opened.rect.x + opened.rect.w / 2, opened.rect.y + 60);
    await tab.page.mouse.wheel({ deltaY: 60 });
    await settle(600);
    const moved = await state();
    assert.ok(moved.top > 0, "a wheel over the open message's words did not scroll the seat");
    assert.ok(moved.up > 0 && moved.down > 0, `the seat's fades once scrolled are ${moved.up} and ${moved.down}`);
    for (let i = 0; i < 10; i++) { await tab.page.mouse.wheel({ deltaY: 400 }); await settle(120); }
    await settle(500);
    const end = await state();
    assert.ok(end.arrowIn, "the arrow is out of the seat at its end");
    assert.ok(end.up > 0 && end.down === 0, `the seat's fades at its end are ${end.up} and ${end.down}`);
  } finally { await tab.page.close(); }
});

test("on the phone with the keyboard up the waiting messages scroll in their seat and the newest stands whole over the typing row", async () => {
  const { long } = await cards();
  const tab = await open(`/m?box=${long}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, long);
    await waitSeat(tab.page, long);
    const look = () => tab.page.evaluate((cardId: string) => {
      const box = document.querySelector(`#box-${cardId}`)!, seat = box.querySelector(".sentwrap") as HTMLElement;
      const panels = [...seat.querySelectorAll(".answered")] as HTMLElement[];
      const last = panels[panels.length - 1].getBoundingClientRect();
      const row = box.querySelector(".compose")!.getBoundingClientRect(), title = box.querySelector(".title")!.getBoundingClientRect();
      return { scrolls: seat.classList.contains("scrolls"), top: seat.scrollTop, end: seat.scrollHeight - seat.clientHeight,
        gap: row.top - last.bottom, seatTop: seat.getBoundingClientRect().top, titleBottom: title.bottom };
    }, long);
    const rest = await look();
    assert.equal(rest.scrolls, false, "the seat scrolls although everything fits");
    await tab.page.evaluate((cardId: string) => { (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus(); (window as any).__keyboard.set(340); }, long);
    await settle(1500);
    const up = await look();
    assert.equal(up.scrolls, true, "the seat does not scroll with the keyboard up: " + JSON.stringify(up));
    assert.ok(up.gap >= 20, "the newest message runs over the typing row: " + up.gap);
    assert.ok(Math.abs(up.top - up.end) <= 1.5, "the seat does not stand at its end: " + up.top + " of " + up.end);
    assert.ok(up.seatTop >= up.titleBottom - 1, "the seat runs up under the title");
    await tab.page.evaluate(() => (window as any).__keyboard.set(null));
    await settle(1500);
    assert.equal((await look()).scrolls, false, "the seat still scrolls after the keyboard is down");
  } finally { await tab.page.close(); }
});

// a card with an answer, a message the lane's agent has read and one delivered after it, as the phone showed them
// over the keyboard, and the receipt of the claim on it, which lets the agent say it is writing
async function twoWaiting() {
  for (const id of claimed) await reply(id, "Answered.");
  claimed.clear();
  await clearLane();
  const id = await create("Modernized music widget");
  await reply(id, "The widget shows the cover, the song and the artist on one row, with play and skip beside them.");
  await send(id, "Also, have another subagent on a nested card draw how the clock could look on the phone and on the " +
    "Mac, with a few kinds of covers and controls, and give me sliders for the sizes.");
  const ack = await read(id, "opus");
  await send(id, "On a second nested card tell me: can agents dim the lights or the screen for me while I read, and " +
    "what would that take on the Mac and the phone?");
  return { id, ack };
}
// the phone with the card's typing row taking the caret and the keyboard up, its seat too short for both messages
async function keyboardUp(page: any, id: string) {
  await page.evaluate((cardId: string) => {
    (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
    (window as any).__keyboard.set(340);
  }, id);
  await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap.scrolls`),
    "the seat to scroll with the keyboard up", 15000, id);
  await settle(1500);
}

test("on the phone a place the seat was scrolled to holds while the agent's sign turns under the newest message", async () => {
  const { id, ack } = await twoWaiting();
  let writing = true;
  const words = (async () => {
    while (writing) { await call("agent", "POST", `/agent-typing?box=${id}&claim=${ack}`); await settle(700); }
  })();
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await waitSeat(tab.page, id);
    await keyboardUp(tab.page, id);
    await until(tab.page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap > .sentsign`),
      "the agent's sign under the newest message", 15000, id);
    await settle(1500);
    // scrolled up a little, the sign still in view, for three seconds of its turning
    const seen = await tab.page.evaluate(async (cardId: string) => {
      const seat = document.querySelector(`#box-${cardId} .sentwrap`) as HTMLElement;
      const sym = seat.querySelector(".sentsign .sym") as HTMLElement;
      const end = seat.scrollHeight - seat.clientHeight;
      seat.scrollTop = end - 8;
      await new Promise(done => setTimeout(done, 100));
      const glyphs = new Set<string>(), places = new Set<number>();
      const stop = performance.now() + 3000;
      while (performance.now() < stop) {
        glyphs.add(sym.textContent || "");
        places.add(Math.round(end - seat.scrollTop));
        await new Promise(done => setTimeout(done, 40));
      }
      return { glyphs: glyphs.size, places: [...places] };
    }, id);
    assert.ok(seen.glyphs > 1, "the sign did not turn: " + JSON.stringify(seen));
    assert.deepEqual(seen.places, [8], "the seat was pulled back to its end while the sign turned: " + JSON.stringify(seen));
  } finally {
    writing = false;
    await words;
    await tab.page.close();
  }
});

test("on the phone with the keyboard up a message sent into a full seat flies in and the ones standing glide up", async () => {
  const { id } = await twoWaiting();
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await waitSeat(tab.page, id);
    await keyboardUp(tab.page, id);
    await tab.page.keyboard.type("A new message sent with the keyboard up");
    await settle(800);
    // the head of the oldest bubble, read in the page itself so no frame is missed
    await tab.page.evaluate((cardId: string) => {
      const w = window as any, box = document.querySelector(`#box-${cardId}`)!;
      const oldest = box.querySelector(".sentwrap .answered") as HTMLElement;
      // where it stood before the press, then every frame after it
      w.__heads = [oldest.getBoundingClientRect().top];
      const t0 = performance.now();
      const tick = () => {
        if (performance.now() - t0 > 1000) return;
        w.__heads.push(oldest.getBoundingClientRect().top);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      (box.querySelector(".sendbtn") as HTMLElement).click();
    }, id);
    await settle(1600);
    const heads: number[] = await tab.page.evaluate(() => (window as any).__heads);
    const moved = heads[0] - heads[heads.length - 1];
    let step = 0;
    for (let i = 1; i < heads.length; i++) step = Math.max(step, Math.abs(heads[i] - heads[i - 1]));
    assert.ok(moved > 20, "the bubbles standing did not make room: " + JSON.stringify(heads));
    assert.ok(step < moved / 2, `the bubbles standing jumped ${step.toFixed(1)} of their ${moved.toFixed(1)} in one frame: ` +
      JSON.stringify(heads.map(v => Math.round(v))));
    const end = await tab.page.evaluate((cardId: string) => {
      const box = document.querySelector(`#box-${cardId}`)!, seat = box.querySelector(".sentwrap") as HTMLElement;
      const panels = [...seat.querySelectorAll(".answered")] as HTMLElement[];
      return { scrolls: seat.classList.contains("scrolls"), top: seat.scrollTop, end: seat.scrollHeight - seat.clientHeight,
        gap: box.querySelector(".compose")!.getBoundingClientRect().top - panels[panels.length - 1].getBoundingClientRect().bottom };
    }, id);
    assert.ok(end.scrolls && Math.abs(end.top - end.end) <= 1.5, "the seat does not stand at its end: " + JSON.stringify(end));
    assert.ok(end.gap >= 0, "the newest message runs over the typing row: " + JSON.stringify(end));
  } finally { await tab.page.close(); }
});

// the bubble shook once sent: a message sent under one still waiting where it waits (both Delivered) joins it about
// a second later, and in the seat that scrolls with the keyboard up the join read where the bubbles stood while the
// browser had pulled the seat's scroll back, then the seat went to its end (every bubble jumped up) and its end
// walked down as the joined bubble's margin eased away (every bubble slid down). the join keeps the later bubble
// where it stands and brings the ones above down onto it, and nothing goes back up.
// the card's typing row takes the words and they are sent, and every frame from the press until well after the
// join has landed is read in the page itself: the head of the card's first bubble, the foot of the seat's last one,
// the seat's scroll, whether it scrolls and whether the join is being drawn
type JoinFrame = { t: number; head: number; foot: number; count: number; joining: boolean; top: number; scrolls: boolean };
async function sendAndJoin(page: any, id: string, words: string): Promise<{ frames: JoinFrame[]; first: number; show: () => string }> {
  await page.keyboard.type(words);
  await settle(800);
  await page.evaluate((cardId: string) => {
    const w = window as any, box = document.querySelector(`#box-${cardId}`)!;
    const seat = box.querySelector(".sentwrap") as HTMLElement;
    const oldest = seat.querySelector(".answered") as HTMLElement;
    const t0 = performance.now();
    w.__frames = [];
    const tick = () => {
      const bubbles = [...seat.children].filter(n => n.classList.contains("answered"));
      w.__frames.push({ t: Math.round(performance.now() - t0), head: oldest.getBoundingClientRect().top,
        foot: bubbles[bubbles.length - 1].getBoundingClientRect().bottom, count: bubbles.length,
        joining: !!seat.querySelector(".sentgoo"), top: seat.scrollTop, scrolls: seat.classList.contains("scrolls") });
      if (performance.now() - t0 < 3500) requestAnimationFrame(tick);
    };
    (box.querySelector(".sendbtn") as HTMLElement).click();
    requestAnimationFrame(tick);
  }, id);
  await settle(4000);
  const frames: JoinFrame[] = await page.evaluate(() => (window as any).__frames);
  const first = frames.findIndex(f => f.joining);
  const show = () => JSON.stringify(frames.slice(Math.max(0, first - 1), first + 39).map(f =>
    [f.t, Math.round(f.head * 10) / 10, Math.round(f.foot * 10) / 10, Math.round(f.top), f.scrolls ? 1 : 0]));
  assert.ok(first > 0, "the new message never joined the one above it: " + JSON.stringify(frames.at(-1)));
  const last = frames[frames.length - 1];
  assert.ok(frames[first - 1].count === last.count + 1 && !last.joining,
    "the join did not land as one bubble: " + JSON.stringify({ before: frames[first - 1], last }));
  return { frames, first, show };
}
// the later bubble stands where it is: the joined bubble's foot is its foot, the whole way
function footStill({ frames, first, show }: { frames: JoinFrame[]; first: number; show: () => string }) {
  const before = frames[first - 1];
  for (let i = first; i < frames.length; i++)
    assert.ok(Math.abs(frames[i].foot - before.foot) <= 1.5,
      `the foot of the newest bubble moved ${(frames[i].foot - before.foot).toFixed(1)}px during the join: ` + show());
}

test("on the phone with the keyboard up a message that joins the one above it in a full seat moves no bubble back", async () => {
  const { id } = await twoWaiting();
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await waitSeat(tab.page, id);
    await keyboardUp(tab.page, id);
    const run = await sendAndJoin(tab.page, id, "And one more sent under the one waiting");
    assert.ok(run.frames[run.first - 1].count === 3 && run.frames.every(f => f.scrolls), "the seat stopped scrolling: " + run.show());
    footStill(run);
    // the ones above come down onto it and never go back up
    for (let i = run.first; i < run.frames.length; i++)
      assert.ok(run.frames[i].head - run.frames[i - 1].head >= -0.5,
        `the oldest bubble went back up ${(run.frames[i - 1].head - run.frames[i].head).toFixed(1)}px in one frame of the join: ` + run.show());
  } finally { await tab.page.close(); }
});

// a seat that scrolls only a little with the keyboard up, which the joined bubble fits in: it stops scrolling as the
// two join, and the later bubble still stands where it is
test("on the phone with the keyboard up a join the seat then fits in moves no bubble either", async () => {
  for (const one of claimed) await reply(one, "Answered.");
  claimed.clear();
  await clearLane();
  const id = await create("Send animation check");
  await send(id, "Where did the old slide of a sent message go? It was changed a few days back and so only today do " +
    "I notice how odd it now is.");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await waitSeat(tab.page, id);
    // the one message fits over the typing row with the keyboard up; the next one sent makes the seat scroll
    await tab.page.evaluate((cardId: string) => {
      (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
      (window as any).__keyboard.set(340);
    }, id);
    await settle(1500);
    const run = await sendAndJoin(tab.page, id, "Clunky and jittery");
    assert.ok(run.frames[run.first - 1].scrolls && !run.frames[run.frames.length - 1].scrolls,
      "the seat did not go from scrolling to fitting with the join: " + run.show());
    footStill(run);
  } finally { await tab.page.close(); }
});

// a long message sent with the keyboard up: the typing row had grown to its cap with it and falls back to one line
// at the press, so the seat gets room, and the bubble that was the seat's last stops being it. in a seat that
// scrolls the last bubble's room under it is the seat's padding, and that room was eased over a third of a second:
// the seat's end walked under the flight while the end holder followed it a pixel at a time. under a long message
// the bubble above stepped back down against its glide and rose on uneven steps; under a short one the seat went to
// its end with the room still there (every bubble jumped up 9 to 12px in one frame) and slid back down as it eased
// away, and the flight was aimed again on nearly every frame. the bubble the flight lands on stands still from the
// press, and the ones above glide up one way only.
// the card's typing row takes the words and they are sent, and every frame from the press is read in the page itself:
// the head of the card's first bubble, the head of the newest (laid out from the press under the flight), the
// seat's scroll and whether it scrolls
type LongFrame = { t: number; head: number; landing: number; count: number; top: number; scrolls: boolean };
const LONG_SEND = "One more odd thing is that the sent bubble VISIBLY TREMBLES as it lands, which looks rather odd!!????? " +
  "There are several parts to look at and mend here but the trembling is the first one we should settle";
async function sendLong(above: string) {
  for (const one of claimed) await reply(one, "Answered.");
  claimed.clear();
  await clearLane();
  const id = await create("Send animation check");
  await send(id, above);
  await read(id, "opus");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  await pickPhoneCard(tab.page, id);
  await waitSeat(tab.page, id);
  await tab.page.evaluate((cardId: string) => {
    (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
    (window as any).__keyboard.set(377);
  }, id);
  await settle(1500);
  await tab.page.keyboard.type(LONG_SEND);
  await settle(1000);
  const typed = await tab.page.evaluate((cardId: string) => {
    const box = document.querySelector(`#box-${cardId}`)!;
    return { row: box.querySelector(".compose textarea")!.getBoundingClientRect().height,
      scrolls: box.querySelector(".sentwrap")!.classList.contains("scrolls") };
  }, id);
  await tab.page.evaluate((cardId: string) => {
    const w = window as any, box = document.querySelector(`#box-${cardId}`)!;
    const seat = box.querySelector(".sentwrap") as HTMLElement;
    const oldest = seat.querySelector(".answered") as HTMLElement;
    const t0 = performance.now();
    w.__frames = [];
    const look = () => {
      const bubbles = [...seat.children].filter(n => n.classList.contains("answered"));
      w.__frames.push({ t: Math.round(performance.now() - t0), head: oldest.getBoundingClientRect().top,
        landing: bubbles[bubbles.length - 1].getBoundingClientRect().top, count: bubbles.length,
        top: seat.scrollTop, scrolls: seat.classList.contains("scrolls") });
    };
    const tick = () => {
      look();
      if (performance.now() - t0 < 1200) requestAnimationFrame(tick);
    };
    // as it stood before the press, then as the press laid it out in the same task, then every frame after
    look();
    (box.querySelector(".sendbtn") as HTMLElement).click();
    look();
    requestAnimationFrame(tick);
  }, id);
  await settle(1800);
  const frames: LongFrame[] = await tab.page.evaluate(() => (window as any).__frames);
  const show = () => JSON.stringify(frames.slice(0, 40).map(f =>
    [f.t, Math.round(f.head * 10) / 10, Math.round(f.landing * 10) / 10, Math.round(f.top), f.scrolls ? 1 : 0]));
  return { tab, id, typed, frames, show };
}
// the newest bubble stands where the press laid it out, and the one above rises one way only, never more than half
// of its way in one frame, and lands with the seat at its end and the newest bubble clear of the typing row
async function longSendHolds(run: Awaited<ReturnType<typeof sendLong>>) {
  const { frames, show } = run;
  const press = frames[0], laid = frames[1], last = frames[frames.length - 1];
  assert.ok(run.typed.row > 100, "the typing row did not grow with the long message: " + JSON.stringify(run.typed));
  assert.ok(laid.count === press.count + 1 && last.count === laid.count, "the long message did not come into a bubble of its own: " + show());
  for (let i = 2; i < frames.length; i++)
    assert.ok(Math.abs(frames[i].landing - laid.landing) <= .5,
      `the bubble the flight lands on moved ${(frames[i].landing - laid.landing).toFixed(1)}px after the press: ` + show());
  const rise = press.head - last.head;
  let step = 0;
  for (let i = 1; i < frames.length; i++) {
    assert.ok(frames[i].head - frames[i - 1].head <= .5,
      `the bubble above went back down ${(frames[i].head - frames[i - 1].head).toFixed(1)}px in one frame: ` + show());
    step = Math.max(step, frames[i - 1].head - frames[i].head);
  }
  assert.ok(rise > 3 && step < rise / 2, `the bubble above jumped ${step.toFixed(1)} of its ${rise.toFixed(1)}px in one frame: ` + show());
  const end = await run.tab.page.evaluate((cardId: string) => {
    const box = document.querySelector(`#box-${cardId}`)!, seat = box.querySelector(".sentwrap") as HTMLElement;
    const panels = [...seat.querySelectorAll(".answered")] as HTMLElement[];
    return { scrolls: seat.classList.contains("scrolls"), top: seat.scrollTop, end: seat.scrollHeight - seat.clientHeight,
      gap: box.querySelector(".compose")!.getBoundingClientRect().top - panels[panels.length - 1].getBoundingClientRect().bottom };
  }, run.id);
  assert.ok(end.scrolls && Math.abs(end.top - end.end) <= 1.5, "the seat does not stand at its end: " + JSON.stringify(end));
  assert.ok(end.gap >= 0, "the newest message runs over the typing row: " + JSON.stringify(end));
}

test("on the phone with the keyboard up a long message sent under a long one lands still and the one above glides up one way", async () => {
  const run = await sendLong("Where did the old slide of a sent message go? It was changed a few days back and so only today do " +
    "I notice how odd it now is.");
  try {
    assert.ok(run.frames[0].scrolls, "the seat did not scroll over the grown typing row: " + run.show());
    await longSendHolds(run);
  } finally { await run.tab.page.close(); }
});

// under a short message the seat fits it over the grown row, and the long message's bubble makes it scroll
test("on the phone with the keyboard up a long message sent under a short one moves no bubble back either", async () => {
  const run = await sendLong("Quick question about the send motion");
  try {
    await longSendHolds(run);
  } finally { await run.tab.page.close(); }
});

// the agent's sign under the newest bubble with the keyboard up. in a seat that scrolls the last bubble's room under
// it is the seat's padding, so the bubble takes its room back when the sign comes in under it and gives it up again
// once the sign has gone. taken at once, every bubble jumped 16px up in the frame the sign was put in and 17px down
// in the frame it was taken out; the room comes and goes on the sign's own run, so the bubbles rise and fall with its
// row. every frame is read in the page itself: the head of the newest bubble, how many stand, whether the sign is in
// the seat and whether the seat scrolls
type SignFrame = { t: number; head: number; count: number; sign: boolean; scrolls: boolean };
function signFrames(page: any, id: string, ms: number) {
  return page.evaluate((cardId: string, span: number) => {
    const w = window as any, seat = document.querySelector(`#box-${cardId} .sentwrap`) as HTMLElement;
    const t0 = performance.now();
    w.__signs = [];
    const tick = () => {
      const bubbles = [...seat.children].filter(n => n.classList.contains("answered"));
      w.__signs.push({ t: Math.round(performance.now() - t0), count: bubbles.length,
        head: bubbles.length ? bubbles[bubbles.length - 1].getBoundingClientRect().top : 0,
        sign: !!seat.querySelector(":scope > .sentsign"), scrolls: seat.classList.contains("scrolls") });
      if (performance.now() - t0 < span) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, id, ms);
}
// the frame the sign comes into the seat (or leaves it) moves the newest bubble a few pixels at most, and from there
// the bubbles go one way, up as it comes and down as it goes, by about the sign's row, a few pixels a frame
function signMoves(frames: SignFrame[], coming: boolean) {
  const did = coming ? "came" : "went";
  const at = frames.findIndex((f, i) => i > 0 && f.sign === coming && frames[i - 1].sign !== coming);
  const show = (from: number) => JSON.stringify(frames.slice(Math.max(0, from - 3), from + 30).map(f =>
    [f.t, Math.round(f.head * 10) / 10, f.count, f.sign ? 1 : 0, f.scrolls ? 1 : 0]));
  assert.ok(at > 0, `the sign never ${did}: ` + show(frames.length - 3));
  assert.ok(frames[at - 1].scrolls && frames[at].count === frames[at - 1].count, `the seat did not scroll as the sign ${did}: ` + show(at));
  const jump = frames[at].head - frames[at - 1].head;
  assert.ok(Math.abs(jump) <= 6, `the newest bubble jumped ${jump.toFixed(1)}px in the frame the sign ${did}: ` + show(at));
  // the run, from the last frame the bubbles stood as they were to the end, while as many bubbles stand
  let first = at - 1;
  if (!coming) while (first > 0 && frames[first - 1].count === frames[at].count) first--;
  const run = frames.slice(first).filter(f => f.count === frames[at].count);
  let step = 0;
  for (let i = 1; i < run.length; i++) {
    const d = run[i].head - run[i - 1].head;
    assert.ok(coming ? d <= .5 : d >= -.5, `the newest bubble went back ${Math.abs(d).toFixed(1)}px as the sign ${did}: ` + show(at));
    if (run[i].t - run[i - 1].t <= 25) step = Math.max(step, Math.abs(d));
  }
  const moved = Math.abs(run[run.length - 1].head - run[0].head);
  assert.ok(moved > 25, `the bubbles moved ${moved.toFixed(1)}px as the sign ${did}: ` + show(at));
  assert.ok(step <= 8, `the newest bubble moved ${step.toFixed(1)}px in one frame as the sign ${did}: ` + show(at));
}

// a message the agent has read and one delivered after it, a long draft in the typing row so the seat still scrolls
// once the read one has gone back with the lane letting the card go
test("on the phone with the keyboard up the agent's sign comes in under the newest message and goes again with no bubble jumping", async () => {
  const { id, ack } = await twoWaiting();
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  let writing = true;
  let words: Promise<void> | null = null;
  try {
    await pickPhoneCard(tab.page, id);
    await waitSeat(tab.page, id);
    await tab.page.evaluate((cardId: string) => {
      (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
      (window as any).__keyboard.set(377);
    }, id);
    await settle(1500);
    await tab.page.keyboard.type(LONG_SEND);
    await until(tab.page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap.scrolls`),
      "the seat to scroll with the keyboard up", 15000, id);
    await settle(1500);
    // the agent starts writing
    await signFrames(tab.page, id, 2000);
    await settle(150);
    words = (async () => {
      while (writing) { await call("agent", "POST", `/agent-typing?box=${id}&claim=${ack}`); await settle(700); }
    })();
    await settle(2300);
    signMoves(await tab.page.evaluate(() => (window as any).__signs), true);
    // its words stop, and the lane lets the card go with nothing posted
    writing = false;
    await words;
    await settle(2500);
    await signFrames(tab.page, id, 2000);
    await settle(150);
    assert.equal((await call("agent", "POST", `/release?box=${id}&claim=${ack}`)).status, 200);
    await settle(2300);
    signMoves(await tab.page.evaluate(() => (window as any).__signs), false);
  } finally {
    writing = false;
    if (words) await words;
    await tab.page.close();
  }
});
