// The Facilitator app's way through the board's lock. The app's board guard has
// the board's own command make a window cookie's value, a pass
// (new_window_pass), which adds its hash to data/window-keys.json and goes to
// the app on the guard's pipe alone; the app sets it as the window's cookie.
// The board reads that file again when a window cookie it does not hold
// arrives, at most once per miss window, so a pass made after the board
// started opens it. A made-up cookie does not. Both writers of the file keep
// its format and mode and never write over each other's entries, a relaunch
// after a pass makes no launch code, and no route answers with a pass or makes
// one. One locked fixture board on a free pair of ports, plus a copy of the
// command beside it; the suite never touches 8877, starts no browser and opens
// no window (the board's open and osascript are stand-ins). Every card and
// message is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { createHash, randomBytes }: typeof import("node:crypto") = require("node:crypto");
const { request }: typeof import("node:http") = require("node:http");
const { copyFile, readFile, readdir, rm, stat, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");
const { ROOT, startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");
const { windowSends }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const execFileAsync = promisify(execFile);
const WINDOW = 3;   // seconds of the miss window in this copy, long enough to show a pass waiting inside it
let board: BoardFixture;
let reads: string;  // a line per read of window-keys.json by the board, written by the copy
let windowPatched = false;

before(async () => {
  board = await startBoard({ lock: true, prepare: async ({ app, outer }) => {
    const file = path.join(app, "server.py");
    const source = await readFile(file, "utf8");
    reads = path.join(outer, "window-key-reads");
    let patched = source.replace("WINDOW_KEYS_REREAD = 1.0", `WINDOW_KEYS_REREAD = ${WINDOW}.0`);
    windowPatched = patched !== source;
    const head = "def _read_window_keys() -> list:\n";
    assert.ok(patched.includes(head), "the board's reading of window-keys.json moved");
    patched = patched.replace(head, head + `    open(${JSON.stringify(reads)}, "a").write("read\\n")\n`);
    await writeFile(file, patched);
  } });
  await copyFile(path.join(ROOT, "facilitator"), path.join(board.app, "facilitator"));
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(board.app, "data_folder.py"));
  await writeFile(path.join(board.data, "run.config.json"), JSON.stringify({ port: board.port, lanes: [] }));
});
after(async () => { if (board) await board.stop(); });

// one request on the board's port with exactly these headers and no others
function raw(method: string, route: string, { body, headers = {} }: { body?: string; headers?: Record<string, string> } = {}): Promise<BoardLockAnswer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: board.port, method, path: route,
      headers: { Host: `127.0.0.1:${board.port}`, ...headers } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(body);
  });
}
const key = () => ({ Authorization: `Bearer ${board.key()}` });
const cookieName = (port = board.port) => `facilitator_window_${port}`;
const cookie = (value: string, port = board.port) => ({ Cookie: `${cookieName(port)}=${value}` });
// what the app's window sends for its page opening, and for a script on it
const OPEN = { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" };
const page = () => ({ Origin: board.origin, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors",
                      "Sec-Fetch-Dest": "empty" });
const digest = (value: string) => createHash("sha256").update(value, "latin1").digest("hex");
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const readCount = async () => { try { return (await readFile(reads, "utf8")).split("\n").filter(Boolean).length; } catch { return 0; } };
const keysFile = () => path.join(board.data, "window-keys.json");
const keptHashes = async () => (JSON.parse(await readFile(keysFile(), "utf8")) as { keys: { hash: string }[] }).keys.map(k => k.hash);

// the board's own command beside it, loaded as the board guard loads it, with
// the given lines run after it; the last line it prints, read back as JSON
async function command(lines: string[]) {
  const where = path.join(board.app, "facilitator");
  const { stdout } = await execFileAsync("python3", ["-c", [
    "import importlib.machinery, importlib.util, json",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(where)})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
    ...lines,
  ].join("\n")], { cwd: board.app, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") },
                   timeout: 60000 });
  return JSON.parse(stdout.trim().split("\n").at(-1)!);
}
// a pass, made as the app's guard has the command make it, letting go the one drop names
const makePass = async (drop?: string): Promise<string> =>
  command([`print(json.dumps(cli.new_window_pass(${drop ? JSON.stringify(drop) : "None"})))`]);

// the file as both writers write it: {"keys": [{"hash", "made"}, ...]}, indent 1, a final newline
const FILE_SHAPE = /^\{\n "keys": \[\n(?: {2}\{\n {3}"hash": "[0-9a-f]{64}",\n {3}"made": \d+\n {2}\},\n)* {2}\{\n {3}"hash": "[0-9a-f]{64}",\n {3}"made": \d+\n {2}\}\n \]\n\}\n$/;

test("a pass made after the board started opens it, and a made-up cookie or a pass under another port's name does not", async () => {
  await assert.rejects(stat(keysFile()), "the board kept a window cookie before any window was let in");
  const pass = await makePass();
  assert.match(pass, /^[A-Za-z0-9_-]{43}$/);
  const opened = await raw("GET", "/", { headers: { ...OPEN, ...cookie(pass) } });
  assert.equal(opened.status, 200, "the app's pass did not open the board");
  assert.match(opened.text, /id="npversion"/);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(pass) } })).status, 200);
  const said = await raw("POST", "/send?box=1.1", { body: "typed in the app's window", headers: { ...page(), ...cookie(pass) } });
  assert.equal(said.status, 200, said.text);
  const box = (JSON.parse((await raw("GET", "/state", { headers: key() })).text) as { boxes: { id: string; pendingBy: ("agent" | null)[] }[] })
    .boxes.find(b => b.id === "1.1")!;
  assert.equal(box.pendingBy.at(-1), null, "what the app's window sent was not stored as the person's");
  // the pass alone opens no window and sends no tab on
  for (const route of ["/window/open", "/window/relaunch", "/window/launch"])
    assert.equal((await raw("POST", route, { headers: { ...page(), ...cookie(pass) } })).status, 401, route);
  // past the miss window, so the board may read the file for each of these
  await sleep(WINDOW * 1000 + 300);
  const madeUp = randomBytes(32).toString("base64url");
  const refused = await raw("GET", "/", { headers: { ...OPEN, ...cookie(madeUp) } });
  assert.equal(refused.status, 401);
  assert.match(refused.text, /Open the board with facilitator run/);
  assert.equal(refused.headers["set-cookie"], undefined);
  await sleep(WINDOW * 1000 + 300);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(madeUp) } })).status, 401);
  await sleep(WINDOW * 1000 + 300);
  // a cookie's name carries its board's port: the same value under another port's name is no window cookie here
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(pass, board.port + 2) } })).status, 401);
});

test("the file is read again at most once per miss window, never without a window cookie or with a held one", async () => {
  await sleep(WINDOW * 1000 + 300);
  const held = await makePass();
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(held) } })).status, 200);
  await sleep(WINDOW * 1000 + 300);
  const before = await readCount();
  // a held cookie and no window cookie at all read nothing
  for (let i = 0; i < 5; i++) {
    assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(held) } })).status, 200);
    assert.equal((await raw("GET", "/state", { headers: page() })).status, 401);
  }
  assert.equal(await readCount(), before, "the board read the file for a cookie it holds, or for none");
  // ten made-up cookies in a row: one read
  const missed = Date.now();
  for (let i = 0; i < 10; i++)
    assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(randomBytes(32).toString("base64url")) } })).status, 401);
  assert.equal(await readCount(), before + 1, "ten misses inside one window read the file other than once");
  // a pass made inside that window waits for it to pass
  const late = await makePass();
  assert.ok(Date.now() - missed < WINDOW * 1000 - 500, "making a pass took most of the miss window");
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(late) } })).status, 401);
  assert.equal(await readCount(), before + 1);
  await sleep(Math.max(0, missed + WINDOW * 1000 + 300 - Date.now()));
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(late) } })).status, 200);
  assert.equal(await readCount(), before + 2);
  assert.ok(windowPatched, "server.py names no WINDOW_KEYS_REREAD = 1.0 to shorten");
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  assert.match(source, /^WINDOW_KEYS_REREAD = 1\.0 /m, "the miss window is one second on a real board");
});

test("whoever writes the file, its format and mode stay; a pass lets go the oldest past 16 and the cookie it replaces", async () => {
  const chrome = (await board.windowCookie()).split("=")[1]!;
  const chromeHash = digest(chrome);
  assert.match(await readFile(keysFile(), "utf8"), FILE_SHAPE, "the board's own write changed the file's shape");
  const pass = await makePass();
  const text = await readFile(keysFile(), "utf8");
  assert.match(text, FILE_SHAPE, "the command's write is not the board's shape");
  assert.equal(text.includes(pass), false, "the pass itself was kept");
  assert.equal((await stat(keysFile())).mode & 0o777, 0o600);
  assert.equal((await stat(board.data)).mode & 0o777, 0o700);
  const kept = await keptHashes();
  assert.ok(kept.includes(chromeHash), "the command's write lost the window the board let in");
  assert.equal(kept.at(-1), digest(pass));
  // the board's next write, a launch code spent, keeps the pass the command added
  const second = (await board.windowCookie()).split("=")[1]!;
  assert.ok((await keptHashes()).includes(digest(pass)), "the board's write lost the app's pass");
  await sleep(WINDOW * 1000 + 300);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(pass) } })).status, 200);
  // a pass that names the app's old cookie lets it go
  const next = await makePass(digest(pass));
  const now = await keptHashes();
  assert.equal(now.includes(digest(pass)), false, "the cookie the pass replaces was kept");
  assert.equal(now.at(-1), digest(next));
  // sixteen more: the file keeps the newest sixteen, oldest first
  const made: string[] = [];
  for (let i = 0; i < 16; i++) made.push(await makePass());
  const full = await keptHashes();
  assert.deepEqual(full, made.map(digest));
  for (const gone of [chromeHash, digest(second), digest(next)]) assert.equal(full.includes(gone), false);
  assert.match(await readFile(keysFile(), "utf8"), FILE_SHAPE);
  assert.equal((await stat(keysFile())).mode & 0o777, 0o600);
  // a hash the file no longer holds is refused from the board's next read of it
  await sleep(WINDOW * 1000 + 300);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: `${cookieName()}=${randomBytes(32).toString("base64url")}` } })).status, 401);
  assert.equal((await raw("GET", "/state", { headers: { ...page(), Cookie: `${cookieName()}=${chrome}` } })).status, 401,
               "a window cookie let go of still opened the board after it read the file");
  assert.equal((await raw("GET", "/state", { headers: { ...page(), ...cookie(made.at(-1)!) } })).status, 200);
  const sources = await Promise.all(["server.py", "facilitator"].map(name => readFile(path.join(ROOT, name), "utf8")));
  for (const source of sources) assert.match(source, /^WINDOW_KEYS_KEPT = 16 /m);
});

test("a relaunch after the app's pass makes no launch code, even on a board that started with none kept", async () => {
  await board.restart(async () => { await rm(keysFile(), { force: true }); });
  await makePass();
  const before = windowSends(board.windowDir).length;
  const r = await raw("POST", "/window/relaunch", { headers: key(), body: JSON.stringify({ tabs: [[9, 1, `${board.origin}/`]] }) });
  assert.equal(r.status, 200, r.text);
  const sends = windowSends(board.windowDir).slice(before);
  assert.equal(sends.length, 1);
  assert.equal(sends[0]![3], `${board.origin}/`, "a tab was sent a launch code after the app's pass was kept");
});

test("no route answers with a pass or makes one: the command makes it, for the board guard alone", async () => {
  const pass = await makePass();
  await sleep(WINDOW * 1000 + 300);
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const routes = [...source.matchAll(/Route\("(\/[^"{]*)", [^\n]*methods=\[[^\]]*"GET"/g)].map(m => m[1]!)
    .filter(route => !["/wait", "/events"].includes(route));
  assert.ok(routes.length > 40, `only ${routes.length} routes were read`);
  for (const route of routes) {
    for (const headers of [key(), { ...page(), ...cookie(pass) }]) {
      const r = await Promise.race([raw("GET", route, { headers }),
                                    new Promise<{ text: string }>(resolve => setTimeout(() => resolve({ text: "" }), 3000))]);
      assert.equal(r.text.includes(pass), false, `GET ${route} answered with the pass`);
    }
  }
  const logged = (await Promise.all((await readdir(board.logs)).map(n => readFile(path.join(board.logs, n), "utf8")))).join("");
  assert.equal(logged.includes(pass), false, "the pass was written to the board's log");
  // the board's routes are the three it had, and it makes a window cookie only where a launch code is spent
  assert.match(source, /^WINDOW_ROUTES = frozenset\(\{"\/window\/open", "\/window\/relaunch", "\/window\/launch"\}\)$/m);
  assert.equal([...source.matchAll(/_new_window_key\b/g)].length, 2, "a window cookie is made somewhere new");
  // the command defines the pass and never calls it; the guard calls it in one place
  const cli = await readFile(path.join(ROOT, "facilitator"), "utf8");
  assert.equal([...cli.matchAll(/new_window_pass\(/g)].length, 1, "the command makes a pass itself");
  assert.match(cli, /^def new_window_pass\(drop=None\):$/m);
  const guard = await readFile(path.join(ROOT, "..", "desktop", "shared", "board_guard.py"), "utf8");
  assert.equal([...guard.matchAll(/"new_window_pass"/g)].length, 1, "the guard asks for a pass in other than one place");
  assert.equal([...guard.matchAll(/new_window_pass\(/g)].length, 0, "the guard calls the command's pass by name");
});
