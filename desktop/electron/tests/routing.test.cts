// steps 5.6 and 4.8 (E9, root S9) on today's board: a link in a card opens the board's
// own link menu, whose Open in browser asks the board's server (the fixture writes the
// address to the open log instead of starting Chrome) and whose Download is a download
// the app hands outside; a tear-out opens nothing; the spotify popup stays in the app;
// a script moving the board elsewhere, and a new window to a website, go outside; and
// no log line names a host. spotify is blocked in the session first (E17, isolation
// rule 8). no step picks Copy link: no run touches the Mac's clipboard
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("routing"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const windowCount = app => h.within(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 5000);

// the board's link menu (app/card-logic.js): its buttons' words, once it is up
const menuItems = board => h.within(board.evaluate(() => {
  const menu = document.querySelector(".app-link-menu");
  return menu ? [...menu.querySelectorAll("button")].map(b => b.textContent) : null;
}), 5000, "the link menu");
const pickItem = (board?, label?) => board.locator(".app-link-menu button", { hasText: label }).first().click();

test("the routing cases of root 5.6 on today's board", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.within(app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["*://accounts.spotify.com/*", "*://api.spotify.com/*"] }, (details, callback) => callback({ cancel: true }));
    }), 5000, "blocking spotify");
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);

    // a card whose reply holds a web link and a document attachment
    const made = await h.api(info, "POST", "/create?project=facilitator", "Routing card");
    const pdf = (await h.api(info, "POST", "/upload?name=routing-report.pdf", PDF)).url;
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id),
                "See [the example](https://example.com/) for the details.\n\n" + pdf + "\n");
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    const box = "#box-" + made.id;
    await h.waitFor(() => board.evaluate(sel => !!document.querySelector(sel + ".sel .attachment-document a.attachment-name"), box),
                    ok => ok, 15000);
    const windows = await windowCount(app);
    const out: any = (found.cases = {});

    // 1. a markdown link opens the board's own link menu, and nothing else happens
    let since = h.logLines(info).length;
    const opened = h.openLog(info).length;
    await board.locator(box + ' a[href="https://example.com/"]').first().click();
    out.menu = { items: await h.waitFor(() => menuItems(board), m => !!m, 5000) };
    await h.sleep(300);
    out.menu.openLog = h.openLog(info).length - opened;
    out.menu.windows = await windowCount(app);
    assert.deepEqual(out.menu.items, ["Copy link", "Open in browser"]);
    assert.equal(out.menu.openLog, 0, "a click on a link opened something");
    assert.equal(out.menu.windows, windows);

    // 2. its Open in browser goes through the board's server, which in a fixture
    // writes the address to the open log (in a person's day, Chrome opens it)
    await pickItem(board, "Open in browser");
    await h.waitFor(() => h.openLog(info), l => l.includes("https://example.com/"), 5000);
    out.openInBrowser = { openLog: h.openLog(info).slice(opened), windows: await windowCount(app),
                          menuClosed: (await menuItems(board)) === null };
    assert.equal(out.openInBrowser.windows, windows);
    assert.equal(out.openInBrowser.menuClosed, true);

    // 3. an attachment's name is its link: its menu's Open in browser hands the
    // upload's address out the same way
    await board.locator(box + " .attachment-document a.attachment-name").first().click();
    out.attachment = { items: await h.waitFor(() => menuItems(board), m => !!m, 5000) };
    await pickItem(board, "Open in browser");
    out.attachment.url = await h.waitFor(() => h.openLog(info).find(u => u === info.origin + pdf), u => !!u, 5000);
    out.attachment.windows = await windowCount(app);
    assert.deepEqual(out.attachment.items, ["Copy link", "Open in browser"]);
    assert.equal(out.attachment.windows, windows);

    // 3b. the link menu's Download (for a link that names one) clicks a download
    // anchor through the page's own clickDownload: a web download, handed outside
    // with its own address, and logged with the scheme alone
    since = h.logLines(info).length;
    await board.evaluate(href => {
      const a = document.createElement("a");
      a.href = href; a.download = "";
      clickDownload(a);
    }, pdf + "?download=1");
    const href = await h.waitFor(() => h.openLog(info).find(u => u === info.origin + pdf + "?download=1"), u => !!u, 5000);
    out.download = { url: href, line: h.logLines(info).slice(since).find(l => l.kind === "download"),
                     windows: await windowCount(app) };
    assert.ok(out.download.line, "no download line");
    assert.deepEqual([out.download.line.scheme, out.download.line.why], ["http", "download"]);
    assert.equal(out.download.windows, windows);

    // 4. a tab tear-out opens nothing and is logged as denied
    since = h.logLines(info).length;
    const tore = await board.evaluate(() => window.open(location.pathname + "?project=x", "_blank", "popup=yes") !== null);
    const denied = await h.waitForLog(info, l => l.kind === "nav-denied" && l.why === "tear-out", 5000, since);
    out.tearOut = { openedSomething: tore, line: denied, windows: await windowCount(app) };
    assert.equal(tore, false);
    assert.equal(out.tearOut.windows, windows);

    // 5. the spotify popup stays in the app, posts the code to the board and closes
    await board.evaluate(() => {
      window.__spotifyCodes = [];
      addEventListener("message", e => { if (e.data && e.data.spotifyCode) window.__spotifyCodes.push(e.data.spotifyCode); });
    });
    since = h.logLines(info).length;
    const popupSeen = app.waitForEvent("window", { timeout: 10000 }).then(p => p.url(), e => "not seen: " + e.message);
    await board.evaluate(() => { window.open("/?code=TEST", "spotify-connect", "width=520,height=720"); });
    const codes = await h.waitFor(() => board.evaluate(() => window.__spotifyCodes), c => c.includes("TEST"), 10000);
    const closedLine = await h.waitForLog(info, l => l.kind === "popup" && l.event === "closed", 10000, since);
    out.popup = { codes, popupUrl: await popupSeen,
                  lines: h.logLines(info).slice(since).filter(l => l.kind === "popup"),
                  windowsAfter: await h.waitFor(() => windowCount(app), n => n === windows, 5000),
                  openedOutside: h.openLog(info).some(u => u.includes("code=TEST")) };
    assert.ok(closedLine);
    assert.equal(out.popup.lines[0].event, "opened");
    assert.equal(out.popup.lines[0].why, "spotify");
    assert.equal(out.popup.openedOutside, false);
    // a background run's popup is shown without making the app the active one
    out.popup.focus = await h.focusSeen(app);
    assert.deepEqual(out.popup.focus, { appActive: 0, windowFocus: 0 }, "the popup took the focus");

    // 6. a script moving the board to another web address is cancelled and handed outside
    since = h.logLines(info).length;
    const before = h.openLog(info).filter(u => u === "https://example.com/").length;
    await board.evaluate(() => { location.href = "https://example.com/"; });
    await h.waitFor(() => h.openLog(info).filter(u => u === "https://example.com/").length, n => n === before + 1, 5000);
    await h.sleep(500);
    out.location = { url: board.url(), line: h.logLines(info).slice(since).find(l => l.kind === "open-outside"),
                     stillBoard: await board.evaluate(() => typeof lastState !== "undefined" && !!lastState) };
    assert.equal(out.location.url, info.origin + "/");
    assert.equal(out.location.line.why, "navigation");
    assert.equal(out.location.stillBoard, true);

    // 7. a new window to a website goes outside and opens no window
    since = h.logLines(info).length;
    await board.evaluate(() => { window.open("https://example.org/new-window", "_blank"); });
    await h.waitFor(() => h.openLog(info), l => l.includes("https://example.org/new-window"), 5000);
    out.newWindow = { line: h.logLines(info).slice(since).find(l => l.kind === "open-outside"),
                      windows: await windowCount(app) };
    assert.equal(out.newWindow.line.why, "new-window");
    assert.equal(out.newWindow.windows, windows);

    // no line of the app log names a host, or carries one in its text (S3)
    const lines = h.logLines(info);
    out.hosts = { withHost: lines.filter(l => "host" in l),
                  text: ["example.com", "example.org", "spotify.com"].filter(word => JSON.stringify(lines).includes(word)) };
    assert.deepEqual(out.hosts.withHost, []);
    assert.deepEqual(out.hosts.text, []);

    found.openLog = h.openLog(info);
    found.problems = problems;
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "routing");
    removeFixture(info);
  }
});
