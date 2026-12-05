// shapes of the main process's own modules, the ones electron runs beside the pure
// ones (global, types only)

// node's clearTimeout and clearInterval take null, as they take undefined, and do nothing
// with it; the modules here keep a timer that is not running as null
declare function clearTimeout(timeout: NodeJS.Timeout | null | undefined): void;
declare function clearInterval(timeout: NodeJS.Timeout | null | undefined): void;

// one line of the app's own log: its kind and that kind's fields; the guard adds
// ts, level and src (desktop/shared/README.md, The app log)
interface LogLine {
  kind: string;
  level?: "error";
  [field: string]: unknown;
}
// what most modules are given of the log: writing a line
type Logger = (line: LogLine) => void;
// the app's log itself (log.js): a line is sent to the guard, or kept until one listens
interface AppLog extends Logger {
  attach: (send: (text: string) => void) => void;
  detach: () => void;
  pending: () => number;
}

// what prepareBoardFolder is given (board-folder.js): the folder, the bundle's Resources,
// the place of the copy of the bundle's Python (pure/board-folder.js, pythonCopyOf), the
// board's port, the log, and how the folder gets its program (a release's from the bundle,
// the default; Facilitator Uno's already there); the environment for the commands it runs
// and the probe of the port are the tests' to replace
interface BoardFolderOptions {
  folder: string;
  resources: string;
  python: string;
  port: number;
  log: Logger;
  program?: ProgramStep;
  env?: NodeJS.ProcessEnv;
  probe?: (port: number) => Promise<boolean>;
}

// the Node the app puts in the board folder (node-copy.js): the board folder, the app's resources (where
// Resources/node holds the licence and pin.json, and Helpers/node is beside it) and the log
interface NodeCopyOptions {
  folder: string;
  resources: string;
  log: Logger;
}

// Resources/node/pin.json as the build writes it (scripts/node.mjs, bundlePin): the Node release, the chip and the
// SHA-256 of the pinned tarball, which stamps the copy
interface NodeCopyPin {
  version: string;
  arch: "arm64" | "x64";
  tarball_sha256: string;
}

// what putting the Node in place came to: ready (whether a copy was made now), or the step that failed with the
// sentence the status view shows
type NodeCopyResult =
  | { ok: true; placed: boolean; version: string }
  | { ok: false; step: "damaged" | "node"; text: string; code?: string };

// what laying out a release build's board folder came to (board-folder.js): either
// ready (what was done, and whether the first-open setup still has to run; for a
// Facilitator Uno board, whether it is not set up yet, in which case nothing was made), or the step
// that failed with the sentence the status view shows, and the raw line it shows under it
// in a code block when the step's command said nothing of its own
type BoardFolderResult =
  | { ok: true; copied: boolean; pythonCopied: boolean; stopped: boolean; venvMade: boolean; setupNeeded: boolean }
  | { ok: false; step: string; text: string; code?: string };

// what the check of a moved folder is given (board-folder.js checkMoveFrom): the board folder,
// the log, and the Trash call, which a test run replaces with a recorder; the environment for
// the command and the clock are the tests' to replace
interface MoveCheckOptions {
  folder: string;
  log: Logger;
  trash: (path: string) => Promise<void>;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

// what the check came to: nothing to do (and why), the old folder in the Trash, or the
// countdown stopped for good with the reason
type MoveCheckResult =
  | { did: "nothing"; why: string }
  | { did: "trashed"; path: string }
  | { did: "stopped"; reason: string };

// the app's own few settings in its profile (app-settings.js)
interface AppSettings {
  askBeforeQuit?: boolean;
  loginTurnedOn?: boolean;
  [setting: string]: unknown;
}

// what the usable clock is made with (usable.js)
interface ClockOptions {
  frame: () => Electron.WebFrameMain | null;
  probe: () => string;
  log: Logger;
  onUsable: (trigger: UsableTrigger) => void;
  onGiveUp: (trigger: UsableTrigger) => void;
}

// what the page's "Leave site?" is made with (leave-question.js)
interface LeaveQuestionOptions {
  log: Logger;
  answers?: string[] | null;
  present?: () => void;
  why?: () => string;
  ask?: () => boolean;
}

// what the share menu is made with (share.js)
interface ShareOptions {
  folder: string;
  origin: () => string | null;
  log: Logger;
  show?: boolean;
}

// a running board guard as guard.js holds it
interface GuardProcess {
  pid: number | undefined;
  send: (line: string) => void;
  end: () => void;
  exited: () => boolean;
}
// how a guard's exit is told: its status or signal, and the end of its standard error
interface GuardExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  tail: string;
}
// how a quit or a detach of the guard settled
interface GuardQuit {
  none?: boolean;
  timedOut?: boolean;
  bye?: boolean;
  exited?: boolean;
  code?: number | null;
  signal?: NodeJS.Signals | null;
}
// how a board guard is started (guard.js)
interface GuardStart {
  argv: string[];
  cwd: string;
  env: EnvVars;
  onEvent: (event: GuardEvent) => void;
  onExit: (info: GuardExit) => void;
}
// what the app's guard client is made with (guard.js)
interface GuardClientOptions {
  argv: string[];
  cwd: string;
  env: EnvVars;
  onEvent: (event: GuardEvent) => void;
  onFatal: (text: string, tail?: string) => void;
  log: AppLog;
  now?: () => number;
  restartWindowMs?: number;
}

// what the board window is made with (board-window.js)
interface BoardWindowOptions {
  stateFile: string;
  title: string;
  origin: () => string | null;
  log: Logger;
  onFullScreenChange: (entered: boolean) => void;
  onReopen: () => void;
  firstFullScreen?: boolean;
  background?: boolean;
  startHidden?: boolean;
  quietFirst?: boolean;
}
// what the page answers once the board window's full screen has settled
// (board-window.js, refitScript)
interface RefitResult {
  innerHeight: number;
  dm: boolean;
}

// a web address handed outside the app (routing-wiring.js): the default browser, or
// in agent runs a line in FACILITATOR_APP_OPEN_LOG
type OpenOutside = (url: string, why: string, kind?: string) => void;
// what the first-open setup view is given (setup-view.js): the board folder the installer
// runs in, the app's version, the log, what runs once the setup ended well, and how one of
// the official install pages is opened outside the app
// and the environment the board's agents run with (agentEnv), which the sign-in runs with too; a
// test may give the sign-in command's runner of its own (runHelper)
type SetupViewOptions = { folder: string; version: string; log: Logger; onDone: () => void; openOutside: OpenOutside; reports?: AppReportsApi | null;
                          agentEnv?: () => EnvVars; runHelper?: RunHelper; focusBoard?: () => void; waitMs?: number };
// the sign-in (setup-sign-in.js): the operator's sign-in command, run with the environment the
// operator is started with and answered with its one line of JSON, or an error that says what
// the command said; and what it says: the environment to run the sign-in programs in, and for each
// agent answered yes its name, label, program with the words that sign in, and where its sign-in
// stands (ok, signed-out, api-key, other-way or unread)
type RunHelper = (words: string[], env: EnvVars) => Promise<string>;
interface SignInAgent { name: string; label: string; argv: string[] | null; state: string; used?: boolean }
interface SignInAnswer { env: Environment; agents: SignInAgent[] }
// what the sign-in runner is given: the board folder, the operator's environment, the shells the
// programs run in, how it speaks to the page and writes into the install box, the log, the
// sign-in command's runner (the real one when none is given), what it does once every agent is
// dealt with and the box has slid out, and when the command cannot run at all (its error); and
// how long the done line shows before the next agent or the slide out (the layout's when none).
// Settings gives it the words after --folder that name its agent (words), no question after a failure
// (offerSkip false), no install box (writeInstall none), its own log kind and the x's spoken words
interface SignInRunnerOptions {
  folder: string;
  env: EnvVars;
  shells: InstanceType<import("../shells").Api["Shells"]>;
  send: (message: SetupMessage) => void;
  writeInstall?: ((text: string) => void) | null;
  log?: Logger;
  runHelper?: RunHelper;
  onFinished: () => void;
  onBroken: (detail: string) => void;
  holdMs?: number;
  words?: string[];
  offerSkip?: boolean;
  logKind?: string;
  closeWords?: string;
}
// what Settings' sign-in is made with (settings-sign-in.js): the board folder, the environment the
// operator is started with, how its shells are made (given the hooks that hear their output and
// exits), how it speaks to the board's page, the log, how a sign-in page is opened outside the app,
// whether an ipc event is the board's own page, and where the box's own files (setup/) and xterm's
// (terminal/vendor) are; a test may give the operator's sign-in command's runner of its own and how
// long the done line shows
interface SettingsSignInOptions {
  folder: string;
  env: () => EnvVars;
  makeShells: (hooks: { onData: (id: number, text: string) => void; onExit: (id: number, code: number, signal: number) => void }) => InstanceType<import("../shells").Api["Shells"]>;
  send: (message: SetupMessage) => void;
  log: Logger;
  openOutside: OpenOutside;
  fromBoard: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean;
  files: { box: string; vendor: string };
  runHelper?: RunHelper;
  holdMs?: number;
}
// the app's own failure reports as the views use them (failure-report.js): the report shown
// first, and the send
interface AppReportsApi {
  preview: (fields: ReportFields) => ReportProperties;
  send: (fields: ReportFields, kind: string) => Promise<ReportSent>;
}

// what the routing is wired with (routing-wiring.js)
interface RouteWiring {
  origin: () => string | null;
  openOutside: OpenOutside;
  log: Logger;
}
// what routing-wiring.js's download handling is given
interface DownloadWiring extends RouteWiring {
  folder?: string;
  isBoard?: (wc: Electron.WebContents) => boolean;
}
// a top-level navigation or redirect as electron tells it, the parts the routing reads
type NavigationDetails = Electron.Event<{ url: string; isMainFrame: boolean }>;

// globalThis.facilitatorTest: what a test that drives the main process reads (main.js)
interface FacilitatorTestApi {
  [name: string]: () => unknown;
}
declare var facilitatorTest: FacilitatorTestApi | undefined;
// the test channel's verbs, by name, each given the checked command (main.js)
type TestActions = Record<string, (command: ChannelCommand) => unknown>;
// what the test hooks are installed with (test-hooks.js)
interface TestHooksOptions {
  profile: string;
  test: FacilitatorTestApi;
  actions: TestActions & { quitMenu: () => void };
  log: Logger;
}

// what shells.js needs of node-pty: its spawn, which terminal-panel.js loads at the
// first shell
type PtySpawner = Pick<typeof import("node-pty"), "spawn">;
// a shell's pseudo terminal: node-pty's, with the device name its unix terminal also has
type ShellPty = import("node-pty").IPty & { ptsName?: string };
// one terminal shell as shells.js keeps it
interface ShellSession {
  id: number;
  lane: string;
  folder: string;
  shell: string;
  pty: ShellPty;
  pid: number;
  cols: number;
  rows: number;
  alive: boolean;
  out: string;
  timer: NodeJS.Timeout | null;
  exit: { code: number; signal: number | undefined } | null;
  process: string;
  ending: Promise<void> | null;
  ended: (() => void) | null;
  killTimer: NodeJS.Timeout | null;
}
// what shells.js is made with (its constructor)
interface ShellsOptions {
  pty: PtySpawner;
  env?: EnvVars;
  locale?: string;
  version?: string;
  log?: Logger;
  onData?: (id: number, text: string) => void;
  onExit?: (id: number, code: number, signal: number) => void;
}
// the jobs under one of the terminal's shells (shells.js, runningJobs)
interface RunningJobs extends ShellJobs {
  id: number;
  lane: string;
}

// what the terminal panel is made with (terminal-panel.js, its constructor)
interface TerminalPanelOptions {
  origin: () => string;
  keyHeaders?: () => Record<string, string>;
  log: Logger;
  stateFile: string;
  version?: string;
  focus?: boolean;
  answers?: string[] | null;
  present?: () => void;
  contextMenu?: (wc: Electron.WebContents) => void;
  onChange?: (shown: boolean) => void;
  // a key pressed in the terminal's page (the board's page sees only its own keys)
  onKey?: () => void;
  still?: boolean;
}
// a move of the terminal panel (terminal-panel.js): its kind, whether it sizes the
// shells, when it set off, how long it takes, and its next frame
interface PanelMove {
  kind: "open" | "close" | "expand" | "reduce";
  sizes: boolean;
  t0: number;
  duration?: number;
  timer: NodeJS.Timeout | null;
}

// what window-pass.js is given: the window's cookie jar, a way to write a line to the guard's
// input, the log, how long to wait for the guard's answer and the clock
type PassCookies = Pick<Electron.Cookies, "get" | "set" | "remove" | "flushStore">;

interface PassOptions {
  cookies: PassCookies;
  // writes a line to the guard's input; false when there is no guard to hear it
  ask: (line: string) => boolean;
  log: Logger;
  passWaitMs?: number;
  now?: () => number;
}

// what the downloaded app's update is given (app-update.js): electron's updater (or a
// stand-in), the app's own version, the release feed's address for this chip, whether
// this is a test run and the loopback address it names, the board's address and the
// key's header (each read at use), and the log; how often the board is asked and the
// fetch are the tests' to replace
interface AppUpdateOptions {
  updater: UpdaterLike;
  appVersion: string;
  expected: string | null;
  testRun: boolean;
  named: string;
  origin: () => string | null;
  headers: () => Record<string, string>;
  log: Logger;
  everyMs?: number;
  fetch?: typeof fetch;
  // while the board is down: whether its updates-off setting is set (read from its folder), the clock and how
  // long to wait between checks
  updatesOff?: () => boolean;
  now?: () => number;
  recheckMs?: number;
}
// what of electron's autoUpdater the update uses: quitAndInstall only for the person's Restart now
// (update-restart.js)
interface UpdaterLike {
  setFeedURL(options: { url: string; serverType: "json" }): void;
  checkForUpdates(): void;
  quitAndInstall(): void;
  on(event: "checking-for-update", listener: () => void): unknown;
  on(event: "update-available", listener: () => void): unknown;
  on(event: "update-not-available", listener: () => void): unknown;
  on(event: "update-downloaded", listener: () => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}
// what the app's own failure reports are given (failure-report.js): the board folder, the
// app's version and the Mac's, and the log; the environment, the network and the id made for
// a report with no install id are the tests' to replace. What a send came to: sent, or not
// with the reason, and the report either way
interface AppReportsOptions {
  folder: string;
  version: string;
  macos: string;
  log: Logger;
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
  newId?: () => string;
}
type ReportSent = { ok: true; report: ReportProperties } | { ok: false; error: string; report: ReportProperties };

// what Restart now is given (update-restart.js): the app's update now, whether the app runs as
// usual, how its own Quit is started (with its agents question skipped or not), and the log. the
// update's part: the plan Restart now follows, and the updater's restart
interface UpdateRestartUpdate {
  restartPlan(): { go: boolean };
  install(): void;
}
interface UpdateRestartOptions {
  update: () => UpdateRestartUpdate | null;
  running: () => boolean;
  startQuit: () => void;
  log: Logger;
}

// the parts of electron's safeStorage the speech keys' store uses (speech-keys.js), the asynchronous ones
// (the synchronous calls are going away): a test gives it a fake
interface SpeechCrypto {
  isAsyncEncryptionAvailable: () => Promise<boolean>;
  encryptStringAsync: (plain: string) => Promise<Buffer>;
  decryptStringAsync: (cipher: Buffer) => Promise<{ shouldReEncrypt: boolean; result: string }>;
}
// one provider's entry in the store's file: the key's ciphertext (base64) and whether the provider
// refused the key
interface SpeechEntry {
  cipher: string;
  refused: boolean;
}
// what the speech line asks of the keys' store (speech-keys.js): whether it has been unlocked, which providers it
// holds a key for and whether each was refused, the key of one (in memory, for a token call), keeping one (true
// when it was written), reading back what the file holds for one, forgetting one, and marking one refused or not
interface SpeechKeysLike {
  ready: boolean;
  held: () => Record<string, "ok" | "refused">;
  key: (provider: string) => string | null;
  keep: (provider: string, key: string) => Promise<boolean>;
  readBack: (provider: string) => Promise<string | null>;
  forget: (provider: string) => Promise<boolean>;
  mark: (provider: string, refused: boolean) => Promise<boolean>;
}
// what the speech keys' store is given: its file, the safeStorage and the log
interface SpeechKeysOptions {
  file: string;
  crypto: SpeechCrypto;
  log: Logger;
}
// what the speech line is given (speech-line.js): the board's address and whether the guard has shown it to be
// this folder's own (each read at use), the window cookie's pair for that address (name=value, or "" for
// none), the keys, the token calls' hosts, the log, and for the tests the fetch and the pause between tries
interface SpeechLineOptions {
  origin: () => string | null;
  proves: (origin: string | null) => boolean;
  cookie: (origin: string) => Promise<string>;
  keys: SpeechKeysLike;
  hosts: SpeechHosts;
  log: Logger;
  fetch?: typeof fetch;
  retryMs?: number;
}
// one request the board sends down the line (app/speech_line.py): the id the answer names, what is asked,
// the provider, and for an add or a move the key (held for the length of the call, never logged)
interface SpeechRequest {
  id: string;
  op: string;
  provider: string;
  key?: string;
}
