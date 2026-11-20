// A card turns grey the moment a message is sent to it, on the phone page and on the Mac board, and the
// reading of the board that was asked for before the board had the message does not turn it yellow again
// when it is finally drawn seconds later (sendHolds in card-logic.js).
//
// BROWSER TEST. It connects to a Chrome already running with a remote debugging port (CHROME_CDP_URL,
// http://127.0.0.1:9222 by default) and makes every tab it needs in the background, silenced
// (tests/compose-cdp-fixture.cts, open with quiet); nothing here launches, activates or closes a browser,
// and the tabs this file made are closed at its end. The board is the harness's invented one on a free port.
//
// A slow reading is played for real: the board builds its answer for it at once, before the send, and the
// page is handed that answer only when the test lets it, as a reading that took seconds over a slow link is.
// The colour the page draws from is cardState of the card in each reading as the page takes it (holdFlags),
// which is written down from the press on; the list's own row for the card is read too.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, origin, settle, until, api, card, clearLane, open, pickDesktopCard, pickPhoneCard, editorOn, lay } = fixture;

type Page = import("puppeteer-core").Page;
// the harness copies a fixed list of the page files, so a few the page asks for are answered 404, and the folder
// picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

interface Slow { next: boolean; caught: number; release: (() => void) | null; send: "pass" | "refuse" | "offline"; lag: number }
// a page whose next reading of the board is answered late, and whose sends are answered, refused or not
// reached, on the test's say
async function steer(page: Page): Promise<Slow> {
  const slow: Slow = { next: false, caught: 0, release: null, send: "pass", lag: 0 };
  await page.setRequestInterception(true);
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    // the refusal comes after a moment, so the card can be seen grey while the send is out
    if (path === "/send" && slow.send === "refuse")
      return void setTimeout(() => request.respond({ status: 409, contentType: "application/json",
        body: JSON.stringify({ error: "refused for the test" }) }).catch(() => {}), 900);
    if (path === "/send" && slow.send === "offline") return void request.abort("connectionrefused").catch(() => {});
    const reading = path === "/m/state" || path === "/state";
    // every reading of the board is asked for late: it leaves, and the board builds its answer, after the lag
    if (slow.lag && reading) return void setTimeout(() => request.continue().catch(() => {}), slow.lag);
    if (!slow.next || !reading) return void request.continue().catch(() => {});
    slow.next = false;
    slow.caught++;
    (async () => {
      const answered = await fetch(request.url());   // built now, before whatever the test does next
      const body = Buffer.from(await answered.arrayBuffer());
      await new Promise<void>(resolve => { slow.release = resolve; });
      await request.respond({ status: answered.status, contentType: answered.headers.get("content-type") || "application/json", body }).catch(() => {});
    })();
  });
  return slow;
}

// what each reading the page takes says of the card, after the hold has had its say: written down from now on
async function watch(page: Page, id: string) {
  await page.evaluate(card => {
    const win = window as unknown as { __seen: (string | undefined)[]; holdFlags: (state: ReadingBoxes) => ReadingBoxes };
    interface ReadingBoxes { boxes: { id: string }[] }
    win.__seen = [];
    const was = win.holdFlags;
    win.holdFlags = state => {
      const out = was(state);
      const b = out && out.boxes && out.boxes.find(x => x.id === card);
      win.__seen.push(b ? cardState(b as never) : undefined);
      return out;
    };
  }, id);
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
// the next reading the page takes after this point, which is the slow one when it is let go
async function drawn(page: Page, before: number, what: string) {
  await until(page, n => (window as unknown as { __seen: string[] }).__seen.length > n, what, 15000, before);
}
const colour = (page: Page, id: string) => page.evaluate(card => cardState(lastState.boxes.find(b => b.id === card)!), id);
// the card's own row in the list as the page drew it: the class its colour is
const rowClass = (page: Page, id: string) => page.evaluate(card => {
  const row = document.querySelector(`.trow[data-id="${card}"]`);
  return row ? ["yours", "queuedc", "working"].filter(c => row.classList.contains(c)) : null;
}, id);
const heldNow = (page: Page) => page.evaluate(() => Object.keys(sendHolds));

const SURFACES = [
  { name: "Mac", viewport: DESKTOP, route: () => "/", pick: pickDesktopCard, opts: { quiet: true } },
  { name: "phone", viewport: PHONE, route: (id: string) => `/m?box=${id}`, pick: pickPhoneCard, opts: { quiet: true, fakeViewport: true } },
] as const;

// a card that waits on the reader, on screen, with words in its row and a slow reading caught on its way
async function ready(surface: (typeof SURFACES)[number], title: string) {
  await clearLane();
  const id = await card(title, "A reply to answer.");
  const opened = await open(surface.route(id), surface.viewport, surface.opts);
  const { page, problems } = opened;
  await surface.pick(page, id);
  await editorOn(page);
  if (surface.name === "phone") await page.evaluate(() => { if (drawerOpen()) closeDrawer(); });
  await until(page, card => cardState(lastState.boxes.find(b => b.id === card)!) === "yours", "the card to wait on the reader", 15000, id);
  const slow = await steer(page);
  await watch(page, id);
  await lay(page, "Hello, are you there?");
  return { page, problems, id, slow };
}
// the reading is asked for before the send, so the board builds it with the card still waiting on the reader
async function catchReading(page: Page, slow: Slow) {
  slow.next = true;
  await page.evaluate(() => { poll(); });
  const deadline = Date.now() + 5000;
  while (!slow.release && Date.now() < deadline) await settle(30);
  assert.ok(slow.release, "no reading was caught on its way");
}
async function sendIt(page: Page) {
  const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
  await page.keyboard.press("Enter");
  return sent;
}
// the list drawn, for the row to be read: the phone's comes out from the side
async function listShown(surface: (typeof SURFACES)[number], page: Page) {
  if (surface.name === "phone") {
    await page.evaluate(() => { if (!drawerOpen()) document.getElementById("tikbtn")!.click(); });
    await until(page, () => drawerOpen() && document.querySelectorAll("#tiklist .tikpane .trow").length > 0, "the card list out", 10000);
    await settle(500);
  }
}

for (const surface of SURFACES) {
  test(`${surface.name}: the card is grey from the press, a reading asked for before the board had the message does not turn it yellow, and the next one has the last word`, async () => {
    const { page, problems, id, slow } = await ready(surface, `Grey from the press, ${surface.name}`);
    try {
      await catchReading(page, slow);
      const sent = await sendIt(page);
      assert.equal(sent.status(), 200, "the board did not take the message");
      // the board has the message and the page has its answer; the reading asked before it is still on its way
      assert.equal(await colour(page, id), "queued", "the card was not grey once the message was sent");
      await listShown(surface, page);
      assert.deepEqual(await rowClass(page, id), ["queuedc"], "the card's row was not grey in the list");
      await settle(600);
      const before = (await seen(page)).length;
      slow.release!();
      // the slow reading is drawn now; it is the board as it was before the message
      await drawn(page, before, "the slow reading to be drawn");
      await settle(300);
      assert.ok(!(await seen(page)).includes("yours"), "a reading turned the card yellow after the send: " + JSON.stringify(await seen(page)));
      assert.equal(await colour(page, id), "queued");
      // the reading asked after the message is the board's own word, grey too, and the page lets go of its hold
      await page.evaluate(() => { poll(); });
      await until(page, () => Object.keys(sendHolds).length === 0, "the grey to be handed back to the board", 15000);
      assert.equal(await colour(page, id), "queued");
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally { await page.close(); }
  });

  test(`${surface.name}: the agent's answer arriving before the slow reading shows the card yellow in the end`, async () => {
    const { page, problems, id, slow } = await ready(surface, `Answered before the slow reading, ${surface.name}`);
    try {
      await catchReading(page, slow);
      assert.equal((await sendIt(page)).status(), 200);
      assert.equal(await colour(page, id), "queued");
      // the agent takes the message, reads it and answers it while the slow reading is still out
      // (a message an earlier case left on its own card is answered first, so it is not the one handed over)
      for (let turn = 0; turn < 6; turn++) {
        const got: { box: string; ack: string } = await (await fetch(`${origin()}/wait?project=facilitator&timeout=15&agent=greyhold`)).json();
        assert.ok(got.box, "the agent was handed nothing");
        assert.equal((await api(`/ack?project=facilitator&token=${got.ack}`)).status, 200);
        assert.equal((await api(`/reply?box=${got.box}`, "Here is the answer.")).status, 200);
        if (got.box === id) break;
      }
      const before = (await seen(page)).length;
      slow.release!();
      await drawn(page, before, "the slow reading to be drawn");
      await page.evaluate(() => { poll(); });
      await until(page, card => cardState(lastState.boxes.find(b => b.id === card)!) === "yours", "the card to show the agent's answer", 15000, id);
      assert.deepEqual(await heldNow(page), []);
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally { await page.close(); }
  });

  test(`${surface.name}: a send the board refuses turns the card yellow again at once`, async () => {
    const { page, problems, id, slow } = await ready(surface, `Refused, ${surface.name}`);
    try {
      slow.send = "refuse";
      const sent = sendIt(page);
      await settle(300);
      assert.equal(await colour(page, id), "queued", "the card was not grey while the send was out");
      assert.equal((await sent).status(), 409);
      await until(page, card => cardState(lastState.boxes.find(b => b.id === card)!) === "yours" &&
        Object.keys(sendHolds).length === 0, "the refused send to give the card back", 10000, id);
      assert.equal(await colour(page, id), "yours");
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note) && !/409/.test(note)), []);
    } finally { await page.close(); }
  });
}

test("phone: while the board cannot be reached and the send keeps being tried, the card stays grey whatever a reading says", async () => {
  const surface = SURFACES[1];
  const { page, problems, id, slow } = await ready(surface, "Offline, phone");
  try {
    slow.send = "offline";
    await page.keyboard.press("Enter");
    await until(page, () => (JSON.parse(localStorage.getItem("pendops") || "[]") as unknown[]).length > 0, "the send to be kept", 5000);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => { poll(); });
      await settle(900);
      assert.equal(await colour(page, id), "queued", "the card went yellow while the send was still being tried");
    }
    assert.deepEqual(await heldNow(page), [id]);
    assert.ok(!(await seen(page)).includes("yours"), JSON.stringify(await seen(page)));
    assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note) && !/ERR_|Failed to load/.test(note)), []);
  } finally { await page.close(); }
});

// ---- the arrows after a send (the repro of the arrows jumping to a card just replied to) ----

// eight cards waiting on the reader, newest turn first as the reader's board lists them, Y8 on top, then three the reader wrote on earlier
async function lane() {
  await clearLane();
  await api("/settings", JSON.stringify({ waitnewest: "1" }));
  const yellow: string[] = [], grey: string[] = [];
  const stamp = Date.now().toString(36);
  for (let n = 1; n <= 8; n++) {
    const id = (await api("/create?project=facilitator", `Arrows ${stamp} Y${n}`)).body.id;
    await api(`/reply?box=${id}`, `An answer on Y${n}.`);
    yellow.push(id);
    await settle(40);
  }
  for (let n = 1; n <= 3; n++) {
    const id = (await api("/create?project=facilitator", `Arrows ${stamp} G${n}`)).body.id;
    await api(`/reply?box=${id}`, `An answer on G${n}.`);
    await settle(40);
    await api(`/send?box=${id}`, `My earlier message on G${n}`);
    grey.push(id);
    await settle(40);
  }
  return { yellow, grey, all: [...yellow, ...grey] };
}
async function chord(page: Page, key: string) {
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await page.keyboard.press(key as import("puppeteer-core").KeyInput);
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
}

for (const surface of SURFACES) {
  test(`${surface.name}: after a reply on the second card, with the board's readings four seconds late, control+shift+left and right never land back on the sent card`, async () => {
    const cards = await lane();
    const { page, problems } = await open(surface.route(cards.yellow[6]), surface.viewport, surface.opts);
    try {
      await until(page, ids => !!lastState && ids.every(id => lastState.boxes.some(b => b.id === id)), "the cards on the page", 20000, cards.all);
      const target = cards.yellow[6];   // Y7, second from the top
      await surface.pick(page, target);
      await editorOn(page);
      if (surface.name === "phone") await page.evaluate(() => { if (drawerOpen()) closeDrawer(); });
      const slow = await steer(page);
      await settle(300);
      slow.lag = 4000;   // from here on the page's readings take four seconds to come back, as the phone's often do over Tailscale
      await lay(page, "a reply on Y7");
      await page.keyboard.press("Enter");
      // the keys after a send land on the page, not in the row
      if (surface.name === "phone") await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await settle(600);
      assert.equal(await colour(page, target), "queued", "the card was not grey with the board's reading still on its way");
      await chord(page, "ArrowLeft");
      await settle(500);
      await chord(page, "ArrowRight");
      await settle(500);
      const first = await page.evaluate(() => selectedId);
      assert.notEqual(first, target, "the right arrow landed back on the card just sent on");
      assert.equal(first, cards.yellow[5], "the right arrow did not land on the next card in line");
      // the late readings come, up to the one asked after the board had the message, which ends the grey
      // the page held (the card's ball is "me" from the press, so it cannot tell a reading came): nothing moves under the reader
      await until(page, () => Object.keys(sendHolds).length === 0, "the late reading", 20000);
      await settle(400);
      assert.equal(await page.evaluate(() => selectedId), cards.yellow[5], "the late reading moved the reader");
      slow.lag = 0;
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally { await page.close(); }
  });
}
