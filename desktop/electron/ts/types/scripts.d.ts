// shapes the app's build scripts and its engine hook share (scripts/*.mjs,
// measure/hook.mjs), and the parts of the test helpers and of the app's own modules
// they load with createRequire (tests/helpers/isolation.cts, fixture.cts,
// src/board-folder.js). global, types only

// tests/helpers/isolation.cts
interface IsolationHelpers {
  checkLaunch(options: { env: Record<string, string | undefined>; executable: string; allowNoProfile?: boolean }): string;
  ownerProfileExists(): boolean;
  ACCOUNT_PROFILE: string;
  PROJECT: string;
  WORKTREE: string;
  real(p: string): string;
  within(child: string, parent: string): boolean;
}

// a fixture board as tests/helpers/fixture.cts makes it
interface FixtureInfo {
  fixture: string;
  board: string;
  profile: string;
  env_file: string;
  port: number;
  env: Record<string, string>;
  origin: string;
}
// tests/helpers/fixture.cts
interface FixtureHelpers {
  makeFixture(options?: { judging?: boolean; port?: number; appSource?: boolean }): FixtureInfo;
  removeFixture(info: FixtureInfo): unknown;
  PYTHON: string;
}

// program.json as program.mjs makes it (programManifest): the program's files, each
// with its SHA-256, and the version they are of
interface ProgramList {
  layout: "app";
  version: string;
  files: Record<string, string>;
}

// the app's own src/board-folder.js and src/pure/board-folder.js, the parts
// uno-program.mjs loads with createRequire: the checked install of a program into a
// board folder, and the rules that read and compare program.json
interface BoardFolderInstall {
  installProgram(folder: string, source: string, manifest: ProgramManifest, manifestText: string, before: ProgramManifest | null): void;
}
interface BoardFolderRules {
  parseManifest(text: string | null): ProgramManifest | null;
  sameProgram(a: ProgramManifest | null, b: ProgramManifest | null): boolean;
}

// the engine hook's command line: its verb, its words, and each --option's value
interface HookArgs {
  verb: string;
  rest: string[];
  profile?: string;
  bundle?: string;
  since?: string;
  text?: string;
  op?: string;
  answer?: string;
  "env-file"?: string;
  "app-dir"?: string;
  [option: string]: string | string[] | undefined;
}

// the fuses a build sets (build.mjs, fuseConfig): every one named, so each is also
// read back by its place in the wire
type FuseWanted = import("@electron/fuses").FuseConfig & Record<number, boolean>;
// the fuse wire as read back from a built app (build.mjs, check): each fuse's byte by
// its place, 49 ("1") on and 48 ("0") off
type FuseWire = Record<number, number | undefined>;

// how the app a development launch started ended (dev.mjs)
interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  ms: number;
}

// the two chips a release is built for (env.mjs, parseArch)
type Chip = "arm64" | "x64";

// one pinned python-build-standalone build (python.mjs): its target triple, its file
// name, the address it is fetched from and the SHA-256 its release lists for it
interface PythonPin {
  triple: string;
  file: string;
  url: string;
  sha256: string;
}

// one file of the board's program (program.mjs): its path in the checkout and whether
// git keeps it executable
interface ProgramFile {
  rel: string;
  executable: boolean;
}

// what a build that carries the board's Python staged for the checks of its bundle
// (build.mjs, buildRelease and buildUno): the chip, the staged Python and the version stamped
interface PythonStaged {
  arch: Chip;
  python: string;
  version: string;
}
// what a release build staged: the above, and the staged program folder
interface ReleaseStaged extends PythonStaged {
  board: string;
}
// a folder a build copies in beside the archive after packaging (kinds.mjs, carried):
// the board's Python, the board's program, or Node's licence and pin (Resources/node, beside the
// program in Contents/Helpers; node.mjs)
type CarriedFolder = "python" | "board" | "node";

// node.json (app/agent_operator/node.json), which the board's operator pins Node by too: the
// release, and the SHA-256 of its tarball for each machine (darwin-arm64, darwin-x64, ...)
interface NodePins {
  version: string;
  sha256: Record<string, string>;
}

// one chip's pinned Node tarball (node.mjs, nodeTarball): the release, the chip, the machine's
// name in node.json, the tarball's file name and address, the folder it unpacks to and the
// SHA-256 pinned for it
interface NodeTarball {
  version: string;
  chip: Chip;
  key: string;
  file: string;
  top: string;
  url: string;
  sha256: string;
}

// what a build staged of Node for a chip (node.mjs, stageNode): the program and the licence
// unpacked from the checked tarball, the program's size and what it compresses to
interface NodeStaged {
  chip: Chip;
  version: string;
  tarballSha256: string;
  program: string;
  licence: string;
  bytes: number;
  gzipBytes: number;
}

// Resources/node/pin.json (node.mjs, bundlePin): the release, the chip and the pinned
// tarball's SHA-256, which the app stamps its copy with and the operator checks it against
interface NodeBundlePin {
  version: string;
  arch: Chip;
  tarball_sha256: string;
}

// what the bundled Python prints about itself in the release build's import check
// (build.mjs, importsRun): its version, the chip it runs as, its prefix and the modules found outside it
interface PythonProbe {
  version?: string;
  machine?: string;
  prefix?: string;
  outside?: string[];
}

// Resources/python.json as the signing step writes it (python.mjs, pythonList): the
// pinned build, the SHA-256 of each file and the target of each link, by path in the Python
interface PythonList {
  version: string;
  files: Record<string, string>;
  links: Record<string, string>;
}

// program.json as the release build writes it (program.mjs)
interface ProgramManifest {
  layout?: string;
  version?: string;
  files?: Record<string, string>;
}

// one kind of build (kinds.mjs): its product name, its app ID, how it is signed (plain:
// one signature over the whole bundle, no hardened runtime; hardened: inside out with
// the hardened runtime), the node inspect fuse, and whether facilitator-app.json names
// a checkout (null, the test build's), the layout of an installed app, or the Facilitator Uno layout
type BuildKindName = "test" | "release" | "uno";
interface BuildKind {
  kind: BuildKindName;
  name: string;
  appId: string;
  signing: "plain" | "hardened";
  inspect: boolean;
  baked: "checkout" | "layout" | "uno";
}

// what a release is signed with (release.mjs): an identity's name or hash, empty for ad
// hoc, and the keychain it is in, empty for the search list
interface SigningAsked {
  identity: string;
  keychain: string;
}

// the notary service's credentials (release.mjs), in two sets, each field empty (or left
// out) when not given: the App Store Connect API key file, its key ID and its issuer; or
// an Apple ID, its app-specific password and the Team ID
interface NotaryAsked {
  key: string;
  keyId: string;
  issuer: string;
  appleId?: string;
  password?: string;
  teamId?: string;
}

// one step of a release (release.mjs, releasePlan): its name, whether it runs, and why
// not when it does not
interface ReleaseStep {
  step: string;
  run: boolean;
  skipped?: string;
}

// the release feed (app/release-feed.json): the repository the release files are
// published in, a version's release tag, the tag of the one release that holds the
// updater's files, each chip's ending in a disk image's name, the file name patterns
// and the address an updater file is fetched from ({version}, {arch}, {suffix},
// {repository}, {tag}, {update_tag} and {file} filled in)
interface ReleaseFeed {
  repository: string;
  tag: string;
  update_tag: string;
  suffixes: Record<Chip, string>;
  disk_image: string;
  zip: string;
  update_file: string;
  update_address: string;
  // the publisher's Team ID, which the Chrome-version board's download of the app checks every app against
  // (app/app_download.py): null until it is set, and a Developer ID build waits for it
  team_id?: string | null;
  // where GitHub's answer for a release's files is read
  release_api?: string;
}

// what a release runs for each of its steps (release.mjs, runRelease): the commands
// themselves, or stand-ins in the unit tests. each returns what its JSON line carries,
// and throws when the step fails
interface ReleaseTools {
  sign(app: string, asked: SigningAsked, timestamp: boolean): Promise<object>;
  verify(app: string, asked: SigningAsked): object;
  diskImage(app: string, dmg: string): object;
  signDiskImage(dmg: string, asked: SigningAsked, timestamp: boolean): object;
  notarize(dmg: string, notary: NotaryAsked): object;
  staple(files: string[]): object;
  zip(app: string, zip: string): object;
  checkZip(zip: string): object;
  gatekeeper(dmg: string, app: string): object;
  updateFile(file: string, body: object): object;
}

// one release's files for a chip (release.mjs, releaseJob): the signed app's copy and,
// beside it, the disk image, the zip and the update file, with the version and the
// moment the update file names
interface ReleaseJob {
  arch: Chip;
  version: string;
  app: string;
  dist: string;
  diskImage: string;
  zip: string;
  updateFile: string;
  pubDate: string;
}

// scripts/start-check.mjs: what a start of the signed app came to
interface StartResult { ok: boolean; said: string; visible?: boolean; status?: string; stderr?: string }
interface StartAsked { exe: string; seconds?: number; quitSeconds?: number; tmp?: string }
