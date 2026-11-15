// types for the board's tests of batch g2, global, types only

// ---- shared by the card and compose tests that start their own board ---------------

// the copied board's server process (spawned with stdio ignore, pipe, pipe), its output
// read as it comes (card-state-machine, card-swipe-browser, card-spinner and the
// compose-*-browser tests' child)
type CardComposeChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
// node's http server, named so an interface can extend it
type CardComposeHttpServer = import("node:http").Server;
// the server a test's freePort binds to a tcp port before it reads its address: bound
// to a port, its address is the port's, never a pipe's name (card-state-machine,
// card-swipe-browser and the compose-*-browser tests)
interface CardComposeProbeServer extends CardComposeHttpServer {
  address(): import("node:net").AddressInfo;
}

// ---- card-shortcuts.test.cts -------------------------------------------------------

// a key event as the test makes it (event): the key, the four modifiers, the three
// editing flags, and the physical key when it names one
interface CardShortcutsEvent {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  isComposing: boolean;
  repeat: boolean;
}
// what card-logic.js's cardShortcut recognized in a key, as the test reads it and a
// page's action is handed it: the action and its value (card-logic.d.ts's
// CardShortcutHit, which the tests' project does not read)
interface CardShortcutsHit {
  action: string;
  value: unknown;
}
// a node of the small tree the test hands the typing rule (tree's node): its parent,
// whether it is a field or the formatted composer's editor, and the two lookups the
// rule makes of it
interface CardShortcutsNode {
  parent: CardShortcutsNode | null;
  field?: boolean;
  cm?: boolean;
  contains(other: CardShortcutsNode | null): boolean;
  closest(selector: string): CardShortcutsNode | null;
}

// ---- card-tab-loop.test.cts --------------------------------------------------------

// a part of the stand-in card that keeps the focus the way a page does (page's part):
// its name, the focus calls, and the blur and key handlers the page's code hangs on it
interface CardTabLoopPart {
  name: string;
  contains(n: unknown): boolean;
  focus(): void;
  blur(): void;
  onblur?: (() => void) | null;
  onkeydown?: ((e: CardTabLoopKey) => void) | null;
}
// a key pressed on the stand-in page (page's press): the key, where the focus was, the
// modifiers and flags, whether a listener stopped it, and the two calls a listener makes
interface CardTabLoopKey {
  key: string;
  target: CardTabLoopPart | null;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  stopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
// a listener the page's code put on the stand-in document: its event, its function,
// and whether it listens in the capture phase
interface CardTabLoopListener {
  type: string;
  fn: (e: CardTabLoopKey) => void;
  capture: boolean;
}
// the stand-in document: the part with the focus, and its listeners
interface CardTabLoopDoc {
  activeElement: CardTabLoopPart | null;
  listeners: CardTabLoopListener[];
}
// the card's record as the page's code reads it (els[7]): its title and text box, the
// box's focus, and its buttons, each a part (any: the record is looked up by a
// button's name)
interface CardTabLoopEls {
  titleEl: CardTabLoopPart;
  ta: CardTabLoopPart;
  field: { focused(): boolean };
  [button: string]: any;
}

// ---- card-tab-three-stops.test.cts and card-tab-start-states.test.cts -------------

// a stand-in element (part): its name, the selectors it answers to in closest(), the
// parts inside it, its lookups, the focus calls the title, the text box and the buttons
// add, and the blur and key handlers the page's code hangs on it
interface CardTabStopsPart {
  name: string;
  kinds: string[];
  inside: Set<CardTabStopsPart>;
  contains(n: CardTabStopsPart): boolean;
  closest(sel: string): CardTabStopsPart | null;
  focus?(): void;
  blur?(): void;
  onblur?: (() => void) | null;
  onkeydown?: ((e: CardTabStopsKey) => void) | null;
}
// a Tab pressed on the stand-in page (page's press): where it starts, shift or not, the
// other modifiers and flags, and the two calls a listener makes
interface CardTabStopsKey {
  key: string;
  target: CardTabStopsPart;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
// a listener the page's code put on the stand-in document or window: its event and its
// function
interface CardTabStopsListener {
  type: string;
  fn: (e: CardTabStopsKey) => void;
}
// the card's record as the page's code reads it (els[7], and els[8] in
// card-tab-start-states): its box, its title with its words, its text box with its
// words and caret,
// the box's focus, and its buttons, each a part (any: the record is looked up by a
// button's name)
interface CardTabStopsEls {
  box: CardTabStopsPart;
  titleEl: CardTabStopsPart & { textContent: string; isContentEditable: boolean };
  ta: CardTabStopsPart & { value: string; caret: number[] | null };
  field: { focused(): boolean };
  [button: string]: any;
}

// ---- card-tab-start-states.test.cts ------------------------------------------------

// a stand-in node of the card's tree quietStops walks (node): its kind and tag, its tab
// stop, its children and parent, a link's address and the classes closest() answers
// to, and the lookups quietStops makes
interface CardTabStartNode {
  nodeType: number;
  tagName: string;
  tabIndex: number;
  kids: CardTabStartNode[];
  parent: CardTabStartNode | null;
  href?: string;
  classes?: string[];
  matches(sel: string): boolean;
  closest(sel: string): CardTabStartNode | null;
  querySelectorAll(sel: string): CardTabStartNode[];
  add(k: CardTabStartNode): CardTabStartNode;
}

// ---- card-props.test.cts -----------------------------------------------------------

// the board's state.json as the test reads it (saved): its revision, its cards and its
// Bin, the rest as the board keeps it
interface CardPropsState {
  rev: number;
  boxes: CardPropsCard[];
  bin: CardPropsBinEntry[];
  [field: string]: any;
}
// a card as state.json keeps it: its id, lane and time, its two times and its two
// properties when it has them (a board saved before them has none, and the test takes
// them off as such a board), the rest as the board keeps it
interface CardPropsCard {
  id: string;
  project: string;
  ts: number;
  made?: number;
  changed?: number;
  branch?: CardProp;
  status?: CardProp;
  [field: string]: any;
}
// a card waiting in the Bin: the card, and when it went in
interface CardPropsBinEntry {
  card: CardPropsCard;
  ts: number;
  [field: string]: any;
}
// a row of the board's transcript (rows): its time, its kind and its card, the rest as
// the board writes it
interface CardPropsRow {
  ts: number;
  kind: string;
  box: string;
  [field: string]: any;
}

// ---- card-search-panel-unit.test.cts -----------------------------------------------
// card-logic.js's search as the test reads it from the vm, after card-logic.d.ts's
// SearchHit, SearchGroup, SearchPiece and CardSearchState, which the tests' project
// does not read

// a card the search found (/search's results): the card, its title, lane and section,
// when it was made and last changed, and the message it matched in, with the words
// around the match and where the matched words are in them
interface CardSearchPanelHit {
  card: string;
  title: string;
  lane: string;
  section: string;
  created?: number;
  changed?: number;
  score?: number;
  mode?: string;
  match: { kind: string; message: string | null; ts: number; snippet: string; marks: number[][] } | null;
}
// the cards found in one project (searchGroups)
interface CardSearchPanelGroup {
  lane: string;
  rows: CardSearchPanelHit[];
}
// a run of a snippet's or a title's words, marked where they matched or not
interface CardSearchPanelPiece {
  text: string;
  mark: boolean;
}
// a card of an answer the test makes (answer's cards): its id, lane and title, and the
// snippet, the marks, the kind of message and the section, each with a default
type CardSearchPanelCard = [card: string, lane: string, title: string, snippet?: string, marks?: number[][], kind?: string, section?: string];
// an answer from GET /search as the test makes it (answer): the words, the mode, how
// many cards, the index's state, and the cards found
interface CardSearchPanelAnswer {
  q: string;
  mode: string;
  total: number;
  index: { ready: boolean; building: boolean };
  results: CardSearchPanelHit[];
}
// what a card search is made with (cardSearch): the board's fetch, the lane it keeps
// to, a timer, and who is told of a change
interface CardSearchPanelOptions {
  ask: (url: string, signal?: AbortSignal | null) => Promise<{ status: number; body: unknown }>;
  lane?: string | null;
  later?: (fn: () => void, ms: number) => number;
  cancel?: (id: number) => void;
  changed?: (s: CardSearchPanelSearch) => void;
}
// the card search (cardSearch): the words, its phase, the groups and rows it answered,
// the row picked, the line under it, whether an index is being built or an answer
// awaited, and its moves
interface CardSearchPanelSearch {
  q: string;
  phase: string;
  groups: CardSearchPanelGroup[];
  rows: CardSearchPanelHit[];
  hot: number;
  note: string;
  building: boolean;
  waiting: boolean;
  picked(): CardSearchPanelHit | null;
  type(q: string): void;
  move(step: number): void;
  point(at: number): void;
  settle(told: (picked: CardSearchPanelHit | null) => void): void;
  halt(): void;
}
// card-logic.js run in a vm (logic): the search's own functions the test calls, the
// rest of the context as the vm hands it back
interface CardSearchPanelLogic {
  searchRoute(q: string, lane?: string | null): string;
  searchHasWords(q: string | null | undefined): boolean;
  searchPieces(snippet?: string, marks?: number[][] | null): CardSearchPanelPiece[];
  searchTitlePieces(title: string, q: string, snippetPieces: CardSearchPanelPiece[] | null): CardSearchPanelPiece[];
  searchGroups(results: CardSearchPanelHit[] | null | undefined): { groups: CardSearchPanelGroup[]; rows: CardSearchPanelHit[] };
  searchSectionName(section: string | undefined): string;
  searchTrouble(status: number, body: { error?: string } | null): string;
  cardSearch(opts: CardSearchPanelOptions): CardSearchPanelSearch;
  [name: string]: any;
}
// the stand-in clock (clock): a timer set and cancelled, the pauses still waiting, and
// running them
interface CardSearchPanelClock {
  later(fn: () => void, ms: number): number;
  cancel(id: number): void;
  pending(): number[];
  run(): void;
}
// a search the stand-in board was asked (board's calls): its address and signal,
// whether it was cancelled, and the board's answer or failure to it
interface CardSearchPanelCall {
  url: string;
  signal: AbortSignal | null | undefined;
  aborted: boolean;
  answer(status: number, body: unknown): void;
  fail(reason?: any): void;
}
// the stand-in board (board): its fetch and the searches it was asked
interface CardSearchPanelBoard {
  ask: CardSearchPanelOptions["ask"];
  calls: CardSearchPanelCall[];
}
// a text node of the small DOM (textNode)
interface CardSearchPanelText {
  nodeType: number;
  textContent: string;
  parentNode: CardSearchPanelElement | null;
}
// an event the small DOM's fire hands its listeners and back: its type and target,
// the button, whether it was cancelled, and the rest the test adds
interface CardSearchPanelEvent {
  type: string;
  target: CardSearchPanelElement;
  button: number;
  defaultPrevented: boolean;
  preventDefault(): void;
  [field: string]: unknown;
}
// an element's classList, over its own set of classes
interface CardSearchPanelClassList {
  add(n: string): void;
  remove(n: string): void;
  contains(n: string): boolean;
  toggle(n: string, on?: boolean): void;
}
// an element of the small DOM the panel is drawn on (element): its tag, id, classes,
// children (elements and the text nodes its words are kept in, any as the test reads
// either through the other's members), parent, data, attributes, listeners, scroll,
// value and the times it was scrolled into view, and the members the panel's code uses
interface CardSearchPanelElement {
  tagName: string;
  nodeType: number;
  id: string;
  classes: Set<string>;
  children: any[];
  parentNode: CardSearchPanelElement | null;
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  listeners: Record<string, ((e: any) => void)[]>;
  scrollTop: number;
  value: string;
  seen: number;
  selected?: boolean;
  className: string;
  readonly classList: CardSearchPanelClassList;
  textContent: string;
  readonly isConnected: boolean;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  removeAttribute(k: string): void;
  appendChild(c: CardSearchPanelElement): CardSearchPanelElement;
  contains(o: CardSearchPanelElement | CardSearchPanelText | null): boolean;
  closest(sel: string): CardSearchPanelElement | null;
  querySelectorAll(sel: string): CardSearchPanelElement[];
  addEventListener(type: string, fn: (e: any) => void): void;
  focus(): void;
  blur(): void;
  select(): void;
  scrollIntoView(): void;
  fire(type: string, extra?: Record<string, unknown>): CardSearchPanelEvent;
}
// how a page is made (page): the board's state, the project its window is locked to,
// the project on show, whether Home is up, and the projects closed
interface CardSearchPanelPageOptions {
  state?: { pwds: Record<string, string>; boxes: { id: string; project: string; [field: string]: unknown }[] };
  LOCKED?: string;
  activeProject?: string;
  homeOpen?: boolean;
  closed?: string[];
}
// the vm context index.html's search runs in (page's context): the stand-ins the
// page's code calls, the rest as the page's code and the vm leave it
interface CardSearchPanelContext {
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: unknown): void; removeItem(k: string): void };
  document: {
    body: CardSearchPanelElement;
    createElement(tag: string): CardSearchPanelElement;
    createTextNode(s: string): CardSearchPanelText;
    getElementById(id: string): CardSearchPanelElement | null;
    addEventListener(type: string, fn: (e: any) => void): void;
    readonly activeElement: CardSearchPanelElement | null;
  };
  addEventListener(type: string, fn: (e: any) => void): void;
  fetch(url: string, opts?: { signal?: AbortSignal }): Promise<{ status: number; json(): Promise<unknown> }>;
  miniHold(inside: boolean): void;
  tabClosed(lane: string): boolean;
  setTab(lane: string): void;
  reopenTab(lane: string): void;
  setView(v: string): void;
  select(id: string): void;
  chromeShortcutBlocked(e: { key: string; metaKey?: boolean }): boolean;
  [name: string]: any;
}
// a page with the search on it (page): the vm context, the elements by id, the body and
// a place outside the panel, the page actions asked for, the browser's storage, the
// clock and the board, and the test's ways to press keys, type, open, press and read
interface CardSearchPanelPage {
  context: CardSearchPanelContext;
  ids: Record<string, CardSearchPanelElement>;
  body: CardSearchPanelElement;
  outside: CardSearchPanelElement;
  calls: string[];
  store: Map<string, string>;
  clk: CardSearchPanelClock;
  b: CardSearchPanelBoard;
  key(k: string, extra?: Record<string, unknown>): { prevented: boolean; stopped: boolean };
  type(q: string): void;
  open(): CardSearchPanelEvent;
  isOpen(): boolean;
  press(target: CardSearchPanelElement): void;
  list(): any[];
  rows(): CardSearchPanelElement[];
  hot(): string[];
}

// ---- card-swipe-browser.test.cts ---------------------------------------------------

// the font cache's manifest the product's fonts are served from (FONT_CACHE's
// manifest.json): each stylesheet's address and the file it was saved in, and each font
// file's address and its file
interface CardSwipeFontManifest {
  stylesheets: { source_url: string; original: string }[];
  font_assets: Record<string, string>;
}

// ---- card-spinner.test.cts ---------------------------------------------------------

// a frame's reading of the selected card's spinner and sun the page's sampler keeps
// (installSampler's window.__seatSamples): when, the spinner's strength and whether it is
// on, and the sun's mark's and button's strength
interface CardSpinnerSample {
  t: number;
  opacity: number;
  on: boolean;
  sunMark: number;
  sunButton: number;
}
// one instant's frames of two cards and their rows (samplePhases): what each card and
// its row show and what its last-message time says it should, or the error reading
// them threw (then the only field)
interface CardSpinnerPhase {
  cardA?: string;
  cardB?: string;
  rowA?: string | null;
  rowB?: string | null;
  shouldA?: string;
  shouldB?: string;
  error?: string;
}

// ---- compose-format-default-browser.test.cts ---------------------------------------

// a board the test started (startServer): its address and the card made on it
interface ComposeFormatDefaultBoard {
  origin: string;
  card: string;
}
// a page the test opens (openPage), with the page errors it raised kept on it
type ComposeFormatDefaultPage = BrowserFixturePage & { errors: string[] };

// ---- compose-bullet-space-browser.test.cts -----------------------------------------

// a box on the page as the snapshot reads it (snapshot's rect): its edges, off a DOM
// rect or the editor's coordsAtPos, and its size where the reading has one (a DOM rect
// has, coordsAtPos has not)
interface ComposeBulletSpaceRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width?: number;
  height?: number;
}
// a document position and where the editor draws it (snapshot's sourcePositions): the
// box's members are missing where the position is not drawn
interface ComposeBulletSpacePosition extends Partial<ComposeBulletSpaceRect> {
  pos: number;
}
// a list marker on a drawn line (snapshot's lines' marks): its words, its box, its
// colour and what its ::before draws
interface ComposeBulletSpaceMark {
  text: string;
  rect: ComposeBulletSpaceRect | null;
  color: string;
  pseudo: string;
}
// a drawn line of the editor (snapshot's lines): its words and markup, its box, its
// left padding and first-line indent, and its markers
interface ComposeBulletSpaceLine {
  text: string;
  html: string;
  rect: ComposeBulletSpaceRect | null;
  padding: string;
  textIndent: string;
  marks: ComposeBulletSpaceMark[];
}
// the typing row's reading after a key (snapshot, kept in traces): the key's label, the
// row's words and selection, whether the editor has the focus, the editor's caret and
// the DOM's, where each position is drawn, the DOM selection, the bullets and lines
// drawn, the parser's tree, the row's face and a space's width in it, and the platform
interface ComposeBulletSpaceSnapshot {
  key: string;
  raw: string;
  selection: { from: number; to: number };
  focused: boolean;
  caret: ComposeBulletSpaceRect | null;
  domCaret: ComposeBulletSpaceRect | null;
  sourcePositions: ComposeBulletSpacePosition[];
  domSelection: { anchorOffset: number; anchorText: string | null };
  bulletCount: number;
  lines: ComposeBulletSpaceLine[];
  parser: string;
  fontFamily: string;
  fontSize: string;
  spaceWidth: number;
  platform: string;
}

// ---- compose-column-and-chords-browser.test.cts ------------------------------------

// where one source line's words are drawn (itemEdges): the x each visual line of its
// wrap starts its words on, top to bottom, the line's left edge, its border (a quoted
// line's bar), its padding and first-line indent, its marker's width where it has a
// marker, the round markers drawn on it, and its words
interface ComposeColumnItemEdges {
  edges: number[];
  lineLeft: number;
  border: number;
  padding: number;
  indent: number;
  markerWidth: number | null;
  bullets: number;
  source: string;
}

// ---- compose-formatting-browser.test.cts -------------------------------------------

// how a page is opened (open): the case's stored choice of the setting, and whether the
// stand-in visual viewport goes on it before the page's own scripts run
interface ComposeFormattingOpenOptions {
  setting?: string;
  fakeViewport?: boolean;
}
// the stand-in visual viewport's geometry the phone's keyboard is played on
// (fakeViewport's geom): the height and width the keyboard leaves, null for the
// window's own, its offsets and page offsets, and its scale
interface ComposeFormattingViewportGeometry {
  height: number | null;
  width: number | null;
  offsetTop: number;
  offsetLeft: number;
  pageTop: number;
  pageLeft: number;
  scale: number;
}
// the typed page's reply line (a div the page writes in) while the editor stands in for
// it: compose-format.js lays a field's face on it (its FACE), and the test makes the
// face's selection call on it (document.querySelector(LINE).setSelectionRange(0, 0))
type ComposeFormattingFacedLine = HTMLElement & Pick<HTMLTextAreaElement, "setSelectionRange">;

// ---- page globals page-globals.d.ts lacks ------------------------------------------

// the pages' own globals as the page callbacks read them, typed any as
// page-globals.d.ts types its own: page.html's docSelect (compose-formatting-browser)
declare var docSelect: any;
