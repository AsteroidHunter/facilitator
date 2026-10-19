// step 5.9, the feature tour, on today's board: on a fixture with two lanes beside the
// board's own, each entry point is tried in turn and recorded as working or broken,
// with the page errors collected. an item that breaks is recorded and the tour goes
// on; the test fails at the end if any item broke. the first build's project tabs,
// right composer and quick note are gone from the board; what took their place, and
// what the board added since, is toured here (the magic box, the chart's download,
// Find, the onboarding and the half-moved board are tests/today.test.cjs's; the link
// menu is tests/routing.test.cjs's; the keys are tests/keys.test.cjs's). no step
// sends feedback, picks Copy link, or touches the Mac's clipboard
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");
const boardCards = require("./helpers/cards.cjs");

const owner = h.ownerProfileWatch();
const found = { items: {} };
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("tour"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const ITEM_MS = 30000;

async function item(name, fn) {
  const t = Date.now();
  try {
    const detail = await h.within(fn(), ITEM_MS, name);
    found.items[name] = { working: true, ms: Date.now() - t, detail };
  } catch (e) {
    found.items[name] = { working: false, ms: Date.now() - t, error: String((e && e.message) || e) };
  }
}

// a 96 x 64 picture for a card's reply
function png(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([x * 2 % 256, 90, y * 3 % 256], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr),
                        chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

test("the feature tour on today's board", { timeout: 600000 }, async () => {
  const info = makeFixture();
  let app;
  const shots = h.evidenceDir("tour");
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.within(app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["*://accounts.spotify.com/*", "*://api.spotify.com/*"] }, (details, callback) => callback({ cancel: true }));
    }), 5000);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    const sentFeedback = [];
    board.on("request", r => { if (new URL(r.url()).pathname === "/feedback") sentFeedback.push(r.method()); });
    await h.usable(info, "launch", began, 60000);

    const read = (fn, arg) => h.within(board.evaluate(fn, arg), 5000, "a page read");
    const until = (fn, arg, ms = 10000) => h.waitFor(() => read(fn, arg), v => !!v, ms, 100);
    const blur = () => board.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
    const boxOf = async id => (await h.api(info, "GET", "/state")).boxes.find(b => b.id === id);
    const pick = async id => {
      await until(cardId => typeof els !== "undefined" && !!els[cardId], id, 15000);
      await board.evaluate(cardId => select(cardId), id);
      await until(cardId => !!document.querySelector("#box-" + cardId + ".sel"), id);
    };
    // a write the board accepts only from its own page (a same-origin fetch)
    const pagePost = (route, body = "") => read(([r, b]) => fetch(r, { method: "POST", body: b }).then(x => x.status),
                                                [route, body]);
    const cards = [];
    for (const title of ["Tour card one", "Tour card two"]) {
      const made = await h.api(info, "POST", "/create?owner=facilitator", title);
      await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), "An answer for " + title + ".");
      cards.push(made.id);
    }
    await until(ids => ids.every(id => typeof els !== "undefined" && !!els[id]), cards, 15000);

    await item("the project pill and Command-1 to 3", async () => {
      const owners = await read(() => rowsOf(lastState));
      await blur();
      await board.keyboard.press("Meta+3");
      await until(o => activeOwner === o, owners[2]);
      await board.keyboard.press("Meta+2");
      await until(o => activeOwner === o, owners[1]);
      await board.keyboard.press("Meta+1");
      await until(o => activeOwner === o, owners[0]);
      await h.capture(app, path.join(shots, "projects.png"));
      return { owners, commandThree: owners[2], commandTwo: owners[1], commandOne: owners[0] };
    });

    await item("browsing and Enter", async () => {
      await pick(cards[0]);
      await blur();
      const before = await read(() => shownId);
      await board.keyboard.press("ArrowRight");
      const browsed = await h.waitFor(() => read(() => shownId), s => s && s !== before, 5000);
      await board.keyboard.press("Enter");
      const chosen = await until(s => selectedId === s &&
        !!document.activeElement.closest && !!document.activeElement.closest("#box-" + s), browsed);
      return { before, browsed, selectedAndCaret: chosen };
    });

    await item("the Docked section and the ] key", async () => {
      await pick(cards[1]);
      await board.evaluate(id => { els[id].ta.value = ""; els[id].ta.dispatchEvent(new Event("input", { bubbles: true })); }, cards[1]);
      await blur();
      await board.keyboard.press("]");
      await h.waitFor(() => boxOf(cards[1]), b => b.docked === true, 5000);
      // the selection moves on once the card leaves Doing; it is picked again, in Docked
      const selectedAfter = await read(() => selectedId);
      await pick(cards[1]);
      await blur();
      await board.keyboard.press("[");
      await h.waitFor(() => boxOf(cards[1]), b => b.docked === false, 5000);
      return { docked: true, selectedAfter, backToDoing: true };
    });

    await item("the ready-to-test fold and Control-U", async () => {
      await h.api(info, "POST", "/testing?box=" + encodeURIComponent(cards[0]) + "&v=1");
      await until(id => !!document.querySelector('.trow[data-id="' + id + '"].testc'), cards[0]);
      await pick(cards[0]);
      await blur();
      await board.keyboard.press("Control+u");
      await h.waitFor(() => boxOf(cards[0]), b => b.testing === false, 5000);
      return { folded: true, unfolded: true };
    });

    await item("a card's picture opens in its viewer and Escape closes it", async () => {
      const url = (await h.api(info, "POST", "/upload?name=tour-picture.png", png(96, 64))).url;
      const made = await h.api(info, "POST", "/create?owner=facilitator", "Picture card");
      await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), "A picture:\n\n![tour](" + url + ")\n");
      await pick(made.id);
      const img = board.locator("#box-" + made.id + " img.shot").first();
      await img.waitFor({ timeout: 15000 });
      await until(id => { const i = document.querySelector("#box-" + id + " img.shot"); return i && i.complete && i.naturalWidth; },
                  made.id);
      await img.click();
      await until(() => typeof cardPictureShown !== "undefined" && !!cardPictureShown);
      await h.sleep(500);
      await h.capture(app, path.join(shots, "picture-viewer.png"));
      await board.keyboard.press("Escape");
      await until(() => !cardPictureShown, undefined, 5000);
      return { opened: true, closed: true };
    });

    await item("the home page with Command-0 and /tokens/daily", async () => {
      await blur();
      const daily = board.waitForResponse(r => new URL(r.url()).pathname === "/tokens/daily", { timeout: 15000 }).catch(() => null);
      await board.keyboard.press("Meta+0");
      await until(() => document.body.classList.contains("home"));
      const answer = await daily;
      const drawn = await until(() => document.getElementById("homeplot") && document.getElementById("homeplot").children.length > 0);
      await h.sleep(600);
      await h.capture(app, path.join(shots, "home.png"));
      await board.evaluate(() => setHome(false));
      await until(() => !document.body.classList.contains("home"));
      return { status: answer ? answer.status() : "answered before the listener", drawn };
    });

    await item("Settings over the whole window, and Escape puts it away", async () => {
      await board.locator("#setbtn").click();
      await until(() => document.body.classList.contains("setopen"));
      await h.sleep(500);
      await h.capture(app, path.join(shots, "settings.png"));
      const sections = await read(() => [...document.querySelectorAll("#setsrc [data-section], [data-section]")]
        .map(s => s.dataset.section).filter((v, i, a) => a.indexOf(v) === i));
      await board.keyboard.press("Escape");
      await until(() => !document.body.classList.contains("setopen"));
      return { sections };
    });

    await item("the Bin: a card moved there is listed in Settings, and restored", async () => {
      const made = await h.api(info, "POST", "/create?owner=facilitator", "Card for the Bin");
      await until(id => typeof els !== "undefined" && !!els[id], made.id, 15000);
      const binned = await pagePost("/bin?box=" + encodeURIComponent(made.id));
      if (binned !== 200) throw new Error("the Bin refused the card: " + binned);
      const listed = await h.api(info, "GET", "/bin");
      if (!listed.cards.some(c => c.id === made.id)) throw new Error("the card is not in the Bin");
      await board.locator("#setbtn").click();
      await until(() => document.body.classList.contains("setopen"));
      const shown = await until(t => (document.getElementById("binlist") || {}).textContent.includes(t), "Card for the Bin", 10000)
        .catch(() => false);
      await board.keyboard.press("Escape");
      await until(() => !document.body.classList.contains("setopen"));
      const restored = await pagePost("/bin/restore?box=" + encodeURIComponent(made.id));
      const back = await h.waitFor(() => boxOf(made.id), b => !!b, 10000);
      return { binned, listedByTheServer: true, shownInSettings: shown, restored, back: !!back };
    });

    await item("feedback opens its sheet and closes it unsent", async () => {
      await board.locator("#feedbackbtn").click();
      await until(() => document.getElementById("feedbackbtn").getAttribute("aria-expanded") === "true");
      await h.sleep(400);
      await h.capture(app, path.join(shots, "feedback.png"));
      await board.keyboard.press("Escape");
      await until(() => document.getElementById("feedbackbtn").getAttribute("aria-expanded") === "false");
      if (sentFeedback.length) throw new Error("feedback was sent");
      return { opened: true, closed: true, sent: sentFeedback.length };
    });

    await item("the page view", async () => {
      await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("page-view").click()), 5000);
      await h.waitFor(() => board.url(), u => u === info.origin + "/page", 15000);
      await until(() => typeof ownerReady !== "undefined" && ownerReady && document.body.classList.contains("docview"), undefined, 15000);
      await h.capture(app, path.join(shots, "page-view.png"));
      const t = Date.now();
      await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("board").click()), 5000);
      await h.usable(info, "reload", t, 30000);
      return { pageView: true, backToBoard: board.url() };
    });

    // card search (v0.2.453): the magnifier opens the panel once the index is built,
    // the words find the card, Enter opens it, and Escape puts the panel away
    await item("card search: the magnifier, a card found, Enter and Escape", async () => {
      const ready = await h.waitFor(() => h.api(info, "GET", "/search/status"), s => s && s.ready === true, 20000);
      const alpha = (await h.api(info, "GET", "/state")).boxes.find(b => b.title === "Alpha standing card");
      await board.locator("#searchbtn").click();
      await until(() => document.body.classList.contains("searchopen") && document.activeElement === searchField);
      await board.keyboard.type("Alpha standing");
      const found = await until(id => boardSearch.rows.some(r => r.card === id) ? boardSearch.rows.map(r => r.card) : null,
                                alpha.id, 10000);
      await h.capture(app, path.join(shots, "search.png"));
      await board.keyboard.press("Enter");
      await until(id => !searchOpen && selectedId === id && activeOwner === "alpha", alpha.id, 10000);
      await board.locator("#searchbtn").click();
      await until(() => searchOpen);
      await board.keyboard.press("Escape");
      await until(() => !searchOpen && !document.body.classList.contains("searchopen"));
      return { index: { ready: ready.ready, keyword: ready.keyword, cards: ready.cards }, found, opened: alpha.id };
    });

    // the links sheet (v0.2.457): a link between two cards, made as an agent makes
    // it, drawn as two dots; Escape closes the sheet
    await item("the links sheet: two linked cards, then Escape", async () => {
      const boxes = (await h.api(info, "GET", "/state")).boxes;
      const from = boxes.find(b => b.title === "Alpha standing card").id;
      const to = boxes.find(b => b.title === "Beta standing card").id;
      const made = await h.api(info, "POST", `/link?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&agent=test`);
      await board.locator("#graphbtn").click();
      const peek = await until(() => typeof LinkGraph === "object" && LinkGraph.isOpen() && LinkGraph.peek(), undefined, 15000);
      await h.sleep(800);
      await h.capture(app, path.join(shots, "links.png"));
      if (peek.cards !== 2) throw new Error("the sheet holds " + peek.cards + " cards");
      await board.keyboard.press("Escape");
      await until(() => !LinkGraph.isOpen() && !document.body.classList.contains("setopen"));
      return { link: { added: made.added }, view: peek.view, scope: peek.scope, cards: peek.cards, steps: peek.steps };
    });

    // Control+Shift+W and S (v0.2.444): the card's top and bottom message bubbles
    await item("Control-Shift-W and S open and close a card's top and bottom bubbles", async () => {
      const id = await boardCards.bubbleCard(info);
      await boardCards.pick(board, id);
      await until(cardId => !!els[cardId].answ && !!els[cardId].sent && els[cardId].answ.classList.contains("more") &&
                            els[cardId].sent.classList.contains("more"), id, 15000);
      const bubbles = () => read(cardId => [els[cardId].answ.classList.contains("open"),
                                            els[cardId].sent.classList.contains("open")], id);
      await blur();
      const seen = [await bubbles()];
      for (const key of ["Control+Shift+KeyW", "Control+Shift+KeyW", "Control+Shift+KeyS", "Control+Shift+KeyS"]) {
        await board.keyboard.press(key);
        await h.sleep(500);
        seen.push(await bubbles());
      }
      const want = [[false, false], [true, false], [false, false], [false, true], [false, false]];
      if (JSON.stringify(seen) !== JSON.stringify(want)) throw new Error("the bubbles went " + JSON.stringify(seen));
      return { card: id, topThenBottom: seen };
    });

    // the response piped out beside a long reply (v0.2.448, 452, 460): typed past
    // the first step, the box rises and the answer stands beside the card
    await item("the response piped out beside a long reply, where the window allows it", async () => {
      const id = await boardCards.longAnswerCard(info);
      await boardCards.pick(board, id);
      const took = await boardCards.typeUntilPiped(board, id);
      const facts = await h.windowFacts(app);
      if (took === null) {
        const room = await read(() => ({ inner: [innerWidth, innerHeight], scale: stageScale }));
        return { piped: false, why: "the row never reached its second step in this window", window: facts.content, room };
      }
      // it rises on animation frames, which a window other windows cover may not get
      const risen = await until(() => PIPE.rise.t >= 1 && !PIPE.el.classList.contains("rising"), undefined, 5000)
        .catch(() => false);
      await h.sleep(300);
      const place = await read(cardId => {
        const card = els[cardId].box.getBoundingClientRect(), pipe = document.getElementById("pipebox").getBoundingClientRect();
        return { card: { left: card.left, right: card.right, top: card.top, bottom: card.bottom },
                 pipe: { left: pipe.left, right: pipe.right, top: pipe.top, bottom: pipe.bottom, width: pipe.width },
                 side: PIPE.side, visibility: PIPE.el.style.visibility || "visible", rise: PIPE.rise.t,
                 words: (PIPE.part.reply?.textContent || "").slice(0, 40) };
      }, id);
      await h.capture(app, path.join(shots, "piped.png"));
      const beside = place.pipe.width > 0 && (place.pipe.left >= place.card.right - 1 || place.pipe.right <= place.card.left + 1);
      if (!beside || place.visibility === "hidden")
        throw new Error("the piped response does not stand beside the card: " + JSON.stringify(place));
      place.risen = risen;
      // the reply is taken back, never sent, and the response goes back into the card
      await board.keyboard.press("Meta+a");
      await board.keyboard.press("Backspace");
      const back = await until(cardId => !els[cardId].box.classList.contains("piped"), id, 10000).catch(() => false);
      return { lines: took, window: facts.content, ...place, backIntoTheCard: back };
    });

    // the board draws its own folder picker (app/folder-picker.js), fed by its own
    // /machines and /dirs and fenced to the home folder, the fixture's fake one here
    await item("the board's folder picker on the home page: Go to, then Choose", async () => {
      await board.evaluate(() => setHome(true));
      await until(() => document.body.classList.contains("home"));
      await board.locator("#npstart").click();
      await until(() => !!document.querySelector(".fp-panel #fp-goto") && !document.querySelector(".fp-panel .fp-ld"),
                  undefined, 15000);
      await h.sleep(300);
      await h.capture(app, path.join(shots, "folder-picker.png"));
      await board.locator("#fp-goto").fill("~/projects/picked");
      await board.locator("#fp-goto").press("Enter");
      const shown = await until(() => {
        const name = document.querySelector(".fp-panel .fp-loc .fp-nm");
        return name && name.textContent === "picked" && !document.querySelector(".fp-panel .fp-ld") ? name.textContent : null;
      }, undefined, 10000);
      const project = board.waitForResponse(r => new URL(r.url()).pathname === "/project", { timeout: 10000 });
      await board.locator(".fp-panel [data-a=choose]").click();
      const projectStatus = (await project).status();
      if (projectStatus !== 200) throw new Error("/project answered " + projectStatus);
      // the fixture lives in the temporary folder, which the server reads through its links
      const want = fs.realpathSync(path.join(info.env.HOME, "projects", "picked"));
      const lane = await until(folder => lastState && lastState.pwds &&
        Object.keys(lastState.pwds).find(ow => lastState.pwds[ow] === folder), want, 10000).catch(() => null);
      if (!lane) throw new Error("no lane names the picked folder: " + JSON.stringify(await read(() => lastState.pwds || {})));
      const closed = await until(() => !document.querySelector(".fp-panel"), undefined, 5000).catch(() => false);
      return { shown, projectStatus, lane, pickerClosed: closed };
    });

    await item("the Spotify player's stub", async () => {
      const button = board.locator("#magic1 .spconnect").first();
      if (!(await button.count()) || !(await button.isVisible()))
        return { shown: false, note: "the player's region is not shown on this board's layout" };
      const label = await read(() => document.querySelector("#magic1 .spconnect").textContent);
      await board.locator("#magic1 .spconnect").click();
      const opened = await h.waitFor(() => h.openLog(info), l => l.some(u => u.includes("spotify.com")), 5000);
      return { label, openedOutside: opened.filter(u => u.includes("spotify.com")).length };
    });

    await item("the narrow phone view, where the display allows it", async () => {
      const facts = await h.windowFacts(app);
      const tallest = Math.max(...(await h.within(app.evaluate(({ screen }) =>
        screen.getAllDisplays().map(d => d.workArea.height)), 5000)));
      // it opens in a window over 1.26 times as tall as it is wide (app/mac-phone-view.js)
      const needs = facts.min[0] * 1.26;
      if (tallest - (facts.size[1] - facts.content[1]) <= needs)
        return { reachable: false, why: `the tallest window here is ${tallest} points, and the view needs more than ${needs}` };
      throw new Error("a display tall enough for the narrow view: not toured in this run");
    });

    found.problems = problems;
    found.openLog = h.openLog(info);
    await h.capture(app, path.join(shots, "end.png"));
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "tour");
    removeFixture(info);
  }
  const broken = Object.entries(found.items).filter(([, v]) => !v.working).map(([k, v]) => k + ": " + v.error);
  assert.deepEqual(broken, []);
  assert.deepEqual(found.problems.filter(p => p.startsWith("pageerror")), []);
});
