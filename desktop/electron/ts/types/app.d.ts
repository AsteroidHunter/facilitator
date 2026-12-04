// shapes the app's main-process modules share, the pure ones (pure/*.js) and the
// ones that use them (global, types only)

// a rectangle in points: a window's bounds, a display's work area
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// a width and a height in points
interface Size {
  w: number;
  h: number;
}

// a cubic-bezier curve's two control points, x1, y1, x2, y2, as css writes them
type CubicBezier = [x1: number, y1: number, x2: number, y2: number];

// json as it is parsed, before the code that reads it has checked a field: the
// modules that read it check every field they use, by its type, before trusting it
type UncheckedJson = Record<string, any>;

// a test-channel command once checked (pure/commands.js): its verb and the options
// that verb takes, or, refused, why
interface ChannelCommand {
  error?: string;
  verb?: string;
  file?: string;
  path?: string;
  view?: "terminal" | "window" | "setup";
  on?: boolean;
  text?: string;
  op?: string;
  width?: number;
  height?: number;
  name?: string;
  id?: number;
  count?: number;
  answer?: string;
  ms?: number;
  click?: string;
  dontAsk?: boolean;
}
// a terminal command of the test channel, as pure/commands.js reads it
interface TerminalCommand extends ChannelCommand {
  verb: "terminal";
  op: string;
}

// an environment as a process is given it: names to values
type Environment = Record<string, string>;
// the environment as the app reads it: process.env, or a test's own
type EnvVars = Record<string, string | undefined>;

// what starts the usable clock (pure/clock.js): a main-frame commit of an address,
// or the window shown again; and the trigger it starts with
type UsableEvent = { type: "commit"; url: string } | { type: "shown"; wasClosed: boolean };
type UsableTrigger = "launch" | "reload" | "reopen";

// where the board folder came from (pure/config.js): the environment, the file baked
// into the bundle, a release build's own folder, Facilitator Uno's own folder, or nowhere
type ConfigSource = "env" | "file" | "app" | "uno" | "none";

// how a bundle keeps its board (pure/profile.js): "app" for a release build's own board
// folder, "uno" for Facilitator Uno's (its own folder, whose program a cloned folder copies
// in), null for neither (the test build)
type Layout = "app" | "uno" | null;

// how a board folder gets its program as the app starts (board-folder.js): copied out of
// the bundle (a release build), or already there, copied in from a cloned folder
// (Facilitator Uno)
type ProgramStep = "bundle" | "present";

// what a kind of build does as it starts (pure/uno.js, startSteps), one field per step
// the start asks about: quitting for Facilitator Uno (W1); the settings folder it sets
// before the one-instance lock, when not electron's own; how the board folder gets its
// program, null for no board folder of the app's own (with it come the Python copy and
// data/.venv); what a board whose setup has not run shows, the setup screen (which also
// runs the move of a board set up earlier) or W2; the 7-day check of an old folder moved
// in, with its Trash; the move into an Applications folder; and the app's own updates
interface StartSteps {
  stepAside: boolean;
  settingsFolder: string | null;
  program: ProgramStep | null;
  setupMissing: "setup" | "not-set-up" | null;
  moveCheck: boolean;
  selfMove: boolean;
  updates: boolean;
}

// the board's data/run.config.json as the app reads it, its fields not yet checked
interface RunConfig {
  port?: unknown;
  app_fullscreen?: unknown;
  [field: string]: unknown;
}

// the board folder and port as pure/config.js settles them: either an error page's
// sentence, or the folder, port and the environment the bundle adds
interface ResolvedConfig {
  source: ConfigSource;
  error?: string;
  folder?: string;
  port?: number;
  env?: Environment;
}

// the record of a move into the app's board folder (data/.moved-from.json), the answer of
// `facilitator _move-check`, and what to do about them (pure/move-check.js)
interface MoveRecord {
  old?: unknown;
  failed?: unknown;
  [field: string]: unknown;
}
interface MoveAnswer {
  answer?: unknown;
  reason?: unknown;
}
type MoveAction =
  | { do: "nothing"; why: string }
  | { do: "trash"; path: string }
  | { do: "stop"; reason: string };

// a release build's program.json (pure/board-folder.js): the board's program as the bundle
// carries it, the version it was built for and the SHA-256 of each file
interface ProgramManifest {
  layout: "app";
  version: string;
  files: Record<string, string>;
}

// a release build's Resources/python.json, and the copy's own python.json beside the board
// folder (pure/board-folder.js): the bundled Python's build, the SHA-256 of each file and
// the target of each link, by path inside the Python
interface PythonList {
  version: string;
  files: Record<string, string>;
  links: Record<string, string>;
}

// Contents/Resources/facilitator-app.json as the build bakes it
interface BakedApp {
  layout?: string;
  checkout?: null;
  env?: Record<string, unknown>;
  source?: string;
  packages?: string | null;
}

// a guard event: one JSON line from the board guard (desktop/shared/README.md)
interface GuardEvent {
  event: string;
  reason?: string;
  text?: string;
  again_in?: number;
  url?: string;
  mode?: string;
  [field: string]: unknown;
}

// what a ready does to the window before the board's gate opens (pure/board-gate.js)
interface BoardGateSteps {
  closeConnections: () => Promise<void>;
  clearWorkers: (origin: string) => Promise<void>;
  enterPass: (origin: string, from: string | null) => Promise<unknown>;
}

// the menu bar item's line about the board (pure/tray-menu.js); no port while the
// board folder is not set
interface TrayBoard {
  state: "running" | "starting" | "stopped" | "failed";
  port?: number | null;
}

// what app.getLoginItemSettings() answers, the parts pure/login.js reads
interface LoginSettings {
  status?: string;
  openAtLogin?: boolean;
  wasOpenedAtLogin?: boolean;
}

// the Open at Login item as the menus show it (pure/login.js)
interface LoginItem {
  label: string;
  checked: boolean;
  action: "settings" | "toggle" | "skip";
}

// which profile a launch runs in (pure/profile.js)
type ProfileKind = "test" | "refuse" | "scratch" | "default";

// one process of a ps listing (pure/jobs.js)
interface PsRow {
  pid: number;
  ppid: number;
  name: string;
}

// one shell's running jobs, with its lane, as the question before a quit names them
interface ShellJobs {
  names: string[];
  lane?: string;
}

// where a navigation, a new window or a download goes (pure/routing.js,
// pure/downloads.js), and why when it goes nowhere
interface Verdict {
  action: "allow" | "outside" | "popup" | "save" | "deny";
  why?: "scheme" | "origin" | "tear-out";
}

// a window's saved place (pure/window-state.js)
interface SavedState {
  bounds: Rect;
  fullScreen: boolean;
}

// a browser window's options, as electron takes them
type WindowOptions = import("electron").BrowserWindowConstructorOptions;

// what a terminal tab's shell starts with (pure/shell-env.js)
interface ShellFacts {
  shell: string;
  home: string;
  user?: string;
  locale?: string;
  version?: string;
}

// a picture type the share menu takes: its extensions, the first the one a name
// without them gets, and the bytes its files start with, as [offset, bytes] pairs
interface PictureKind {
  exts: string[];
  marks: [at: number, bytes: number[]][];
}

// a picture the page hands to the share menu, once checked (pure/share.js)
interface SharedPicture {
  name: string;
  bytes: Uint8Array;
}

// the questions a quit asks, by how it started (pure/quit-order.js)
interface QuitAsks {
  terminal: boolean;
  agents: boolean;
  leave: boolean;
}

// a menu item as data: electron's own item options, with the menu pure code builds
type MenuItem = import("electron").MenuItemConstructorOptions;
// a menu of the app menu bar, its items always a list
type MenuSection = Omit<MenuItem, "submenu"> & { submenu: MenuItem[] };
// an item of a menu, flattened with its menu's label, for checks
type FlatMenuItem = MenuItem & { menu: string | undefined };
// what main.js gives the app menu's template
interface MenuOptions {
  appName: string;
  fullScreen: boolean;
  terminalShown?: boolean;
  updateChecking?: boolean;
  login?: LoginItem | null;
  on: MenuHandlers;
}
// the handlers main.js gives the app menu's and the menu bar item's templates
interface MenuHandlers {
  terminal: (name: string) => void;
  login: () => void;
  checkForUpdates: () => void;
  zoom: (direction: number) => void;
  board: () => void;
  pageView: () => void;
}
interface TrayHandlers {
  open: () => void;
  login: () => void;
  quit: () => void;
}

// what a right click is on: the parts of electron's context-menu params that
// pure/context-menu.js reads
interface ContextEditFlags {
  canCut?: boolean;
  canCopy?: boolean;
  canPaste?: boolean;
  canSelectAll?: boolean;
}
interface ContextParams {
  isEditable?: boolean;
  misspelledWord?: string;
  dictionarySuggestions?: string[];
  editFlags?: ContextEditFlags;
  selectionText?: string;
  linkURL?: string;
}
// what the right-click menu's own items do
interface ContextActions {
  replaceMisspelling: (word: string) => void;
  copyLink: (url: string) => void;
}

// the board's lanes as the terminal reads them from GET /state (pure/projects.js)
interface Lanes {
  pwds: Record<string, unknown>;
  names: Record<string, string>;
  servers: Record<string, string>;
}

// the terminal page's project message (desktop/shared/README.md, The terminal)
interface ProjectMessage {
  lane: string;
  name: string;
  folder: string;
  server?: string;
}

// what decides whether a release build moves itself into Applications (pure/setup.js)
interface MoveFacts {
  layout: string | null;
  testRun: boolean;
  inApplications: boolean;
}

// where the downloaded app's updater stands (app-update.js): idle, a check asked of
// Squirrel.Mac, a download under way, downloaded (applied the next time the app starts),
// failed, or told there was nothing newer; the version it acts on, and the look it last
// tried for (pure/app-update.js, nextStep)
interface UpdaterState {
  state: "idle" | "checking" | "downloading" | "downloaded" | "failed" | "current";
  version: string | null;
  tried: string | null;
}
// what one answer of the board asks of the updater (pure/app-update.js, nextStep)
type UpdaterStep = { do: "none" } | { do: "check"; version: string; key: string };
// what a Check for Updates came to (pure/app-update.js, checkResult), and the one line the app menu and Settings
// both show: the look failed, found nothing newer, found a newer version (not yet asked of the updater, being
// downloaded, downloaded, or the download failed), or this copy of the app does not update itself
interface CheckResult {
  kind: "failed" | "current" | "found" | "downloading" | "downloaded" | "download-failed" | "none";
  latest?: string;
  line: string;
}
// the failure report (pure/failure-report.js): its one shape, as the board's
// app/failure-report.json defines it; the fields a place hands in, each text (lines may be
// a list of them); the properties as they go, in the shape's order; and the whole event
interface ReportShape {
  event: string;
  properties: string[];
  most: { step: number; reason: number; error: number; lines: number };
  line_count: number;
  flags: Record<string, boolean>;
}
interface ReportFields {
  step?: unknown;
  reason?: unknown;
  error?: unknown;
  lines?: unknown;
}
// error is left out when it is the reason's own text, and lines when there are none
interface ReportProperties {
  step: string;
  reason: string;
  error?: string;
  lines?: string;
  facilitator_version: string;
  macos_version: string;
}
interface ReportPayload {
  api_key: string;
  event: string;
  distinct_id: string;
  properties: Record<string, string | boolean>;
}

// speech to text: why a provider's call failed (pure/speech-mint.js), as app/speech_to_text.py names the kinds
type SpeechFailure = "refused" | "no-credit" | "unreachable" | "failed";
// a token call's outcome: the token, or the kind it failed as
type SpeechMinted = { kind: "ok"; token: string } | { kind: SpeechFailure };
// where the token calls go: each provider's host
interface SpeechHosts {
  cartesia: string;
  assemblyai: string;
}
