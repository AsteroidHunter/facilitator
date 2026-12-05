// A sent message's flight stands under every full-screen overlay of the Mac's board.
//
// The report, from the phone and the same on the board: a message was typed and sent,
// and just as it went the screen that says the board is restarting came up, and the
// bubble flying out of the typing row was drawn on top of it. The flight (.sentmorph,
// card-tokens.css) is a child of the body with a z-index of 10000. The board's covers
// that stand over 10000 already hide it (the restarting cover, the startup curtain,
// the downloads' cover, the leave question, the onboarding), but its dimmed backdrops
// stand far under it: the project list's shade 39, the search's 41, the expanded magic
// box's 60, a veil 90 to 120 (the settings page, the report sheet, the update), the
// folder picker's 8000 and a picture opened full screen 9000. The flight was drawn
// across each of them. index.html lowers it to 37 while one of them is up, over the board's
// own layers and under the stage as the expanded box raises it (38, and the box's shade is a
// part of the stage), and leaves it at 10000 otherwise, over the page and its lists.
//
// What is checked, on the board at a Mac window's size, in a browser that is already
// running (the harness is tests/compose-cdp-fixture.cts: every tab is made in the
// background and nothing here launches, activates or closes a browser; the tab this
// file made is closed at its end). A reply is sent with Enter, the flight is held
// part of the way across with its animations and the page's frames, and the topmost
// thing at the middle of the flight's box is read, with the flight and the overlays
// made hit-testable for that:
//  - with no overlay up the flight is topmost, at the 10000 it has always had;
//  - with each full-screen overlay the board has up, the overlay is topmost, not the
//    flight: every one named above and the ones over it already;
//  - when the overlay goes the flight is over the page again, at 10000, a moment after
//    the overlay's own fade has run, not at once.
// The sheets are read too: the lowered number is under every overlay the sheets give
// the board and over its own layers, and the rule names every one of them.
// COMPOSE_AUDIT_SHOTS, a folder, takes a picture of each.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { settle, until, card, clearLane, open, shot, pickDesktopCard, editorOn, lay } = fixture;
type Page = import("puppeteer-core").Page;

// the harness copies a fixed list of the page files, so a few the page asks for are
// answered 404, and the folder picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;
// the window the board is read in, a Mac's
const MAC = { width: 1512, height: 950 };
// how far across its flight it is held
const PART = 0.2;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

// each overlay is put up the way the page puts it up where a test can do that. ids are the
// elements the topmost thing may be (the overlay, or the pop-up standing on it)
// lowers: the rule of the board's sheet puts the flight under it; the ones it does not name stand over 10000 already
interface Overlay { name: string; ids: string[]; lowers: boolean; show: string; hide: string }
const OVERLAYS: Overlay[] = [
  { name: "the board restarting (and the page reloading onto new files)", ids: ["restarting"], lowers: false,
    // the cover needs the board silent for 5 s (AWAY_MS): the first reading not answered is put 5 s back
    show: "(() => { const real = Date.now; Date.now = () => real.call(Date) - 5000; restart.away(); Date.now = real; restart.away(); })()", hide: "restart.answered(null)" },
  { name: "the project list's shade", ids: ["projshade", "projmenu"], lowers: true,
    show: "openProjMenu()", hide: "closeProjMenu()" },
  { name: "the search's shade", ids: ["searchshade", "searchpanel"], lowers: true,
    show: "searchBar.open()", hide: "searchBar.close(false)" },
  // the page puts these two classes on the body for as long as the expanded box's shade is up, and
  // lays the shade over the whole window in the stage's own pixels (magicPlaceBig)
  { name: "the expanded magic box's shade", ids: ["mbshade"], lowers: true,
    show: "(() => { const S = stageScale || 1, sr = document.getElementById('stage').getBoundingClientRect();" +
      " Object.assign(document.getElementById('mbshade').style, { left: (0 - sr.x) / S + 'px', top: (0 - sr.y) / S + 'px'," +
      " width: innerWidth / S + 'px', height: innerHeight / S + 'px' });" +
      " document.body.classList.add('mbbig', 'mbup'); })()",
    hide: "document.body.classList.remove('mbbig', 'mbup'); document.getElementById('mbshade').removeAttribute('style')" },
  { name: "a picture zoomed in the player's panel", ids: ["p3zoom"], lowers: true,
    show: "p3Layer().classList.add('on')", hide: "document.getElementById('p3zoom').classList.remove('on')" },
  { name: "the settings page's veil, and every pop-up on the same one", ids: ["flightshot"], lowers: true,
    show: "(() => { const veil = document.createElement('div'); veil.className = 'qn-veil sp-veil tk-shot-veil open';" +
      " veil.id = 'flightshot'; document.body.appendChild(veil); })()",
    hide: "document.getElementById('flightshot').remove()" },
  { name: "the report sheet", ids: ["flightveil"], lowers: true,
    show: "openReport({ step: 'a check' }, { notice: 'A notice over the card.' });" +
      " document.querySelector('.rpt-veil').id = 'flightveil'",
    hide: "document.querySelector('#flightveil .rpt-main').click()" },
  { name: "the downloads' cover", ids: ["setupcover"], lowers: true,
    show: "document.getElementById('setupcover').classList.add('open')",
    hide: "document.getElementById('setupcover').classList.remove('open')" },
  { name: "the folder picker's shade", ids: ["flightpicker"], lowers: true,
    show: "(() => { const veil = document.createElement('div'); veil.className = 'fp fp-veil'; veil.id = 'flightpicker';" +
      " document.body.appendChild(veil); })()",
    hide: "document.getElementById('flightpicker').remove()" },
  { name: "a picture opened full screen", ids: ["picfull"], lowers: true,
    show: "cardPictureLayer(document).classList.add('on')",
    hide: "document.getElementById('picfull').classList.remove('on')" },
  { name: "the leave question", ids: ["pagewarn"], lowers: false,
    show: "document.body.classList.add('pagewarn')", hide: "document.body.classList.remove('pagewarn')" },
  { name: "the startup curtain (put back over the open page, since a page that is open has lifted it)", ids: ["loading"], lowers: false,
    show: "(() => { const curtain = document.createElement('div'); curtain.id = 'loading'; document.body.appendChild(curtain); })()",
    hide: "document.getElementById('loading').remove()" },
];

// the page's own frames, held along with the flight's animations: the flight lands on its
// own frame clock (its step, in armSentMotion in card-logic.js), not when its animations end,
// so a moment part way across can only be read with both held
type FrameHold = { raw: (cb: FrameRequestCallback) => number; held: FrameRequestCallback[]; on: boolean };
type HoldingWindow = { frameHold?: FrameHold };

async function holdFrames(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as HoldingWindow;
    if (w.frameHold) return;
    const hold: FrameHold = { raw: window.requestAnimationFrame.bind(window), held: [], on: false };
    w.frameHold = hold;
    window.requestAnimationFrame = cb => { if (hold.on) { hold.held.push(cb); return 0; } return hold.raw(cb); };
  });
}

let round = 0;
// a card with an answer on it, shown, with the words typed in its row and the caret there,
// then Enter; the flight is held PART of the way across as soon as the page has made it
async function sendAndHold(page: Page) {
  await clearLane();
  round++;
  const id = await card(`flight ${round} Card`, "An answer on the card.");
  await pickDesktopCard(page, id);
  await editorOn(page);
  await lay(page, "a message that flies out");
  await holdFrames(page);
  await page.keyboard.press("Enter");
  await page.waitForFunction((part: number) => {
    const shell = document.querySelector(".sentmorph");
    const running = shell ? shell.getAnimations({ subtree: true }) : [];
    if (!running.length) return false;
    (window as unknown as HoldingWindow).frameHold!.on = true;
    for (const animation of running) {
      animation.pause();
      const end = Number(animation.effect!.getComputedTiming().endTime) || 0;
      animation.currentTime = Math.min(end - 1, end * part);
    }
    return true;
  }, { polling: "mutation", timeout: 5000 }, PART);
}

// the flight is let go to land, and the board's own reading of the send is waited for
async function release(page: Page) {
  await page.evaluate(() => {
    const hold = (window as unknown as HoldingWindow).frameHold!;
    hold.on = false;
    for (const cb of hold.held.splice(0)) hold.raw(cb);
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
      named: top ? (top.closest("[id]")?.id || top.tagName) : null,
      z: getComputedStyle(shell).zIndex };
  });
}

test("the flight is topmost with no overlay, and every overlay of the board is over it", async () => {
  const { page, problems } = await open("/", MAC);
  try {
    // the folder picker's sheet is not one the harness copies
    await page.addStyleTag({ content: fs.readFileSync(path.join(__dirname, "..", "folder-picker.css"), "utf8") });
    await page.addStyleTag({ content:
      ".sentmorph, .sentmorph *, #restarting, #setupcover, #picfull, #picfull *, #p3zoom, #pagewarn, #loading," +
      " #flightveil, #flightshot, #flightpicker, #projshade, #searchshade, #mbshade{pointer-events:auto !important}" +
      "#restarting, #setupcover{transition:none !important}" });

    await sendAndHold(page);
    const clear = await topmost(page);
    assert.ok(clear.width > 0 && clear.height > 0, "the flight's box had no size to read");
    assert.equal(clear.flight, true, "with no overlay the flight was not topmost, so the read cannot tell: " + clear.named);
    assert.equal(clear.z, "10000", "the flight's own height changed with no overlay up");
    await shot(page, "mac-flight-no-overlay");
    await release(page);

    const faults: string[] = [];
    for (const overlay of OVERLAYS) {
      await sendAndHold(page);
      await page.evaluate(overlay.show);
      const read = await topmost(page);
      // a picture waits for the overlay's own fade in, which the held flight does not mind
      if (fixture.SHOTS) await settle(450);
      await shot(page, "mac-flight-over-" + overlay.ids[0]);
      // every overlay is read, so one run names all that the flight crosses
      if (read.flight) faults.push(`the flight was drawn over ${overlay.name}`);
      else if (!overlay.ids.includes(read.named!)) faults.push(`${overlay.name} was not what stood topmost: ${read.named}`);
      // taken down, the flight is back where it stood on the page, and not before the
      // overlay's own fade out has run: read in the same moment the overlay goes
      const still = await page.evaluate(`(() => { ${overlay.hide}; return getComputedStyle(document.querySelector(".sentmorph")).zIndex; })()`);
      if (overlay.lowers && still === "10000") faults.push(`the flight was back at 10000 the moment ${overlay.name} went, before its fade out`);
      if (!overlay.lowers && still !== "10000") faults.push(`the flight stood at ${still} after ${overlay.name} went, which never lowered it`);
      await until(page, () => getComputedStyle(document.querySelector(".sentmorph")!).zIndex === "10000",
        `the flight to stand at 10000 again once ${overlay.name} went`, 5000);
      // the cover that fades takes its own time to go from the pointer and the eye
      await until(page, () => {
        const clips = document.querySelector(".sentmorph")!.querySelectorAll(".sentmorph-clip");
        const box = clips[clips.length - 1].getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return !!top && !!top.closest(".sentmorph");
      }, `the flight to stand over the page again after ${overlay.name}`, 5000);
      await release(page);
      await page.evaluate("restart.answered(null)");   // the page's own const, so it is named from the page's scope
      await until(page, () => !document.querySelector("#restarting.on, #restarting.said"), "the cover to go", 10000);
    }
    assert.deepEqual(faults, []);
    assert.deepEqual(problems.filter(note => !NOT_COPIED.test(note)), []);
  } finally {
    await page.close();
  }
});

// the sheets, for the overlays a test cannot put up as the page puts them up
const ROOT = path.resolve(__dirname, "..");
// the board's sheet is the style block of its page; the page's script is not read for rules
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PAGE = [...HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(found => found[1]).join("\n");
const SHEET = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const PICKER = fs.readFileSync(path.join(ROOT, "folder-picker.css"), "utf8");

interface Block { selectors: string[]; body: string }
function blocks(text: string): Block[] {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(found => ({ selectors: found[1].split(",").map(one => one.trim().replace(/\s+/g, " ")), body: found[2] }));
}
// every z-index a rule gives the selector, in the order the sheet has them
function zs(text: string, selector: string) {
  const found: number[] = [];
  for (const block of blocks(text)) {
    const z = /(?:^|[;\s])z-index:\s*(\d+)/.exec(block.body);
    if (z && block.selectors.includes(selector)) found.push(Number(z[1]));
  }
  return found;
}
function z(text: string, selector: string) {
  const found = zs(text, selector);
  assert.ok(found.length > 0, "no z-index for " + selector);
  return found[0];
}

test("while a full-screen overlay is up the board's flight stands under each one, and otherwise where it stood", () => {
  // where the flight stands on its own: the shared sheet's number
  const own = z(SHEET, ".sentmorph");
  assert.equal(own, 10000);

  // the board's rule that lowers it while an overlay is up, and the number it lowers it to
  const lowering = blocks(PAGE).filter(block => block.selectors.some(one => one.includes("> .sentmorph")));
  assert.equal(lowering.length, 1, "the board's sheet has no single rule lowering the flight under its overlays");
  const lowered = /z-index:\s*(\d+)/.exec(lowering[0].body);
  assert.ok(lowered, "the rule lowering the flight gives it no z-index");
  const low = Number(lowered[1]);
  // the overlays the body holds as children are named in the board's script, which marks the
  // body with overlayup while one of them is up (markCovers), and the rule reads that mark
  const covers = /\nmarkCovers\("([^"]+)"\);/.exec(HTML);
  assert.ok(covers, "the board's script marks no overlay on the body");
  assert.ok(lowering[0].selectors.join(", ").includes(".overlayup"), "the rule lowering the flight does not read the body's mark");
  const named = lowering[0].selectors.join(", ") + ", " + covers[1];

  // every full-screen overlay that stands under the flight's own 10000: each named by the
  // rule as it stands when it is up, and over the lowered flight
  const under: [string, string, number][] = [
    ["#projshade", ".projopen", z(PAGE, "body.focus #projshade")],
    ["#searchshade", ".searchopen", z(SHEET, "body #searchshade")],
    ["#mbshade", ".mbup", z(PAGE, "body.focus #mbshade")],
    ["#p3zoom", "#p3zoom.on", z(PAGE, "#p3zoom.on")],
    [".qn-veil", ".qn-veil.open", z(SHEET, ".qn-veil")],
    [".sp-veil.up-veil", ".qn-veil.open", z(SHEET, ".sp-veil.up-veil")],
    [".rpt-veil.open", ".qn-veil.open", z(SHEET, ".rpt-veil.open")],
    [".fp-veil", ".fp-veil", z(PICKER, ".fp-veil")],
    ["#picfull", "#picfull.on", z(SHEET, "#picfull")],
  ];
  for (const [name, mark, over] of under) {
    assert.ok(over < own, `${name} (${over}) is not under the flight (${own}), so it needs no naming`);
    assert.ok(named.includes(mark), `the rule lowering the flight does not name ${name} (${mark})`);
    assert.ok(low < over, `the lowered flight (${low}) stood over ${name} (${over})`);
  }

  // the board's covers that stand over the flight on their own, as they always have: the
  // rule does not name them and the flight is under each at either height
  for (const [name, over] of [
    ["#pagewarn", z(PAGE, "body.pagewarn #pagewarn")], ["#setupcover", z(PAGE, "#setupcover")],
    ["#phoneview", z(PAGE, "#phoneview")], ["#restarting", z(PAGE, "#restarting")],
    ["#loading", z(PAGE, "#loading")], ["#onboard", z(PAGE, "#onboard")],
  ] as [string, number][]) assert.ok(own < over, `${name} (${over}) is not over the flight (${own})`);

  // the board's own layers the flight crosses stand under it, lowered or not: the stage
  // (raised to 38 while the expanded box's shade is up), the bar, its toasts and its edge button
  const layers = [...zs(PAGE, "body.focus #stage"), z(PAGE, "#remotenote"), z(PAGE, "body.focus #respnav"), z(PAGE, "#edithandles")];
  for (const layer of layers) assert.ok(low > layer && own > layer, `the flight (${own}, ${low}) stood under a layer of ${layer}`);
  // the stage raised while the expanded box's shade is up holds that shade, so the flight, outside it,
  // can be under the shade only by being under the raised stage
  for (const raised of zs(PAGE, "body.focus.mbup #stage")) assert.ok(low < raised, `the lowered flight (${low}) stood over the raised stage (${raised})`);

  // and the lists over the page stand no higher than the flight on its own, which is
  // put on the page after them and so drawn over a list at its own height
  for (const list of [".cardlinkpick", ".app-link-menu"]) {
    assert.ok(own >= z(SHEET, list), `${list} stood over the flight (${own})`);
  }
});
