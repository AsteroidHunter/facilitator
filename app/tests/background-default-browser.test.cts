// The one colour of every board's paper.
//
// BACKGROUND_DEFAULT in server.py is the colour: the server writes it in front of
// the settings file and the Mac board and the typed page paint it over their own
// paper. Nothing on a board chooses it: a config that names a background_default,
// a background saved with the board's settings by an earlier version and a board
// with no config file at all all show the same colour, and the Settings page has
// no picker for it. The test reads the colour out of server.py, so a different
// colour is that one line and no change here. The Mac board and the typed page
// are each read from a browser profile of their own, against a copy of the
// server on a spare port.
//
// This launches its own headless Chrome. The fixture boards run on free ports and
// never on 8877 or 8878.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, "..", "data", ".venv", "bin", "python3");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MAC = { width: 1512, height: 982 };
const RGB: (hex: string) => string = hex => `rgb(${[1, 3, 5].map(n => parseInt(hex.slice(n, n + 2), 16)).join(", ")})`;
const COPIED = ["index.html", "page.html", "m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json",
                "cm-markdown.js", "compose-format.js", "card-markdown.js", "card-logic.js", "card-report.js",
                "card-tokens.css"];

let baseDir: string, serverSource: string, colour: string, browser: import("puppeteer-core").Browser, seq = 0;
const running: PipedServerChild[] = [];
const boards: Record<string, { origin: string }> = {};

async function startServer(config: Record<string, unknown> | null) {
  // a checkout of its own beside the others: code in srv-N/app, its files in srv-N/data
  const dir = path.join(baseDir, "srv-" + (++seq), "app");
  await mkdir(dir, { recursive: true });
  const port = await freePortPair();
  await writeFile(path.join(dir, "server.py"), serverSource);
  copyBridgeFiles(dir);
  for (const name of COPIED) await copyFile(path.join(ROOT, name), path.join(dir, name));
  await mkdir(path.join(dir, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets")))
    await copyFile(path.join(ROOT, "assets", name), path.join(dir, "assets", name));
  if (config !== null) await writeFile(path.join(dataOf(dir), "run.config.json"), JSON.stringify(config));
  await writeFile(path.join(dataOf(dir), "seed.json"), JSON.stringify({
    title: "background default fixture",
    items: [{ id: "0", bucket: "meta", title: "Standing card", project: "facilitator" }],
  }));

  const origin = "http://127.0.0.1:" + port;
  const child = spawn(PYTHON, [path.join(dir, "server.py")], {
    cwd: dir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: dir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  running.push(child);
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", chunk => { output += chunk; });
  }
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("server exited early:\n" + output);
    try { if ((await fetch(origin + "/state")).ok) break; } catch (error) {}
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  if (child.exitCode !== null || Date.now() >= deadline) {
    child.kill("SIGKILL");
    throw new Error("server did not start:\n" + output);
  }
  return { origin };
}

async function paperOn(board: { origin: string }, route: string) {
  const context = await browser.createBrowserContext();
  try {
    const page: PageErrorWatchedPage = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewport(MAC);
    await page.setRequestInterception(true);
    page.on("request", req => {
      const url = req.url();
      if (url.startsWith(board.origin + "/") || /^(data|blob):/.test(url)) req.continue();
      else req.abort();
    });
    await page.goto(board.origin + route, { waitUntil: "load" });
    await page.waitForFunction(() => typeof lastState !== "undefined" && lastState !== null, { timeout: 20000 });
    const got = await page.evaluate(() => ({
      background: getComputedStyle(document.body).backgroundColor,
      inline: document.body.style.getPropertyValue("--paper"),
      picker: !!document.getElementById("bgpick") || !!document.querySelector('input[type="color"]'),
      stored: settingsStore.getItem("bgcolor"),
    }));
    assert.deepEqual(errors, [], route + " raised an error");
    return got;
  } finally {
    await context.close();
  }
}

async function served(board: { origin: string }) {
  const response = await fetch(board.origin + "/board-settings.js");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type")!, /javascript/);
  return response.text();
}

before(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), "facilitator-background-default-"));
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  serverSource = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(serverSource, source, "fixture server port was not patched");

  const named = /^BACKGROUND_DEFAULT = "(#[0-9a-f]{6})"$/m.exec(source);
  assert.ok(named, "server.py does not set BACKGROUND_DEFAULT to one #rrggbb colour on a line of its own");
  colour = named![1];

  const example = JSON.parse(await readFile(path.join(ROOT, "run.config.example.json"), "utf8"));
  const lanes = example.lanes.map((lane: Record<string, unknown>, n: number) => ({ ...lane, dir: path.join(baseDir, "lane-" + n) }));
  const shipped = { ...example, lanes };
  boards.shipped = await startServer(shipped);
  boards.noFile = await startServer(null);
  boards.named = await startServer({ ...shipped, background_default: "#E8F0FF" });
  boards.saved = await startServer(shipped);
  const set = await fetch(boards.saved.origin + "/settings", { method: "POST", body: JSON.stringify({ bgcolor: "#102030" }) });
  assert.equal(set.status, 200);

  browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ["--no-first-run", "--disable-background-networking"],
  });
});

after(async () => {
  if (browser) await browser.close();
  for (const child of running) {
    if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  }
  if (baseDir) await rm(baseDir, { recursive: true, force: true });
});

test("the example config names no background", async () => {
  const example = JSON.parse(await readFile(path.join(ROOT, "run.config.example.json"), "utf8"));
  assert.ok(!("background_default" in example), "the example config still has a background_default");
});

// the typed page draws its document view on a paper of its own, so on that page
// the colour is read from the page's setting rather than from the body
test("every board opens on the one colour, on the board and on the typed page, with no picker", async () => {
  for (const name of ["shipped", "noFile"]) {
    for (const route of ["/", "/page"]) {
      const got = await paperOn(boards[name], route);
      if (route === "/") assert.equal(got.background, RGB(colour), `${name} ${route} is ${got.background}`);
      assert.equal(got.inline, colour, `${name} ${route} paints ${got.inline}`);
      assert.equal(got.picker, false, `${name} ${route} has a colour picker`);
      assert.equal(got.stored, null, `${name} ${route} saved a colour nobody picked`);
    }
  }
});

test("a background_default in the config has no say", async () => {
  for (const route of ["/", "/page"]) {
    const got = await paperOn(boards.named, route);
    if (route === "/") assert.equal(got.background, RGB(colour), `${route} is ${got.background}`);
    assert.equal(got.inline, colour);
  }
  assert.ok(!(await served(boards.named)).includes("#e8f0ff"), "the config's colour was written to the page");
});

test("a background saved by an earlier version is kept but not read", async () => {
  for (const route of ["/", "/page"]) {
    const got = await paperOn(boards.saved, route);
    if (route === "/") assert.equal(got.background, RGB(colour), `${route} is ${got.background}`);
    assert.equal(got.inline, colour);
    assert.equal(got.stored, "#102030", "the saved value was dropped from the board's settings");
  }
});

test("the served settings file carries the colour after the settings and is otherwise the file", async () => {
  const original = await readFile(path.join(ROOT, "board-settings.js"), "utf8");
  for (const name of ["shipped", "noFile", "named"]) {
    const text = await served(boards[name]);
    const mark = `globalThis.BOARD_BGCOLOR_DEFAULT="${colour}";`;
    const at = text.indexOf(mark);
    assert.ok(at > 0, `${name}: the colour is not in front of the file`);
    assert.ok(text.startsWith("globalThis.BOARD_SETTINGS="), `${name}: the settings do not come first`);
    assert.equal(text.slice(at + mark.length), original, `${name}: the file behind the colour was changed`);
  }
});
