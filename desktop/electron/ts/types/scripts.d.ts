// shapes the app's build scripts and its engine hook share (scripts/*.mjs,
// measure/hook.mjs), and the parts of the test helpers they load with createRequire
// (tests/helpers/isolation.cts, fixture.cts). global, types only

// tests/helpers/isolation.cts
interface IsolationHelpers {
  checkLaunch(options: { env: Record<string, string | undefined>; executable: string; allowNoProfile?: boolean }): string;
  ownerProfileExists(): boolean;
  OWNER_PROFILE: string;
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

// what a release build staged for the checks of its bundle (build.mjs, buildRelease):
// the chip, the staged Python and the staged program folder, and the version stamped
interface ReleaseStaged {
  arch: Chip;
  python: string;
  board: string;
  version: string;
}

// what the bundled Python prints about itself in the release build's import check
// (build.mjs, importsRun): its version, the chip it runs as, its prefix and the modules found outside it
interface PythonProbe {
  version?: string;
  machine?: string;
  prefix?: string;
  outside?: string[];
}

// program.json as the release build writes it (program.mjs)
interface ProgramManifest {
  layout?: string;
  version?: string;
  files?: Record<string, string>;
}
