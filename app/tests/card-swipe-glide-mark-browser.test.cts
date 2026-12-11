// Delivered under the newest bubble stays drawn while a phone card glides in or out after a swipe.
//
// On the iPhone the word dropped out for the whole glide that follows the finger's lift, on the card
// coming in and on the card going out, and came back the moment the card landed; while the finger
// dragged the card it was drawn. The glide was a transition of the card's transform, which the
// iPhone's WebKit runs on its own, apart from the page; the drag is the page writing two numbers on
// each card, --card-swipe-x and --card-swipe-z, that the transform is made of. The glide now eases
// those two numbers, so each of its frames is drawn as a drag frame is. The page's own record of
// the word never changed in the glide (the word on show stays Delivered from the drag to the
// landing), so this checks both: no transform transition runs on a swiping card, the two numbers
// carry the glide on its .24s curve, and the word stands under the bubble at every reading.
//
// The harness is tests/compose-cdp-fixture.cts: a browser already running (CHROME_CDP_URL,
// http://127.0.0.1:9223 for the shared test Chrome), one background tab, silenced, closed at the
// end, and its own copy of the board with the startup sound and PostHog off. Nothing here launches,
// activates or brings a browser forward. CARD_GLIDE_PORT puts the copy board on that port and the
// next one.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

// the phone the word was seen missing on: 375 by 812 at 3x, touch
const PHONE = { width: 375, height: 812, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
type Tab = Awaited<ReturnType<typeof fixture.open>>;
let tab: Tab;
let answered = "", waiting = "";

// a message the reader sends from a page (a browser's send carries an Origin; one without it is an agent's)
async function send(id: string, text: string) {
  const r = await fetch(fixture.origin() + `/send?box=${id}`, { method: "POST", body: text, headers: { Origin: fixture.origin() } });
  assert.equal(r.status, 200);
}
// the lane's agent takes what waits on the card and answers it
async function answer(id: string, text: string) {
  let ack = "";
  for (let i = 0; i < 50 && !ack; i++) {
    const claim = await (await fetch(fixture.origin() + "/wait?project=facilitator&timeout=0&agent=fixture")).json();
    if (claim.box === id && claim.ack) ack = claim.ack;
    else await fixture.settle(100);
  }
  assert.ok(ack, "the agent never took the card's message");
  assert.equal((await fixture.api(`/ack?project=facilitator&token=${encodeURIComponent(ack)}`, "")).status, 200);
  assert.equal((await fixture.api(`/reply?box=${id}`, text)).status, 200);
}

before(async () => {
  if (process.env.CARD_GLIDE_PORT) {
    const port = Number(process.env.CARD_GLIDE_PORT);
    require("./fixture-auth.cts").freePortPair = async () => port;
  }
  await fixture.start();
  await fixture.api("/settings", JSON.stringify({ usagecounts: "0" }));
  await fixture.clearLane();
  // a card whose last word is the agent's, and one whose newest message is the reader's, saved by
  // the board and not yet taken: Delivered stands under its bubble
  answered = (await fixture.api("/create?project=facilitator", "Spring vegetable garden notes")).body.id;
  await send(answered, "Okay, what else is up?");
  await answer(answered, "Next up is the shed roof. The new boards would go on over the old tar and the gutter would move to the back wall, with the old frame left standing for now.");
  waiting = (await fixture.api("/create?project=facilitator", "Omni card nine")).body.id;
  await send(waiting, "right, but did the talk also cover the water pipe for the far beds");
  await answer(waiting, "Yes. The planting notes cover that bed too and keep your point: the pipe comes first once the ground is soft enough to dig using a spade.");
  await send(waiting, "Could you list the bigger jobs still left briefly like what is going on with each");
  tab = await fixture.open("/m", PHONE, { quiet: true });
});
after(async () => {
  if (tab) await tab.page.close().catch(() => {});
  await fixture.stop();
});

// where things stand on the card with the word, read in the page
function reading(id: string) {
  return tab.page.evaluate(card => {
    const box = document.getElementById("box-" + card)!;
    const bubble = [...box.querySelectorAll(".answered.sent")].at(-1) as HTMLElement | undefined;
    const word = bubble ? getComputedStyle(bubble, "::after") : null;
    const moving = box.classList.contains("cardswipe");
    return {
      t: performance.now(), moving, shown: selectedId,
      mark: bubble ? bubble.dataset.mark || "" : "(no bubble)",
      drawn: word ? word.content + " " + word.opacity + " " + word.visibility : "",
      x: moving ? new DOMMatrix(getComputedStyle(box).transform).m41 : 0,
      runs: document.getAnimations()
        .filter(a => (a.effect as KeyframeEffect | null)?.target?.matches?.(".box.cardswipe"))
        .map(a => (a as CSSTransition).transitionProperty).sort(),
    };
  }, id);
}

// a swipe from one card to the other, as a finger makes it, with the card that has the word read in
// the drag and from the lift until the card has landed
async function swipe(from: string, to: string) {
  await tab.page.evaluate(id => browse(id), from);
  await fixture.until(tab.page, id => selectedId === id && !document.querySelector(".box.cardswipe"), "the card to be on show", 10000, from);
  await fixture.settle(600);
  const dir = await tab.page.evaluate(id => cardStepTarget(1)?.id === id ? 1 : cardStepTarget(-1)?.id === id ? -1 : 0, to);
  assert.notEqual(dir, 0, "the two cards are not neighbours");
  const at = await tab.page.evaluate(() => {
    const r = document.querySelector("article.box.sel")!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 120 };
  });
  const cdp = await tab.page.createCDPSession();
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  // a finger going left brings the next card, going right the one before
  const step = -dir * 15;
  await touch("touchStart", at.x, at.y);
  const dragged = [];
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", at.x + step * i, at.y);
    await fixture.settle(16);
    dragged.push(await reading(waiting));
  }
  await touch("touchEnd", at.x + step * 10, at.y);
  const glide = [];
  const lift = Date.now();
  while (Date.now() - lift < 700) glide.push(await reading(waiting));
  await cdp.detach();
  return { dragged, glide, landed: await tab.page.evaluate(() => selectedId) };
}

for (const [name, way] of [["coming in", "in"], ["going out", "out"]] as const) {
  test(`Delivered stays drawn on the card ${name} through the glide after the lift`, async () => {
    const { dragged, glide, landed } = way === "in" ? await swipe(answered, waiting) : await swipe(waiting, answered);
    assert.equal(landed, way === "in" ? waiting : answered, "the swipe did not turn the card");
    // the first move only decides that the finger is swiping; every move after it carries the card
    assert.ok(dragged.slice(1).every(r => r.moving), `the drag did not move the card with the word: ${JSON.stringify(dragged)}`);
    const gliding = glide.filter(r => r.moving);
    assert.ok(gliding.length >= 5, `too few readings of the glide: ${gliding.length}`);
    // the word is on show under the bubble in the drag, every reading of the glide and once landed
    for (const r of [...dragged, ...glide]) {
      assert.equal(r.mark, "Delivered", `the word left the bubble at ${JSON.stringify(r)}`);
      assert.equal(r.drawn, '"Delivered" 1 visible', `the word is not drawn at ${JSON.stringify(r)}`);
    }
    // the glide is the page easing the drag's two numbers, never a transform transition the browser
    // runs on its own
    const runs = [...new Set(gliding.flatMap(r => r.runs))].sort();
    assert.deepEqual(runs, ["--card-swipe-x", "--card-swipe-z"], `the glide runs on ${JSON.stringify(runs)}`);
    // and it is the same glide: from where the finger left the card, on one way only, to rest for the
    // card coming in and out of sight for the card going out, inside the .24s run
    const xs = gliding.map(r => Math.abs(r.x));
    const off = Math.abs(dragged[dragged.length - 1].x);
    if (way === "in") {
      assert.ok(xs[0] > 20 && xs[0] <= off + 0.5, `the glide did not start from the finger's place: ${xs[0]} after ${off}`);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i] <= xs[i - 1] + 0.5, `the card went back at ${i}: ${xs}`);
      const rest = gliding.find(r => Math.abs(r.x) < 1);
      assert.ok(rest && rest.t - gliding[0].t < 320, `the card coming in did not come to rest within the run: ${xs}`);
    } else {
      assert.ok(xs[0] >= off - 0.5, `the glide did not start from the finger's place: ${xs[0]} after ${off}`);
      for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1] - 0.5, `the card came back at ${i}: ${xs}`);
      assert.ok(xs[xs.length - 1] > PHONE.width * 0.9, `the card going out did not leave: ${xs}`);
    }
  });
}
