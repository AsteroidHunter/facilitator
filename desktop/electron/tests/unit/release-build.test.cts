// the release build script (scripts/release.mjs) and the kinds table it shares with
// build.mjs (scripts/kinds.mjs): the test build unchanged and release under its own ID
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
type Notary = { key: string; keyId: string; issuer: string; appleId?: string; password?: string; teamId?: string };
type Step = { step: string; run: boolean; skipped?: string };
type Line = { step: string; [field: string]: unknown };

test("the test build keeps its name, app ID and signing; release has its own ID and the hardened runtime", async () => {
  const { KINDS } = await import(KINDS_MODULE);
  // uno's row is tests/unit/uno-build.test.cts's
  assert.deepEqual(Object.keys(KINDS).sort(), ["release", "test", "uno"]);
  assert.deepEqual(KINDS.test, { kind: "test", name: "Facilitator", appId: "local.facilitator.app", signing: "plain",
                                 inspect: true, baked: "checkout" });
  assert.deepEqual(KINDS.release, { kind: "release", name: "Facilitator", appId: "com.theonetrueakash.facilitator",
                                    signing: "hardened", inspect: false, baked: "layout" });
});

test("each kind bakes facilitator-app.json as the build always did, and the check tells them apart", async () => {
  const { KINDS, bakedFor, bakedMatches } = await import(KINDS_MODULE);
  // the same bytes as the literals the build wrote before the table
  assert.equal(JSON.stringify(bakedFor(KINDS.test, BUILT)), JSON.stringify({ checkout: null, ...BUILT }));
  assert.equal(JSON.stringify(bakedFor(KINDS.release, BUILT)), JSON.stringify({ layout: "app", ...BUILT }));
  assert.equal(bakedMatches(KINDS.test, bakedFor(KINDS.test, BUILT)), true);
  assert.equal(bakedMatches(KINDS.release, bakedFor(KINDS.release, BUILT)), true);
  assert.equal(bakedMatches(KINDS.release, bakedFor(KINDS.test, BUILT)), false, "a release with a checkout passed");
  // the test build bakes no folder: a path in a test build's file is refused
  assert.equal(bakedMatches(KINDS.test, { ...bakedFor(KINDS.test, BUILT), checkout: "/a/checkout" }), false);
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

test("a release stops unless the app's own update address is the one its update file is published at", async () => {
  const { feedProblem, readFeed } = await import(RELEASE_MODULE);
  const feed = readFeed();
  const folder = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "feed-check-"));
  const put = (text: string | null) => {
    const file = path.join(folder, "Contents", "Resources", "board", "app", "release-feed.json");
    fs.rmSync(path.join(folder, "Contents"), { recursive: true, force: true });
    if (text !== null) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
  };
  try {
    for (const arch of ["arm64", "x64"]) {
      put(JSON.stringify(feed));
      assert.equal(feedProblem(folder, "0.4.60", arch), null, `${arch}: the bundled feed gives the published address`);
      put(JSON.stringify({ ...feed, update_tag: "other" }));
      assert.match(feedProblem(folder, "0.4.60", arch), /update address is .*\/other\/.*published at .*\/updates\//);
      put(JSON.stringify({ ...feed, update_address: undefined }));
      assert.match(feedProblem(folder, "0.4.60", arch), /update address is none/);
      put("{ not json");
      assert.match(feedProblem(folder, "0.4.60", arch), /update address is none/);
      put(null);
      assert.match(feedProblem(folder, "0.4.60", arch), /update address is none/);
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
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
  // the feed file itself carries the field, the publisher's Team ID
  assert.ok("team_id" in readFeed(), "release-feed.json has no team_id");
  // and the real verify step asks it of the signed app
  const release = fs.readFileSync(path.join(SCRIPTS, "release.mjs"), "utf8");
  assert.match(release, /teamProblem\(asked, checked\.said\.team, readFeed\(\)\.team_id/, "verify does not ask for the Team ID");
});

const NONE = { key: "", keyId: "", issuer: "" };
const ALL = { key: "/keys/AuthKey_TEST.p8", keyId: "KEYID12345", issuer: "issuer-0000-1111" };
const APPLE = { key: "", keyId: "", issuer: "", appleId: "dev@example.com", password: "abcd-efgh-ijkl-mnop", teamId: "TEAM123456" };
const NOT_SET = "the notary credentials are not all set (the key login needs FACILITATOR_NOTARY_KEY, FACILITATOR_NOTARY_KEY_ID, " +
  "FACILITATOR_NOTARY_ISSUER; the Apple ID login needs FACILITATOR_NOTARY_APPLE_ID, FACILITATOR_NOTARY_PASSWORD, FACILITATOR_NOTARY_TEAM_ID)";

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
  assert.equal(skipped(signedOnly).notarize, NOT_SET);
  assert.deepEqual(Object.keys(skipped(signedOnly)), ["notarize", "staple", "gatekeeper"]);
  const one = releasePlan({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, { ...ALL, issuer: "" });
  assert.match(skipped(one).notarize, /\(the key login needs FACILITATOR_NOTARY_ISSUER; the Apple ID login needs /);
  const full: Step[] = releasePlan({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, ALL);
  assert.deepEqual(runs(full), full.map(step => step.step));
  assert.deepEqual(notaryMissing(ALL), []);
  // an Apple ID, its app-specific password and a Team ID notarize as the key does
  const byAppleId: Step[] = releasePlan({ identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, APPLE);
  assert.deepEqual(runs(byAppleId), byAppleId.map(step => step.step));
  assert.deepEqual(notaryMissing(APPLE), []);
});

test("the key logs in when its three values are set, the Apple ID when they are not, and each builds notarytool's own arguments", async () => {
  const { notaryFrom, notaryLogin, notaryArguments } = await import(RELEASE_MODULE);
  assert.equal(notaryLogin(ALL), "key");
  assert.deepEqual(notaryArguments(ALL), ["--key", ALL.key, "--key-id", ALL.keyId, "--issuer", ALL.issuer]);
  assert.equal(notaryLogin(APPLE), "appleId");
  assert.deepEqual(notaryArguments(APPLE), ["--apple-id", APPLE.appleId, "--password", APPLE.password, "--team-id", APPLE.teamId]);
  // both sets whole: the key is used, as before
  const both: Notary = { ...ALL, appleId: APPLE.appleId, password: APPLE.password, teamId: APPLE.teamId };
  assert.equal(notaryLogin(both), "key");
  assert.ok(!notaryArguments(both).includes("--password") && !notaryArguments(both).includes(APPLE.password));
  // a key set that is not whole gives way to a whole Apple ID set, and a whole key set to nothing else
  assert.equal(notaryLogin({ ...both, issuer: "" }), "appleId");
  assert.equal(notaryLogin({ ...both, password: "" }), "key");
  // the environment's names
  assert.deepEqual(notaryFrom({ FACILITATOR_NOTARY_APPLE_ID: "a@b.c", FACILITATOR_NOTARY_PASSWORD: "pw", FACILITATOR_NOTARY_TEAM_ID: "T1" }),
                   { key: "", keyId: "", issuer: "", appleId: "a@b.c", password: "pw", teamId: "T1" });
  assert.deepEqual(notaryFrom({ FACILITATOR_NOTARY_KEY: "/k.p8", FACILITATOR_NOTARY_KEY_ID: "K", FACILITATOR_NOTARY_ISSUER: "I" }),
                   { key: "/k.p8", keyId: "K", issuer: "I", appleId: "", password: "", teamId: "" });
  assert.deepEqual(notaryFrom({}), { key: "", keyId: "", issuer: "", appleId: "", password: "", teamId: "" });
});

test("when neither set is whole, notarizing stops with a message naming what is missing, before any command runs", async () => {
  const { notaryArguments, notaryMissing, submitForNotarization } = await import(RELEASE_MODULE);
  assert.throws(() => notaryArguments(NONE), { message: NOT_SET });
  const ran: string[][] = [];
  const runner = (cmd: string, args: string[]) => { ran.push([cmd, ...args]); return { status: 0, out: "" }; };
  assert.throws(() => submitForNotarization("/x/Facilitator.dmg", NONE, runner), { message: NOT_SET });
  // an Apple ID without its password, and a key without its issuer: each names what it lacks, for both logins
  const noPassword = { ...APPLE, password: "" };
  assert.throws(() => submitForNotarization("/x/Facilitator.dmg", noPassword, runner),
                /the key login needs FACILITATOR_NOTARY_KEY, FACILITATOR_NOTARY_KEY_ID, FACILITATOR_NOTARY_ISSUER; the Apple ID login needs FACILITATOR_NOTARY_PASSWORD\)$/);
  assert.throws(() => notaryArguments({ ...ALL, issuer: "" }), /the key login needs FACILITATOR_NOTARY_ISSUER; the Apple ID login needs FACILITATOR_NOTARY_APPLE_ID, /);
  assert.deepEqual(ran, []);
  assert.deepEqual(notaryMissing(noPassword), ["FACILITATOR_NOTARY_KEY", "FACILITATOR_NOTARY_KEY_ID", "FACILITATOR_NOTARY_ISSUER",
                                              "FACILITATOR_NOTARY_PASSWORD"]);
});

test("a release that must be notarized stops, before the app is even looked for, when neither login is whole", async () => {
  const { releasePlan, mustNotarize } = await import(RELEASE_MODULE);
  const developer = { identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" };
  assert.throws(() => mustNotarize(releasePlan(developer, NONE)), { message: "this release must be notarized and would not be: " + NOT_SET });
  assert.throws(() => mustNotarize(releasePlan(developer, { ...APPLE, teamId: "" })), /would not be: .*the Apple ID login needs FACILITATOR_NOTARY_TEAM_ID\)$/);
  assert.throws(() => mustNotarize(releasePlan({ identity: "", keychain: "" }, ALL)), /would not be: no signing identity/);
  mustNotarize(releasePlan(developer, ALL));
  mustNotarize(releasePlan(developer, APPLE));
  // the script itself: with --must-notarize it stops on the missing login before it looks for the app; without, it
  // gets as far as the app (which is not there)
  const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
  const env: NodeJS.ProcessEnv = { ...process.env, FACILITATOR_SIGN_IDENTITY: developer.identity };
  for (const name of Object.keys(env)) if (name.startsWith("FACILITATOR_NOTARY_")) delete env[name];
  const absent = path.join(os.tmpdir(), "no-such-release", "Facilitator.app");
  const script = path.join(SCRIPTS, "release.mjs");
  const said = (extra: string[]) => {
    const done = spawnSync(process.execPath, [script, "--arch", "arm64", "--app", absent, ...extra], { encoding: "utf8", env });
    return { status: done.status, lines: done.stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) };
  };
  const stopped = said(["--must-notarize"]);
  assert.equal(stopped.status, 1);
  assert.deepEqual(stopped.lines, [{ step: "error", error: "this release must be notarized and would not be: " + NOT_SET }]);
  const ran = said([]);
  assert.equal(ran.status, 1);
  assert.match(String(ran.lines[0] && ran.lines[0].error), /^no app at /);
});

test("notarytool is asked to submit and to log with the login given, and the password is never in what is printed or thrown", async () => {
  const { submitForNotarization, withoutPassword } = await import(RELEASE_MODULE);
  const dmg = "/x/Facilitator-0.4.60.dmg";
  const accepted = JSON.stringify({ id: "11111111-2222", status: "Accepted", message: "Processing complete" });
  for (const [notary, flags, unwanted] of [
    [ALL, ["--key", ALL.key, "--key-id", ALL.keyId, "--issuer", ALL.issuer], ["--apple-id", "--password", "--team-id"]],
    [APPLE, ["--apple-id", APPLE.appleId, "--password", APPLE.password, "--team-id", APPLE.teamId], ["--key", "--key-id", "--issuer"]],
  ] as [Notary, string[], string[]][]) {
    // accepted: one submit, the answer's id and status, nothing more
    const ran: string[][] = [];
    const ok = submitForNotarization(dmg, notary, (cmd: string, args: string[]) => { ran.push([cmd, ...args]); return { status: 0, out: accepted }; });
    assert.deepEqual(ran, [["/usr/bin/xcrun", "notarytool", "submit", dmg, ...flags, "--wait", "--output-format", "json"]]);
    assert.deepEqual(ok, { id: "11111111-2222", status: "Accepted" });
    for (const flag of unwanted) assert.ok(!ran[0].includes(flag), `${flag} passed with the other login`);
  }
  // rejected: the log is fetched with the same login, and whatever notarytool echoed of the password is taken out,
  // whether the Apple ID logs in or the key does (both sets given)
  const both: Notary = { ...ALL, appleId: APPLE.appleId, password: APPLE.password, teamId: APPLE.teamId };
  for (const [notary, flags] of [
    [APPLE, ["--apple-id", APPLE.appleId, "--password", APPLE.password, "--team-id", APPLE.teamId]],
    [both, ["--key", ALL.key, "--key-id", ALL.keyId, "--issuer", ALL.issuer]],
  ] as [Notary, string[]][]) {
    const asked: string[][] = [];
    const echoing = (cmd: string, args: string[]) => {
      asked.push([cmd, ...args]);
      const said = args.includes("log") ? `log: rejected, the password ${APPLE.password} was seen`
                                        : JSON.stringify({ id: "11111111-2222", status: "Invalid", message: `not accepted, password ${APPLE.password}` });
      return { status: args.includes("log") ? 0 : 1, out: said };
    };
    let thrown = "";
    try { submitForNotarization(dmg, notary, echoing); } catch (error) { thrown = String((error as Error).message); }
    assert.match(thrown, /^notarization ended Invalid: not accepted, password <password> log: rejected, the password <password> was seen$/);
    assert.deepEqual(asked.map(call => call[2]), ["submit", "log"]);
    assert.deepEqual(asked[1], ["/usr/bin/xcrun", "notarytool", "log", "11111111-2222", ...flags]);
    assert.ok(!thrown.includes(APPLE.password), "the password is in the error");
    // no answer at all: the raw output is what is thrown, and it is cleaned too
    let silent = "";
    try { submitForNotarization(dmg, notary, () => ({ status: 1, out: `Error: bad login ${APPLE.password}` })); } catch (error) { silent = String((error as Error).message); }
    assert.match(silent, /^notarization ended with no answer: Error: bad login <password>\s*$/);
  }
  assert.equal(withoutPassword(`x ${APPLE.password} y ${APPLE.password}`, APPLE), "x <password> y <password>");
  assert.equal(withoutPassword("nothing to take out", ALL), "nothing to take out");
});

test("a release that notarizes by Apple ID prints every step, and no line holds the password", async () => {
  const { runRelease } = await import(RELEASE_MODULE);
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "release-apple-id-"));
  const job = { arch: "arm64", version: "0.4.60", app: path.join(dist, "Facilitator.app"), dist,
                diskImage: path.join(dist, "Facilitator-0.4.60.dmg"), zip: path.join(dist, "Facilitator-darwin-arm64.zip"),
                updateFile: path.join(dist, "Facilitator-darwin-arm64.json"), pubDate: "2026-11-08T12:00:00.000Z" };
  try {
    const calls: string[] = [];
    const printed: string[] = [];
    const given: Notary[] = [];
    const tools = { ...standIns(calls), notarize: (_dmg: string, notary: Notary) => { given.push(notary); return note(calls, "notarize"); } };
    await runRelease(job, { identity: "Developer ID Application: A Person (ABCDE12345)", keychain: "" }, APPLE, tools,
                     (step: string, value: object) => printed.push(JSON.stringify({ step, ...value })));
    assert.deepEqual(calls, ["sign", "verify", "disk image", "sign disk image", "notarize", "staple", "zip", "check zip", "gatekeeper", "update file"]);
    assert.deepEqual(given, [APPLE]);
    assert.ok(!printed.join("\n").includes(APPLE.password), "the password was printed");
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

test("the release job reads the Apple ID's three secrets from the environment into the signing step alone, and writes none to disk", () => {
  const workflow = fs.readFileSync(path.resolve(PROJECT, "..", "..", ".github", "workflows", "release.yml"), "utf8");
  const code = workflow.split("\n").filter(line => !/^\s*#/.test(line)).join("\n");
  const steps = code.split(/^ {6}- name: /m);
  const names = ["FACILITATOR_NOTARY_APPLE_ID", "FACILITATOR_NOTARY_PASSWORD", "FACILITATOR_NOTARY_TEAM_ID"];
  const sign = steps.find(step => step.startsWith("Sign, notarize and package both chips")) || "";
  for (const name of names) {
    assert.equal(code.split(`secrets.${name}`).length - 1, 1, `${name} is read in one place`);
    assert.ok(sign.includes(`${name}: \${{ secrets.${name} }}`), `${name} is an environment variable of the signing step`);
  }
  assert.ok(!/GITHUB_ENV[^\n]*(APPLE_ID|NOTARY_PASSWORD|TEAM_ID)|(APPLE_ID|NOTARY_PASSWORD|TEAM_ID)[^\n]*GITHUB_ENV/.test(code), "one of them goes to later steps");
  assert.ok(!/>\s*"?\$RUNNER_TEMP[^\n]*(APPLE_ID|NOTARY_PASSWORD|TEAM_ID)|(APPLE_ID|NOTARY_PASSWORD|TEAM_ID)[^\n]*>\s*"?\$RUNNER_TEMP/.test(code), "one of them is written to a file");
  // the key file is written only when its secret is set
  const keyStep = steps.find(step => step.startsWith("Write the notary key")) || "";
  assert.match(keyStep, /if \[ -z "\$NOTARY_KEY" \]; then[\s\S]*exit 0[\s\S]*fi[\s\S]*notary-key\.p8/);
  // a real release (not a practice run) must be notarized, and the signing step, which comes before any draft, says so
  assert.match(sign, /if \[ "\$PRACTICE" = "false" \]; then must="--must-notarize"; fi/);
  assert.match(sign, /run release -- --arch "\$arch" --app "[^"\n]+" \$\{must:\+"\$must"\} 2>&1 \| awk -v tag="\[\$arch\]"/);
  // the two chips are signed and notarized side by side in this one step: two background runs, each log line
  // tagged with its chip, and the step fails when either fails
  assert.match(sign, /release_chip arm64 &\n\s+arm64_pid=\$!\n\s+release_chip x64 &\n\s+x64_pid=\$!/);
  assert.match(sign, /wait "\$arm64_pid" \|\| [^\n]*failed=1[^\n]*\n\s+wait "\$x64_pid" \|\| [^\n]*failed=1[^\n]*\n\s+exit "\$failed"/);
  assert.equal(sign.split("npm --prefix desktop/electron run release").length - 1, 1, "one place runs release");
  const order = steps.map(step => step.split("\n")[0]);
  const signAt = order.indexOf("Sign, notarize and package both chips");
  const drafts = order.map((name, at) => ({ name, at })).filter(({ name }) => /draft/i.test(name) && !/^Delete/.test(name));
  assert.ok(signAt > 0 && drafts.length === 3, "the signing step and the three steps that make drafts");
  for (const { name, at } of drafts) assert.ok(at > signAt, `${name} comes before the signing step`);
});

test("the release job makes data/.venv, which the icon scripts run on, before the build step", () => {
  const workflow = fs.readFileSync(path.resolve(PROJECT, "..", "..", ".github", "workflows", "release.yml"), "utf8");
  const code = workflow.split("\n").filter(line => !/^\s*#/.test(line)).join("\n");
  const steps = code.split(/^ {6}- name: /m);
  const order = steps.map(step => step.split("\n")[0]);
  const made = order.indexOf("Make the build's Python (data/.venv)");
  const build = order.indexOf("Build the app for both chips (no identity yet)");
  assert.ok(made > 0 && build > made, "the Python is made before the build step");
  assert.match(steps[made], /uv venv --managed-python --python 3\.14 data\/\.venv\n/);
  // build.mjs runs the icon scripts on exactly that path
  const buildScript = fs.readFileSync(path.join(SCRIPTS, "build.mjs"), "utf8");
  assert.match(buildScript, /const PYTHON = path\.join\(WORKTREE, "data", "\.venv", "bin", "python3"\);/);
});

test("the release job builds the two chips side by side after one image step, each chip in staging folders of its own", () => {
  const workflow = fs.readFileSync(path.resolve(PROJECT, "..", "..", ".github", "workflows", "release.yml"), "utf8");
  const code = workflow.split("\n").filter(line => !/^\s*#/.test(line)).join("\n");
  const steps = code.split(/^ {6}- name: /m);
  const order = steps.map(step => step.split("\n")[0]);
  const build = steps[order.indexOf("Build the app for both chips (no identity yet)")];
  assert.match(build, /run build:images\n/);
  assert.ok(build.indexOf("build:images") < build.indexOf("build_chip arm64 &"), "the images are made first");
  assert.match(build, /run build:release -- --arch "\$arch" 2>&1 \| awk -v tag="\[\$arch\]"/);
  assert.match(build, /build_chip arm64 &\n\s+arm64_pid=\$!\n\s+build_chip x64 &\n\s+x64_pid=\$!/);
  assert.match(build, /wait "\$arm64_pid" \|\| [^\n]*failed=1[^\n]*\n\s+wait "\$x64_pid" \|\| [^\n]*failed=1[^\n]*\n\s+exit "\$failed"/);
  // still before the keychain exists
  assert.ok(order.indexOf("Build the app for both chips (no identity yet)") < order.indexOf("Put the certificate in a temporary keychain"));
  // build.mts: the setup and board copies of a release build are in the chip's own staging folder
  const buildScript = fs.readFileSync(path.join(SCRIPTS, "build.mjs"), "utf8");
  assert.ok(!/const SETUP_STAGE\b/.test(buildScript), "no setup folder shared by the chips");
  assert.match(buildScript, /await pack\(RELEASE, arch, bakedFile, path\.join\(here, "node-pty"\), path\.join\(here, "setup"\), packagerOut\)/);
  assert.match(buildScript, /const board = path\.join\(here, "board"\);/);
  assert.ok(!/path\.join\(staging, "board"\)/.test(buildScript), "no board folder shared by the chips");
  // the packager empties $TMPDIR/electron-packager whole at the start of a run: each chip's packager has a temp folder of its own, beside its setup folder
  assert.match(buildScript, /const tmpdir = path\.join\(path\.dirname\(setupStage\), "packager-tmp"\);/);
  assert.match(buildScript, /\n    tmpdir,\n/);
  // the Python archive cache is written temp-file-then-rename, so no download removes the cached file first
  const pythonScript = fs.readFileSync(path.join(SCRIPTS, "python.mjs"), "utf8");
  assert.match(pythonScript, /fs\.renameSync\(part, file\)/);
  assert.ok(!/fs\.rmSync\(file, \{ force: true \}\);\n\s+const got = await fetch/.test(pythonScript), "no removal of the cached archive before a download");
});

test("the release job's Intel check fetches and hashes only the Intel zip, and keeps spctl, the imports and the start check", () => {
  const workflow = fs.readFileSync(path.resolve(PROJECT, "..", "..", ".github", "workflows", "release.yml"), "utf8");
  const code = workflow.split("\n").filter(line => !/^\s*#/.test(line)).join("\n");
  const intel = code.slice(code.indexOf("\n  intel-check:"), code.indexOf("\n  feed:"));
  assert.match(intel, /staging\.py download [^\n]*--dir files Facilitator-darwin-x64\.zip\n/);
  assert.match(intel, /grep -F ' Facilitator-darwin-x64\.zip' > files\/SHA256SUMS/);
  assert.match(intel, /shasum -a 256 -c SHA256SUMS/);
  assert.match(intel, /spctl --assess --type execute --verbose=4/);
  assert.match(intel, /import uvicorn, starlette/);
  assert.match(intel, /start-check\.mjs --app/);
  assert.ok(!/codesign --verify/.test(intel) && !/stapler validate/.test(intel), "the deep verify or the stapler check is repeated");
});

// stand-in commands that record what they were asked and return a line
function note(calls: string[], name: string, value: object = {}) { calls.push(name); return { stand_in: name, ...value }; }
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

test("the two chips' disk images are written one at a time, by a lock under out/ that a dead owner does not hold", async () => {
  const { spawn }: typeof import("node:child_process") = require("node:child_process");
  const lock = path.join(PROJECT, "out", ".disk-image.lock");
  fs.rmSync(lock, { recursive: true, force: true });
  // each process holds the lock for 700 ms and reports when it had it
  const code = `const { whileAlone } = await import(${JSON.stringify(RELEASE_MODULE)});
    const span = whileAlone(() => { const start = Date.now(); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700); return [start, Date.now()]; });
    console.log(JSON.stringify(span));`;
  const one = () => new Promise<number[]>((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", chunk => { out += chunk; });
    child.on("close", status => (status === 0 ? resolve(JSON.parse(out)) : reject(new Error("a disk image process failed: " + status))));
  });
  const [first, second] = (await Promise.all([one(), one()])).sort((a, b) => a[0] - b[0]);
  assert.ok(second[0] >= first[1], "the second disk image waited for the first");
  assert.ok(!fs.existsSync(lock), "the lock is gone afterwards");
  // a lock left by a process that is gone is taken over
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, "pid"), "2147483646");
  await one();
  assert.ok(!fs.existsSync(lock));
  // the build holds it only around dmgbuild
  const releaseScript = fs.readFileSync(path.join(SCRIPTS, "release.mjs"), "utf8");
  assert.match(releaseScript, /const built = whileAlone\(\(\) => run\(python, \["-I", "-c", code, settings\]/);
});
