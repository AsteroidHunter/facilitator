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
