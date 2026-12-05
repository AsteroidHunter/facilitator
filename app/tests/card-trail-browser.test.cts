// Back and forward through the cards a window has shown, on the Mac board and on the phone page.
//
// What is checked, in a browser that is already running (the harness is
// tests/compose-cdp-fixture.cts: every tab is made in the background and nothing here
// launches, activates or closes a browser; each tab this file made is closed at its end):
//  - a card shown from the list and two cards opened by a click or tap on a [[title]] in a reply
//    are three steps, kept in the window's sessionStorage;
//  - cardTrailBack and cardTrailForward show the card before and after, add no step, keep a
//    draft in the card's row, and the readings cardTrailCanBack and cardTrailCanForward agree;
//  - a card moved to Deferred opens in its section, as a link to it opens it;
//  - a card in the Bin is passed over, and is a step again once restored;
//  - a reload of the page keeps the steps;
//  - going back and then opening another card drops the steps ahead.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, card, clearLane, api, open, shot } = fixture;

// the harness copies a fixed list of the page files, and the Mac board's hover labels are not
// on it, so the board answers that one script with a 404 in every tab; the folder picker is
// not on it either, and its question about the fixture's own folder is answered 400
const NOT_COPIED = /status of 404|status of 400/;
const KEY = "facilitator-card-trail";

interface Surface {
  name: string;
  viewport: import("puppeteer-core").Viewport;
  route: string;
  touch: boolean;
}
const SURFACES: Surface[] = [
  { name: "the Mac board", viewport: DESKTOP, route: "/", touch: false },
  { name: "the phone page", viewport: PHONE, route: "/m", touch: true },
];

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

// the card the page is showing as picked
const shown = (page: ComposeCdpPage) =>
  page.evaluate(() => document.querySelector("article.box.sel")?.id.replace(/^box-/, "") || "");
const trail = (page: ComposeCdpPage) =>
  page.evaluate(key => JSON.parse(sessionStorage.getItem(key) || "null"), KEY);
const readings = (page: ComposeCdpPage) =>
  page.evaluate(() => ({ back: cardTrailCanBack(), forward: cardTrailCanForward() }));
async function press(page: ComposeCdpPage, surface: Surface, selector: string) {
  const at = await page.evaluate(where => {
    const node = document.querySelector(where);
    if (!node) return null;
    node.scrollIntoView({ block: "center" });
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }, selector);
  assert.ok(at, "nothing to press at " + selector);
  if (surface.touch) await page.touchscreen.tap(at!.x, at!.y);
  else await page.mouse.click(at!.x, at!.y);
}
async function onCard(page: ComposeCdpPage, id: string, what: string) {
  await until(page, want => document.querySelector("article.box.sel")?.id === "box-" + want, what, 10000, id);
}
async function go(page: ComposeCdpPage, way: "back" | "forward", want: string) {
  const opened = await page.evaluate(to => (to === "back" ? cardTrailBack() : cardTrailForward()), way);
  assert.equal(opened, true, way + " opened no card");
  await onCard(page, want, way + " to show the card " + want);
}
let made = 0;
const WORDS = ["xtra", "xtrb", "xtrc", "xtrd", "xtre", "xtrf"];

for (const surface of SURFACES) {
  test(`${surface.name}: back and forward step through the cards shown`, async () => {
    await clearLane();
    const w = WORDS[made++];
    const third = await card(`${w} third card`, "The end of the line.");
    const second = await card(`${w} second card`, `Then [[${w} third card]].`);
    const first = await card(`${w} first card`, `Start with [[${w} second card]].`);
    const { page, problems } = await open(surface.route, surface.viewport);
    try {
      await until(page, id => typeof els !== "undefined" && !!lastState.boxes.find(b => b.id === id),
        "the cards to reach the page", 15000, first);
      // the first card is shown as a row in the list shows it, and the window starts there
      await page.evaluate(id => select(id), first);
      await onCard(page, first, "the first card to show");
      await page.evaluate(([key, id]) => sessionStorage.setItem(key, JSON.stringify({ steps: [id], at: 0 })), [KEY, first] as const);
      await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"), "the first card's link", 15000);

      // a link in each reply opens the next card
      await press(page, surface, "article.box.sel .reply .cardlink");
      await onCard(page, second, "the link to open the second card");
      await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"), "the second card's link", 15000);
      await press(page, surface, "article.box.sel .reply .cardlink");
      await onCard(page, third, "the link to open the third card");
      assert.deepEqual(await trail(page), { steps: [first, second, third], at: 2 });
      assert.deepEqual(await readings(page), { back: true, forward: false });

      // a draft in the third card's row is kept through going back and forward
      await page.evaluate(id => {
        const row = els[id].ta;
        row.value = "words kept while away";
        row.dispatchEvent(new Event("input", { bubbles: true }));
        row.blur();
      }, third);
      const focusBefore = await page.evaluate(() => document.activeElement?.tagName || "");

      await go(page, "back", second);
      assert.deepEqual(await trail(page), { steps: [first, second, third], at: 1 });
      assert.deepEqual(await readings(page), { back: true, forward: true });
      await go(page, "back", first);
      assert.deepEqual(await readings(page), { back: false, forward: true });
      assert.equal(await page.evaluate(() => cardTrailBack()), false, "back at the first step opened a card");
      assert.equal(await shown(page), first);
      await go(page, "forward", second);
      await go(page, "forward", third);
      assert.equal(await page.evaluate(() => cardTrailForward()), false, "forward at the last step opened a card");
      assert.deepEqual(await trail(page), { steps: [first, second, third], at: 2 }, "back and forward added steps");
      assert.equal(await page.evaluate(id => els[id].ta.value, third), "words kept while away");
      assert.equal(await page.evaluate(() => document.activeElement?.tagName || ""), focusBefore,
        "going back and forward moved the focus");
      await shot(page, `trail-${surface.touch ? "phone" : "mac"}-steps`);

      // a card moved to Deferred opens in its section, as a link to it does
      const view = await page.evaluate(() => curView());
      assert.equal((await api(`/park?box=${second}&v=1`)).status, 200);
      await until(page, id => !!lastState.boxes.find(b => b.id === id)?.parked, "the page to read the second card deferred", 15000, second);
      await go(page, "back", second);
      assert.equal(await page.evaluate(() => curView()), "deferred", "the deferred card opened outside its section");
      await go(page, "forward", third);
      assert.equal(await page.evaluate(() => curView()), view);

      // a card in the Bin is passed over and kept in its place
      assert.equal((await api(`/bin?box=${first}`)).status, 200);
      await until(page, id => !lastState.boxes.some(b => b.id === id), "the page to read the first card gone", 15000, first);
      await go(page, "back", second);
      assert.deepEqual(await readings(page), { back: false, forward: true }, "a card in the Bin counted as a step back");
      assert.equal((await api(`/bin/restore?box=${first}`)).status, 200);
      await until(page, id => lastState.boxes.some(b => b.id === id), "the page to read the first card back", 15000, first);
      assert.deepEqual(await readings(page), { back: true, forward: true }, "a restored card is not a step again");
      assert.deepEqual(await trail(page), { steps: [first, second, third], at: 1 });

      // a reload keeps the steps. the harness empties localStorage on every load, so the card
      // the page last showed is put back where the page keeps it, as a real reload finds it
      await page.evaluateOnNewDocument(id => { try { localStorage.setItem("selbox", id); } catch (error) {} }, second);
      await page.reload({ waitUntil: "domcontentloaded" });
      await until(page, () => typeof lastState !== "undefined" && lastState !== null, "the page to read the board again", 20000);
      await onCard(page, second, "the reload to show the card the window stood on");
      await settle(300);
      assert.deepEqual(await trail(page), { steps: [first, second, third], at: 1 }, "the reload lost the steps");
      assert.deepEqual(await readings(page), { back: true, forward: true });
      await go(page, "forward", third);

      // going back and then opening another card drops the steps ahead
      await go(page, "back", second);
      await page.evaluate(id => select(id), first);
      await onCard(page, first, "the first card to show from the list");
      assert.deepEqual(await trail(page), { steps: [first, second, first], at: 2 });
      assert.deepEqual(await readings(page), { back: true, forward: false });

      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally {
      await page.close();
    }
  });

  test(`${surface.name}: back to a card in another project switches to that project`, async () => {
    await clearLane();
    const w = WORDS[made++];
    const here = await card(`${w} card that names another project's`, "See [[A card in the other lane]].");
    const { page, problems } = await open(surface.route, surface.viewport);
    try {
      await until(page, id => typeof els !== "undefined" && !!lastState.boxes.find(b => b.id === id),
        "the card to reach the page", 15000, here);
      // the fixture's lanes have folders nobody has said they trust, and the question about them
      // is no part of this check
      await page.evaluate("trustedProjects.add('pastureland'); trustedProjects.add('facilitator')");
      await page.evaluate(id => select(id), here);
      await onCard(page, here, "the card to show");
      await page.evaluate(([key, id]) => sessionStorage.setItem(key, JSON.stringify({ steps: [id], at: 0 })), [KEY, here] as const);
      await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"), "the card's link", 15000);
      await press(page, surface, "article.box.sel .reply .cardlink");
      await onCard(page, "1.1", "the link to open the other project's card");
      assert.equal(await page.evaluate(() => activeProject), "pastureland");
      assert.deepEqual(await trail(page), { steps: [here, "1.1"], at: 1 }, "the switch was more than one step");
      await go(page, "back", here);
      assert.equal(await page.evaluate(() => activeProject), "facilitator", "back did not switch the project");
      await go(page, "forward", "1.1");
      assert.equal(await page.evaluate(() => activeProject), "pastureland", "forward did not switch the project");
      assert.deepEqual(await trail(page), { steps: [here, "1.1"], at: 1 });
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally {
      await page.close();
    }
  });
}
