// steps 5.6 and 4.8 (E9, root S9): the six routing cases on one fixture, with the open
// log standing in for the default browser. spotify is blocked in the session first
// (E17, isolation rule 8)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("routing"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const windowCount = app => h.within(app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 5000);

test("the six routing cases of root 5.6", { timeout: 240000 }, async () => {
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
    const made = await h.api(info, "POST", "/create?owner=facilitator", "Routing card");
    const pdf = (await h.api(info, "POST", "/upload?name=routing-report.pdf", PDF)).url;
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id),
                "See [the example](https://example.com/) for the details.\n\n" + pdf + "\n");
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    const box = "#box-" + made.id;
    await h.waitFor(() => board.evaluate(sel => !!document.querySelector(sel + ".sel .attachment-links a[download]"), box),
                    ok => ok, 15000);
    const windows = await windowCount(app);
    const out = (found.cases = {});

    // 1. a markdown link to https://example.com/ opens outside and opens no window
    let since = h.logLines(info).length;
    await board.locator(box + ' a[href="https://example.com/"]').first().click();
    await h.waitFor(() => h.openLog(info), l => l.includes("https://example.com/"), 5000);
    out.link = { openLog: h.openLog(info), line: h.logLines(info).slice(since).find(l => l.kind === "open-outside"),
                 windows: await windowCount(app) };
    assert.equal(out.link.windows, windows);
    assert.equal(out.link.line.host, "example.com");

    // 2. the attachment's Open link opens its /uploads/ address outside
    since = h.logLines(info).length;
    const openHref = info.origin + pdf;
    await board.locator(box + " .attachment-links a:not([download])").first().click();
    await h.waitFor(() => h.openLog(info), l => l.includes(openHref), 5000);
    out.open = { url: openHref, line: h.logLines(info).slice(since).find(l => l.kind === "open-outside"),
                 windows: await windowCount(app) };
    assert.equal(out.open.windows, windows);

    // 3. the Download link is a download, handed outside with its ?download=1 address
    since = h.logLines(info).length;
    const downloadHref = info.origin + pdf + "?download=1";
    await board.locator(box + " .attachment-links a[download]").first().click();
    await h.waitFor(() => h.openLog(info), l => l.includes(downloadHref), 5000);
    out.download = { url: downloadHref, line: h.logLines(info).slice(since).find(l => l.kind === "download"),
                     windows: await windowCount(app) };
    assert.ok(out.download.line, "no download line");
    assert.equal(out.download.windows, windows);

    // 4. a tab tear-out opens nothing and is logged as denied
    since = h.logLines(info).length;
    const opened = await board.evaluate(() => window.open(location.pathname + "?project=x", "_blank", "popup=yes") !== null);
    const denied = await h.waitForLog(info, l => l.kind === "nav-denied" && l.why === "tear-out", 5000, since);
    out.tearOut = { openedSomething: opened, line: denied, windows: await windowCount(app) };
    assert.equal(opened, false);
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
    assert.equal(out.popup.lines[0].host, "127.0.0.1");
    assert.equal(out.popup.openedOutside, false);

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

    found.openLog = h.openLog(info);
    found.problems = problems;
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "routing");
    removeFixture(info);
  }
});
