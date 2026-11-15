// types for the board's tests of batch b3, global, types only

// what panel-picture-browser.test.cts's panel reads of the picture panel: the picture's
// address, whether it is hidden, its drawn width, and whether the panel is filled
interface PanelPictureShown {
  src: string;
  hidden: boolean | "until-found";
  width: number;
  filled: boolean;
}

// an element's box as right-toolbar-hidden-browser.test.cts's look reads it: its left
// and top, its width and height, its right and bottom edges
interface RightToolbarHiddenBox {
  x: number;
  y: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}
// what right-toolbar-hidden-browser.test.cts's look reads of the board: the toolbar's
// parts still in the page, the tool buttons, the railTool entry point's type, the drawer
// state, the window's size, and the boxes of the frame, the bar, the house, the gear,
// their marks and the bell
interface RightToolbarHiddenLook {
  absent: string[];
  toolButtons: number;
  railTool: string;
  rail: string;
  wide: number;
  tall: number;
  frame: RightToolbarHiddenBox;
  bar: RightToolbarHiddenBox;
  house: RightToolbarHiddenBox;
  gear: RightToolbarHiddenBox;
  houseMark: RightToolbarHiddenBox;
  gearMark: RightToolbarHiddenBox;
  bell: RightToolbarHiddenBox;
}

// the wait for a target settings-other-window-browser.test.cts's open makes: its
// predicate reads the CDP target id puppeteer keeps on a target (internal to
// puppeteer, so missing from its types)
interface SettingsOtherWindowTargetWait {
  waitForTarget(predicate: (target: RespHarnessTarget) => boolean, options?: import("puppeteer-core").WaitForTargetOptions): Promise<import("puppeteer-core").Target>;
}
// the test Chrome settings-other-window-browser.test.cts connects to (browser):
// puppeteer's browser, with that wait
type SettingsOtherWindowBrowser = SettingsOtherWindowTargetWait & import("puppeteer-core").Browser;

// ---- the browser tests of batch b3 that serve their own copy of the board -----------

// node's http server, named so an interface can extend it (BoardCopyPortProbe)
type BoardCopyHttpServer = import("node:http").Server;
// an http server a browser test binds to a loopback port and then reads the port of
// (freePort in page-switcher-row, page-switcher-seat, page-error-reports-browser,
// project-list-view-browser, read-mark-fades-on-reply, reply-slide-stop and
// pwa-colors-browser, and the server pastureland-project-browser-hard-cut serves the
// pages from): bound to a port, its address is the port's, never a pipe's name
interface BoardCopyPortProbe extends BoardCopyHttpServer {
  address(): import("node:net").AddressInfo;
}
// a copy of server.py a browser test starts with its stdout and stderr piped to it
// (spawn with stdio ["ignore", "pipe", "pipe"])
type BoardCopyChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// ---- page-switcher-row.test.cts ----------------------------------------------------

// what page-switcher-row.test.cts's tagFocused reads of the mark it tags: its page, its
// tag name and its classes
interface PageSwitcherRowHeld {
  page: string | undefined;
  tag: string;
  cls: string;
}
// what page-switcher-row.test.cts's focusedNow reads of the element with the keys: its
// probe tag, its page and classes (null where it has none), and whether it is in the pill
interface PageSwitcherRowFocused {
  probe: string | null;
  page: string | null;
  cls: string | null;
  stillInPill: boolean;
}
// one page mark as page-switcher-row.test.cts's rowNow reads it: its page, its label and
// its probe tag
interface PageSwitcherRowMark {
  page: string | undefined;
  label: string | null;
  probe: string | null;
}

// ---- page-switcher-seat.test.cts ---------------------------------------------------

// one reading of page-switcher-seat.test.cts's SEAT_PROBE: the window's size, the
// switcher's box and its distance from the workspace's foot, whether it is on screen,
// in the lower half and centred, whether it covers the rail or the card, the room the
// card and the rail leave it, whether each is on screen, and the card's height
interface PageSwitcherSeatReading {
  w: number;
  h: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
  width: number;
  foot: number;
  fromFoot: number;
  onScreen: boolean;
  lowerHalf: boolean;
  centred: boolean;
  onRail: boolean;
  onCard: boolean;
  cardClear: number;
  railClear: number;
  cardOnScreen: boolean;
  railOnScreen: boolean;
  cardHeight: number;
}

// ---- responsive-workspace-browser.test.cts -----------------------------------------

// a region's box as responsive-workspace-browser.test.cts's regionRects reads it (the
// clock, the ticket list, the first box and the main pane): its left and top, its right
// and bottom edges, its width and height
interface ResponsiveWorkspaceRect {
  x: number;
  y: number;
  right: number;
  bottom: number;
  w: number;
  h: number;
}
// what responsive-workspace-browser.test.cts's twoPaneSnap reads of a region (rectOf):
// whether any of it is on screen, whether all of it is, and its left edge in the
// design's pixels
interface ResponsiveWorkspacePaneRect {
  onScreen: boolean;
  fullyOn: boolean;
  designX: number;
}

// ---- quick-notes-hidden.test.cts ---------------------------------------------------

// what quick-notes-hidden.test.cts's entryPoints reads of a page: how many peeks and
// chips, overlay parts and open overlays it holds, the typeof of the quick note's three
// page functions, and whether the board's last reading carries quick notes (null
// before the board has one)
interface QuickNotesHiddenEntryPoints {
  peek: number;
  overlay: number;
  open: number;
  wiring: string[];
  quicknotes: boolean | null;
}

// ---- right-toolbar-browser.test.cts ------------------------------------------------

// an element's box as right-toolbar-browser.test.cts's geo reads it (R): its left and
// top, its width and height, its right and bottom edges
interface RightToolbarBox {
  x: number;
  y: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}
// what right-toolbar-browser.test.cts's geo reads of the board: the open tool, the
// boxes of the frame, the panel, the toolbar and the notes button, the panel's width and
// the gap as the page's variables set them, the top bar's items, the board's scale, the
// conversation's box, the button's pressed state and mark, and the tool kept in storage
interface RightToolbarGeo {
  rail: string;
  frame: RightToolbarBox;
  panel: RightToolbarBox;
  toolbar: RightToolbarBox;
  button: RightToolbarBox;
  panelW: number;
  inset: number;
  bar: { house: RightToolbarBox; tabs: RightToolbarBox; pen: RightToolbarBox; gear: RightToolbarBox };
  scale: number;
  main: RightToolbarBox;
  pressed: string | null;
  on: boolean;
  stored: string | null;
}
// what right-toolbar-browser.test.cts reads of a top bar button's icon (one): its svg's
// size, stroke and fill attributes, the button's colour and padding, and its width
interface RightToolbarIcon {
  w: string | null;
  h: string | null;
  sw: string | null;
  cap: string | null;
  join: string | null;
  fill: string | null;
  color: string;
  padding: string;
  box: number;
}

// ---- pwa-colors-browser.test.cts ---------------------------------------------------

// where pwa-colors-browser.test.cts reads a pixel of the phone page's screenshot: above
// the card, at the paper's top and just inside it, in css pixels
type PwaColorsPoints = Record<"canvas" | "abovePage" | "insidePage", { x: number; y: number }>;
// what pwa-colors-browser.test.cts's capture reads of the phone page: the paper's, the
// body's, the card's and the card list's fills, each card list row, the shade's fill and
// opacity, the paper's top and scale, whether the drawer and the settings are open, the
// selected card's answer length, the running transitions, the points to read the
// screenshot at, and the pixels read there (each an rgb triple), which capture adds
// once the screenshot is taken
interface PwaColorsState {
  pageFill: string;
  pageImage: string;
  bodyFill: string;
  cardFill: string;
  listFill: string;
  drawerItems: { id: string | undefined; classes: string; fill: string }[];
  scrimFill: string;
  scrimOpacity: number;
  pageTop: number;
  pageScale: number;
  drawerOpen: boolean;
  settingsOpen: boolean;
  paneReplyLength: number;
  transitions: number;
  points: PwaColorsPoints;
  pixels?: Record<string, number[]>;
}
// one of pwa-colors-browser.test.cts's captures (capture): its name and what it read
interface PwaColorsShot extends PwaColorsState {
  name: string;
}

// ---- read-mark-fades-on-reply.test.cts ---------------------------------------------

// a change read-mark-fades-on-reply.test.cts's openPage notes on the page: its observer
// watches attributes only (data-mark and class), so each change it is handed is an
// attribute's, made on an element
type ReadMarkAttributeRecord = MutationRecord & { readonly target: Element };
// what read-mark-fades-on-reply.test.cts's markOf reads of a card's sent or answered
// panel (read): its word and tag (null where it has none), whether it keeps the word's
// room, and what its ::after draws
interface ReadMarkPanel {
  mark: string | null;
  tag: string | null;
  kept: boolean;
  after: string;
}
// one frame of the picture of the sent panel the page turn carries up, as
// read-mark-fades-on-reply.test.cts's watchSheet reads it (window.__frames): when, what
// its ::after draws and how strongly, whether the word is going, the properties that
// move, the picture's size, and the word on the new page's panel ("no picture" where
// there is none)
interface ReadMarkFrame {
  at: number;
  content: string;
  opacity: number;
  gone: boolean;
  props: string;
  size: string;
  freshMark: string | null;
}

// ---- settings-move-browser.test.cts ------------------------------------------------

// a box of the board as settings-move-browser.test.cts's boardFacts reads it, in stage
// pixels: whether it is put away, its left and top, its width and height
interface SettingsMoveRegion {
  hidden: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}
// a task heading of the typed page as settings-move-browser.test.cts reads it
// (docTasks.load): its id, its name and the chats filed under it
interface SettingsMoveTask {
  id: string;
  title: string;
  boxes: string[];
}
// what settings-move-browser.test.cts's typedFacts reads of the typed page: its task
// headings as kept and as drawn, its paper and outline width, and whether formatting
// while typing is on
interface SettingsMoveTyped {
  tasks: SettingsMoveTask[];
  headings: string[];
  paper: string;
  tocw: string;
  format: boolean;
}

// ---- page-error-reports-browser.test.cts -------------------------------------------

// one line of the board's client log as page-error-reports-browser.test.cts reads it
// (reports, a line of logs/client-*.jsonl): its kind and the page that sent it, the rest
// as the board writes it (a report's own fields, which a line of another kind may lack,
// and the kind of window and the page load's id where the page sent them)
interface PageErrorReportsLine {
  kind: string;
  page: string;
  [field: string]: any;
}

// ---- project-list-view-browser.test.cts --------------------------------------------

// a view of a lane's card list as project-list-view-browser.test.cts names it (the
// views the page's buttons pick, and what expected and docExpected hold for each)
type ProjectListViewName = "todo" | "deferred" | "done";

// ---- reply-slide-stop.test.cts -----------------------------------------------------

// one animation frame as reply-slide-stop.test.cts's RECORD reads it, from the reply's
// delivery on: whether the reading area is on show, its scroll and how far it can
// scroll, whether the page turn's sheet is up, and where the rising sent panel, the
// card's own panel and the reply's gap under it stand (null where there is none)
interface ReplySlideFrame {
  shown: boolean;
  scroll: number;
  range: number;
  sheet: boolean;
  rising: number | null;
  panel: number | null;
  gap: number | null;
}

// ---- reply-chime-browser.test.cts --------------------------------------------------

// a change asked of an audio param of reply-chime-browser.test.cts's stand-in audio
// context, as it records it: how ("set", "linear" or "exp"), to what value, and when
type ReplyChimeParamCall = [string, number, number];
// an audio param of the stand-in (param): its value, the changes asked of it, and the
// three ways the chime asks one
interface ReplyChimeParam {
  value: number;
  calls: ReplyChimeParamCall[];
  setValueAtTime(v: number, t: number): ReplyChimeParam;
  linearRampToValueAtTime(v: number, t: number): ReplyChimeParam;
  exponentialRampToValueAtTime(v: number, t: number): ReplyChimeParam;
}
// what makes a node of the stand-in (node's extra, from createGain and
// createOscillator): its kind, for a gain its gain, for an oscillator its wave, its
// frequency, when it was asked to start and stop, and those two asks
interface ReplyChimeNodeParts {
  kind: string;
  gain?: ReplyChimeParam;
  type?: string;
  frequency?: ReplyChimeParam;
  startAt?: number;
  stopAt?: number;
  start?(t: number): void;
  stop?(t: number): void;
}
// how a node of the stand-in is linked (node's own part): the nodes it was connected
// to (a node, or the context's destination, any as a fake's are) and how it connects
interface ReplyChimeNodeLinks {
  to: any[];
  connect(next: any): any;
}
// a node of the stand-in (node): its parts and its links
interface ReplyChimeNode extends ReplyChimeNodeParts, ReplyChimeNodeLinks {}
// one of the stand-in's audio contexts (Context): whether it may play, its clock, its
// destination, the gains and oscillators made on it, and how they are made
interface ReplyChimeContext {
  state: AudioContextState;
  currentTime: number;
  destination: { kind: string };
  gains: ReplyChimeNode[];
  oscs: ReplyChimeNode[];
  createGain(): ReplyChimeNode;
  createOscillator(): ReplyChimeNode;
  resume(): Promise<void>;
}
// one note of a chime as the stand-in reads it back (rings): its wave and frequency,
// when it was asked to start and stop (undefined where it was not), and its gain's
// changes
interface ReplyChimeNote {
  type: string | undefined;
  freq: number;
  start: number | undefined;
  stop: number | undefined;
  env: ReplyChimeParamCall[];
}
// one chime as the stand-in reads it back (rings): a gain connected to a destination,
// its volume and the notes played into it
interface ReplyChimeRing {
  volume: number;
  notes: ReplyChimeNote[];
}
// what reply-chime-browser.test.cts's stand-in keeps on the window (window.__audio):
// whether a click or key press has happened, how many contexts were made and resumed,
// the contexts, and the chimes rung (rings, set once the stand-in is in)
interface ReplyChimeAudio {
  gesture: boolean;
  made: number;
  resumes: number;
  contexts: ReplyChimeContext[];
  rings?: () => ReplyChimeRing[];
}
// how reply-chime-browser.test.cts's open opens the board: with the stand-in armed by a
// click already or not, or with prep run instead before the page's own scripts, the
// storage the page starts with, and the window's size
interface ReplyChimeOpenOptions {
  armed?: boolean;
  prep?: () => unknown;
  storage?: Record<string, string> | null;
  viewport?: import("puppeteer-core").Viewport;
}
// the board reply-chime-browser.test.cts's second-window test opens (open): the
// harness's board with the browser context it was opened in, which is a whole
// BrowserContext when the harness launched its own browser (in connect mode it is only
// what closes the tab, and the test's newPage on it throws)
interface ReplyChimeLaunchedBoard {
  context: import("puppeteer-core").BrowserContext;
  page: BrowserFixturePage;
  problems: string[];
}
// what reply-chime-browser.test.cts reads of a button on the bar (dress): its ink,
// face, border, shadow, corners, glass and padding, its mark's size and middle, its
// own middle and size, where it stands, and whether it is on the bar
interface ReplyChimeDress {
  color: string;
  background: string;
  border: string;
  shadow: string;
  radius: string;
  glass: boolean;
  padding: string;
  mark: string;
  markMid: number[];
  boxMid: number[];
  w: number;
  h: number;
  mid: number;
  left: number;
  right: number;
  inBar: boolean;
}

// ---- settings-page-browser.test.cts ------------------------------------------------

// the settings page's box in fractions of the window, as settings-page-browser.test.cts's
// share reads it: how much of the window it takes across and down, and how far it
// stands from each edge
interface SettingsPageShare {
  across: number;
  down: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
// what settings-page-browser.test.cts reads of a button on the bar (dress, the bar's
// case): its face, border, shadow and ink, its mark's size, and whether it is on the bar
interface SettingsPageBarDress {
  background: string;
  border: string;
  shadow: string;
  color: string;
  mark: string;
  inBar: boolean;
}
// the stand-in needs settings-page-browser.test.cts hands the quick note's overlay to
// build it in the board (quickNoteOverlay's options, as card-logic.js names them): a
// fetch that answers no notes, the page's storage, no cards, and the window's timers
interface SettingsPageQuickNoteStandIn {
  fetch: () => Promise<{ ok: boolean; json: () => Promise<{ notes: unknown[] }> }>;
  storage: Storage;
  boxes: () => unknown[];
  schedule: (fn: () => void, ms: number) => unknown;
  cancel: (id: number) => void;
}
// the glass settings-page-browser.test.cts reads of the quick note's card and of the
// settings page (dress, the wide case): corners, edge and shadow, backdrop filter,
// tint and surface layers
interface SettingsPageGlass {
  radius: string;
  shadow: string;
  filter: string;
  tint: string;
  layers: string;
}
// what settings-page-browser.test.cts's switchLook reads of the formatting switch: its
// size, corners, appearance, track and accent colours, role, the knob's colour and
// shift, whether it is on, and whether the keyboard reaches it
interface SettingsPageSwitchLook {
  width: number;
  height: number;
  radius: string;
  appearance: string;
  background: string;
  accent: string;
  role: string | null;
  knob: string;
  knobShift: number;
  checked: boolean;
  tabbable: boolean;
}
// one window button as settings-page-browser.test.cts's lightsOf reads it: its classes
// and tag, where it stands in the page and its size, its corners, face, ring and
// pointer, its mark's strength (null with no mark), whether the keyboard reaches it,
// its aria-disabled, words, label and hint
interface SettingsPageLight {
  cls: string;
  tag: string;
  left: number;
  top: number;
  width: number;
  height: number;
  radius: string;
  background: string;
  ring: string;
  cursor: string;
  symbol: string | null;
  focusable: boolean;
  disabled: string | null;
  text: string;
  label: string | null;
  title: string | null;
}
// what settings-page-browser.test.cts's lightsOf reads of the page's window buttons:
// each button, whether the old close mark is there, and the page's width
interface SettingsPageLights {
  boxes: SettingsPageLight[];
  closeMark: boolean;
  pageWidth: number;
}

// ---- page globals and element members the shared declaration files lack -------

// what batch b3's page callbacks read that WT/app/tests/types/page-globals.d.ts and
// dom.d.ts do not declare: a page's own globals, typed any as page-globals.d.ts types
// them (each one's type is its page's own), and members of an element the DOM types as
// a plain Element, each with the type the html element that has it gives it

// qnOpen: the quick note's opener, which quick-notes-hidden.test.cts checks no page
// still has (typeof qnOpen)
declare var qnOpen: any;
// __frames: the frames read-mark-fades-on-reply.test.cts's watchSheet gathers on the
// window, which the test reads back (each a ReadMarkFrame there)
declare var __frames: any;
// __audio: the stand-in audio context's record reply-chime-browser.test.cts keeps on
// the window (a ReplyChimeAudio there)
declare var __audio: any;
// safari's own name for the audio context, before it had the standard one, which
// reply-chime-browser.test.cts's stand-in replaces too; as the product declares it on
// the window (app/ts/types/globals.d.ts)
interface Window {
  webkitAudioContext?: typeof AudioContext;
}
// members of an element puppeteer hands settings-page-browser.test.cts's callbacks
// typed only by its selector: a button's hint, as HTMLElement has it ($eval("#setbtn",
// el => el.title)), a switch's state, as HTMLInputElement has it ($eval("#setformat",
// el => el.checked)), and whether a button is turned off, as HTMLButtonElement has it
// ($eval("#signout", el => el.disabled))
interface Element {
  title: string;
  checked: boolean;
  disabled: boolean;
}
