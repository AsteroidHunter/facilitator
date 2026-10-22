// shapes shared by the app's main-process modules (global, types only)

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
// readers below check every field they use, by its type, before trusting it
type UncheckedJson = Record<string, any>;

// a terminal command of the test channel, as pure/commands.js reads it
interface TerminalCommand {
  verb: "terminal";
  op: string;
  name?: string;
  text?: string;
  id?: number;
  count?: number;
  answer?: string;
  height?: number;
  on?: boolean;
  ms?: number;
}

// a test-channel command once checked (pure/commands.js): its verb and options, or
// why it was refused
type ChannelCommand =
  | { error: string }
  | { verb: "probe"; file: string }
  | { verb: "capture"; path: string; view?: "find" | "terminal" | "window" }
  | { verb: "full-screen"; on: boolean }
  | { verb: "find"; text: string }
  | { verb: "window"; op?: string; width?: number; height?: number }
  | TerminalCommand
  | { verb: "leave"; answer?: "leave" | "stay" }
  | { verb: "tray"; click?: string }
  | { verb: "quit-question"; answer?: "quit" | "cancel"; dontAsk?: boolean }
  | { verb: string };

// an environment as a process is given it: names to values
type Environment = Record<string, string>;

// what starts the usable clock (pure/clock.js): a main-frame commit of an address,
// or the window shown again
type UsableEvent = { type: "commit"; url: string } | { type: "shown"; wasClosed: boolean };

// where the board folder came from (pure/config.js): the environment, the file baked
// into the bundle, or nowhere
type ConfigSource = "env" | "file" | "none";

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

// the environment as the app reads it: process.env, or a test's own
type EnvVars = Record<string, string | undefined>;

// Contents/Resources/facilitator-app.json as the build bakes it
interface BakedApp {
  checkout?: string | null;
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

// the menu bar item's line about the board (pure/tray-menu.js)
interface TrayBoard {
  state: "running" | "starting" | "stopped" | "failed";
  port?: number;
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
  login?: LoginItem | null;
  on: MenuHandlers;
}

// the handlers main.js gives the app menu's and the menu bar item's templates
interface MenuHandlers {
  terminal: (name: string) => void;
  login: () => void;
  find: () => void;
  zoom: (direction: number) => void;
  board: () => void;
  pageView: () => void;
  devTools: () => void;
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

// a picture the page hands to the share menu, once checked (pure/share.js)
interface SharedPicture {
  name: string;
  bytes: Uint8Array;
}
