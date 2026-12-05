// The typing sign before every reply, on the Mac board and on the phone, read off
// the real pages: a reply an agent posts itself (POST /reply, for a worker's result
// or a card outside its turn) used to land at once with no sign, while the
// operator's own reply, posted after its words came in, had the sign standing. The
// board now takes every reply through one step (server.py, _reply_sign_step), so a
// reply posted either way shows the sign for the same minimum before it lands.
// test_reply_sign.py is the board's side, and agent-typing-dots-unit.test.cts how
// the pages read what the board names.
//
//   agent     a reply the agent posts under its claim, with no word of /agent-typing
//             before it: the sign comes on both pages first, stands for most of the
//             board's minimum with the reply not yet on the card, and goes with the
//             reply landing, which the page turns to as it does for the operator's
//   no claim  a reply on a card the lane has not taken (a worker's result) does the
//             same
//   quick     two replies in a row on one card share one sign and one wait, land in
//             the order they came, and the sign is gone after them
//   operator  a reply after the operator's words have kept the sign standing for the
//             minimum lands at once, as it did before
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already running,
// every tab made in the background and silenced before it loads (quiet). Nothing
// here launches, activates or brings a browser forward.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, clearLane, open, pickDesktopCard, pickPhoneCard, origin } = fixture;
const LANE = "facilitator";
const MINIMUM = 1500;   // the board's REPLY_SIGN_MIN, in ms

// a call as the lane's agent makes it (the unlocked copy reads no Origin as an agent), or as
// the board's own page sends the person's words
async function call(who: "agent" | "person", method: string, route: string, body?: string): Promise<any> {
  const headers: Record<string, string> = who === "person" ? { Origin: origin(), "Sec-Fetch-Site": "same-origin" } : {};
  const answer = await fetch(origin() + route, { method, body, headers });
  return { status: answer.status, body: await answer.json().catch(() => null) };
}
// a card with the person's words waiting on it
async function waiting(title: string, words: string): Promise<string> {
  const id = (await call("agent", "POST", "/create?project=" + LANE, title)).body.id;
  assert.equal((await call("person", "POST", "/send?box=" + id, words)).status, 200);
  return id;
}
// the lane's agent takes the card, as the operator hands it over: the claim's receipt
async function claim(id: string): Promise<string> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline){
    const got = (await call("agent", "GET", `/wait?project=${LANE}&agent=opus&timeout=10`)).body;
    if (!got || !got.box) continue;
    assert.equal((await call("agent", "POST", `/ack?project=${LANE}&token=${got.ack}`)).status, 200);
    if (got.box === id) return got.ack;
    assert.equal((await call("agent", "POST", "/reply?box=" + got.box, "Answered.")).status, 200);
  }
  throw new Error("the lane was never handed " + id);
}
// a reply posted, with how long the board took to answer it
async function post(id: string, words: string, ack = ""): Promise<{ status: number; took: number }> {
  const started = Date.now();
  const answer = await call("agent", "POST", `/reply?box=${id}` + (ack ? "&claim=" + ack : ""), words);
  return { status: answer.status, took: Date.now() - started };
}

// one read of a page: the sign standing on the card, and the words of its reply
type Sample = { at: number; sign: boolean; reply: string };
function read(cardId: string): { sign: boolean; reply: string } {
  const box = document.querySelector("#box-" + cardId);
  const reply = box ? box.querySelector(".reply") as HTMLElement | null : null;
  return { sign: !!(box && box.querySelector(".sentwrap > .sentsign")), reply: reply ? reply.dataset.raw || "" : "" };
}
function watch(page: any, id: string){
  const seen: Sample[] = [];
  let on = true;
  const loop = (async () => {
    while (on) seen.push({ at: Date.now(), ...(await page.evaluate(read, id)) });
  })();
  return async () => { on = false; await loop; return seen; };
}
// when the sign was first on show, when each of the words first was, and when the sign went
function times(seen: Sample[], words: string){
  const sign = seen.find(s => s.sign);
  const reply = seen.find(s => s.reply.includes(words));
  const gone = reply ? seen.find(s => s.at >= reply.at && !s.sign) : undefined;
  return { sign: sign ? sign.at : null, reply: reply ? reply.at : null, gone: gone ? gone.at : null };
}

// every tab this file makes, closed again at the end: the browser is left as it was found
const opened: any[] = [];
before(async () => { await fixture.start(); });
after(async () => {
  for (const page of opened) await page.close().catch(() => {});
  await fixture.stop();
});

// no script of the pages threw (the console's failed loads of files the copy board does not carry
// are not theirs)
function noErrors(tabs: readonly { problems: string[] }[]){
  for (const tab of tabs) assert.deepEqual(tab.problems.filter(p => p.startsWith("pageerror")), []);
}
// the pages of a check, shut when it ends, so each check has the browser's connections to the board to itself
async function shut(tabs: readonly { page: any }[]){
  for (const tab of tabs) await tab.page.close().catch(() => {});
}
// both pages on the card, its message at the foot, as they stand before any word
async function both(id: string) {
  const mac = await open("/", DESKTOP, { quiet: true });
  opened.push(mac.page);
  const phone = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  opened.push(phone.page);
  await pickDesktopCard(mac.page, id);
  await pickPhoneCard(phone.page, id);
  const pages = [["the Mac board", mac.page], ["the phone", phone.page]] as const;
  for (const [name, page] of pages){
    await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap .answered`),
                name + ": the person's message to stand at the card's foot", 15000, id);
  }
  await settle(800);   // the word under the bubble comes in on its own run
  return { pages, tabs: [mac, phone] };
}

test("a reply the agent posts itself shows the sign first on both pages, then lands with it", async t => {
  await clearLane();
  const id = await waiting("Own reply", "Can you look at how the cards line up?");
  const ack = await claim(id);
  const { pages, tabs } = await both(id);
  try {
    const words = "The answer the agent wrote itself.";
    const stops = pages.map(([, page]) => watch(page, id));
    const sent = await post(id, words, ack);
    await settle(1500);
    const seen = await Promise.all(stops.map(stop => stop()));
    assert.equal(sent.status, 200);
    assert.ok(sent.took >= MINIMUM - 100, "the reply landed before the sign's minimum: " + sent.took + " ms");
    assert.ok(sent.took < MINIMUM + 1500, "the reply waited longer than it should: " + sent.took + " ms");
    for (const [i, [name]] of pages.entries()){
      const at = times(seen[i], words);
      t.diagnostic(name + " " + JSON.stringify(at));
      assert.ok(at.sign !== null, name + ": the sign never showed");
      assert.ok(at.reply !== null, name + ": the reply never showed");
      assert.ok(at.sign! < at.reply!, name + ": the reply showed before the sign");
      // the sign stood most of the minimum with no reply on the card: it is a sign, and not a flash
      assert.ok(at.reply! - at.sign! >= MINIMUM * 0.6, name + ": the sign stood only " + (at.reply! - at.sign!) + " ms");
      assert.ok(at.gone !== null, name + ": the sign did not go with the reply");
      assert.equal(seen[i].filter(s => s.reply.includes(words) && s.at < at.sign!).length, 0, name);
    }
    noErrors(tabs);
  } finally {
    await shut(tabs);
  }
});

test("a reply on a card the lane has not taken, a worker's result, shows the sign too", async t => {
  await clearLane();
  const id = await waiting("Worker result", "Is the work finished?");
  const { pages, tabs } = await both(id);
  try {
    const words = "Worker result: the work is finished.";
    const stops = pages.map(([, page]) => watch(page, id));
    const sent = await post(id, words);
    await settle(1500);
    const seen = await Promise.all(stops.map(stop => stop()));
    assert.equal(sent.status, 200);
    assert.ok(sent.took >= MINIMUM - 100, "the reply landed before the sign's minimum: " + sent.took + " ms");
    for (const [i, [name]] of pages.entries()){
      const at = times(seen[i], words);
      t.diagnostic(name + " " + JSON.stringify(at));
      assert.ok(at.sign !== null && at.reply !== null && at.sign < at.reply, name + ": no sign before the reply");
      assert.ok(at.reply! - at.sign! >= MINIMUM * 0.6, name + ": the sign stood only " + (at.reply! - at.sign!) + " ms");
      assert.ok(at.gone !== null, name + ": the sign did not go with the reply");
    }
    noErrors(tabs);
  } finally {
    await shut(tabs);
  }
});

test("two quick replies in a row share one sign and one wait, and land in order", async t => {
  await clearLane();
  const id = await waiting("Quick replies", "Tell me twice.");
  const { pages, tabs } = await both(id);
  try {
    const stops = pages.map(([, page]) => watch(page, id));
    const started = Date.now();
    const first = post(id, "First answer.");
    await settle(250);
    const second = post(id, "Second answer.");
    const [a, b] = await Promise.all([first, second]);
    const total = Date.now() - started;
    // the pages read the board at most once a second, so the second reply's reading, and the sign
    // closing after it, come a little later than the replies themselves
    await settle(3000);
    const seen = await Promise.all(stops.map(stop => stop()));
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.ok(total < MINIMUM + 1000, "the second reply waited a minimum of its own: " + total + " ms");
    const state = (await call("agent", "GET", "/state")).body.boxes.find((one: any) => one.id === id);
    assert.equal(state.replies, 2);
    assert.equal(state.reply, "Second answer.", "the replies landed in the wrong order");
    for (const [i, [name]] of pages.entries()){
      const at = times(seen[i], "Second answer.");
      t.diagnostic(name + " " + JSON.stringify(at));
      assert.ok(at.sign !== null && at.reply !== null && at.sign < at.reply, name + ": no sign before the replies");
      assert.ok(at.gone !== null, name + ": the sign did not go after the replies");
      assert.equal(seen[i][seen[i].length - 1].sign, false, name + ": a sign left standing after the replies");
    }
    noErrors(tabs);
  } finally {
    await shut(tabs);
  }
});

test("an operator's reply after its words kept the sign standing for the minimum lands at once", async () => {
  await clearLane();
  const id = await waiting("Operator reply", "A question for the operator's agent.");
  const ack = await claim(id);
  const { pages, tabs } = await both(id);
  try {
    const words = "The operator's answer, after a long message.";
    // the operator's word that the agent is writing, about every 700 ms, for longer than the minimum
    let on = true;
    const saying = (async () => {
      while (on){
        await call("agent", "POST", `/agent-typing?box=${id}&claim=${ack}`);
        await settle(700);
      }
    })();
    try {
      for (const [name, page] of pages)
        await until(page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentsign`),
                    name + ": the sign to come", 8000, id);
      await settle(MINIMUM + 300);
      const sent = await post(id, words, ack);
      assert.equal(sent.status, 200);
      assert.ok(sent.took < 500, "an operator's reply was held after its sign had stood: " + sent.took + " ms");
    } finally {
      on = false;
      await saying;
    }
    for (const [name, page] of pages)
      await until(page, (cardId: string) => !document.querySelector(`#box-${cardId} .sentsign`),
                  name + ": the sign to go with the reply", 8000, id);
    noErrors(tabs);
  } finally {
    await shut(tabs);
  }
});
