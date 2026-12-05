// The card sent on keeps its place in the phone's card list, as it does in the Mac's.
//
// What is checked, on the phone page at an iPhone's size, in a browser that is already
// running (the harness is tests/compose-cdp-fixture.cts: every tab is made in the
// background and nothing here launches, activates or closes a browser; the tab this file
// made is closed at its end). Five cards wait in Doing and a reply goes on the middle one
// with Enter; then the list comes out:
//  - by the Cards button: it shows the card answered where it stood, and down lands on the
//    card that stood below it, after which the card answered takes its real place;
//  - by control+shift+comma: up lands on the card that stood above it, and
//    control+shift+right on the card that stood below it;
//  - by the second Enter: the list shows the card answered where it stood;
//  - a tap on a row opens that card and lets the card answered take its real place.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { PHONE, settle, until, api, clearLane, open } = fixture;

// the harness copies a fixed list of the page files, so a few the page asks for are
// answered 404, and the folder picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

let round = 0;
// five cards waiting on the reader, answered in turn, so oldest first they read
// Card 1 at the top down to Card 5
async function fiveCards() {
  await clearLane();
  round++;
  const ids: string[] = [];
  for (let n = 1; n <= 5; n++) {
    const made = await api("/create?project=facilitator", `held ${round} Card ${n}`);
    assert.equal(made.status, 200);
    assert.equal((await api(`/reply?box=${made.body.id}`, `An answer on Card ${n}.`)).status, 200);
    ids.push(made.body.id);
    await settle(30);
  }
  return ids;
}

type Page = import("puppeteer-core").Page;
const shown = (page: Page) => page.evaluate(() => selectedId);
const rows = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('#tiklist .tikpane[data-view="todo"] .trow')].map(r => r.dataset.id!));
const mine = (ids: string[], list: string[]) => list.filter(id => ids.includes(id));

async function chord(page: Page, keys: string[]) {
  for (const k of keys.slice(0, -1)) await page.keyboard.down(k as import("puppeteer-core").KeyInput);
  await page.keyboard.press(keys[keys.length - 1] as import("puppeteer-core").KeyInput);
  for (const k of keys.slice(0, -1).reverse()) await page.keyboard.up(k as import("puppeteer-core").KeyInput);
}

// the middle card on show and chosen, words in its row and the caret there, then Enter;
// with landed, until the page has read the board with the turn gone to the agent
async function replyOnMiddle(page: Page, ids: string[], landed = true) {
  const mid = ids[2];
  await page.evaluate(() => { if (drawerOpen()) closeDrawer(); });
  await until(page, all => !!lastState && all.every(id => lastState.boxes.some(b => b.id === id && b.ball === "you")),
    "the five cards on the page", 20000, ids);
  await page.evaluate(id => select(id), mid);
  await until(page, id => document.querySelector("article.box.sel")?.id === "box-" + id, "the middle card on show", 10000, mid);
  await settle(250);
  await page.evaluate(id => {
    const row = els[id].ta;
    row.value = "a reply on the middle card";
    row.dispatchEvent(new Event("input", { bubbles: true }));
    row.blur();
    row.focus();
  }, mid);
  await until(page, id => ComposeFormat.focused(els[id].ta), "the caret in the middle card's row", 10000, mid);
  await settle(150);
  await page.keyboard.press("Enter");
  if (landed) {
    await until(page, id => lastState.boxes.find(b => b.id === id)?.ball === "me", "the reading after the send", 15000, mid);
    await settle(400);
  }
  return mid;
}
async function listOut(page: Page) {
  await until(page, () => drawerOpen() && document.querySelectorAll('#tiklist .tikpane[data-view="todo"] .trow').length > 0,
    "the card list out", 10000);
  await settle(700);
}

test("the phone's card list keeps the card answered where it stood, and its keys land beside it", async () => {
  const { page, problems } = await open("/m", PHONE);
  try {
    // the Cards button, then down
    let ids = await fiveCards();
    await replyOnMiddle(page, ids);
    await page.evaluate(() => document.getElementById("tikbtn")!.click());
    await listOut(page);
    assert.deepEqual(mine(ids, await rows(page)), ids, "the list came out with the card answered moved");
    assert.equal(await shown(page), ids[2]);
    await chord(page, ["ArrowDown"]);
    await until(page, id => selectedId === id, "down to land on the card that stood below", 5000, ids[3]);
    await settle(300);
    assert.deepEqual(mine(ids, await rows(page)), [ids[0], ids[1], ids[3], ids[4], ids[2]],
      "the card answered did not take its real place once left");

    // control+shift+comma, then up
    ids = await fiveCards();
    await replyOnMiddle(page, ids);
    await chord(page, ["Control", "Shift", "Comma"]);
    await listOut(page);
    assert.deepEqual(mine(ids, await rows(page)), ids);
    await chord(page, ["ArrowUp"]);
    await until(page, id => selectedId === id, "up to land on the card that stood above", 5000, ids[1]);

    // control+shift+comma, then control+shift+right with the list out
    ids = await fiveCards();
    await replyOnMiddle(page, ids);
    await chord(page, ["Control", "Shift", "Comma"]);
    await listOut(page);
    await chord(page, ["Control", "Shift", "ArrowRight"]);
    await until(page, id => selectedId === id, "control+shift+right to land on the card that stood below", 5000, ids[3]);

    // the second Enter brings the list out, the card answered where it stood
    ids = await fiveCards();
    const mid = await replyOnMiddle(page, ids, false);
    await settle(120);
    await page.keyboard.press("Enter");
    await listOut(page);
    assert.deepEqual(mine(ids, await rows(page)), ids, "Enter twice drew the list with the card answered moved");
    assert.equal(await shown(page), mid);

    // a tap on a row opens its card, and the card answered takes its real place
    await page.evaluate(id => document.querySelector<HTMLElement>(`#tiklist .trow[data-id="${id}"]`)!.click(), ids[4]);
    await until(page, id => selectedId === id, "the tapped row's card to open", 5000, ids[4]);
    await settle(300);
    assert.deepEqual(mine(ids, await rows(page)), [ids[0], ids[1], ids[3], ids[4], ids[2]]);

    assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
  } finally {
    await page.close();
  }
});
