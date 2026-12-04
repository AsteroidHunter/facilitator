const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { before, after, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { createServer, request }: typeof import("node:http") = require("node:http");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const markdown: CardMarkdownApi = require("../card-markdown.js");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const GIF = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const WAV = Buffer.alloc(44 + 8000);
WAV.write("RIFF", 0); WAV.writeUInt32LE(WAV.length - 8, 4); WAV.write("WAVEfmt ", 8);
WAV.writeUInt32LE(16, 16); WAV.writeUInt16LE(1, 20); WAV.writeUInt16LE(1, 22);
WAV.writeUInt32LE(8000, 24); WAV.writeUInt32LE(8000, 28); WAV.writeUInt16LE(1, 32); WAV.writeUInt16LE(8, 34);
WAV.write("data", 36); WAV.writeUInt32LE(8000, 40); WAV.fill(128, 44);
// the server reads what a file is from its first bytes, so every fixture starts
// the way a real file of its kind does
const MP4 = Buffer.concat([Buffer.from("00000018", "hex"), Buffer.from("ftypmp42"), Buffer.from(" invented video")]);
const DOCX = Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from(" invented document")]);
const HEADS: Record<string, string> = { jpg: "ffd8ffe0", jpeg: "ffd8ffe0", webp: "52494646000000005745425056503820", svg: "3c737667",
  mp4: "0000001866747970", m4v: "0000001866747970", mov: "0000001466747970", m4a: "0000001c66747970",
  webm: "1a45dfa3", weba: "1a45dfa3", ogv: "4f676753", ogg: "4f676753", oga: "4f676753", opus: "4f676753",
  mp3: "494433", aac: "fff1", pdf: "255044462d", doc: "d0cf11e0a1b11ae1", docx: "504b0304" };
const fixtureBytes: (ext: string) => Buffer<ArrayBuffer> = ext => ext === "png" ? PNG : ext === "gif" ? GIF : ext === "wav" ? WAV
  : Buffer.concat([Buffer.from(HEADS[ext], "hex"), Buffer.from(" fixture " + ext)]);
const pdfOf: (size: number) => Buffer<ArrayBuffer> = size => { const bytes = Buffer.alloc(size, 13); bytes.write("%PDF-"); return bytes; };
let outer: string, app: string, origin: string, child: PipedServerChild, browser: import("puppeteer-core").Browser;
const pause: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));

async function post(route: string, body: string | Buffer<ArrayBuffer>) {
  return fetch(origin + route, { method: "POST", body });
}
async function upload(name: string, bytes = PDF) {
  const response = await post("/upload?name=" + encodeURIComponent(name), bytes);
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).url;
}
async function createCard(title: string) {
  return (await (await post("/create?project=facilitator", title)).json()).id;
}
async function openPage(route: string, phone = false) {
  const page = await browser.newPage() as AttachmentsPage;
  page.fixtureErrors = [];
  page.on("pageerror", error => page.fixtureErrors.push(error.message));
  await page.setViewport(phone ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1400, height: 1000 });
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = request.url();
    if (url.startsWith(origin + "/") || /^(data|blob):/.test(url)) request.continue();
    else request.abort();
  });
  await page.goto(origin + route, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof lastState !== "undefined" && lastState !== null);
  return page;
}
async function closePage(page: AttachmentsPage) {
  await page.close();
  assert.deepEqual(page.fixtureErrors, [], "uncaught browser error");
}
async function openCard(phone: boolean) {
  const id = await createCard("Attachment fixture " + (phone ? "phone" : "desktop"));
  const page = await openPage(phone ? "/m?box=" + id : "/", phone);
  await page.waitForFunction(id => !!els[id], {}, id);
  await page.evaluate(id => select(id), id);
  await page.waitForFunction(id => !!els[id].field?.view, {}, id);
  return { page, id };
}
async function transfer(page: import("puppeteer-core").Page, id: string | null, eventName: string, name: string, type: string, bytes = [1, 2, 3]) {
  await page.evaluate(({ id, eventName, name, type, bytes }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type }));
    const target = id ? els[id].field?.view?.contentDOM || els[id].ta : document.querySelector("#magic3 textarea");
    const event = eventName === "drop" ? new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })
      : new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
  }, { id, eventName, name, type, bytes });
}

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-attachments-"));
  app = path.join(outer, "app");
  await mkdir(app);
  const probe = createServer() as FreePortProbe;
  await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(source, patched);
  await writeFile(path.join(app, "server.py"), patched);
  require('./fixture-auth.cts').copyBridgeFiles(require('node:path').dirname(path.join(app, "server.py")));
  for (const name of ["index.html", "page.html", "m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json", "cm-markdown.js",
    "compose-format.js", "card-markdown.js", "card-logic.js", "card-report.js", "card-tokens.css"])
    await copyFile(path.join(ROOT, name), path.join(app, name));
  await mkdir(path.join(app, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets")))
    await copyFile(path.join(ROOT, "assets", name), path.join(app, "assets", name));
  await writeFile(path.join(dataOf(app), "seed.json"), JSON.stringify({ title: "Attachment fixture", items: [
    { id: "0", bucket: "meta", title: "Fixture card", project: "facilitator", context: "Invented fixture" },
    { id: "q", bucket: "meta", title: "Fixture chat", project: "qchat", context: "Invented chat" },
    { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
  ] }));
  await writeFile(path.join(dataOf(app), "run.config.json"), JSON.stringify({
    compose_format_default: true, lanes: [{ project: "facilitator", dir: app }] }));
  await mkdir(path.join(app, "facilitator-internal"));
  await writeFile(path.join(app, "facilitator-internal", "lane.png"), PNG);
  await writeFile(path.join(app, "facilitator-internal", "lane.pdf"), PDF);
  origin = `http://127.0.0.1:${port}`;
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(app, "server.py")], {
    cwd: app, env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", bytes => { output += bytes; });
  const deadline = Date.now() + 10000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(output);
    try { if ((await fetch(origin + "/state")).ok) break; } catch (_) {}
    if (Date.now() > deadline) throw new Error("Fixture did not start: " + output);
    await pause(25);
  }
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
    args: ["--disable-background-networking", "--no-first-run"] });
});

after(async () => {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  if (outer) await rm(outer, { recursive: true, force: true });
});

test("type policy uses extensions, MIME fallback and the 100 MiB size limit", () => {
  for (const ext of Object.keys(markdown.ATTACHMENT_TYPES)) {
    const info = markdown.attachmentFile({ name: "file." + ext.toUpperCase(), type: "", size: 5 });
    assert.equal(info.error, "", ext);
    assert.ok(markdown.ATTACHMENT_ACCEPT.split(",").includes("." + ext));
  }
  assert.equal(markdown.attachmentFile({ name: "clipboard", type: "audio/x-wav", size: 5 }).name, "clipboard.wav");
  assert.match(markdown.attachmentFile({ name: "file.html", type: "application/pdf", size: 5 }).error, /Unsupported/);
  assert.match(markdown.attachmentFile({ name: "file.constructor", size: 5 }).error, /Unsupported/);
  assert.match(markdown.attachmentFile({ name: "file.pdf", size: 0 }).error, /empty/);
  assert.equal(markdown.attachmentFile({ name: "file.pdf", size: 33 * 1024 * 1024 }).error, "");
  assert.equal(markdown.attachmentFile({ name: "file.pdf", size: 100 * 1024 * 1024 }).error, "");
  assert.match(markdown.attachmentFile({ name: "file.pdf", size: 100 * 1024 * 1024 + 1 }).error, /100 MiB/);
});

test("every allowed type uploads and retrieves exact bytes with its declared content type", async () => {
  for (const [ext, info] of Object.entries(markdown.ATTACHMENT_TYPES)) {
    const bytes = fixtureBytes(ext);
    const url = await upload("Fixture file." + ext.toUpperCase(), bytes);
    assert.match(url, /^\/uploads\/\d+-Fixture%20file\./);
    const response = await fetch(origin + url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), info[1]);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-disposition")!, new RegExp("^" + (/^docx?$/.test(ext) ? "attachment" : "inline")));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
});

test("media byte ranges support seeking, and download links request attachment disposition", async () => {
  const url = await upload("voice.wav", WAV);
  const response = await fetch(origin + url, { headers: { Range: "bytes=44-143" } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), `bytes 44-143/${WAV.length}`);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), WAV.subarray(44, 144));
  const download = await fetch(origin + url + "?download=1");
  assert.match(download.headers.get("content-disposition")!, /^attachment; filename="voice.wav"/);
});

test("server keeps the 100 MiB boundary and refuses unsupported, empty and escaped paths", async t => {
  assert.equal((await post("/upload?name=empty.pdf", Buffer.alloc(0))).status, 400);
  assert.equal((await post("/upload?name=unsafe.html", PDF)).status, 415);
  assert.equal((await post("/upload?name=unsafe.docm", PDF)).status, 415);
  const cap = 100 * 1024 * 1024;
  const refused = await new Promise((resolve, reject) => {
    const req = request(origin + "/upload?name=large.pdf", { method: "POST", headers: { "Content-Length": String(cap + 1) } }, response => {
      response.resume(); response.on("end", () => resolve(response.statusCode));
    });
    req.on("error", reject);
    req.flushHeaders();
  });
  assert.equal(refused, 413);
  const streamed = await new Promise((resolve, reject) => {
    const req = request(origin + "/upload?name=streamed-large.pdf", { method: "POST" }, response => {
      response.resume(); response.on("end", () => resolve(response.statusCode));
    });
    req.on("error", reject);
    req.write(Buffer.alloc(cap, 13));
    req.end(Buffer.from([13]));
  });
  assert.equal(streamed, 413);
  t.diagnostic(`${cap + 1} bytes refused with HTTP 413, both declared and chunked`);
  for (const size of [33 * 1024 * 1024, cap]) {
    const url = await upload(`boundary-${size}.pdf`, pdfOf(size));
    const response = await fetch(origin + url, { headers: { Range: `bytes=${size - 1}-` } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-range"), `bytes ${size - 1}-${size - 1}/${size}`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from([13]));
    t.diagnostic(`${size} bytes uploaded with HTTP 200; last byte and total length verified with HTTP 206`);
  }
  const uploads = path.join(outer, "data", "uploads");
  await writeFile(path.join(outer, "outside.pdf"), PDF);
  await symlink(path.join(outer, "outside.pdf"), path.join(uploads, "escape.pdf"));
  assert.equal((await fetch(origin + "/uploads/escape.pdf")).status, 404);
  assert.equal((await fetch(origin + "/uploads/nested%2Fescape.pdf")).status, 404);
  assert.equal((await fetch(origin + "/uploads/unsafe.html")).status, 404);
});

test("legacy uploaded images still resolve and lane panels remain image-only", async () => {
  await mkdir(path.join(dataOf(app), "uploads"));
  await writeFile(path.join(dataOf(app), "uploads", "legacy.gif"), GIF);
  assert.deepEqual(Buffer.from(await (await fetch(origin + "/uploads/legacy.gif")).arrayBuffer()), GIF);
  assert.equal((await fetch(origin + "/laneimg/facilitator/lane.png")).status, 200);
  assert.equal((await fetch(origin + "/laneimg/facilitator/lane.pdf")).status, 404);
});

// the desktop puts an upload's address into the row; the phone keeps its files
// in the tray over the row (tests below this loop)
for (const phone of [false]) {
  test(`${phone ? "phone" : "desktop"} picker, paste and drop preserve the draft and send raw upload URLs`, async () => {
    const { page, id } = await openCard(phone);
    try {
      await page.evaluate(id => {
        const ta = els[id].ta;
        ta.value = "Keep this draft  "; ta.focus(); ta.setSelectionRange(2, 6, "backward");
        ta.dispatchEvent(new Event("input"));
      }, id);
      const filename = path.join(outer, "Picked report.docx");
      await writeFile(filename, DOCX);
      const chooser = page.waitForFileChooser();
      await page.click(`#box-${id} .clipbtn`);
      await (await chooser).accept([filename]);
      await page.waitForFunction(id => els[id].ta.value.includes(".docx"), {}, id);
      const selected = await page.evaluate(id => ({ text: els[id].ta.value, start: els[id].ta.selectionStart, end: els[id].ta.selectionEnd }), id);
      assert.ok(selected.text.startsWith("Keep this draft  \n"));
      assert.deepEqual([selected.start, selected.end], [2, 6]);
      await transfer(page, id, "drop", "dropped.mp4", "video/mp4", [...MP4]);
      await page.waitForFunction(id => els[id].ta.value.includes(".mp4"), {}, id);
      await transfer(page, id, "paste", "pasted.wav", "audio/wav", [...WAV]);
      await page.waitForFunction(id => els[id].ta.value.includes(".wav"), {}, id);
      const raw: string = await page.evaluate(id => els[id].ta.value.trim(), id);
      const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send" && new URL(response.url()).searchParams.get("box") === id);
      await page.waitForFunction(id => els[id].send.classList.contains("show"), {}, id);
      await page.click(`#box-${id} .sendbtn`);
      assert.equal((await sent).status(), 200);
      await page.waitForFunction(id => els[id].ta.value === "", {}, id);
      const thread: { messages: { kind: string; text: string }[] } = await (await fetch(origin + "/thread?box=" + id)).json();
      assert.equal(thread.messages.filter(m => m.kind === "user").at(-1)!.text, raw);
      assert.equal(raw.split("\n").filter(line => line.startsWith("/uploads/")).length, 3);
    } finally { await closePage(page); }
  });

  test(`${phone ? "phone" : "desktop"} accepts 33 MiB and exactly 100 MiB without replacing the draft`, async t => {
    const { page, id } = await openCard(phone);
    try {
      for (const size of [33 * 1024 * 1024, 100 * 1024 * 1024]) {
        const result = await page.evaluate(async ({ id, size }) => {
          const ta = els[id].ta;
          ta.value = "Keep this larger draft"; ta.setSelectionRange(2, 6);
          // Printable bytes keep intercepted request data within the debugger's message limit.
          const bytes = new Uint8Array(size).fill(65); bytes[size - 1] = 13;
          bytes.set([37, 80, 68, 70, 45]);   // %PDF-
          await attach([new File([bytes], `accepted-${size}.pdf`, { type: "application/pdf" })], ta);
          return { text: ta.value, start: ta.selectionStart, end: ta.selectionEnd,
            notice: (document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent ?? "") };
        }, { id, size });
        assert.equal(result.notice, "");
        assert.match(result.text, new RegExp(`^Keep this larger draft\\n/uploads/.*accepted-${size}\\.pdf\\n$`));
        assert.deepEqual([result.start, result.end], [2, 6]);
        const response = await fetch(origin + result.text.split("\n")[1], { headers: { Range: `bytes=${size - 1}-` } });
        assert.equal(response.status, 206);
        assert.equal(response.headers.get("content-range"), `bytes ${size - 1}-${size - 1}/${size}`);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from([13]));
        t.diagnostic(`${size} bytes uploaded through the composer; draft, selection and stored byte length preserved`);
      }
    } finally { await closePage(page); }
  });

  test(`${phone ? "phone" : "desktop"} shows unsupported, empty and oversized errors without changing the draft`, async () => {
    const { page, id } = await openCard(phone);
    try {
      let uploads = 0;
      page.on("request", request => { if (new URL(request.url()).pathname === "/upload") uploads++; });
      await page.evaluate(id => { els[id].ta.value = "Still here"; }, id);
      await transfer(page, id, "drop", "unsupported.html", "text/html");
      await page.waitForFunction(() => document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent?.includes("Unsupported"));
      await transfer(page, id, "drop", "empty.pdf", "application/pdf", []);
      await page.waitForFunction(() => document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent?.includes("empty"));
      await page.evaluate(id => attach([new File([new Uint8Array(100 * 1024 * 1024 + 1)], "huge.pdf", { type: "application/pdf" })], els[id].ta), id);
      await page.waitForFunction(() => document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent?.includes("100 MiB"));
      assert.equal(await page.evaluate(id => els[id].ta.value, id), "Still here");
      assert.equal(uploads, 0, "invalid files must be refused before upload");
    } finally { await closePage(page); }
  });
}

// the tray's files, once none is still on its way
async function trayLanded(page: import("puppeteer-core").Page, id: string, count: number): Promise<{ name: string; state: string; url: string }[]> {
  await page.waitForFunction((id, count) => els[id].trayItems.length === count &&
    els[id].trayItems.every((it: any) => !["up", "queued", "wait"].includes(it.state)), { timeout: 20000 }, id, count);
  return page.evaluate(id => els[id].trayItems.map((it: any) => ({ name: it.name, state: it.state, url: it.url || "" })), id);
}
// the phone's tray says nothing in words: no status line, and nothing in it
// outside a square's kind label and its red mark
async function assertNoTrayText(page: import("puppeteer-core").Page, id: string) {
  const seen = await page.evaluate(id => {
    const tray = els[id].tray, stray: string[] = [];
    for (const node of tray.querySelectorAll("*")) {
      if (node.closest(".tsqkind, .tsqbang")) continue;
      for (const part of node.childNodes) if (part.nodeType === 3 && part.textContent.trim()) stray.push(part.textContent.trim());
    }
    return { note: !!document.querySelector("#box-" + id + " .traynote") || els[id].trayNote !== undefined, stray,
      marks: [...tray.querySelectorAll(".tsq")].map(sq => getComputedStyle(sq.querySelector(".tsqbang")).display) };
  }, id);
  assert.equal(seen.note, false, "the tray has a status line");
  assert.deepEqual(seen.stray, [], "words stand in the tray");
  return seen.marks;
}

test("phone picker, paste and drop put files in the tray, keep the draft, and send them with the words", async () => {
  const { page, id } = await openCard(true);
  try {
    await page.evaluate(id => {
      const ta = els[id].ta;
      ta.value = "Keep this draft  "; ta.focus(); ta.setSelectionRange(2, 6, "backward");
      ta.dispatchEvent(new Event("input"));
    }, id);
    const filename = path.join(outer, "Picked report.docx");
    await writeFile(filename, DOCX);
    const chooser = page.waitForFileChooser();
    await page.click(`#box-${id} .clipbtn`);
    await (await chooser).accept([filename]);
    await transfer(page, id, "drop", "dropped.mp4", "video/mp4", [...MP4]);
    await transfer(page, id, "paste", "pasted.wav", "audio/wav", [...WAV]);
    const items = await trayLanded(page, id, 3);
    assert.deepEqual(items.map(it => [it.name, it.state]),
      [["Picked report.docx", "done"], ["dropped.mp4", "done"], ["pasted.wav", "done"]]);
    const kept = await page.evaluate(id => ({ text: els[id].ta.value, start: els[id].ta.selectionStart, end: els[id].ta.selectionEnd }), id);
    assert.equal(kept.text, "Keep this draft  ", "a file went into the row");
    assert.deepEqual([kept.start, kept.end], [2, 6]);
    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send" && new URL(response.url()).searchParams.get("box") === id);
    await page.waitForFunction(id => els[id].send.classList.contains("show"), {}, id);
    await page.click(`#box-${id} .sendbtn`);
    assert.equal((await sent).status(), 200);
    await page.waitForFunction(id => els[id].ta.value === "" && els[id].trayItems.length === 0, {}, id);
    const thread: { messages: { kind: string; text: string }[] } = await (await fetch(origin + "/thread?box=" + id)).json();
    assert.equal(thread.messages.filter(m => m.kind === "user").at(-1)!.text,
      items.map(it => it.url).join("\n") + "\n\nKeep this draft");
  } finally { await closePage(page); }
});

test("phone accepts 33 MiB and exactly 100 MiB in the tray without touching the draft", async t => {
  const { page, id } = await openCard(true);
  try {
    for (const size of [33 * 1024 * 1024, 100 * 1024 * 1024]) {
      const result = await page.evaluate(async ({ id, size }) => {
        const ta = els[id].ta;
        ta.value = "Keep this larger draft"; ta.setSelectionRange(2, 6);
        // Printable bytes keep intercepted request data within the debugger's message limit.
        const bytes = new Uint8Array(size).fill(65); bytes[size - 1] = 13;
        bytes.set([37, 80, 68, 70, 45]);   // %PDF-
        trayAdd(id, [new File([bytes], `accepted-${size}.pdf`, { type: "application/pdf" })]);
        const it = els[id].trayItems.at(-1);
        await new Promise<void>(resolve => { const t = setInterval(() => { if (!["up", "queued"].includes(it.state)) { clearInterval(t); resolve(); } }, 50); });
        return { state: it.state, url: it.url, text: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
      }, { id, size });
      assert.equal(result.state, "done");
      assert.match(result.url, new RegExp(`^/uploads/\\d+-accepted-${size}\\.pdf$`));
      assert.equal(result.text, "Keep this larger draft");
      assert.deepEqual([result.start, result.end], [2, 6]);
      const response = await fetch(origin + result.url, { headers: { Range: `bytes=${size - 1}-` } });
      assert.equal(response.status, 206);
      assert.equal(response.headers.get("content-range"), `bytes ${size - 1}-${size - 1}/${size}`);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from([13]));
      t.diagnostic(`${size} bytes uploaded through the tray; draft, selection and stored byte length preserved`);
    }
  } finally { await closePage(page); }
});

test("phone refuses unsupported, empty and oversized files in the tray before any upload", async () => {
  const { page, id } = await openCard(true);
  try {
    let uploads = 0;
    page.on("request", request => { if (new URL(request.url()).pathname === "/upload") uploads++; });
    await page.evaluate(id => { els[id].ta.value = "Still here"; }, id);
    await transfer(page, id, "drop", "unsupported.html", "text/html");
    await page.waitForFunction(id => els[id].trayItems.length === 1, {}, id);
    await transfer(page, id, "drop", "empty.pdf", "application/pdf", []);
    await page.waitForFunction(id => els[id].trayItems.length === 2, {}, id);
    await page.evaluate(id => trayAdd(id, [new File([new Uint8Array(100 * 1024 * 1024 + 1)], "huge.pdf", { type: "application/pdf" })]), id);
    assert.deepEqual(await page.evaluate(id => els[id].trayItems.map((it: any) => it.state), id), ["refused", "refused", "refused"]);
    // each one wears the red mark and nothing says why
    assert.deepEqual(await assertNoTrayText(page, id), ["block", "block", "block"]);
    assert.equal(await page.evaluate(id => els[id].ta.value, id), "Still here");
    assert.equal(uploads, 0, "invalid files must be refused before upload");
  } finally { await closePage(page); }
});

test("document and media markup is bounded, escaped and playable in the owned browser", async () => {
  const page = await openPage("/");
  try {
    await page.click("body");
    const audio = await upload("voice.wav", WAV);
    const png = await upload("image.png", PNG), gif = await upload("animated.gif", GIF), pdf = await upload("report.pdf", PDF);
    const videoBytes = await page.evaluate(async () => {
      const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 32;
      const stream = canvas.captureStream(10), recorder = new MediaRecorder(stream, { mimeType: "video/webm" }), chunks: Blob[] = [];
      recorder.ondataavailable = e => chunks.push(e.data);
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start(); canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
      await new Promise(resolve => setTimeout(resolve, 220)); recorder.stop(); await stopped;
      stream.getTracks().forEach(track => track.stop());
      return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
    });
    const video = await upload("clip.webm", Buffer.from(videoBytes));
    const source = [audio, video, pdf, png + " " + gif, "/uploads/%3Cimg%20onerror%3Dalert(1)%3E.docx"].join("\n\n");
    const shape = await page.evaluate(async source => {
      const host = document.createElement("div"); host.className = "cardmd"; host.style.width = "280px";
      host.innerHTML = CardMarkdown.render(source); document.body.prepend(host);
      const audio = host.querySelector("audio")!, video = host.querySelector("video")!;
      await Promise.all([audio, video].map(media => new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Media metadata timed out")), 8000);
        const ready = () => { clearTimeout(timer); resolve(); };
        if (media.readyState >= 1) ready();
        else { media.onloadedmetadata = ready; media.onerror = () => { clearTimeout(timer); reject(new Error("Media fixture failed")); }; }
      })));
      await audio.play(); await video.play();
      const result = { playing: [!audio.paused, !video.paused], duration: audio.duration,
        controls: [audio.controls, video.controls], autoplay: [audio.autoplay, video.autoplay], inline: video.playsInline,
        images: [...host.querySelectorAll("img")].map(img => img.getAttribute("src")),
        grid: !!host.querySelector(".shotgrid"), documents: host.querySelectorAll(".attachment-document").length,
        downloads: host.querySelectorAll("a[download]").length, unsafe: host.querySelectorAll("[onerror], script").length,
        names: [...host.querySelectorAll(".attachment-name")].map(el => el.textContent),
        overflow: [...host.querySelectorAll("audio, video, .attachment")].some(el => el.getBoundingClientRect().width > 281) };
      audio.pause(); video.pause(); return result;
    }, source);
    assert.deepEqual(shape.playing, [true, true]); assert.equal(shape.duration, 1);
    assert.deepEqual(shape.controls, [true, true]); assert.deepEqual(shape.autoplay, [false, false]); assert.equal(shape.inline, true);
    assert.deepEqual(shape.images, [png, gif]); assert.equal(shape.grid, true); assert.equal(shape.documents, 2);
    assert.equal(shape.downloads, 4); assert.equal(shape.unsafe, 0); assert.equal(shape.overflow, false);
    assert.ok(shape.names.includes("<img onerror=alert(1)>.docx"));
  } finally { await closePage(page); }
});

test("chat stages mixed files and retries only incomplete uploads before sending raw URLs", async () => {
  const page = await openPage("/");
  try {
    await page.evaluate(() => {
      activeProject = C3_LANE;
      // the thread's box is empty on this board, so its sends and reads are
      // pointed at the fixture's chat card here, in the page only
      const real = window.fetch.bind(window);
      window.fetch = (url, options) => real(String(url).replace(/^(\/(?:send|thread)\?box=)(&|$)/, "$1q$2"), options);
      // the chat box is put away until the reader shows it
      settingsStore.setItem("show." + C3_LANE + ".magic3", "1");
      applySavedLayout();
      chatBuild(); c3Out = []; c3Msgs = []; c3Sig = ""; chatDraw(true);
    });
    const filename = path.join(outer, "chat-video.mp4");
    await writeFile(filename, MP4);
    const chooser = page.waitForFileChooser();
    await page.click("#magic3 .c3attach");
    await (await chooser).accept([filename]);
    await transfer(page, null, "paste", "chat-report.pdf", "application/pdf", [...PDF]);
    await transfer(page, null, "drop", "chat.gif", "image/gif", [...GIF]);
    assert.equal(await page.$$eval("#magic3 .c3thumb", els => els.length), 3);
    assert.equal(await page.$$eval("#magic3 .c3thumb img", els => els.length), 1);
    assert.equal(await page.$$eval("#magic3 .c3filename", els => els.length), 2);
    const outcome = await page.evaluate(async () => {
      const realFetch = window.fetch, attempts: (string | null)[] = [];
      let failedOnce = false;
      window.fetch = async (url, options) => {
        if (String(url).startsWith("/upload?")) {
          const name = new URL(url as string, location.href).searchParams.get("name"); attempts.push(name);
          if (name === "chat-report.pdf" && !failedOnce) {
            failedOnce = true; return new Response(JSON.stringify({ error: "Fixture interrupted upload" }), { status: 503 });
          }
        }
        return realFetch(url, options);
      };
      document.querySelector<HTMLTextAreaElement>("#magic3 textarea")!.value = "Keep the chat words";
      await chatSend();
      const out = c3Out[0];
      const failed = out.failed, urlsAfterFailure = out.urls.slice();
      const fileKinds = [...document.querySelectorAll("#magic3 .c3msg video, #magic3 .attachment-name")].map(el => el.tagName);
      out.failed = false; await chatPost(out); window.fetch = realFetch;
      return { failed, urlsAfterFailure, attempts, fileKinds, urls: out.urls, remaining: c3Out.length,
        notice: document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent };
    });
    assert.equal(outcome.failed, true); assert.equal(outcome.urlsAfterFailure.length, 1);
    assert.deepEqual(outcome.attempts, ["chat-video.mp4", "chat-report.pdf", "chat-report.pdf", "chat.gif"]);
    assert.ok(outcome.fileKinds.includes("VIDEO")); assert.equal(outcome.remaining, 0); assert.equal(outcome.notice, "");
    const thread: { messages: { kind: string; text: string }[] } = await (await fetch(origin + "/thread?box=q")).json();
    assert.equal(thread.messages.filter(m => m.kind === "user").at(-1)!.text, outcome.urls.concat("Keep the chat words").join("\n"));
  } finally { await closePage(page); }
});

test("phone: an upload that did not get through keeps the draft and the file, and is tried again on its own", async () => {
  const { page, id } = await openCard(true);
  try {
    await page.evaluate(() => {
      // the first upload goes to a port nobody answers on: the connection drops
      const open: (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) => void = XMLHttpRequest.prototype.open;
      let cut = false;
      XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: unknown[]) {
        if (!cut && String(url).startsWith("/upload?")) { cut = true; url = "http://127.0.0.1:9/upload"; }
        return open.call(this, method, url, ...rest);
      };
    });
    await page.evaluate(id => {
      els[id].ta.value = "Draft before upload";
      trayAdd(id, [new File(["%PDF-1.4 fixture"], "retry.pdf", { type: "application/pdf" })]);
    }, id);
    await page.waitForFunction(id => els[id].trayItems[0].state === "wait", { timeout: 10000 }, id);
    const waiting = await page.evaluate(id => ({ text: els[id].ta.value, tappable: els[id].trayItems[0].sq.classList.contains("tappable") }), id);
    assert.equal(waiting.text, "Draft before upload");
    assert.equal(waiting.tappable, true);
    assert.deepEqual(await assertNoTrayText(page, id), ["none"]);
    const [item] = await trayLanded(page, id, 1);
    assert.equal(item.state, "done");
    assert.match(item.url, /^\/uploads\/\d+-retry\.pdf$/);
    assert.deepEqual(await assertNoTrayText(page, id), ["none"]);
    assert.equal(await page.evaluate(id => els[id].ta.value, id), "Draft before upload");
  } finally { await closePage(page); }
});

test("a failed card upload keeps the draft and succeeds when the file is selected again", async () => {
  const { page, id } = await openCard(false);
  try {
    const result = await page.evaluate(async id => {
      const ta = els[id].ta, realFetch = window.fetch;
      ta.value = "Draft before upload";
      const file = new File(["%PDF-1.4 fixture"], "retry.pdf", { type: "application/pdf" });
      window.fetch = async url => String(url).startsWith("/upload?")
        ? new Response(JSON.stringify({ error: "Fixture upload unavailable" }), { status: 503 }) : realFetch(url);
      await attach([file], ta);
      const kept = ta.value, error = document.querySelector("#noticelayer .notice:not(.leaving) .nttx")!.textContent;
      window.fetch = realFetch; await attach([file], ta);
      return { kept, error, after: ta.value, cleared: (document.querySelector("#noticelayer .notice:not(.leaving) .nttx")?.textContent ?? "") };
    }, id);
    assert.equal(result.kept, "Draft before upload"); assert.match(result.error, /Fixture upload unavailable/);
    assert.match(result.after, /^Draft before upload\n\/uploads\/.*retry\.pdf\n$/); assert.equal(result.cleared, "");
  } finally { await closePage(page); }
});

test("a reloaded chat cannot silently send a file set that never finished uploading", async () => {
  const page = await openPage("/");
  try {
    await page.evaluate(() => {
      c3Out = [{ id: "incomplete", at: Date.now(), text: "Keep the text", failed: true,
        urls: ["/uploads/already.pdf"], files: [new File(["1"], "one.pdf"), new File(["2"], "two.pdf")], shots: [] }];
      c3Save();
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => lastState !== null);
    const result = await page.evaluate(async () => {
      activeProject = C3_LANE; chatBuild();
      const realFetch = window.fetch;
      let sent = false;
      window.fetch = async (...args) => { if (String(args[0]).startsWith("/send")) sent = true; return realFetch(...args); };
      const out = c3Out.find(o => o.id === "incomplete");
      await chatPost(out); window.fetch = realFetch;
      return { sent, failed: out.failed, text: out.text, missing: out.missingFiles,
        notice: document.querySelector("#noticelayer .notice:not(.leaving) .nttx")!.textContent };
    });
    assert.equal(result.missing, 1); assert.equal(result.sent, false);
    assert.equal(result.failed, true); assert.equal(result.text, "Keep the text");
    assert.match(result.notice, /Attach them again/);
  } finally { await closePage(page); }
});

test("the document page's existing drop path accepts a PDF and preserves raw message text", async () => {
  const id = await createCard("Document page attachment fixture");
  const page = await openPage("/page?doc=1");
  try {
    await page.waitForFunction(id => !!els[id], {}, id);
    await page.evaluate(({ id, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "document-drop.pdf", { type: "application/pdf" }));
      els[id].ta.value = "Document draft";
      els[id].ta.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    }, { id, bytes: [...PDF] });
    await page.waitForFunction(id => els[id].ta.value.includes("document-drop.pdf"), {}, id);
    const raw = await page.evaluate(id => els[id].ta.value, id);
    assert.match(raw, /^Document draft\n\/uploads\/.*document-drop\.pdf\n$/);
    const html = await page.evaluate(raw => CardMarkdown.render(raw), raw);
    assert.match(html, /attachment-document/); assert.doesNotMatch(html, /<img/);
  } finally { await closePage(page); }
});

for (const phone of [false, true]) {
  test(`${phone ? "phone" : "desktop"} attachment replies fit the card and show filenames, a document's name its link, with no open and download links`, async () => {
    const id = await createCard("Files in a reply");
    const pdf = await upload("Meeting report.pdf", PDF);
    const doc = await upload("A long document filename that wraps inside the phone card.docx", DOCX);
    const audio = await upload("Voice memo.wav", WAV);
    const gif = await upload("Animated image.gif", GIF);
    assert.equal((await post("/reply?box=" + id, ["Files for review:", pdf, doc, audio, gif].join("\n\n"))).status, 200);
    const page = await openPage(phone ? "/m?box=" + id : "/", phone);
    try {
      await page.waitForFunction(id => !!els[id], {}, id);
      await page.evaluate(id => select(id), id);
      await page.waitForFunction(id => els[id].reply.querySelectorAll(".attachment").length === 3, {}, id);
      const shape = await page.evaluate(id => {
        const reply = els[id].reply, box = reply.getBoundingClientRect();
        return { names: [...reply.querySelectorAll(".attachment-name")].map(el => el.textContent),
          named: [...reply.querySelectorAll("a.attachment-name")].map(el => el.getAttribute("href")),
          links: reply.querySelectorAll(".attachment-links, .attachment a[download], .attachment a:not(.attachment-name)").length,
          audio: reply.querySelector("audio").controls, gif: reply.querySelector("img").getAttribute("src"),
          overflow: [...reply.querySelectorAll(".attachment, .attachment-name, audio")].some(el => {
            const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1;
          }) };
      }, id);
      assert.deepEqual(shape.names, ["Meeting report.pdf", "A long document filename that wraps inside the phone card.docx", "Voice memo.wav"]);
      assert.deepEqual(shape.named, [pdf, doc]); assert.equal(shape.links, 0);
      assert.equal(shape.audio, true); assert.equal(shape.gif, gif); assert.equal(shape.overflow, false);
      if (process.env.ATTACHMENT_SHOTS) {
        await mkdir(process.env.ATTACHMENT_SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.ATTACHMENT_SHOTS, phone ? "phone-attachments.png" : "desktop-attachments.png") });
      }
    } finally { await closePage(page); }
  });
}
