// the Node every build packs into the app (scripts/node.mjs) and how the release signs it (scripts/release.mjs, signNode):
// the pin, which is the board's own app/agent_operator/node.json so the Mac and servers run one release; the download,
// checked against that pin's SHA-256 before anything is unpacked (with a stand-in fetcher: nothing here downloads);
// only bin/node and LICENSE taken from the tarball; the chip, the pin file and the licence put in a bundle; the
// signature's arguments with a stand-in codesign (its own identifier, the hardened runtime, allow-jit alone);
// the scripts the build's checks run on a copy of the program; and the build script's own use of all of it. nothing
// here builds, signs, downloads or sends anything
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const SCRIPTS = path.resolve(__dirname, "..", "..", "scripts");
const NODE = pathToFileURL(path.join(SCRIPTS, "node.mjs")).href;
const RELEASE = pathToFileURL(path.join(SCRIPTS, "release.mjs")).href;
const KINDS = pathToFileURL(path.join(SCRIPTS, "kinds.mjs")).href;
const SOURCE = pathToFileURL(path.join(SCRIPTS, "source.mjs")).href;
const BOARD_PIN = path.resolve(__dirname, "..", "..", "..", "..", "app", "agent_operator", "node.json");
const sha256 = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");

function scratch() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release-node-")));
  return { dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// a tarball of the shape Node's is: node-v<release>-darwin-<chip>/ holding bin/node, LICENSE and a file the build never takes
function tarballOf(dir: string, top: string, files: Record<string, string>): Buffer {
  const tree = path.join(dir, "tree");
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(tree, top, rel)), { recursive: true });
    fs.writeFileSync(path.join(tree, top, rel), text);
  }
  const archive = path.join(dir, "node.tar.gz");
  const made = spawnSync("/usr/bin/tar", ["-czf", archive, "-C", tree, top], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  return fs.readFileSync(archive);
}

test("the pin is the board's own: one file, node.json, which servers download by and the build packs by", async () => {
  const { readNodePins, nodeTarball, NODE_PIN, NODE_HOST } = await import(NODE);
  assert.equal(NODE_PIN, BOARD_PIN);
  const pins = readNodePins();
  assert.deepEqual(pins, JSON.parse(fs.readFileSync(BOARD_PIN, "utf8")));
  assert.match(pins.version, /^22\.\d+\.\d+$/);
  for (const chip of ["arm64", "x64"] as const) {
    const pin = nodeTarball(chip, pins);
    assert.deepEqual(pin, { version: pins.version, chip, key: `darwin-${chip}`, top: `node-v${pins.version}-darwin-${chip}`,
                            file: `node-v${pins.version}-darwin-${chip}.tar.gz`, sha256: pins.sha256[`darwin-${chip}`],
                            url: `${NODE_HOST}v${pins.version}/node-v${pins.version}-darwin-${chip}.tar.gz` });
    assert.equal(pin.url.startsWith("https://nodejs.org/dist/v"), true, "the official place only");
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  }
  assert.notEqual(pins.sha256["darwin-arm64"], pins.sha256["darwin-x64"]);
  assert.throws(() => nodeTarball("arm64", { version: pins.version, sha256: {} }), /pins no tarball for darwin-arm64/);
});

test("a pin that is not a Node 22 release with a SHA-256 for each machine is refused", async () => {
  const { readNodePins } = await import(NODE);
  const s = scratch();
  try {
    const write = (value: unknown) => { const file = path.join(s.dir, "node.json"); fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value)); return file; };
    const sums = { "darwin-arm64": "a".repeat(64) };
    assert.deepEqual(readNodePins(write({ version: "22.1.0", sha256: sums })), { version: "22.1.0", sha256: sums });
    for (const bad of ["not json", { version: "20.1.0", sha256: sums }, { version: "22.1", sha256: sums }, { version: "22.1.0", sha256: {} },
                       { version: "22.1.0", sha256: { x: "short" } }, { sha256: sums }, null])
      assert.throws(() => readNodePins(write(bad as object)), /is not a Node 22 release/, JSON.stringify(bad));
    assert.throws(() => readNodePins(path.join(s.dir, "missing.json")), /is not a Node 22 release/);
  } finally {
    s.done();
  }
});

test("a download is kept only when its SHA-256 is the pin's, a cached file that differs is fetched again, and a stand-in is all a test fetches", async () => {
  const { fetchNode, nodeTarball } = await import(NODE);
  const s = scratch();
  try {
    const good = Buffer.from("the tarball as the pin says");
    const pins = { version: "22.1.0", sha256: { "darwin-arm64": sha256(good), "darwin-x64": "b".repeat(64) } };
    const cache = path.join(s.dir, "cache");
    const asked: string[] = [];
    const fetcher = (bytes: Buffer) => async (url: string) => { asked.push(url); return bytes; };
    // a wrong download is refused and never kept
    await assert.rejects(fetchNode("arm64", { pins, cache, fetcher: fetcher(Buffer.from("another file")) }), /has SHA-256 .*, the pin says .*; refused/);
    assert.deepEqual(fs.existsSync(cache) ? fs.readdirSync(cache) : [], []);
    asked.length = 0;
    // the right one is kept, under the tarball's own name, and asked for at nodejs.org's address
    const file = await fetchNode("arm64", { pins, cache, fetcher: fetcher(good) });
    assert.equal(file, path.join(cache, "node-v22.1.0-darwin-arm64.tar.gz"));
    assert.deepEqual(asked, [nodeTarball("arm64", pins).url]);
    assert.equal(sha256(fs.readFileSync(file)), pins.sha256["darwin-arm64"]);
    // used again with no download while it still matches the pin
    await fetchNode("arm64", { pins, cache, fetcher: fetcher(Buffer.from("never asked")) });
    assert.equal(asked.length, 1);
    // a cached file that no longer matches is fetched again, and one too large is refused
    fs.writeFileSync(file, "damaged in the cache");
    await fetchNode("arm64", { pins, cache, fetcher: fetcher(good) });
    assert.equal(asked.length, 2);
    assert.equal(sha256(fs.readFileSync(file)), pins.sha256["darwin-arm64"]);
    await assert.rejects(fetchNode("x64", { pins, cache, fetcher: async () => ({ length: 200 * 1024 * 1024 }) as Buffer }), /larger than/);
  } finally {
    s.done();
  }
});

test("only bin/node and LICENSE are taken from the tarball, the program executable, and a tarball without either is refused", async () => {
  const { unpackNode, nodeTarball } = await import(NODE);
  const s = scratch();
  try {
    const pins = { version: "22.1.0", sha256: { "darwin-arm64": "a".repeat(64) } };
    const pin = nodeTarball("arm64", pins);
    const archive = path.join(s.dir, pin.file);
    fs.writeFileSync(archive, tarballOf(s.dir, pin.top, { "bin/node": "#!/bin/sh\n", "bin/npm": "an npm", LICENSE: "licence\n", "include/node/node.h": "header", "CHANGELOG.md": "changes" }));
    const dest = path.join(s.dir, "unpacked");
    const got = unpackNode(archive, dest, pin);
    assert.deepEqual(got, { program: path.join(dest, "bin", "node"), licence: path.join(dest, "LICENSE") });
    assert.deepEqual(fs.readdirSync(dest).sort(), ["LICENSE", "bin"]);
    assert.deepEqual(fs.readdirSync(path.join(dest, "bin")), ["node"], "nothing else of the tarball is unpacked");
    assert.equal(fs.statSync(got.program).mode & 0o777, 0o755);
    fs.mkdirSync(path.join(s.dir, "b"));
    fs.writeFileSync(archive, tarballOf(path.join(s.dir, "b"), pin.top, { "bin/node": "x" }));
    assert.throws(() => unpackNode(archive, path.join(s.dir, "again"), pin), /tar could not take bin\/node and LICENSE/);
  } finally {
    s.done();
  }
});

test("a staged Node is for the chip asked for alone, and what the bundle gets is the program, the licence and the pin", async () => {
  const { stageNode, placeNode, nodePlaced, bundlePin, machOArch, NODE_PROGRAM, NODE_BUNDLE_PIN, NODE_LICENCE, NODE_FOLDER } = await import(NODE);
  assert.deepEqual([NODE_PROGRAM, NODE_FOLDER, NODE_BUNDLE_PIN, NODE_LICENCE],
                   ["Contents/Helpers/node", "Contents/Resources/node", "Contents/Resources/node/pin.json", "Contents/Resources/node/LICENSE"]);
  const s = scratch();
  try {
    // a Mach-O program of one chip: a system program thinned to Intel; none is made where this Mac's has no such half
    const intel = path.join(s.dir, "intel");
    const thinned = spawnSync("/usr/bin/lipo", ["/bin/echo", "-thin", "x86_64", "-output", intel], { encoding: "utf8" });
    const thin = thinned.status === 0;
    const body = thin ? fs.readFileSync(intel) : Buffer.from("#!/bin/sh\n");
    const pins = { version: "22.1.0", sha256: { "darwin-arm64": "a".repeat(64), "darwin-x64": "" } };
    const files = { LICENSE: "licence\n" };
    for (const chip of ["arm64", "x64"] as const) {
      const top = `node-v22.1.0-darwin-${chip}`;
      const tree = path.join(s.dir, "tree-" + chip);
      fs.mkdirSync(path.join(tree, top, "bin"), { recursive: true });
      fs.writeFileSync(path.join(tree, top, "bin", "node"), body);
      fs.writeFileSync(path.join(tree, top, "LICENSE"), files.LICENSE);
      const archive = path.join(s.dir, `${chip}.tar.gz`);
      assert.equal(spawnSync("/usr/bin/tar", ["-czf", archive, "-C", tree, top]).status, 0);
      pins.sha256[`darwin-${chip}`] = sha256(fs.readFileSync(archive));
    }
    const fetcher = (chip: string) => async () => fs.readFileSync(path.join(s.dir, `${chip}.tar.gz`));
    const cache = path.join(s.dir, "cache");
    // the program is not for the chip the build is for: refused, naming the chip it is for
    await assert.rejects(stageNode("arm64", path.join(s.dir, "staging"), { pins, cache, fetcher: fetcher("arm64") }), /is for (x86_64|no chip), not for arm64/);
    if (!thin) return;      // nothing to thin on this Mac: the checks above are all there is
    assert.deepEqual(machOArch(intel), ["x86_64"]);
    const staged = await stageNode("x64", path.join(s.dir, "staging"), { pins, cache, fetcher: fetcher("x64") });
    assert.equal(staged.chip, "x64");
    assert.equal(staged.tarballSha256, pins.sha256["darwin-x64"]);
    assert.equal(staged.bytes, body.length);
    assert.ok(staged.gzipBytes > 0 && staged.gzipBytes < staged.bytes);
    assert.deepEqual(bundlePin(staged), { version: "22.1.0", arch: "x64", tarball_sha256: pins.sha256["darwin-x64"] });
    const app = path.join(s.dir, "Facilitator.app");
    placeNode(app, staged);
    assert.deepEqual(fs.readFileSync(path.join(app, NODE_PROGRAM)), body);
    assert.equal(fs.statSync(path.join(app, NODE_PROGRAM)).mode & 0o777, 0o755);
    assert.equal(fs.readFileSync(path.join(app, NODE_LICENCE), "utf8"), "licence\n");
    assert.equal(fs.readFileSync(path.join(app, NODE_BUNDLE_PIN), "utf8"), JSON.stringify(bundlePin(staged)) + "\n");
    // the pin written before signing names the release this checkout pins, which a placed bundle is checked against
    const placed = nodePlaced(app, "x64");
    assert.equal(placed.program && placed.licence, true);
    assert.equal(placed.pin, false, "a pin of another release than this checkout's is not the build's");
  } finally {
    s.done();
  }
});

test("the release signs the Node with the Developer ID, a timestamp when wanted, the hardened runtime, its own identifier and allow-jit alone", async () => {
  const { signNode, codesignArgs, isNodeProgram } = await import(RELEASE);
  const { NODE_ENTITLEMENTS, NODE_PROGRAM } = await import(NODE);
  const { KINDS: kinds } = await import(KINDS);
  const plist = fs.readFileSync(NODE_ENTITLEMENTS, "utf8");
  assert.deepEqual([...plist.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map(m => m[1]), ["com.apple.security.cs.allow-jit"],
                   "allow-jit alone, until a run check proves more necessary");
  assert.doesNotMatch(plist.replace(/<!--[\s\S]*?-->/g, ""), /get-task-allow|disable-library-validation/);
  const s = scratch();
  try {
    const app = path.join(s.dir, "Facilitator.app");
    fs.mkdirSync(path.join(app, "Contents", "Helpers"), { recursive: true });
    fs.writeFileSync(path.join(app, NODE_PROGRAM), "program");
    const calls: string[][] = [];
    const codesign = (args: string[]) => { calls.push(args); return { status: 0, out: "" }; };
    const said = signNode(app, kinds.release, { identity: "Developer ID Application: X", keychain: "/k.keychain-db" }, true, NODE_ENTITLEMENTS, codesign);
    assert.deepEqual(said, { program: NODE_PROGRAM, identifier: "com.theonetrueakash.facilitator.node", entitlements: ["com.apple.security.cs.allow-jit"] });
    assert.deepEqual(calls[0], ["--sign", "Developer ID Application: X", "--force", "--keychain", "/k.keychain-db", "--timestamp", "--options", "runtime",
                                "--entitlements", NODE_ENTITLEMENTS, "--identifier", "com.theonetrueakash.facilitator.node", path.join(app, NODE_PROGRAM)]);
    assert.notEqual(kinds.release.appId + ".node", kinds.release.appId, "its own identifier, not the app's, which no grant of the app's goes to");
    // ad hoc, with no timestamp; nothing else differs
    signNode(app, kinds.release, { identity: "", keychain: "" }, false, NODE_ENTITLEMENTS, codesign);
    assert.deepEqual(calls[1].slice(0, 4), ["--sign", "-", "--force", "--timestamp=none"]);
    assert.ok(calls[1].includes("--identifier"));
    assert.equal(codesignArgs("/f", { identity: "", keychain: "" }, false, "/e").includes("--identifier"), false, "no other file gets an identifier");
    // a failed signature stops the build, and an app with no Node is left as it is
    assert.throws(() => signNode(app, kinds.release, { identity: "", keychain: "" }, false, NODE_ENTITLEMENTS, () => ({ status: 1, out: "refused" })),
                  /Contents\/Helpers\/node could not be signed: refused/);
    fs.rmSync(path.join(app, NODE_PROGRAM));
    assert.equal(signNode(app, kinds.release, { identity: "", keychain: "" }, false, NODE_ENTITLEMENTS, () => { throw new Error("signed"); }), null);
    assert.equal(isNodeProgram(app, path.join(app, NODE_PROGRAM)), true);
    assert.equal(isNodeProgram(app, path.join(app, "Contents", "MacOS", "Facilitator")), false);
  } finally {
    s.done();
  }
});

test("osx-sign leaves the Node alone, and the hardened checks hold it to its own entitlements and identifier", () => {
  const release = fs.readFileSync(path.join(SCRIPTS, "release.mjs"), "utf8");
  assert.match(release, /ignore: \(file\) => leftUnsigned\(file\) \|\| insidePython\(app, file\) \|\| isNodeProgram\(app, file\),/);
  assert.match(release, /nodeSigned = signNode\(app, RELEASE, asked, timestamp, node\);/);
  assert.ok(release.indexOf("nodeSigned = signNode(") < release.indexOf("await sign({"), "the Node is signed before osx-sign runs");
  assert.match(release, /rel === NODE_PROGRAM \? nodeWanted : \[\]\)\.sort\(\)/, "the Node is held to node-entitlements.plist");
  assert.match(release, /results\.nodeIdentifier = nodeIdentifier === `\$\{kind\.appId\}\.node`;/);
  // and the stand-in signature gives the Node no exception the app and Python carry: it loads no code of another team's
  assert.doesNotMatch(release, /NODE_PROGRAM[^\n]*STAND_IN_EXCEPTION/);
});

test("the dotted macOS versions compare as numbers", async () => {
  const { versionAtMost, minosOf } = await import(NODE);
  assert.equal(versionAtMost("13.5", "14.0"), true);
  assert.equal(versionAtMost("14", "14.0"), true);
  assert.equal(versionAtMost("14.0", "14"), true);
  assert.equal(versionAtMost("13.5", "13.5"), true);
  assert.equal(versionAtMost("13.6", "13.5"), false);
  assert.equal(versionAtMost("26.0", "9.9"), false);
  assert.equal(versionAtMost("10.15", "11"), true);
  const echo = minosOf("/bin/echo");
  assert.ok(echo === null || /^\d+(\.\d+)*$/.test(echo), String(echo));
});

test("the scripts a build's check runs on a copy of the program work on a real Node: the JIT, a regular expression, WebAssembly and an adapter's round trip", async () => {
  const { JIT_SCRIPT, ROUND_TRIP_SCRIPT } = await import(NODE);
  const jit = spawnSync(process.execPath, ["-e", JIT_SCRIPT], { encoding: "utf8", timeout: 60000 });
  assert.equal(jit.status, 0, jit.stderr);
  const worked = JSON.parse(jit.stdout);
  assert.equal(worked.found, "abc");
  assert.equal(worked.wasm, 42, "the module's add(20, 22)");
  const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } }) + "\n";
  const round = spawnSync(process.execPath, ["-e", ROUND_TRIP_SCRIPT], { encoding: "utf8", input: request, timeout: 60000 });
  assert.equal(round.status, 0, round.stderr);
  assert.deepEqual(JSON.parse(round.stdout.split("\n")[0]), { jsonrpc: "2.0", id: 1, result: { protocolVersion: 1, agentCapabilities: {} } });
});

test("a placed bundle's check says the Node is missing when it is, and every kind of build stages, places and checks it", async () => {
  const { checkNodeProgram } = await import(NODE);
  const s = scratch();
  try {
    const checked = checkNodeProgram(path.join(s.dir, "Facilitator.app"), "arm64", "12.0");
    assert.equal(checked.results.nodePlaced, false);
    assert.deepEqual(Object.keys(checked.results), ["nodePlaced"], "nothing is run from a bundle with no Node");
  } finally {
    s.done();
  }
  const build = fs.readFileSync(path.join(SCRIPTS, "build.mjs"), "utf8");
  const body = (name: string) => build.slice(build.indexOf(`function ${name}(`), build.indexOf("\n}\n", build.indexOf(`function ${name}(`)));
  for (const name of ["buildTest", "buildRelease", "buildUno"]) {
    const text = body(name);
    assert.match(text, /const node = await stageNodeFor\((arch|"arm64"), staging\);/, name);
    assert.match(text, /placeNodeIn\(packaged, node\);/, name);
    assert.ok(text.indexOf("placeNodeIn(packaged, node);") < text.indexOf("await flipFuses(packaged"), name + ": the Node is in before the fuses and the signature");
  }
  // the checks every kind is held to: placed, the chip, the oldest macOS, and the runs on a copy outside the bundle
  const check = body("check");
  assert.match(check, /const nodeChecked = checkNodeProgram\(app, arch, info\.LSMinimumSystemVersion\);/);
  assert.match(check, /Object\.assign\(results, nodeChecked\.results\);/);
  const checks = fs.readFileSync(path.join(SCRIPTS, "node.mjs"), "utf8");
  for (const key of ["nodePlaced", "nodeChip", "nodeMinimumSystem", "nodeVersion", "nodeJit", "nodeRoundTrip"]) assert.ok(checks.includes(`results.${key} =`), key);
  assert.match(checks, /\["-x86_64", copy, \.\.\.args\]/, "an Intel program is run under Rosetta");
  assert.match(checks, /fs\.copyFileSync\(program, copy/, "the program is run from a copy outside the bundle, never from the bundle");
  // the archive holds no agent host, and the sizes are printed for each chip
  assert.match(build, /!entries\.includes\("\/src\/agent-host\.js"\) && !entries\.includes\("\/src\/agent-shim\.js"\)/);
  assert.match(build, /say\("node placed", \{ chip: staged\.chip, bundle_kb_before: before, bundle_kb_after: kb\(packaged\)/);
});

test("a change to the pin, to how Node is packed or to how it is signed counts in the app's fingerprints", async () => {
  const { SOURCE: files } = await import(SOURCE);
  for (const file of ["app/agent_operator/node.json", "desktop/electron/scripts/node.mjs", "desktop/electron/scripts/node-entitlements.plist"])
    assert.ok(files.includes(file), file);
  for (const file of files) assert.ok(fs.existsSync(path.resolve(__dirname, "..", "..", "..", "..", file)), file + " is named and not there");
});
