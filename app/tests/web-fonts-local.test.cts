// No page asks Google for a typeface. The faces the pages are set in are plain
// files under fonts/, served by the board at /fonts/<name> on its own port and on
// the phone's (after sign-in), and the terminal panel carries its own copies with
// a content policy that lets it read nothing but its own files.
//
// The server here is a real copy in a temp directory behind a fake Tailscale
// CLI, on ports the OS picks, and every request is plain HTTP. Nothing here
// opens a browser or touches port 8877, and the board is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync, spawn }: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const http: typeof import("node:http") = require("node:http");
const { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const { dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const TERMINAL = path.resolve(ROOT, "..", "desktop", "shared", "terminal");
const PASS = "WebFontsFixture7!";
const COPIED = ["m.html", "m-sw.js", "m-manifest.json", "card-markdown.js", "card-tokens.css",
                "card-logic.js", "card-report.js", "compose-format.js", "cm-markdown.js",
                "index.html", "page.html", "manifest.json", "sw.js"];
const SHEETS = ["board.css", "inter.css", "page.css", "page-inter.css"];
const PAGES = ["index.html", "page.html", "m.html", "m-sw.js", "onboarding.html", "m-gate.html"];

type Answer = { status: number | undefined; headers: import("node:http").IncomingHttpHeaders; bytes: Buffer };

let outer = "";
let port = 0;
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null = null;
let output = "";
let cookie: string | undefined = "";

function request(onPort: number, route: string, headers: import("node:http").OutgoingHttpHeaders = {}, method = "GET",
                 body: string | null = null): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const bytes = body == null ? null : Buffer.from(body);
    const req = http.request({
      host: "127.0.0.1", port: onPort, path: route, method, agent: false,
      headers: { ...(bytes ? { "content-length": bytes.length } : {}), ...headers },
    }, res => {
      const parts: Buffer[] = [];
      res.on("data", part => parts.push(part));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) }));
    });
    req.on("error", reject);
    req.end(bytes);
  });
}

const board = (route: string, accept?: string) => request(port, route, accept ? { "Accept-Encoding": accept } : {});
const phone = (route: string, accept?: string) =>
  request(port + 1, route, { Cookie: cookie, ...(accept ? { "Accept-Encoding": accept } : {}) });

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-web-fonts-"));
  const app = path.join(outer, "app");
  const bin = path.join(outer, "bin");
  await mkdir(app);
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
  await cp(path.join(ROOT, "fonts"), path.join(app, "fonts"), { recursive: true });
  await writeFile(path.join(dataOf(app), "seed.json"), JSON.stringify({
    title: "web fonts fixture board",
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
  const login = await request(port + 1, "/auth/login",
    { Origin: `http://127.0.0.1:${port + 1}`, "Content-Type": "application/json" },
    "POST", JSON.stringify({ password: PASS }));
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

// the file names a sheet's rules point at
const named = (css: string) => [...css.matchAll(/url\(([^)]*)\)/g)].map(m => m[1]);

test("every sheet names only files in its own folder, never another site", async () => {
  for (const [folder, sheets] of [[path.join(ROOT, "fonts"), SHEETS], [path.join(TERMINAL, "fonts"), ["fonts.css"]]] as const) {
    for (const sheet of sheets) {
      const css = await readFile(path.join(folder, sheet), "utf8");
      const files = named(css);
      assert.ok(files.length > 0, `${sheet} names no font file`);
      for (const file of files) {
        assert.match(file, /^[a-z0-9-]+\.woff2$/, `${sheet} names ${file}, which is not a plain file beside it`);
        const bytes = await readFile(path.join(folder, file));
        assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2", `${file} is not a WOFF2 file`);
      }
      assert.equal(/https?:|\/\/|@import/.test(css), false, `${sheet} reaches for another file or site`);
    }
  }
});

test("each font file has its address and SHA-256 in the README, and each family its licence", async () => {
  const readme = await readFile(path.join(ROOT, "fonts", "README"), "utf8");
  const files = (await readdir(path.join(ROOT, "fonts"))).filter(name => name.endsWith(".woff2"));
  assert.ok(files.length >= 30, "the fonts folder lost files: " + files.length);
  for (const file of files) {
    const sha = crypto.createHash("sha256").update(await readFile(path.join(ROOT, "fonts", file))).digest("hex");
    const line = readme.split("\n").find(row => row.startsWith(sha + "  " + file + "  https://fonts.gstatic.com/s/"));
    assert.ok(line, `${file} has no matching line in the README`);
  }
  for (const licence of ["OFL-Inter.txt", "OFL-Newsreader.txt", "OFL-IBM-Plex.txt"]) {
    assert.match(await readFile(path.join(ROOT, "fonts", licence), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/, licence);
  }
});

test("the board serves each sheet as a sheet and each font file whole, kept by the browser for a day", async () => {
  for (const [door, ask] of [["board port", board], ["phone port", phone]] satisfies [string, typeof board][]) {
    for (const sheet of SHEETS) {
      const answer = await ask("/fonts/" + sheet, "gzip");
      assert.equal(answer.status, 200, `${door} ${sheet}`);
      assert.equal(answer.headers["content-type"], "text/css; charset=utf-8", `${door} ${sheet} type`);
      assert.equal(answer.headers["cache-control"], "no-store", `${door} ${sheet} is a sheet like the others`);
      const body = answer.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(answer.bytes) : answer.bytes;
      assert.deepEqual(body, await readFile(path.join(ROOT, "fonts", sheet)), `${door} ${sheet} bytes`);
    }
    for (const file of (await readdir(path.join(ROOT, "fonts"))).filter(name => name.endsWith(".woff2"))) {
      const answer = await ask("/fonts/" + file, "gzip");
      assert.equal(answer.status, 200, `${door} ${file}`);
      assert.equal(answer.headers["content-type"], "font/woff2", `${door} ${file} type`);
      assert.equal(answer.headers["cache-control"], "private, max-age=86400", `${door} ${file} is kept for a day`);
      assert.equal(answer.headers["content-encoding"], undefined, `${door} ${file} was compressed again`);
      assert.deepEqual(answer.bytes, await readFile(path.join(ROOT, "fonts", file)), `${door} ${file} bytes`);
    }
  }
});

test("only a sheet or a font file is served from fonts/, and a phone with no session gets the gate's refusal", async () => {
  for (const route of ["/fonts/nothing.woff2", "/fonts/nothing.css", "/fonts/README", "/fonts/OFL-Inter.txt",
                       "/fonts/.hidden.css", "/fonts/..%2fserver.py", "/fonts/%2e%2e%2fserver.py", "/fonts/", "/fonts",
                       "/fonts/board.css/", "/fonts/sub/board.css"]) {
    const answer = await board(route);
    assert.equal(answer.status, 404, route);
    assert.equal(answer.headers["cache-control"], "no-store", route);
  }
  const unsigned = await request(port + 1, "/fonts/board.css");
  assert.equal(unsigned.status, 401);
});

test("no page, script or worker names Google's font servers, and the terminal page's policy reads only its own files", async () => {
  const google = /fonts\.(googleapis|gstatic)\.com/;
  for (const file of PAGES) assert.equal(google.test(await readFile(path.join(ROOT, file), "utf8")), false, file);
  for (const file of ["terminal.html", "terminal.js", "terminal.css", "keys.js"]) {
    assert.equal(google.test(await readFile(path.join(TERMINAL, file), "utf8")), false, file);
  }
  for (const file of ["ts/workers/m-sw.ts", "ts/pages/phone/5-web-fonts.ts"]) {
    assert.equal(google.test(await readFile(path.join(ROOT, file), "utf8")), false, file);
  }

  const html = await readFile(path.join(TERMINAL, "terminal.html"), "utf8");
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html);
  assert.ok(meta, "the terminal page has no content policy");
  assert.ok(html.indexOf(meta[0]) < html.indexOf("<link") && html.indexOf(meta[0]) < html.indexOf("<script"),
    "the policy must come before anything it governs");
  const policy: Record<string, string[]> = Object.fromEntries(meta[1].split(";").map(part => part.trim().split(/\s+/))
    .map(([name, ...values]) => [name, values]));
  assert.deepEqual(policy["default-src"], ["'self'"]);
  assert.deepEqual(policy["script-src"], ["'self'"], "no inline or evaluated script");
  assert.deepEqual(policy["font-src"], ["'self'"]);
  assert.deepEqual(policy["connect-src"], ["'none'"], "the page reaches no server");
  assert.deepEqual(policy["object-src"], ["'none'"]);
  assert.deepEqual(policy["base-uri"], ["'none'"]);
  assert.deepEqual(policy["form-action"], ["'none'"]);
  assert.deepEqual(policy["img-src"], ["'self'", "data:"], "the panel's own grain is a data: picture");
  assert.deepEqual(policy["style-src"], ["'self'", "'unsafe-inline'"], "xterm writes its colours into a style element");
  for (const [name, values] of Object.entries(policy)) {
    for (const value of values) assert.equal(/^(\*|https?:|wss?:|blob:|'unsafe-eval')/.test(value), false, `${name} allows ${value}`);
  }
  // the page asks for its sheet by the name the script waits for
  assert.ok(html.includes('<link rel="stylesheet" href="fonts/fonts.css">'));
  assert.ok((await readFile(path.join(TERMINAL, "terminal.js"), "utf8")).includes(`'link[href="fonts/fonts.css"]'`));
});

test("the terminal's copies are the board's files, byte for byte", async () => {
  const mine = await readdir(path.join(TERMINAL, "fonts"));
  assert.ok(mine.includes("fonts.css") && mine.includes("OFL-IBM-Plex.txt"));
  for (const file of mine.filter(name => name !== "fonts.css")) {
    assert.deepEqual(await readFile(path.join(TERMINAL, "fonts", file)), await readFile(path.join(ROOT, "fonts", file)), file);
  }
  const wanted = new Set(named(await readFile(path.join(TERMINAL, "fonts", "fonts.css"), "utf8")));
  for (const file of wanted) assert.ok(mine.includes(file), `${file} is named by the terminal's sheet and not shipped with it`);
  assert.deepEqual(mine.filter(name => name.endsWith(".woff2")).sort(), [...wanted].sort(), "a file the sheet does not name is shipped");
});

test("the phone's worker keeps the sheet and the two files its white screen is set in (IBM Plex Mono 400 and 500), and asks for the same sheet", async () => {
  const worker = await readFile(path.join(ROOT, "m-sw.js"), "utf8");
  const kept = /const FONTS = \[([^\]]*)\];/.exec(worker);
  assert.ok(kept, "the worker lists no font files");
  const paths = [...kept[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(paths, ["/fonts/board.css", "/fonts/ibm-plex-mono-400-latin.woff2", "/fonts/ibm-plex-mono-500-latin.woff2"]);
  const sheet = await readFile(path.join(ROOT, "fonts", "board.css"), "utf8");
  for (const route of paths.slice(1)) {
    assert.ok(sheet.includes(`url(${route.slice("/fonts/".length)})`), `${route} is not a file board.css names`);
    assert.equal((await board(route)).status, 200, route);
  }
  assert.ok(worker.includes('const DOWN_FONTS = "/fonts/board.css";'));
});
