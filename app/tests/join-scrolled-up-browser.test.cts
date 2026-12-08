// A join that comes while the person has scrolled the waiting messages' seat up with a finger (the phone, the keyboard up):
// the seat stays where the finger left it, as the join starts and as it lands. The join took the seat for one a
// bubble has just come into and sent it to its end, then went there again as it landed. Every card and message
// below is invented. The harness is tests/compose-cdp-fixture.cts: a browser that is already running, connected to.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");
const { PHONE, settle, until, clearLane, open, pickPhoneCard, origin } = fixture;
const LANE = "facilitator";
const made = new Set<string>();
async function call(who: "agent" | "person", method: string, route: string, body?: string): Promise<any> {
  const headers: Record<string, string> = who === "person" ? { Origin: origin(), "Sec-Fetch-Site": "same-origin" } : {};
  const answer = await fetch(origin() + route, { method, body, headers });
  return { status: answer.status, body: await answer.json().catch(() => null) };
}
async function send(id: string, words: string) { assert.equal((await call("person", "POST", "/send?box=" + id, words)).status, 200); }
async function reply(id: string, words: string) { assert.equal((await call("agent", "POST", "/reply?box=" + id, words)).status, 200); }
async function create(title: string): Promise<string> { const made = await call("agent", "POST", "/create?project=" + LANE, title); return made.body.id; }
async function read(id: string) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const got = (await call("agent", "GET", `/wait?project=${LANE}&agent=opus&timeout=10`)).body;
    if (!got || !got.box) continue;
    assert.equal((await call("agent", "POST", `/ack?project=${LANE}&token=${got.ack}`)).status, 200);
    if (got.box !== id) { await reply(got.box, "Answered."); continue; }
    return;
  }
  throw new Error("never handed " + id);
}
before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("on the phone with the keyboard up a join that comes while the seat is scrolled up leaves the seat where it was", async () => {
  for (const one of made) await reply(one, "Answered.");
  made.clear();
  await clearLane();
  const id = await create("Modernized music widget");
  made.add(id);
  await reply(id, "The widget shows the cover, the song and the artist on one row, with play and skip beside them.");
  // a message an agent sent stands apart from the person's own, so it stays a bubble of its own over the join
  assert.equal((await call("agent", "POST", "/send?box=" + id, "From the other agent: the clock mock is on its own card now, " +
    "with the covers, the controls and the sliders for the sizes you asked for, on the phone and on the Mac.")).status, 200);
  await send(id, "Also, have another subagent on a nested card draw how the clock could look on the phone and on the " +
    "Mac, with a few kinds of covers and controls, and give me sliders for the sizes.");
  await read(id);
  await send(id, "On a second nested card tell me: can agents dim the lights or the screen for me while I read, and " +
    "what would that take on the Mac and the phone?");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await settle(2500);
    await tab.page.evaluate((cardId: string) => {
      (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
      (window as any).__keyboard.set(340);
    }, id);
    await until(tab.page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap.scrolls`), "seat scrolls", 15000, id);
    await settle(1500);
    // the finger takes the seat to its start, and the frames are read from there
    await tab.page.evaluate((cardId: string) => {
      const w = window as any, seat = document.querySelector(`#box-${cardId} .sentwrap`) as HTMLElement;
      seat.scrollTop = 0;
      const oldest = seat.querySelector(".answered") as HTMLElement;
      const t0 = performance.now();
      w.__f = [];
      const tick = () => {
        w.__f.push({ t: Math.round(performance.now() - t0), top: seat.scrollTop, head: oldest.getBoundingClientRect().top,
          joining: !!seat.querySelector(".sentgoo"), count: [...seat.children].filter(n => n.classList.contains("answered")).length });
        if (performance.now() - t0 < 9000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, id);
    await settle(400);
    // the agent reads the second message: it says Read like the one above it, and the two join
    assert.equal((await call("agent", "GET", `/fresh?project=${LANE}&held=1`)).status, 200);
    await settle(9000);
    const f: { t: number; top: number; head: number; joining: boolean; count: number }[] = await tab.page.evaluate(() => (window as any).__f);
    const first = f.findIndex(x => x.joining);
    const show = () => JSON.stringify(f.slice(Math.max(0, first - 1), first + 60).map(x => [x.t, Math.round(x.top), Math.round(x.head * 10) / 10]));
    assert.ok(first > 0, "the two waiting messages never joined: " + JSON.stringify(f.at(-1)));
    assert.ok(f[first - 1].count === f.at(-1)!.count + 1 && !f.at(-1)!.joining, "the join did not land as one bubble: " + show());
    for (let i = first - 1; i < f.length; i++) {
      assert.ok(f[i].top <= 1, `the seat went to ${Math.round(f[i].top)} from where the finger left it (0) at ${f[i].t} ms: ` + show());
      assert.ok(Math.abs(f[i].head - f[first - 1].head) <= 1.5,
        `the oldest bubble moved ${(f[i].head - f[first - 1].head).toFixed(1)}px at ${f[i].t} ms: ` + show());
    }
  } finally { await tab.page.close(); }
});

// the seat scrolls only a little (27 px) with the keyboard up, and the joined bubble fits in it: the seat is told it fits
// before the join is read, so it stops scrolling as the join starts and nothing moves at the landing
test("on the phone with the keyboard up a join the seat then fits in does not move the bubble at the landing", async () => {
  for (const one of made) await reply(one, "Answered.");
  made.clear();
  await clearLane();
  const id = await create("Send animation check");
  made.add(id);
  await send(id, "Where did the old slide of a sent message go? It was changed a few days back and so only today do " +
    "I notice how odd it now is.");
  await read(id);
  await send(id, "Clunky and jittery");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await settle(2500);
    await tab.page.evaluate((cardId: string) => {
      (document.querySelector(`#box-${cardId} .compose textarea`) as HTMLElement).focus();
      (window as any).__keyboard.set(340);
    }, id);
    await until(tab.page, (cardId: string) => !!document.querySelector(`#box-${cardId} .sentwrap.scrolls`), "seat scrolls", 15000, id);
    await settle(1500);
    await tab.page.evaluate((cardId: string) => {
      const w = window as any, seat = document.querySelector(`#box-${cardId} .sentwrap`) as HTMLElement;
      seat.scrollTop = 0;
      const t0 = performance.now();
      w.__f = [];
      const tick = () => {
        const bubbles = [...seat.children].filter(n => n.classList.contains("answered"));
        const head = bubbles[0] as HTMLElement | undefined;
        w.__f.push({ t: Math.round(performance.now() - t0), face: head ? head.getBoundingClientRect().top : null,
          joining: !!seat.querySelector(".sentgoo"), count: bubbles.length });
        if (performance.now() - t0 < 7000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, id);
    await settle(400);
    assert.equal((await call("agent", "GET", `/fresh?project=${LANE}&held=1`)).status, 200);
    await settle(7000);
    const f: { t: number; face: number | null; joining: boolean; count: number }[] = await tab.page.evaluate(() => (window as any).__f);
    const first = f.findIndex(x => x.joining);
    assert.ok(first > 0, "the two waiting messages never joined: " + JSON.stringify(f.at(-1)));
    assert.ok(f.at(-1)!.count === f[first - 1].count - 1 && !f.at(-1)!.joining, "the join did not land as one bubble");
    // from the join's first frame to the end the joined bubble does not move: a jump down at the landing, as the
    // join's layer goes, slides back up
    let step = 0, at = 0;
    for (let i = first + 1; i < f.length; i++) if (f[i].face !== null && f[i - 1].face !== null){
      const d = Math.abs((f[i].face as number) - (f[i - 1].face as number));
      if (d > step){ step = d; at = f[i].t; }
    }
    assert.ok(step <= 1.5, `the joined bubble moved ${step.toFixed(1)}px in one frame at ${at} ms`);
  } finally { await tab.page.close(); }
});
