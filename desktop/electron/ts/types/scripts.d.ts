// shapes the app's build scripts and its engine hook share (scripts/*.mjs,
// measure/hook.mjs), and the parts of the test helpers they load with createRequire
// (tests/helpers/isolation.cjs, fixture.cjs). global, types only

// tests/helpers/isolation.cjs
interface IsolationHelpers {
  checkLaunch(options: { env: Record<string, string | undefined>; executable: string; allowNoProfile?: boolean }): string;
  ownerProfileExists(): boolean;
  OWNER_PROFILE: string;
  PROJECT: string;
  WORKTREE: string;
  real(p: string): string;
  within(child: string, parent: string): boolean;
}

// a fixture board as tests/helpers/fixture.cjs makes it
interface FixtureInfo {
  fixture: string;
  board: string;
  profile: string;
  env_file: string;
  port: number;
  env: Record<string, string>;
  origin: string;
}
// tests/helpers/fixture.cjs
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
