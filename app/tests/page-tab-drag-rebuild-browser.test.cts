// A tab grabbed on the typed page while the bar is drawn again under the grip.
//
// The report pinned here: a repaint with a different set of tabs lands between
// a tab's mousedown and the first sideways move past the lock distance. The
// move starts the slide, finds the grabbed tab is no longer in the bar, ends
// the drag quietly, and the handler went on to read the mode of a drag that
// was gone, and threw. A drag that ends there ends the move too, and the next
// grab on the new bar works as any grab does.
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or closes a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, settle, until, open } = fixture;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

const grip: (page: ComposeCdpPage) => Promise<{ x: number; y: number }> = page =>
  page.$eval("#tabbar .ptab:not(.draft)", el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });

test("a slide that finds the bar drawn again under it ends quietly", async () => {
  const { page, problems } = await open("/page", DESKTOP);
  try {
    await until(page, () => document.querySelectorAll("#tabbar .ptab:not(.draft)").length >= 2,
      "the project tabs to be drawn", 15000);
    const from = await grip(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => tabDrag && tabDrag.mode), null, "the grab did not start a drag");

    // the bar is drawn again with every tab new, as a repaint with a changed
    // set of tabs does, while the button is still held
    await page.evaluate(() => {
      document.getElementById("tabbar")!.dataset.sig = "";
      renderTabs(lastState);
    });
    await page.mouse.move(from.x + 30, from.y, { steps: 3 });
    await page.mouse.up();
    await settle(100);
    assert.equal(await page.evaluate(() => tabDrag), null, "the drag outlived its grip");
    assert.deepEqual(problems.filter(problem => problem.startsWith("pageerror")), [],
      "the slide threw when the bar was drawn again under it");

    // the next grab, on the new bar, slides the tab as it always did
    const again = await grip(page);
    await page.mouse.move(again.x, again.y);
    await page.mouse.down();
    await page.mouse.move(again.x + 30, again.y, { steps: 3 });
    assert.equal(await page.evaluate(() => tabDrag && tabDrag.mode), "reorder", "the next grab did not slide");
    await page.mouse.up();
    await until(page, () => !document.querySelector("#tabbar .ptab.dragging"), "the tab to settle", 5000);
    assert.deepEqual(problems.filter(problem => problem.startsWith("pageerror")), []);
  } finally {
    await page.close();
  }
});
