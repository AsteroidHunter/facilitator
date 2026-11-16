// the release build script (scripts/release.mjs) and the kinds table it shares with
// build.mjs (scripts/kinds.mjs): test and personal builds unchanged and release under its own ID
// and the hardened runtime, the entitlements, the file names and update file per chip
// from app/release-feed.json, the order of the steps with stand-in commands, the disk
// image's window and background, and the pinned tools. nothing here signs, builds or
// sends anything
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const PROJECT = path.resolve(__dirname, "..", "..");
const SCRIPTS = path.join(PROJECT, "scripts");
const KINDS_MODULE = pathToFileURL(path.join(SCRIPTS, "kinds.mjs")).href;
const RELEASE_MODULE = pathToFileURL(path.join(SCRIPTS, "release.mjs")).href;
const FEED = path.resolve(PROJECT, "..", "..", "app", "release-feed.json");
const BUILT = { source: "a".repeat(64), packages: "b".repeat(64) };

// the shapes release.mjs takes, as its own types file (ts/types/scripts.d.ts) gives them
type Asked = { identity: string; keychain: string };
type Notary = { key: string; keyId: string; issuer: string };
type Step = { step: string; run: boolean; skipped?: string };
type Line = { step: string; [field: string]: unknown };

test("the test and personal builds keep their name, app ID and signing; release has its own ID and the hardened runtime", async () => {
  const { KINDS } = await import(KINDS_MODULE);
  // uno's row is tests/unit/uno-build.test.cts's
  assert.deepEqual(Object.keys(KINDS).sort(), ["owner", "release", "test", "uno"]);
  assert.deepEqual(KINDS.test, { kind: "test", name: "Facilitator", appId: "local.facilitator.app", signing: "plain",
                                 inspect: true, baked: "checkout" });
  assert.deepEqual(KINDS.owner, { kind: "owner", name: "Facilitator", appId: "local.facilitator.app", signing: "plain",
                                  inspect: false, baked: "checkout" });
  assert.deepEqual(KINDS.release, { kind: "release", name: "Facilitator", appId: "com.theonetrueakash.facilitator",
                                    signing: "hardened", inspect: false, baked: "layout" });
});

test("each kind bakes facilitator-app.json as the build always did, and the check tells them apart", async () => {
  const { KINDS, bakedFor, bakedMatches } = await import(KINDS_MODULE);
  // the same bytes as the literals the build wrote before the table
  assert.equal(JSON.stringify(bakedFor(KINDS.test, BUILT)), JSON.stringify({ checkout: null, ...BUILT }));
  assert.equal(JSON.stringify(bakedFor(KINDS.owner, { ...BUILT, extra: 1 }, "/Users/x/facilitator")),
               JSON.stringify({ checkout: "/Users/x/facilitator", source: BUILT.source, packages: BUILT.packages }));
  assert.equal(JSON.stringify(bakedFor(KINDS.release, BUILT)), JSON.stringify({ layout: "app", ...BUILT }));
  assert.equal(bakedMatches(KINDS.test, bakedFor(KINDS.test, BUILT)), true);
  assert.equal(bakedMatches(KINDS.owner, bakedFor(KINDS.owner, BUILT, "/a/checkout")), true);
  assert.equal(bakedMatches(KINDS.release, bakedFor(KINDS.release, BUILT)), true);
  assert.equal(bakedMatches(KINDS.release, bakedFor(KINDS.test, BUILT)), false, "a release with a checkout passed");
  assert.equal(bakedMatches(KINDS.owner, bakedFor(KINDS.owner, BUILT, "relative/path")), false);
  assert.equal(bakedMatches(KINDS.test, { ...bakedFor(KINDS.test, BUILT), port: 8877 }), false, "a baked port passed");
  assert.equal(bakedMatches(KINDS.release, { layout: "app", source: "short" }), false);
});

test("build.mjs takes every name and app ID from the table", () => {
  const build = fs.readFileSync(path.join(SCRIPTS, "build.mjs"), "utf8");
  assert.doesNotMatch(build, /local\.facilitator\.app|com\.theonetrueakash/);
  assert.doesNotMatch(build, /const NAME = |BUNDLE_ID/);
  assert.match(build, /appBundleId: kind\.appId,/);
  assert.match(build, /from "\.\/kinds\.mjs"/);
});

test("the release is signed with allow-jit, Apple Events and the microphone alone, never get-task-allow", () => {
  const plist = fs.readFileSync(path.join(SCRIPTS, "entitlements.plist"), "utf8");
  const keys = [...plist.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map(match => match[1]).sort();
  assert.deepEqual(keys, ["com.apple.security.automation.apple-events", "com.apple.security.cs.allow-jit",
                          "com.apple.security.device.audio-input"]);
  assert.doesNotMatch(plist.replace(/<!--[\s\S]*?-->/g, ""), /get-task-allow|disable-library-validation/);
});

test("the app's Info.plist text names the microphone, and the build checks for it", () => {
  const info = fs.readFileSync(path.join(SCRIPTS, "Info.extra.plist"), "utf8");
  assert.match(info, /<key>NSMicrophoneUsageDescription<\/key>\s*<string>Hold the space bar or the paperclip to talk into a reply box\.<\/string>/);
  const build = fs.readFileSync(path.join(SCRIPTS, "build.mjs"), "utf8");
  assert.match(build, /const USAGE_KEYS = \[[^\]]*"NSMicrophoneUsageDescription"/);
  const release = fs.readFileSync(path.join(SCRIPTS, "release.mjs"), "utf8");
  assert.match(release, /entitlementKeys\(fs\.readFileSync\(ENTITLEMENTS/, "the release checks read the wanted keys from the plist");
});

test("only a Developer ID signature counts as the real one; the stand-in carries the one exception", async () => {
  const { isStandIn, timestampWanted, STAND_IN_EXCEPTION, PYTHON_PROGRAM } = await import(RELEASE_MODULE);
  assert.equal(STAND_IN_EXCEPTION, "com.apple.security.cs.disable-library-validation");
  assert.equal(PYTHON_PROGRAM, "Contents/Resources/python/bin/python3.14");
  assert.equal(isStandIn({ identity: "", keychain: "" }), true);
  assert.equal(isStandIn({ identity: "Facilitator Local", keychain: "" }), true);
  assert.equal(isStandIn({ identity: "3A4612CC4B3DF46BA3D1B4EB097BD130C2E27D2B", keychain: "" }), true);
  assert.equal(isStandIn({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }), false);
  // a secure timestamp with a Developer ID or for notarization, never ad hoc or local
  assert.equal(timestampWanted({ identity: "", keychain: "" }, false), false);
  assert.equal(timestampWanted({ identity: "Facilitator Local", keychain: "" }, false), false);
  assert.equal(timestampWanted({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, false), true);
  assert.equal(timestampWanted({ identity: "anything", keychain: "" }, true), true);
});

test("each chip's files are named from the release feed, and the update file is Squirrel.Mac's", async () => {
  const { releaseNames, updateFileBody, readFeed } = await import(RELEASE_MODULE);
  const feed = readFeed();
  assert.deepEqual(feed, JSON.parse(fs.readFileSync(FEED, "utf8")));
  assert.equal(feed.repository, "AsteroidHunter/facilitator");
  const arm = releaseNames("0.4.60", "arm64");
  assert.deepEqual(arm, {
    tag: "v0.4.60", diskImage: "Facilitator-0.4.60.dmg", zip: "Facilitator-darwin-arm64.zip",
    updateFile: "Facilitator-darwin-arm64.json",
    zipUrl: "https://github.com/AsteroidHunter/facilitator/releases/download/updates/Facilitator-darwin-arm64.zip",
    updateUrl: "https://github.com/AsteroidHunter/facilitator/releases/download/updates/Facilitator-darwin-arm64.json",
  });
  const intel = releaseNames("0.4.60", "x64");
  assert.equal(intel.diskImage, "Facilitator-0.4.60-intel.dmg");
  assert.equal(intel.zip, "Facilitator-darwin-x64.zip");
  assert.equal(intel.updateFile, "Facilitator-darwin-x64.json");
  assert.equal(intel.updateUrl, "https://github.com/AsteroidHunter/facilitator/releases/download/updates/Facilitator-darwin-x64.json");
  // the version must be the plain major.minor.patch Squirrel compares
  for (const odd of ["0.4", "v0.4.60", "0.4.60-beta", ""]) assert.throws(() => releaseNames(odd, "arm64"), /not a release version/);
  assert.throws(() => releaseNames("1.2.3", "arm64", { ...feed, zip: "{unknown}.zip" }), /names \{unknown\}/);
  assert.deepEqual(updateFileBody("0.4.60", "x64", "2026-11-08T12:00:00.000Z"), {
    currentRelease: "0.4.60",
    releases: [{ version: "0.4.60", updateTo: { version: "0.4.60", url: intel.zipUrl, name: "v0.4.60", notes: "",
                                                pub_date: "2026-11-08T12:00:00.000Z" } }],
  });
});

test("a Developer ID build whose Team ID is not the feed's stops the build, and a stand-in is never held to it", async () => {
  const { teamProblem, readFeed } = await import(RELEASE_MODULE);
  const real = { identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" };
  assert.equal(teamProblem(real, "ABCDE12345", "ABCDE12345"), null);
  assert.match(teamProblem(real, "ZZZZZZZZZZ", "ABCDE12345"), /signed by Team ID ZZZZZZZZZZ, not the ABCDE12345 app\/release-feed\.json names/);
  assert.match(teamProblem(real, null, "ABCDE12345"), /Team ID none/);
  assert.match(teamProblem(real, "not set", "ABCDE12345"), /not set/);
  // no Team ID in the feed yet, or a malformed one: a Developer ID build waits for it
  for (const feed of [null, undefined, "", "abcde12345", "ABCDE1234", "ABCDE-2345"])
    assert.match(teamProblem(real, "ABCDE12345", feed), /holds no Team ID/, String(feed));
  // the stand-in, ad hoc or local, has no Team ID and is not held to the feed's
  for (const identity of ["", "Facilitator Local", "3A4612CC4B3DF46BA3D1B4EB097BD130C2E27D2B"])
    assert.equal(teamProblem({ identity, keychain: "" }, null, null), null, identity);
  // the feed file itself carries the field, null until the publisher's Team ID is set
  assert.ok("team_id" in readFeed(), "release-feed.json has no team_id");
  // and the real verify step asks it of the signed app
  const release = fs.readFileSync(path.join(SCRIPTS, "release.mjs"), "utf8");
  assert.match(release, /teamProblem\(asked, checked\.said\.team, readFeed\(\)\.team_id/, "verify does not ask for the Team ID");
});

const NONE = { key: "", keyId: "", issuer: "" };
const ALL = { key: "/keys/AuthKey_TEST.p8", keyId: "KEYID12345", issuer: "issuer-0000-1111" };

test("with no identity the app is signed ad hoc and nothing goes to Apple; an identity alone signs both", async () => {
  const { releasePlan, notaryMissing } = await import(RELEASE_MODULE);
  const runs = (plan: Step[]) => plan.filter(step => step.run).map(step => step.step);
  const skipped = (plan: Step[]): Record<string, string> =>
    Object.fromEntries(plan.filter(step => !step.run).map(step => [step.step, step.skipped || ""]));
  const adhoc: Step[] = releasePlan({ identity: "", keychain: "" }, ALL);
  assert.deepEqual(adhoc.map(step => step.step), ["sign", "verify", "disk image", "sign disk image", "notarize", "staple", "zip",
                                                   "check zip", "gatekeeper", "update file"]);
  assert.deepEqual(runs(adhoc), ["sign", "verify", "disk image", "zip", "check zip", "update file"]);
  assert.match(skipped(adhoc).notarize, /no signing identity/);
  const signedOnly = releasePlan({ identity: "Facilitator Stand-in", keychain: "/k" }, NONE);
  assert.deepEqual(runs(signedOnly), ["sign", "verify", "disk image", "sign disk image", "zip", "check zip", "update file"]);
  assert.equal(skipped(signedOnly).notarize,
               "the notary credentials are not all set (FACILITATOR_NOTARY_KEY, FACILITATOR_NOTARY_KEY_ID, FACILITATOR_NOTARY_ISSUER)");
  assert.deepEqual(Object.keys(skipped(signedOnly)), ["notarize", "staple", "gatekeeper"]);
  const one = releasePlan({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, { ...ALL, issuer: "" });
  assert.match(skipped(one).notarize, /\(FACILITATOR_NOTARY_ISSUER\)$/);
  const full: Step[] = releasePlan({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, ALL);
  assert.deepEqual(runs(full), full.map(step => step.step));
  assert.deepEqual(notaryMissing(ALL), []);
});

// stand-in commands that record what they were asked and return a line
function standIns(calls: string[]) {
  const note = (name: string, value: object = {}) => { calls.push(name); return { stand_in: name, ...value }; };
  return {
    sign: async (app: string, asked: Asked, timestamp: boolean) => note("sign", { timestamp }),
    verify: () => note("verify"),
    diskImage: () => note("disk image"),
    signDiskImage: (dmg: string, asked: Asked, timestamp: boolean) => note("sign disk image", { timestamp }),
    notarize: () => note("notarize"),
    staple: (files: string[]) => note("staple", { files: files.map(file => path.basename(file)) }),
    zip: () => note("zip"),
    checkZip: () => note("check zip"),
    gatekeeper: () => note("gatekeeper"),
    updateFile: (file: string, body: object) => note("update file", { body }),
  };
}

test("the steps run in Apple's order with stand-in commands, each printing one line and no credential", async () => {
  const { runRelease } = await import(RELEASE_MODULE);
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "release-steps-"));
  const job = { arch: "arm64", version: "0.4.60", app: path.join(dist, "Facilitator.app"), dist,
                            diskImage: path.join(dist, "Facilitator-0.4.60.dmg"),
                            zip: path.join(dist, "Facilitator-darwin-arm64.zip"),
                            updateFile: path.join(dist, "Facilitator-darwin-arm64.json"), pubDate: "2026-11-08T12:00:00.000Z" };
  try {
    const cases: [Asked, Notary, string[], boolean][] = [
      [{ identity: "", keychain: "" }, NONE, ["sign", "verify", "disk image", "zip", "check zip", "update file"], false],
      [{ identity: "Facilitator Stand-in", keychain: "/scratch/stand-in.keychain-db" }, NONE,
       ["sign", "verify", "disk image", "sign disk image", "zip", "check zip", "update file"], false],
      [{ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, ALL,
       ["sign", "verify", "disk image", "sign disk image", "notarize", "staple", "zip", "check zip", "gatekeeper", "update file"], true],
    ];
    for (const [asked, notary, wanted, timestamp] of cases) {
      const calls: string[] = [];
      const printed: string[] = [];
      await runRelease(job, asked, notary, standIns(calls), (step: string, value: object) => printed.push(JSON.stringify({ step, ...value })));
      assert.deepEqual(calls, wanted);
      const lines: Line[] = printed.map(text => JSON.parse(text));
      assert.deepEqual(lines.map(line => line.step), ["sign", "verify", "disk image", "sign disk image", "notarize", "staple", "zip",
                                                     "check zip", "gatekeeper", "update file", "files"]);
      for (const line of lines)
        if (!wanted.includes(line.step) && line.step !== "files") assert.match(String(line.skipped), /\w/, `${line.step} skipped without a reason`);
      assert.equal(lines[0].timestamp, timestamp);
      for (const secret of [ALL.key, ALL.keyId, ALL.issuer]) assert.ok(!printed.join("\n").includes(secret), "a credential was printed");
      if (wanted.includes("staple")) assert.deepEqual(lines[5].files, [path.basename(job.diskImage), "Facilitator.app"]);
      const update = lines[9].body as { currentRelease: string; releases: { updateTo: { pub_date: string } }[] };
      assert.equal(update.currentRelease, "0.4.60");
      assert.equal(update.releases[0].updateTo.pub_date, job.pubDate);
      assert.deepEqual((lines[10].files as { name: string }[]).map(file => file.name),
                       ["Facilitator-0.4.60.dmg", "Facilitator-darwin-arm64.zip", "Facilitator-darwin-arm64.json"]);
    }
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

// a PNG's pixels, for the background test: its size, density and rows (filter 0 only)
function readPng(png: Buffer) {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks: Record<string, Buffer[]> = {};
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString("latin1");
    const data = png.subarray(at + 8, at + 8 + length);
    assert.equal(png.readUInt32BE(at + 8 + length), zlib.crc32(png.subarray(at + 4, at + 8 + length)) >>> 0, `${type} CRC`);
    (chunks[type] = chunks[type] || []).push(data);
    at += 12 + length;
  }
  const width = chunks.IHDR[0].readUInt32BE(0);
  const height = chunks.IHDR[0].readUInt32BE(4);
  const rows = zlib.inflateSync(Buffer.concat(chunks.IDAT));
  const pixel = (x: number, y: number) => [0, 1, 2].map(c => rows[y * (width * 3 + 1) + 1 + x * 3 + c]);
  return { width, height, dpi: Math.round(chunks.pHYs[0].readUInt32BE(0) * 0.0254), rows, pixel };
}

test("the disk image background is the pale ground and one grey arrow between the icons, the same every time", async () => {
  const { backgroundPng, DISK_IMAGE, arrowStrokes } = await import(RELEASE_MODULE);
  for (const scale of [1, 2]) {
    const png = backgroundPng(scale);
    assert.deepEqual(png, backgroundPng(scale), "the background changed between two runs");
    const { width, height, dpi, rows, pixel } = readPng(png);
    assert.deepEqual([width, height], DISK_IMAGE.size.map((points: number) => points * scale));
    assert.equal(dpi, 72 * scale);
    for (let y = 0; y < height; y++) assert.equal(rows[y * (width * 3 + 1)], 0);
    const hex = (rgb: number[]) => "#" + rgb.map(v => v.toString(16).padStart(2, "0")).join("");
    assert.equal(hex(pixel(0, 0)), DISK_IMAGE.ground);
    const [from, y, to] = arrowStrokes()[0];
    assert.equal(hex(pixel(Math.floor(((from + to) / 2) * scale), Math.floor(y * scale))), DISK_IMAGE.ink);
    // every pixel is the ground, the ink or a blend of the two: greys, nothing purple; and
    // the arrow stays in the gap between the two icons
    const half = DISK_IMAGE.iconSize / 2;
    let ink = 0;
    const odd: string[] = [];
    for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
      const [r, g, b] = pixel(px, py);
      if (!(Math.abs(r - g) <= 1 && b - r >= 0 && b - r <= 5)) odd.push(`${px},${py} ${hex([r, g, b])}`);
      if (r >= 0xf5) continue;
      ink++;
      if (px / scale <= DISK_IMAGE.app[0] + half || px / scale >= DISK_IMAGE.applications[0] - half) odd.push(`ink at ${px},${py}`);
    }
    assert.deepEqual(odd.slice(0, 5), []);
    assert.ok(ink > 0);
  }
});

test("the disk image holds the app on the left and the link to Applications on the right, in a window the background fills", async () => {
  const { diskImageSettings, DISK_IMAGE } = await import(RELEASE_MODULE);
  const settings = diskImageSettings("/nowhere/Facilitator.app", "/out/Facilitator-0.4.60.dmg", "/staging/background.png");
  assert.equal(settings.volume_name, "Facilitator");
  assert.deepEqual(settings.files, [["/nowhere/Facilitator.app", "Facilitator.app"]]);
  assert.deepEqual(settings.symlinks, { Applications: "/Applications" });
  assert.deepEqual(settings.icon_locations, { "Facilitator.app": DISK_IMAGE.app, Applications: DISK_IMAGE.applications });
  assert.ok(DISK_IMAGE.app[0] < DISK_IMAGE.applications[0] && DISK_IMAGE.app[1] === DISK_IMAGE.applications[1]);
  assert.deepEqual(settings.window_rect[1], DISK_IMAGE.size, "the window is not the background's size");
  assert.equal(settings.icon, null, "an app with no icon file still named one");
  assert.equal(settings.format, "ULFO");
  for (const bar of ["show_status_bar", "show_tab_view", "show_toolbar", "show_pathbar", "show_sidebar"] as const)
    assert.equal(settings[bar], false);
});

test("only Mach-O files are signed one by one; everything else is sealed by the bundle", async () => {
  const { isMachO, leftUnsigned } = await import(RELEASE_MODULE);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-macho-"));
  try {
    const code = path.join(dir, "module.so");
    fs.writeFileSync(code, Buffer.concat([Buffer.from("cffaedfe", "hex"), Buffer.alloc(60)]));
    const universal = path.join(dir, "both");
    fs.writeFileSync(universal, Buffer.concat([Buffer.from("cafebabe", "hex"), Buffer.alloc(60)]));
    const bytecode = path.join(dir, "module.cpython-314.pyc");
    fs.writeFileSync(bytecode, Buffer.from([0x2b, 0x0e, 0x0d, 0x0a, 0, 0, 0, 0]));
    fs.writeFileSync(path.join(dir, "tiny"), "ab");
    fs.mkdirSync(path.join(dir, "Helper.app"));
    assert.equal(isMachO(code), true);
    assert.equal(isMachO(universal), true);
    assert.equal(leftUnsigned(code), false);
    assert.equal(leftUnsigned(bytecode), true);
    assert.equal(leftUnsigned(path.join(dir, "tiny")), true);
    assert.equal(leftUnsigned(path.join(dir, "Helper.app")), false, "a bundle was left out of signing");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the signing and disk image tools are pinned: osx-sign exactly, dmgbuild and its libraries by hash", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT, "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.join(PROJECT, "package-lock.json"), "utf8"));
  assert.equal(pkg.devDependencies["@electron/osx-sign"], "2.7.2");
  assert.equal(lock.packages[""].devDependencies["@electron/osx-sign"], "2.7.2");
  assert.equal(lock.packages["node_modules/@electron/osx-sign"].version, "2.7.2");
  assert.equal(pkg.scripts.release, "node scripts/release.mjs");
  const requirements = fs.readFileSync(path.join(SCRIPTS, "requirements-dmg.txt"), "utf8");
  const pins: Record<string, string[]> = {};
  let current = "";
  for (const line of requirements.split("\n")) {
    if (line.startsWith("#") || !line.trim()) continue;
    const named = /^([A-Za-z0-9_.-]+)==(\S+)/.exec(line);
    if (named) { current = named[1]; pins[current] = []; continue; }
    const hash = /--hash=sha256:([0-9a-f]{64})/.exec(line);
    assert.ok(hash && current, `an unpinned line: ${line}`);
    pins[current].push(hash[1]);
  }
  assert.deepEqual(Object.keys(pins).sort(), ["dmgbuild", "ds-store", "mac-alias"]);
  for (const [name, hashes] of Object.entries(pins)) assert.equal(hashes.length, 1, `${name} has no hash`);
});

test("a change to the release scripts or the entitlements counts in the app's fingerprints", async () => {
  const { SOURCE } = await import(pathToFileURL(path.join(SCRIPTS, "source.mjs")).href);
  for (const file of ["kinds.mjs", "release.mjs", "entitlements.plist", "node.mjs", "node-entitlements.plist"])
    assert.ok(SOURCE.includes(`desktop/electron/scripts/${file}`), `${file} is not fingerprinted`);
});
