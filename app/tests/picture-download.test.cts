// The download button on a picture, in a card's words and in a card's box, on the
// Mac board and on the phone: the copy button of a code block in the same style, at
// the picture's top right corner, one button and no share button. A picture drawn
// in a reply wears it; a code block keeps only its copy button; an agent's html
// page (a frame) and the pictures inside it are not drawn by the board at all, so
// they have none. A press saves the picture under its own file name: a download on
// the Mac and in a phone's browser, and on a phone's installed app, where WebKit
// leaves the app on a page it cannot leave after a download link, the share sheet
// with the file. No browser: the markup is read from the renderer, the sheet as
// text, and the press runs against stand-in page objects.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = process.env.PICTURE_DOWNLOAD_SOURCE_ROOT || path.join(__dirname, "..");
const read: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");
const MARKDOWN = read("card-markdown.js");
const SHEET = read("card-tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
const PAGE = read("page.html");
const PHONE = read("m.html");
const BOARD = read("index.html");
const markdown: CardMarkdownApi = require(path.join(ROOT, "card-markdown.js"));

// ---- the markup ----------------------------------------------------------------

const buttons = (html: string) => (html.match(/<button[^>]*class="dlbtn"/g) || []).length;

test("a reply with a picture draws the download button right after the picture, in a box of the picture's own size", () => {
  const html = markdown.render("Here it is.\n\n![plot](/uploads/1791398534302337004-plot.png)");
  assert.match(html, /<span class="shotwrap"><img class="shot" src="\/uploads\/1791398534302337004-plot\.png" alt="plot">/);
  assert.match(html, /<\/svg><\/button><\/span><\/p>$/, "the button closes the wrapper, after the picture");
  assert.equal(buttons(html), 1, "one button, and no share button");
  assert.match(html, /<button type="button" class="dlbtn" aria-label="download image" data-tip="Download Image">/);
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.doesNotMatch(html, /share/i);
  assert.doesNotMatch(html, /copybtn/);
  // a bare address of an uploaded picture is a picture too
  assert.equal(buttons(markdown.render("/uploads/1791398534302337004-plot.png")), 1);
});

test("a reply with a code block still draws only the copy button", () => {
  const html = markdown.render("```js\nconst a = 1;\n```");
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.match(html, /<button type="button" class="copybtn" aria-label="copy code" data-tip="Copy Code">/);
  assert.equal(buttons(html), 0);
  assert.doesNotMatch(html, /shotwrap/);
  // words with both: one of each, each on its own
  const both = markdown.render("```\nx\n```\n\n![plot](/uploads/plot.png)");
  assert.equal((both.match(/class="copybtn"/g) || []).length, 1);
  assert.equal(buttons(both), 1);
});

test("what is not a picture gets no button: a link's label, video, audio, a document, a remote address", () => {
  // the renderer takes the first closing bracket, so a picture reaches a link's label only as a bare address
  const linked = markdown.render("[look /uploads/plot.png now](https://example.com/page)");
  assert.match(linked, /<a href="https:\/\/example\.com\/page"[^>]*>look <img class="shot" src="\/uploads\/plot\.png" alt=""> now<\/a>/);
  assert.equal(buttons(linked), 0, "a press on a button inside a link would be the link's");
  assert.equal(buttons(markdown.render("[a](https://example.com) /uploads/plot.png")), 1, "the picture after the link is drawn as any other");
  for (const name of ["clip.mp4", "song.mp3", "paper.pdf", "notes.docx"])
    assert.equal(buttons(markdown.render("/uploads/" + name)), 0, name);
  assert.equal(buttons(markdown.render("![remote](https://example.com/plot.png)")), 0);
  assert.equal(buttons(markdown.render("just words, and `code`")), 0);
});

test("pictures in a row make the grid as before, with a button on each", () => {
  const html = markdown.render("![a](/uploads/a.png) ![b](/uploads/b.png)");
  assert.match(html, /^<span class="shotgrid" data-n="2"><span class="shotwrap"><img class="shot" src="\/uploads\/a\.png" alt="a">.*<\/button><\/span><span class="shotwrap"><img class="shot" src="\/uploads\/b\.png" alt="b">/);
  assert.equal(buttons(html), 2);
  const lines = markdown.render("![a](/uploads/a.png)\n![b](/uploads/b.png)\n![c](/uploads/c.png)");
  assert.equal((lines.match(/class="shotgrid"/g) || []).length, 0);
  assert.equal(buttons(lines), 3);
});

test("the file name a picture is saved under is its own, less the number the board put before it", () => {
  assert.equal(markdown.pictureName("/uploads/1791398534302337004-plot.png", undefined, "image/png"), "plot.png");
  assert.equal(markdown.pictureName("/uploads/plot%20two.jpeg?x=1#y", undefined, "image/jpeg"), "plot two.jpeg");
  assert.equal(markdown.pictureName("/uploads/1791398534302337-shot", undefined, "image/webp"), "shot.webp", "no extension: the type's own");
  assert.equal(markdown.pictureName("/magic/img?box=p1&rev=3", "Drawing", "image/svg+xml"), "Drawing.svg", "a box's picture takes the box's title");
  assert.equal(markdown.pictureName("/magic/img?box=p1&rev=3", "My chart.png", "image/png"), "My chart.png");
  assert.equal(markdown.pictureName("/magic/img?box=p1&rev=3", "a/b:c*d?", "image/gif"), "a b c d.gif", "nothing a file name cannot hold");
  assert.equal(markdown.pictureName("/uploads/", undefined, "image/png"), "picture.png");
});

// ---- the sheet -----------------------------------------------------------------

function declarations(body: string) {
  return Object.fromEntries(body.split(";").map(d => d.split(/:(.*)/s)).filter(d => d[1] !== undefined)
    .map(([name, value]) => [name.trim(), value.trim()]));
}
const outside = (sheet: string) => sheet.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
const rulesIn = (sheet: string, selector: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, sel]) => sel.trim() === selector).map(([, , body]) => declarations(body));
const plain = (selector: string, sheet = SHEET) => rulesIn(outside(sheet), selector);
const touch = (selector: string, sheet = SHEET) => [...sheet.matchAll(/@media\s*\(\s*hover\s*:\s*none\s*\)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)]
  .flatMap(([, inner]) => rulesIn(inner, selector));
const BUTTON = ".cardmd .shotwrap .dlbtn, .magicbox .dlbtn";
const COPY = ".cardmd .codeblockwrap .copybtn";

test("the download button is the copy button's own style: same corner, size, colours, shadow and hover", () => {
  const [mine] = plain(BUTTON), [copy] = plain(COPY);
  for (const property of ["position", "top", "right", "padding", "display", "align-items", "color", "background", "z-index",
    "box-shadow", "border", "border-radius", "cursor", "user-select", "-webkit-user-select", "opacity", "pointer-events", "transition"])
    assert.equal(mine[property], copy[property], property);
  assert.equal(mine.opacity, "0", "hidden until the pointer is over the picture");
  assert.equal(mine["pointer-events"], "none");
  const [over] = plain(".cardmd .shotwrap:hover .dlbtn, .magicbox .mbbody:hover > .dlbtn");
  assert.equal(over.opacity, "1");
  assert.equal(over["pointer-events"], "auto");
  assert.equal(plain(".cardmd .shotwrap .dlbtn:hover, .magicbox .dlbtn:hover")[0].color, "var(--ink)");
  assert.equal(plain(".cardmd .codeblockwrap .copybtn:hover")[0].color, "var(--ink)", "as the copy button's");
  assert.ok(!/purple|accent|432BFF/i.test(JSON.stringify(mine)), "no colour outside the palette");
});

test("on a touch screen the tap area is 32 real pixels, and the button is always shown, since a tap on the picture opens it", () => {
  const [rule] = touch(BUTTON), [copy] = touch(COPY);
  assert.equal(rule.width, copy.width);
  assert.equal(rule.height, copy.height);
  assert.equal(rule.width, "32px");
  assert.equal(rule.padding, copy.padding);
  assert.equal(rule["justify-content"], copy["justify-content"]);
  assert.equal(rule.opacity, "1");
  assert.equal(rule["pointer-events"], "auto");
});

test("the wrapper is the picture's own box and keeps its stack to itself", () => {
  const [wrap] = plain(".cardmd .shotwrap");
  assert.equal(wrap.position, "relative");
  assert.equal(wrap.isolation, "isolate");
  assert.equal(wrap.display, "block");
  assert.equal(wrap.width, "fit-content");
  assert.equal(wrap["max-width"], "100%");
  assert.equal(wrap["margin-left"], "auto");
  assert.equal(wrap["margin-right"], "auto");
  assert.equal(wrap["margin-top"], undefined, "its up and down margins are the picture's, which run out through it");
  assert.equal(wrap.padding, undefined);
  assert.equal(wrap.overflow, undefined, "nothing clips or breaks the run");
  assert.equal(plain(".cardmd .shotgrid .shotwrap")[0].margin, "0 auto");
  // the picture's own rules are as they were
  assert.equal(plain(".cardmd .shot")[0].margin, "calc(8 * var(--u)) auto");
});

test("the phone sizes the icon in its units and keeps a sent bubble's picture at the left", () => {
  assert.match(PHONE, /\.copybtn svg, \.dlbtn svg\{width:calc\(12 \* var\(--u\)\); height:calc\(12 \* var\(--u\)\)\}/);
  assert.match(PHONE, /\.sentwrap \.cardmd \.shotwrap, \.answwrap \.cardmd \.shotwrap\{margin-left:0\}/);
});

test("the /page view repeats the shared numbers, one pixel a unit", () => {
  const style = PAGE.slice(PAGE.indexOf("<style>"), PAGE.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
  const [rule] = plain(".cardmd .shotwrap .dlbtn", style);
  const [copy] = plain(".cardmd .codeblockwrap .copybtn", style);
  for (const property of ["position", "top", "right", "padding", "color", "background", "box-shadow", "border-radius", "opacity", "pointer-events", "transition"])
    assert.equal(rule[property], copy[property], property);
  assert.equal(rule.top, "6px");
  assert.equal(plain(".cardmd .shotwrap:hover .dlbtn", style)[0].opacity, "1");
  assert.equal(plain(".cardmd .shotwrap", style)[0].width, "fit-content");
});

// ---- the press -----------------------------------------------------------------

interface Stand {
  api: CardMarkdownApi;
  button: { innerHTML: string; dataset: Record<string, string>; previousElementSibling: { tagName: string; currentSrc: string; src: string } };
  timers: [() => void, number][];
  links: { href: string; download: string; clicked: number }[];
  guarded: string[];
  shared: { files: { name: string; type: string }[] }[];
  fetched: string[];
}
const ICON = "<svg>download</svg>";
function stand({ standalone, canShare = true, share, fetchOk = true, type = "image/png", src = "/uploads/1791398534302337004-plot.png", name, guard = false }: {
  standalone?: boolean; canShare?: boolean; share?: (data: { files: { name: string; type: string }[] }) => Promise<void>;
  fetchOk?: boolean; type?: string; src?: string; name?: string; guard?: boolean;
} = {}): Stand {
  const timers: [() => void, number][] = [], links: Stand["links"] = [], guarded: string[] = [], shared: Stand["shared"] = [], fetched: string[] = [];
  const nav: Record<string, unknown> = {};
  if (standalone !== undefined) nav.standalone = standalone;
  if (canShare) {
    nav.canShare = () => true;
    nav.share = (data: { files: { name: string; type: string }[] }) => { shared.push(data); return share ? share(data) : Promise.resolve(); };
  }
  const context: Record<string, unknown> = {
    navigator: nav,
    document: {
      createElement: () => { const link = { href: "", download: "", style: {}, clicked: 0, click() { link.clicked++; }, remove() {} }; links.push(link); return link; },
      body: { appendChild() {} },
    },
    fetch: (url: string) => { fetched.push(url); return Promise.resolve({ ok: fetchOk, status: fetchOk ? 200 : 404, blob: () => Promise.resolve({ type, size: 3 }) }); },
    File: class { name: string; type: string; constructor(parts: unknown[], fileName: string, options: { type: string }) { this.name = fileName; this.type = options.type; } },
    URL: { createObjectURL: () => "blob:picture", revokeObjectURL() {} },
    setTimeout: (fn: () => void, ms: number) => { timers.push([fn, ms]); },
  };
  if (guard) context.clickDownload = (link: { download: string; click: () => void }) => { guarded.push(link.download); link.click(); };
  const sandbox = vm.createContext(context);
  vm.runInContext(MARKDOWN, sandbox);
  const api: CardMarkdownApi = vm.runInContext("CardMarkdown", sandbox);
  const button: Stand["button"] = { innerHTML: ICON, dataset: name ? { name } : {}, previousElementSibling: { tagName: "IMG", currentSrc: "", src } };
  return { api, button, timers, links, guarded, shared, fetched };
}
const ticked = (button: { innerHTML: string }) => /M4 12\.5 10 18\.5 20 6/.test(button.innerHTML);

test("a press on the Mac saves the picture as a download under its own file name, and shows a tick, then the icon again", async () => {
  const p = stand();
  await p.api.downloadPicture(p.button as never);
  assert.deepEqual(p.fetched, ["/uploads/1791398534302337004-plot.png"], "the board's own address");
  assert.equal(p.links.length, 1);
  assert.equal(p.links[0].download, "plot.png");
  assert.equal(p.links[0].href, "blob:picture");
  assert.equal(p.links[0].clicked, 1);
  assert.deepEqual(p.shared, [], "no share sheet where a download works");
  assert.ok(ticked(p.button));
  assert.equal(p.timers.filter(t => t[1] === 1200).length, 1);
  p.timers.find(t => t[1] === 1200)![0]();
  assert.match(p.button.innerHTML, /^<svg width="12" height="12" viewBox="0 0 24 24"[^>]*><path d="M12 4v11"\/>/, "the download icon again");
});

test("the link is clicked past the board's link guard where there is one", async () => {
  const p = stand({ guard: true });
  await p.api.downloadPicture(p.button as never);
  assert.deepEqual(p.guarded, ["plot.png"]);
  assert.equal(p.links[0].clicked, 1);
});

test("a box's picture is saved under the box's title, with the extension of its type", async () => {
  const p = stand({ src: "/magic/img?box=p1&rev=3", name: "Drawing", type: "image/svg+xml" });
  await p.api.downloadPicture(p.button as never);
  assert.equal(p.links[0].download, "Drawing.svg");
});

test("a phone's browser downloads too: only the installed app has no download", async () => {
  const p = stand({ standalone: false });
  await p.api.downloadPicture(p.button as never);
  assert.equal(p.links.length, 1);
  assert.deepEqual(p.shared, []);
});

test("an installed phone app opens the share sheet with the file under its own name, and makes no download link", async () => {
  const p = stand({ standalone: true });
  await p.api.downloadPicture(p.button as never);
  assert.equal(p.shared.length, 1);
  assert.equal(p.shared[0].files.length, 1);
  assert.equal(p.shared[0].files[0].name, "plot.png");
  assert.equal(p.shared[0].files[0].type, "image/png");
  assert.deepEqual(p.links, [], "a download link there leaves the app on a page it cannot leave (WebKit bug 290847)");
  assert.ok(ticked(p.button));
});

test("a share sheet put away without sharing shows no tick and throws nothing", async () => {
  const p = stand({ standalone: true, share: () => Promise.reject(Object.assign(new Error("cancelled"), { name: "AbortError" })) });
  await p.api.downloadPicture(p.button as never);
  assert.equal(p.button.innerHTML, ICON);
  assert.deepEqual(p.timers, []);
  const refused = stand({ standalone: true, share: () => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })) });
  await refused.api.downloadPicture(refused.button as never);
  assert.equal(refused.button.innerHTML, ICON);
});

test("the touch before a tap has the picture ready, so the share sheet opens inside the tap itself", async () => {
  const p = stand({ standalone: true });
  p.api.warmPicture(p.button as never);
  assert.equal(p.fetched.length, 1);
  await new Promise(resolve => setTimeout(resolve, 5));
  const press = p.api.downloadPicture(p.button as never);
  assert.equal(p.shared.length, 1, "shared before anything is waited for");
  assert.equal(p.fetched.length, 1, "the picture is not fetched twice");
  await press;
});

test("a picture that cannot be fetched is asked of the browser by its address, and nothing is shared or ticked in the installed app", async () => {
  const p = stand({ fetchOk: false });
  await p.api.downloadPicture(p.button as never);
  assert.equal(p.links.length, 1);
  assert.equal(p.links[0].href, "/uploads/1791398534302337004-plot.png");
  assert.equal(p.links[0].download, "plot.png");
  const installed = stand({ standalone: true, fetchOk: false });
  await installed.api.downloadPicture(installed.button as never);
  assert.deepEqual(installed.links, []);
  assert.deepEqual(installed.shared, []);
  assert.equal(installed.button.innerHTML, ICON);
});

test("a button with no picture before it does nothing", async () => {
  const p = stand();
  p.button.previousElementSibling = { tagName: "SPAN", currentSrc: "", src: "" };
  await p.api.downloadPicture(p.button as never);
  assert.deepEqual(p.fetched, []);
  assert.deepEqual(p.links, []);
});

// ---- the pages -----------------------------------------------------------------

function handlersOf(source: string, context: Record<string, unknown>) {
  const handlers: [string, (event: unknown) => void, unknown][] = [];
  vm.runInNewContext(source, { document: { addEventListener: (type: string, fn: (event: unknown) => void, options?: unknown) => handlers.push([type, fn, options]) }, ...context });
  return handlers;
}
const tap = (button: object | null) => ({ target: { closest: (sel: string) => sel === ".dlbtn" ? button : null }, stopped: false, stopPropagation() { this.stopped = true; } });

test("the Mac board saves a picture when its button is clicked and ignores every other click", () => {
  const first = "// the download button on a picture, in a card's words or a box: one click saves the picture";
  const start = BOARD.indexOf(first);
  assert.ok(start >= 0 && BOARD.indexOf(first, start + 1) < 0, "the board's download handler moved");
  const saved: object[] = [];
  const handlers = handlersOf(BOARD.slice(start, BOARD.indexOf("\n});\n", start) + 5), { CardMarkdown: { downloadPicture: (button: object) => saved.push(button) } });
  assert.deepEqual(handlers.map(h => h[0]), ["click"]);
  const button = { name: "download" }, click = tap(button);
  handlers[0][1](click);
  handlers[0][1](tap(null));
  assert.deepEqual(saved, [button]);
  assert.equal(click.stopped, true);
});

test("the phone saves a picture on a tap on its button, and fetches it on the touch before", () => {
  const first = "// the download button on a picture, in a card's words or a box: a tap saves the";
  const start = PHONE.indexOf(first);
  assert.ok(start >= 0 && PHONE.indexOf(first, start + 1) < 0, "the phone's download handler moved");
  const end = "}, { capture: true, passive: true });\n";
  const source = PHONE.slice(start, PHONE.indexOf(end, start) + end.length);
  const saved: object[] = [], warmed: object[] = [];
  const handlers = handlersOf(source, { CardMarkdown: { downloadPicture: (button: object) => saved.push(button), warmPicture: (button: object) => warmed.push(button) } });
  assert.deepEqual(handlers.map(h => h[0]), ["click", "touchstart"]);
  const button = { name: "download" };
  handlers[0][1](tap(button));
  handlers[0][1](tap(null));
  handlers[1][1](tap(button));
  handlers[1][1](tap(null));
  assert.deepEqual(saved, [button]);
  assert.deepEqual(warmed, [button]);
  assert.equal(JSON.stringify(handlers[1][2]), JSON.stringify({ capture: true, passive: true }), "the touch is only listened to, never held up");
});

test("the /page view saves a picture on a click on its button", () => {
  assert.match(PAGE, /document\.addEventListener\("click", e => \{\n  const b = e\.target\.closest\?\.\("\.dlbtn"\);\n  if \(!b\) return;\n  e\.stopPropagation\(\);\n  CardMarkdown\.downloadPicture\(b\);\n\}\);/);
});

test("every page that draws a picture loads the renderer that saves it", () => {
  for (const [name, source] of [["board", BOARD], ["phone", PHONE], ["page", PAGE]] as const)
    assert.match(source, /<script src="\/card-markdown\.js"><\/script>/, name);
});
