// The phone's settings drawer keeps the field being typed in above the keyboard.
//
// What was wrong: the drawer stands over the whole layout viewport, so a field at the
// end of a section, Auto-handoff with the number pad, sat behind the keyboard and the
// phone's own pan to it is taken back by the page, so the digits were typed where they
// could not be seen. The drawer's scroller now gets the room it lacks, scrolls the
// field up above the keyboard and its toolbar, and puts itself back when the keyboard
// goes.
//
// What is checked, on the phone page at an iPhone's size, in a browser that is already
// running (the harness is tests/compose-cdp-fixture.cts: every tab is made in the
// background, nothing here launches, activates or closes a browser). The keyboard is
// played by the harness's stand-in visual viewport, shrunk by an iPhone keyboard with
// its accessory bar (phone-keyboard.test.cts uses the same figure). A real phone must
// still confirm it: a headless page raises no keyboard and pans no focus.
//  - for each text field in the drawer, Auto-handoff, the speech key and the feedback
//    box, with the keyboard up the whole field stands above the keyboard and its
//    toolbar, and under the drawer's top;
//  - Auto-handoff, the last row of its section, was below the keyboard before;
//  - with the keyboard down the drawer is as it was: the scroller where it stood, no
//    room left under its last row, the drawer's own box and the card strip unchanged;
//  - a scroller a finger moved while the keyboard was up is not sent back to where it stood.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");
const { restAt }: import("./phone-rest-geometry.cts").Api = require("./phone-rest-geometry.cts");

const { PHONE, settle, until, open, shot } = fixture;

const KEYBOARD = 336;   // an iPhone keyboard with its accessory bar, in css px (phone-keyboard.test.cts)
const GAP = 8;          // the room the page keeps between a field and what it is held clear of
const BAND = restAt(PHONE.width, PHONE.height).band;   // the band iOS 26 gives a keyboard's bar: the row of buttons' own

// the harness copies a fixed list of the page files, so a few the page asks for are
// answered 404, and the folder picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

type Page = import("puppeteer-core").Page;

// the settings drawer open on one of its sections, at rest
async function sectionOpen(page: Page, name: string) {
  await page.evaluate(() => showMenu(settings));
  await until(page, () => document.body.classList.contains("setout") && settings.classList.contains("open"),
    "the settings to come out");
  await settle(500);
  await page.evaluate(section => document.querySelector<HTMLElement>(`#setpage .sp-item[data-section="${section}"]`)!.click(), name);
  await until(page, section => document.getElementById("settings-" + section)!.classList.contains("on"),
    "the section to open", 10000, name);
  await settle(300);
}

// what the drawer and the field stand at, in the layout viewport the page's own numbers are in
function readDrawer(id: string) {
  const field = document.getElementById(id)!;
  const pane = field.closest<HTMLElement>(".sp-panes")!;
  const vv = window.visualViewport!;
  const box = field.getBoundingClientRect(), room = pane.getBoundingClientRect();
  const drawer = settings.getBoundingClientRect(), strip = document.getElementById("page")!.getBoundingClientRect();
  return {
    fieldTop: box.top, fieldBottom: box.bottom, paneTop: room.top, paneBottom: room.bottom,
    seen: vv.offsetTop + vv.height, scrollTop: pane.scrollTop, scrollHeight: pane.scrollHeight,
    room: settings.style.getPropertyValue("--set-room"), after: getComputedStyle(pane, "::after").height,
    obstructed: document.body.classList.contains("obstructed"),
    drawer: [drawer.left, drawer.top, drawer.width, drawer.height], strip: [strip.left, strip.top, strip.width, strip.height],
    focused: document.activeElement === field,
  };
}

async function keyboardUp(page: Page, id: string, screen = PHONE.height) {
  await page.evaluate(field => document.getElementById(field)!.focus(), id);
  await page.evaluate(height => window.__keyboard!.set(height), screen - KEYBOARD);
  await settle(700);
}

async function keyboardDown(page: Page, id: string, screen = PHONE.height) {
  await page.evaluate(field => document.getElementById(field)!.blur(), id);
  await page.evaluate(height => window.__keyboard!.set(height), screen);
  await settle(900);
}

// the two agents' rows as a phone shows them when each is signed in the way the board does not
// accept: setup's own lines, which wrap in the drawer's width ("Signed in" alone is one short line
// and would leave Auto-handoff clear of the keyboard). The fixture board has no agents to ask, so
// they are written here; they are what put Auto-handoff low enough to be under the keyboard
function signedIn(page: Page) {
  return page.evaluate(() => {
    const words: Record<string, string> = {
      claude: "Claude Code is signed in without a Claude plan. Facilitator needs your Claude account with a paid plan.",
      codex: "Codex is signed in with an API key. Facilitator needs your ChatGPT account.",
    };
    for (const [agent, text] of Object.entries(words)) document.querySelector(`#setagent-${agent} .agentstate`)!.textContent = text;
  });
}

// each field, the section it is in, and what the harness has to do for it to take focus
const FIELDS = [
  { id: "sethandoff", section: "agents", name: "Auto-handoff", prepare: signedIn },
  { id: "setspeechkey", section: "editor", name: "the speech key", prepare: async (_page: Page) => {} },
  // the feedback box is locked until the Mac's profile holds a name and an email; its focus
  // is what is under test, so the lock is lifted here
  { id: "fbta", section: "improvements", name: "the feedback box",
    prepare: (page: Page) => page.evaluate(() => { document.getElementById("fbta")!.removeAttribute("disabled"); }) },
] as const;

for (const field of FIELDS) {
  test(`${field.name}, focused with the keyboard up, stands above the keyboard and its toolbar, and goes back with it`, async () => {
    const { page, problems } = await open("/m", PHONE, { fakeViewport: true });
    try {
      await sectionOpen(page, field.section);
      await field.prepare(page);
      const rest = await page.evaluate(readDrawer, field.id);
      await keyboardUp(page, field.id);
      const up = await page.evaluate(readDrawer, field.id);
      assert.equal(up.focused, true, "the field did not keep the focus");
      assert.equal(up.obstructed, true, "the page did not take the keyboard for an obstruction");
      assert.ok(up.fieldBottom <= up.seen - BAND - GAP + 1,
        `${field.name} stands at ${up.fieldBottom}, under ${up.seen - BAND - GAP}: behind the keyboard or its toolbar`);
      assert.ok(up.fieldTop >= up.paneTop, `${field.name} stands above the drawer's own top (${up.fieldTop} < ${up.paneTop})`);
      await shot(page, `settings-keyboard-${field.id}-up`);
      await keyboardDown(page, field.id);
      const down = await page.evaluate(readDrawer, field.id);
      assert.equal(down.obstructed, false);
      assert.equal(down.scrollTop, rest.scrollTop, "the drawer's scroller is not where it stood before the keyboard");
      assert.equal(down.scrollHeight, rest.scrollHeight, "the drawer keeps room the keyboard asked for");
      assert.ok(down.room === "" || down.room === "0px", `--set-room is left at ${down.room}`);
      assert.deepEqual(down.drawer, rest.drawer, "the drawer's own box changed");
      assert.deepEqual(down.strip, rest.strip, "the card strip changed");
      await shot(page, `settings-keyboard-${field.id}-down`);
      const stray = problems.filter(text => !NOT_COPIED.test(text));
      assert.deepEqual(stray, [], "the page reported errors");
    } finally {
      await page.close();
    }
  });
}

test("Auto-handoff was under the keyboard before, so the drawer has to move it", async () => {
  const { page } = await open("/m", PHONE, { fakeViewport: true });
  try {
    await sectionOpen(page, "agents");
    await signedIn(page);
    const rest = await page.evaluate(readDrawer, "sethandoff");
    assert.ok(rest.fieldBottom > PHONE.height - KEYBOARD,
      `Auto-handoff stands at ${rest.fieldBottom} at rest, clear of the keyboard's top (${PHONE.height - KEYBOARD}): nothing to bring up`);
    await keyboardUp(page, "sethandoff");
    const up = await page.evaluate(readDrawer, "sethandoff");
    assert.ok(up.scrollTop > rest.scrollTop, "the drawer's scroller did not move");
    assert.ok(parseFloat(up.after) > 0, "the scroller was given no room under its last row");
  } finally {
    await page.close();
  }
});

test("a scroller a finger moved while the keyboard was up is not sent back to where it stood", async () => {
  // a short screen, where the section runs past the drawer's foot at rest and so keeps a place
  const short = { ...PHONE, height: 600 };
  const { page } = await open("/m", short, { fakeViewport: true });
  try {
    await sectionOpen(page, "agents");
    await signedIn(page);
    const rest = await page.evaluate(readDrawer, "sethandoff");
    assert.ok(rest.scrollHeight > short.height - 150, "the section does not run past the drawer's foot on the short screen");
    await keyboardUp(page, "sethandoff", short.height);
    const up = await page.evaluate(readDrawer, "sethandoff");
    assert.ok(up.scrollTop > rest.scrollTop, "the drawer's scroller did not move");
    await page.evaluate(() => { document.querySelector<HTMLElement>("#settings .sp-panes")!.scrollTop -= 20; });
    const moved = await page.evaluate(readDrawer, "sethandoff");
    assert.ok(moved.scrollTop < up.scrollTop, "the finger's move did not take");
    await keyboardDown(page, "sethandoff", short.height);
    const down = await page.evaluate(readDrawer, "sethandoff");
    // the room under the last row goes with the keyboard, so the finger's place is kept as far as
    // the drawer at rest reaches; it is not sent back to where it stood before the field
    const reach = rest.scrollHeight - (rest.paneBottom - rest.paneTop);
    const kept = Math.min(moved.scrollTop, reach);
    assert.ok(kept > rest.scrollTop + 1, "the section's reach at rest is too short to tell the finger's place from the old one");
    assert.ok(Math.abs(down.scrollTop - kept) <= 1, `the scroller went to ${down.scrollTop}, not where the finger put it (${kept}); it stood at ${rest.scrollTop}`);
  } finally {
    await page.close();
  }
});
