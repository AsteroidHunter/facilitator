// The sign under the reader's last message while the card's agent is writing
// words for it, on the Mac board and on the phone at once, on a card the lane
// holds, with the board told of the words as the operator tells it (POST
// /agent-typing, test_agent_typing.py has the operator's side). Both show a
// turning symbol, a word and an ellipsis, as "✻ Drafting …", and the same word
// for the same answer.
//
//   placed    it stands in a row of its own under the newest bubble, whose
//             word (Delivered, Read) stays, in the owner's measures: its top 22
//             under the bubble's foot, its foot over the typing row's line by
//             11.9625 on the Mac and 17 on the phone, and 7 in from the seat's
//             left on the Mac, 5 on the phone, each in the page's own pixel
//             and at the Mac stage's scale. it covers no bubble; the bubbles
//             move up together by its row, and the seat's foot, the typing row
//             and the scroll of the answer stay where they were. on both pages
//             it reads the symbol, a space, a word of the list, a space and an
//             ellipsis and nothing more, in #660000 at 12, its symbol turning
//             and its word still. it takes no pointer, no keys and no focus,
//             and a screen reader is not read it
//   word      the Mac board's two faces of the card and the phone show the
//             same word, the one the answer's name picks (typingAnswer), and
//             the next answer shows the pick for its own name on both
//   sends     a message sent from the Mac board's own row and one from the
//             phone's, while it shows, are seated above it: the sign stays
//             under the newest bubble and does not move, through the flight too,
//             and keeps its word
//   others    a card of the same lane with a message waiting, which its agent
//             is not writing on, shows none
//   reply     the reply landing takes it away on both pages, and words after
//             it bring none back, nor does a word under that claim coming late,
//             once the card is claimed again
//   gap       with no word more, it goes a short while after the last one
//   motion    one style for every reader: with less motion asked for, the
//             symbol still turns on both pages
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or brings a browser forward.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, clearLane, open, shot, pickDesktopCard, pickPhoneCard, lay, origin } = fixture;
const LANE = "facilitator";
// the owner's measures, in the page's own pixel: under the bubble, over the typing row's line, in from the seat's left
const MEASURES = { mac: { under: 22, over: 11.9625, inset: 7 }, phone: { under: 22, over: 17, inset: 5 } };
const WORDS = ["Facilitating", "Drafting", "Atomizing", "Triaging", "Rubber-ducking", "Inking", "Juggling",
  "Tentacling", "Octotasking", "Divvying", "Chunking", "Dovetailing", "Triangulating", "Sanity-checking",
  "Cherry-picking", "Forking", "Spawning", "Matchmaking", "Tag-teaming", "Load-balancing", "Multiplexing",
  "Swarming", "Ringmastering", "Quarterbacking", "Masterminding", "Conducting", "Grokking", "Spitballing",
  "Whiteboarding", "Scaffolding", "Scribbling", "Grasping", "Nine-braining", "Stage-managing"];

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

// every page at once, so a short showing of the sign on one is not missed while another is waited for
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
    const dots = wrap.querySelector(".sentsign") as HTMLElement | null;
    const row = box.querySelector(".bottombar");
    const view = box.querySelector(".replyview");
    const last = bubbles[bubbles.length - 1] as HTMLElement | undefined;
    return {
      kinds: kids.map(n => n.matches(".sentsign") ? "sign" : n.classList.contains("answered") ? "bubble" : "other"),
      // the screen's pixels to the page's own (the Mac board's stage is drawn smaller than
      // the window at most sizes), and the page's own pixel, --u, read off the room the
      // newest bubble keeps under its foot, 17 of them
      k: last ? last.getBoundingClientRect().width / last.offsetWidth : 1,
      u: last ? parseFloat(getComputedStyle(last).marginBottom) / 17 : 1,
      bubbles: bubbles.map(rect),
      words: bubbles.map(n => n.textContent),
      wrap: rect(wrap),
      inset: parseFloat(getComputedStyle(wrap).paddingLeft),
      row: row ? rect(row) : null,
      scroll: view ? view.scrollTop : null,
      mark: last ? getComputedStyle(last, "::after").content : null,
      dots: dots ? {
        ...rect(dots), height: dots.getBoundingClientRect().height,
        kind: dots.className, text: dots.textContent, color: getComputedStyle(dots).color,
        size: parseFloat(getComputedStyle(dots).fontSize),
        animation: getComputedStyle(dots.firstElementChild!).animationName,
        still: getComputedStyle(dots).animationName,
        pointer: getComputedStyle(dots).pointerEvents, hidden: dots.getAttribute("aria-hidden"),
        keys: dots.tabIndex >= 0, focused: document.activeElement === dots,
      } : null,
      // a sign anywhere but this card, its large face and on the Mac its small one, and
      // the phone's old dots anywhere at all
      elsewhere: [...document.querySelectorAll(".sentsign")].filter(d => !box.contains(d) &&
        !(typeof miniEls !== "undefined" && miniEls[cardId] && miniEls[cardId].box.contains(d))).length,
      oldDots: document.querySelectorAll(".sentdots").length,
    };
  }, id);
}
// the word each sign on a page reads, the large face's and on the Mac the small one's
function signWords(page: any): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll(".sentsign")].map(n => {
    const m = /^\S+ (\S+) …$/u.exec(n.textContent || "");
    return m ? m[1] : "";
  }));
}
// the word the answer the card's agent is writing picks, as card-logic.js on the page works
// it out from the card and the name of its last reply, which /state gives as the pages read it
async function pick(page: any, id: string): Promise<string> {
  const b = (await call("agent", "GET", "/state")).body.boxes.find((one: any) => one.id === id);
  assert.ok(b, "no card " + id);
  return page.evaluate((card: { id: string; replyId: string }) => typingWordFor(typingAnswer(card)),
                       { id: b.id, replyId: b.replyId || "" });
}
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 0.5, `${what}: ${a} against ${b}`);
function same(a: any, b: any, what: string){
  for (const side of ["top", "bottom", "left", "right"]) near(a[side], b[side], what + " " + side);
}
// the sign as it stands on the Mac board (mac) or the phone: its row, its place and its look
function standing(at: any, what: string, mac: boolean){
  assert.equal(at.kinds[at.kinds.length - 1], "sign", what + ": the sign is not the last in the seat");
  const last = at.bubbles[at.bubbles.length - 1];
  const want = mac ? MEASURES.mac : MEASURES.phone, step = at.u * at.k;
  near(at.dots.top - last.bottom, want.under * step, what + ": the sign's distance under the newest bubble");
  near(at.row.top - at.dots.bottom, want.over * step, what + ": the sign's gap over the typing row's line");
  near(at.dots.left, at.wrap.left + at.inset * at.k + want.inset * step, what + ": the sign's left");
  assert.ok(at.dots.bottom <= at.wrap.bottom + 0.5, what + ": the sign stands out of the seat");
  for (const b of at.bubbles) assert.ok(at.dots.top >= b.bottom - 0.5 || at.dots.bottom <= b.top + 0.5, what + ": a bubble is covered");
  assert.match(String(at.mark), /Delivered|Read/, what + ": the word under the newest bubble went");
  assert.equal(at.dots.kind, "sentsign", what);
  const m = /^([·✢✳✶✻✽])\uFE0E? (\S+) …$/u.exec(at.dots.text);
  assert.ok(m, what + ": not the symbol, a space, a word, a space and an ellipsis: " + JSON.stringify(at.dots.text));
  assert.ok(WORDS.includes(m[2]), what + ": " + m[2] + " is not one of the words");
  assert.equal(at.dots.color, "rgb(102, 0, 0)", what);
  near(at.dots.size, 12 * at.u, what + ": the sign's type");
  near(at.dots.height, 15 * step, what + ": the sign's line");
  assert.equal(at.dots.still, "none", what + ": the sign moves as a whole");
  assert.equal(at.dots.animation, "none", what + ": the symbol has a motion of the sheet's");
  assert.equal(at.oldDots, 0, what + ": the old three dots");
  assert.equal(at.dots.pointer, "none", what);
  assert.equal(at.dots.hidden, "true", what);
  assert.equal(at.dots.keys, false, what);
  assert.equal(at.dots.focused, false, what);
}

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("the sign on the Mac board and the phone, from the first word to the reply", async t => {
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
      assert.equal(before[name].dots, null, name + ": a sign before any word");
    }

    // placed: the first words
    stop = writing(id, ack);
    const shown: Record<string, any> = {};
    for (const [name, page] of pages){
      await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentsign`),
                  name + ": the sign to come", 8000, id);
      await settle(400);   // the seat's band follows the row the sign takes
      const at = shown[name] = await seat(page, id);
      standing(at, name, page === mac.page);
      assert.equal(at.elsewhere, 0, name + ": a sign on another card");
      // its row of its own: the bubbles move up together by it, and the seat's foot,
      // the typing row and the answer stay
      const lift = before[name].bubbles[0].top - at.bubbles[0].top;
      assert.ok(lift > 0, name + ": the bubbles did not make room for the sign");
      at.bubbles.forEach((b: any, i: number) => {
        near(before[name].bubbles[i].top - b.top, lift, name + ": bubble " + i + " moved apart from the others");
        near(before[name].bubbles[i].bottom - b.bottom, lift, name + ": bubble " + i + " changed its height");
      });
      near(at.wrap.bottom, before[name].wrap.bottom, name + ": the seat's foot moved");
      same(at.row, before[name].row, name + ": the typing row moved");
      assert.equal(at.scroll, before[name].scroll, name + ": the answer scrolled");
      t.diagnostic(name + " sign " + JSON.stringify({ ...at.dots, lift, k: at.k, u: at.u }));
    }
    // on both pages the symbol turns, and the word stays as it turns
    for (const [name, page] of pages){
      const turns: string[] = [];
      for (let i = 0; i < 16; i++){
        turns.push(await page.evaluate(() => document.querySelector(".sentsign")!.textContent!));
        await settle(90);
      }
      const symbols = new Set(turns.map(text => text.split(" ")[0]));
      assert.ok(symbols.size >= 3, name + ": the symbol did not turn: " + [...symbols].join(" "));
      assert.equal(new Set(turns.map(text => text.slice(text.indexOf(" ")))).size, 1, name + ": the word changed as the symbol turned");
    }
    // word: the card's large face and small one on the Mac and its face on the phone show one
    // word, the one this answer picks
    const first = await pick(mac.page, id);
    assert.ok(WORDS.includes(first));
    assert.equal(await pick(phone.page, id), first, "the phone works out another word for the answer");
    const [macWords, phoneWords] = await Promise.all(pages.map(([, page]) => signWords(page)));
    assert.ok(macWords.length >= 1, "the Mac shows no word");
    assert.deepEqual([...new Set(macWords)], [first], "the card's faces on the Mac show other words: " + macWords.join(","));
    assert.deepEqual(phoneWords, [first], "the phone shows another word than the Mac board");
    t.diagnostic("the first answer's word: " + first);
    const elsewhere = await mac.page.evaluate((otherId: string) => {
      const box = document.querySelector("#box-" + otherId);
      return { built: !!box, waiting: !!(box && box.querySelector(".sentwrap .answered")),
               dots: !!(box && box.querySelector(".sentsign")) };
    }, other);
    assert.deepEqual(elsewhere, { built: true, waiting: true, dots: false }, "the card nobody is writing on");
    await shot(mac.page, "agent-typing-mac-1");
    await shot(phone.page, "agent-typing-phone-1");

    // sends: one from the Mac board's own row, one from the phone's, while the sign shows
    for (const [name, page, words] of [["the Mac board", mac.page, "Also the title row"],
                                       ["the phone", phone.page, "And the spacing under it, please"]] as const){
      await lay(page, words);
      const sent = page.waitForResponse((answer: any) => new URL(answer.url()).pathname === "/send");
      const dotsAt: any[] = [];
      await page.keyboard.press("Enter");
      for (let i = 0; i < 16; i++){ dotsAt.push((await seat(page, id)).dots); await settle(50); }
      assert.equal((await sent).status(), 200, name + ": the send did not land");
      for (const at of dotsAt){
        assert.ok(at, name + ": the sign went in the send's flight");
        same(at, shown[name].dots, name + ": the sign moved in the send's flight");
      }
    }
    for (const [name, page] of pages){
      await until(page, (cardId: string) => {
        const text = document.querySelector(`#box-${cardId} .sentwrap`)!.textContent || "";
        return text.includes("Also the title row") && text.includes("And the spacing under it, please");
      }, name + ": both later messages to stand at the foot", 15000, id);
      await settled(page, id, name);   // the later bubbles' words come in and they join
      const at = await seat(page, id);
      standing(at, name + " after two more sends", page === mac.page);
      same(at.dots, shown[name].dots, name + ": the sign moved after the sends");
      const word = (text: string) => text.slice(text.indexOf(" "));
      assert.equal(word(at.dots.text), word(shown[name].dots.text), name + ": the word changed with the sends");
      same(at.row, before[name].row, name + ": the typing row moved after the sends");
      assert.ok(at.words.join(" ").includes("And the spacing under it, please"));
    }
    await shot(mac.page, "agent-typing-mac-2");
    await shot(phone.page, "agent-typing-phone-2");

    // reply: the answer lands, and words after it bring nothing back
    assert.equal((await call("agent", "POST", "/reply?box=" + id, "The cards line up now.")).status, 200);
    await onEvery(pages, () => !document.querySelector(".sentsign"), "the sign to go with the reply");
    await settle(2500);
    const said = await stop();
    stop = null;
    assert.ok(said.includes(409), "the board took a word after the reply");
    for (const [name, page] of pages){
      const at = await seat(page, id);
      assert.equal(at.dots, null, name + ": a sign after the reply");
      assert.equal(at.elsewhere, 0, name);
    }
    await shot(mac.page, "agent-typing-mac-3");
    await shot(phone.page, "agent-typing-phone-3");

    // late: the card claimed again, and the old claim's word coming a second late shows nothing
    assert.equal((await call("person", "POST", "/send?box=" + id, "One more thing")).status, 200);
    const again = await claim(id);
    assert.equal(await typed(id, ack), 409, "a word under the claim the reply ended was taken");
    await settle(1500);
    for (const [name, page] of pages) assert.equal((await seat(page, id)).dots, null, name + ": a late word brought the sign back");

    // gap: one word, then none. it is the next answer's, and both pages show the word
    // that answer picks
    assert.equal(await typed(id, again), 200);
    const from = Date.now();
    await onEvery(pages, () => !!document.querySelector(".sentsign"), "the sign for one word");
    // read at once: the sign stands only a short while after the one word
    const [macNext, phoneNext] = await Promise.all(pages.map(([, page]) => signWords(page)));
    const next = await pick(mac.page, id);
    assert.equal(await pick(phone.page, id), next, "the phone works out another word for the next answer");
    assert.deepEqual([...new Set(macNext)], [next], "the Mac board does not show the next answer's word");
    assert.deepEqual(phoneNext, [next], "the phone does not show the next answer's word");
    t.diagnostic("the next answer's word: " + next);
    await onEvery(pages, () => !document.querySelector(".sentsign"), "the sign to go after the last word");
    const gone = (Date.now() - from) / 1000;
    t.diagnostic("the sign went " + gone.toFixed(1) + " s after the one word");
    assert.ok(gone >= 1.5 && gone <= 5.5, "the sign went " + gone + " s after the last word");

    // motion: a reader who asked for less
    for (const [, page] of pages) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    stop = writing(id, again);
    await onEvery(pages, () => !!document.querySelector(".sentsign"), "the sign, with less motion");
    for (const [name, page] of pages){
      await settle(400);
      const at = await seat(page, id);
      standing(at, name + " with less motion", page === mac.page);
      const seen = new Set<string>();
      for (let i = 0; i < 30; i++){
        seen.add(await page.evaluate(() => document.querySelector(".sentsign .sym")!.textContent!));
        await settle(120);
      }
      assert.ok(seen.size >= 3 && !seen.has("●"), name + ": the symbol turns for a reader who asked for less motion: " + [...seen].join(" "));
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
