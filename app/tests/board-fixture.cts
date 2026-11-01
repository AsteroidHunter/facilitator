// A copy of the board on a free pair of ports in a throwaway folder, with the
// page files the desktop and phone pages need, for the tests that talk to the
// whole server. Nothing here touches port 8877.
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { request }: typeof import("node:http") = require("node:http");
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { copyBridgeFiles, freePortPair, stubWindow, windowOpens }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PAGE_FILES = ["index.html", "page.html", "m.html", "m-sw.js", "m-manifest.json", "sw.js", "manifest.json",
  "cm-markdown.js", "compose-format.js", "card-markdown.js", "card-logic.js", "card-report.js", "card-tokens.css"];
const SEED = { title: "fixture board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", owner: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", owner: "pastureland", context: "Invented lane" },
] };

// seed, config: the board's first words and its run.config.json. env: extra
// environment. extra: more files from the repo to copy beside the server.
// prepare: called with the folders once the files are in place, before the
// server starts. lock: the copy asks every caller on its own port for the
// agent key or the window's cookie, as a real board does; a test's copy does
// not unless asked, so the tests about something else run as they always did.
// The copy is laid out as a checkout: the code in app/ and the board's files
// (seed, config, state, profile) in data/ beside it
async function startBoard({ seed = SEED, config, env = {}, extra = [], prepare, lock = false }: BoardFixtureOptions = {}): Promise<BoardFixture> {
  const outer = await mkdtemp(path.join(tmpdir(), "facilitator-fixture-"));
  const app = path.join(outer, "app");
  const data = path.join(outer, "data");
  const logs = path.join(outer, "logs");
  await mkdir(app);
  await mkdir(data, { mode: 0o700 });
  const port = await freePortPair();
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  if (patched === source) throw new Error("test server port was not patched");
  // the board's window goes to stand-ins in window/, never to the real Chrome
  const windowDir = path.join(outer, "window");
  await writeFile(path.join(app, "server.py"), stubWindow(patched, windowDir));
  copyBridgeFiles(app);
  for (const name of [...PAGE_FILES, ...extra]) await copyFile(path.join(ROOT, name), path.join(app, name));
  await mkdir(path.join(app, "assets"));
  for (const name of await readdir(path.join(ROOT, "assets")))
    await copyFile(path.join(ROOT, "assets", name), path.join(app, "assets", name));
  await writeFile(path.join(data, "seed.json"), JSON.stringify(seed));
  if (config) await writeFile(path.join(data, "run.config.json"), JSON.stringify(config));
  if (prepare) await prepare({ app, data, logs, outer });

  const origin = `http://127.0.0.1:${port}`;
  const board = { app, data, logs, origin, outer, port, windowDir, child: null } as BoardFixture;
  // the agent key the board made at its first start, and the header that
  // carries it; none before the board has started once
  const key = () => { try { return readFileSync(path.join(data, "agent.key"), "utf8").trim(); } catch { return ""; } };
  const keyed = (): Record<string, string> => (key() ? { Authorization: `Bearer ${key()}` } : {});
  async function launch() {
    const child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(app, "server.py")], {
      cwd: app,
      env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs,
             ...(lock ? { FACILITATOR_TEST_LOCK: "1" } : {}), ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", bytes => { output += bytes; });
    const deadline = Date.now() + 10000;
    for (;;) {
      if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
      try { if ((await fetch(origin + "/state", { headers: keyed() })).ok) break; } catch {}
      if (Date.now() > deadline) throw new Error(`fixture server did not start:\n${output}`);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    board.child = child;
  }
  async function halt() {
    const child = board.child;
    if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  }
  await launch();
  return Object.assign(board, {
    key, keyed,
    // one raw request to the board's own port, as its own page would make it
    call(method: string, route: string, body?: string, headers: Record<string, string> = {}) {
      return new Promise<BoardFixtureResponse>((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, method, path: route,
          headers: { Host: `127.0.0.1:${port}`, Origin: origin, "Sec-Fetch-Site": "same-origin", ...headers } }, res => {
          const chunks: Buffer[] = [];
          res.on("data", chunk => chunks.push(chunk));
          res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8") }));
        });
        req.on("error", reject);
        req.end(body);
      });
    },
    // the reader's own message on a card, sent as the board's page sends it:
    // a send without the page's headers is an agent's. query adds to box=
    async say(box: string, text: string, query = "") {
      const r = await board.call("POST", `/send?box=${encodeURIComponent(box)}${query}`, text);
      return { status: r.status, body: JSON.parse(r.text) };
    },
    // a window's cookie, got the way the window gets it: the board is asked
    // with its key to open its window, and the address it gave the stand-in
    // open is opened as Chrome opens it
    async windowCookie() {
      const asked = await board.call("POST", "/window/open", "", keyed());
      if (asked.status !== 200) throw new Error(`the board opened no window: ${asked.status} ${asked.text}`);
      const app = windowOpens(windowDir).at(-1)!.find(arg => arg.startsWith("--app="))!;
      const where = new URL(app.slice("--app=".length));
      const opened = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, path: where.pathname + where.search,
          headers: { Host: `127.0.0.1:${port}`, "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate",
                     "Sec-Fetch-Dest": "document" } }, resolve);
        req.on("error", reject);
        req.end();
      });
      opened.resume();
      const set = opened.headers["set-cookie"];
      if (opened.statusCode !== 303 || !set) throw new Error(`the window's code set no cookie: ${opened.statusCode}`);
      return set[0].split(";")[0];
    },
    // stop the server, leave the folder as it is, and start the same board again
    async restart(between?: () => unknown) { await halt(); if (between) await between(); await launch(); },
    async stop() { await halt(); await rm(outer, { recursive: true, force: true }); },
  });
}

module.exports = { ROOT, startBoard } satisfies Api;
export type Api = { ROOT: typeof ROOT; startBoard: typeof startBoard };
