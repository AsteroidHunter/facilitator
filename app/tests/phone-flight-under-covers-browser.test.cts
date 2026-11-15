// A sent message's flight stands under every full-screen overlay of the phone page.
//
// The report: a message was typed and sent, and just as it went the screen that says
// the board cannot be reached came up, and the bubble flying out of the typing row
// was drawn on top of it. The flight (.sentmorph, card-tokens.css) is a child of the
// body with a z-index of its own, and the phone's covers (#setupcover 38, #restarting
// 39, the startup curtain 40, #serverdown 50) stood under it, so the grey bubble
// crossed the white. A cover is white over everything, the bubble included.
//
// What is checked, on the phone page at an iPhone's size, in a browser that is already
// running (the harness is tests/compose-cdp-fixture.cts: every tab is made in the
// background and nothing here launches, activates or closes a browser; the tab this file
// made is closed at its end). A reply is sent with Enter, the flight's animations are
// held where the page first drew them, and the topmost thing at the middle of the
// flight's box is read, with the flight and the overlays made hit-testable for that:
//  - with no overlay up the flight is topmost, so the read can tell;
//  - with each overlay the phone has that a send can meet up, the overlay is topmost,
//    not the flight: the board restarting (two readings in a row the board did not
//    answer, which is also the page that says it is reloading onto new files), the
//    server-down screen, the downloads' cover and the sign out question.
// The page's own sheet is read too, for the covers that cannot be put up in a page that
// is already open (the startup curtain): the flight's z-index must be under every
// full-screen overlay the sheets give the phone, and over the page's own layers.
// COMPOSE_AUDIT_SHOTS, a folder, takes a picture of each.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, settle, until, api, card, clearLane, open, shot, pickDesktopCard, editorOn, lay } = fixture;
type Page = import("puppeteer-core").Page;

// the harness copies a fixed list of the page files, so a few the page asks for are
// answered 404, and the folder picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

interface Overlay { name: string; id: string; show(): void; hide(): void }
type PageHooks = { boardAway(response: null): void };
// each overlay is put up the way the page puts it up where a test can do that, and
// the id is the element the topmost thing is looked for in
const OVERLAYS: Overlay[] = [
  { name: "the board restarting (and the page reloading onto new files)", id: "restarting",
    show: () => { const p = window as unknown as PageHooks; p.boardAway(null); p.boardAway(null); },
    hide: () => document.getElementById("restarting")!.classList.remove("on") },
  { name: "the server-down screen", id: "serverdown",
    show: () => document.body.classList.add("down"),
    hide: () => document.body.classList.remove("down") },
  { name: "the downloads' cover", id: "setupcover",
    show: () => document.getElementById("setupcover")!.classList.add("open"),
    hide: () => document.getElementById("setupcover")!.classList.remove("open") },
  { name: "the sign out question", id: "signoutask",
    show: () => { document.getElementById("signoutask")!.hidden = false; },
    hide: () => { document.getElementById("signoutask")!.hidden = true; } },
];

let round = 0;
// a card with an answer on it, shown, with the words typed in its row and the caret there,
// then Enter; the flight is held as soon as the page has made it
async function sendAndHold(page: Page) {
  await clearLane();
  round++;
  const made = await api("/create?owner=facilitator", `flight ${round} Card`);
  assert.equal(made.status, 200);
  const id: string = made.body.id;
  assert.equal((await api(`/reply?box=${id}`, "An answer on the card.")).status, 200);
  await until(page, which => !!lastState && lastState.boxes.some(b => b.id === which && b.ball === "you"),
    "the card on the page", 20000, id);
  await page.evaluate(which => select(which), id);
  await until(page, which => document.querySelector("article.box.sel")?.id === "box-" + which, "the card on show", 10000, id);
  await settle(250);
  await page.evaluate(which => {
    const row = els[which].ta;
    row.value = "a message that flies out";
    row.dispatchEvent(new Event("input", { bubbles: true }));
    row.blur();
    row.focus();
  }, id);
  await until(page, which => ComposeFormat.focused(els[which].ta), "the caret in the row", 10000, id);
  await settle(150);
  await page.keyboard.press("Enter");
  await hold(page);
}

// held at the first frame the page made: nothing moves while it is read
async function hold(page: Page) {
  await page.waitForFunction(() => {
    const shell = document.querySelector(".sentmorph");
    const running = shell ? shell.getAnimations({ subtree: true }) : [];
    if (!running.length) return false;
    for (const animation of running) animation.pause();
    return true;
  }, { polling: "mutation", timeout: 5000 });
}

// the flight is let go to land, and the board's own reading of the send is waited for
async function release(page: Page) {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) if (animation.playState === "paused") animation.play();
  });
  await until(page, () => !document.querySelector(".sentmorph"), "the flight to land", 10000);
  await settle(300);
}

// what is topmost at the middle of the flight's box. the flight takes no touch and the
// overlays that wait for one are made to take it, so elementFromPoint names the one drawn on top
async function topmost(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector(".sentmorph")!;
    const clips = shell.querySelectorAll(".sentmorph-clip");
    const box = clips[clips.length - 1].getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const top = document.elementFromPoint(x, y);
    return { x, y, width: box.width, height: box.height,
      flight: !!top && !!top.closest(".sentmorph"),
      named: top ? (top.closest("[id]")?.id || top.tagName) : null };
  });
}

test("the flight is topmost with no overlay, and every overlay is over it", async () => {
  const { page, problems } = await open("/m", PHONE);
  try {
    await page.addStyleTag({ content:
      ".sentmorph, .sentmorph *, #restarting, #serverdown, #setupcover, #signoutask{pointer-events:auto !important}" +
      "#restarting, #setupcover, #signoutask{transition:none !important}" });
    const shots = (name: string) => shot(page, name);

    await sendAndHold(page);
    const clear = await topmost(page);
    assert.ok(clear.width > 0 && clear.height > 0, "the flight's box had no size to read");
    assert.equal(clear.flight, true, "with no overlay the flight was not topmost, so the read cannot tell: " + clear.named);
    await shots("phone-flight-no-overlay");
    await release(page);

    for (const overlay of OVERLAYS) {
      await sendAndHold(page);
      await page.evaluate(overlay.show);
      const read = await topmost(page);
      await shots("phone-flight-over-" + overlay.id);
      assert.equal(read.flight, false, `the flight was drawn over ${overlay.name}`);
      assert.equal(read.named, overlay.id, `${overlay.name} was not what stood topmost: ${read.named}`);
      await page.evaluate(overlay.hide);
      await release(page);
      await page.evaluate("restart.answered(null)");   // the page's own const, so it is named from the page's scope
    }
    assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
  } finally {
    await page.close();
  }
});

// the Mac's board has the same flight and its covers stand far over it (#restarting 100001,
// the curtain 100002, against the flight's 10000), so the board is checked as it is: the
// flight is topmost on its own, and the board restarting is over it
test("on the Mac's board the flight is topmost on its own and the board restarting is over it", async () => {
  await clearLane();
  const id = await card("Flight on the board", "An answer on the card.");
  const { page, problems } = await open("/", DESKTOP);
  try {
    await page.addStyleTag({ content:
      ".sentmorph, .sentmorph *, #restarting{pointer-events:auto !important} #restarting{transition:none !important}" });
    await pickDesktopCard(page, id);
    await editorOn(page);
    for (const overlay of [null, "restart.away(); restart.away()"]) {
      await lay(page, "a message that flies out");
      await page.keyboard.press("Enter");
      await hold(page);
      if (overlay) await page.evaluate(overlay);
      const read = await topmost(page);
      await shot(page, "board-flight-" + (overlay ? "over-restarting" : "no-overlay"));
      assert.ok(read.width > 0 && read.height > 0, "the flight's box had no size to read");
      if (overlay) assert.equal(read.named, "restarting", "the board's cover was not topmost: " + read.named);
      else assert.equal(read.flight, true, "the flight was not topmost on its own: " + read.named);
      if (overlay) await page.evaluate("restart.answered(null)");
      await release(page);
      if (overlay) await until(page, () => !document.getElementById("restarting")!.classList.contains("on"), "the cover to go", 10000);
      await settle(200);
    }
    assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
  } finally {
    await page.close();
  }
});

// the sheets, for the covers a test cannot put up in a page that is already open
const ROOT = path.resolve(__dirname, "..");
const PAGE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const SHEET = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");

function rule(text: string, selector: string) {
  const at = text.indexOf("\n" + selector + "{");
  assert.ok(at >= 0, "no rule for " + selector);
  return text.slice(at, text.indexOf("}", at));
}
const zOf = (block: string) => { const found = /z-index:\s*(\d+)/.exec(block); return found ? Number(found[1]) : null; };

test("the phone's flight stands under every full-screen overlay and over the page's own layers", () => {
  // the flight: the shared sheet's number, unless the phone's own sheet gives it another
  // through --sent-z (the sheet reads the variable, with its own number as the fallback)
  const sheetRule = rule(SHEET, ".sentmorph");
  const fallback = /z-index:\s*var\(--sent-z,\s*(\d+)\)/.exec(sheetRule);
  const sheetZ = fallback ? Number(fallback[1]) : zOf(sheetRule);
  assert.ok(sheetZ !== null, "the shared sheet gives the flight no z-index");
  const own = /--sent-z:\s*(\d+)/.exec(PAGE);
  const flight = fallback && own ? Number(own[1]) : sheetZ!;

  // the full-screen overlays the phone has: each a fixed box over the whole screen
  const covers: [string, number][] = [];
  for (const id of ["setupcover", "restarting", "loading", "serverdown", "signoutask"]) {
    const found = PAGE.match(new RegExp("\\n\\s*#" + id + "\\{[^}]*\\}", "g")) || [];
    const z = [...found, ...(id === "restarting" ? [rule(SHEET, "#restarting")] : [])].map(zOf).find(value => value !== null);
    assert.ok(z !== undefined && z !== null, "#" + id + " has no z-index on the phone");
    covers.push(["#" + id, z]);
  }
  for (const [selector, z] of [
    [".qn-veil", zOf(rule(SHEET, ".qn-veil"))], [".sp-veil.up-veil", zOf(rule(SHEET, ".sp-veil.up-veil"))],
    [".rpt-veil.open", zOf(rule(SHEET, ".rpt-veil.open"))], ["#picfull", zOf(rule(SHEET, "#picfull"))],
  ] as [string, number | null][]) {
    assert.ok(z !== null, selector + " has no z-index");
    covers.push([selector, z]);
  }
  for (const [name, z] of covers) assert.ok(flight < z, `the flight (${flight}) stood over ${name} (${z})`);

  // the page's own layers the flight crosses: the page, the settings, the project list and its shade, the toasts
  for (const layer of ["#page", "#settings", "#projshade", "#projmenu", "#diagnostictoast", "#remotenote"]) {
    const z = zOf(rule(PAGE, "  " + layer));
    if (z !== null) assert.ok(flight > z, `the flight (${flight}) stood under ${layer} (${z})`);
  }
});
