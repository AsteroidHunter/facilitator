// The seat a pressed or hovered button wears on an open card's top row (the cross,
// the three chips, the two arrows) and bottom row (the paperclip with its seat, and
// the send square) has the card's own corner, on the Mac board and on the phone,
// read from the one value they share (--card-corner), except the top row's squares:
// the card's full 12px corner on a 24px square draws a circle, so those wear a quarter
// of their own side (--bar-corner), 6px on the Mac's 24px square and 7 of the phone's
// 28 units, the same softened square on both.
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already running
// (CHROME_CDP_URL, for example http://127.0.0.1:9223), connected to and never
// started, every tab made in the background and silent. The card is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, open, pickDesktopCard, pickPhoneCard, card } = fixture;

const TOP = [".xbtn", ".arcbtn", ".dockbtn", ".sunbtn", ".histbtn.older", ".histbtn.newer"];
const BOTTOM = [".clipbtn", ".clipbtn::before", ".sendbtn"];
const BUTTONS = [...TOP, ...BOTTOM];

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

// each button's corner, and its side as laid out (the arrows stand at half size while
// the card has no older reply, so the side is read without the transform)
async function radii(page: import("puppeteer-core").Page, card: string) {
  return page.evaluate((cardSel, buttons) => {
    const radius = (el: Element, pseudo: string | null) => getComputedStyle(el, pseudo).borderTopLeftRadius;
    const out: Record<string, string> = {};
    const side: Record<string, number> = {};
    out.card = radius(document.querySelector(cardSel)!, null);
    for (const sel of buttons) {
      const [base, pseudo] = sel.split("::");
      const el = document.querySelector("article.box.sel " + base) as HTMLElement | null;
      out[sel] = el ? radius(el, pseudo ? "::" + pseudo : null) : "missing";
      side[sel] = el ? parseFloat(getComputedStyle(el, pseudo ? "::" + pseudo : null).width) : NaN;
    }
    const rest = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rest")) || 1;
    return { out, side, token: getComputedStyle(document.querySelector(cardSel)!).getPropertyValue("--card-corner").trim(), rest };
  }, card, BUTTONS);
}

const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.02, what + ": " + a + " against " + b);

test("Mac board: the top row's squares wear a quarter of their side, the bottom row the card's own", async () => {
  const id = await card("Corner check", "A reply to stand under the bar.");
  const tab = await open("/", DESKTOP, { quiet: true });
  try {
    await pickDesktopCard(tab.page, id);
    await settle(500);
    const got = await radii(tab.page, "body.focus main");
    assert.equal(got.out.card, "12px", "the card's corner");
    for (const sel of TOP) {
      near(parseFloat(got.out[sel]), 24 / 4, sel + "'s corner on the Mac board");
      assert.equal(got.side[sel], 24, sel + "'s square");
      // a corner of half the side draws a circle
      assert.ok(parseFloat(got.out[sel]) < got.side[sel] / 2, sel + " is drawn round on the Mac board");
    }
    for (const sel of BOTTOM) assert.equal(got.out[sel], got.out.card, sel + " on the Mac board");
    assert.deepEqual(tab.problems.filter(p => p.startsWith("pageerror")), []);
  } finally { await tab.page.close(); }
});

test("phone: the top row's squares wear a quarter of their side, every bottom row seat the card's corner", async () => {
  const id = await card("Corner check on the phone", "A reply to stand under the bar.");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await settle(500);
    const got = await radii(tab.page, "#pane");
    assert.ok(parseFloat(got.out.card) > 11 && parseFloat(got.out.card) <= 12, "the card's corner, " + got.out.card);
    for (const sel of TOP) near(parseFloat(got.out[sel]) / got.side[sel], .25, sel + "'s corner as a share of its side on the phone");
    for (const sel of BOTTOM) assert.equal(got.out[sel], got.out.card, sel + " on the phone");
    assert.deepEqual(tab.problems.filter(p => p.startsWith("pageerror")), []);
  } finally { await tab.page.close(); }
});

test("the Mac's top row square is the phone's shape, not a circle", async () => {
  const id = await card("Corner shape check", "A reply to stand under the bar.");
  const mac = await open("/", DESKTOP, { quiet: true });
  const phone = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickDesktopCard(mac.page, id);
    await pickPhoneCard(phone.page, id);
    await settle(500);
    const m = await radii(mac.page, "body.focus main");
    const p = await radii(phone.page, "#pane");
    for (const sel of TOP) {
      const macShare = parseFloat(m.out[sel]) / m.side[sel], phoneShare = parseFloat(p.out[sel]) / p.side[sel];
      near(macShare * 100, phoneShare * 100, sel + "'s corner as a share of its side, Mac against phone");
      assert.ok(macShare < .3, sel + " is too round on the Mac board (" + macShare.toFixed(3) + ")");
    }
  } finally { await mac.page.close(); await phone.page.close(); }
});
