// The phone's attachment tray at phone size: what a picked file looks like and
// how it moves, how the squares alone show an upload going, waiting, failed or
// refused with no line of words anywhere, how a try that failed is tried again
// without ever storing the file twice, what happens to a file the board
// refuses, a send pressed while a file is still on its way, and the plus
// opening the picker on every tap. A copied server on a free port pair in a
// temp folder, read at 375 x 812, scale 3, touch on.
//
// BROWSER TEST. Nothing here launches a browser. It connects to a Chrome already
// running with a remote debugging port (CHROME_CDP_URL, http://127.0.0.1:9222 by
// default), makes each tab it reads in the background (Target.createTarget,
// background), tells that tab it has the focus (which is also what lets a hidden
// tab draw its frames), never brings one forward, and closes the tabs it made.
// Every page is silenced before it loads and the copy board's chime is muted, and
// the file picker is caught on every page from the start, so no picker of the
// system's ever opens.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { before, after, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { REST }: import("./phone-rest-geometry.cts").Api = require("./phone-rest-geometry.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CDP_URL = process.env.CHROME_CDP_URL || "http://127.0.0.1:9222";
const PHONE = { width: 375, height: 812, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
let outer: string, uploads: string, origin: string, child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>, browser: import("puppeteer-core").Browser, cards = 0;
// the browser's own session, where background tabs are made, and the tabs this file made and has not closed
let session: import("puppeteer-core").CDPSession | null = null;
const made = new Set<string>();
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));
// the page lays out at REST of a design length, so a design length of n stands n * REST wide
const near = (actual: number, design: number, message: string, tolerance = 0.1) =>
  assert.ok(Math.abs(actual - design * REST) <= tolerance, `${message}: ${actual} is not ${design} * ${REST}`);

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-phone-attachments-"));
  const app = path.join(outer, "app");
  uploads = path.join(outer, "data", "uploads");
  await mkdir(app);
  const port = await freePortPair();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(source, patched);
  await writeFile(path.join(app, "server.py"), patched);
  copyBridgeFiles(app);
  for (const name of ["index.html", "m.html", "m-sw.js", "m-manifest.json", "cm-markdown.js", "compose-format.js",
    "card-markdown.js", "card-logic.js", "card-report.js", "card-tokens.css"])
    await copyFile(path.join(ROOT, name), path.join(app, name));
  await mkdir(path.join(app, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets")))
    await copyFile(path.join(ROOT, "assets", name), path.join(app, "assets", name));
  await writeFile(path.join(dataOf(app), "seed.json"), JSON.stringify({ title: "Tray fixture", items: [
    { id: "0", bucket: "meta", title: "Fixture card", project: "facilitator", context: "Invented fixture" }] }));
  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(app, "server.py")], {
    cwd: app, env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", bytes => { output += bytes; });
  const deadline = Date.now() + 15000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(output);
    try { if ((await fetch(origin + "/op?id=fixture-probe-01")).ok) break; } catch {}
    if (Date.now() > deadline) throw new Error("Fixture did not start: " + output);
    await pause(25);
  }
  // the copy board's chime is muted before any page of it loads
  await fetch(origin + "/settings", { method: "POST", body: JSON.stringify({ chimemuted: "1" }) });
  try {
    browser = await puppeteer.connect({ browserURL: CDP_URL, defaultViewport: null });
  } catch (error) {
    throw new Error("could not connect to a running browser at " + CDP_URL + ". Nothing here launches one: " +
      "start Chrome with a remote debugging port and point CHROME_CDP_URL at it. " + (error as Error).message);
  }
  session = await browser.target().createCDPSession();
});

after(async () => {
  // only the tabs this file made are closed; the browser is left standing as it was found
  for (const targetId of made) { try { await session!.send("Target.closeTarget", { targetId }); } catch {} }
  if (session) { try { await session.detach(); } catch {} }
  if (browser) await browser.disconnect();
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  if (outer) await rm(outer, { recursive: true, force: true });
});

// a page that makes no sound: its media play nothing and nothing it builds in the audio graph reaches the speakers
function silence() {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  const connect: (this: AudioNode, ...args: unknown[]) => unknown = AudioNode.prototype.connect as never;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    return args[0] instanceof AudioDestinationNode ? args[0] : connect.apply(this, args);
  } as never;
}
// a tab of its own in the running browser, made in the background on a blank page that names it
async function backgroundPage() {
  const nonce = "phoneattach" + Date.now().toString(36) + made.size.toString(36);
  const found = browser.waitForTarget(target => target.url().includes(nonce), { timeout: 30000 });
  const { targetId } = await session!.send("Target.createTarget", { url: "about:blank#" + nonce, background: true, newWindow: false });
  made.add(targetId);
  const page = await (await found).page() as PhoneAttachmentsBrowserPage;
  page.targetId = targetId;
  const own = await page.createCDPSession();
  // the tab is told it has the focus: a setting on this one tab that moves no window and brings nothing forward
  await own.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  // and every file picker it asks for is caught here, so none of the system's opens
  await own.send("Page.setInterceptFileChooserDialog", { enabled: true });
  await page.evaluateOnNewDocument(silence);
  return page;
}

// a fresh card on the phone page, with every request the page makes counted and
// the uploads held back while `hold` is set
async function openCard(title?: string) {
  const id = (await (await fetch(origin + "/create?project=facilitator", { method: "POST", body: title || "Tray card " + (++cards) })).json()).id;
  const page = await backgroundPage();
  page.errors = [];
  page.requests = [];
  page.hold = null;
  page.on("pageerror", error => page.errors.push(error.message));
  await page.emulate({ viewport: PHONE, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = request.url();
    if (!url.startsWith(origin + "/") && !/^(data|blob):/.test(url)) return request.abort();
    const route = new URL(url);
    page.requests.push(request.method() + " " + route.pathname + (route.pathname === "/upload" ? route.search : ""));
    if (route.pathname === "/upload" && request.method() === "POST" && page.hold) return page.hold.then(() => request.continue());
    request.continue();
  });
  await page.goto(origin + "/m?box=" + id, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(id => typeof els !== "undefined" && !!els[id]?.field, { timeout: 15000 }, id);
  await page.evaluate(id => select(id), id);
  // the backoff between tries is the messages' own; a test need not sit it out
  await page.evaluate(() => { window.backoffMs = () => 60; });
  return { page, id };
}
async function closePage(page: PhoneAttachmentsBrowserPage) {
  await page.close();
  made.delete(page.targetId);
  assert.deepEqual(page.errors, [], "uncaught browser error");
}
// the files the page picks, made in the page and handed to the tray
function add(page: PhoneAttachmentsBrowserPage, id: string, files: [string, string | number[], string][]) {
  return page.evaluate((id, files) => trayAdd(id, files.map(([name, text, type]) =>
    new File([typeof text === "string" ? text : new Uint8Array(text)], name, { type }))), id, files);
}
async function settled(page: PhoneAttachmentsBrowserPage, id: string, count: number): Promise<PhoneAttachmentsBrowserItem[]> {
  await page.waitForFunction((id, count) => els[id].trayItems.length === count &&
    els[id].trayItems.every((it: any) => !["up", "queued", "wait"].includes(it.state)), { timeout: 20000 }, id, count);
  return page.evaluate(id => els[id].trayItems.map((it: any) => ({ name: it.name, state: it.state, url: it.url || "", tries: it.tries })), id);
}
// cut the next n upload tries in the page: the connection drops before the board hears them
function cutUploads(page: PhoneAttachmentsBrowserPage, n: number) {
  return page.evaluate(n => {
    const open: (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) => void = XMLHttpRequest.prototype.open;
    let left = n;
    XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: any[]) {
      if (left > 0 && String(url).startsWith("/upload?")) { left--; url = "http://127.0.0.1:9/upload"; }
      return open.call(this, method, url, ...rest);
    };
  }, n);
}
const kept: (name: string) => Promise<string[]> = async name => (await readdir(uploads)).filter(file => file.endsWith("-" + name));
// words in the typing row, the way a keystroke leaves them: the row's own input
// event runs, so the send square answers
const words = (page: PhoneAttachmentsBrowserPage, id: string, text: string) => page.evaluate((id, text) => {
  els[id].ta.value = text;
  els[id].ta.dispatchEvent(new Event("input"));
}, id, text);
// the tray says nothing in words: only squares stand in it, a square carries no
// more than its kind (and size while it is idle) or the red mark, and the
// squares' row stands 12px clear of the line above the typing row, with at least
// 8px over the squares so the crosses on their corners are not clipped
async function noStatusText(page: PhoneAttachmentsBrowserPage, id: string) {
  const seen = await page.evaluate(id => {
    const el = els[id], box = document.querySelector("#box-" + id)!;
    const stray = [];
    for (const node of el.tray.querySelectorAll("*")) {
      if (node.closest(".tsqkind, .tsqbang")) continue;
      for (const part of node.childNodes) if (part.nodeType === 3 && part.textContent.trim()) stray.push(part.textContent.trim());
    }
    const tray = el.tray.getBoundingClientRect(), row = box.querySelector(".bottombar")!.getBoundingClientRect();
    const on = el.tray.classList.contains("on");
    const squares = [...el.tray.querySelectorAll(".tsq")].map(node => node.getBoundingClientRect());
    const crosses = [...el.tray.querySelectorAll(".tsqx")].map(node => node.getBoundingClientRect());
    return { squaresOnly: [...el.tray.children].every(child => child.classList.contains("tsq")),
      noteElement: !!box.querySelector(".traynote") || el.trayNote !== undefined,
      stray, kinds: [...el.tray.querySelectorAll(".tsqkind")].map(node => node.textContent),
      marks: [...el.tray.querySelectorAll(".tsqbang")].map(node => node.textContent),
      gap: on ? Math.round((row.top - Math.max(...squares.map(s => s.bottom))) * 100) / 100 : null,
      above: on ? Math.round((Math.min(...squares.map(s => s.top)) - tray.top) * 100) / 100 : null,
      crossTop: on ? Math.round((Math.min(...crosses.map(x => x.top)) - tray.top) * 100) / 100 : 0 };
  }, id);
  assert.equal(seen.squaresOnly, true, "something other than a square stands in the tray");
  assert.equal(seen.noteElement, false, "the tray has a status line");
  assert.deepEqual(seen.stray, [], "words stand in the tray outside a square's kind and mark");
  for (const kind of seen.kinds) assert.match(kind, /^[A-Z0-9]+(\d+(\.\d)? (KB|MB))?$/, "a square says more than its kind");
  for (const mark of seen.marks) assert.equal(mark, "!");
  if (seen.gap !== null) near(seen.gap, 12, "the squares are not 12px clear of the line above the typing row");
  if (seen.above !== null) assert.ok(seen.above >= 8 * REST - 0.05, "less than 8px stands over the squares");
  assert.ok(seen.crossTop >= 0, "a cross hangs out over the tray's top edge");
}
// the squares' states, as the classes that dress them
const squares = (page: PhoneAttachmentsBrowserPage, id: string): Promise<PhoneAttachmentsBrowserSquare[]> => page.evaluate(id => els[id].trayItems.map((it: any) => ({ name: it.name, state: it.state,
  ring: getComputedStyle(it.sq.querySelector(".tsqring")).opacity, mark: getComputedStyle(it.sq.querySelector(".tsqbang")).display,
  tappable: it.sq.classList.contains("tappable") })), id);

test("a picked photo stands in the tray as a 64px square with its picture, a cross, and no mark once uploaded", async () => {
  const { page, id } = await openCard();
  try {
    await page.evaluate(id => { els[id].ta.value = "A draft that stays"; }, id);
    await add(page, id, [["Photo.png", [...PNG], "image/png"]]);
    const [item] = await settled(page, id, 1);
    assert.equal(item.state, "done");
    await page.waitForFunction(id => els[id].trayItems[0].sq.classList.contains("drawn"), {}, id);
    await pause(450);   // its entrance is over
    const shape = await page.evaluate(id => {
      const el = els[id], it = el.trayItems[0], face = it.sq.querySelector(".tsqface");
      const box = it.sq.getBoundingClientRect(), row = el.ta.closest(".bottombar").getBoundingClientRect();
      const x = it.sq.querySelector(".tsqx").getBoundingClientRect(), tray = el.tray.getBoundingClientRect();
      return { w: box.width, h: box.height, radius: getComputedStyle(face).borderRadius,
        cross: [x.width, x.height, Math.round(x.right - box.right), Math.round(box.top - x.top)],
        ring: getComputedStyle(it.sq.querySelector(".tsqring")).opacity,
        mark: getComputedStyle(it.sq.querySelector(".tsqbang")).display,
        above: tray.bottom <= row.top + 1, left: Math.round(box.left - row.left),
        text: el.ta.value, arrow: el.send.classList.contains("show") };
    }, id);
    near(shape.w, 64, "the square is not 64px wide");
    near(shape.h, 64, "the square is not 64px tall");
    near(parseFloat(shape.radius), 7, "the square's corners are not 7px", 0.05);
    near(shape.cross[0], 20, "the cross is not 20px wide");
    near(shape.cross[1], 20, "the cross is not 20px tall");
    assert.deepEqual(shape.cross.slice(2), [6, 6]);
    assert.equal(shape.mark, "none");
    assert.ok(shape.above, "the tray is not over the typing row");
    assert.equal(shape.left, 0, "the square does not start at the row's own left edge");
    assert.equal(shape.text, "A draft that stays");
    assert.equal(shape.arrow, true);
    await page.waitForFunction(id => getComputedStyle(els[id].trayItems[0].sq.querySelector(".tsqring")).opacity === "0", {}, id);
    await noStatusText(page, id);
  } finally { await closePage(page); }
});

test("the tray moves on one beat: a square slides in, one taken out shrinks while the rest close up, the last one closes the tray", async () => {
  const { page, id } = await openCard();
  try {
    const entrance = await page.evaluate(id => {
      trayAdd(id, [new File(["%PDF-1.4 a"], "a.pdf"), new File(["%PDF-1.4 b"], "b.pdf"), new File(["%PDF-1.4 c"], "c.pdf")]);
      const run = els[id].trayItems[0].sq.getAnimations()[0];
      const frames = run.effect.getKeyframes();
      return { duration: run.effect.getTiming().duration, easing: run.effect.getTiming().easing.replace(/\s/g, ""),
        from: frames[0].transform, fromOpacity: String(frames[0].opacity), to: frames.at(-1).transform };
    }, id);
    assert.deepEqual(entrance, { duration: 400, easing: "cubic-bezier(0.22,1,0.36,1)",
      from: "translateX(-18px)", fromOpacity: "0", to: "none" });
    await settled(page, id, 3);
    await pause(450);   // the entrances are over
    const removal = await page.evaluate(id => {
      const [a, b, c] = els[id].trayItems;
      const seat = c.sq.offsetLeft, seen = c.sq.getBoundingClientRect().left;
      a.sq.querySelector(".tsqx").click();
      const leaving = a.sq.getAnimations()[0].effect.getKeyframes().at(-1);
      const slide = c.sq.getAnimations()[0]?.effect.getKeyframes()[0].transform;
      // the seat moves at once; what the eye sees starts where it was
      return { leaving: [leaving.transform, String(leaving.opacity)], parked: a.sq.classList.contains("leaving"),
        slide, moved: seat - c.sq.offsetLeft, still: Math.round(c.sq.getBoundingClientRect().left - seen),
        left: els[id].trayItems.map((it: any) => it.name) };
    }, id);
    assert.deepEqual(removal.leaving, ["scale(0.8)", "0"]);
    assert.equal(removal.parked, true, "the leaving square kept its seat");
    near(removal.moved, 72, "the others did not close the gap", 1.01);   // offsetLeft rounds to whole pixels
    assert.equal(removal.still, 0, "the others jumped on the frame of the tap");
    const slid = /^translate\(([\d.]+)px, ?0px\)$/.exec(String(removal.slide));
    assert.ok(slid, "the others jumped into the gap");
    near(Number(slid[1]), 72, "the others slide from the wrong distance");
    assert.deepEqual(removal.left, ["b.pdf", "c.pdf"]);
    await page.evaluate(id => { for (const it of [...els[id].trayItems]) it.sq.querySelector(".tsqx").click(); }, id);
    const closing = await page.evaluate(id => {
      const run = els[id].tray.getAnimations().find((a: any) => a.effect.getKeyframes().some((f: any) => f.height));
      return run ? [run.effect.getKeyframes().at(-1).height, run.effect.getTiming().duration] : null;
    }, id);
    assert.deepEqual(closing, ["0px", 400]);
    await page.waitForFunction(id => !els[id].tray.classList.contains("on"), {}, id);
  } finally { await closePage(page); }
});

test("while a file uploads, its ring says how far it has got and no words stand under the tray", async () => {
  const { page, id } = await openCard();
  try {
    let release!: () => void;
    page.hold = new Promise(resolve => { release = resolve; });
    await add(page, id, [["Recording.mov", [0, 0, 0, 20, 102, 116, 121, 112, 113, 116, 32, 32], "video/quicktime"],
                         ["Waiting.pdf", PDF, "application/pdf"]]);
    const drawn = await page.evaluate(id => {
      const el = els[id], it = el.trayItems[0];
      it.sent = 1.5e6; it.total = 4e6; it.measured = true;
      trayDraw(el);
      return { offset: it.arc.style.strokeDashoffset, up: it.sq.classList.contains("up"),
        label: it.sq.getAttribute("aria-label") };
    }, id);
    assert.equal(Number(drawn.offset).toFixed(2), (65.97 * (1 - 1.5 / 4)).toFixed(2));
    assert.equal(drawn.up, true);
    assert.equal(drawn.label, "Recording.mov: uploading");
    // the square being sent and the one waiting its turn both wear the ring, and neither the mark
    await page.waitForFunction(id => els[id].trayItems.every((it: any) => getComputedStyle(it.sq.querySelector(".tsqring")).opacity === "1"), {}, id);
    assert.deepEqual((await squares(page, id)).map(s => [s.state, s.ring, s.mark]), [["up", "1", "none"], ["queued", "1", "none"]]);
    await noStatusText(page, id);
    const heightWhileUploading = await page.evaluate(id => els[id].tray.getBoundingClientRect().height, id);
    release();
    const items = await settled(page, id, 2);
    assert.deepEqual(items.map(it => it.state), ["done", "done"]);
    await pause(450);
    await noStatusText(page, id);
    // the tray is no taller while it uploads than once it is done
    assert.equal(await page.evaluate(id => els[id].tray.getBoundingClientRect().height, id), heightWhileUploading);
  } finally { await closePage(page); }
});

test("a try that is cut is tried again on its own, and the file is stored once", async () => {
  const { page, id } = await openCard();
  try {
    await cutUploads(page, 1);
    await page.evaluate(id => { els[id].ta.value = "Draft before upload"; }, id);
    await add(page, id, [["retry-once.pdf", PDF, "application/pdf"]]);
    const [item] = await settled(page, id, 1);
    assert.equal(item.state, "done");
    // the count is of tries in a row that came to nothing, and a stored file starts it again
    assert.equal(item.tries, 0);
    assert.match(item.url, /^\/uploads\/\d+-retry-once\.pdf$/);
    assert.equal(await page.evaluate(id => els[id].ta.value, id), "Draft before upload");
    assert.equal((await kept("retry-once.pdf")).length, 1);
    // the second try asked the board about the first before sending it again (the board's /upload
    // alone: a file an earlier card keeps in its draft is fetched from /uploads/ to draw its square)
    assert.deepEqual(page.requests.map(r => r.split("?")[0]).filter(r => / \/upload$/.test(r)), ["GET /upload", "POST /upload"]);
  } finally { await closePage(page); }
});

test("a reply lost on the way is answered from the board's receipt, not by sending the file again", async () => {
  const { page, id } = await openCard();
  try {
    await page.evaluate(() => {
      // the board stores the first try, and its answer never reaches the phone
      const send = XMLHttpRequest.prototype.send;
      let lose = true;
      XMLHttpRequest.prototype.send = function (this: any, body) {
        if (lose) { lose = false; this.onload = () => this.onerror(); }
        return send.call(this, body);
      };
    });
    await add(page, id, [["lost-reply.pdf", PDF, "application/pdf"]]);
    const [item] = await settled(page, id, 1);
    assert.equal(item.state, "done");
    assert.equal((await kept("lost-reply.pdf")).length, 1, "the retry stored a second copy");
    assert.equal(page.requests.filter(r => r.startsWith("POST /upload")).length, 1, "the file was sent twice");
    assert.equal(page.requests.filter(r => r.startsWith("GET /upload")).length, 1);
    assert.equal(item.url, "/uploads/" + encodeURIComponent((await kept("lost-reply.pdf"))[0]));
  } finally { await closePage(page); }
});

test("after five tries a file wears the red mark and nothing else, and a tap starts another round", async () => {
  const { page, id } = await openCard();
  try {
    await cutUploads(page, 5);
    // the first wait is long enough to look at; the rest are short
    await page.evaluate(() => { window.backoffMs = () => 1500; });
    await add(page, id, [["stubborn.pdf", PDF, "application/pdf"]]);
    await page.waitForFunction(id => els[id].trayItems[0].state === "wait", {}, id);
    // waiting out a backoff: the ring turns, no mark, no words
    await page.waitForFunction(id => getComputedStyle(els[id].trayItems[0].sq.querySelector(".tsqring")).opacity === "1", {}, id);
    const [waiting] = await squares(page, id);
    assert.deepEqual([waiting.state, waiting.ring, waiting.mark, waiting.tappable], ["wait", "1", "none", true]);
    await noStatusText(page, id);
    await page.evaluate(() => { window.backoffMs = () => 60; });
    const [failed] = await settled(page, id, 1);
    assert.equal(failed.state, "failed");
    assert.equal(failed.tries, 5);
    await page.waitForFunction(id => getComputedStyle(els[id].trayItems[0].sq.querySelector(".tsqring")).opacity === "0", {}, id);
    const [marked] = await squares(page, id);
    assert.deepEqual([marked.ring, marked.mark, marked.tappable], ["0", "block", true]);
    await noStatusText(page, id);
    await page.tap(`#box-${id} .tsq .tsqface`);
    const [item] = await settled(page, id, 1);
    assert.equal(item.state, "done");
    assert.equal((await squares(page, id))[0].mark, "none");
    await noStatusText(page, id);
  } finally { await closePage(page); }
});

test("a hostile file is refused with the red mark and no words, tried once, and never sent", async () => {
  const { page, id } = await openCard();
  try {
    await add(page, id, [
      ["holiday.png", "<!doctype html><script>parent.pwned = 1</script>", "image/png"],
      ["drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg" onload="parent.pwned = 2"><rect/></svg>', "image/svg+xml"],
      ["clean.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>', "image/svg+xml"],
    ]);
    const items = await settled(page, id, 3);
    // none came to nothing, so none counts a try against it (one request each, below)
    assert.deepEqual(items.map(it => [it.name, it.state, it.tries]),
      [["holiday.png", "refused", 0], ["drawing.svg", "refused", 0], ["clean.svg", "done", 0]]);
    // the two the board refused wear the red mark, the clean one does not, and no line says why
    assert.deepEqual((await squares(page, id)).map(s => [s.name, s.mark, s.tappable]),
      [["holiday.png", "block", false], ["drawing.svg", "block", false], ["clean.svg", "none", false]]);
    await noStatusText(page, id);
    assert.equal(page.requests.filter(r => r.startsWith("POST /upload")).length, 3);
    assert.deepEqual((await kept("holiday.png")).concat(await kept("drawing.svg")), []);
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    // a send takes the file that went and leaves the refused ones, with their marks
    await words(page, id, "Only the clean one");
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.tap(`#box-${id} .sendbtn`);
    assert.equal((await sent).status(), 200);
    await page.waitForFunction(id => els[id].trayItems.length === 2, {}, id);
    const thread: PhoneAttachmentsBrowserThread = await (await fetch(origin + "/thread?box=" + id)).json();
    assert.equal(thread.messages.filter(m => m.kind === "user").at(-1)!.text, items[2].url + "\n\nOnly the clean one");
    await pause(450);   // the leaving square's exit is over
    assert.deepEqual((await squares(page, id)).map(s => [s.name, s.mark]), [["holiday.png", "block"], ["drawing.svg", "block"]]);
    await noStatusText(page, id);
  } finally { await closePage(page); }
});

test("a send pressed while a file uploads leaves the row at once, stands in the card under its files, and goes with them", async () => {
  const { page, id } = await openCard();
  try {
    let release!: () => void;
    page.hold = new Promise(resolve => { release = resolve; });
    await add(page, id, [["Photo one.png", [...PNG], "image/png"], ["Photo two.png", [...PNG], "image/png"],
                         ["notes.pdf", PDF, "application/pdf"]]);
    await words(page, id, "Three files from the phone");
    await page.tap(`#box-${id} .sendbtn`);
    await pause(200);
    // the words and the files have left the row, and the message stands in the card as sending
    const left = await page.evaluate(id => ({ text: els[id].ta.value, tray: els[id].trayItems.length,
      squares: els[id].sentwrap.querySelectorAll(".answfiles .tsq").length,
      rings: [...els[id].sentwrap.querySelectorAll(".answfiles .tsq")].filter(sq => getComputedStyle(sq.querySelector(".tsqring")!).opacity === "1").length,
      line: !!els[id].sentwrap.querySelector(".answup, .answupwords"),
      words: els[id].sentwrap.querySelector(".answmsg")?.textContent || "" }), id);
    assert.equal(left.text, "");
    assert.equal(left.tray, 0);
    assert.equal(left.squares, 3);
    assert.equal(left.rings, 3, "each file shows its ring while it goes up");
    assert.equal(left.line, false, "no line of words stands under the files");
    assert.match(left.words, /Three files from the phone/);
    assert.doesNotMatch(left.words, /Sending|%|Not sent|Try again|Remove/, "no word of the upload stands in the message");
    assert.equal(page.requests.filter(r => r.startsWith("POST /send")).length, 0, "the words went before their files");
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    release();
    assert.equal((await sent).status(), 200);
    await page.waitForFunction(id => els[id].ta.value === "" && els[id].trayItems.length === 0, {}, id);
    const text = (await (await fetch(origin + "/thread?box=" + id)).json() as PhoneAttachmentsBrowserThread).messages.filter(m => m.kind === "user").at(-1)!.text;
    const [pics, doc, said] = text.split("\n\n");
    assert.match(pics, /^\/uploads\/\d+-Photo%20one\.png \/uploads\/\d+-Photo%20two\.png$/);
    assert.match(doc, /^\/uploads\/\d+-notes\.pdf$/);
    assert.equal(said, "Three files from the phone");
    // the phone's sent panel draws the two pictures as the card's grid, and the
    // document with its name
    await page.waitForFunction(id => els[id].sentwrap.querySelectorAll(".shotgrid .shot").length === 2 &&
      !!els[id].sentwrap.querySelector(".attachment-document"), {}, id);
  } finally { await closePage(page); }
});

// The phone goes on taking its picker down after it is dismissed or a file is
// chosen, until the window has its focus back, and a file input clicked in that
// stretch opens nothing. Headless Chrome hands no focus back, so the test hands
// it back where the phone would, and answers each picker at a person's pace.
test("every tap on the plus opens the picker, ten in a row choosing and cancelling, and a tap while the last one is still closing is held", async () => {
  const { page, id } = await openCard();
  try {
    const photo = path.join(outer, "IMG_0412.png");
    await writeFile(photo, PNG);
    const [x, y] = await page.evaluate(id => {
      const r = els[id].clip.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, id);
    // every click a file input takes
    await page.evaluate(() => {
      window.inputClicks = 0;
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () { if (this.type === "file") window.inputClicks++; return click.call(this); };
    });
    // a real touch on the plus, and the picker it opened, or null
    const tapPlus = async () => {
      const chooser = page.waitForFileChooser({ timeout: 1000 }).catch(() => null);
      await page.touchscreen.tap(x, y);
      return chooser;
    };
    const handBack = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const dimmed = () => page.evaluate(id => [document.body.classList.contains("picking"),
      getComputedStyle(els[id].clip).opacity === "0.28"], id);
    const answer = async (chooser: import("puppeteer-core").FileChooser | null, choose: boolean) => {
      await pause(300);
      if (choose) await chooser!.accept([photo]); else await chooser!.cancel();
    };
    for (let n = 1; n <= 10; n++) {
      const chooser = await tapPlus();
      assert.ok(chooser, `tap ${n} opened no picker`);
      assert.deepEqual(await dimmed(), [true, true], "the plus is not dimmed while its picker is up");
      await answer(chooser, n % 2 === 1);
      await handBack();
      assert.equal((await dimmed())[0], false, "the plus did not come back with the window");
    }
    assert.equal(await page.evaluate(() => window.inputClicks), 10);
    // the same file chosen twice in a row lands twice
    for (let n = 0; n < 2; n++) {
      const chooser = await tapPlus();
      assert.ok(chooser, "a second pick of the same file opened no picker");
      await answer(chooser, true);
      await handBack();
    }
    const items = await settled(page, id, 7);
    assert.ok(items.every(it => it.name === "IMG_0412.png" && it.state === "done"));
    assert.equal(new Set(items.map(it => it.url)).size, 7);
    assert.equal((await kept("IMG_0412.png")).length, 7);
    // a tap while the phone is still taking the picker down is held, click and
    // all, on the dimmed plus; the one after the window comes back opens
    await answer(await tapPlus(), false);
    assert.deepEqual(await dimmed(), [true, true], "the plus is not dimmed while the picker is closing");
    const clicks = await page.evaluate(() => window.inputClicks);
    assert.equal(await tapPlus(), null, "a tap while the picker was closing opened one");
    assert.equal(await page.evaluate(() => window.inputClicks), clicks, "a tap while the picker was closing reached the file input");
    await handBack();
    const again = await tapPlus();
    assert.ok(again, "the plus did not open the picker once the window came back");
    await answer(again, false);
    // with no focus handed back at all, the plus comes back on its own clock
    await pause(2700);
    assert.deepEqual(await dimmed(), [false, false], "the plus stayed dimmed with nothing to end the close");
    const late = await tapPlus();
    assert.ok(late, "the plus did not open the picker after the close ran out");
    await answer(late, true);
    await handBack();
    assert.equal((await settled(page, id, 8)).filter(it => it.state === "done").length, 8);
    await noStatusText(page, id);
  } finally { await closePage(page); }
});

test("a send whose file is refused stays in the card marked not sent, and the cross gives its words and file back", async () => {
  const { page, id } = await openCard();
  try {
    let release!: () => void;
    page.hold = new Promise(resolve => { release = resolve; });
    await add(page, id, [["fake.mp4", "not a video at all", "video/mp4"]]);
    await words(page, id, "Words that wait");
    await page.tap(`#box-${id} .sendbtn`);
    await pause(150);
    release();
    await page.waitForFunction(id => !!els[id].sentwrap.querySelector(".answfiles .tsq.refused .answact[data-act=cross]"), {}, id);
    assert.equal(await page.evaluate(id => els[id].sentwrap.querySelectorAll(".answfiles .answact[data-act=retry]").length, id), 0,
      "a refused file has no arrow, only the cross");
    assert.doesNotMatch(await page.evaluate(id => els[id].sentwrap.querySelector(".answmsg")!.textContent || "", id),
      /Not sent|Try again|Remove/, "no word says the message did not go");
    assert.equal(await page.evaluate(id => els[id].ta.value, id), "", "the words stay in the card, not in the row");
    assert.equal(page.requests.filter(r => r.startsWith("POST /send")).length, 0);
    // the cross gives the words and the file back
    await page.tap(`#box-${id} .answfiles .answact[data-act="cross"]`);
    await page.waitForFunction(id => els[id].ta.value === "Words that wait" && els[id].trayItems.length === 1, {}, id);
    assert.equal(await page.evaluate(id => els[id].sentwrap.querySelectorAll(".answmsg").length, id), 0, "the message left the card");
    // taken out, the words can go on their own
    await settled(page, id, 1);
    await page.tap(`#box-${id} .tsqx`);
    await page.waitForFunction(id => els[id].trayItems.length === 0, {}, id);
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.tap(`#box-${id} .sendbtn`);
    assert.equal((await sent).status(), 200);
  } finally { await closePage(page); }
});
