// The links sheet's replay before the links have arrived.
//
// The report pinned here: the sheet draws its slider and its play button as
// soon as it opens, and the answer from /links/all comes a moment later. A
// step taken in that moment (the slider moved, play pressed) read the reading
// that was not there yet, and threw. Until the links arrive the replay has
// nothing to step through, so it does nothing, and once they arrive it works.
//
// The sheet's own files are given to the page here, since the fixture board
// does not serve them, and the links are held back by the sheet's own fetch
// option until the check lets them through.
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or closes a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, settle, until, open } = fixture;
const ROOT: string = path.resolve(__dirname, "..");
const read: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("the slider and play do nothing, and throw nothing, until the links arrive", async () => {
  const { page, problems } = await open("/", DESKTOP);
  try {
    await page.addStyleTag({ content: read("graph.css") });
    await page.addScriptTag({ content: read("graph-force.js") });
    await page.addScriptTag({ content: read("graph.js") });
    // three cards and two links, handed over when the check says so
    await page.evaluate(() => {
      const day = 86400, t0 = 1790000000;
      const answer = {
        now: t0 + 9 * day,
        cards: ["a", "b", "c"].map((id, i) => ({ id, title: "Card " + id, project: "facilitator", section: "doing",
          made: t0 + i * day, changed: t0 + i * day, branch: null, status: null })),
        links: [{ from: "b", to: "a", ts: t0 + day, agent: "claude" }, { from: "c", to: "b", ts: t0 + 2 * day, agent: "claude" }],
      };
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      window.releaseLinks = release;
      LinkGraph.open({
        lanes: [{ id: "facilitator", name: "facilitator" }],
        fetch: async () => { await held; return { status: 200, ok: true, json: async () => answer } as Response; },
      });
    });
    assert.equal(await page.evaluate(() => LinkGraph.isOpen()), true, "the sheet did not open");
    assert.equal(await page.evaluate(() => LinkGraph.peek()), null, "the links had arrived");

    // the slider is moved and play is pressed while the links are still on their way
    await page.evaluate(() => {
      const slider = document.querySelector<HTMLInputElement>(".lg-slider")!;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector<HTMLButtonElement>(".lg-play")!.click();
    });
    await settle(300);
    assert.deepEqual(problems.filter(problem => problem.startsWith("pageerror")), [],
      "a step before the links arrived threw");

    // the links arrive, and the replay steps through them
    await page.evaluate(() => window.releaseLinks!());
    await until(page, () => !!LinkGraph.peek(), "the links to arrive", 10000);
    await page.evaluate(() => {
      const slider = document.querySelector<HTMLInputElement>(".lg-slider")!;
      slider.value = "1";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const peeked = await page.evaluate(() => { const p = LinkGraph.peek()!; return { step: p.step, steps: p.steps }; });
    assert.deepEqual(peeked, { step: 1, steps: 2 }, "the replay did not step once the links had arrived");
    assert.deepEqual(problems.filter(problem => problem.startsWith("pageerror")), []);
  } finally {
    await page.close();
  }
});
