// What the board tells the installed phone app so that it can keep the app's own
// code between starts: the page open (/m) carries the mark of the page and the
// current mark of each file the app keeps (X-Phone-Files), answers 304 with no
// body to a phone that holds the current page, and moves only the entry of a
// file that changed; each kept file carries the mark of the bytes it sends and
// stays no-store (the Mac's pages load the same routes and keep none of them);
// the worker's own script is no-cache with its mark and answers 304; a font file
// answers 304 once its day is up and the browser asks again.
//
// The server here is a real copy in a temp directory behind a fake Tailscale
// CLI, on ports the OS picks, and every request is plain HTTP. Nothing here
// opens a browser or touches port 8877, and the board is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync, spawn }: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const http: typeof import("node:http") = require("node:http");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { chmod, copyFile, cp, mkdir, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PASS = "CodeKeptFixture7!";
const COPIED = ["m.html", "m-sw.js", "m-manifest.json", "card-markdown.js", "card-tokens.css",
                "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js", "dictation.js",
                "dictation-worklet.js", "index.html", "page.html", "manifest.json", "sw.js"];
const FONT = "ibm-plex-sans-latin.woff2";

let outer = "";
let app = "";
let port = 0;
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null = null;
let output = "";
let cookie: string | undefined = "";

// the paths the board keeps by mark, as server.py states them
const KEPT: string[] = (() => {
  const source = readFileSync(path.join(ROOT, "server.py"), "utf8");
  const block = /^PHONE_KEPT_FILES = \(([^)]*)\)/m.exec(source);
  assert.ok(block, "server.py has no PHONE_KEPT_FILES");
  return [...block[1].matchAll(/"([^"]+)"/g)].map(found => found[1]);
})();
// where each is on disk in the copy
const onDisk = (route: string) => path.join(app, route === "/m-splash-squid.png" ? "assets/m-splash-squid.png" : route.slice(1));
const markOf: (bytes: Buffer) => string = bytes => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);

// one request on its own socket, the body left exactly as it came
function request(onPort: number, route: string, headers: import("node:http").OutgoingHttpHeaders = {}): Promise<PhoneCodeKeptAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: onPort, path: route, method: "GET", agent: false, headers }, res => {
      const parts: Buffer[] = [];
      res.on("data", part => parts.push(part));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) }));
    });
    req.on("error", reject);
    req.end();
  });
}

// the two doors, each as a browser at it would ask
const board = (route: string, extra: import("node:http").OutgoingHttpHeaders = {}) => request(port, route, extra);
const phone = (route: string, extra: import("node:http").OutgoingHttpHeaders = {}) => request(port + 1, route, { Cookie: cookie, ...extra });
const plain: (answer: PhoneCodeKeptAnswer) => Buffer = answer => (answer.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(answer.bytes) : answer.bytes);
// X-Phone-Files as a table
const listOf: (answer: PhoneCodeKeptAnswer) => Record<string, string> = answer => {
  const out: Record<string, string> = {};
  for (const part of String(answer.headers["x-phone-files"] || "").split(",")) {
    const [file, mark] = part.trim().split("=");
    if (file) out[file] = mark;
  }
  return out;
};

before(async () => {
  outer = path.dirname(appFolder("facilitator-code-kept-"));
  app = path.join(outer, "app");
  const bin = path.join(outer, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "tailscale"), "#!/bin/sh\necho '{}'\n");
  await chmod(path.join(bin, "tailscale"), 0o755);
  const source = (await readFile(path.join(ROOT, "server.py"), "utf8"))
    .replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])")
    .replace('TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"',
             'TAILSCALE_APP = "/facilitator-test/no-tailscale-app"');
  assert.match(source, /PORT = int\(os\.environ\['FACILITATOR_TEST_PORT'\]\)/, "the port was not patched");
  assert.match(source, /TAILSCALE_APP = "\/facilitator-test\/no-tailscale-app"/,
    "the fixture could fall through to the real Tailscale app");
  await writeFile(path.join(app, "server.py"), source);
  require("./fixture-auth.cts").copyBridgeFiles(app);
  for (const name of COPIED) await copyFile(path.join(ROOT, name), path.join(app, name));
  await cp(path.join(ROOT, "assets"), path.join(app, "assets"), { recursive: true });
  await mkdir(path.join(app, "fonts"));
  await copyFile(path.join(ROOT, "fonts", FONT), path.join(app, "fonts", FONT));
  await writeFile(path.join(dataOf(app), "seed.json"), JSON.stringify({
    title: "code kept fixture board",
    items: [{ id: "0", bucket: "now", title: "An invented card", project: "facilitator", context: "Invented." }],
  }));
  const python = process.env.FACILITATOR_TEST_PYTHON ||
    execFileSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
  execFileSync(python, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
  port = await require("./fixture-auth.cts").freePortPair();
  child = spawn(python, [path.join(app, "server.py")], {
    cwd: app,
    env: { ...process.env, PATH: bin + path.delimiter + "/usr/bin:/bin",
           FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", chunk => { output += chunk; });
  }
  const deadline = Date.now() + 15000;
  for (;;) {
    if (child.exitCode !== null) throw new Error("fixture server exited early:\n" + output);
    try { if ((await request(port + 1, "/auth/check")).status === 200) break; } catch {}
    if (Date.now() > deadline) throw new Error("fixture server never answered:\n" + output);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const body = JSON.stringify({ password: PASS });
  const login = await new Promise<PhoneCodeKeptAnswer>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: port + 1, path: "/auth/login", method: "POST", agent: false,
      headers: { Origin: `http://127.0.0.1:${port + 1}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, res => {
      const parts: Buffer[] = [];
      res.on("data", part => parts.push(part));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) }));
    });
    req.on("error", reject);
    req.end(body);
  });
  assert.equal(login.status, 200, login.bytes.toString());
  cookie = (login.headers["set-cookie"] || [])[0]?.split(";")[0];
  assert.ok(cookie, "the fixture sign-in issued no session");
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await new Promise(resolve => child!.once("exit", resolve));
  }
  if (outer) await rm(outer, { recursive: true, force: true });
});

// changes a file of the copy for the length of one check, then puts it back
async function changed(name: string, text: string, check: () => Promise<void>) {
  const file = path.join(app, name);
  const before = await readFile(file);
  await writeFile(file, Buffer.concat([before, Buffer.from(text)]));
  try {
    await check();
  } finally {
    await writeFile(file, before);
  }
}

test("a signed-in /m carries the mark of the page it sent and the mark of each file the app keeps", async () => {
  assert.ok(KEPT.length >= 15, "PHONE_KEPT_FILES is shorter than the app's files: " + KEPT.join(" "));
  const page = await phone("/m", { "Accept-Encoding": "gzip" });
  assert.equal(page.status, 200);
  assert.equal(page.headers["cache-control"], "no-store", "the page lost its no-store");
  assert.equal(page.headers.etag, `"${markOf(plain(page))}"`, "the page's mark is not the mark of the bytes it sent");
  const list = listOf(page);
  assert.deepEqual(Object.keys(list), KEPT, "X-Phone-Files does not list exactly the files the board keeps");
  for (const route of KEPT) {
    if (route === "/compose-format.js") continue;   // sent with the board's default written in front: checked below
    assert.equal(list[route], markOf(await readFile(onDisk(route))), `${route}: the listed mark is not the mark of its file`);
  }
  // the one file the board adds to is marked by the bytes it sends
  const composer = plain(await phone("/compose-format.js"));
  assert.ok(composer.toString("utf8").startsWith("globalThis.COMPOSE_FORMAT_DEFAULT="));
  assert.equal(list["/compose-format.js"], markOf(composer));
  // and the board's own port, which needs no sign-in, says the same
  assert.equal((await board("/m")).headers.etag, page.headers.etag);
  // the readings the page asks for next are untouched by the lists above (the phone's journal of readings is not touched there)
  assert.equal((await phone("/m/state?since=")).status, 200);
  assert.equal((await phone("/m/state?since=")).status, 200);
});

test("/m asked with the current mark answers 304 with no body, the same marks, no-store, and the session sent again", async () => {
  const page = await phone("/m", { "Accept-Encoding": "gzip" });
  const held = page.headers.etag as string;
  const same = await phone("/m", { "If-None-Match": held, "Accept-Encoding": "gzip" });
  assert.equal(same.status, 304);
  assert.equal(same.bytes.length, 0, "a 304 came with a body");
  assert.equal(same.headers.etag, held);
  assert.equal(same.headers["x-phone-files"], page.headers["x-phone-files"]);
  assert.equal(same.headers["cache-control"], "no-store");
  const renewed = (same.headers["set-cookie"] || [])[0] || "";
  assert.equal(renewed.split(";")[0], cookie, "a 304 did not send the session again");
  // a weak form, or one mark among several, names it too; another mark does not
  assert.equal((await phone("/m", { "If-None-Match": `W/${held}` })).status, 304);
  assert.equal((await phone("/m", { "If-None-Match": `"0123456789ab", ${held}` })).status, 304);
  const other = await phone("/m", { "If-None-Match": '"0123456789ab"' });
  assert.equal(other.status, 200);
  assert.ok(other.bytes.length > 100000, "a mark that is not the page's was answered with no page");
  assert.equal((await phone("/m", { "If-None-Match": "*" })).status, 200, "an If-None-Match of * is no mark");
});

test("a changed script leaves the held page current and moves only its own entry", async () => {
  const page = await phone("/m");
  await changed("card-logic.js", "\n// a comment added by the test\n", async () => {
    const after = await phone("/m", { "If-None-Match": page.headers.etag as string });
    assert.equal(after.status, 304, "a change to a script that is not folded into the page made the page whole again");
    assert.equal(after.bytes.length, 0);
    const before = listOf(page);
    const now = listOf(after);
    assert.deepEqual(Object.keys(now), Object.keys(before));
    const moved = Object.keys(now).filter(route => now[route] !== before[route]);
    assert.deepEqual(moved, ["/card-logic.js"]);
    assert.equal(now["/card-logic.js"], markOf(await readFile(path.join(app, "card-logic.js"))));
  });
});

test("a change to a sheet folded into the page makes the page whole again, with a new mark", async () => {
  const page = await phone("/m");
  await changed("card-tokens.css", "\n/* a rule added by the test */\n", async () => {
    const after = await phone("/m", { "If-None-Match": page.headers.etag as string, "Accept-Encoding": "gzip" });
    assert.equal(after.status, 200);
    assert.notEqual(after.headers.etag, page.headers.etag);
    assert.equal(after.headers.etag, `"${markOf(plain(after))}"`);
    assert.ok(plain(after).toString("utf8").includes("a rule added by the test"), "the new sheet is not in the page");
    assert.notEqual(listOf(after)["/card-tokens.css"], listOf(page)["/card-tokens.css"]);
  });
});

test("each file the app keeps answers with the mark of its bytes and stays no-store, on both ports", async () => {
  for (const [door, ask] of [["board port", board], ["phone port", phone]] as const) {
    for (const route of KEPT) {
      const whole = await ask(route);
      assert.equal(whole.status, 200, `${door} ${route}`);
      assert.equal(whole.headers["cache-control"], "no-store", `${door} ${route} lost its no-store`);
      assert.equal(whole.headers.etag, `"${markOf(plain(whole))}"`, `${door} ${route}: its mark is not the mark of the bytes it sent`);
      const packed = await ask(route, { "Accept-Encoding": "gzip" });
      assert.equal(packed.headers.etag, whole.headers.etag, `${door} ${route}: the mark depends on the encoding`);
      assert.equal(packed.headers["cache-control"], "no-store", `${door} ${route} lost its no-store when compressed`);
      // a file that is kept is still sent whole to a caller that holds a mark: only the page and the worker answer 304
      const asked = await ask(route, { "If-None-Match": whole.headers.etag as string });
      assert.equal(asked.status, 200, `${door} ${route} answered a conditional request with ${asked.status}`);
    }
  }
  // the pages that are not kept carry none
  assert.equal((await phone("/m-icon-180.png")).headers.etag, undefined);
  assert.equal((await board("/cm-markdown.js")).headers.etag, undefined, "the editor is kept by the cache's name, not by a mark");
});

test("the worker's own script is no-cache with its mark, and answers 304 to that mark", async () => {
  for (const [door, ask] of [["board port", board], ["phone port", phone]] as const) {
    const whole = await ask("/m-sw.js", { "Accept-Encoding": "gzip" });
    assert.equal(whole.status, 200, door);
    assert.equal(whole.headers["cache-control"], "no-cache", `${door}: the worker must be asked about every time, not never stored`);
    assert.equal(whole.headers.etag, `"${markOf(await readFile(path.join(app, "m-sw.js")))}"`, door);
    assert.match(String(whole.headers["content-type"]), /javascript/);
    const held = await ask("/m-sw.js", { "If-None-Match": whole.headers.etag as string });
    assert.equal(held.status, 304, door);
    assert.equal(held.bytes.length, 0, door);
    assert.equal(held.headers.etag, whole.headers.etag, door);
    assert.equal(held.headers["cache-control"], "no-cache", door);
    assert.equal((await ask("/m-sw.js", { "If-None-Match": '"0123456789ab"' })).status, 200, door);
  }
  // a changed worker is picked up on the next open: it is sent whole under its new mark
  const held = (await phone("/m-sw.js")).headers.etag as string;
  await changed("m-sw.js", "\n// a comment added by the test\n", async () => {
    const asked = await phone("/m-sw.js", { "If-None-Match": held });
    assert.equal(asked.status, 200, "a changed worker was answered 304 to the mark of the old one");
    assert.notEqual(asked.headers.etag, held);
    assert.equal(asked.headers.etag, `"${markOf(await readFile(path.join(app, "m-sw.js")))}"`);
  });
});

test("a font file carries the mark of its bytes, keeps its day, and answers 304 once it is asked again", async () => {
  for (const [door, ask] of [["board port", board], ["phone port", phone]] as const) {
    const route = "/fonts/" + FONT;
    const whole = await ask(route);
    assert.equal(whole.status, 200, door);
    assert.equal(whole.headers["cache-control"], "private, max-age=86400", door);
    assert.equal(whole.headers.etag, `"${markOf(await readFile(path.join(ROOT, "fonts", FONT)))}"`, door);
    assert.equal(whole.headers["content-type"], "font/woff2", door);
    const held = await ask(route, { "If-None-Match": whole.headers.etag as string });
    assert.equal(held.status, 304, door);
    assert.equal(held.bytes.length, 0, door);
    assert.equal(held.headers["cache-control"], "private, max-age=86400", door);
    assert.equal(held.headers.etag, whole.headers.etag, door);
    assert.equal((await ask(route, { "If-None-Match": '"0123456789ab"' })).status, 200, door);
  }
  assert.equal((await phone("/fonts/not-there.woff2")).status, 404);
});
