// Shared fixture launcher for the responsive-workspace checks. It stands up a
// throwaway product server against an ephemeral loopback port pair, a fake HOME,
// and a fake tailscale command, then a private headless Chrome. Nothing here
// touches the live board on 8877 or the real Tailscale app.
const { execFileSync, spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile }: typeof import("node:fs/promises") =
  require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";

const COPY_FILES = ["index.html", "page.html", "m.html", "m-sw.js", "m-manifest.json", "sw.js",
  "manifest.json", "card-markdown.js", "card-tokens.css", "card-logic.js", "card-report.js",
  "compose-format.js", "cm-markdown.js"];

// A stub that answers the two read-only Tailscale queries server.py makes at
// startup with empty JSON, so no legacy-serve rule is ever seen and the real
// binary is never run. Any other argument prints nothing and exits 0.
const FAKE_TAILSCALE = `#!/bin/sh
case "$*" in
  *"serve status"*) echo '{}' ;;
  *"status"*) echo '{"BackendState":"Stopped"}' ;;
  *) : ;;
esac
exit 0
`;

// files: more of the product's files to copy beside server.py. onlyBin: the
// server's PATH is the fake bin folder alone, so a test decides what commands
// exist (a fake codex) and no real one can be started. env: more variables for
// the server.
async function launch({ seed, files = [], onlyBin = false, env = {} }: RespHarnessOptions = {}): Promise<RespHarness> {
  const fixtureDir = await realpath(appFolder("facilitator-resp-"));
  const binDir = path.join(fixtureDir, "fakebin");
  await mkdir(binDir, { recursive: true });
  const fakeTs = path.join(binDir, "tailscale");
  await writeFile(fakeTs, FAKE_TAILSCALE);
  await chmod(fakeTs, 0o755);

  const port = await freePortPair();   // this port and port+1 are both free

  // Copy the product server, rebinding its port and disabling the absolute
  // Tailscale fallback so only the fake command on PATH could ever be used.
  let source = await readFile(path.join(ROOT, "server.py"), "utf8");
  source = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  source = source.replace(
    'TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"',
    'TAILSCALE_APP = os.environ.get("FACILITATOR_FAKE_TAILSCALE_APP", "/nonexistent/tailscale")');
  if (!source.includes("FACILITATOR_TEST_PORT"))
    throw new Error("server.py port rebind failed; the PORT anchor moved");
  if (!source.includes("FACILITATOR_FAKE_TAILSCALE_APP"))
    throw new Error("server.py tailscale fallback neutralize failed; the anchor moved");
  await writeFile(path.join(fixtureDir, "server.py"), source);
  copyBridgeFiles(fixtureDir);

  for (const name of [...COPY_FILES, ...files])
    await copyFile(path.join(ROOT, name), path.join(fixtureDir, name));
  await mkdir(path.join(fixtureDir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets")))
    await copyFile(path.join(ROOT, "assets", name), path.join(fixtureDir, "assets", name));

  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify(seed || {
    title: "Responsive workspace fixture",
    items: [{ id: "0", bucket: "meta", project: "facilitator", title: "Welcome card" }],
  }));

  // an absolute interpreter, since the server's own PATH may hold nothing else
  const python = onlyBin
    ? execFileSync(PYTHON, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim() : PYTHON;
  const child = spawn(python, [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: {
      ...process.env,
      HOME: fixtureDir,
      PATH: onlyBin ? binDir : binDir + path.delimiter + (process.env.PATH || ""),
      FACILITATOR_TEST_PORT: String(port),
      FACILITATOR_LOG_DIR: fixtureDir,
      FACILITATOR_FAKE_TAILSCALE_APP: "/nonexistent/tailscale",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture exited:\n${output}`);
    try { if ((await fetch(origin + "/state")).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  if (!(await fetch(origin + "/state")).ok) throw new Error(`fixture did not start:\n${output}`);

  // Dual mode. When FACILITATOR_CDP_ENDPOINT is set (the shared background Chrome
  // the browser-testing policy requires), CONNECT to it and create background
  // targets without activation calls. With no env var it launches a
  // private headless Chrome exactly as before, so CI and reviewers run unchanged.
  const cdpEndpoint = (process.env.FACILITATOR_CDP_ENDPOINT || "").replace(/\/$/, "");
  let browser: RespHarnessBrowser, browserConn: import("puppeteer-core").Connection | null | undefined = null;
  if (cdpEndpoint) {
    const info = await (await fetch(cdpEndpoint + "/json/version")).json();
    browser = await puppeteer.connect({
      browserWSEndpoint: info.webSocketDebuggerUrl, defaultViewport: null });
    browserConn = browser._connection;
  } else {
    browser = await puppeteer.launch({
      executablePath: CHROME, headless: true,
      args: ["--disable-background-networking", "--no-first-run", "--no-sandbox"],
    });
  }
  // Connect mode only: every target this harness creates is recorded here the
  // instant it exists, so a failure mid-openBoard and stop() can both close ONLY
  // our own targets and never the shared browser, its default context, or an
  // unknown tab.
  const ownedTargets = new Set<string>();

  async function post(route: string, body?: string) {
    const response = await fetch(origin + route, { method: "POST", body });
    const result = await response.json();
    if (response.status !== 200)
      throw new Error(`${route}: ${response.status} ${JSON.stringify(result)}`);
    return result;
  }
  async function makeProject(name: string) {
    const dir = path.join(fixtureDir, "projects", name);
    await mkdir(dir, { recursive: true });
    return (await post("/project?name=" + encodeURIComponent(name), dir)).id;
  }
  const seedStorage: (entries: Record<string, string>) => void = entries => { for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value); };
  // Connect-mode init, injected once as an on-new-document script. It seeds the
  // fixture origin ONE time (a sessionStorage flag survives reloads, so reload
  // and persistence tests keep their state instead of being wiped every
  // navigation) and installs a test-only safety net that refuses the real
  // Fullscreen API, which the browser-testing policy forbids against the shared
  // browser. localStorage and sessionStorage are origin-scoped, so this only ever
  // touches this fixture's own ephemeral origin, never profile-wide data. The
  // board itself never calls requestFullscreen, so blocking it changes no
  // production behavior; it only stops a stray test from driving OS fullscreen.
  function connectInit(entries: Record<string, string> | null, fixtureOrigin: string) {
    try {
      if (window === window.top && location.origin === fixtureOrigin &&
          !sessionStorage.getItem("__fx_seeded")) {
        sessionStorage.setItem("__fx_seeded", "1");
        localStorage.clear();
        if (entries) for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
      }
    } catch (e) {}
    try {
      const blocked = () => Promise.reject(
        new DOMException("Fullscreen API disabled in the connect-mode fixture", "NotAllowedError"));
      Element.prototype.requestFullscreen = blocked;
      if (Element.prototype.webkitRequestFullscreen) Element.prototype.webkitRequestFullscreen = function () {};
      Document.prototype.exitFullscreen = blocked;
      if (Document.prototype.webkitExitFullscreen) Document.prototype.webkitExitFullscreen = function () {};
    } catch (e) {}
  }

  // The layout is the board's (settings.json, through board-settings.js), so a
  // board opened with `storage` starts the board's settings empty and plants
  // the entries in the browser's own storage, which the one-time copy then
  // hands to the board, as an older browser's first load of the code does.
  // Asked until it stays empty, since a page just closed may still be writing
  async function clearBoardSettings() {
    for (let quiet = 0; quiet < 2;) {
      const { values } = await (await fetch(origin + "/settings")).json();
      const keys = Object.keys(values);
      if (keys.length) await fetch(origin + "/settings", { method: "POST",
        body: JSON.stringify(Object.fromEntries(keys.map(k => [k, null]))) });
      quiet = keys.length ? 0 : quiet + 1;
      await new Promise(resolve => setTimeout(resolve, 60));
    }
  }

  // prep is an optional evaluateOnNewDocument function run before navigation (for
  // example to install a controllable matchMedia). Existing callers omit it.
  async function openBoard(storage: Record<string, string> | null, viewport?: import("puppeteer-core").Viewport, prep?: () => unknown) {
    let context: import("puppeteer-core").BrowserContext, page: import("puppeteer-core").Page, ctxWrap: RespHarnessBoard["context"];
    await clearBoardSettings();
    if (browserConn) {
      // Connect mode (shared background Chrome). Create the test page as a
      // background target in the EXISTING default context: no createBrowserContext
      // and no newWindow, so no extra window is opened. Register the target
      // listener FIRST, then create, and record the owned target id immediately so
      // any later failure still closes exactly this target. Storage is isolated
      // only by the unique ephemeral origin plus the one-time seed above; two
      // boards opened at the SAME origin at the same time would share storage, so
      // callers that need independent storage use separate fixtures.
      let resolveT!: (target: RespHarnessTarget) => void, rejectT!: (error: Error) => void;
      const tp = new Promise<RespHarnessTarget>((res, rej) => { resolveT = res; rejectT = rej; });
      let wantId: string | null = null;
      const onC: (t: RespHarnessTarget) => void = t => { if (wantId && t._targetId === wantId) resolveT(t); };
      browser.on("targetcreated", onC);
      const to = setTimeout(() => rejectT(new Error("target-create timeout")), 15000);
      let ownedId: string | null = null;
      try {
        const created = await browserConn.send("Target.createTarget",
          { url: "about:blank", background: true });
        ownedId = created.targetId;
        ownedTargets.add(ownedId);
        wantId = ownedId;
        const already = browser.targets().find(t => t._targetId === ownedId);
        if (already) resolveT(already);
        const target = await tp;
        page = await target.page() as import("puppeteer-core").Page;
        if (prep) await page.evaluateOnNewDocument(prep);
        await page.evaluateOnNewDocument(connectInit, storage || null, origin);
        await page.setViewport(viewport || { width: 1440, height: 900 });
        await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState);
        await page.waitForFunction(() => getComputedStyle(document.getElementById("stage")!).visibility === "visible");
      } catch (e) {
        if (ownedId) {
          try { await browserConn.send("Target.closeTarget", { targetId: ownedId }); } catch {}
          ownedTargets.delete(ownedId);
        }
        throw e;
      } finally {
        clearTimeout(to); browser.off("targetcreated", onC);
      }
      ctxWrap = { close: async () => {
        try { await browserConn.send("Target.closeTarget", { targetId: ownedId }); } catch {}
        ownedTargets.delete(ownedId);
      } };
    } else {
      context = await browser.createBrowserContext();
      page = await context.newPage();
      if (prep) await page.evaluateOnNewDocument(prep);
      if (storage) await page.evaluateOnNewDocument(seedStorage, storage);
      await page.setViewport(viewport || { width: 1440, height: 900 });
      await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState);
      await page.waitForFunction(() => getComputedStyle(document.getElementById("stage")!).visibility === "visible");
      ctxWrap = context;
    }
    await page.waitForFunction(() => !globalThis.boardSettings || !boardSettings.busy);
    return { context: ctxWrap, page };
  }
  async function stop() {
    if (browserConn) {
      // Close only OUR still-open targets, then detach. Never close the shared
      // browser, its default context, or any unknown tab.
      for (const id of Array.from(ownedTargets)) {
        try { await browserConn.send("Target.closeTarget", { targetId: id }); } catch {}
        ownedTargets.delete(id);
      }
      await browser.disconnect();
    } else if (browser) {
      await browser.close();
    }
    if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
  }

  return { origin, browser, fixtureDir, binDir, output: () => output, post, makeProject, openBoard, stop };
}

module.exports = { launch } satisfies Api;
export type Api = { launch: typeof launch };
