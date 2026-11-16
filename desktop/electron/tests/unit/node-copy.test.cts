// the Node the app puts in the board folder for the board's operator (src/node-copy.js, placeNode) under plain node,
// with a stand-in bundle (a Helpers/node that is a shell script saying its version, Resources/node/LICENSE and pin.json)
// in scratch folders. nothing here builds, signs or opens the app, downloads Node or starts an agent:
//   a fresh copy is made as a server's downloaded Node is laid out (bin/node, LICENSE, installed-node.sha256, which the
//   operator finds a copy by), a complete copy is left untouched, an incomplete one is replaced by a rename, a clone
//   that the disk cannot make falls back to a plain copy, a copy whose bytes differ and one that does not say its
//   version are refused, the stamp is written last, the retired agent host's socket folder is removed only when it is
//   this account's, private and holds nothing else, and each failure says so in the words the status view shows
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test, mock }: typeof import("node:test") = require("node:test");
const { placeNode, parseNodePin, nodeFolderOf, complete, removeHostFolder, hostFolderOf, STAMP }: import("../../ts/node-copy").Api =
  require("../../src/node-copy");
const { WORDS }: import("../../ts/board-folder").Api = require("../../src/board-folder");

const SHA = "c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428";
const REPO = path.resolve(__dirname, "..", "..", "..", "..");
const sha256 = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");

// a stand-in app: Contents/Helpers/node (a script that says version) and Contents/Resources/node/{LICENSE,pin.json}
function standInApp(root: string, { version = "22.23.4", says = "v22.23.4", sha = SHA, pin = true as boolean | string } = {}) {
  const resources = path.join(root, "Facilitator.app", "Contents", "Resources");
  const helpers = path.join(root, "Facilitator.app", "Contents", "Helpers");
  fs.mkdirSync(path.join(resources, "node"), { recursive: true });
  fs.mkdirSync(helpers, { recursive: true });
  fs.writeFileSync(path.join(helpers, "node"), `#!/bin/sh\necho ${says}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(resources, "node", "LICENSE"), "Node's licence\n");
  if (pin !== false) {
    fs.writeFileSync(path.join(resources, "node", "pin.json"),
                     typeof pin === "string" ? pin : JSON.stringify({ version, arch: "arm64", tarball_sha256: sha }) + "\n");
  }
  return { resources, program: path.join(helpers, "node") };
}

function scratch() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "node-copy-")));
  const folder = path.join(root, "board");
  fs.mkdirSync(folder);
  const lines: LogLine[] = [];
  return { root, folder, lines, log: (line: LogLine) => { lines.push(line); }, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("a fresh copy is laid out as a server's downloaded Node is: bin/node, LICENSE and the stamp, data/operator private", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log, temp: path.join(s.root, "temp") });
    assert.deepEqual(got, { ok: true, placed: true, version: "22.23.4", hostFolderRemoved: false });
    const copy = nodeFolderOf(s.folder, "22.23.4");
    assert.equal(copy, path.join(s.folder, "data", "operator", "node", "v22.23.4"));
    assert.deepEqual(fs.readdirSync(copy).sort(), [STAMP, "LICENSE", "bin"].sort());
    assert.equal(fs.readFileSync(path.join(copy, "bin", "node"), "utf8"), fs.readFileSync(app.program, "utf8"), "the program's bytes");
    assert.equal(fs.statSync(path.join(copy, "bin", "node")).mode & 0o777, 0o755);
    assert.equal(fs.readFileSync(path.join(copy, "LICENSE"), "utf8"), "Node's licence\n");
    assert.equal(fs.readFileSync(path.join(copy, STAMP), "utf8"), SHA + "\n", "the stamp is the pinned tarball's SHA-256, as the operator checks it");
    assert.equal(STAMP, "installed-node.sha256");
    assert.equal(fs.statSync(path.join(s.folder, "data", "operator")).mode & 0o777, 0o700);
    assert.equal(complete(copy, parseNodePin(fs.readFileSync(path.join(app.resources, "node", "pin.json"), "utf8"))!), true);
    // nothing of the staging is left, and the bundle's own Node was only read
    assert.deepEqual(fs.readdirSync(path.join(s.folder, "data", "operator", "node")), ["v22.23.4"]);
    assert.deepEqual(s.lines.map(l => l.event), ["ready"]);
    assert.ok(s.lines.every(l => l.kind === "node-copy" && !JSON.stringify(l).includes(s.root)), "the log holds no path");
  } finally {
    s.done();
  }
});

test("a complete copy is never rewritten, and costs no copy at all", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
    const copy = path.join(nodeFolderOf(s.folder, "22.23.4"), "bin", "node");
    // an agent runs from this file: any change to it would be a change under that agent
    fs.appendFileSync(copy, "# an agent runs from this copy\n");
    const before = fs.statSync(copy);
    const spy = mock.method(fs, "copyFileSync");
    try {
      const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
      assert.deepEqual(got, { ok: true, placed: false, version: "22.23.4", hostFolderRemoved: false });
      assert.equal(spy.mock.callCount(), 0, "a complete copy was copied again");
    } finally {
      spy.mock.restore();
    }
    const after = fs.statSync(copy);
    assert.equal(after.ino, before.ino);
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.match(fs.readFileSync(copy, "utf8"), /an agent runs from this copy/);
  } finally {
    s.done();
  }
});

test("an incomplete copy (no stamp, or another tarball's, or a link for the program) is replaced whole by a rename", async () => {
  for (const damage of ["no stamp", "another stamp", "a link"]) {
    const s = scratch();
    try {
      const app = standInApp(s.root);
      const copy = nodeFolderOf(s.folder, "22.23.4");
      fs.mkdirSync(path.join(copy, "bin"), { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(copy, "junk"), "left by a copy that stopped half way\n");
      if (damage === "a link") {
        fs.symlinkSync(app.program, path.join(copy, "bin", "node"));
        fs.writeFileSync(path.join(copy, STAMP), SHA + "\n");
      } else {
        fs.writeFileSync(path.join(copy, "bin", "node"), "half");
        if (damage === "another stamp") fs.writeFileSync(path.join(copy, STAMP), "f".repeat(64) + "\n");
      }
      const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
      assert.equal(got.ok && got.placed, true, damage);
      assert.deepEqual(fs.readdirSync(copy).sort(), [STAMP, "LICENSE", "bin"].sort(), damage);
      assert.equal(fs.lstatSync(path.join(copy, "bin", "node")).isFile(), true, damage);
      assert.equal(fs.readFileSync(path.join(copy, "bin", "node"), "utf8"), fs.readFileSync(app.program, "utf8"), damage);
      assert.deepEqual(fs.readdirSync(path.join(s.folder, "data", "operator", "node")), ["v22.23.4"], "nothing is left beside it: " + damage);
    } finally {
      s.done();
    }
  }
});

test("a new Node release gets a folder of its own, and the old one stays for the agents that run from it", async () => {
  const s = scratch();
  try {
    await placeNode({ folder: s.folder, resources: standInApp(s.root).resources, log: s.log });
    const next = fs.realpathSync(fs.mkdtempSync(path.join(s.root, "next-")));
    const app = standInApp(next, { version: "22.24.0", says: "v22.24.0", sha: "a".repeat(64) });
    const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
    assert.equal(got.ok && got.version, "22.24.0");
    assert.deepEqual(fs.readdirSync(path.join(s.folder, "data", "operator", "node")).sort(), ["v22.23.4", "v22.24.0"]);
    assert.equal(fs.readFileSync(path.join(nodeFolderOf(s.folder, "22.23.4"), STAMP), "utf8"), SHA + "\n");
  } finally {
    s.done();
  }
});

test("the program is cloned where the disk can, and the call that falls back to a plain copy yields the same copy", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    const calls: { to: string; flags: number | undefined }[] = [];
    const real = fs.copyFileSync;
    // a disk that cannot clone: whatever the flag, the bytes are copied plainly
    const spy = mock.method(fs, "copyFileSync", (from: string, to: string, flags?: number) => {
      calls.push({ to, flags });
      return real(from, to, 0);
    });
    try {
      const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
      assert.equal(got.ok, true);
    } finally {
      spy.mock.restore();
    }
    const program = calls.find(call => call.to.endsWith(path.join("bin", "node")))!;
    assert.equal(program.flags, fs.constants.COPYFILE_FICLONE, "the clone is asked for, and never forced (which fails where it cannot be done)");
    assert.equal(fs.readFileSync(path.join(nodeFolderOf(s.folder, "22.23.4"), "bin", "node"), "utf8"), fs.readFileSync(app.program, "utf8"));
  } finally {
    s.done();
  }
});

test("a copy whose bytes differ from the bundle's is refused: nothing is put in place, and the words say so", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    const real = fs.copyFileSync;
    const spy = mock.method(fs, "copyFileSync", (from: string, to: string, flags?: number) => {
      real(from, to, flags);
      if (to.endsWith(path.join("bin", "node"))) fs.appendFileSync(to, "# a byte the copy gained\n");
    });
    let got;
    try {
      got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
    } finally {
      spy.mock.restore();
    }
    assert.equal(got.ok, false);
    assert.equal(!got.ok && got.step, "node");
    assert.equal(!got.ok && got.text, `${WORDS.node} the copy of Node was not made whole`);
    assert.equal(WORDS.node, "Facilitator could not set up the program its agents run on.");
    assert.equal(fs.existsSync(nodeFolderOf(s.folder, "22.23.4")), false, "a copy that failed its check was put in place");
    assert.deepEqual(fs.readdirSync(path.join(s.folder, "data", "operator", "node")), [], "the staging was left behind");
    assert.equal(s.lines[0].level, "error");
  } finally {
    s.done();
  }
});

test("a copy that does not say the pinned version when run is refused, and the copy that was there is left as it was", async () => {
  const s = scratch();
  try {
    await placeNode({ folder: s.folder, resources: standInApp(s.root).resources, log: s.log });
    const copy = nodeFolderOf(s.folder, "22.23.4");
    fs.rmSync(path.join(copy, STAMP));      // incomplete: it would be replaced
    fs.appendFileSync(path.join(copy, "bin", "node"), "# the old copy\n");
    const other = fs.realpathSync(fs.mkdtempSync(path.join(s.root, "other-")));
    const bad = standInApp(other, { says: "v22.9.9" });
    const got = await placeNode({ folder: s.folder, resources: bad.resources, log: s.log });
    assert.equal(got.ok, false);
    assert.equal(!got.ok && got.text, `${WORDS.node} the copy of Node did not say v22.23.4 but v22.9.9`);
    assert.match(fs.readFileSync(path.join(copy, "bin", "node"), "utf8"), /the old copy/, "the copy that was there was moved");
    assert.deepEqual(fs.readdirSync(path.join(s.folder, "data", "operator", "node")), ["v22.23.4"]);
    // a program that does not run at all
    fs.writeFileSync(bad.program, "not a program");
    const none = await placeNode({ folder: s.folder, resources: bad.resources, log: s.log });
    assert.equal(!none.ok && none.text, `${WORDS.node} the copy of Node did not say v22.23.4`);
  } finally {
    s.done();
  }
});

test("the stamp is written last: nothing is written into the folder after it, and the folder is put in place after that", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    const events: string[] = [];
    const name = (file: unknown) => path.relative(s.folder, String(file)).split(path.sep).join("/");
    const mark = (what: string) => (file: unknown) => { events.push(`${what} ${name(file)}`); };
    const realCopy = fs.copyFileSync;
    const realWrite = fs.writeFileSync;
    const realRename = fs.renameSync;
    const copy = mock.method(fs, "copyFileSync", ((...args: Parameters<typeof fs.copyFileSync>) => { mark("copy")(args[1]); return realCopy(...args); }) as typeof fs.copyFileSync);
    const write = mock.method(fs, "writeFileSync", ((...args: Parameters<typeof fs.writeFileSync>) => { mark("write")(args[0]); return realWrite(...args); }) as typeof fs.writeFileSync);
    const rename = mock.method(fs, "renameSync", ((...args: Parameters<typeof fs.renameSync>) => { events.push(`rename ${name(args[0])} -> ${name(args[1])}`); return realRename(...args); }) as typeof fs.renameSync);
    try {
      await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
    } finally {
      for (const m of [copy, write, rename]) m.mock.restore();
    }
    const staged = "data/operator/node/.v22.23.4-new";
    const insideStaged = events.filter(e => e.startsWith("copy ") || e.startsWith("write ")).map(e => e.split(" ")[1]);
    assert.ok(insideStaged.every(f => f.startsWith(staged)), "something was written outside the staging: " + events.join("; "));
    const stampAt = events.indexOf(`rename ${staged}/${STAMP}.tmp -> ${staged}/${STAMP}`);
    assert.ok(stampAt >= 0, events.join("; "));
    assert.ok(events.slice(0, stampAt).some(e => e === `copy ${staged}/bin/node`) && events.slice(0, stampAt).some(e => e === `copy ${staged}/LICENSE`));
    assert.deepEqual(events.slice(stampAt + 1), ["rename data/operator/node/.v22.23.4-new -> data/operator/node/v22.23.4"],
                     "only the move into place comes after the stamp");
  } finally {
    s.done();
  }
});

test("the retired agent host's socket folder goes only when it is this account's, private, a real folder, and holds nothing but its socket", () => {
  const s = scratch();
  try {
    const operator = path.join(s.folder, "data", "operator");
    fs.mkdirSync(operator, { recursive: true });
    const temp = path.join(s.root, "temp");
    fs.mkdirSync(temp);
    const dir = hostFolderOf(operator, temp);
    assert.equal(dir, path.join(temp, "facilitator-" + sha256(fs.realpathSync(operator)).slice(0, 12)));
    assert.equal(removeHostFolder(operator, temp), false, "nothing there");
    const make = (mode: number, extra?: string) => {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { mode });
      fs.chmodSync(dir, mode);
      fs.writeFileSync(path.join(dir, "agent-host.sock"), "");
      if (extra) fs.writeFileSync(path.join(dir, extra), "");
    };
    make(0o755);
    assert.equal(removeHostFolder(operator, temp), false, "a folder others can read");
    assert.ok(fs.existsSync(dir));
    make(0o700, "something-else");
    assert.equal(removeHostFolder(operator, temp), false, "a folder holding more than the socket");
    assert.ok(fs.existsSync(path.join(dir, "something-else")));
    fs.rmSync(dir, { recursive: true });
    const elsewhere = path.join(s.root, "elsewhere");
    fs.mkdirSync(elsewhere, { mode: 0o700 });
    fs.writeFileSync(path.join(elsewhere, "agent-host.sock"), "");
    fs.symlinkSync(elsewhere, dir);
    assert.equal(removeHostFolder(operator, temp), false, "a link is never followed");
    assert.ok(fs.existsSync(path.join(elsewhere, "agent-host.sock")));
    fs.unlinkSync(dir);
    make(0o700);
    assert.equal(removeHostFolder(operator, temp), true);
    assert.equal(fs.existsSync(dir), false);
    assert.equal(removeHostFolder(operator, temp), false, "once");
  } finally {
    s.done();
  }
});

test("placing Node removes the retired host's socket folder and says so once", async () => {
  const s = scratch();
  try {
    const app = standInApp(s.root);
    const temp = path.join(s.root, "temp");
    fs.mkdirSync(temp);
    await placeNode({ folder: s.folder, resources: app.resources, log: s.log, temp });
    const dir = hostFolderOf(path.join(s.folder, "data", "operator"), temp);
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.chmodSync(dir, 0o700);
    fs.writeFileSync(path.join(dir, "agent-host.sock"), "");
    const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log, temp });
    assert.deepEqual(got, { ok: true, placed: false, version: "22.23.4", hostFolderRemoved: true });
    assert.equal(fs.existsSync(dir), false);
    assert.deepEqual(s.lines.map(l => [l.event, l.host_folder_removed]), [["ready", false], ["ready", true]]);
    await placeNode({ folder: s.folder, resources: app.resources, log: s.log, temp });
    assert.equal(s.lines.length, 2, "nothing more to say");
  } finally {
    s.done();
  }
});

test("a bundle with no pin, an unreadable pin or no Node is a damaged copy of the app, in the board folder's own words", async () => {
  const damaged = "This copy of Facilitator is damaged. Download it again.";
  assert.equal(WORDS.damaged, damaged);
  for (const [what, make] of [
    ["no pin", (root: string) => standInApp(root, { pin: false })],
    ["a pin that is not JSON", (root: string) => standInApp(root, { pin: "not json" })],
    ["a pin of another Node", (root: string) => standInApp(root, { version: "20.1.0" })],
    ["a pin with a short SHA-256", (root: string) => standInApp(root, { sha: "abc" })],
    ["no program", (root: string) => { const a = standInApp(root); fs.rmSync(a.program); return a; }],
    ["no licence", (root: string) => { const a = standInApp(root); fs.rmSync(path.join(a.resources, "node", "LICENSE")); return a; }],
  ] as const) {
    const s = scratch();
    try {
      const got = await placeNode({ folder: s.folder, resources: make(s.root).resources, log: s.log });
      assert.equal(got.ok, false, what);
      assert.equal(!got.ok && got.step, "damaged", what);
      assert.ok(!got.ok && got.text.startsWith(damaged + " "), what + ": " + (!got.ok && got.text));
      assert.equal(fs.existsSync(path.join(s.folder, "data")), false, "nothing was made: " + what);
    } finally {
      s.done();
    }
  }
});

test("pin.json is read as the build writes it, and nothing else is a pin", () => {
  const good = { version: "22.23.4", arch: "x64", tarball_sha256: SHA };
  assert.deepEqual(parseNodePin(JSON.stringify(good)), good);
  for (const bad of [null, "", "[]", "null", JSON.stringify({ ...good, version: "22" }), JSON.stringify({ ...good, version: "23.0.0" }),
                     JSON.stringify({ ...good, arch: "ppc" }), JSON.stringify({ ...good, tarball_sha256: SHA.slice(1) }),
                     JSON.stringify({ ...good, tarball_sha256: SHA.toUpperCase() }), JSON.stringify({ version: "22.23.4" })])
    assert.equal(parseNodePin(bad as string | null), null, String(bad));
});

test("the copy the app makes is the copy the operator finds: fetch.node_program reads this layout and this stamp, and nothing else", async () => {
  const python = process.env.FACILITATOR_TEST_PYTHON || "";
  if (!path.isAbsolute(python) || !fs.existsSync(python)) return;      // the board's tests name it; nothing else is run
  const s = scratch();
  try {
    const pins = JSON.parse(fs.readFileSync(path.join(REPO, "app", "agent_operator", "node.json"), "utf8"));
    const key = `darwin-${process.arch === "arm64" ? "arm64" : "x64"}`;
    const app = standInApp(s.root, { version: pins.version, says: "v" + pins.version, sha: pins.sha256[key] });
    const asked = (operator: string) => spawnSync(python, ["-I", "-c", [
      "import importlib.util, sys",
      "spec = importlib.util.spec_from_file_location('fetch', sys.argv[1])",
      "fetch = importlib.util.module_from_spec(spec); spec.loader.exec_module(fetch)",
      "print(fetch.node_program(sys.argv[2]))"].join("\n"), path.join(REPO, "app", "agent_operator", "fetch.py"), operator],
      { encoding: "utf8", timeout: 60000 });
    const operator = path.join(s.folder, "data", "operator");
    assert.equal(asked(operator).stdout.trim(), "None", "a copy is found before it is made");
    const got = await placeNode({ folder: s.folder, resources: app.resources, log: s.log });
    assert.equal(got.ok, true);
    const found = asked(operator);
    assert.equal(found.stdout.trim(), path.join(nodeFolderOf(s.folder, pins.version), "bin", "node"), found.stderr);
    // the stamp of another tarball is no copy to the operator
    fs.writeFileSync(path.join(nodeFolderOf(s.folder, pins.version), STAMP), "e".repeat(64) + "\n");
    assert.equal(asked(operator).stdout.trim(), "None");
  } finally {
    s.done();
  }
});
