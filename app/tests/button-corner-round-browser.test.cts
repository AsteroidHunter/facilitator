// The seat a pressed or hovered button wears on an open card's top row (the cross,
// the three chips, the two arrows) and bottom row (the paperclip with its seat, and
// the send square) has the card's own corner, on the Mac board and on the phone,
// read from the one value they share (--card-corner).
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already running
// (CHROME_CDP_URL, for example http://127.0.0.1:9223), connected to and never
// started, every tab made in the background and silent. The card is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, open, pickDesktopCard, pickPhoneCard, card } = fixture;

const BUTTONS = [".xbtn", ".arcbtn", ".dockbtn", ".sunbtn", ".histbtn.older", ".histbtn.newer", ".clipbtn", ".clipbtn::before", ".sendbtn"];

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

async function radii(page: import("puppeteer-core").Page, card: string) {
  return page.evaluate((cardSel, buttons) => {
    const radius = (el: Element, pseudo: string | null) => getComputedStyle(el, pseudo).borderTopLeftRadius;
    const out: Record<string, string> = {};
    out.card = radius(document.querySelector(cardSel)!, null);
    for (const sel of buttons) {
      const [base, pseudo] = sel.split("::");
      const el = document.querySelector("article.box.sel " + base);
      out[sel] = el ? radius(el, pseudo ? "::" + pseudo : null) : "missing";
    }
    const rest = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rest")) || 1;
    return { out, token: getComputedStyle(document.querySelector(cardSel)!).getPropertyValue("--card-corner").trim(), rest };
  }, card, BUTTONS);
}

test("Mac board: every top row and bottom row seat has the card's corner", async () => {
  const id = await card("Corner check", "A reply to stand under the bar.");
  const tab = await open("/", DESKTOP, { quiet: true });
  try {
    await pickDesktopCard(tab.page, id);
    await settle(500);
    const got = await radii(tab.page, "body.focus main");
    assert.equal(got.out.card, "12px", "the card's corner");
    for (const sel of BUTTONS) assert.equal(got.out[sel], got.out.card, sel + " on the Mac board");
    assert.deepEqual(tab.problems.filter(p => p.startsWith("pageerror")), []);
  } finally { await tab.page.close(); }
});

test("phone: every top row and bottom row seat has the card's corner", async () => {
  const id = await card("Corner check on the phone", "A reply to stand under the bar.");
  const tab = await open(`/m?box=${id}`, PHONE, { fakeViewport: true, quiet: true });
  try {
    await pickPhoneCard(tab.page, id);
    await settle(500);
    const got = await radii(tab.page, "#pane");
    assert.ok(parseFloat(got.out.card) > 11 && parseFloat(got.out.card) <= 12, "the card's corner, " + got.out.card);
    for (const sel of BUTTONS) assert.equal(got.out[sel], got.out.card, sel + " on the phone");
    assert.deepEqual(tab.problems.filter(p => p.startsWith("pageerror")), []);
  } finally { await tab.page.close(); }
});
