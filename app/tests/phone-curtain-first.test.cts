// The globe comes first in the phone page. The page the board sends (m.html with the two sheets
// written in, server.py _get_phone_page) starts with the head's metas, a small sheet of the
// curtain's own rules, the curtain, the script that draws its ball, and a marker; everything else
// (the page's own sheet, the shared scripts, the markup) follows the marker. The phone can paint
// the globe as soon as the first of the page has come, where it used to wait for the 99 KB of
// styles in front of it, and the worker forwards that part as the curtain, whole, before the rest
// (m-sw.js CURTAIN_END, held equal to the marker here). The script ends within the first 16 KB
// sent, compressed as the board sends the page (gzip level 6). No browser, no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const MARKER = "<!-- the curtain ends here -->";
const FIRST_SENT = 16 * 1024;

// the page as the board sends it: the two sheets' text in place of their links
function pageSent(): string {
  let page = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const sheets: [string, string, string][] = [
    ['<link rel="stylesheet" href="/card-tokens.css">', "card-tokens.css", '<style data-sheet="/card-tokens.css">'],
    ['<link id="homesheet" rel="stylesheet" href="/home-widgets.css">', "home-widgets.css", '<style id="homesheet" data-sheet="/home-widgets.css">'],
  ];
  for (const [link, name, tag] of sheets) {
    assert.equal(page.split(link).length, 2, `the page does not carry ${link} once`);
    page = page.replace(link, tag + "\n" + fs.readFileSync(path.join(ROOT, name), "utf8") + "</style>");
  }
  return page;
}

// the head of the page, to and with the marker
function head(page: string): string {
  const at = page.indexOf(MARKER);
  assert.ok(at > 0, "the page has no curtain marker");
  return page.slice(0, at + MARKER.length);
}

test("the marker stands once, after the curtain's script and before the page's own sheet", () => {
  const page = pageSent();
  assert.equal(page.split(MARKER).length, 2, "the marker is not in the page once");
  const at = page.indexOf(MARKER);
  const script = page.lastIndexOf("</script>", at);
  assert.ok(script > page.indexOf('<div id="loading"'), "the marker does not follow the curtain");
  assert.equal(page.slice(script + "</script>".length, at), "\n", "something stands between the curtain's script and its marker");
  assert.ok(page.slice(0, at).includes("function faceWorker(here){"), "the ball's script is not before the marker");
  // the page's own sheet, and every script and sheet it loads, come after
  for (const later of ["--sink:.015;", '<style data-sheet="/card-tokens.css">', '<style id="homesheet"', '<script src="/card-logic.js">', '<div id="page">'])
    assert.ok(page.indexOf(later) > at, `${later} is before the marker`);
});

test("nothing before the marker is fetched or waited for: no script or sheet to load, only the metas, the curtain's own sheet, the curtain and its script", () => {
  const before = head(pageSent());
  assert.equal(/<script\b[^>]*\bsrc\s*=/i.test(before), false, "a script is loaded before the marker");
  assert.equal(/<link\b[^>]*rel=["']stylesheet["']/i.test(before), false, "a sheet is linked before the marker");
  assert.equal(/@import/.test(before), false);
  // the head's own parts: its metas and links to the manifest and icons, one small sheet, then the body
  const allowed = new Set(["html", "head", "meta", "title", "link", "style", "body", "div", "svg", "defs", "path", "script"]);
  for (const found of before.matchAll(/<\/?(\w+)\b/g)) assert.ok(allowed.has(found[1].toLowerCase()), `<${found[1]}> stands before the marker`);
  assert.equal((before.match(/<style\b/g) || []).length, 1, "more than one sheet stands before the curtain");
  assert.equal((before.match(/<script\b/g) || []).length, 1, "more than the ball's script stands before the marker");
  // the root's measure moved with the curtain, which falls back to it, and is nowhere else
  const sheet = before.slice(before.indexOf("<style>"), before.indexOf("</style>"));
  for (const rule of [":root{--root-h:100%}", "@media (display-mode:standalone){ :root{--root-h:100vh} }", "html{height:var(--root-h); -webkit-text-size-adjust:100%}"]) {
    assert.ok(sheet.includes(rule), `the curtain's sheet lacks ${rule}`);
    assert.equal(pageSent().split(rule).length, 2, `${rule} is in the page more than once`);
  }
  assert.ok(sheet.includes("#loading{") && sheet.includes("#loading .globe{") && sheet.includes("#loading.down .globe{border-color:#A8442A}"));
});

test("the ball's script ends within the first 16 KB sent", () => {
  const before = head(pageSent());
  // the head compressed as the board compresses the page (gzip level 6)
  const sent = zlib.gzipSync(before, { level: 6 }).length;
  assert.ok(sent > 8000, `the head compresses to only ${sent} bytes: the coastline is not in it`);
  assert.ok(sent < FIRST_SENT, `the curtain and the ball's script need ${sent} bytes sent, past the first ${FIRST_SENT}`);
});

test("the worker forwards the curtain at the page's own marker", () => {
  const worker = fs.readFileSync(path.join(ROOT, "m-sw.js"), "utf8");
  const named = /const CURTAIN_END = "([^"]+)";/.exec(worker);
  assert.ok(named, "the worker has no CURTAIN_END");
  assert.equal(named[1], MARKER, "the worker splits the page at another line than the page's marker");
});
