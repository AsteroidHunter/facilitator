// the release files for one chip: release.mjs --arch arm64|x64 [--app <Facilitator.app>]
// [--must-notarize]. it starts from the release build (out/release-<arch>/Facilitator.app, from
// build.mjs release), or from the app --app names, such as one built unsigned on
// another machine, copies it into out/dist-<arch>/ and makes every file there, in
// Apple's order: the app signed inside out with the hardened runtime; the disk image
// people download, holding the app and a link to Applications; the disk image signed;
// the disk image sent to Apple's notary service, which makes a ticket for it and for
// the app inside; the ticket stapled to both; the stapled app zipped for the app's
// updater (a zip cannot be stapled, so it is made from the stapled app); Gatekeeper's
// own checks of both; and the update file the updater reads. each step prints one JSON
// line, as the build does. the credentials come from the environment and are never
// printed:
//   FACILITATOR_SIGN_IDENTITY  the signing identity (for a release, a Developer ID
//                              Application certificate); unset signs ad hoc
//   FACILITATOR_SIGN_KEYCHAIN  the keychain holding it, when it is not on the search list
//   FACILITATOR_NOTARY_KEY, FACILITATOR_NOTARY_KEY_ID, FACILITATOR_NOTARY_ISSUER
//                              an App Store Connect API key file, its key ID and its
//                              issuer ID; all three, with an identity, notarize
//   FACILITATOR_NOTARY_APPLE_ID, FACILITATOR_NOTARY_PASSWORD, FACILITATOR_NOTARY_TEAM_ID
//                              an Apple ID, its app-specific password and the Team ID;
//                              all three, with an identity, notarize when the key's
//                              three are not all set (the key is used when they are)
// a missing credential skips the steps that need it, with one line saying so; with
// --must-notarize (the release job's real releases) a build that would not be notarized
// stops instead, with that line as its error, before the app is copied or anything is
// made. the file names and the addresses they are published at come from app/release-feed.json,
// which the board reads too. build.mjs signs the release build with signHardened and
// checks it with hardenedChecks, and the unit tests read the plan and the names, so
// only a run of this file itself makes a release
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ELECTRON_VERSION, PROJECT, WORKTREE, parseArch } from "./env.mjs";
import { KINDS } from "./kinds.mjs";
import { LIPO_ARCH, PYTHON_LIST, PYTHON_MINOR, UV_CACHE, binOf, fetchPython, findUv, hostChip, machOArchs, pythonList } from "./python.mjs";
import { NODE_ENTITLEMENTS, NODE_PROGRAM } from "./node.mjs";

export const RELEASE = KINDS.release;
const OUT = path.join(PROJECT, "out");
export const ENTITLEMENTS = path.join(PROJECT, "scripts", "entitlements.plist");
// the disk image tool: dmgbuild and its two libraries, pinned with their hashes
export const DMG_REQUIREMENTS = path.join(PROJECT, "scripts", "requirements-dmg.txt");
export const FEED_FILE = path.join(WORKTREE, "app", "release-feed.json");
export const NOTARY_VARIABLES: Record<keyof NotaryAsked, string> = {
  key: "FACILITATOR_NOTARY_KEY", keyId: "FACILITATOR_NOTARY_KEY_ID", issuer: "FACILITATOR_NOTARY_ISSUER",
  appleId: "FACILITATOR_NOTARY_APPLE_ID", password: "FACILITATOR_NOTARY_PASSWORD", teamId: "FACILITATOR_NOTARY_TEAM_ID",
};
// the two ways to log in to the notary service: the fields each one needs
const NOTARY_LOGINS: Record<"key" | "appleId", (keyof NotaryAsked)[]> = {
  key: ["key", "keyId", "issuer"],
  appleId: ["appleId", "password", "teamId"],
};
// what every Mach-O file that is not the app's or a helper's own program is signed with
const NO_ENTITLEMENTS = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" ' +
  '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict/>\n</plist>\n';
// a bundle's own program, which carries the bundle's entitlements
const BUNDLE_PROGRAM = /(^|\.app\/)Contents\/MacOS\/[^/]+$/;
// the bundled Python's program, in the app
export const PYTHON_PROGRAM = `Contents/Resources/python/bin/python${PYTHON_MINOR}`;
// the bundled Python, and its fingerprint list beside it (python.mjs, pythonList)
export const PYTHON_FOLDER = "Contents/Resources/python";
export const PYTHON_LIST_FILE = `Contents/Resources/${PYTHON_LIST}`;
// the stand-in signature's one exception, for test builds only. under the hardened
// runtime, library validation lets a program load only code "signed by Apple or signed
// with the same Team ID as the main executable" (Apple, Disable Library Validation
// Entitlement), and an ad hoc or self-signed signature has no Team ID: such a Python
// refuses every compiled module it loads after starting ("mapping process and mapped
// file (non-platform) have different Team IDs"; tried on the release build's own
// cryptography module), and so would the app's main process with node-pty's module and
// the helpers with Chromium's graphics libraries. a stand-in build therefore carries
// disable-library-validation on the app, its helpers and the Python. a build signed
// with a Developer ID never does: every file has its Team ID, and hardenedChecks
// fails a build with a Team ID that carries it
export const STAND_IN_EXCEPTION = "com.apple.security.cs.disable-library-validation";

// the disk image's window, in points: a pale ground, so the black names Finder writes
// under the icons on a background picture read in Light and Dark Mode alike; the app
// on the left and the link to Applications on the right, each placed by its centre;
// and one grey arrow between them. the background is drawn here (backgroundPng), so
// the release carries no picture of its own
export const DISK_IMAGE = {
  volume: RELEASE.name,
  format: "ULFO",
  position: [200, 120],
  size: [560, 340],
  iconSize: 128,
  textSize: 13,
  app: [150, 145],
  applications: [410, 145],
  arrow: { from: 244, to: 316, head: 13, stroke: 5 },
  ground: "#f5f5f7",
  ink: "#8e8e93",
};

function run(cmd: string, args: string[], options: { env?: NodeJS.ProcessEnv; cwd?: string } = {}) {
  const got = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  return { status: got.status, out: ((got.stdout || "") + (got.stderr || "")).trim() };
}

function say(step: string, value: object) {
  console.log(JSON.stringify({ step, ...value }));
}

function sha256(buf: Buffer) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function plistValue(app: string, key: string, file = path.join(app, "Contents", "Info.plist")) {
  const got = run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", file]);
  return got.status === 0 ? got.out : null;
}

// --- what is asked for, from the environment ---

export function signingFrom(env: NodeJS.ProcessEnv = process.env): SigningAsked {
  return { identity: env.FACILITATOR_SIGN_IDENTITY || "", keychain: env.FACILITATOR_SIGN_KEYCHAIN || "" };
}

export function notaryFrom(env: NodeJS.ProcessEnv = process.env): NotaryAsked {
  return {
    key: env[NOTARY_VARIABLES.key] || "", keyId: env[NOTARY_VARIABLES.keyId] || "", issuer: env[NOTARY_VARIABLES.issuer] || "",
    appleId: env[NOTARY_VARIABLES.appleId] || "", password: env[NOTARY_VARIABLES.password] || "", teamId: env[NOTARY_VARIABLES.teamId] || "",
  };
}

// the names of one login's variables that are not set
function loginMissing(notary: NotaryAsked, login: "key" | "appleId"): string[] {
  return NOTARY_LOGINS[login].filter(field => !notary[field]).map(field => NOTARY_VARIABLES[field]);
}

// which login the credentials give: the key's when its three values are all set, else
// the Apple ID's when its three are, else none
export function notaryLogin(notary: NotaryAsked): "key" | "appleId" | null {
  if (loginMissing(notary, "key").length === 0) return "key";
  if (loginMissing(notary, "appleId").length === 0) return "appleId";
  return null;
}

// the names of the notary variables that are not set; none when either login is whole
export function notaryMissing(notary: NotaryAsked): string[] {
  return notaryLogin(notary) ? [] : [...loginMissing(notary, "key"), ...loginMissing(notary, "appleId")];
}

// the plain message when neither login is whole: what each one still needs
function notaryNotSet(notary: NotaryAsked): string {
  return "the notary credentials are not all set (the key login needs " + loginMissing(notary, "key").join(", ") +
         "; the Apple ID login needs " + loginMissing(notary, "appleId").join(", ") + ")";
}

// notarytool's login arguments for submit and log; throws, naming what is missing, when
// neither login is whole. the password is passed to notarytool and goes nowhere else
export function notaryArguments(notary: NotaryAsked): string[] {
  const login = notaryLogin(notary);
  if (login === "key") return ["--key", notary.key, "--key-id", notary.keyId, "--issuer", notary.issuer];
  if (login === "appleId") return ["--apple-id", notary.appleId || "", "--password", notary.password || "", "--team-id", notary.teamId || ""];
  throw new Error(notaryNotSet(notary));
}

// a text with the password taken out, for anything notarytool said that is printed or
// put in an error
export function withoutPassword(text: string, notary: NotaryAsked): string {
  return notary.password ? text.split(notary.password).join("<password>") : text;
}

// the steps of a release in their order, and which run: with no identity the app is
// signed ad hoc and nothing goes to Apple; with an identity and no notary credentials it
// is signed and the disk image too, and notarization and what needs it are skipped
export function releasePlan(asked: SigningAsked, notary: NotaryAsked): ReleaseStep[] {
  const identity = !!asked.identity;
  const notarize = identity && notaryLogin(notary) !== null;
  const notNotarized = !identity ? "no signing identity, so nothing is sent to Apple (FACILITATOR_SIGN_IDENTITY is not set)"
                                 : notaryNotSet(notary);
  const step = (name: string, runs: boolean, skipped: string): ReleaseStep => runs ? { step: name, run: true } : { step: name, run: false, skipped };
  return [
    step("sign", true, ""),
    step("verify", true, ""),
    step("disk image", true, ""),
    step("sign disk image", identity, "signed ad hoc: a disk image is signed only with an identity"),
    step("notarize", notarize, notNotarized),
    step("staple", notarize, "not notarized, so there is no ticket to staple"),
    step("zip", true, ""),
    step("check zip", true, ""),
    step("gatekeeper", notarize, "not notarized: Gatekeeper accepts only a notarized Developer ID build"),
    step("update file", true, ""),
  ];
}

// for a release that must be notarized (--must-notarize): throws, with the reason the
// plan skips notarizing, when it does
export function mustNotarize(plan: ReleaseStep[]): void {
  const notarize = plan.find(step => step.step === "notarize");
  if (!notarize || !notarize.run)
    throw new Error("this release must be notarized and would not be: " + ((notarize && notarize.skipped) || "no notarize step"));
}

// whether a signature is the stand-in: anything but a Developer ID Application
// identity, which is the only one with a Team ID (an identity named by its hash counts
// as a stand-in, so a real release names it in full)
export function isStandIn(asked: SigningAsked): boolean {
  return !/^Developer ID Application: /.test(asked.identity);
}

// a secure timestamp goes with every signature of a build Apple notarizes (its notary
// service requires one), and with any Developer ID signature; never with an ad hoc or
// a local certificate's, which Apple's timestamp server is not for
export function timestampWanted(asked: SigningAsked, notarize: boolean): boolean {
  return notarize || /^Developer ID Application: /.test(asked.identity);
}

// a Developer ID build must be signed by the Team ID app/release-feed.json names, which the
// Chrome-version board's download of the app checks every app against: null when it is, else the
// sentence that stops the build. a stand-in, ad hoc or local, has no Team ID and is not held to it
export function teamProblem(asked: SigningAsked, signedTeam: string | null, feedTeam: string | null | undefined): string | null {
  if (isStandIn(asked)) return null;
  if (typeof feedTeam !== "string" || !/^[A-Z0-9]{10}$/.test(feedTeam))
    return "app/release-feed.json holds no Team ID yet (team_id), so a Developer ID build is not made: the app's downloads check every app against it";
  if (signedTeam !== feedTeam) return `the app is signed by Team ID ${signedTeam || "none"}, not the ${feedTeam} app/release-feed.json names`;
  return null;
}

// --- the release feed: the file names and where they are published ---

export function readFeed(file = FEED_FILE): ReleaseFeed {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function fill(pattern: string, values: Record<string, string>): string {
  return pattern.replace(/\{([a-z_]+)\}/g, (all: string, name: string) => {
    if (!(name in values)) throw new Error(`the release feed names {${name}}, which nothing fills`);
    return values[name];
  });
}

// the names of a version's files for a chip, its tag, and the two addresses the app's
// updater reads: the zip and the update file, both on the one release tagged "updates"
// (kept apart from the releases people download from, so a fixed address finds them)
export function releaseNames(version: string, arch: Chip, feed: ReleaseFeed = readFeed()) {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) throw new Error(`${version} is not a release version (major.minor.patch)`);
  const values: Record<string, string> = { version, arch, suffix: feed.suffixes[arch], repository: feed.repository,
                                     update_tag: feed.update_tag };
  const tag = fill(feed.tag, values);
  const diskImage = fill(feed.disk_image, values);
  const zip = fill(feed.zip, values);
  const updateFile = fill(feed.update_file, values);
  return { tag, diskImage, zip, updateFile, zipUrl: fill(feed.update_address, { ...values, file: zip }),
           updateUrl: fill(feed.update_address, { ...values, file: updateFile }) };
}

// the address the app itself would check for updates (pure/app-update.js, made from the release-feed.json
// bundled inside it) against the address the update file is published at. null when they are the
// same; otherwise the sentence that stops the release: an app whose address is wrong, or cannot be
// made, never finds an update, and nothing else would say so
export function feedProblem(app: string, version: string, arch: Chip, feed: ReleaseFeed = readFeed()): string | null {
  const { feedAddress }: { feedAddress: (feed: unknown, arch: string) => string | null } =
    createRequire(import.meta.url)("../src/pure/app-update.js");
  let bundled = null;
  try {
    bundled = JSON.parse(fs.readFileSync(path.join(app, "Contents", "Resources", "board", "app", "release-feed.json"), "utf8"));
  } catch (e) { /* no address below */ }
  const own = feedAddress(bundled, arch);
  const published = releaseNames(version, arch, feed).updateUrl;
  if (own === published) return null;
  return `the app's own update address is ${own || "none (its release-feed.json is missing or cannot make one)"}, but the update file is published at ${published}`;
}

// the update file, in Squirrel.Mac's static JSON form: it reads the release whose
// version is currentRelease, and updates when that is newer than the running app's
export function updateFileBody(version: string, arch: Chip, pubDate: string, feed: ReleaseFeed = readFeed()) {
  const names = releaseNames(version, arch, feed);
  return { currentRelease: version,
           releases: [{ version, updateTo: { version, url: names.zipUrl, name: names.tag, notes: "", pub_date: pubDate } }] };
}

// --- signing ---

export function isMachO(file: string): boolean {
  const fd = fs.openSync(file, "r");
  const head = Buffer.alloc(4);
  const read = fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  return read === 4 && ["cffaedfe", "cefaedfe", "feedfacf", "feedface", "cafebabe", "bebafeca", "cafebabf", "bfbafeca"]
    .includes(head.toString("hex"));
}

// what @electron/osx-sign leaves alone: every file that is not Mach-O code. it would
// otherwise sign each file it finds binary (the archive, pictures, Python's bytecode),
// writing a signature into each one's extended attributes; those files are sealed by
// the bundle's own signature instead
export function leftUnsigned(file: string): boolean {
  let stat;
  try { stat = fs.lstatSync(file); } catch (e) { return false; }
  return stat.isFile() && !isMachO(file);
}

// an entitlements plist with one more key set to true
function withKey(plist: string, key: string): string {
  const entry = `  <key>${key}</key>\n  <true/>\n`;
  return plist.includes("<dict/>") ? plist.replace("<dict/>", `<dict>\n${entry}</dict>`) : plist.replace("</dict>", `${entry}</dict>`);
}

// whether a file is inside the app's bundled Python
export function insidePython(app: string, file: string): boolean {
  const rel = path.relative(path.join(app, PYTHON_FOLDER), file);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

// codesign's arguments for one Mach-O file, the ones osx-sign gives each file it signs,
// and --identifier when the file is given an identifier of its own (the Node, below)
export function codesignArgs(file: string, asked: SigningAsked, timestamp: boolean, entitlements: string, identifier?: string): string[] {
  return ["--sign", asked.identity || "-", "--force", ...(asked.keychain ? ["--keychain", asked.keychain] : []),
          timestamp ? "--timestamp" : "--timestamp=none", "--options", "runtime", "--entitlements", entitlements,
          ...(identifier ? ["--identifier", identifier] : []), file];
}

// whether a file is the program of the Node the app carries (Contents/Helpers/node)
export function isNodeProgram(app: string, file: string): boolean {
  return path.resolve(file) === path.join(path.resolve(app), NODE_PROGRAM);
}

// the Node the app carries signed before osx-sign runs, as the Python is: with the Developer ID, a
// secure timestamp when wanted, the hardened runtime, the identifier <app ID>.node and the entitlements
// scripts/node-entitlements.plist names (allow-jit alone). its own identifier, not the app's: the app stays
// the responsible process for what macOS asks of an agent, so the Node needs none of the app's
// privacy grants, and a Node carrying the app's identity that any program could run a script on
// would inherit them (Full Disk Access included) when started outside the app. an app with no Node
// is left as it is. entitlements is a copy of the plist for codesign to read
export function signNode(app: string, kind: BuildKind, asked: SigningAsked, timestamp: boolean, entitlements: string,
                         codesign: (args: string[]) => { status: number | null; out: string } = args => run("/usr/bin/codesign", args)) {
  const program = path.join(app, NODE_PROGRAM);
  if (!fs.existsSync(program)) return null;
  const identifier = `${kind.appId}.node`;
  const signed = codesign(codesignArgs(program, asked, timestamp, entitlements, identifier));
  if (signed.status !== 0) throw new Error(`${NODE_PROGRAM} could not be signed: ${signed.out.slice(-1000)}`);
  return { program: NODE_PROGRAM, identifier, entitlements: entitlementKeys(fs.readFileSync(entitlements, "utf8")) };
}

// the bundled Python signed first, each Mach-O file in it with the hardened runtime (its
// program with pythonEntitlements, every other file with none), then its fingerprint list
// written beside it (Resources/python.json), so the list holds the files as signed and the
// app's own signature, made last, seals the list. the app copies the Python out of the
// bundle by that list (board-folder.js). an app with no Python is left as it is
export function signPython(app: string, asked: SigningAsked, timestamp: boolean,
                           entitlements: { none: string; python: string },
                           codesign: (args: string[]) => { status: number | null; out: string } = args => run("/usr/bin/codesign", args)) {
  const folder = path.join(app, PYTHON_FOLDER);
  if (!fs.existsSync(folder)) return null;
  const program = path.join(app, PYTHON_PROGRAM);
  const machO: string[] = [];
  const walk: (here: string) => void = here => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && isMachO(full)) machO.push(full);
    }
  };
  walk(folder);
  for (const file of machO.sort()) {
    const signed = codesign(codesignArgs(file, asked, timestamp, file === program ? entitlements.python : entitlements.none));
    if (signed.status !== 0) throw new Error(`${path.relative(app, file)} could not be signed: ${signed.out.slice(-1000)}`);
  }
  const list = writePythonList(app);
  return { mach_o_files: machO.length, files: Object.keys(list.files).length, links: Object.keys(list.links).length };
}

// the bundled Python's fingerprint list written beside it (Resources/python.json), from the
// Python's files as they are now: a release's after its inside-out signing (signPython),
// the Uno build's before its one signature over the whole bundle, which seals the list and
// leaves the Python's files as they are (build.mjs, buildUno)
export function writePythonList(app: string): PythonList {
  const list = pythonList(path.join(app, PYTHON_FOLDER));
  fs.writeFileSync(path.join(app, PYTHON_LIST_FILE), JSON.stringify(list, null, 2) + "\n");
  return list;
}

// whether Resources/python.json lists the bundled Python as it is now: every file with its
// SHA-256 and every link with its target, nothing more and nothing less
export function pythonListMatches(app: string): boolean {
  const folder = path.join(app, PYTHON_FOLDER);
  let listed: PythonList | null = null;
  try { listed = JSON.parse(fs.readFileSync(path.join(app, PYTHON_LIST_FILE), "utf8")); } catch (e) { return false; }
  try { return JSON.stringify(listed) === JSON.stringify(pythonList(folder)); } catch (e) { return false; }
}

// the app signed inside out with the hardened runtime: the app and its helpers with
// scripts/entitlements.plist, every other Mach-O file with none, and for the stand-in
// signature STAND_IN_EXCEPTION added to the app, its helpers and the Python. ad hoc
// when no identity is asked for. the Python is signed first and its list written
// (signPython); osx-sign then signs the rest, leaving the Python's files as they are,
// and verifies the whole bundle when it is done
export async function signHardened(app: string, asked: SigningAsked, timestamp: boolean) {
  const { sign } = await import("@electron/osx-sign");
  fs.mkdirSync(OUT, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(OUT, ".entitlements-"));
  const standIn = isStandIn(asked);
  const none = path.join(scratch, "none.plist");
  const bundles = path.join(scratch, "bundles.plist");
  const python = path.join(scratch, "python.plist");
  const node = path.join(scratch, "node.plist");
  const appEntitlements = fs.readFileSync(ENTITLEMENTS, "utf8");
  fs.writeFileSync(none, NO_ENTITLEMENTS);
  fs.writeFileSync(node, fs.readFileSync(NODE_ENTITLEMENTS, "utf8"));
  fs.writeFileSync(bundles, standIn ? withKey(appEntitlements, STAND_IN_EXCEPTION) : appEntitlements);
  fs.writeFileSync(python, standIn ? withKey(NO_ENTITLEMENTS, STAND_IN_EXCEPTION) : NO_ENTITLEMENTS);
  let pythonSigned = null;
  let nodeSigned = null;
  try {
    pythonSigned = signPython(app, asked, timestamp, { none, python });
    nodeSigned = signNode(app, RELEASE, asked, timestamp, node);
    await sign({
      app, platform: "darwin", type: "distribution", version: ELECTRON_VERSION,
      identity: asked.identity || "-", identityValidation: false, keychain: asked.keychain || undefined,
      preAutoEntitlements: false, preEmbedProvisioningProfile: false, strictVerify: true,
      ignore: (file: string) => leftUnsigned(file) || insidePython(app, file) || isNodeProgram(app, file),
      optionsForFile: (file: string) => ({
        hardenedRuntime: true,
        entitlements: file.endsWith(".app") || BUNDLE_PROGRAM.test(file) ? bundles : none,
        timestamp: timestamp ? undefined : "none",
      }),
    });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return { identity: asked.identity ? "<FACILITATOR_SIGN_IDENTITY>" : "ad hoc",
           keychain: asked.keychain ? "<FACILITATOR_SIGN_KEYCHAIN>" : null, timestamp, hardened_runtime: true,
           stand_in_exception: standIn ? STAND_IN_EXCEPTION : null, python: pythonSigned, node: nodeSigned };
}

function flagsOf(shown: string): string[] {
  return ((/flags=\S*\(([^)]*)\)/.exec(shown) || [])[1] || "").split(",");
}

// the keys an entitlements plist sets to true
function entitlementKeys(xml: string): string[] {
  return [...xml.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map(match => match[1]).sort();
}

// the checks of a hardened signature: the bundle's own (the hardened runtime, the
// kind's app ID), the helpers' IDs following it, every Mach-O file verifying on its own
// with the hardened runtime, the app and its helpers carrying exactly
// scripts/entitlements.plist, the Node exactly scripts/node-entitlements.plist and the
// identifier <app ID>.node, every other file none, and get-task-allow nowhere. with
// no Team ID (the stand-in) the app, its helpers and the Python carry
// STAND_IN_EXCEPTION too; with a Team ID nothing may
export function hardenedChecks(app: string, kind: BuildKind = RELEASE) {
  const results: Record<string, boolean> = {};
  const shown = run("/usr/bin/codesign", ["-dv", "--verbose=4", app]);
  results.runtime = flagsOf(shown.out).includes("runtime");
  const identifier = (/^Identifier=(.*)$/m.exec(shown.out) || [])[1] || null;
  results.identifier = identifier === kind.appId;
  const frameworks = path.join(app, "Contents", "Frameworks");
  const helpers = fs.readdirSync(frameworks).filter(name => name.endsWith(".app")).sort();
  const helperIds = helpers.map(name => plistValue(app, "CFBundleIdentifier", path.join(frameworks, name, "Contents", "Info.plist")) || "");
  results.helperIds = helpers.length > 0 &&
                      helperIds.every(id => id === `${kind.appId}.helper` || id.startsWith(`${kind.appId}.helper.`));
  const team = (/^TeamIdentifier=(.*)$/m.exec(shown.out) || [])[1] || null;
  const standIn = team === null || team === "not set";
  const extra = standIn ? [STAND_IN_EXCEPTION] : [];
  const wanted = entitlementKeys(fs.readFileSync(ENTITLEMENTS, "utf8"));
  const nodeWanted = entitlementKeys(fs.readFileSync(NODE_ENTITLEMENTS, "utf8"));
  const expected = (rel: string) => (BUNDLE_PROGRAM.test(rel) ? [...wanted, ...extra] : rel === PYTHON_PROGRAM ? extra
                                     : rel === NODE_PROGRAM ? nodeWanted : []).sort();
  const files = [...machOArchs(app).keys()].sort();
  const unverified: string[] = [];
  const notHardened: string[] = [];
  const wrongEntitlements: string[] = [];
  let taskAllow = false;
  for (const rel of files) {
    const file = path.join(app, rel);
    if (run("/usr/bin/codesign", ["--verify", "--strict", file]).status !== 0) unverified.push(rel);
    if (!flagsOf(run("/usr/bin/codesign", ["-dv", file]).out).includes("runtime")) notHardened.push(rel);
    const raw = run("/usr/bin/codesign", ["-d", "--entitlements", "-", "--xml", file]).out;
    if (/<key>com\.apple\.security\.get-task-allow<\/key>/.test(raw)) taskAllow = true;
    if (JSON.stringify(entitlementKeys(raw)) !== JSON.stringify(expected(rel))) wrongEntitlements.push(rel);
  }
  // the Node carries an identifier of its own, not the app's
  const nodeShown = run("/usr/bin/codesign", ["-dv", "--verbose=4", path.join(app, NODE_PROGRAM)]);
  const nodeIdentifier = (/^Identifier=(.*)$/m.exec(nodeShown.out) || [])[1] || null;
  results.nodeIdentifier = nodeIdentifier === `${kind.appId}.node`;
  results.eachMachO = files.length > 0 && unverified.length === 0;
  results.runtimeEverywhere = notHardened.length === 0;
  results.entitlements = wrongEntitlements.length === 0;
  results.noGetTaskAllow = !taskAllow;
  // the Python's list names its files as signed, which the app's copy of it is checked by
  results.pythonList = pythonListMatches(app);
  const said = { flags: flagsOf(shown.out), identifier, team, stand_in_exception: standIn ? STAND_IN_EXCEPTION : null,
                 helpers: helperIds, mach_o_files: files.length, unverified, not_hardened: notHardened,
                 entitlements: wanted, node_entitlements: nodeWanted, node_identifier: nodeIdentifier,
                 wrong_entitlements: wrongEntitlements, python_list: results.pythonList };
  return { results, said };
}

// --- the disk image ---

function colour(hex: string): number[] {
  return [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
}

function segmentDistance(px: number, py: number, [ax, ay, bx, by]: number[]): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// the arrow as three strokes, in points: the shaft, and the two halves of its head
export function arrowStrokes(): number[][] {
  const { from, to, head } = DISK_IMAGE.arrow;
  const y = DISK_IMAGE.app[1];
  return [[from, y, to, y], [to - head, y - head, to, y], [to - head, y + head, to, y]];
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

// the window's background at a scale (1, or 2 for a Retina screen), as a PNG: the
// ground, and the arrow's strokes with round ends, their edges smoothed by how much of
// each pixel they cover. the same picture every time
export function backgroundPng(scale: number): Buffer {
  const [width, height] = DISK_IMAGE.size.map(points => points * scale);
  const ground = colour(DISK_IMAGE.ground);
  const ink = colour(DISK_IMAGE.ink);
  const half = (DISK_IMAGE.arrow.stroke / 2) * scale;
  const strokes = arrowStrokes().map(stroke => stroke.map(points => points * scale));
  const stride = width * 3 + 1;
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.min(...strokes.map(stroke => segmentDistance(x + 0.5, y + 0.5, stroke)));
      const cover = Math.max(0, Math.min(1, half + 0.5 - distance));
      for (let c = 0; c < 3; c++) rows[y * stride + 1 + x * 3 + c] = Math.round(ground[c] + (ink[c] - ground[c]) * cover);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;   // 8 bits a channel
  header[9] = 2;   // red, green and blue
  const density = Buffer.alloc(9);
  const perMetre = Math.round((72 * scale) / 0.0254);
  density.writeUInt32BE(perMetre, 0);
  density.writeUInt32BE(perMetre, 4);
  density[8] = 1;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", header),
                        pngChunk("pHYs", density), pngChunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
                        pngChunk("IEND", Buffer.alloc(0))]);
}

// dmgbuild's settings for the image: the app and the link, where each sits, the
// window, the background (background@2x.png beside it is found by dmgbuild and the
// two joined into one picture), and the app's own icon as the volume's
export function diskImageSettings(app: string, dmg: string, background: string) {
  const iconFile = plistValue(app, "CFBundleIconFile");
  const icon = iconFile ? path.join(app, "Contents", "Resources", iconFile) : "";
  return {
    filename: dmg, volume_name: DISK_IMAGE.volume, format: DISK_IMAGE.format, filesystem: "HFS+",
    files: [[app, `${RELEASE.name}.app`]], symlinks: { Applications: "/Applications" },
    icon: icon && fs.existsSync(icon) ? icon : null, background,
    window_rect: [DISK_IMAGE.position, DISK_IMAGE.size], default_view: "icon-view",
    icon_size: DISK_IMAGE.iconSize, text_size: DISK_IMAGE.textSize,
    icon_locations: { [`${RELEASE.name}.app`]: DISK_IMAGE.app, Applications: DISK_IMAGE.applications },
    show_status_bar: false, show_tab_view: false, show_toolbar: false, show_pathbar: false, show_sidebar: false,
  };
}

// dmgbuild, in an environment of its own made from the pinned Python of this Mac's chip
// (python.mjs, checked against its SHA-256) with uv, every library checked against
// scripts/requirements-dmg.txt. dmgbuild writes the window's layout into the image
// itself and attaches the image only where Finder does not show it (hdiutil -nobrowse),
// so nothing opens on screen
async function diskImageTool(staging: string): Promise<string> {
  const uv = findUv();
  if (!uv) throw new Error("uv was not found: install it first, https://docs.astral.sh/uv/");
  const archive = await fetchPython(hostChip());
  const base = path.join(staging, "python");
  fs.rmSync(base, { recursive: true, force: true });
  fs.mkdirSync(base, { recursive: true });
  const unpacked = run("/usr/bin/tar", ["-xzf", archive, "-C", base]);
  if (unpacked.status !== 0) throw new Error("the disk image tool's Python could not be unpacked: " + unpacked.out);
  const env = { ...process.env, UV_CACHE_DIR: UV_CACHE, UV_NO_PROGRESS: "1", UV_PYTHON_DOWNLOADS: "never" };
  const venv = path.join(staging, "dmgbuild");
  const made = run(uv, ["venv", "--no-config", "--python", binOf(path.join(base, "python")), venv], { env });
  if (made.status !== 0) throw new Error("the disk image tool's environment could not be made: " + made.out.slice(-2000));
  const python = path.join(venv, "bin", "python");
  const installed = run(uv, ["pip", "install", "--no-config", "--require-hashes", "--only-binary", ":all:",
                             "--python", python, "-r", DMG_REQUIREMENTS], { env });
  if (installed.status !== 0) throw new Error("the disk image tool could not be installed: " + installed.out.slice(-2000));
  return python;
}

// the image attached read only where Finder does not show it, at a folder of its own
// under out/, for use; always detached afterwards
function attached<T>(dmg: string, use: (volume: string) => T): T {
  fs.mkdirSync(OUT, { recursive: true });
  const point = fs.mkdtempSync(path.join(OUT, ".mount-"));
  const got = run("/usr/bin/hdiutil", ["attach", "-readonly", "-nobrowse", "-noautoopen", "-noverify", "-mountpoint", point, dmg]);
  if (got.status !== 0) {
    fs.rmdirSync(point);
    throw new Error("hdiutil could not attach the disk image: " + got.out);
  }
  try {
    return use(point);
  } finally {
    if (run("/usr/bin/hdiutil", ["detach", point]).status !== 0) run("/usr/bin/hdiutil", ["detach", "-force", point]);
    try { fs.rmdirSync(point); } catch (e) { /* still attached: left for hdiutil, never removed by hand */ }
  }
}

const cdhash = (code: string) => (/^CDHash=(.*)$/m.exec(run("/usr/bin/codesign", ["-dv", "--verbose=4", code]).out) || [])[1] || null;

// the two chips are built side by side, each in a process of its own, and dmgbuild attaches its
// working image under /Volumes/<the volume's name> for both: the second would be given
// "/Volumes/Facilitator 1", and mac_alias writes that path into the background picture's alias in
// .DS_Store. so the two images are written one at a time, by a lock folder under out/ (made
// whole or not at all); a lock whose owner is gone is taken over
export function whileAlone<T>(use: () => T): T {
  fs.mkdirSync(OUT, { recursive: true });
  const lock = path.join(OUT, ".disk-image.lock");
  const gone = Date.now() + 15 * 60 * 1000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let owner = 0;
      try { owner = Number(fs.readFileSync(path.join(lock, "pid"), "utf8")); } catch (error) { owner = 0; }
      if (owner > 0) {
        try { process.kill(owner, 0); } catch (error) {
          if (error.code === "ESRCH") { fs.rmSync(lock, { recursive: true, force: true }); continue; }
        }
      }
      if (Date.now() > gone) throw new Error("the other chip's disk image has been in the making for 15 minutes");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  try {
    fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
    return use();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

// the disk image made, verified, and read back: it holds the very app signed above, the
// link to Applications, its background and its layout
async function makeDiskImage(app: string, dmg: string) {
  const staging = fs.mkdtempSync(path.join(path.dirname(dmg), ".disk-image-"));
  try {
    const background = path.join(staging, "background.png");
    fs.writeFileSync(background, backgroundPng(1));
    fs.writeFileSync(path.join(staging, "background@2x.png"), backgroundPng(2));
    const python = await diskImageTool(staging);
    const settings = path.join(staging, "settings.json");
    fs.writeFileSync(settings, JSON.stringify(diskImageSettings(app, dmg, background), null, 2) + "\n");
    const code = "import json, sys\nfrom dmgbuild import build_dmg\n" +
      "s = json.load(open(sys.argv[1]))\n" +
      "s['files'] = [tuple(f) for f in s['files']]\n" +
      "s['window_rect'] = tuple(tuple(v) for v in s['window_rect'])\n" +
      "s['icon_locations'] = {k: tuple(v) for k, v in s['icon_locations'].items()}\n" +
      "build_dmg(s.pop('filename'), s.pop('volume_name'), settings=s, lookForHiDPI=True)\n";
    const tmp = path.join(staging, "tmp");
    fs.mkdirSync(tmp);
    fs.rmSync(dmg, { force: true });
    // the image it writes into first is a temporary file, kept under out/ too
    const built = whileAlone(() => run(python, ["-I", "-c", code, settings], { cwd: staging, env: { ...process.env, TMPDIR: tmp } }));
    if (built.status !== 0 || !fs.existsSync(dmg)) throw new Error("dmgbuild failed: " + built.out.slice(-2000));
    const verified = run("/usr/bin/hdiutil", ["verify", dmg]);
    if (verified.status !== 0) throw new Error("hdiutil verify failed: " + verified.out.slice(-2000));
    const inside = attached(dmg, volume => {
      const entries = fs.readdirSync(volume).sort();
      const link = path.join(volume, "Applications");
      const appInside = path.join(volume, `${RELEASE.name}.app`);
      return { entries, applications_link: fs.lstatSync(link).isSymbolicLink() ? fs.readlinkSync(link) : null,
               app_verifies: run("/usr/bin/codesign", ["--verify", "--deep", "--strict", appInside]).status === 0,
               same_signature: cdhash(appInside) !== null && cdhash(appInside) === cdhash(app) };
    });
    const ok = inside.applications_link === "/Applications" && inside.app_verifies && inside.same_signature &&
               [`${RELEASE.name}.app`, ".DS_Store", ".background.tiff"].every(name => inside.entries.includes(name));
    if (!ok) throw new Error("the disk image does not hold what it should: " + JSON.stringify(inside));
    return { dmg: path.basename(dmg), volume: DISK_IMAGE.volume, format: DISK_IMAGE.format, hdiutil_verify: true, ...inside,
             tool: fs.readFileSync(DMG_REQUIREMENTS, "utf8").match(/^[A-Za-z0-9_.-]+==\S+/gm) };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

// --- the steps' commands ---

// the disk image sent to Apple's notary service and waited for, with the login
// notaryArguments picks; a rejection carries the service's log. whatever notarytool said
// is put through withoutPassword before it reaches an error, which is all that is printed.
// the command runs through the runner given, so the tests can read what it was asked
export function submitForNotarization(dmg: string, notary: NotaryAsked, runner: typeof run) {
  const credentials = notaryArguments(notary);
  const sent = runner("/usr/bin/xcrun", ["notarytool", "submit", dmg, ...credentials, "--wait", "--output-format", "json"]);
  let answer: { id?: string; status?: string; message?: string } = {};
  try { answer = JSON.parse(sent.out.slice(sent.out.indexOf("{"))); } catch (e) { answer = {}; }
  if (sent.status !== 0 || answer.status !== "Accepted") {
    const log = answer.id ? runner("/usr/bin/xcrun", ["notarytool", "log", answer.id, ...credentials]).out : "";
    throw new Error(withoutPassword(
      `notarization ended ${answer.status || "with no answer"}: ${answer.message || sent.out.slice(-1000)} ${log.slice(-3000)}`, notary));
  }
  return { id: answer.id, status: answer.status };
}

export function commandTools(): ReleaseTools {
  return {
    sign: (app, asked, timestamp) => signHardened(app, asked, timestamp),
    verify(app, asked) {
      const whole = run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
      const shown = run("/usr/bin/codesign", ["-dv", "--verbose=4", app]);
      const adhoc = flagsOf(shown.out).includes("adhoc");
      const authority = (/^Authority=(.*)$/m.exec(shown.out) || [])[1] || null;
      const checked = hardenedChecks(app);
      const stopped = teamProblem(asked, checked.said.team, readFeed().team_id);
      if (stopped) throw new Error(stopped);
      const results = { ...checked.results, verify: whole.status === 0,
                        signature: asked.identity ? !adhoc && !!authority : adhoc };
      const ok = Object.values(results).every(Boolean);
      if (!ok) throw new Error("the signed app's checks did not all pass: " + JSON.stringify({ results, ...checked.said }));
      return { ok, results, kind: adhoc ? "ad hoc" : "identity", authority, ...checked.said };
    },
    diskImage: (app, dmg) => makeDiskImage(app, dmg),
    signDiskImage(dmg, asked, timestamp) {
      const args = ["--force", "--sign", asked.identity, ...(asked.keychain ? ["--keychain", asked.keychain] : []),
                    timestamp ? "--timestamp" : "--timestamp=none", dmg];
      const signed = run("/usr/bin/codesign", args);
      if (signed.status !== 0) throw new Error("the disk image could not be signed: " + signed.out);
      const verified = run("/usr/bin/codesign", ["--verify", "--strict", "--verbose=2", dmg]);
      if (verified.status !== 0) throw new Error("the disk image's signature does not verify: " + verified.out);
      return { identity: "<FACILITATOR_SIGN_IDENTITY>", timestamp, verify: true };
    },
    notarize: (dmg, notary) => submitForNotarization(dmg, notary, run),
    staple(files) {
      const stapled = files.map(file => ({ file: path.basename(file), ...run("/usr/bin/xcrun", ["stapler", "staple", file]) }));
      const failed = stapled.filter(one => one.status !== 0);
      if (failed.length) throw new Error("stapling failed: " + JSON.stringify(failed));
      return { stapled: stapled.map(one => one.file) };
    },
    zip(app, zip) {
      fs.rmSync(zip, { force: true });
      const zipped = run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, zip]);
      if (zipped.status !== 0) throw new Error("ditto could not zip the app: " + zipped.out);
      return { zip: path.basename(zip), bytes: fs.statSync(zip).size };
    },
    // the zip unpacked as the updater unpacks it (ditto), and the app in it checked
    checkZip(zip) {
      const scratch = fs.mkdtempSync(path.join(path.dirname(zip), ".zip-check-"));
      try {
        const unpacked = run("/usr/bin/ditto", ["-x", "-k", zip, scratch]);
        const entries = fs.readdirSync(scratch);
        const app = path.join(scratch, `${RELEASE.name}.app`);
        const verify = unpacked.status === 0 && fs.existsSync(app) &&
                       run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]).status === 0;
        if (!verify || entries.length !== 1) throw new Error("the zip does not unpack to the signed app alone: " + JSON.stringify(entries));
        return { entries, verify };
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    },
    gatekeeper(dmg, app) {
      const checks = {
        disk_image: run("/usr/sbin/spctl", ["-a", "-t", "open", "--context", "context:primary-signature", "-v", dmg]),
        app: run("/usr/sbin/spctl", ["-a", "-t", "execute", "-v", app]),
        disk_image_ticket: run("/usr/bin/xcrun", ["stapler", "validate", dmg]),
        app_ticket: run("/usr/bin/xcrun", ["stapler", "validate", app]),
      };
      if (Object.values(checks).some(check => check.status !== 0)) throw new Error("Gatekeeper refused the release: " + JSON.stringify(checks));
      return Object.fromEntries(Object.entries(checks).map(([name, check]) => [name, check.out]));
    },
    updateFile(file, body) {
      fs.writeFileSync(file, JSON.stringify(body, null, 2) + "\n");
      return { file: path.basename(file), ...body };
    },
  };
}

// --- the run ---

function described(file: string) {
  if (!fs.existsSync(file)) return { name: path.basename(file), missing: true };
  return { name: path.basename(file), bytes: fs.statSync(file).size, sha256: sha256(fs.readFileSync(file)) };
}

// every step of the plan in its order, each line printed as it ends; a step that does
// not run prints why
export async function runRelease(job: ReleaseJob, asked: SigningAsked, notary: NotaryAsked, tools: ReleaseTools,
                                 print: (step: string, value: object) => void = say) {
  const plan = releasePlan(asked, notary);
  const timestamp = timestampWanted(asked, plan.some(step => step.step === "notarize" && step.run));
  const steps: Record<string, () => Promise<object> | object> = {
    "sign": () => tools.sign(job.app, asked, timestamp),
    "verify": () => tools.verify(job.app, asked),
    "disk image": () => tools.diskImage(job.app, job.diskImage),
    "sign disk image": () => tools.signDiskImage(job.diskImage, asked, timestamp),
    "notarize": () => tools.notarize(job.diskImage, notary),
    "staple": () => tools.staple([job.diskImage, job.app]),
    "zip": () => tools.zip(job.app, job.zip),
    "check zip": () => tools.checkZip(job.zip),
    "gatekeeper": () => tools.gatekeeper(job.diskImage, job.app),
    "update file": () => tools.updateFile(job.updateFile, updateFileBody(job.version, job.arch, job.pubDate)),
  };
  for (const { step, run: runs, skipped } of plan) print(step, runs ? await steps[step]() : { skipped });
  const files = [job.diskImage, job.zip, job.updateFile].map(described);
  print("files", { dist: job.dist, files });
  return files;
}

function option(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

// the app to release, checked to be a release build for the chip, copied into
// out/dist-<arch>/, where every file of the release is written
export function releaseJob(arch: Chip, appOption: string | undefined, now = new Date()): ReleaseJob {
  const source = path.resolve(appOption || path.join(OUT, `release-${arch}`, `${RELEASE.name}.app`));
  if (!fs.existsSync(path.join(source, "Contents", "Info.plist")))
    throw new Error(`no app at ${source}; build it first: npm --prefix desktop/electron run build:release -- --arch ${arch}`);
  const id = plistValue(source, "CFBundleIdentifier");
  if (id !== RELEASE.appId) throw new Error(`${source} is built as ${id}, not as the release (${RELEASE.appId})`);
  const chips = run("/usr/bin/lipo", ["-archs", path.join(source, "Contents", "MacOS", RELEASE.name)]).out;
  if (chips !== LIPO_ARCH[arch]) throw new Error(`${source} is built for ${chips}, not for ${arch}`);
  const version = plistValue(source, "CFBundleShortVersionString") || "";
  const names = releaseNames(version, arch);
  const wrong = feedProblem(source, version, arch);
  if (wrong) throw new Error(wrong);
  const dist = path.join(OUT, `dist-${arch}`);
  if (!path.relative(dist, source).startsWith("..")) throw new Error(`name an app outside ${dist}`);
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  const app = path.join(dist, `${RELEASE.name}.app`);
  const copied = run("/usr/bin/ditto", [source, app]);
  if (copied.status !== 0) throw new Error("ditto could not copy the app: " + copied.out);
  return { arch, version, app, dist, diskImage: path.join(dist, names.diskImage), zip: path.join(dist, names.zip),
           updateFile: path.join(dist, names.updateFile), pubDate: now.toISOString() };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const argv = process.argv.slice(2);
    const arch = parseArch(argv);
    const asked = signingFrom();
    const notary = notaryFrom();
    if (argv.includes("--must-notarize")) mustNotarize(releasePlan(asked, notary));
    const job = releaseJob(arch, option(argv, "--app"));
    say("release", { arch, version: job.version, app: job.app, signing: asked.identity ? "identity" : "ad hoc",
                     notary_login: notaryLogin(notary), notary_missing: notaryMissing(notary),
                     plan: releasePlan(asked, notary).map(step => (step.run ? step.step : `${step.step} (skipped)`)) });
    const files = await runRelease(job, asked, notary, commandTools());
    say("done", { dist: job.dist, files: files.map(file => file.name) });
  } catch (error) {
    say("error", { error: String((error && error.message) || error) });
    process.exit(1);
  }
}
