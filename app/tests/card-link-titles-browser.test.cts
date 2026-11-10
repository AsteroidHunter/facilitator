// A link to a card, written before the card was renamed, on the Mac board and on the phone page.
//
// What is checked, in a browser that is already running (the harness is
// tests/compose-cdp-fixture.cts: every tab is made in the background and nothing
// here launches, activates or closes a browser):
//  - a reply and the reader's own message that name a card by [[its title]] draw the title the
//    card has now: once the card is renamed, the same words read its new title, with no reload;
//  - the link keeps the card's id, so it opens the same card, and another card given the old
//    title changes nothing;
//  - a card in the Bin reads the title as typed, and its new title again once it is restored;
//  - a waiting title and a title in code stay as typed;
//  - the words the board keeps, and their refs, are exactly as they were written.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, until, card, clearLane, api, open, shot, settle, pickDesktopCard, pickPhoneCard } = fixture;

// the harness copies a fixed list of the page files, and the Mac board's hover labels are not
// on it, so the board answers that one script with a 404 in every tab
const NOT_COPIED = /status of 404/;

interface Surface {
  name: string;
  kind: string;
  viewport: import("puppeteer-core").Viewport;
  route: (id: string) => string;
  pick: (page: ComposeCdpPage, id: string) => Promise<void>;
}
const SURFACES: Surface[] = [
  { name: "the Mac board", kind: "mac", viewport: DESKTOP, route: () => "/", pick: pickDesktopCard },
  { name: "the phone page", kind: "phone", viewport: PHONE, route: id => `/m?box=${id}`, pick: pickPhoneCard },
];

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

const REPLY = "article.box.sel .reply";
const SENT = "article.box.sel .sentwrap";
const texts = (page: ComposeCdpPage, where: string) =>
  page.evaluate(selector => [...document.querySelectorAll(selector)].map(n => n.textContent), where);
const ids = (page: ComposeCdpPage, where: string) =>
  page.evaluate(selector => [...document.querySelectorAll<HTMLElement>(selector)].map(n => n.dataset.card || ""), where);
// every link the reply and the sent message draw reads this title
const reads = (page: ComposeCdpPage, title: string, what: string) =>
  until(page, ([reply, sent, want]) => {
    const all = [...document.querySelectorAll(reply + " .cardlink"), ...document.querySelectorAll(sent + " .cardlink")];
    return all.length === 2 && all.every(n => n.textContent === want);
  }, what, 15000, [REPLY, SENT, title] as const);

const WORDS = ["xqta", "xqtb"];
let made = 0;

for (const surface of SURFACES) {
  test(`${surface.name}: a link written before a rename reads the card's new title, with no reload`, async () => {
    await clearLane();
    const w = WORDS[made++];
    const old = `${w} show the agent download while it runs`;
    const renamed = `${w} Chrome to Electron transition UI for downloads`;
    const target = await card(old, "Where the download shows.");
    const replyText = `Start with [[${old}]], then [[${w} not made yet]].\n\nWritten in code it stays: \`[[${old}]]\``;
    const source = await card(`${w} roof repair`, replyText);
    const message = `And see [[${old}]] please`;
    assert.equal((await api(`/send?box=${source}`, message)).status, 200);
    const { page, problems } = await open(surface.route(source), surface.viewport, { setting: "1" });
    try {
      await surface.pick(page, source);
      await reads(page, old, "the reply and the sent message to draw the link");
      assert.deepEqual(await texts(page, `${REPLY} .cardwait`), [`${w} not made yet`]);
      assert.deepEqual(await texts(page, `${REPLY} code`), [`[[${old}]]`]);
      await settle(1300);   // the sent bubble has landed
      await shot(page, `${surface.kind}-1-before`);

      // the card is renamed: the same words read its new title, with no reload
      assert.equal((await api(`/title?box=${target}`, renamed)).status, 200);
      await reads(page, renamed, "the links to read the new title");
      assert.deepEqual(await ids(page, `${REPLY} .cardlink, ${SENT} .cardlink`), [target, target],
        "the link no longer opens the card it named");
      assert.deepEqual(await texts(page, `${REPLY} .cardwait`), [`${w} not made yet`], "the waiting title changed");
      assert.deepEqual(await texts(page, `${REPLY} code`), [`[[${old}]]`], "the title in code changed");
      await settle(300);
      await shot(page, `${surface.kind}-2-renamed`);

      // another card is given the old title: the link stays the renamed card's
      await card(old);
      await settle(1500);
      await reads(page, renamed, "the links to keep the renamed card's title");
      assert.deepEqual(await ids(page, `${REPLY} .cardlink, ${SENT} .cardlink`), [target, target]);

      // in the Bin the title reads as typed, and restored it reads the title the card has
      assert.equal((await api(`/bin?box=${target}`)).status, 200);
      await reads(page, old, "the links to read the title as typed while the card is in the Bin");
      assert.equal((await api(`/bin/restore?box=${target}`)).status, 200);
      await reads(page, renamed, "the links to read the new title once the card is restored");

      // and the words the board keeps are as they were written
      const state: BrowserFixtureBoardState = await (await fetch(fixture.origin() + "/state")).json();
      const kept = state.boxes.find(entry => entry.id === source)!;
      assert.equal(kept.replyFull, replyText);
      assert.deepEqual(kept.replyRefs, { [old]: target, [`${w} not made yet`]: "" });
      assert.deepEqual(kept.pendingTexts, [message]);
      assert.deepEqual(kept.pendingRefs, [{ [old]: target }]);
      // the folder picker asks whether the board trusts the fixture's own temp folder, which is no
      // folder a project is made in, and is answered 400: nothing to do with links. any other
      // request answered 400 is a fault
      const refused = await page.evaluate(() => performance.getEntriesByType("resource")
        .filter(entry => (entry as PerformanceResourceTiming).responseStatus === 400)
        .map(entry => new URL(entry.name).pathname).filter(where => where !== "/trust"));
      assert.deepEqual(refused, []);
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note) && !/status of 400/.test(note)), []);
    } finally {
      await page.close();
    }
  });
}
