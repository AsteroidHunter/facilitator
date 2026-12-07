// the board window's back history: the window loads an empty page before the
// board (src/board-window.js), so the mouse's Back side button, a swipe or the page's own
// history.back() once took the window to that empty page and blanked the board. every
// page the window loads is now the only entry in its history, so Back has nowhere to go.
// the app starts as macOS starts it at login (FACILITATOR_APP_AS_LOGIN): the board window
// is made and the board loaded in it, and no window is ever shown on the Mac
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
after(() => owner.check());

const laidOut = board => board.evaluate(() => document.body.classList.contains("layout-ready"));

test("Back from the board has nowhere to go, and the board stays showing", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    app = await h.launchApp(info, { env: { FACILITATOR_APP_AS_LOGIN: "1" } });
    const board = await h.boardPage(app, info.origin, 60000);
    await h.waitFor(() => laidOut(board), ok => ok, 60000);

    // the board window's own account of its history, read in the main process, and whether
    // the page in it is the board's (its address) and drawn (its layout is ready)
    const look = async (page = "/") => {
      const window = await h.within(app.evaluate(() => {
        const wc = globalThis.facilitatorTest.boardWindow().webContents;
        const nav = wc.navigationHistory;
        return { url: wc.getURL(), canGoBack: nav.canGoBack(), canGoForward: nav.canGoForward(),
                 entries: nav.getAllEntries().map(e => e.url) };
      }), 5000, "the window's history");
      const onPage = window.url === info.origin + page;
      const drawn = onPage && page === "/" ? await h.within(laidOut(board), 5000, "the board's layout") : onPage;
      return { canGoBack: window.canGoBack, canGoForward: window.canGoForward, entries: window.entries.length,
               onPage, drawn, url: onPage ? page : window.url };
    };
    const behind = { canGoBack: false, canGoForward: false, entries: 1 };
    const facts: Record<string, any> = {};

    // the board is loaded and the empty page before it is not behind it
    facts.loaded = await look();

    // the Back a mouse button, a swipe or the page's own code makes, and then Forward
    await board.goBack();
    await h.sleep(1000);
    facts.back = await look();
    await board.goForward();
    await h.sleep(1000);
    facts.forward = await look();

    // a reload, and a load of another page of the board (the phone's), leave nothing behind either
    await board.reload();
    await h.waitFor(() => laidOut(board), ok => ok, 60000);
    facts.reloaded = await look();
    await board.goto(info.origin + "/m", { waitUntil: "load" });
    facts.phone = await look("/m");
    await board.goBack();
    await h.sleep(1000);
    facts.phoneBack = await look("/m");

    const shown = page => ({ ...behind, onPage: true, drawn: true, url: page });
    assert.deepEqual(facts, { loaded: shown("/"), back: shown("/"), forward: shown("/"), reloaded: shown("/"),
                              phone: shown("/m"), phoneBack: shown("/m") });
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "board-back");
    removeFixture(info);
  }
});
