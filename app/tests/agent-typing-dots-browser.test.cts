// The three dots under the reader's last message while the card's agent is
// writing words for it, on the Mac board and on the phone at once, on a card
// the lane holds, with the board told of the words as the operator tells it
// (POST /agent-typing, test_agent_typing.py has the operator's side).
//
//   placed    they stand under the newest bubble, at the seat's left, level
//             with its word (Delivered, Read), which stays; they cover no
//             bubble and take no room: no bubble, no seat, no typing row and
//             no scroll of the answer moves when they come; they take no
//             pointer, no keys and no focus, and a screen reader is not read them
//   sends     a message sent from the Mac board's own row and one from the
//             phone's, while they show, are seated above them: the dots stay
//             under the newest bubble and do not move, through the flight too
//   others    a card of the same lane with a message waiting, which its agent
//             is not writing on, shows none
//   reply     the reply landing takes them away on both pages, and words after
//             it bring none back, nor does a word under that claim coming late,
//             once the card is claimed again
//   gap       with no word more, they go a short while after the last one
//   motion    a reader who asked for less motion has them stand still
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or brings a browser forward.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, clearLane, open, shot, pickDesktopCard, pickPhoneCard, lay, origin } = fixture;
const LANE = "facilitator";

// a call as the lane's agent makes it (the unlocked copy reads no Origin as an
// agent), or as the board's own page sends the person's words
async function call(who: "agent" | "person", method: string, route: string, body?: string): Promise<any> {
  const headers: Record<string, string> = who === "person" ? { Origin: origin(), "Sec-Fetch-Site": "same-origin" } : {};
  const answer = await fetch(origin() + route, { method, body, headers });
  return { status: answer.status, body: await answer.json().catch(() => null) };
}

// a card the lane's agent holds: the person's words on it, claimed and confirmed;
// answers the card and the claim's receipt
async function held(title: string, words: string): Promise<{ id: string; ack: string }> {
  const id = (await call("agent", "POST", "/create?owner=" + LANE, title)).body.id;
  assert.equal((await call("person", "POST", "/send?box=" + id, words)).status, 200);
  return { id, ack: await claim(id) };
}
// the lane's next claims taken until it is handed id, whose receipt is answered; a card
// ahead of it is answered
async function claim(id: string): Promise<string> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline){
    const got = (await call("agent", "GET", `/wait?owner=${LANE}&agent=opus&timeout=10`)).body;
    if (!got || !got.box) continue;
    assert.equal((await call("agent", "POST", `/ack?owner=${LANE}&token=${got.ack}`)).status, 200);
    if (got.box === id) return got.ack;
    assert.equal((await call("agent", "POST", "/reply?box=" + got.box, "Answered.")).status, 200);
  }
  throw new Error("the lane was never handed " + id);
}

// the operator's word that the agent is writing under the claim ack, about every 700 ms
function writing(id: string, ack: string){
  let on = true;
  const said: number[] = [];
  const loop = (async () => {
    while (on){
      said.push(await typed(id, ack));
      await settle(700);
    }
  })();
  return async () => { on = false; await loop; return said; };
}
async function typed(id: string, ack: string): Promise<number> {
  return (await call("agent", "POST", `/agent-typing?box=${id}&claim=${ack}`)).status;
}

// every page at once, so a short showing of the dots on one is not missed while another is waited for
function onEvery(pages: readonly (readonly [string, any])[], fn: () => boolean, what: string, timeout = 8000){
  return Promise.all(pages.map(([name, page]) => until(page, fn, name + ": " + what, timeout)));
}
// the seat standing still: the newest bubble carries its word, and no two bubbles are joining,
// so a page that is still taking a message in, or joining two bubbles, is waited for
function settled(page: any, id: string, what: string){
  return until(page, (cardId: string) => {
    const wrap = document.querySelector(`#box-${cardId} .sentwrap`);
    const bubbles = wrap ? [...wrap.children].filter(n => n.classList.contains("answered")) : [];
    const last = bubbles[bubbles.length - 1];
    return !!last && /Delivered|Read/.test(getComputedStyle(last, "::after").content) &&
      !wrap!.querySelector(".sentgoo, .sentmorph, .sentflight") &&
      !document.querySelector(".sentmorph");
  }, what + ": the seat to stand still", 15000, id);
}

// the card's seat as it stands on screen
function seat(page: any, id: string): Promise<any> {
  return page.evaluate((cardId: string) => {
    const box = document.querySelector("#box-" + cardId);
    if (!box) return null;
    const wrap = box.querySelector(".sentwrap") as HTMLElement;
    const rect = (n: Element) => { const b = n.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
    const kids = [...wrap.children];
    const bubbles = kids.filter(n => n.classList.contains("answered"));
    const dots = wrap.querySelector(".sentdots") as HTMLElement | null;
    const row = box.querySelector(".bottombar");
    const view = box.querySelector(".replyview");
    const last = bubbles[bubbles.length - 1];
    return {
      kinds: kids.map(n => n.classList.contains("sentdots") ? "dots" : n.classList.contains("answered") ? "bubble" : "other"),
      bubbles: bubbles.map(rect),
      words: bubbles.map(n => n.textContent),
      wrap: rect(wrap),
      inset: parseFloat(getComputedStyle(wrap).paddingLeft),
      row: row ? rect(row) : null,
      scroll: view ? view.scrollTop : null,
      mark: last ? getComputedStyle(last, "::after").content : null,
      dots: dots ? {
        ...rect(dots), height: dots.getBoundingClientRect().height,
        animation: getComputedStyle(dots.firstElementChild!).animationName,
        pointer: getComputedStyle(dots).pointerEvents, hidden: dots.getAttribute("aria-hidden"),
        keys: dots.tabIndex >= 0, focused: document.activeElement === dots,
        shown: [...dots.children].map(dot => { const b = dot.getBoundingClientRect(); return b.width > 0 && b.height > 0; }),
      } : null,
      // dots anywhere but this card, its large face and on the Mac its small one
      elsewhere: [...document.querySelectorAll(".sentdots")].filter(d => !box.contains(d) &&
        !(typeof miniEls !== "undefined" && miniEls[cardId] && miniEls[cardId].box.contains(d))).length,
    };
  }, id);
}
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 0.5, `${what}: ${a} against ${b}`);
function same(a: any, b: any, what: string){
  for (const side of ["top", "bottom", "left", "right"]) near(a[side], b[side], what + " " + side);
}
function standing(at: any, what: string){
  assert.equal(at.kinds[at.kinds.length - 1], "dots", what + ": the dots are not the last in the seat");
  const last = at.bubbles[at.bubbles.length - 1];
  assert.ok(at.dots.top >= last.bottom - 0.5, what + ": the dots stand over the newest bubble's foot");
  assert.ok(at.dots.bottom <= at.wrap.bottom + 0.5, what + ": the dots stand out of the seat");
  near(at.dots.left, at.wrap.left + at.inset, what + ": the dots' left");
  for (const b of at.bubbles) assert.ok(at.dots.top >= b.bottom - 0.5 || at.dots.bottom <= b.top + 0.5, what + ": a bubble is covered");
  assert.match(String(at.mark), /Delivered|Read/, what + ": the word under the newest bubble went");
  assert.deepEqual(at.dots.shown, [true, true, true], what);
  assert.equal(at.dots.pointer, "none", what);
  assert.equal(at.dots.hidden, "true", what);
  assert.equal(at.dots.keys, false, what);
  assert.equal(at.dots.focused, false, what);
}

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("the dots on the Mac board and the phone, from the first word to the reply", async t => {
  await clearLane();
  const { id, ack } = await held("Typing dots", "Can you look at how the cards line up?");
  // another card of the lane, with the person's words waiting, which nobody is writing on
  const other = (await call("agent", "POST", "/create?owner=" + LANE, "Waiting card")).body.id;
  assert.equal((await call("person", "POST", "/send?box=" + other, "This one waits its turn")).status, 200);
  const mac = await open("/", DESKTOP);
  const phone = await open(`/m?box=${id}`, PHONE, { fakeViewport: true });
  const pages = [["the Mac board", mac.page], ["the phone", phone.page]] as const;
  let stop: (() => Promise<number[]>) | null = null;
  try {
    await pickDesktopCard(mac.page, id);
    await pickPhoneCard(phone.page, id);
    const before: Record<string, any> = {};
    for (const [name, page] of pages){
      await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap .answered`),
                  name + ": the person's message to stand at the card's foot", 15000, id);
      await settled(page, id, name);   // the word under the bubble comes in on its own run
      before[name] = await seat(page, id);
      assert.equal(before[name].dots, null, name + ": dots before any word");
    }

    // placed: the first words
    stop = writing(id, ack);
    const shown: Record<string, any> = {};
    for (const [name, page] of pages){
      await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentdots`),
                  name + ": the dots to come", 8000, id);
      const at = shown[name] = await seat(page, id);
      standing(at, name);
      assert.equal(at.dots.animation, "sentdots", name);
      assert.equal(at.elsewhere, 0, name + ": dots on another card");
      at.bubbles.forEach((b: any, i: number) => same(b, before[name].bubbles[i], name + ": bubble " + i + " moved"));
      same(at.wrap, before[name].wrap, name + ": the seat moved");
      same(at.row, before[name].row, name + ": the typing row moved");
      assert.equal(at.scroll, before[name].scroll, name + ": the answer scrolled");
      t.diagnostic(name + " dots " + JSON.stringify(at.dots));
    }
    const elsewhere = await mac.page.evaluate((otherId: string) => {
      const box = document.querySelector("#box-" + otherId);
      return { built: !!box, waiting: !!(box && box.querySelector(".sentwrap .answered")),
               dots: !!(box && box.querySelector(".sentdots")) };
    }, other);
    assert.deepEqual(elsewhere, { built: true, waiting: true, dots: false }, "the card nobody is writing on");
    await shot(mac.page, "agent-typing-mac-1");
    await shot(phone.page, "agent-typing-phone-1");

    // sends: one from the Mac board's own row, one from the phone's, while the dots show
    for (const [name, page, words] of [["the Mac board", mac.page, "Also the title row"],
                                       ["the phone", phone.page, "And the spacing under it, please"]] as const){
      await lay(page, words);
      const sent = page.waitForResponse((answer: any) => new URL(answer.url()).pathname === "/send");
      const dotsAt: any[] = [];
      await page.keyboard.press("Enter");
      for (let i = 0; i < 16; i++){ dotsAt.push((await seat(page, id)).dots); await settle(50); }
      assert.equal((await sent).status(), 200, name + ": the send did not land");
      for (const at of dotsAt){
        assert.ok(at, name + ": the dots went in the send's flight");
        same(at, shown[name].dots, name + ": the dots moved in the send's flight");
      }
    }
    for (const [name, page] of pages){
      await until(page, (cardId: string) => {
        const text = document.querySelector(`#box-${cardId} .sentwrap`)!.textContent || "";
        return text.includes("Also the title row") && text.includes("And the spacing under it, please");
      }, name + ": both later messages to stand at the foot", 15000, id);
      await settled(page, id, name);   // the later bubbles' words come in and they join
      const at = await seat(page, id);
      standing(at, name + " after two more sends");
      same(at.dots, shown[name].dots, name + ": the dots moved after the sends");
      same(at.row, before[name].row, name + ": the typing row moved after the sends");
      assert.ok(at.words.join(" ").includes("And the spacing under it, please"));
    }
    await shot(mac.page, "agent-typing-mac-2");
    await shot(phone.page, "agent-typing-phone-2");

    // reply: the answer lands, and words after it bring nothing back
    assert.equal((await call("agent", "POST", "/reply?box=" + id, "The cards line up now.")).status, 200);
    await onEvery(pages, () => !document.querySelector(".sentdots"), "the dots to go with the reply");
    await settle(2500);
    const said = await stop();
    stop = null;
    assert.ok(said.includes(409), "the board took a word after the reply");
    for (const [name, page] of pages){
      const at = await seat(page, id);
      assert.equal(at.dots, null, name + ": dots after the reply");
      assert.equal(at.elsewhere, 0, name);
    }
    await shot(mac.page, "agent-typing-mac-3");
    await shot(phone.page, "agent-typing-phone-3");

    // late: the card claimed again, and the old claim's word coming a second late shows nothing
    assert.equal((await call("person", "POST", "/send?box=" + id, "One more thing")).status, 200);
    const again = await claim(id);
    assert.equal(await typed(id, ack), 409, "a word under the claim the reply ended was taken");
    await settle(1500);
    for (const [name, page] of pages) assert.equal((await seat(page, id)).dots, null, name + ": a late word brought the dots back");

    // gap: one word, then none
    assert.equal(await typed(id, again), 200);
    const from = Date.now();
    await onEvery(pages, () => !!document.querySelector(".sentdots"), "the dots for one word");
    await onEvery(pages, () => !document.querySelector(".sentdots"), "the dots to go after the last word");
    const gone = (Date.now() - from) / 1000;
    t.diagnostic("the dots went " + gone.toFixed(1) + " s after the one word");
    assert.ok(gone >= 1.5 && gone <= 5.5, "the dots went " + gone + " s after the last word");

    // motion: a reader who asked for less
    for (const [, page] of pages) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    stop = writing(id, again);
    await onEvery(pages, () => !!document.querySelector(".sentdots"), "the dots, with less motion");
    for (const [name, page] of pages){
      const at = await seat(page, id);
      standing(at, name + " with less motion");
      assert.equal(at.dots.animation, "none", name + ": the dots blink for a reader who asked for less motion");
    }
    await stop();
    stop = null;
    assert.equal((await call("agent", "POST", "/reply?box=" + id, "Done.")).status, 200);
    // the pages' own errors; the files the fixture's copy of the board does not carry (its fonts,
    // hover-labels.js) and its folder check answer a page's load with a 404 or a 400, which is the
    // copy's and no part of this
    const own = (problems: string[]) => problems.filter(p => !p.startsWith("console: Failed to load resource"));
    assert.deepEqual(own(mac.problems), []);
    assert.deepEqual(own(phone.problems), []);
  } finally {
    if (stop) await stop();
    await mac.page.close();
    await phone.page.close();
  }
});
