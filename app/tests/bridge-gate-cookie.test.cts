// The sign-in cookie is SameSite=Lax, a signed-in page open sends it again, a
// turned-away request writes one rate-limited log line, and cross-site writes
// are still refused with the Lax cookie present, and so is a cross-site GET of
// any route but the page opens; wrong passwords lock out only the phone
// address that sent them. A copied server on spare ports
// with its own state folder, log folder and a password made for this run.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test, before, after }: typeof import("node:test") = require("node:test");
const { spawn, execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, "../data/.venv/bin/python3");
const PASS = "Tp" + crypto.randomBytes(8).toString("hex") + "9!";
const NAME = "__Host-facilitator_session";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
// the copy's home folder, by name: what the folder picker's /machines names
const STUB = "stub-folder-for-test";
const CROSS = { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "User-Agent": PHONE };
let fixture: BridgeGateCookieFixture;

function request(port: number, route: string, method = "GET", body: string | null = null, headers: Record<string, string> = {}): Promise<BridgeGateCookieAnswer> {
  return new Promise((resolve, reject) => {
    const bytes = body == null ? null : Buffer.from(body);
    const req = http.request({ hostname: "127.0.0.1", port, path: route, method,
      headers: { ...(bytes ? { "content-length": bytes.length } : {}), ...headers } }, res => {
      const parts: Buffer[] = [];
      res.on("data", part => parts.push(part));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers,
        cookies: res.headers["set-cookie"] || [], text: Buffer.concat(parts).toString() }));
    });
    req.on("error", reject);
    req.end(bytes);
  });
}

const refusals = () => {
  const folder = path.join(fixture.outer, "logs");
  const file = fs.readdirSync(folder).find(name => name.startsWith("server-"))!;
  const text = fs.readFileSync(path.join(folder, file), "utf8");
  return { text, lines: text.split("\n").filter(Boolean).map(line => JSON.parse(line))
    .filter(line => line.kind === "signinrefused") };
};
// the board's files are in data/, beside the copy's app/
const sessions = () => JSON.parse(fs.readFileSync(path.join(fixture.outer, "data", "bridge-auth.json"), "utf8")).sessions.length;
const board = () => fs.readFileSync(path.join(fixture.outer, "data", "state.json"), "utf8");
const write = (route: string, body?: string) => request(fixture.bridge, route, "POST", body, { ...fixture.cookie, Origin: fixture.origin });
const read = (route: string, extra?: Record<string, string>, method = "GET") => request(fixture.bridge, route, method, null, { ...fixture.cookie, ...extra });
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));

before(async () => {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-gate-cookie-"));
  const app = path.join(outer, "app");
  fs.mkdirSync(app);
  const source = fs.readFileSync(path.join(ROOT, "server.py"), "utf8");
  const ported = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(ported, source, "test server port was not patched");
  // these cases are about the gate, not the typing hold (typing-hold.test.cjs),
  // so a message sent here is free to go out at once
  const patched = ported.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, ported, "test server typing hold was not patched");
  fs.writeFileSync(path.join(app, "server.py"), patched);
  copyBridgeFiles(app);
  for (const name of ["index.html", "m.html", "m-sw.js", "m-manifest.json", "card-markdown.js", "card-tokens.css",
    "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js", "home-widgets.js", "home-widgets.css",
    "tokens.py", "seed.example.json", "page.html", "manifest.json", "sw.js"])
    fs.copyFileSync(path.join(ROOT, name), path.join(app, name));
  fs.cpSync(path.join(ROOT, "assets"), path.join(app, "assets"), { recursive: true });
  execFileSync(PYTHON, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
  const port = await freePortPair();
  const home = path.join(outer, STUB);
  fs.mkdirSync(home);
  const env = { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, "logs"),
    HOME: home };
  const child = spawn(PYTHON, [path.join(app, "server.py")], { cwd: app, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", data => { output += data; });
  fixture = { outer, app, port, bridge: port + 1, child, origin: `http://127.0.0.1:${port + 1}`, home: fs.realpathSync(home) } as BridgeGateCookieFixture;
  for (let i = 0; ; i++) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
    try { if ((await request(port + 1, "/auth/check")).status === 200) break; } catch {}
    if (i > 300) throw new Error(`fixture server did not start:\n${output}`);
    await pause(50);
  }
  const login = await request(fixture.bridge, "/auth/login", "POST", JSON.stringify({ password: PASS }),
    { Origin: fixture.origin });
  assert.equal(login.status, 200, login.text);
  fixture.login = login;
  fixture.value = login.cookies[0].split(";")[0].slice(NAME.length + 1);
  fixture.cookie = { Cookie: `${NAME}=${fixture.value}` };
});

after(async () => {
  if (!fixture) return;
  if (fixture.child.exitCode === null) { fixture.child.kill("SIGTERM"); await once(fixture.child, "exit"); }
  fs.rmSync(fixture.outer, { recursive: true, force: true });
});

// first, before the later tests turn a /m open away inside the same five seconds
test("a turned-away request writes one line, with the facts and no secrets", async () => {
  const before = refusals().lines.length;
  const headers = { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "User-Agent": PHONE };
  assert.equal((await request(fixture.bridge, "/m", "GET", null, headers)).status, 200);
  const unknown = `${NAME}=${"1".repeat(64)}`;
  assert.equal((await request(fixture.bridge, "/state?secret=1", "GET", null,
    { Cookie: `theme=dark; ${unknown}`, "Sec-Fetch-Site": "cross-site", "User-Agent": DESKTOP })).status, 401);
  assert.equal((await request(fixture.bridge, "/uploads/IMG_private.png", "GET", null, {})).status, 401);
  assert.equal((await request(fixture.bridge, "/m/state", "GET", null, fixture.cookie)).status, 200);
  assert.equal((await request(fixture.bridge, "/m", "GET", null, { ...fixture.cookie, "Sec-Fetch-Site": "cross-site" })).status, 200);
  const { lines, text } = refusals();
  const fresh = lines.slice(before);
  assert.equal(fresh.length, 3, "one line per turned-away request, none for signed-in ones");
  const [noCookie, wrongCookie, file] = fresh;
  assert.deepEqual({ ...noCookie, ts: 0 }, { ts: 0, level: "info", kind: "signinrefused", method: "GET", route: "/m",
    cookie_header: false, cookies: 0, session_cookie: false, session_known: false,
    sec_fetch_site: "none", sec_fetch_mode: "navigate", sec_fetch_dest: "document", client: "phone" });
  assert.deepEqual({ ...wrongCookie, ts: 0 }, { ts: 0, level: "info", kind: "signinrefused", method: "GET", route: "/state",
    cookie_header: true, cookies: 2, session_cookie: true, session_known: false,
    sec_fetch_site: "cross-site", sec_fetch_mode: "absent", sec_fetch_dest: "absent", client: "chrome" });
  assert.equal(file.route, "/uploads/*");
  assert.equal(file.cookie_header, false);
  assert.equal(file.client, "other");
  for (const secret of [fixture.value, PASS, "1".repeat(64), "IMG_private", "secret=1", "iPhone", "Macintosh", "Mozilla", "theme"])
    assert.equal(text.includes(secret), false, `the log holds ${secret.slice(0, 6)}`);
});

test("sign-in and sign-out set the cookie SameSite=Lax, keeping the other attributes", async () => {
  assert.equal(fixture.login.cookies.length, 1);
  assert.equal(fixture.login.cookies[0],
    `${NAME}=${fixture.value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=315360000`);
  const other = await request(fixture.bridge, "/auth/login", "POST", JSON.stringify({ password: PASS }),
    { Origin: fixture.origin });
  const second = other.cookies[0].split(";")[0];
  const out = await request(fixture.bridge, "/auth/logout", "POST", null, { Origin: fixture.origin, Cookie: second });
  assert.equal(out.status, 200);
  assert.deepEqual(out.cookies, [`${NAME}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`]);
  assert.equal(sessions(), 1, "the extra session was not removed by its own sign-out");
});

test("a signed-in /m open sends the same session again as Lax; polls and other routes do not", async () => {
  const before = sessions();
  for (let n = 0; n < 2; n++) {
    const open = await request(fixture.bridge, "/m?box=x", "GET", null, fixture.cookie);
    assert.equal(open.status, 200);
    assert.deepEqual(open.cookies,
      [`${NAME}=${fixture.value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=315360000`], `open ${n}`);
  }
  for (const route of ["/m/state", "/state", "/m-sw.js", "/auth/check", "/push/key"]) {
    const answer = await request(fixture.bridge, route, "GET", null, fixture.cookie);
    assert.deepEqual(answer.cookies, [], `${route} sent a cookie`);
  }
  assert.equal(sessions(), before, "a page open made or removed a session");
  assert.equal(sessions(), 1);
  assert.equal((await request(fixture.bridge, "/state", "GET", null, fixture.cookie)).status, 200,
    "the same value stopped working");
  const turnedAway = await request(fixture.bridge, "/m", "GET", null, { Cookie: `${NAME}=${"0".repeat(64)}` });
  assert.deepEqual(turnedAway.cookies, [], "a page open without a session was given a cookie");
  assert.deepEqual((await request(fixture.bridge, "/m")).cookies, []);
});

test("a signed-in /m the phone already holds, answered 304, sends the same session again as a whole page does", async () => {
  const before = sessions();
  const whole = await request(fixture.bridge, "/m", "GET", null, fixture.cookie);
  assert.equal(whole.status, 200);
  assert.ok(whole.headers.etag, "the page carries no mark for the phone to hold it by");
  const lax = `${NAME}=${fixture.value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=315360000`;
  assert.deepEqual(whole.cookies, [lax]);
  for (const route of ["/m", "/m?box=x"]) {
    const held = await request(fixture.bridge, route, "GET", null, { ...fixture.cookie, "If-None-Match": whole.headers.etag as string });
    assert.equal(held.status, 304, route);
    assert.equal(held.text, "", route);
    assert.deepEqual(held.cookies, [lax], `${route}: a page open answered 304 did not send the session again`);
  }
  // the renewal is for the page open only: a 304 of anything else does not carry one, and a turned-away open is given none
  const worker = await request(fixture.bridge, "/m-sw.js", "GET", null, { ...fixture.cookie, "If-None-Match": (await request(fixture.bridge, "/m-sw.js", "GET", null, fixture.cookie)).headers.etag as string });
  assert.equal(worker.status, 304);
  assert.deepEqual(worker.cookies, [], "the worker's 304 sent a cookie");
  const turnedAway = await request(fixture.bridge, "/m", "GET", null,
    { Cookie: `${NAME}=${"0".repeat(64)}`, "If-None-Match": whole.headers.etag as string });
  assert.equal(turnedAway.status, 200, "a phone with no session was told its page was current");
  assert.deepEqual(turnedAway.cookies, []);
  assert.equal(sessions(), before, "a page open made or removed a session");
});

test("a cross-origin write is refused with the Lax cookie present, and changes nothing", async () => {
  const boxes = async () => JSON.parse((await request(fixture.bridge, "/state", "GET", null, fixture.cookie)).text).boxes.length;
  const start = await boxes();
  const foreign: Record<string, string>[] = [
    { Origin: "https://other.example" },
    { Origin: "https://other.example", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors" },
    { Origin: `http://127.0.0.1:${fixture.port}` },
    { Origin: "null" },
    {},
  ];
  for (const extra of foreign) {
    for (const route of ["/create", "/send?box=x", "/delete?box=x", "/close?box=x", "/auth/logout"]) {
      const answer = await request(fixture.bridge, route, "POST", "fixture", { ...fixture.cookie, ...extra });
      assert.equal(answer.status, 403, `${route} ${JSON.stringify(extra)}`);
      assert.match(answer.text, /origin refused/);
    }
  }
  assert.equal(await boxes(), start, "a refused write still changed the board");
  assert.equal((await request(fixture.bridge, "/state", "GET", null, fixture.cookie)).status, 200,
    "a refused cross-origin sign-out ended the session");
  const own = await request(fixture.bridge, "/create", "POST", "fixture", { ...fixture.cookie, Origin: fixture.origin });
  assert.equal(own.status, 200, own.text);
  assert.equal(await boxes(), start + 1);
});

test("a burst of turned-away polls writes one line, and the next window says how many were left out", async () => {
  const route = "/m/state";
  const count = () => refusals().lines.filter(line => line.route === route);
  const before = count().length;
  for (let n = 0; n < 30; n++) assert.equal((await request(fixture.bridge, route, "GET", null, {})).status, 401);
  const burst = count().slice(before);
  assert.equal(burst.length, 1);
  assert.equal(burst[0].folded, undefined);
  await pause(5300);
  assert.equal((await request(fixture.bridge, route, "GET", null, {})).status, 401);
  const next = count().slice(before);
  assert.equal(next.length, 2);
  assert.equal(next[1].folded, 29);
  assert.equal((await request(fixture.bridge, "/auth/check", "GET", null, {})).status, 200, "the gate stopped answering");
});

test("a cross-site GET of a route that acts is refused with the Lax cookie present, and claims and changes nothing", async () => {
  const card = JSON.parse((await write("/create", "fixture")).text).id;
  assert.equal((await write(`/send?box=${card}`, "first words")).status, 200);
  const reasonLines = () => refusals().lines.filter(line => line.reason === "cross-site-get");
  const before = board();
  const lineCount = reasonLines().length;
  const routes = ["/wait?project=facilitator&timeout=0", "/fresh?project=facilitator", "/machines", "/state", "/m/state",
    "/unread?project=facilitator", "/dirs", "/log", "/push/key", "/page", `/thread?box=${card}`, "/navfiles",
    "/uploads/none.png"];
  for (const route of routes) {
    for (const method of ["GET", "HEAD"]) {
      const answer = await read(route, CROSS, method);
      assert.equal(answer.status, 403, `${method} ${route}`);
      assert.deepEqual(answer.cookies, [], `${method} ${route} set a cookie`);
      if (method === "GET") assert.deepEqual(JSON.parse(answer.text), { error: "origin refused" }, route);
    }
  }
  assert.equal((await read("/fresh?project=facilitator", { ...CROSS, "Sec-Fetch-Site": "Cross-Site" })).status, 403,
    "the header value is read without regard to case");
  assert.equal(board(), before, "a refused cross-site GET changed the board file");
  assert.equal((await read("/machines", CROSS)).text.includes(STUB), false);

  const fresh = reasonLines().slice(lineCount);
  const routesLogged = fresh.map(line => line.route).sort();
  assert.deepEqual(routesLogged, ["/dirs", "/fresh", "/log", "/m/state", "/machines", "/navfiles", "/page", "/push/key",
    "/state", "/thread", "/unread", "/uploads/*", "/wait"].sort(), "one line per route, none for the repeats");
  assert.deepEqual({ ...fresh.find(line => line.route === "/fresh"), ts: 0 }, { ts: 0, level: "info", kind: "signinrefused",
    method: "GET", route: "/fresh", cookie_header: true, cookies: 1, session_cookie: true, session_known: true,
    sec_fetch_site: "cross-site", sec_fetch_mode: "navigate", sec_fetch_dest: "document", client: "phone",
    reason: "cross-site-get" });
  const { text } = refusals();
  for (const secret of [fixture.value, PASS, "first words", "project=facilitator", "none.png", STUB, "iPhone"])
    assert.equal(text.includes(secret), false, `the log holds ${secret.slice(0, 6)}`);

  // the same requests from the bridge's own page pass the gate, and the board
  // answers /wait and /fresh to the lane's agent alone, so they claim nothing
  // either; the agent's own, on the board's port, do act: the claim lands, and
  // the second message is folded in
  assert.equal(JSON.parse((await read("/machines", { "Sec-Fetch-Site": "same-origin" })).text).machines[0].top, fixture.home);
  const page = await read("/wait?project=facilitator&timeout=0", { "Sec-Fetch-Site": "same-origin" });
  assert.equal(page.status, 403);
  assert.deepEqual(JSON.parse(page.text), { error: "only the lane's agent asks this" });
  assert.equal(board(), before, "the phone page's /wait claimed the card");
  const claim = await request(fixture.port, "/wait?project=facilitator&timeout=0");
  assert.equal(claim.status, 200);
  assert.deepEqual(JSON.parse(claim.text).messages, ["first words"]);
  assert.notEqual(board(), before, "the agent's claim changed nothing, so the check above proved nothing");

  assert.equal((await write(`/send?box=${card}`, "second words")).status, 200);
  const held = board();
  assert.equal((await read("/fresh?project=facilitator", CROSS)).status, 403);
  assert.equal(board(), held, "a refused cross-site GET of /fresh folded a message in");
  assert.equal((await read("/fresh?project=facilitator", { "Sec-Fetch-Site": "same-origin" })).status, 403);
  assert.equal(board(), held, "the phone page's /fresh folded a message in");
  const handed = await request(fixture.port, "/fresh?project=facilitator");
  assert.equal(handed.status, 200);
  assert.deepEqual(JSON.parse(handed.text).messages, ["second words"]);
  assert.notEqual(board(), held, "the agent's /fresh changed nothing, so the check above proved nothing");
  assert.equal(reasonLines().filter(line => line.route === "/fresh").length, 1, "repeats inside the window made lines");
});

test("a refused cross-site GET and a request with no session are separate lines for the same route", async () => {
  const before = refusals().lines.length;
  assert.equal((await request(fixture.bridge, "/history", "GET", null, { "User-Agent": PHONE })).status, 401);
  assert.equal((await read("/history", CROSS)).status, 403);
  const [noSession, crossSite] = refusals().lines.slice(before).filter(line => line.route === "/history");
  assert.equal(noSession.reason, undefined);
  assert.equal(noSession.session_known, false);
  assert.equal(crossSite.reason, "cross-site-get");
  assert.equal(crossSite.session_known, true);
});

test("a cross-site open of the phone page or / is served with the cookie recognised", async () => {
  const before = refusals().lines.length;
  for (const route of ["/m", "/m?box=x"]) {
    const page = await read(route, CROSS);
    assert.equal(page.status, 200, route);
    assert.match(page.text, /<aside id="settings"/, `${route} did not serve the signed-in page`);
    assert.deepEqual(page.cookies,
      [`${NAME}=${fixture.value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=315360000`], route);
  }
  const root = await read("/", CROSS);
  assert.equal(root.status, 200);
  assert.equal(root.text, fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), "/ did not serve the board page");
  for (const route of ["/m", "/"]) assert.equal((await read(route, CROSS, "HEAD")).status, 200, `HEAD ${route}`);
  assert.equal(refusals().lines.length, before, "an allowed page open wrote a refusal line");

  const gate = await request(fixture.bridge, "/m", "GET", null, CROSS);
  assert.equal(gate.status, 200);
  assert.doesNotMatch(gate.text, /<aside id="settings"/, "a page open with no session got the signed-in page");
  const noSession = await request(fixture.bridge, "/state", "GET", null, CROSS);
  assert.equal(noSession.status, 401, "a cross-site GET with no session is answered as before");
  assert.deepEqual(JSON.parse(noSession.text), { error: "sign in required" });
  for (const route of ["/auth/check", "/m-sw.js", "/m-manifest.json"])
    assert.equal((await read(route, CROSS)).status, 200, `${route} needs no session and is answered as before`);
});

test("same-origin, typed-address and header-less GETs of the same routes still work", async () => {
  const before = refusals().lines.length;
  for (const site of [{ "Sec-Fetch-Site": "same-origin" }, { "Sec-Fetch-Site": "none" }, { "Sec-Fetch-Site": "same-site" }, {}] as Record<string, string>[]) {
    for (const route of ["/m/state", "/state", "/m", "/"]) {
      const answer = await read(route, site);
      assert.equal(answer.status, 200, `${route} ${JSON.stringify(site)}`);
      if (route !== "/m" && route !== "/") JSON.parse(answer.text);
    }
    // the gate lets these through as well, and the board answers them to the
    // lane's agent alone, never to anything through the phone's door
    for (const route of ["/fresh?project=facilitator", "/wait?project=facilitator&timeout=0"]) {
      const answer = await read(route, site);
      assert.equal(answer.status, 403, `${route} ${JSON.stringify(site)}`);
      assert.deepEqual(JSON.parse(answer.text), { error: "only the lane's agent asks this" }, route);
    }
  }
  assert.equal(refusals().lines.length, before, "an allowed GET wrote a refusal line");
});

test("a typing report through the phone's door is a write of its own page, as a send is", async () => {
  const card = JSON.parse((await write("/create", "fixture")).text).id;
  const route = `/typing?box=${card}`;
  const before = board();
  assert.equal((await request(fixture.bridge, route, "POST", null, { Origin: fixture.origin })).status, 401);
  for (const extra of [{ Origin: "https://other.example" }, { Origin: `http://127.0.0.1:${fixture.port}` },
    { Origin: "null" }, {}] as Record<string, string>[]) {
    const answer = await request(fixture.bridge, route, "POST", null, { ...fixture.cookie, ...extra });
    assert.equal(answer.status, 403, JSON.stringify(extra));
    assert.match(answer.text, /origin refused/);
  }
  assert.equal(board(), before, "a refused typing report changed the board file");
  assert.equal((await write(route)).status, 200);
  // the first report on a card a page made marks it typed (POST /discard keeps it)
  // in one save, and changes nothing else in the board file
  const after = JSON.parse(board()), was = JSON.parse(before);
  const marked = after.boxes.find((b: { id: string }) => b.id === card);
  assert.equal(marked.typed, true, "the report did not mark the card typed");
  assert.equal(after.rev, was.rev + 1, "the mark was not one save");
  delete marked.typed;
  after.rev = was.rev;
  delete after.rows_due;   // each save's history rows ride in its own state file (0df0654c)
  delete was.rows_due;
  assert.deepEqual(after, was, "a typing report changed more than the card's typed mark");
});

test("wrong passwords lock out only the phone address that sent them", async () => {
  const signIn = (password: string, address: string) => request(fixture.bridge, "/auth/login", "POST", JSON.stringify({ password }),
    { Origin: fixture.origin, "X-Forwarded-For": address });
  for (let n = 0; n < 5; n++) assert.equal((await signIn("Wrong-guess-1", "100.64.7.1")).status, 401, `try ${n}`);
  const locked = await signIn(PASS, "100.64.7.1");
  assert.equal(locked.status, 429);
  assert.equal(locked.headers["retry-after"], "60");
  assert.deepEqual(JSON.parse(locked.text), { error: "Too many attempts. Try again in a minute." });
  assert.equal((await signIn(PASS, "100.64.7.9, 100.64.7.1")).status, 429,
    "an address put in front of the one Serve adds escaped the lock");
  const other = await signIn(PASS, "100.64.7.2");
  assert.equal(other.status, 200, other.text);
  const cookie = other.cookies[0].split(";")[0];
  assert.equal((await request(fixture.bridge, "/state", "GET", null, { Cookie: cookie })).status, 200);
  assert.equal((await request(fixture.bridge, "/auth/logout", "POST", null, { Origin: fixture.origin, Cookie: cookie })).status, 200);
  assert.equal((await request(fixture.bridge, "/state", "GET", null, fixture.cookie)).status, 200,
    "the first sign-in stopped working");
});
