// step 5.9, the feature tour: on a fixture with two lanes beside the board's own, each
// entry point of root 5.9 is tried in turn and recorded as working or broken, with
// the page errors collected. an item that breaks is recorded and the tour goes on;
// the test fails at the end if any item broke
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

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

test("the feature tour of root 5.9", { timeout: 600000 }, async () => {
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
    await h.usable(info, "launch", began, 60000);
    found.session = await h.sessionState(app);

    const read = (fn, arg) => h.within(board.evaluate(fn, arg), 5000, "a page read");
    const until = (fn, arg, ms = 10000) => h.waitFor(() => read(fn, arg), v => !!v, ms, 100);
    const blur = () => board.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
    const boxOf = async id => (await h.api(info, "GET", "/state")).boxes.find(b => b.id === id);
    const pick = async id => {
      await until(cardId => typeof els !== "undefined" && !!els[cardId], id, 15000);
      await board.evaluate(cardId => select(cardId), id);
      await until(cardId => !!document.querySelector("#box-" + cardId + ".sel"), id);
    };
    const cards = [];
    for (const title of ["Tour card one", "Tour card two"]) {
      const made = await h.api(info, "POST", "/create?owner=facilitator", title);
      await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), "An answer for " + title + ".");
      cards.push(made.id);
    }
    await until(ids => ids.every(id => typeof els !== "undefined" && !!els[id]), cards, 15000);

    await item("project tabs and Command-1 to 9", async () => {
      await board.locator('#tabbar .ptab[data-owner="alpha"]').click();
      await until(() => activeOwner === "alpha");
      const owners = await read(() => rowsOf(lastState));
      await board.keyboard.press("Meta+3");
      await until(o => activeOwner === o, owners[2]);
      await board.keyboard.press("Meta+1");
      await until(o => activeOwner === o, owners[0]);
      return { owners, clickedTo: "alpha", commandThree: owners[2], commandOne: owners[0] };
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

    await item("the right composer", async () => {
      await pick(cards[0]);
      await board.locator("#xcswitch").click();
      await until(() => localStorage.getItem("composer.right") === "1");
      const shown = await read(() => document.getElementById("xcomposer").getAttribute("aria-hidden"));
      await board.locator("#xcomposer textarea").first().focus().catch(() => {});
      await board.keyboard.type("words in the right composer");
      const draft = await read(id => els[id].ta.value, cards[0]);
      await board.locator("#xcswitch").click();
      await until(() => localStorage.getItem("composer.right") !== "1");
      const back = await read(id => els[id].ta.value, cards[0]);
      return { ariaHidden: shown, draftWhileRight: draft, draftBack: back };
    });

    await item("the sun chip and the section keys", async () => {
      await pick(cards[1]);
      await board.evaluate(id => { els[id].ta.value = ""; els[id].ta.dispatchEvent(new Event("input", { bubbles: true })); }, cards[1]);
      await blur();
      await board.keyboard.press("]");
      await h.waitFor(() => boxOf(cards[1]), b => b.parked === true, 5000);
      await pick(cards[1]);
      const sun = await board.evaluateHandle(id => els[id].sun, cards[1]);
      await sun.asElement().click();
      await h.waitFor(() => boxOf(cards[1]), b => b.parked === false, 5000);
      return { keyParked: true, sunWoke: true };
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

    await item("the home page with /tokens/daily", async () => {
      const daily = board.waitForResponse(r => new URL(r.url()).pathname === "/tokens/daily", { timeout: 15000 });
      await board.locator("#homeico").click();
      const answer = await daily;
      const drawn = await until(() => document.getElementById("homeplot") && document.getElementById("homeplot").children.length > 0);
      await h.capture(app, path.join(shots, "home.png"));
      await board.locator("#homeico").click();
      return { status: answer.status(), drawn };
    });

    await item("the file navigator on a fixture lane with Command-S", async () => {
      await board.evaluate(() => setTab("alpha"));
      const box = await until(() => FILENAV_MOUNTS.alpha && FILENAV_MOUNTS.alpha.box);
      const row = board.locator("#" + box + " .fnavrow", { hasText: "notes.md" }).first();
      await row.waitFor({ timeout: 15000 });
      await row.dblclick();
      await until(where => !!document.querySelector("#" + where + ".editing .cm-content"), box, 15000);
      await board.locator("#" + box + " .cm-content").click();
      await board.keyboard.press("Meta+ArrowDown");
      await board.keyboard.type("Saved from the tour.");
      const saved = board.waitForResponse(r => new URL(r.url()).pathname === "/navsave", { timeout: 10000 });
      await board.keyboard.press("Meta+s");
      const status = (await saved).status();
      const file = path.join(info.fixture, "lanes", "alpha", "alpha-internal", "notes.md");
      const onDisk = fs.readFileSync(file, "utf8").includes("Saved from the tour.");
      await board.evaluate(() => setTab("facilitator"));
      if (!onDisk) throw new Error("the saved words are not on disk");
      return { status, onDisk };
    });

    await item("the quick note from its corner", async () => {
      const size = await read(() => [innerWidth, innerHeight]);
      await board.mouse.move(size[0] - 40, size[1] - 40);
      await board.mouse.move(size[0] - 5, size[1] - 5, { steps: 4 });
      const out = await until(() => document.querySelector(".qnpeek") && document.querySelector(".qnpeek").classList.contains("out"));
      await h.capture(app, path.join(shots, "quick-note-peek.png"));
      await board.mouse.move(size[0] / 2, size[1] / 2);
      return { peekOut: out };
    });

    await item("edit-mode arranging and Option-drag", async () => {
      const centre = id => read(regionId => {
        const r = document.getElementById(regionId).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, id);
      await board.locator("#editbtn").click();
      await until(() => document.body.classList.contains("editmode"));
      const c = await centre("clockbox");
      await board.mouse.move(c.x, c.y);
      await board.mouse.down();
      await board.mouse.move(c.x + 60, c.y + 30, { steps: 8 });
      await board.mouse.up();
      const moved = await until(() => localStorage.getItem("pos.facilitator.clockbox"));
      await board.locator("#editbtn").click();
      await until(() => !document.body.classList.contains("editmode"));
      const m = await centre("magic1");
      await board.keyboard.down("Alt");
      await board.mouse.move(m.x, m.y);
      await board.mouse.down();
      await board.mouse.move(m.x - 50, m.y - 20, { steps: 8 });
      await board.mouse.up();
      await board.keyboard.up("Alt");
      const optionDragged = await until(() => localStorage.getItem("pos.facilitator.magic1"));
      await h.capture(app, path.join(shots, "arranged.png"));
      return { editDrag: moved, optionDrag: optionDragged };
    });

    await item("the Spotify player's stub", async () => {
      const label = await until(() => document.querySelector("#magic1 .spconnect") && document.querySelector("#magic1 .spconnect").textContent);
      await board.locator("#magic1 .spconnect").click();
      const opened = await h.waitFor(() => h.openLog(info), l => l.some(u => u.includes("spotify.com")), 5000);
      return { label, openedOutside: opened.filter(u => u.includes("spotify.com")) };
    });

    await item("the sent and answered panels", async () => {
      const made = await h.api(info, "POST", "/create?owner=facilitator", "Tour panels card");
      await pick(made.id);
      const text = "A message for the sent panel.";
      await board.evaluate(([id, value]) => {
        els[id].ta.value = value;
        els[id].ta.dispatchEvent(new Event("input", { bubbles: true }));
      }, [made.id, text]);
      await until(id => els[id].send.classList.contains("show"), made.id);
      await board.locator("#box-" + made.id + " .sendbtn").click();
      const sent = await until(([id, value]) => {
        const p = document.querySelector("#box-" + id + " .sentwrap .answered.sent");
        return !!p && p.textContent.includes(value);
      }, [made.id, text]);
      const claim = await h.api(info, "GET", "/wait?owner=facilitator&timeout=20&agent=tour", undefined, 30000);
      if (claim.box !== made.id) throw new Error("the wait answered with another card");
      await h.api(info, "POST", "/ack?owner=facilitator&token=" + encodeURIComponent(claim.ack));
      await h.api(info, "GET", "/fresh?owner=facilitator");
      await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), "The answer to the sent panel message.\n");
      const answered = await until(([id, value]) => {
        const p = document.querySelector("#box-" + id + " .answwrap .answered");
        return !!p && p.textContent.includes(value);
      }, [made.id, text], 20000);
      return { sentPanel: sent, answeredPanel: answered };
    });

    await item("the page view", async () => {
      await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("page-view").click()), 5000);
      await h.waitFor(() => board.url(), u => u === info.origin + "/page", 15000);
      await until(() => typeof ownerReady !== "undefined" && ownerReady && document.body.classList.contains("docview"), undefined, 15000);
      const t = Date.now();
      await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("board").click()), 5000);
      await h.usable(info, "reload", t, 30000);
      return { pageView: true, backToBoard: board.url() };
    });

    await item("the new-project folder chooser, answered by the stub", async () => {
      await until(() => !!document.querySelector("#tabbar .ptabplus"), undefined, 15000);
      await board.locator("#tabbar .ptabplus").click();
      await until(() => document.body.classList.contains("choosing"));
      const picked = board.waitForResponse(r => new URL(r.url()).pathname === "/pickdir", { timeout: 10000 });
      const project = board.waitForResponse(r => new URL(r.url()).pathname === "/project", { timeout: 10000 });
      await board.locator("#npstart").click();
      const pickStatus = (await picked).status();
      const projectStatus = (await project).status();
      const lane = await until(() => activeOwner !== "__new__" && !document.body.classList.contains("choosing") &&
        lastState && lastState.pwds && lastState.pwds[activeOwner] ? activeOwner : null);
      const pwd = await read(ow => lastState.pwds[ow], lane);
      return { pickStatus, projectStatus, lane, folderIsTheStub: pwd === info.env.FACILITATOR_PICKDIR_STUB };
    });

    found.problems = problems;
    await h.capture(app, path.join(shots, "end.png"));
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "tour");
    removeFixture(info);
  }
  const broken = Object.entries(found.items).filter(([, v]) => !v.working).map(([k, v]) => k + ": " + v.error);
  assert.deepEqual(broken, []);
});
