// the tests' key and browser helpers as their callers see them: the small DOM the Mac
// board's and the phone page's key handlers run over (hotkey-pages.cts), the typing box
// checks' board and background tabs (box-typing-fixture.cts), the compose checks' board
// and background tabs (compose-cdp-fixture.cts) and the responsive checks' board and
// browser (resp-harness.cts).
// global, types only

// ---- hotkey-pages.cts: the small DOM -----------------------------------------------

// what a node of the small DOM is made with (make, the Node constructor): its id, its
// classes as one space-separated string, and its attributes
interface HotkeyPagesNodeOptions {
  id?: string;
  cls?: string;
  attrs?: Record<string, string>;
}
// the event a node's listener is handed: a key the page model sends through capture,
// target and bubble (page-event-model.cts's dispatch), or a bare event made by hand
// with its target: the blur a node sends its blur listeners when it loses the focus
// (lostFocus), or one a test hands a listener itself, with its type and the fields the
// page's handler reads (a click's button, new-card-plus)
type HotkeyPagesEvent = PageEventModelEvent | HotkeyPagesBareEvent;
interface HotkeyPagesBareEvent {
  target: HotkeyPagesNode;
  type?: string;
  [field: string]: unknown;
}
// a listener's function, and the page's keydown handler set through onkeydown
type HotkeyPagesHandler = (e: HotkeyPagesEvent) => unknown;
// a listener put on a node (addEventListener): its event, its function, and whether it
// listens in the capture phase
interface HotkeyPagesListener {
  type: string;
  fn: HotkeyPagesHandler;
  capture: boolean;
}
// a node's classList, over the node's own set of classes
interface HotkeyPagesClassList {
  contains(c: string): boolean;
  add(...cs: string[]): void;
  remove(...cs: string[]): void;
  toggle(c: string, on?: boolean): boolean;
}
// a node of the small DOM (hotkey-pages.cts's Node): an element, the document or the
// window, with its place in the tree, its listeners, its words (text, also its
// textContent and value) and the few members of an element the pages' handlers read.
// idl is the listener onkeydown hangs, keyHandler the handler it calls, onblur the
// page's own blur handler when it set one, innerHTML the markup the page's own code
// writes on a node (index.html's plus under the ticket list), which the small DOM
// keeps as it was written and never parses
interface HotkeyPagesNode {
  doc: HotkeyPagesDom;
  tag: string;
  parent: HotkeyPagesNode | null;
  children: HotkeyPagesNode[];
  listeners: HotkeyPagesListener[];
  id: string;
  text: string;
  classes: Set<string>;
  attrs: Map<string, string>;
  dataset: Record<string, string>;
  style: Record<string, unknown>;
  classList: HotkeyPagesClassList;
  idl?: HotkeyPagesHandler;
  keyHandler?: HotkeyPagesHandler | null;
  onblur?: (() => unknown) | null;
  innerHTML?: string;
  readonly isConnected: boolean;
  readonly isContentEditable: boolean;
  textContent: string;
  value: string;
  onkeydown: HotkeyPagesHandler | null;
  appendChild(child: HotkeyPagesNode): HotkeyPagesNode;
  remove(): void;
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  hasAttribute(k: string): boolean;
  removeAttribute(k: string): void;
  matches(selector: string): boolean;
  closest(selector: string): HotkeyPagesNode | null;
  contains(other: HotkeyPagesNode | null): boolean;
  querySelector(selector: string): HotkeyPagesNode | null;
  querySelectorAll(selector: string): HotkeyPagesNode[];
  addEventListener(type: string, fn: HotkeyPagesHandler, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, fn: HotkeyPagesHandler, options?: boolean | EventListenerOptions): void;
  focus(): void;
  blur(): void;
  lostFocus(): void;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number };
  scrollIntoView(): void;
  select(): void;
}
// the small DOM's document node: the members dom() and base() give it, the body, the
// html element, the node with the focus, and the document's own lookups
interface HotkeyPagesDocument extends HotkeyPagesNode {
  body?: HotkeyPagesNode;
  documentElement?: HotkeyPagesNode;
  activeElement?: HotkeyPagesNode;
  createElement?: (tag: string) => HotkeyPagesNode;
  createRange?: () => { selectNodeContents(): void };
  getElementById?: (id: string) => HotkeyPagesNode | null;
}
// the small DOM's window node, with the matchMedia base() gives it
interface HotkeyPagesWindow extends HotkeyPagesNode {
  matchMedia?: (query: string) => { matches: boolean };
}
// the small DOM (dom()): its window, document, html and body, the maker of its nodes,
// and a lookup by id from the document down
interface HotkeyPagesDom {
  window: HotkeyPagesWindow;
  document: HotkeyPagesDocument;
  html: HotkeyPagesNode;
  body: HotkeyPagesNode;
  make(tag: string, parent: HotkeyPagesNode | null, opts?: HotkeyPagesNodeOptions): HotkeyPagesNode;
  byId(id: string): HotkeyPagesNode | null;
}

// ---- hotkey-pages.cts: the cards and the pages -------------------------------------

// a card's parts as the pages' handlers find them on the card's record (card's el): its
// box, title, answer and its scroller, the answered and sent panels' holders, the box
// being typed in, the four chips and the history arrow, and whether the box has the
// focus. answ, sentwrap and sent are the answered bubble, the sent bubbles' holder and
// the lowest sent bubble, which a test seats on the card the way the page's own
// renderer hangs them (bubble-keys)
interface HotkeyPagesCardEls {
  box: HotkeyPagesNode;
  titleEl: HotkeyPagesNode;
  replyview: HotkeyPagesNode;
  reply: HotkeyPagesNode;
  answwrap: HotkeyPagesNode;
  pendwrap: HotkeyPagesNode;
  ta: HotkeyPagesNode;
  sun: HotkeyPagesNode;
  dock: HotkeyPagesNode;
  arc: HotkeyPagesNode;
  x: HotkeyPagesNode;
  histUp: HotkeyPagesNode;
  field: { focused(): boolean };
  answ?: HotkeyPagesNode | null;
  sentwrap?: HotkeyPagesNode;
  sent?: HotkeyPagesNode | null;
}
// the nodes of a card a key is pressed on (card's parts): its title, chips and history
// arrow, the code block's copy button, the answered and sent panels' rows, the box
// being typed in and the answer
interface HotkeyPagesCardParts {
  title: HotkeyPagesNode;
  sun: HotkeyPagesNode;
  dock: HotkeyPagesNode;
  arc: HotkeyPagesNode;
  x: HotkeyPagesNode;
  histUp: HotkeyPagesNode;
  copy: HotkeyPagesNode;
  answeredRow: HotkeyPagesNode;
  pendRow: HotkeyPagesNode;
  ta: HotkeyPagesNode;
  reply: HotkeyPagesNode;
}
// a card as both pages build it (card): the record the page reads and the nodes a key
// is pressed on
interface HotkeyPagesCard {
  el: HotkeyPagesCardEls;
  parts: HotkeyPagesCardParts;
}
// a key as KEYS names it: the key and code a browser sends, and the modifiers held
interface HotkeyPagesKey {
  key: string;
  code: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}
// a card in the pages' lastState: its id, lane and section, whether it is the testing
// card, and its state
interface HotkeyPagesBox {
  id: string;
  project: string;
  bucket: string;
  testing?: boolean;
  state?: string;
}
// what a key did (press, send): the event as dispatch left it, the page actions it
// asked for, each written as one line ("tab two"), and the node it was pressed on
interface HotkeyPagesPress {
  e: PageEventModelEvent;
  calls: string[];
  target: HotkeyPagesNode;
}
// the vm context the Mac board's handlers run in (macPage's ctx): the page's own
// globals, any as a vm hands them back, and inlineEdit, which the goal box's place
// hands a save callback, as index.html declares it (there once its source is run)
interface HotkeyPagesMacContext extends NodeJS.Dict<any> {
  inlineEdit?: (spanEl: HotkeyPagesNode, initial: string, onSave: (v: string) => unknown) => void;
}
// the Mac board's actions macPage stands in for, as index.html calls them: a new card
// in a lane, a lane's tab, a step left or right, the card on from the board, a random
// card, the cards the board walks, the lanes on the bar, a lane's page on show, the
// small card's new card and step, where a card leaves to, and the two the keys only call
interface HotkeyPagesMacFakes {
  newCard: (project: string) => unknown;
  setTab: (project: string) => unknown;
  nav: (dx: number) => unknown;
  boardAdvance: (id: string) => unknown;
  browse: (id: string) => unknown;
  viewPool: (state: { boxes: HotkeyPagesBox[] }) => HotkeyPagesBox[];
  rowsOf: () => string[];
  curPage: (st: { pages?: Record<string, { id: string; kind: string }[]> }, project: string) => { id: string; kind: string } | null;
  miniCreate: () => unknown;
  miniStep: (dir: number) => unknown;
  cardDeparture: () => { order: string[]; section: string };
  selectNextCard(): void;
  closeProjMenu(): void;
}
// the phone page's actions phonePage stands in for, as m.html calls them: the menu out
// and the drawer, a menu shown or hidden, the drawer shut, a new card, a lane's tab, a
// row of the lane list chosen, the lanes on the bar, a step to the next card, the card
// on from the phone, the cards the phone walks, a card browsed to or selected, the
// drawer's pick, the list's section and the one set, a diagnostic saved and a card closed
interface HotkeyPagesPhoneFakes {
  menuOut: () => HotkeyPagesNode | null;
  drawerOpen: () => boolean;
  showMenu: (panel: HotkeyPagesNode) => void;
  hideMenu: () => void;
  closeDrawer: () => void;
  createCard: () => void;
  setTab: (project: string) => unknown;
  chooseRow: (row: HotkeyPagesNode) => unknown;
  barProjects: () => string[];
  stepCard: (dir: number) => unknown;
  phoneAdvance: (id: string) => unknown;
  navigationPool: (state: { boxes: HotkeyPagesBox[] }) => HotkeyPagesBox[];
  browse: (id: string) => void;
  select: (id: string) => unknown;
  syncDrawerPick: () => null;
  curView: () => string;
  setView: (v: string) => unknown;
  saveDiagnostic: () => unknown;
  closeCard: (id: string) => unknown;
}
// the Mac board with its handlers running (macPage): the DOM, the vm context, the page
// actions asked for so far, what the small card's box sent, the two cards, the small
// card's title and box, the goal's words, the places a key is pressed in, and the two
// ways to press one
interface HotkeyPagesMac {
  doc: HotkeyPagesDom;
  ctx: HotkeyPagesMacContext;
  calls: unknown[][];
  sent: string[];
  a: HotkeyPagesCard;
  b: HotkeyPagesCard;
  mtitle: HotkeyPagesNode;
  mta: HotkeyPagesNode;
  goaltext: HotkeyPagesNode;
  places: Record<string, () => HotkeyPagesNode>;
  press(place: string, name: string, over?: Partial<PageEventModelEvent>): HotkeyPagesPress;
  send(target: HotkeyPagesNode, name: string, over?: Partial<PageEventModelEvent>): HotkeyPagesPress;
}
// the phone page with its handlers running (phonePage): the DOM, the vm context, the
// page actions asked for so far, the two cards, the card list's rows, the menu that is
// out, the card list, the places a key is pressed in, and the two ways to press one
interface HotkeyPagesPhone {
  doc: HotkeyPagesDom;
  ctx: import("node:vm").Context;
  calls: unknown[][];
  a: HotkeyPagesCard;
  b: HotkeyPagesCard;
  rows: HotkeyPagesNode[];
  state: { menu: HotkeyPagesNode | null };
  tickets: HotkeyPagesNode;
  places: Record<string, () => HotkeyPagesNode>;
  press(place: string, name: string, over?: Partial<PageEventModelEvent>): HotkeyPagesPress;
  send(target: HotkeyPagesNode, name: string, over?: Partial<PageEventModelEvent>): HotkeyPagesPress;
}

// ---- the board's /state, as the browser fixtures read it ---------------------------

// a card in the board's /state (box-typing-fixture.cts's sentTexts, compose-cdp-
// fixture.cts's sentTexts and clearLane): its id and lane, whether it is done or parked,
// and the texts still waiting to be sent, the rest as the server sends it
interface BrowserFixtureBoardCard {
  id: string;
  project: string;
  done?: boolean;
  parked?: boolean;
  pendingTexts?: string[];
  [field: string]: any;
}
// the board's /state: its cards, the rest as the server sends it
interface BrowserFixtureBoardState {
  boxes: BrowserFixtureBoardCard[];
  [field: string]: any;
}
// the listener puppeteer hands a page's uncaught error (pageerror): an Error, or the
// value the page threw, which puppeteer types unknown; read as a catch reads what it
// caught, any (the fixtures read its message)
interface BrowserFixturePageErrors {
  on(type: "pageerror", handler: (error: any) => void): import("puppeteer-core").Page;
}
// a page a browser fixture opens, its pageerror listener as above
type BrowserFixturePage = BrowserFixturePageErrors & import("puppeteer-core").Page;
// what a POST to the board answered (api): its status and its json body
interface BrowserFixtureAnswer {
  status: number;
  body: any;
}

// ---- box-typing-fixture.cts --------------------------------------------------------

// the stand-in visual viewport's geometry the phone's keyboard is played on
// (fakeViewport): the height the keyboard leaves, null for the window's own, its top
// and its scale
interface BoxTypingViewportGeometry {
  height: number | null;
  offsetTop: number;
  scale: number;
}
// how a background tab is opened (open): with the browser's storage for the board
// emptied first (fresh, unless false), and with the stand-in visual viewport
interface BoxTypingOpenOptions {
  fresh?: boolean;
  fakeViewport?: boolean;
}
// a background tab on the board (open): its page, and the page errors and the board's
// own console errors seen on it
interface BoxTypingTab {
  page: BrowserFixturePage;
  problems: string[];
}
// a draft the board keeps for a card in the browser's storage (composedrafts): its words
// and its files
interface BoxTypingDraft {
  text: string;
  files: unknown[];
}
// what the selected card's row says of itself (row): its card, its words and caret, its
// size and scroll, its line height and height cap, whether it wears the formatting
// editor and has the caret, its placeholder and whether that shows, whether its send
// button shows, the files in its tray, and the draft the board keeps for the card
interface BoxTypingRow {
  id: string;
  value: string;
  start: number;
  end: number;
  height: number;
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  lineHeight: number;
  maxHeight: string;
  formatted: boolean;
  focused: boolean;
  placeholder: string | null;
  placeholderShown: boolean;
  sendShown: boolean;
  tray: number;
  draft: BoxTypingDraft | null;
}
// the typing box checks' board and browser (start): the copied board, its address, the
// browser connected to, and the calls a check makes on them
interface BoxTypingFixture {
  board: BoardFixture;
  origin: string;
  browser: import("puppeteer-core").Browser;
  api(route: string, body?: string): Promise<BrowserFixtureAnswer>;
  card(title: string, reply?: string): Promise<string>;
  state(): Promise<BrowserFixtureBoardState>;
  sentTexts(id: string): Promise<string[]>;
  open(route: string, viewport: import("puppeteer-core").Viewport, opts?: BoxTypingOpenOptions): Promise<BoxTypingTab>;
  reload(page: import("puppeteer-core").Page): Promise<void>;
  close(page: import("puppeteer-core").Page): Promise<void>;
  stop(): Promise<void>;
}

// ---- compose-cdp-fixture.cts -------------------------------------------------------

// the copied board's server process, its output read as it comes
type ComposeCdpChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
// the compose checks' one board (the module's board): the browser connected to, the
// server, the copy's code folder, its address, the browser's own session, and how many
// tabs were made
interface ComposeCdpBoard {
  browser: import("puppeteer-core").Browser | null;
  child: ComposeCdpChild | null;
  dir: string;
  origin: string;
  session: import("puppeteer-core").CDPSession | null;
  made: number;
}
// node's http server, named so an interface can extend it
type ComposeCdpHttpServer = import("node:http").Server;
// the server freePort binds to a tcp port before it reads its address: bound to a
// port, its address is the port's, never a pipe's name
interface ComposeCdpProbeServer extends ComposeCdpHttpServer {
  address(): import("node:net").AddressInfo;
}
// the stand-in visual viewport's geometry the phone's keyboard is played on
// (fakeViewport): the height and width the keyboard leaves, null for the window's own,
// where it stands and its scale
interface ComposeCdpViewportGeometry {
  height: number | null;
  width: number | null;
  offsetTop: number;
  offsetLeft: number;
  pageTop: number;
  pageLeft: number;
  scale: number;
}
// the address a background tab is made on (backgroundPage): the nonce it carries and
// the whole url
interface ComposeCdpTabUrl {
  nonce: string;
  href: string;
}
// a background tab's page, with the CDP target id it was made under
type ComposeCdpPage = BrowserFixturePage & { __targetId?: string | null };
// how a background tab is opened (open): the formatting setting the pages start with
// (null or left out for none), and the stand-in visual viewport
interface ComposeCdpOpenOptions {
  setting?: string | null;
  fakeViewport?: boolean;
}
// a background tab on the board (open): its page, and the board's own console errors
// and the page errors seen on it
interface ComposeCdpTab {
  page: ComposeCdpPage;
  problems: string[];
}
// a marker drawn on a line of the row (rowRead's markers): its words, whether it is a
// bullet, its ink and its ::before's ink and content, its width and its left edge
interface ComposeCdpMarker {
  text: string;
  bullet: boolean;
  ink: string;
  pseudoInk: string;
  content: string;
  width: number;
  left: number;
}
// a line of the editor on the row (rowRead's lines): its words, whether it is a quote
// or a list item, its bullets, its left border and padding, where it stands, its ink
// and its first words' ink, and its markers
interface ComposeCdpLine {
  text: string;
  quote: boolean;
  item: boolean;
  bullets: number;
  border: number;
  padding: number;
  left: number;
  top: number;
  height: number;
  ink: string;
  wordInk: string | null;
  markers: ComposeCdpMarker[];
}
// what the row holds and what is drawn on it (rowRead): its words, its selection and
// the words in it, the angles drawn in the editor (null with no editor), its italic and
// bold runs, and the editor's lines
interface ComposeCdpRowRead {
  payload: string | null;
  from: number | undefined;
  to: number | undefined;
  picked: string | null;
  angles: number | null;
  italic: string[];
  strong: string[];
  lines: ComposeCdpLine[];
}
// where a run of the reader's words starts on its line (wordsAt): the first letter's
// box, the line's words, whether it is a quote, its left border, and the x its words
// are meant to begin on
interface ComposeCdpWordsAt {
  left: number;
  top: number;
  width: number;
  height: number;
  source: string;
  quote: boolean;
  border: number;
  column: number;
}

// ---- resp-harness.cts --------------------------------------------------------------

// puppeteer's browser and target, named so an interface can extend them
type RespHarnessPuppeteerBrowser = import("puppeteer-core").Browser;
// a target as the harness reads it: puppeteer's, with the CDP target id a CDP target
// keeps (internal to puppeteer, so missing from its types; a BiDi target has none)
type RespHarnessTarget = import("puppeteer-core").Target & { readonly _targetId?: string };
// the browser the harness drives: puppeteer's, with the CDP connection a CDP browser
// keeps (internal to puppeteer, so missing from its types; a BiDi browser has none),
// its targets read as above
interface RespHarnessBrowser extends RespHarnessPuppeteerBrowser {
  readonly _connection?: import("puppeteer-core").Connection;
  targets(): RespHarnessTarget[];
}
// what launch is asked for: the board's seed, more of the product's files beside the
// server, whether the server's PATH is the fake bin folder alone, and more variables
interface RespHarnessOptions {
  seed?: FixtureBoardSeed;
  files?: string[];
  onlyBin?: boolean;
  env?: Record<string, string>;
}
// a board opened in the browser (openBoard): what closes it (the page's own browser
// context when the harness launched its browser, its one tab in connect mode) and the
// board's page
interface RespHarnessBoard {
  context: { close(): Promise<void> };
  page: BrowserFixturePage;
}
// the responsive checks' board and browser (launch): the board's address, the
// browser, the copy's folder and its fake bin folder, what the server has printed,
// and the calls a check makes on them
interface RespHarness {
  origin: string;
  browser: RespHarnessBrowser;
  fixtureDir: string;
  binDir: string;
  output(): string;
  post(route: string, body?: string): Promise<any>;
  makeProject(name: string): Promise<string>;
  openBoard(storage: Record<string, string> | null, viewport?: import("puppeteer-core").Viewport, prep?: () => unknown): Promise<RespHarnessBoard>;
  stop(): Promise<void>;
}
// the prefixed fullscreen calls connectInit refuses where the browser has them
// (WebKit's, which Chrome keeps too)
interface Element {
  webkitRequestFullscreen?: () => void;
}
interface Document {
  webkitExitFullscreen?: () => void;
}
