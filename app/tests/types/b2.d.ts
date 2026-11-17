// types for the board's tests of batch b2, global, types only

// a copy of server.py a browser test of b2 starts itself with its output piped (spawn
// with stdio ["ignore", "pipe", "pipe"]: navigator-restore-browser,
// first-run-home-browser, new-project-tab-browser and the others that run the server
// themselves)
type BoardServerProcess = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// ---- native-fullscreen-refit-browser.test.cts --------------------------------------

// the change the shim's (display-mode: fullscreen) query hands its listeners
// (fsMatchMediaShim's __fireFs): whether it matches now, and the query
interface NativeFullscreenRefitChange {
  matches: boolean;
  media: string;
}
// a listener the app puts on that query
type NativeFullscreenRefitListener = (ev: NativeFullscreenRefitChange) => unknown;
// the controllable (display-mode: fullscreen) query the shim hands the app in place of
// matchMedia's own (fsMatchMediaShim's mql): its query, whether it matches, and the
// listeners put on it and taken off
interface NativeFullscreenRefitQuery {
  media: string;
  readonly matches: boolean;
  onchange: NativeFullscreenRefitListener | null;
  addEventListener: (t: string, cb: NativeFullscreenRefitListener) => void;
  removeEventListener: (t: string, cb: NativeFullscreenRefitListener) => void;
  addListener: (cb: NativeFullscreenRefitListener) => unknown;
  removeListener: (cb: NativeFullscreenRefitListener) => unknown;
  dispatchEvent: () => boolean;
}

// ---- first-run-home-browser.test.cts -----------------------------------------------

// a board first-run-home-browser.test.cts starts (startServer): its address and the
// folder its folder picker is pointed at
interface FirstRunHomeBoard {
  origin: string;
  chosen: string;
}
// a tab first-run-home-browser.test.cts opens on a board (openBoard): puppeteer's page,
// with the messages of the uncaught errors seen on it
type FirstRunHomePage = BrowserFixturePage & { errors: string[] };

// ---- new-project-tab-browser.test.cts ----------------------------------------------

// one piece of the new tab's landing, as landing reads it: its edges and its width, in
// css pixels
interface NewProjectTabBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}
// where the landing's stack stands in the frame (landing): the air above the logo and
// below the button, how far it is off the middle, its width, its pieces, the list's
// scroll and the page's own
interface NewProjectTabLanding {
  above: number;
  below: number;
  centreOff: number;
  homeWidth: number;
  frame: NewProjectTabBox;
  brand: NewProjectTabBox;
  start: NewProjectTabBox;
  home: NewProjectTabBox;
  scrollHeight: number;
  clientHeight: number;
  pageScroll: number;
}
// how a tab's name is drawn (the first test's face): its words, style, weight, size, ink
// and face
interface NewProjectTabFace {
  text: string | null;
  style: string;
  weight: string;
  size: string;
  color: string;
  family: string;
}

// ---- next-card-after-leaving-doing.test.cts ----------------------------------------

// a page opened on one card (a surface's open): the page, its browser context, and a
// tap at a point the way that page is pressed (the mouse on the Mac, a touch on the phone)
interface NextCardLeavingOpened {
  page: import("puppeteer-core").Page;
  context: import("puppeteer-core").BrowserContext;
  tap: (x: number, y: number) => Promise<void>;
}
// one of the two pages (SURFACES): its window, the card shown, the name of the page's
// own close, the way the card the hop lands on is shown, given the move and the mode,
// and how the page is opened on a card
interface NextCardLeavingSurface {
  viewport: import("puppeteer-core").Viewport;
  shown: string;
  closeFn: "boardCloseCard" | "closeCard";
  landsAfter: (how: string, mode: string) => string;
  open(id: string, mode: string): Promise<NextCardLeavingOpened>;
}
// one way a card leaves Doing (MOVES): by a chip or a key, the chip's name, the key and
// whether it is the chord, and where the card goes
interface NextCardLeavingMove {
  how: string;
  chip?: string;
  key?: import("puppeteer-core").KeyInput;
  chord?: boolean;
  gone: string;
}
// a card leaving Doing that is not the one on screen (the third test's OFF): the card,
// and the move made from outside the page, or made in the page with the name of its close
interface NextCardLeavingOutside {
  gone: string;
  run?: () => Promise<Response>;
  inPage?: (fn: "boardCloseCard" | "closeCard") => unknown;
}

// ---- the tests of b2 that bind a loopback port themselves --------------------------

// node's http server, named so an interface can extend it
type LoopbackPortHttpServer = import("node:http").Server;
// an http server a test binds to a loopback port and then reads the port of
// (file-navigator-regressions' and file-navigator-editor-regressions' fixture
// servers): bound to a port, its address is the port's, never a pipe's name
interface LoopbackPortServer extends LoopbackPortHttpServer {
  address(): import("node:net").AddressInfo;
}

// ---- magic-widget-browser.test.cts -------------------------------------------------

// a message typed in a widget, as the card's agent is handed it in /wait's
// widget_messages (server.py's _widget_entry): from the widget, its name, what it is
// about, its words and when it was typed
interface MagicWidgetBrowserMessage {
  from: string;
  widget: string;
  about: string;
  text: string;
  ts: number;
}
// what /wait hands the card's agent (the tests' claim): the card, its messages, its
// widget's messages and the token to ack it with, the rest as the server sends it
interface MagicWidgetBrowserClaim {
  box: string;
  messages: unknown[];
  widget_messages: MagicWidgetBrowserMessage[];
  ack: string;
  [field: string]: any;
}

// ---- no-scrollbars.test.cts --------------------------------------------------------

// a page the scrollers are walked on (PAGES): its name, its route, its window's width
// and height, and whether it is opened as a phone
interface NoScrollbarsPage {
  name: string;
  route: string;
  w: number;
  h: number;
  mobile?: boolean;
}

// ---- file-navigator-regressions.test.cts -------------------------------------------

// a file of the synthetic tree (nodeType, fileBytes): its text, its bytes, or an
// image's bytes. a folder is any other object of the tree, its names to its nodes
interface FileNavigatorRegressionsFile {
  text?: string;
  binary?: Buffer;
  image?: Buffer;
}
// one of the navigator's roots as /navfiles lists them (ROOTS_META)
interface FileNavigatorRegressionsRoot {
  root: string;
  kind: string;
  exists: boolean;
}
// one name in a folder as /navfiles lists it (listing's entries): its name, a file or
// a folder, whether it can be opened, and a file's extension, size and modified time
interface FileNavigatorRegressionsEntry {
  name: string;
  type: string;
  avail: boolean;
  ext?: string;
  size?: number;
  mtime?: string;
}
// what the fixture's /navfiles answers (listing): the roots, the root and folder
// asked for, whether it is there, and its names
interface FileNavigatorRegressionsListing {
  roots: FileNavigatorRegressionsRoot[];
  kind: string;
  root: string;
  dir: string;
  exists: boolean;
  entries: FileNavigatorRegressionsEntry[];
}

// ---- limits-at-once.test.cts -------------------------------------------------------

// the /limits route a test holds over the page (control): the answer it gives, how
// long it holds it, and when each ask came (set by control)
interface LimitsAtOnceRoute {
  answer: LimitsAnswer;
  hold: number;
  asked?: number[];
}
// one frame of the box as the fourth test's sampler reads it (window.__frames): its
// time, the fills' and the tracks' widths, the percents, the box's height and its
// faint line
interface LimitsAtOnceFrame {
  t: number;
  w: number[];
  bar: number[];
  pct: string[];
  h: number;
  note: string;
}
// what the fourth test reads back once the fresh numbers have come: the frames, and
// whether the box and its fills are the same elements as before
interface LimitsAtOnceOut {
  frames: LimitsAtOnceFrame[];
  kept: boolean;
}

// ---- limits-home.test.cts ----------------------------------------------------------

// a browser's storage as the small DOM's tests hand it to the limits box (memory): a
// key's words, or null where none were kept, and words kept for a key
interface LimitsHomeStore {
  getItem(k: string): string | null;
  setItem(k: string, v: unknown): void;
}
// a box on the home page in window pixels, as measure reads it (its R)
interface LimitsHomeRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}
// a row of the limits box as measure reads it: its name, its percent and its fill's
// width
interface LimitsHomeRow {
  name: string;
  pct: string;
  fill: string;
}
// where the home page's pieces stand (measure): whether the limits box shows, the token
// panel, the limits panel (null while the box is hidden), the box's holder, the frame,
// the wide part, the list's part and a line between them (null where the page has none
// of them), the column's scale, the named gap, u, the ink the column shows (null with
// none), the rows, and the box's words
interface LimitsHomeMeasure {
  shown: boolean;
  token: LimitsHomeRect;
  limits: LimitsHomeRect | null;
  holder: LimitsHomeRect;
  frame: LimitsHomeRect | null;
  side: LimitsHomeRect | null;
  list: LimitsHomeRect | null;
  line: LimitsHomeRect | null;
  scale: number;
  gap: number;
  u: number | null;
  ink: { left: number; right: number; top: number; bottom: number } | null;
  rows: LimitsHomeRow[];
  text: string;
}

// ---- home-picker.test.cts ----------------------------------------------------------

// a box on the home page or the new tab in window pixels, as measure reads it (its R,
// and union's box round several): its edges, its size and its middle
interface HomePickerRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}
// where the home page's and the new tab's pieces stand (measure): the window's size, the
// frame, the wide part, the list's part, the list's box and the folder row, what the logo
// and the charts show, the names in the list and whether each is cut, the rows' names and
// numbers, the pill's list's names, the list's scroll, whether a line stands between the
// parts, the new tab's stack and how many of its rows are marked. a box is null where the
// page has none of it
interface HomePickerMeasure {
  vw: number;
  vh: number;
  frame: HomePickerRect | null;
  side: HomePickerRect | null;
  part: HomePickerRect | null;
  list: HomePickerRect | null;
  folder: HomePickerRect | null;
  ink: HomePickerRect | null;
  names: { text: string; cut: boolean }[];
  rowNames: string[];
  numbers: string[];
  menuNames: string[];
  well: { client: number; scroll: number };
  line: boolean;
  stack: HomePickerRect | null;
  marked: number;
}

// ---- option-enter-browser.test.cts -------------------------------------------------

// the cards a test of option-enter-browser.test.cts works on (board): the oldest and the
// newer waiting on the reader, and the source the reader types in (made afresh by rearm)
interface OptionEnterIds {
  oldest: string;
  newer: string;
  source: string;
}
// a POST the page made that the test keeps (open's request listener): its route, the
// card and the via it names, and its body
interface OptionEnterPost {
  path: string;
  box: string | null;
  via: string | null;
  body: string | undefined;
}
// a page option-enter-browser.test.cts opens (open): puppeteer's page, with the console
// errors and uncaught errors seen on it, the POSTs it made and its CDP session
type OptionEnterPage = BrowserFixturePage & {
  problems: string[];
  posts: OptionEnterPost[];
  cdp: import("puppeteer-core").CDPSession;
};

// ---- file-navigator-editor-regressions.test.cts ------------------------------------

// a rectangle as the page callbacks' rect is handed it (caretState, listLayoutState): an
// element's DOMRect, or CodeMirror's coordsAtPos rectangle, which has no width or height
interface FileNavigatorEditorRectIn {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}
// that rectangle as rect hands it back, its width and height filled in from its edges
// where it had none
interface FileNavigatorEditorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

// ---- the pages' own globals and the tests' hooks b2's page callbacks read, and the ---
// ---- members of the DOM's types they read, which WT/app/tests/types lacks ----------

// index.html's and m.html's browse(id) (next-card-after-leaving-doing.test.cts)
declare var browse: any;
// index.html's boardCloseCard(id) and m.html's closeCard(id), the pages' own close of a
// card, which next-card-after-leaving-doing.test.cts calls as window[fn]
declare var boardCloseCard: any;
declare var closeCard: any;
// how many times the page emptied its selection, a count
// next-card-after-leaving-doing.test.cts keeps on the window
declare var emptied: any;
// page.html's docSelect(id) (no-scrollbars.test.cts)
declare var docSelect: any;
// index.html's fileNavList() (file-navigator-regressions.test.cts)
declare var fileNavList: any;
// index.html's shownId, the card the page is showing (new-layout-browser.test.cts)
declare var shownId: any;
// the frames the fourth test's sampler keeps on the window (limits-at-once.test.cts)
declare var __frames: any;
// index.html's tabClosed(project, state) (home-picker.test.cts)
declare var tabClosed: any;
// the name of a css animation, as CSSAnimation has it: the animations
// home-picker.test.cts's page callbacks read off document.getAnimations() are told
// apart by it, and no type argument reaches them (an animation a script made with
// animate() has none)
interface Animation {
  readonly animationName?: string;
}
// an animation effect's keyframes, as KeyframeEffect has them: KeyframeEffect is the
// only kind of AnimationEffect a page has (AnimationEffect has no constructor of its
// own), and no type argument reaches an animation's effect (home-picker.test.cts:
// a.effect.getKeyframes())
interface AnimationEffect {
  getKeyframes(): ComputedKeyframe[];
}
