// `facilitator magic`, the one call an agent makes to open, fill and close
// a card's magic box on its own. A copy of the command runs beside a fixture
// board on spare ports, finding the port the way it does on a real install,
// in the run.config.json beside it, and the board's agent key in data/ beside
// it: the board is locked as a real one is, so every call carries the key. No
// browser is started and no site is asked for: the web addresses used here
// are refused before any fetch.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, mkdir, mkdtemp, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { createServer }: typeof import("node:net") = require("node:net");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { ROOT, startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

let board: BoardFixture, cli: string;
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), Buffer.alloc(64, 7)]);

before(async () => {
  // operator_link.py beside the server, as on an install, so the board proves it holds its key
  // and the command sends it
  board = await startBoard({ lock: true, extra: ["operator_link.py"] });
  cli = path.join(board.app, "facilitator");
  await copyFile(path.join(ROOT, "facilitator"), cli);
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(path.dirname(cli), "data_folder.py"));
  await writeFile(path.join(board.data, "run.config.json"), JSON.stringify({ port: board.port, lanes: [] }));
});
after(async () => { if (board) await board.stop(); });

function magic(args: string[], input?: string, command = cli, name = "magic") {
  const run = spawnSync("python3", [command, name, ...args], {
    encoding: "utf8", input, timeout: 60000,
    env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") },
  });
  return { code: run.status, out: run.stdout.trim(), err: run.stderr.trim() };
}
const body: (id: string) => Promise<any> = async id => (await fetch(`${board.origin}/magic/body?box=${id}`, { headers: board.keyed() })).json();

test("each kind fills the card's magic box from an argument, a file or standard input", async () => {
  // a card never filled has none to show, and says so
  let run = magic(["0", "show"]);
  assert.deepEqual([run.code, run.out, run.err], [1, "", "magic: this card has no magic box"]);
  run = magic(["0", "text", "plain *words*", "--title", "Words"]);
  assert.equal(run.code, 0, run.err);
  const answer = JSON.parse(run.out);
  assert.deepEqual([answer.ok, answer.box, answer.kind, answer.shown], [true, "0", "text", "inline"]);
  assert.deepEqual([(await body("0")).text, (await body("0")).title], ["plain *words*", "Words"]);

  const notes = path.join(board.outer, "notes.md");
  await writeFile(notes, "# Heading\n\n- one\n");
  run = magic(["0", "markdown", "--file", notes]);
  assert.equal(run.code, 0, run.err);
  assert.equal((await body("0")).text, "# Heading\n\n- one");

  run = magic(["0", "html", "-"], "<!doctype html><p>made here</p>");
  assert.equal(run.code, 0, run.err);
  assert.equal((await body("0")).html, "<!doctype html><p>made here</p>");

  const picture = path.join(board.outer, "plot.png");
  await writeFile(picture, PNG);
  run = magic(["0", "image", "--file", picture]);
  assert.equal(run.code, 0, run.err);
  const shown = await body("0");
  assert.equal(shown.kind, "image");
  assert.deepEqual(Buffer.from(await (await fetch(board.origin + shown.src, { headers: board.keyed() })).arrayBuffer()), PNG);
});

test("close hides the magic box, reopen shows it, show prints what it holds", async () => {
  assert.equal(magic(["1.1", "text", "for the lane card"]).code, 0);
  let run = magic(["1.1", "close"]);
  assert.equal(run.code, 0, run.err);
  assert.equal(JSON.parse(run.out).open, false);
  run = magic(["1.1", "show"]);
  assert.equal(run.code, 0, run.err);
  assert.deepEqual([JSON.parse(run.out).open, JSON.parse(run.out).kind], [false, "text"]);
  run = magic(["1.1", "reopen"]);
  assert.equal(JSON.parse(run.out).open, true);
});

test("--widget makes a page a widget, answer puts the agent's answer in it and widget prints its record", async () => {
  let run = magic(["1.1", "html", "<p>a widget</p>", "--widget", "issues"]);
  assert.equal(run.code, 0, run.err);
  assert.equal(JSON.parse(run.out).widget, "issues");
  run = magic(["1.1", "answer", "t3-sound", "Yes, it plays once.", "--agent", "opus"]);
  assert.equal(run.code, 0, run.err);
  assert.deepEqual([JSON.parse(run.out).ok, JSON.parse(run.out).answered, JSON.parse(run.out).released], [true, 0, false]);
  run = magic(["1.1", "answer", "", "-"], "about nothing in particular");
  assert.equal(run.code, 0, run.err);
  run = magic(["1.1", "widget"]);
  assert.equal(run.code, 0, run.err);
  const record: { thread: { by: string; about: string; text: string; agent?: string }[] } = JSON.parse(run.out);
  assert.deepEqual(record.thread.map(m => [m.by, m.about, m.text, m.agent]),
    [["agent", "t3-sound", "Yes, it plays once.", "opus"], ["agent", "", "about nothing in particular", undefined]]);
  // what the board refuses, and what the command refuses before asking it
  for (const [args, words] of [[["0", "answer", "t1", "no widget here"], /^magic: this card's box is not a widget$/],
    [["1.1", "answer", "t 1", "x"], /^magic: about is one id/], [["1.1", "text", "x", "--widget", "issues"], /only an html page/],
    [["1.1", "answer"], /^magic: answer needs the id/], [["1.1", "widget", "extra"], /^magic: widget takes only the card$/]] as [string[], RegExp][]) {
    run = magic(args);
    assert.equal(run.code, 1, args.join(" "));
    assert.match(run.err, words, args.join(" "));
  }
});

test("--agent names the agent with a post of any kind, and the board links the cards the words name under it", async () => {
  let run = magic(["1.1", "markdown", "See [[Standing meta card]].", "--agent", "opus-test"]);
  assert.equal(run.code, 0, run.err);
  const links = async (box = "1.1") => (await (await fetch(`${board.origin}/links?box=${box}`, { headers: board.keyed() })).json());
  assert.match(JSON.stringify(await links()), /"agent":"opus-test"/);
  assert.deepEqual((await body("1.1")).refs, { "Standing meta card": "0" });
  run = magic(["1.1", "html", "-", "--agent", "opus-test"], "<p>[[Standing meta card]]</p>");
  assert.equal(run.code, 0, run.err);
  assert.deepEqual((await body("1.1")).refs, { "Standing meta card": "0" });
  // a near miss is refused in the board's words, the box is left as it was
  run = magic(["1.1", "markdown", "See [[Standing meta cards]].", "--agent", "opus-test"]);
  assert.equal(run.code, 1);
  assert.match(run.err, /^magic: \[\[Standing meta cards\]\] names no card; close: \[\[Standing meta card\]\]\./);
  assert.deepEqual((await body("1.1")).refs, { "Standing meta card": "0" });
  // every other kind takes the name too and keeps no title
  for (const args of [["text", "[[Standing meta card]]"], ["url", "https://192.168.1.1/"]]) {
    run = magic(["1.1", ...args, "--agent", "opus-test"]);
    if (args[0] === "text") { assert.equal(run.code, 0, run.err); assert.equal((await body("1.1")).refs, undefined); }
    else assert.match(run.err, /home network/);
  }
  // a post with no --agent is sent as before and links under "box"
  run = magic(["0", "markdown", "See [[Fixture lane]]."]);
  assert.equal(run.code, 0, run.err);
  assert.match(JSON.stringify(await links("0")), /"agent":"box"/);
  // still refused where a name has no meaning
  for (const what of ["close", "reopen", "show", "widget"]) {
    run = magic(["1.1", what, "--agent", "opus-test"]);
    assert.deepEqual([run.code, run.err], [1, `magic: ${what} takes only the card`], what);
  }
  run = magic(["1.1", "check", "-", "--agent", "opus-test"], "<p>x</p>");
  assert.deepEqual([run.code, run.err], [1, "magic: check takes the card and the page, as --file PATH or - to read standard input"]);
});

test("the board's refusals come back in its own words with exit 1", () => {
  const cases: [string[], RegExp][] = [
    [["nope", "text", "x"], /^magic: bad box$/],
    [["0", "url", "http://example.org/"], /^magic: only https addresses can be shown$/],
    [["0", "url", "https://192.168.1.1/"], /home network/],
    [["0", "image", "not a picture at all"], /not a PNG, JPEG, GIF, WebP or SVG picture/],
    [["1.1.1", "close"], /^magic: bad box$/],
    [["0", "text", "   "], /^magic: the box would be empty$/],
    [["0", "url", "https://example.org/\nhttps://example.com/"], /^magic: a website box takes one web address on one line$/],
  ];
  for (const [args, words] of cases) {
    const run = magic(args);
    assert.equal(run.code, 1, args.join(" "));
    assert.match(run.err, words, args.join(" "));
    assert.equal(run.out, "");
  }
});

test("what the command cannot send is refused before the board is asked", () => {
  for (const args of [["0", "text"], ["0", "text", "a", "b"], ["0", "text", "a", "--file", "x"],
    ["0", "close", "extra"], ["0", "video", "x"], ["0", "text", "--title"], ["0", "markdown", "--file", "/no/such/file.md"]]) {
    const run = magic(args);
    assert.equal(run.code, 1, args.join(" "));
    assert.match(run.err, /^magic: /, args.join(" "));
  }
  assert.equal(magic(["0"]).code, 1);
  const help = magic(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.out, /^usage: facilitator magic CARD KIND/);
  assert.match(help.out, /Fill a card's magic box on the Mac board/);
  assert.doesNotMatch(help.out, /side ?note/i);
});

test("the side note name is gone: `facilitator sidenote` is no command, and fills nothing", async () => {
  const before = await body("0");
  const run = magic(["0", "text", "by the other name"], undefined, cli, "sidenote");
  assert.equal(run.code, 1);
  assert.equal(run.out, "");
  assert.match(run.err, /facilitator magic CARD KIND/);
  assert.doesNotMatch(run.err, /side ?note/i);
  assert.deepEqual(await body("0"), before);
});

test("a board that is down is said so, with exit 1", async () => {
  const folder = appFolder("facilitator-magic-down-");
  try {
    const port = await new Promise<number>(resolve => {
      const server = createServer().listen(0, "127.0.0.1", () => {
        const { port } = server.address() as import("node:net").AddressInfo;
        server.close(() => resolve(port));
      });
    });
    await mkdir(folder, { recursive: true });
    await copyFile(path.join(ROOT, "facilitator"), path.join(folder, "facilitator"));
    await copyFile(path.join(ROOT, "data_folder.py"), path.join(path.dirname(path.join(folder, "facilitator")), "data_folder.py"));
    await writeFile(path.join(dataOf(folder), "run.config.json"), JSON.stringify({ port, lanes: [] }));
    const run = magic(["0", "text", "x"], undefined, path.join(folder, "facilitator"));
    assert.equal(run.code, 1);
    assert.equal(run.err, `server: DOWN (port ${port})`);
  } finally {
    await rm(path.dirname(folder), { recursive: true, force: true });
  }
});

test("a call the operating system or a sandbox blocks is said as blocked, never as a board that is down", async () => {
  // a sandbox's refusal to connect, as macOS gives it: EPERM on connect
  const before = await body("0");
  const run = spawnSync("python3", ["-c", [
    "import errno, runpy, socket, sys",
    "def refuse(self, *args):",
    "    raise PermissionError(errno.EPERM, 'Operation not permitted')",
    "socket.socket.connect = refuse",
    "sys.argv = sys.argv[1:]",
    "runpy.run_path(sys.argv[0], run_name='__main__')",
  ].join("\n"), cli, "magic", "0", "text", "never sent"], {
    encoding: "utf8", timeout: 60000,
    env: { ...process.env, FACILITATOR_LOG_DIR: path.join(board.outer, "cli-logs") },
  });
  assert.equal(run.status, 1, run.stderr);
  assert.equal(run.stderr.trim(), `magic: the operating system or a sandbox blocked this call to the board on port ${board.port}; `
    + "that does not mean the board is down. Run the command again through the host's permission retry, as the facilitator skill says");
  assert.doesNotMatch(run.stderr, /DOWN/);
  assert.deepEqual(await body("0"), before);
});

test("the command's help names the subcommand", () => {
  const run = spawnSync("python3", [cli, "no-such-command"], { encoding: "utf8" });
  assert.match(run.stderr, /facilitator magic CARD KIND \(CONTENT \| --file PATH \| -\) \[--title TITLE\]/);
  assert.match(run.stderr, /facilitator magic CARD close\|reopen\|show/);
  assert.match(run.stderr, /fill a card's magic box, the box beside the card/);
  assert.doesNotMatch(run.stderr, /side ?note/i);
});

test("check draws a page and posts nothing; --anyway goes with an html page and needs its reason", async () => {
  const before = await body("0");
  let run = magic(["0", "check", "-"], "<!doctype html><p>only looked at</p>");
  assert.equal(run.code, 0, run.err);
  assert.deepEqual(JSON.parse(run.out), { ok: true, box: "0", check: { ran: false, warnings: [] } }, "with no board page open it says it did not look");
  const page = path.join(board.outer, "check.html");
  await writeFile(page, '<!doctype html><meta name="box" content="width=1200"><p>wide</p>');
  run = magic(["0", "check", "--file", page]);
  assert.equal(JSON.parse(run.out).width, 1200);
  assert.deepEqual(await body("0"), before, "neither check changed the box");
  // posting with a reason: nothing is refused here, so the reason is not needed and not kept
  run = magic(["0", "html", "-", "--anyway", "wide on purpose"], "<!doctype html><p>fits</p>");
  assert.equal(run.code, 0, run.err);
  assert.deepEqual(JSON.parse(run.out).check, { ran: false, warnings: [] });
  for (const [args, words] of [[["0", "text", "x", "--anyway", "why"], /^magic: --anyway goes with an html page/],
    [["0", "html", "x", "--anyway", "  "], /^magic: --anyway needs the reason/], [["0", "html", "x", "--anyway"], /^magic: --anyway needs a value$/],
    [["0", "check"], /^magic: give the content once/], [["0", "check", "x", "--widget", "a"], /^magic: check takes the card and the page/],
    [["0", "check", "x", "--anyway", "why"], /^magic: check takes the card and the page/], [["0", "close", "--anyway", "why"], /^magic: close takes only the card$/],
    [["0", "answer", "t1", "x", "--anyway", "why"], /^magic: answer takes the card/]] as [string[], RegExp][]) {
    run = magic(args, "<p>x</p>");
    assert.equal(run.code, 1, args.join(" "));
    assert.match(run.err, words, args.join(" "));
  }
});

test("the command's help tells an agent what the check refuses, what only warns, and the marks and --anyway", () => {
  const help = magic(["--help"]).out;
  for (const part of [/\[--anyway REASON\]/, /facilitator magic CARD check \(--file PATH \| -\)/, /refused only for a fault that breaks it/,
    /<meta name="box" content="width=1440"> \(360 to 2000\)/, /data-box="scroll"/, /--anyway REASON posts a refused page as it is/,
    /posted\nunchecked, and the answer says ran false|unchecked, and the answer says ran false/, /working localStorage and sessionStorage/])
    assert.match(help, part);
  assert.doesNotMatch(help, /\u2014/);
  const top = spawnSync("python3", [cli, "no-such-command"], { encoding: "utf8" }).stderr;
  assert.match(top, /facilitator magic CARD KIND \(CONTENT \| --file PATH \| -\) \[--title TITLE\] \[--widget NAME\] \[--anyway REASON\]/);
  assert.match(top, /facilitator magic CARD check \(--file PATH \| -\)/);
});
