// step 4.14: root S9's routing table, row by row, and the addresses around it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { boardNavigation, boardNewWindow, popupNavigation, popupNewWindow, describe }: import("../../ts/pure/routing").Api = require("../../src/pure/routing");
const { downloadVerdict, savePath, safeName }: import("../../ts/pure/downloads").Api = require("../../src/pure/downloads");

const O = "http://127.0.0.1:38167";

test("navigation within the board's origin is allowed, any path", () => {
  for (const url of [O + "/", O + "/page", O + "/?project=x", O + "/#top", O + "/uploads/a.png", O + "/state"])
    assert.deepEqual(boardNavigation(url, O), { action: "allow" }, url);
});

test("navigation to another web address opens outside", () => {
  for (const url of ["https://example.com/", "http://example.com/x", "http://127.0.0.1:8877/", "http://localhost:38167/"])
    assert.deepEqual(boardNavigation(url, O), { action: "outside" }, url);
});

test("navigation to file:, data:, javascript:, mailto: or garbage is denied", () => {
  for (const url of ["file:///etc/hosts", "data:text/plain,x", "javascript:alert(1)", "mailto:a@example.com",
                     "chrome://settings", "not a url"])
    assert.deepEqual(boardNavigation(url, O), { action: "deny", why: "scheme" }, url);
});

test("the spotify sign-in window stays inside as a popup, by its name and address", () => {
  assert.deepEqual(boardNewWindow("https://accounts.spotify.com/authorize?x=1", "spotify-connect", O), { action: "popup" });
  assert.deepEqual(boardNewWindow(O + "/?code=TEST", "spotify-connect", O), { action: "popup" });
  // the same name to another address, or the address without the name, opens outside
  assert.deepEqual(boardNewWindow("https://evil.example/", "spotify-connect", O), { action: "outside" });
  assert.deepEqual(boardNewWindow("https://accounts.spotify.com/authorize", "", O), { action: "outside" });
});

test("tab tear-out is denied", () => {
  assert.deepEqual(boardNewWindow(O + "/?project=alpha", "_blank", O), { action: "deny", why: "tear-out" });
  assert.deepEqual(boardNewWindow(O + "/page?project=alpha", "", O), { action: "deny", why: "tear-out" });
});

test("other new windows to web addresses open outside, the board's uploads and # links included", () => {
  for (const url of ["https://example.com/", O + "/uploads/report.pdf", O + "/uploads/a.docx?download=1",
                     "https://developer.spotify.com/dashboard", O + "/#section", O + "/page"])
    assert.deepEqual(boardNewWindow(url, "_blank", O), { action: "outside" }, url);
});

test("any other new window is denied", () => {
  for (const url of ["file:///etc/hosts", "data:text/html,x", "javascript:void(0)", "mailto:a@example.com", "about:blank"])
    assert.deepEqual(boardNewWindow(url, "", O), { action: "deny", why: "scheme" }, url);
});

test("the popup may move over https and back to the board; plain http elsewhere opens outside", () => {
  assert.deepEqual(popupNavigation("https://accounts.spotify.com/login", O), { action: "allow" });
  assert.deepEqual(popupNavigation("https://www.spotify.com/", O), { action: "allow" });
  assert.deepEqual(popupNavigation(O + "/?code=abc", O), { action: "allow" });
  assert.deepEqual(popupNavigation("http://example.com/", O), { action: "outside" });
  assert.deepEqual(popupNavigation("file:///etc/hosts", O), { action: "deny", why: "scheme" });
  assert.deepEqual(popupNewWindow("https://example.com/"), { action: "outside" });
  assert.deepEqual(popupNewWindow("javascript:1"), { action: "deny", why: "scheme" });
});

test("a log line learns only the scheme, never the host", () => {
  assert.deepEqual(describe("https://example.com/private/path?token=x#y"), { scheme: "https" });
  assert.deepEqual(describe("file:///Users/someone/secret"), { scheme: "file" });
  assert.deepEqual(describe("blob:" + O + "/0b4f"), { scheme: "blob" });
  assert.deepEqual(describe("nonsense"), { scheme: null });
});

test("the board's own blob: and data: downloads are saved; web downloads go outside; others nowhere", () => {
  // the token chart's picture: a blob: address the board made (app/home-widgets.js)
  assert.deepEqual(downloadVerdict("blob:" + O + "/6f1c-41", O, true), { action: "save" });
  assert.deepEqual(downloadVerdict("blob:" + O + "/6f1c-41", O, false), { action: "save" });
  assert.deepEqual(downloadVerdict("blob:https://example.com/6f1c", O, false), { action: "deny", why: "origin" });
  assert.deepEqual(downloadVerdict("blob:http://127.0.0.1:8877/6f1c", O, true), { action: "deny", why: "origin" });
  assert.deepEqual(downloadVerdict("data:image/png;base64,iVBORw0KGgo=", O, true), { action: "save" });
  assert.deepEqual(downloadVerdict("data:image/png;base64,iVBORw0KGgo=", O, false), { action: "deny", why: "origin" });
  assert.deepEqual(downloadVerdict(O + "/uploads/report.pdf", O, true), { action: "outside" });
  assert.deepEqual(downloadVerdict("https://example.com/a.zip", O, false), { action: "outside" });
  assert.deepEqual(downloadVerdict("file:///etc/hosts", O, true), { action: "deny", why: "scheme" });
  assert.deepEqual(downloadVerdict("nonsense", O, true), { action: "deny", why: "scheme" });
});

test("a saved download takes chrome's numbering when its name is taken, and stays in its folder", () => {
  const taken = new Set(["/d/facilitator-tokens-daily-2026-10-18.png", "/d/facilitator-tokens-daily-2026-10-18 (1).png"]);
  const exists: (p: string) => boolean = p => taken.has(p);
  assert.equal(savePath("/d", "facilitator-tokens-daily-2026-10-18.png", exists),
               "/d/facilitator-tokens-daily-2026-10-18 (2).png");
  assert.equal(savePath("/d", "fresh.png", exists), "/d/fresh.png");
  assert.equal(savePath("/d", "../../etc/passwd", exists), "/d/passwd");
  assert.equal(savePath("/d", ".hidden", exists), "/d/hidden");
  assert.equal(savePath("/d", "", exists), "/d/download");
  assert.equal(safeName("a/b/c.txt"), "c.txt");
});
