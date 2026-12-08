// A card named in a message by [[its exact title]], on the Mac board and on the phone page.
//
// What is checked, in a browser that is already running (the harness is
// tests/compose-cdp-fixture.cts: every tab is made in the background and nothing
// here launches, activates or closes a browser):
//  - a reply and a sent message that name a card draw its title as a link in the card-link
//    purple-blue, with no underline, hovered or not, readable on the ground it stands on;
//    a title no card has yet is drawn fainter, as no link, and pressing it opens nothing; it is
//    a link that opens the card as soon as a card is given that title, or named to it;
//  - a click (the Mac) or a tap (the phone) on it opens that card;
//  - the link still opens the same card after the card is renamed, and after another card is
//    given the old title;
//  - typing [[ in the row, in the plain row and in the formatted one, opens a list of card
//    titles; the arrows, Enter and Tab pick, Escape shuts it, and none of them send, walk on or
//    leave the row while the list stands; a pick writes [[Title]]; a tap on a row picks it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, ROW, settle, until, card, clearLane, api, open, shot,
        pickDesktopCard, pickPhoneCard, lay, rowRead } = fixture;

// the harness copies a fixed list of the page files, and the Mac board's hover labels are not
// on it, so the board answers that one script with a 404 in every tab
const NOT_COPIED = /status of 404/;
const INK = "rgb(85, 53, 204)";   // #5535CC, the card-link ink
const SHOWN = ".cardlinkpick:not([hidden]) .cardlinkrow";

interface Surface {
  name: string;
  viewport: import("puppeteer-core").Viewport;
  route: (id: string) => string;
  pick: (page: ComposeCdpPage, id: string) => Promise<void>;
  touch: boolean;
}
const SURFACES: Surface[] = [
  { name: "the Mac board", viewport: DESKTOP, route: () => "/", pick: pickDesktopCard, touch: false },
  { name: "the phone page", viewport: PHONE, route: id => `/m?box=${id}`, pick: pickPhoneCard, touch: true },
];

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

// the card the page is showing as picked
const shown = (page: ComposeCdpPage) =>
  page.evaluate(() => document.querySelector("article.box.sel")?.id.replace(/^box-/, "") || "");
// how a link is drawn: its ink, its underline, and the contrast of the ink on the first ground
// behind it that is opaque
function look(page: ComposeCdpPage, selector: string) {
  return page.evaluate(where => {
    const node = document.querySelector<HTMLElement>(where);
    if (!node) return null;
    const channels = (css: string) => (css.match(/[\d.]+/g) || []).map(Number);
    const light = (rgb: number[]) => {
      const [r, g, b] = rgb.slice(0, 3).map(v => { const c = v / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    let ground = [255, 255, 255];
    for (let up: HTMLElement | null = node; up; up = up.parentElement) {
      const got = channels(getComputedStyle(up).backgroundColor);
      if (got.length === 3 || (got.length === 4 && got[3] > .9)) { ground = got; break; }
    }
    const ink = getComputedStyle(node);
    const hi = Math.max(light(channels(ink.color)), light(ground)), lo = Math.min(light(channels(ink.color)), light(ground));
    return { text: node.textContent, color: ink.color, line: ink.textDecorationLine, contrast: (hi + .05) / (lo + .05),
             cursor: ink.cursor, ground: ground.join(",") };
  }, selector);
}
const linkTexts = (page: ComposeCdpPage, where: string) =>
  page.evaluate(selector => [...document.querySelectorAll(selector)].map(n => n.textContent), where);
// the middle of an element, for the pointer or the finger
async function middle(page: ComposeCdpPage, selector: string) {
  const at = await page.evaluate(where => {
    const node = document.querySelector(where);
    if (!node) return null;
    node.scrollIntoView({ block: "center" });
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }, selector);
  assert.ok(at, "nothing to press at " + selector);
  return at!;
}
async function press(page: ComposeCdpPage, surface: Surface, selector: string) {
  const at = await middle(page, selector);
  if (surface.touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}
const rows = (page: ComposeCdpPage) => page.evaluate(where => [...document.querySelectorAll(where)].map(n => n.textContent), SHOWN);
const marked = (page: ComposeCdpPage) =>
  page.evaluate(where => document.querySelector(where)?.textContent || "", SHOWN.replace("cardlinkrow", "cardlinkrow.on"));
const value = async (page: ComposeCdpPage) => (await rowRead(page)).payload;
async function typeInto(page: ComposeCdpPage, words: string) {
  await page.focus(ROW);
  await page.keyboard.type(words);
  await settle(220);
}
async function sends(page: ComposeCdpPage, count: { n: number }) {
  page.on("request", request => { if (new URL(request.url()).pathname === "/send") count.n++; });
}

// the board is shared by every check here and keeps the cards an earlier one made, so each check
// gives its cards a word of its own and looks for that word alone
let made = 0;
const WORDS = ["xqia", "xqib", "xqic", "xqid", "xqie", "xqif", "xqig", "xqih", "xqii", "xqij", "xqik", "xqil", "xqim", "xqin",
               "xqio", "xqip", "xqiq", "xqir"];
const word = () => WORDS[made++];

for (const setting of ["1", "0"]) {
  for (const surface of SURFACES) {
    const face = setting === "1" ? "formatted row" : "plain row";

    test(`${surface.name}, ${face}: a named card is a link that opens it, and survives a rename`, async () => {
      await clearLane();
      const w = word();
      const target = await card(`${w} garden plan`, "Where the beds go.");
      const source = await card(`${w} roof repair`, `Start with [[${w} garden plan]], not [[No such card]].`);
      const { page, problems } = await open(surface.route(source), surface.viewport, { setting });
      try {
        await surface.pick(page, source);
        await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"),
          "the reply to draw its link", 15000);

        const reply = await look(page, "article.box.sel .reply .cardlink");
        assert.equal(reply!.text, `${w} garden plan`);
        assert.equal(reply!.color, INK, "the link is not in the card-link ink");
        assert.equal(reply!.line, "none", "the link is underlined");
        assert.ok(reply!.contrast >= 4.5, "the link is too faint on its ground: " + reply!.contrast);
        assert.equal(reply!.cursor, "pointer");
        assert.deepEqual(await linkTexts(page, "article.box.sel .reply .cardlink"), [`${w} garden plan`],
          "a title with no card behind it was drawn as a link");
        assert.deepEqual(await linkTexts(page, "article.box.sel .reply .cardwait"), ["No such card"],
          "a title with no card behind it was not drawn as a waiting one");

        if (!surface.touch) {
          const at = await middle(page, "article.box.sel .reply .cardlink");
          await page.mouse.move(at.x, at.y);
          await settle(120);
          assert.equal((await look(page, "article.box.sel .reply .cardlink"))!.line, "none", "the link is underlined when hovered");
        }
        await shot(page, `link-${surface.touch ? "phone" : "mac"}-${setting}-reply`);

        // the card is renamed, and another card is given its old title
        await api(`/title?box=${target}`, `${w} garden plan, renamed`);
        await card(`${w} garden plan`);
        await page.reload({ waitUntil: "domcontentloaded" });
        await until(page, () => typeof lastState !== "undefined" && lastState !== null && !document.getElementById("loading"),
          "the page to start again", 20000);
        await surface.pick(page, source);
        await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"),
          "the reply to draw its link again", 15000);

        await shot(page, `link-${surface.touch ? "phone" : "mac"}-${setting}-renamed`);
        await press(page, surface, "article.box.sel .reply .cardlink");
        await until(page, id => !!document.querySelector(`#box-${id}.sel`), "the named card to open", 10000, target);
        assert.equal(await shown(page), target, "the link did not open the card it named");
        assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
      } finally {
        await page.close();
      }
    });

    test(`${surface.name}, ${face}: a card whose title holds brackets is a link that opens it, and one no card has is drawn waiting`, async () => {
      await clearLane();
      const w = word();
      const title = `${w} build[bot]`;
      const target = await card(title, "The account.");
      const source = await card(`${w} roof repair`, `Builds, [[${title}]]: the account isn't set up yet. Also [[[${w} draft] plan]].`);
      const { page, problems } = await open(surface.route(source), surface.viewport, { setting });
      try {
        await surface.pick(page, source);
        await until(page, () => !!document.querySelector("article.box.sel .reply .cardlink"),
          "the reply to draw its link", 15000);
        assert.deepEqual(await linkTexts(page, "article.box.sel .reply .cardlink"), [title],
          "a title with brackets in it was not drawn as a link");
        assert.deepEqual(await linkTexts(page, "article.box.sel .reply .cardwait"), [`[${w} draft] plan`],
          "a title with brackets that no card has was not drawn as a waiting one");
        assert.doesNotMatch(await page.evaluate(() => document.querySelector("article.box.sel .reply")!.textContent!), /\[\[/,
          "the brackets of the link were drawn as typed");
        const reply = await look(page, "article.box.sel .reply .cardlink");
        assert.equal(reply!.color, INK);
        await shot(page, `link-brackets-${surface.touch ? "phone" : "mac"}-${setting}`);
        await press(page, surface, "article.box.sel .reply .cardlink");
        await until(page, id => !!document.querySelector(`#box-${id}.sel`), "the named card to open", 10000, target);
        assert.equal(await shown(page), target, "the link did not open the card it named");
        assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
      } finally {
        await page.close();
      }
    });

    test(`${surface.name}, ${face}: [[ offers titles, the keys are the list's, a pick writes the title`, async () => {
      await clearLane();
      const w = word();
      const target = await card(`${w} garden plan`, "Where the beds go.");
      await card(`${w} gutter repair`, "Gutters.");
      const source = await card(`${w} roof repair`, "A reply.");
      const { page, problems } = await open(surface.route(source), surface.viewport, { setting });
      const count = { n: 0 };
      try {
        await surface.pick(page, source);
        await sends(page, count);

        await typeInto(page, `see [[${w}`);
        assert.deepEqual((await rows(page)).sort(), [`${w} garden plan`, `${w} gutter repair`].sort(),
          "typing [[ and a word did not offer the titles that hold it (and not the card's own)");
        await shot(page, `picker-${surface.touch ? "phone" : "mac"}-${setting}`);
        await page.keyboard.type(" ga");
        await settle(200);
        assert.deepEqual(await rows(page), [`${w} garden plan`], "the list did not narrow to what was typed");

        // Escape shuts the list and leaves the row as it was; the row keeps the caret
        await page.keyboard.press("Escape");
        await settle(150);
        assert.deepEqual(await rows(page), []);
        assert.equal(await value(page), `see [[${w} ga`, "Escape changed the words");
        assert.equal(await page.evaluate(where => ComposeFormat.focused(document.querySelector(where)), ROW), true,
          "Escape took the caret out of the row while the list stood");

        // the list comes back as the words are touched again; ArrowDown and ArrowUp move in it
        await page.keyboard.type("r");
        await settle(200);
        assert.deepEqual(await rows(page), [`${w} garden plan`]);
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
        await settle(200);
        assert.equal((await rows(page)).length, 2, "the list did not widen again");
        const first = await marked(page);
        await page.keyboard.press("ArrowDown");
        assert.notEqual(await marked(page), first, "ArrowDown did not move the pick");
        await page.keyboard.press("ArrowUp");
        assert.equal(await marked(page), first, "ArrowUp did not move it back");
        assert.equal(await value(page), `see [[${w} `, "an arrow moved the caret in the row");

        // Enter picks and does not send; the pick closes the title
        await page.keyboard.type("ga");
        await settle(200);
        await page.keyboard.press("Enter");
        await settle(250);
        assert.equal(await value(page), `see [[${w} garden plan]]`, "Enter did not write the picked title");
        assert.equal(count.n, 0, "Enter sent the message while the list stood");
        assert.deepEqual(await rows(page), [], "the list stood after a pick");

        // Tab picks as well, and does not walk out of the row
        await page.keyboard.type(` and [[${w} gu`);
        await settle(200);
        await page.keyboard.press("Tab");
        await settle(250);
        assert.equal(await value(page), `see [[${w} garden plan]] and [[${w} gutter repair]]`, "Tab did not write the picked title");
        assert.equal(await page.evaluate(where => ComposeFormat.focused(document.querySelector(where)), ROW), true,
          "Tab walked out of the row");

        // with the list gone, Enter is the send again
        const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
        await page.keyboard.press("Enter");
        assert.equal((await sent).status(), 200);
        await settle(500);
        assert.equal(count.n, 1);
        await until(page, () => !!document.querySelector("article.box.sel .sentwrap .cardlink"),
          "the sent message to draw its links", 15000);
        assert.deepEqual(await linkTexts(page, "article.box.sel .sentwrap .cardlink"), [`${w} garden plan`, `${w} gutter repair`]);
        const bubble = await look(page, "article.box.sel .sentwrap .cardlink");
        assert.equal(bubble!.color, INK);
        assert.equal(bubble!.line, "none");
        assert.ok(bubble!.contrast >= 4.5, "the link is too faint on the sent bubble: " + bubble!.contrast);
        await settle(1300);   // the flight has landed
        await shot(page, `sent-${surface.touch ? "phone" : "mac"}-${setting}`);

        // the board linked the card the message was written on to the two it named
        const links = await (await fetch(fixture.origin() + `/links?box=${source}`)).json();
        assert.equal(links.links.some((l: { id: string }) => l.id === target), true, "the board recorded no link to the named card");
        const back = await (await fetch(fixture.origin() + `/links?box=${target}`)).json();
        assert.equal(back.backlinks.some((l: { id: string }) => l.id === source), true, "the named card lists no backlink");

        await press(page, surface, "article.box.sel .sentwrap .cardlink");
        await until(page, id => !!document.querySelector(`#box-${id}.sel`), "the named card to open from the sent message", 10000, target);
        assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
      } finally {
        await page.close();
      }
    });

    test(`${surface.name}, ${face}: a press on a row of the list picks it, and brackets elsewhere offer nothing`, async () => {
      await clearLane();
      const w = word();
      await card(`${w} garden plan`, "Where the beds go.");
      const source = await card(`${w} roof repair`, "A reply.");
      const { page, problems } = await open(surface.route(source), surface.viewport, { setting });
      try {
        await surface.pick(page, source);
        await typeInto(page, `[[${w} gard`);
        assert.deepEqual(await rows(page), [`${w} garden plan`]);
        await press(page, surface, SHOWN);
        await settle(250);
        assert.equal(await value(page), `[[${w} garden plan]]`, "a press on the row did not write it");
        assert.equal(await page.evaluate(where => ComposeFormat.focused(document.querySelector(where)), ROW), true,
          "a press on the list took the caret out of the row");
        assert.deepEqual(await rows(page), []);

        await lay(page, "a [x] b [[nothing like it");
        await page.focus(ROW);
        await page.keyboard.press("End");
        await page.keyboard.type("x");
        await settle(200);
        assert.deepEqual(await rows(page), [], "a title no card holds opened the list");
        await lay(page, `\\[[${w} gar`);
        await page.focus(ROW);
        await page.keyboard.press("End");
        await page.keyboard.type("d");
        await settle(200);
        assert.deepEqual(await rows(page), [], "a bracket behind a backslash opened the list");
        assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
      } finally {
        await page.close();
      }
    });
  }
}

for (const surface of SURFACES) {
  test(`${surface.name}: a title no card has yet is drawn fainter and opens nothing, and is a link once a card has it`, async () => {
    await clearLane();
    const w = word();
    const source = await card(`${w} wish list`, `Soon: [[${w} not made yet]]\n\nAnd: [[${w} renamed later]]`);
    const { page, problems } = await open(surface.route(source), surface.viewport, { setting: "1" });
    const kind = surface.touch ? "phone" : "mac";
    const links = (where: string) => linkTexts(page, `article.box.sel .reply ${where}`);
    try {
      await surface.pick(page, source);
      await until(page, () => document.querySelectorAll("article.box.sel .reply .cardwait").length === 2,
        "the reply to draw its two waiting titles", 15000);
      const waiting = await look(page, "article.box.sel .reply .cardwait");
      assert.equal(waiting!.text, `${w} not made yet`, "the title is drawn without its brackets");
      assert.equal(waiting!.line, "none", "a waiting title is underlined");
      assert.notEqual(waiting!.color, INK, "a waiting title is in the ink of a link");
      assert.notEqual(waiting!.cursor, "pointer", "a waiting title looks pressable");
      assert.ok(waiting!.contrast >= 3.5, "a waiting title is too faint on its ground: " + waiting!.contrast);
      assert.deepEqual(await links(".cardlink"), [], "a waiting title was drawn as a link");
      await shot(page, `waiting-${kind}-1-waiting`);

      // a message typed into the row and sent: its bubble draws the title fainter from the press, and
      // keeps it so once the board has the message
      await page.focus(ROW);
      await page.keyboard.type(`Also [[${w} typed later]] please`);
      await page.keyboard.press("Enter");
      await until(page, () => document.querySelectorAll("article.box.sel .answmsg .cardwait").length === 1,
        "the sent message to draw its waiting title", 15000);
      await settle(600);
      assert.deepEqual(await links(".cardwait"), [`${w} not made yet`, `${w} renamed later`]);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("article.box.sel .answmsg .cardwait")].map(n => n.textContent)),
        [`${w} typed later`], "the message's title was not kept as a waiting one");
      await shot(page, `waiting-${kind}-message-waiting`);

      // a press on it opens nothing and leaves nothing in the page's log
      await press(page, surface, "article.box.sel .reply .cardwait");
      await settle(300);
      assert.equal(await shown(page), source, "pressing a waiting title opened a card");
      assert.deepEqual(await links(".cardwait"), [`${w} not made yet`, `${w} renamed later`]);

      // a card is made with the first title: the same words, drawn again as a link, with no reload
      const made = await card(`${w} not made yet`, "The card that was missing.");
      await until(page, () => document.querySelectorAll("article.box.sel .reply .cardlink").length === 1,
        "the reply to draw the title as a link", 15000);
      assert.deepEqual(await links(".cardlink"), [`${w} not made yet`]);
      assert.deepEqual(await links(".cardwait"), [`${w} renamed later`]);
      const linked = await look(page, "article.box.sel .reply .cardlink");
      assert.equal(linked!.color, INK, "the new link is not in the card-link ink");
      const back = await (await fetch(fixture.origin() + `/links?box=${made}`)).json();
      assert.deepEqual(back.backlinks.map((l: { id: string }) => l.id), [source], "the writing card is not linked in");
      await shot(page, `waiting-${kind}-2-linked`);

      // and a card with the title the message wrote: the message's title is a link too
      const typed = await card(`${w} typed later`);
      await until(page, () => document.querySelectorAll("article.box.sel .answmsg .cardlink").length === 1,
        "the sent message to draw its title as a link", 15000);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("article.box.sel .answmsg .cardlink")].map(n => n.textContent)),
        [`${w} typed later`]);
      const typedBack = await (await fetch(fixture.origin() + `/links?box=${typed}`)).json();
      assert.deepEqual(typedBack.backlinks.map((l: { id: string }) => l.id), [source], "the writing card is not linked in");
      await shot(page, `waiting-${kind}-message-linked`);

      // another card is named to the second title
      const placeholder = await card("A placeholder card");
      await api(`/title?box=${placeholder}`, `${w} renamed later`);
      await until(page, () => document.querySelectorAll("article.box.sel .reply .cardlink").length === 2,
        "the second title to become a link", 15000);
      assert.deepEqual(await links(".cardwait"), []);
      await shot(page, `waiting-${kind}-3-renamed`);
      await press(page, surface, "article.box.sel .reply p:last-child .cardlink");
      await until(page, id => !!document.querySelector(`#box-${id}.sel`), "the named card to open", 10000, placeholder);
      assert.equal(await shown(page), placeholder, "the link did not open the card named to the title");
      assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
    } finally {
      await page.close();
    }
  });
}
