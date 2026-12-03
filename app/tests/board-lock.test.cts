// The board's own port answers its own window and agents with its key, and
// nobody else: another account on the Mac, or a sandboxed program allowed to
// connect out, reaches 127.0.0.1 as easily as the person. A call with neither
// the agent key nor the window's cookie is refused with a 401 before any route
// sees it (a page open of / or /m gets the page saying to open the board in
// the Facilitator app), whatever browser headers it makes up; /unread alone
// answers. The key works, and so does a window's cookie, made as the
// Facilitator app's helper makes it (its hash in data/window-keys.json). A
// board page the lock refuses opens itself again once, so the board's own page
// says what to do, rather than drawing the refusal as a reading. The phone's
// door is the bridge gate's and is not asked for either. One locked fixture
// board on a free pair of ports, plus a copy of the command beside it; the
// suite never touches 8877, starts no browser and opens no window. Every card
// and message is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFile, spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const net: typeof import("node:net") = require("node:net");
const { request }: typeof import("node:http") = require("node:http");
const { chmod, copyFile, readFile, readdir, stat, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");
const vm: typeof import("node:vm") = require("node:vm");
const { ROOT, startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const execFileAsync = promisify(execFile);
let board: BoardFixture;

before(async () => {
  // operator_link.py beside the server, as on an install, so the board proves it holds its key
  // and the command sends it
  board = await startBoard({ lock: true, extra: ["operator_link.py"] });
  await copyFile(path.join(ROOT, "facilitator"), path.join(board.app, "facilitator"));
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(board.app, "data_folder.py"));
  await writeFile(path.join(board.data, "run.config.json"), JSON.stringify({ port: board.port, lanes: [] }));
});
after(async () => { if (board) await board.stop(); });

// one request on a port with exactly these headers and no others
function raw(method: string, route: string, { body, headers = {}, port = board.port }: { body?: string; headers?: Record<string, string>; port?: number } = {}): Promise<BoardLockAnswer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path: route,
      headers: { Host: `127.0.0.1:${port}`, ...headers } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(body);
  });
}
const json: <T = any>(r: { text: string }) => T = r => JSON.parse(r.text);
const key = () => ({ Authorization: `Bearer ${board.key()}` });
const cookieName = () => `facilitator_window_${board.port}`;
// what Chrome sends for the window's page opening, and for a script on it
const OPEN = { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" };
const page = () => ({ Origin: board.origin, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors",
                      "Sec-Fetch-Dest": "empty" });
const REFUSAL = "this board answers only its own window and the agents Facilitator's operator starts, "
  + "which carry its key: such an agent runs scripts/onboard.py inspect and puts -K and the "
  + "file it names in front of every curl";

// a window's cookie, got the way the app's window gets it
const windowCookie = () => board.windowCookie();

test("the key files are for this account alone and carry the key for curl", async () => {
  const keyText = await readFile(path.join(board.data, "agent.key"), "utf8");
  assert.match(keyText, /^[A-Za-z0-9_-]{43}\n$/);
  const curl = await readFile(path.join(board.data, "agent.curl"), "utf8");
  assert.equal(curl, `header = "Authorization: Bearer ${keyText.trim()}"\nnoproxy = "*"\nconnect-to = "::127.0.0.1:${board.port}"\n`);
  for (const name of ["agent.key", "agent.curl"])
    assert.equal((await stat(path.join(board.data, name))).mode & 0o777, 0o600, name);
  assert.equal((await stat(board.data)).mode & 0o777, 0o700);
});

test("no key and no cookie is a 401 on every route, and the route never runs", async () => {
  const asked = [["GET", "/state"], ["GET", "/thread?box=1.1"], ["POST", "/send?box=1.1", "from another account"],
    ["POST", "/navsave?lane=pastureland&path=a.md", "overwritten"], ["GET", "/dirs?path=~"],
    ["POST", "/remote/pair/new?name=lab"], ["GET", "/settings"], ["GET", "/sw.js"], ["POST", "/pin?box=1.1&v=1"]];
  for (const [method, route, body] of asked) {
    for (const headers of [{}, { "User-Agent": "curl/8.7.1" }, page(), OPEN] as Record<string, string>[]) {
      const r = await raw(method, route, { body, headers });
      assert.equal(r.status, 401, `${method} ${route} ${JSON.stringify(headers)}: ${r.text}`);
      assert.deepEqual(json(r), { error: REFUSAL });
      assert.equal(r.headers["cache-control"], "no-store");
    }
  }
  // a key that is not the board's, and the key as some other scheme, are no key
  for (const headers of [{ Authorization: "Bearer " + "x".repeat(43) }, { Authorization: `Basic ${board.key()}` },
                         { Cookie: `${cookieName()}=made-up` }] as Record<string, string>[])
    assert.equal((await raw("GET", "/state", { headers })).status, 401, JSON.stringify(headers));
  const thread = json(await raw("GET", "/thread?box=1.1", { headers: key() }));
  assert.equal(JSON.stringify(thread).includes("from another account"), false, "a refused send was stored");
  const pinned = (json(await raw("GET", "/state", { headers: key() })) as { boxes: { id: string; pinnedTs: number }[] }).boxes.find(b => b.id === "1.1");
  assert.equal(pinned?.pinnedTs, 0, "a refused pin was kept");
  const logged = (await Promise.all((await readdir(board.logs)).filter(n => n.startsWith("server-"))
    .map(n => readFile(path.join(board.logs, n), "utf8")))).join("");
  assert.match(logged, /"reason": ?"no key or window cookie"/);
  assert.equal(logged.includes(board.key()), false, "the key was written to the log");
});

test("a page open of / or /m without the cookie gets the page saying to open it in the Facilitator app", async () => {
  for (const route of ["/", "/m", "/?code=abc"]) {
    const r = await raw("GET", route, { headers: OPEN });
    assert.equal(r.status, 401, route);
    assert.match(r.headers["content-type"]!, /^text\/html/);
    assert.match(r.text, /Open the board in the Facilitator app/);
    assert.match(r.text, /On this Mac, the board only opens in the Facilitator app\. Open Facilitator from your Applications folder\./);
    assert.doesNotMatch(r.text, /terminal|facilitator run/i, "the page sends people only to the app");
    assert.doesNotMatch(r.text, /<script>/, "a page opened from this Mac opens itself again");
    assert.doesNotMatch(r.text, /Standing meta card|fixture board/, "the board's own page leaked");
    assert.equal(r.headers["x-frame-options"], "DENY");
  }
  // one another site sent here, as the Spotify sign-in comes back, opens
  // itself once from its own address, which carries a SameSite=Strict cookie
  const back = await raw("GET", "/?code=abc", { headers: { ...OPEN, "Sec-Fetch-Site": "cross-site" } });
  assert.equal(back.status, 401);
  assert.match(back.text, /<script>location\.replace\(location\.href\)<\/script>/);
});

test("the agent key opens every route, and what it sends is an agent's", async () => {
  const st = await raw("GET", "/state", { headers: key() });
  assert.equal(st.status, 200);
  assert.equal(json(st).title, "fixture board");
  const sent = await raw("POST", "/send?box=1.1", { body: "sent with the key", headers: key() });
  assert.equal(sent.status, 200, sent.text);
  const keyedPage = await raw("POST", "/send?box=1.1", { body: "the key with page headers", headers: { ...key(), ...page() } });
  assert.equal(keyedPage.status, 200, keyedPage.text);
  const box = json<{ boxes: { id: string; pendingBy: ("agent" | null)[] }[] }>(await raw("GET", "/state", { headers: key() })).boxes.find(b => b.id === "1.1")!;
  assert.deepEqual(box.pendingBy.slice(-2), ["agent", "agent"]);
  assert.equal((await raw("GET", "/fresh?project=pastureland", { headers: key() })).status, 200);
  // and the agent-only routes still refuse the window
  const cookie = await windowCookie();
  assert.equal((await raw("GET", "/fresh?project=pastureland", { headers: { Cookie: cookie, ...page() } })).status, 403);
});

test("the window's cookie opens the board, and what the window sends is the person's", async () => {
  const cookie = await windowCookie();
  const opened = await raw("GET", "/", { headers: { ...OPEN, Cookie: cookie } });
  assert.equal(opened.status, 200);
  assert.match(opened.text, /<link rel="manifest"/);
  const phoneView = await raw("GET", "/m", { headers: { ...OPEN, "Sec-Fetch-Dest": "iframe", "Sec-Fetch-Site": "same-origin",
                                                       Cookie: cookie } });
  assert.deepEqual([phoneView.status, phoneView.headers["x-frame-options"]], [200, "SAMEORIGIN"],
                   "the Mac board's phone view cannot frame the phone page");
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: cookie } })).status, 200);
  // a cookie another program on 127.0.0.1 left beside it does not hide it
  const crowded = `odd="{[not, a cookie]}"; other=1; ${cookie}`;
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: crowded } })).status, 200);
  const said = await raw("POST", "/send?box=1.1", { body: "typed in the window", headers: { ...page(), Cookie: cookie } });
  assert.equal(said.status, 200, said.text);
  const box = json<{ boxes: { id: string; pendingBy: ("agent" | null)[] }[] }>(await raw("GET", "/state", { headers: key() })).boxes.find(b => b.id === "1.1")!;
  assert.equal(box.pendingBy.at(-1), null, "the window's message was not stored as the person's");
});

// a page's own reading code, cut from its file between start and end and run
// in a vm against this board, with read set up by tail. Its asks carry the
// window cookie cookie() gives, if any; its opens and its tab's marks are kept
function pageCode(source: string, start: string, end: string, tail: string, cookie: () => string) {
  const block = source.slice(source.indexOf(start), source.indexOf(end));
  assert.ok(source.includes(start) && source.includes(end) && block.length > 200, `${start} was not found`);
  const opened: string[] = [], marks = new Map<string, string>();
  const ctx = vm.createContext({
    MessageChannel,
    reportProblem() {},
    sessionStorage: { getItem: k => (marks.has(k) ? marks.get(k) : null), setItem: (k, v) => marks.set(k, String(v)),
                      removeItem: k => marks.delete(k) },
    location: { reload: () => opened.push("reload"), replace: to => opened.push(to) },
    // the Mac page's cover over a move into the app (appMoveView), not up: it holds the page's
    // own opening only while it asks the port itself (app-move-view-unit.test.cts)
    appMoves: { asksPort: () => false },
    async fetch(route) {
      const r = await raw("GET", route, { headers: { ...page(), ...(cookie() ? { Cookie: cookie() } : {}) } });
      return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => JSON.parse(r.text) };
    },
  } as BoardLockPageSandbox);
  vm.runInContext(block + "\n" + tail, ctx);
  return { read: () => ctx.read(), opened, marks };
}

test("a window the lock refuses opens itself again once, and the refusal is never drawn as a reading", async () => {
  let cookie = "";
  const index = await readFile(path.join(ROOT, "index.html"), "utf8");
  const board = pageCode(index, "// ---- the board's reading, lean", "// ---- the board's reading ends",
                         "globalThis.read = () => readState();", () => cookie);
  // refused: thrown rather than handed on, and the page opens itself again
  // once; a second refusal before any good reading opens nothing
  await assert.rejects(board.read(), /the board's lock refused this window/);
  await assert.rejects(board.read(), /the board's lock refused this window/);
  assert.deepEqual(board.opened, ["reload"]);
  // a window with its cookie reads the board and lets the mark go, and never
  // opens itself again while its cookie is good
  cookie = await windowCookie();
  assert.equal((await board.read()).title, "fixture board");
  assert.equal((await board.read()).title, "fixture board");
  assert.equal(board.marks.size, 0, "a good reading kept the mark");
  assert.deepEqual(board.opened, ["reload"]);
  // so a later refusal opens it again, once
  cookie = "";
  await assert.rejects(board.read(), /the board's lock refused this window/);
  await assert.rejects(board.read(), /the board's lock refused this window/);
  assert.deepEqual(board.opened, ["reload", "reload"]);

  // the /page view goes to / rather than opening itself again, since an open
  // of /page gets the bare refusal and an open of / the board's own page
  const view = await readFile(path.join(ROOT, "page.html"), "utf8");
  assert.match(view, /state = await lockChecked\(await fetch\("\/state"\)\);/);
  const pageView = pageCode(view, "const LOCK_RELOAD_MARK", "let pollFails = 0;",
                            'globalThis.read = async () => lockChecked(await fetch("/state"));', () => cookie);
  await assert.rejects(pageView.read(), /the board's lock refused this window/);
  await assert.rejects(pageView.read(), /the board's lock refused this window/);
  assert.deepEqual(pageView.opened, ["/"]);
  const openedPage = await raw("GET", "/page", { headers: OPEN });
  assert.deepEqual([openedPage.status, json(openedPage)], [401, { error: REFUSAL }]);
  cookie = await windowCookie();
  assert.equal((await pageView.read()).title, "fixture board");
  assert.equal(pageView.marks.size, 0, "a good reading kept the mark");
  assert.deepEqual(pageView.opened, ["/"]);
});

test("/unread answers without the key, and reads only", async () => {
  const r = await raw("GET", "/unread?project=pastureland");
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(json(r)).sort(), ["claimed", "queued"]);
  assert.equal((await raw("POST", "/unread?project=pastureland")).status, 401);
});

test("the phone's door is the gate's: it asks for the phone's sign-in, not the key", async () => {
  const phone = await raw("GET", "/state", { port: board.port + 1 });
  assert.equal(phone.status, 401);
  assert.deepEqual(json(phone), { error: "sign in required" });
  const forwarded = await raw("GET", "/state", { headers: { ...key(), "X-Forwarded-For": "100.64.0.9" } });
  assert.deepEqual([forwarded.status, json(forwarded)], [401, { error: "sign in required" }]);
});

test("a restart makes a new key, refuses the old one and lets go of the window's pass; a pass made after the start opens it", async () => {
  const before = board.key();
  const cookie = await windowCookie();
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: cookie } })).status, 200);
  await board.restart(async () => {
    await chmod(path.join(board.data, "agent.key"), 0o644);
    await writeFile(path.join(board.data, "agent.curl"), "edited\n");
  });
  const after = board.key();
  assert.match(after, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(after, before);
  assert.equal((await raw("GET", "/state", { headers: { Authorization: `Bearer ${before}` } })).status, 401);
  assert.equal((await raw("GET", "/state", { headers: key() })).status, 200);
  for (const name of ["agent.key", "agent.curl"])
    assert.equal((await stat(path.join(board.data, name))).mode & 0o777, 0o600, name);
  assert.equal(await readFile(path.join(board.data, "agent.curl"), "utf8"),
               `header = "Authorization: Bearer ${after}"\nnoproxy = "*"\nconnect-to = "::127.0.0.1:${board.port}"\n`);
  // the window's pass of the run before is let go, and so is its hash in the file
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: cookie } })).status, 401);
  assert.equal((await raw("GET", "/", { headers: { ...OPEN, Cookie: cookie } })).status, 401);
  const kept = path.join(board.data, "window-keys.json");
  assert.deepEqual(JSON.parse(await readFile(kept, "utf8")), { keys: [] });
  assert.equal((await stat(kept)).mode & 0o777, 0o600);
  // a pass made after the start is let in, as the app's guard makes one at every ready
  const fresh = await windowCookie();
  assert.notEqual(fresh, cookie);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: fresh } })).status, 200);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: cookie } })).status, 401);
});

test("a start empties the window's pass file whole, for this account alone, whatever was in it", async () => {
  await windowCookie();
  const kept = path.join(board.data, "window-keys.json");
  assert.equal(JSON.parse(await readFile(kept, "utf8")).keys.length >= 1, true);
  await board.restart(async () => { await chmod(kept, 0o644); });
  assert.deepEqual(JSON.parse(await readFile(kept, "utf8")), { keys: [] });
  assert.equal((await stat(kept)).mode & 0o777, 0o600);
  assert.equal((await readdir(board.data)).includes("window-keys.json.tmp"), false, "the start left its scratch file");
});

test("a start waits a moment for another writer of the pass file, then empties it anyway", async () => {
  const kept = path.join(board.data, "window-keys.json");
  await windowCookie();
  assert.equal(JSON.parse(await readFile(kept, "utf8")).keys.length >= 1, true);
  // a program holding the exclusive lock on the data folder, as the command does while it writes the file
  const holder = spawn("python3", ["-c", [
    "import fcntl, os, sys, time",
    "fd = os.open(sys.argv[1], os.O_RDONLY)",
    "fcntl.flock(fd, fcntl.LOCK_EX)",
    "print('held', flush=True)",
    "time.sleep(30)",
  ].join("\n"), board.data], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    await once(holder.stdout, "data");
    await board.restart();
    assert.deepEqual(JSON.parse(await readFile(kept, "utf8")), { keys: [] });
  } finally { holder.kill("SIGKILL"); }
});

// the command, beside the board as on an install: what it asks the board
// carries the key
function cli(code: string) {
  const where = path.join(board.app, "facilitator");
  return execFileAsync("python3", ["-c", [
    "import importlib.machinery, importlib.util, json",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(where)})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
    code,
  ].join("\n")], { cwd: board.app, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") },
                   timeout: 60000 });
}

test("an agent's curl reaches this board's own port whatever port it names, and no other program", async () => {
  // a program of the machine's that listens on another port and counts who connects to it
  let connections = 0;
  const other = net.createServer(socket => { connections += 1; socket.destroy(); });
  other.listen(0, "127.0.0.1");
  await once(other, "listening");
  const elsewhere = (other.address() as import("node:net").AddressInfo).port;
  try {
    const file = path.join(board.data, "agent.curl");
    const call = async (port: number) => {
      const { stdout } = await execFileAsync("curl", ["-sS", "-K", file, "-w", "\n%{http_code}", `http://127.0.0.1:${port}/state`],
        { timeout: 30000 });
      const at = stdout.lastIndexOf("\n");
      return { status: Number(stdout.slice(at + 1)), body: stdout.slice(0, at) };
    };
    // the port the board is on: the key opens it, as before
    const own = await call(board.port);
    assert.equal(own.status, 200);
    assert.equal(JSON.parse(own.body).title, "fixture board");
    // another port named: the call still goes to the board, whose refusal of a host
    // that is not its own answers, and the other program on that port is never reached
    const stale = await call(elsewhere);
    assert.equal(stale.status, 403);
    assert.equal(JSON.parse(stale.body).error, "request from another site refused");
    assert.equal(connections, 0);
  } finally {
    other.close();
  }
});

test("the command's calls carry the key", async () => {
  const { stdout } = await cli([
    `st = cli.board_state(${board.port})`,
    "print(json.dumps({'title': st and st['title'], 'servers': cli.board_call('GET', '/remote/servers')[0]}))",
  ].join("\n"));
  assert.deepEqual(JSON.parse(stdout.trim()), { title: "fixture board", servers: 200 });
  const magic = await execFileAsync("python3", [path.join(board.app, "facilitator"), "magic", "0", "text", "from the command"],
    { env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") }, timeout: 60000 });
  assert.equal(JSON.parse(magic.stdout.trim()).ok, true);
  const body = json(await raw("GET", "/magic/body?box=0", { headers: key() }));
  assert.equal(body.text, "from the command");
  const status = await execFileAsync("python3", [path.join(board.app, "facilitator"), "status"],
    { env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") }, timeout: 60000 });
  assert.match(status.stdout, /^server up, \d+ boxes, \d+ queued/);
});
