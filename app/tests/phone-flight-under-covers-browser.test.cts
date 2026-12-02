// A sent message's flight stands under every full-screen overlay of the phone page.
//
// The report: a message was typed and sent, and just as it went the screen that says
// the board cannot be reached came up, and the bubble flying out of the typing row
// was drawn on top of it. The flight (.sentmorph, card-tokens.css) is a child of the
// body with a z-index of its own (10000), and the phone's covers (#setupcover 38,
// #restarting 39, the startup curtain 40, #serverdown 50) stood under it, so the grey
// bubble crossed the white. A cover is white over everything, the bubble included. The
// phone's sheet (m.html) lowers the flight under the lowest of them while one is up,
// and leaves it where it was otherwise, over the page and its lists.
//
// What is checked, on the phone page at an iPhone's size, in a browser that is already
// running (the harness is tests/compose-cdp-fixture.cts: every tab is made in the
// background and nothing here launches, activates or closes a browser; the tab this file
// made is closed at its end). A reply is sent with Enter, the flight's animations are
// held where the page first drew them, and the topmost thing at the middle of the
// flight's box is read, with the flight and the overlays made hit-testable for that:
//  - with no overlay up the flight is topmost, so the read can tell;
//  - with each full-screen overlay the phone has up, the overlay is topmost, not the
//    flight: the board restarting (two readings in a row the board did not answer,
//    which is also the page that says it is reloading onto new files), the server-down
//    screen, the downloads' cover, the sign out question, the report sheet, a picture
//    opened full screen, the home page's picture sheet, and the startup curtain (put
//    back over the open page, since a page that is open has lifted it);
//  - a send made with the card link list up flies over the list at every moment it
//    crosses it, as it did before the covers were put over the flight.
// The page's own sheet is read too: the flight's z-index while an overlay is up must be
// under every full-screen overlay the sheets give the phone, its own z-index over the
// page's layers and its lists, and the rule must name every one of the overlays.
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
type PageHooks = { boardAway(response: null): void;
  openReport(fields: { step: string }, opts: { notice: string }): unknown;
  cardPictureLayer(doc: Document): HTMLElement };
// each overlay is put up the way the page puts it up where a test can do that, and
// the id is the element the topmost thing is looked for in
const OVERLAYS: Overlay[] = [
  { name: "the board restarting (and the page reloading onto new files)", id: "restarting",
    // the cover needs the board silent for 5 s (AWAY_MS): the first reading not answered is put 5 s back
    show: () => { const p = window as unknown as PageHooks; const real = Date.now; Date.now = () => real.call(Date) - 5000;
      p.boardAway(null); Date.now = real; p.boardAway(null); },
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
  { name: "the report sheet", id: "flightveil",
    show: () => { (window as unknown as PageHooks).openReport({ step: "a check" }, { notice: "A notice over the card." });
      document.querySelector(".rpt-veil")!.id = "flightveil"; },
    hide: () => { document.querySelector<HTMLElement>("#flightveil .rpt-main")!.click(); } },
  { name: "a picture opened full screen", id: "picfull",
    show: () => { (window as unknown as PageHooks).cardPictureLayer(document).classList.add("on"); },
    hide: () => { document.getElementById("picfull")!.classList.remove("on"); } },
  { name: "the home page's picture sheet", id: "flightshot",
    show: () => { const veil = document.createElement("div");
      veil.className = "qn-veil sp-veil tk-shot-veil open"; veil.id = "flightshot"; document.body.appendChild(veil); },
    hide: () => { document.getElementById("flightshot")!.remove(); } },
  // shown as the installed app shows it: a browser tab hides it (display-mode: browser)
  { name: "the startup curtain", id: "loading",
    show: () => { const curtain = document.createElement("div"); curtain.id = "loading";
      curtain.style.display = "block"; document.body.appendChild(curtain); },
    hide: () => { document.getElementById("loading")!.remove(); } },
];

let round = 0;
// a card with an answer on it, shown, with the words typed in its row and the caret there,
// then Enter; the flight is held as soon as the page has made it
async function sendAndHold(page: Page) {
  await clearLane();
  round++;
  const made = await api("/create?project=facilitator", `flight ${round} Card`);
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
      ".sentmorph, .sentmorph *, #restarting, #serverdown, #setupcover, #signoutask, #flightveil, #picfull, #picfull *," +
      " #flightshot, #loading{pointer-events:auto !important}" +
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

// the page's own frames, held along with the flight's animations: the flight lands on its
// own frame clock (its step, in armSentMotion in card-logic.js), not when its animations end,
// so a moment later in the flight can only be read with both held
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

// the moments of the flight where it crosses the box named, each with the middle of
// where the two meet and what is topmost there
async function crossings(page: Page, selector: string) {
  return page.evaluate(where => {
    const shell = document.querySelector(".sentmorph")!;
    const over = document.querySelector(where)!.getBoundingClientRect();
    const seen: { at: number; flight: boolean; named: string | null }[] = [];
    for (let step = 0; step <= 20; step++) {
      for (const animation of shell.getAnimations({ subtree: true })) {
        const end = Number(animation.effect!.getComputedTiming().endTime) || 0;
        animation.currentTime = Math.min(end - 1, end * step / 20);
      }
      const clips = shell.querySelectorAll(".sentmorph-clip");
      const box = clips[clips.length - 1].getBoundingClientRect();
      const left = Math.max(box.left, over.left), right = Math.min(box.right, over.right);
      const top = Math.max(box.top, over.top), bottom = Math.min(box.bottom, over.bottom);
      if (right - left < 4 || bottom - top < 4) continue;
      const found = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      seen.push({ at: step / 20, flight: !!found && !!found.closest(".sentmorph"),
        named: found ? (found.closest("[id]")?.id || found.tagName) : null });
    }
    return seen;
  }, selector);
}

// a message sent with the card link list standing over the row, which the send leaves up
// (the send button takes the press and the caret stays in the row), flies up across the
// list and over it, as it did before the covers were put over the flight
test("a send made with the card link list open flies over the list", async () => {
  await clearLane();
  await card("Alpha target Card", "An answer on it.");
  const id = await card("Flight over the list Card", "An answer on the card.");
  const { page, problems } = await open("/m", PHONE);
  try {
    await page.addStyleTag({ content: ".sentmorph, .sentmorph *{pointer-events:auto !important}" });
    await until(page, which => !!lastState && lastState.boxes.some(b => b.id === which && b.ball === "you"),
      "the card on the page", 20000, id);
    await page.evaluate(which => select(which), id);
    await until(page, which => document.querySelector("article.box.sel")?.id === "box-" + which, "the card on show", 10000, id);
    await settle(250);
    await page.evaluate(which => { const row = els[which].ta; row.blur(); row.focus(); }, id);
    await until(page, which => ComposeFormat.focused(els[which].ta), "the caret in the row", 10000, id);
    await page.keyboard.type("see [[Alpha");
    await until(page, () => { const list = document.getElementById("cardlinkpick"); return !!list && !list.hidden; },
      "the card link list", 10000);
    await holdFrames(page);
    await page.tap("article.box.sel .sendbtn.show");
    await page.waitForFunction(() => {
      const shell = document.querySelector(".sentmorph");
      const running = shell ? shell.getAnimations({ subtree: true }) : [];
      if (!running.length) return false;
      (window as unknown as HoldingWindow).frameHold!.on = true;
      for (const animation of running) animation.pause();
      return true;
    }, { polling: "mutation", timeout: 5000 });
    assert.equal(await page.evaluate(() => !document.getElementById("cardlinkpick")!.hidden), true,
      "the list was not up during the flight, so the flight cannot be read over it");
    const met = await crossings(page, "#cardlinkpick");
    await shot(page, "phone-flight-over-cardlinkpick");
    assert.ok(met.length > 0, "the flight never crossed the list");
    for (const one of met) assert.equal(one.flight, true, `at ${one.at} of the flight the list stood over it: ${one.named}`);
    await page.evaluate(() => {
      const hold = (window as unknown as HoldingWindow).frameHold!;
      hold.on = false;
      for (const cb of hold.held.splice(0)) hold.raw(cb);
    });
    await release(page);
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
    // the cover needs the board silent for 5 s (AWAY_MS): the first reading not answered is put 5 s back
    for (const overlay of [null, "(() => { const real = Date.now; Date.now = () => real.call(Date) - 5000; restart.away(); Date.now = real; restart.away(); })()"]) {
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

// the sheets, for the overlays a test cannot put up as the page puts them up
const ROOT = path.resolve(__dirname, "..");
const PAGE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const SHEET = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");

function rule(text: string, selector: string) {
  const at = text.indexOf("\n" + selector + "{");
  assert.ok(at >= 0, "no rule for " + selector);
  return text.slice(at, text.indexOf("}", at));
}
const zOf = (block: string) => { const found = /z-index:\s*(\d+)/.exec(block); return found ? Number(found[1]) : null; };

test("while a full-screen overlay is up the phone's flight stands under each one, and otherwise where it stood", () => {
  // where the flight stands on its own: the shared sheet's number
  const own = zOf(rule(SHEET, ".sentmorph"));
  assert.ok(own !== null, "the shared sheet gives the flight no z-index");

  // the phone's rule that lowers it while an overlay is up, and the number it lowers it to
  const at = PAGE.search(/\n\s*body:is\(\.down, \.overlayup\) > \.sentmorph\{/);
  assert.ok(at >= 0, "the phone's sheet has no rule lowering the flight under its overlays");
  const lowRule = PAGE.slice(at, PAGE.indexOf("}", at) + 1);
  const lowered = zOf(lowRule);
  assert.ok(lowered !== null, "the rule lowering the flight gives it no z-index");
  // the server-down screen marks the body itself (body.down); the overlays the body holds as
  // children are named in the page's script, which marks the body with overlayup while one of
  // them is up (markCovers)
  const marked = /\nmarkCovers\("([^"]+)"\);/.exec(PAGE);
  assert.ok(marked, "the phone's script marks no overlay on the body");
  const lowering = lowRule + "\n" + marked[1];

  // every full-screen overlay the phone has: each a fixed box over the whole screen, named
  // by the rule as it stands when it is up, and over the lowered flight
  const covers: [string, string, number][] = [];
  for (const [id, named] of [["setupcover", ".qn-veil.open"], ["restarting", "#restarting:is(.on, .said)"],
    ["loading", "#loading,"], ["serverdown", "body:is(.down,"], ["signoutask", "#signoutask:not([hidden])"]]) {
    const found = PAGE.match(new RegExp("\\n\\s*#" + id + "\\{[^}]*\\}", "g")) || [];
    const z = [...found, ...(id === "restarting" ? [rule(SHEET, "#restarting")] : [])].map(zOf).find(value => value !== null);
    assert.ok(z !== undefined && z !== null, "#" + id + " has no z-index on the phone");
    covers.push(["#" + id, named, z]);
  }
  for (const [selector, named, z] of [
    [".qn-veil", ".qn-veil.open", zOf(rule(SHEET, ".qn-veil"))],
    [".sp-veil.up-veil", ".qn-veil.open", zOf(rule(SHEET, ".sp-veil.up-veil"))],
    [".rpt-veil.open", ".qn-veil.open", zOf(rule(SHEET, ".rpt-veil.open"))],
    ["#picfull", "#picfull.on", zOf(rule(SHEET, "#picfull"))],
  ] as [string, string, number | null][]) {
    assert.ok(z !== null, selector + " has no z-index");
    covers.push([selector, named, z]);
  }
  for (const [name, named, z] of covers) {
    assert.ok(lowering.includes(named), `the rule lowering the flight does not name ${name} (${named})`);
    assert.ok(lowered! < z, `the lowered flight (${lowered}) stood over ${name} (${z})`);
  }

  // the page's own layers the flight crosses stand under it, lowered or not: the page,
  // the settings, the project list and its shade, the toasts
  for (const layer of ["#page", "#settings", "#projshade", "#projmenu", "#diagnostictoast", "#remotenote"]) {
    const z = zOf(rule(PAGE, "  " + layer));
    if (z !== null) assert.ok(lowered! > z && own! > z, `the flight (${own}, ${lowered}) stood under ${layer} (${z})`);
  }
  // and the lists over the page stand no higher than the flight on its own, which is
  // put on the page after them and so drawn over a list at its own height
  for (const list of [".cardlinkpick", ".app-link-menu"]) {
    const z = zOf(rule(SHEET, list));
    assert.ok(z !== null && own! >= z, `${list} (${z}) stood over the flight (${own})`);
  }
});
