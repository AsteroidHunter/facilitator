// types for the board's tests of batch a1, global, types only

// ---- bin-*, answer-gap-snap-unit, button-control-s, bubble-keys, client-label, code-block-*
// and close-card-and-ticket tests ------------------------------------------------

// a stand-in for an element the bin's row-drawing code builds with h(): it keeps its
// children, data, attributes and listeners for the test to read (bin-restore-icon.test.cts)
interface BinRestoreIconElement {
  tag: string;
  cls?: string;
  text?: string;
  children: BinRestoreIconElement[];
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  handlers: Record<string, () => unknown>;
  textContent?: string;
  title?: string;
  innerHTML?: string;
  append(...k: BinRestoreIconElement[]): void;
  appendChild(k: BinRestoreIconElement): void;
  setAttribute(n: string, v: string): void;
  addEventListener(t: string, f: () => unknown): void;
}

// one line or the whole text of the fake card's answer, as the rectangles a range
// gives for it (answer-gap-snap-unit.test.cts)
interface AnswerGapSnapRects {
  rects: { top: number; bottom: number; height: number }[];
}

// the window snapCard runs in: the page's globals it reads, and the computed styles,
// canvas, range and tree walker it asks for (answer-gap-snap-unit.test.cts)
interface AnswerGapSnapSandbox {
  [name: string]: any;
  getComputedStyle: (node: object) => Record<string, string> | undefined;
  document: {
    createElement: () => { getContext: () => { measureText: () => Partial<TextMetrics> } };
    createRange: () => { selectNodeContents(n: AnswerGapSnapRects): void; getClientRects: () => AnswerGapSnapRects["rects"] };
    createTreeWalker: (root: { text: AnswerGapSnapRects }) => { nextNode: () => AnswerGapSnapRects | null };
  };
}

// the Mac board or the phone page as hotkey-pages.cts builds it in a VM, with its real
// key handlers (button-control-s.test.cts, bubble-keys.test.cts)
type HotkeyPagesTestPage = ReturnType<import("../hotkey-pages.cts").Api["macPage"]> | ReturnType<import("../hotkey-pages.cts").Api["phonePage"]>;

// the listeners a page hangs on the stand-in window or document, by event name
// (client-label.test.cts)
type ClientLabelListeners = Record<string, ((event: object) => void)[]>;

// one batch a page sends to /clientlog, as card-report.js builds it: the kind of
// window, the page, the page load's id, and its reports, page errors and incidents
// alike (client-label.test.cts)
interface ClientLabelBatch {
  client: string;
  page: string;
  window: string;
  reports: { kind: string; session?: string }[];
}

// what a code block copy test says the page's clipboard API and execCommand do
// (code-block-copy.test.cts)
interface CodeBlockCopyPageOptions {
  clipboard: { writeText: (text: string) => Promise<void> } | undefined;
  execCommand?: (command: string) => boolean;
}

// the stand-in range the copy selects the code with: it keeps the node it was given
// (code-block-copy.test.cts)
interface CodeBlockCopyRange {
  of?: unknown;
  selectNodeContents(node: unknown): void;
}

// the window card-markdown.js runs in for the copy: the clipboard, the range and
// selection it falls back to, and the timer that brings the icon back
// (code-block-copy.test.cts)
interface CodeBlockCopySandbox {
  navigator: { clipboard?: CodeBlockCopyPageOptions["clipboard"] };
  document: { createRange: () => CodeBlockCopyRange; execCommand: (command: string) => boolean };
  getSelection: () => unknown;
  setTimeout: (fn: () => void, ms: number) => void;
}

// a tap the phone's copy handler is handed: its target finds the copy button it is in,
// or nothing (code-block-copy.test.cts)
interface CodeBlockCopyTap {
  target: { closest: (sel: string) => object | null };
}

// the window the phone's copy handler runs in: the document it listens on and the
// renderer's copy it calls (code-block-copy.test.cts)
interface CodeBlockCopyPhoneSandbox {
  document: { addEventListener: (type: string, fn: (event: CodeBlockCopyTap) => void) => number };
  CardMarkdown: { copyCodeBlock: (button: object) => number };
}

// a stand-in element for card-logic.js: its classes and attributes kept in a set and a
// map (close-card-and-ticket.test.cts)
interface CloseCardNode {
  style: Record<string, string>;
  dataset: Record<string, string>;
  textContent: string;
  classList: { contains: (c: string) => boolean; add: (...cs: string[]) => void; remove: (...cs: string[]) => void; toggle(c: string, on?: boolean): void };
  getAttribute: (k: string) => string | undefined;
  setAttribute: (k: string, v: string) => unknown;
  removeAttribute: (k: string) => boolean;
  addEventListener(): void;
  getBoundingClientRect: () => { width: number };
}

// one card of the reading the page holds (close-card-and-ticket.test.cts)
interface CloseCardBox {
  id: string;
  project: string;
  bucket: string;
  state: string;
  replies: number;
  agentTs: number;
  ts: number;
  ball: string;
  done: boolean;
  parked: boolean;
  docked: boolean;
  pending: number;
}

// the reading the page holds: its cards, the board's clock and when it was fetched
// (close-card-and-ticket.test.cts)
interface CloseCardState {
  boxes: CloseCardBox[];
  now: number;
  fetchedAt: number;
}

// a request the page made, held until the test answers it (close-card-and-ticket.test.cts)
interface CloseCardRequest {
  url: string;
  resolve: (response: unknown) => void;
  reject: (error: unknown) => void;
}

// the window card-logic.js runs in for the close tests: the stand-ins the test hands it,
// the page functions card-logic.js defines in it and the ones the test hangs on it
// (close-card-and-ticket.test.cts)
interface CloseCardContext {
  [name: string]: any;
  localStorage: { getItem: (k: string) => string | undefined; setItem: (k: string, v: string) => unknown };
  fetch: (url: string, init?: RequestInit) => Promise<unknown>;
  lastState: CloseCardState;
  apply: (state: CloseCardState) => void;
  poll: () => void;
  select: (id: string, opts?: { hop?: boolean }) => void;
  deselect: () => void;
  closeCardNow: (id: string, close: (cardId: string) => Promise<unknown>) => Promise<unknown>;
  closeCardUrl: (cardId: string) => string;
  viewPoolFor: (state: CloseCardState, view: string) => CloseCardBox[];
  holdFlags: (state: CloseCardState) => CloseCardState;
}

// ---- browse-and-read.test.cts -----------------------------------------------

// the class list of a stand-in node, kept in a set, its names read sorted
// (classes() in browse-and-read.test.cts)
interface BrowseAndReadClassList {
  add(...names: string[]): void;
  remove(...names: string[]): void;
  toggle(name: string, on?: boolean): boolean;
  contains(name: string): boolean;
  readonly names: string[];
}

// a stand-in node's style: what setProperty sets is kept under its own name
// (browse-and-read.test.cts)
interface BrowseAndReadStyle {
  [name: string]: unknown;
  setProperty(k: string, v: unknown): void;
}

// a listener hung on a stand-in node, the document or the window: it is handed a
// small event, or nothing for DOMContentLoaded (browse-and-read.test.cts)
type BrowseAndReadListener = (event?: object) => void;

// what a stand-in node asks of its document: the focus it moves and the focusin it
// sends there. N is the test's own Node class. the small document logic() builds
// has no body (browse-and-read.test.cts)
interface BrowseAndReadNodeDoc<N> {
  activeElement?: N | null;
  body?: N;
  fire(type: string, target: N, event?: object): void;
}

// the small document desktop() builds and fills in: its listeners, the event it
// sends, its body and the lookups the page asks of it. N is the test's own Node
// class (browse-and-read.test.cts)
interface BrowseAndReadDoc<N> extends BrowseAndReadNodeDoc<N> {
  visibilityState: string;
  hasFocus(): boolean;
  listeners: Record<string, BrowseAndReadListener[]>;
  addEventListener(type: string, fn: BrowseAndReadListener): void;
  body: N;
  head: N;
  activeElement: N | null;
  querySelector(selector: string): N | null;
  querySelectorAll(selector: string): N[];
  getElementById(id: string): N | null;
  createElement(tag: string): N;
}

// a card as the test's board state holds it (card() in browse-and-read.test.cts)
type BrowseAndReadCard = Pick<BoardBox, "id" | "project" | "bucket" | "title" | "ball" | "replies" | "seen" | "agentTs" | "ts" | "pending" | "done" | "parked"> & { state: string };

// a card's parts in the page's els, as desktop()'s addCard builds them; a card a
// test adds by hand has only its box, composer, field, tick and outline
// (browse-and-read.test.cts)
interface BrowseAndReadCardEls<N> {
  box: N;
  ta: N;
  field: { formatted(): boolean; want(): boolean; focused(): boolean };
  tick(): void;
  toc: { classList: BrowseAndReadClassList };
  chip?: N;
  reply?: N;
  replyview?: N;
  bottombar?: N;
}

// the vm sandbox the board's code runs in (desktop() and logic() in
// browse-and-read.test.cts): the stand-ins whose arrows take their parameters
// from here, card-logic.js's readOnCompose once it has run there, and anything
// else the page's code or a test hangs on it
interface BrowseAndReadSandbox {
  [name: string]: any;
  addEventListener?(type: string, fn: BrowseAndReadListener): void;
  localStorage?: { getItem(k: string): string | null | undefined; setItem(k: string, v: unknown): void; removeItem(k: string): void };
  fetch(url: string, opts?: any): Promise<unknown>;
  ComposeFormat: { focused(ta: unknown): boolean };
  readOnCompose?(ta: unknown, id: string, use?: (id: string) => unknown): void;
}

// what a test may add to a key it presses on the board: the node it lands on and
// its modifiers and flags (press() in browse-and-read.test.cts)
interface BrowseAndReadKeyOptions<N> {
  target?: N;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

// a key event press() hands the board's own keydown listener (browse-and-read.test.cts)
interface BrowseAndReadKeyEvent<N> {
  key: string;
  target: N;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
}

// the desktop board desktop() builds: its sandbox and small document, its cards'
// parts and tickets, the read marks it sent, and the ways a test reads and drives
// it. N is the test's own Node class (browse-and-read.test.cts)
interface BrowseAndReadDesktop<N> {
  sandbox: BrowseAndReadSandbox;
  doc: BrowseAndReadDoc<N>;
  body: N;
  main: N;
  els: Record<string, BrowseAndReadCardEls<N>>;
  rows: N[];
  state: { boxes: BrowseAndReadCard[] };
  seen: Record<string, number>[];
  get(name: string): any;
  press(key: string, opts?: BrowseAndReadKeyOptions<N>): BrowseAndReadKeyEvent<N>;
  store: Map<string, string>;
  addCard(id: string, parent?: N): BrowseAndReadCardEls<N>;
  homeico: N;
  shown(): string | null;
  browsing(): boolean;
  row(id: string): N | undefined;
  pressOn(node: N): void;
  clickOn(node: N): void;
  dblclickOn(node: N): void;
  settle(): Promise<unknown>;
}

// ---- docked-sections, docked-arrows and docked-reply-keys tests -------------

// a card as the sections test builds it: the fields card-logic.js reads to place it,
// and its green: the lane's claim (writing) and the working flag (bg). its state is
// free text, since a test also gives it the server's own work states ("rest",
// "deferred") that are no shown state (docked-sections.test.cts)
interface DockedSectionsBox {
  id: string;
  project: string;
  bucket: string;
  state: string;
  replies: number;
  agentTs: number;
  ts: number;
  ball: string;
  done: boolean;
  parked: boolean;
  docked: boolean;
  pending: number;
  dockedTs?: number;
  parkedTs?: number;
  writing?: boolean;
  bg?: boolean;
}

// a stand-in element of the sections test: classes, attributes and one listener per
// event, kept for the test to read; inert, tabIndex and animate are set by the page or
// the test (docked-sections.test.cts)
interface DockedSectionsNode {
  style: Record<string, string>;
  dataset: Record<string, string>;
  hidden: boolean;
  children: unknown[];
  listeners: Record<string, () => void>;
  classList: { contains(c: string): boolean; add(...cs: string[]): void; remove(...cs: string[]): void; toggle(c: string, on?: boolean): void };
  getAttribute(k: string): string | undefined;
  setAttribute(k: string, v: string): void;
  removeAttribute(k: string): void;
  addEventListener(k: string, fn: () => void): void;
  getBoundingClientRect(): { width: number };
  inert?: boolean;
  tabIndex?: number;
  animate?: (f: Keyframe[], o: KeyframeAnimationOptions) => { cancel(): void; addEventListener(): void };
}

// the sandbox the sections test runs card-logic.js in: the members it builds with
// bare arrows, the rest left open (docked-sections.test.cts, world)
interface DockedSectionsSandbox {
  [k: string]: unknown;
  setTimeout(fn: () => void): number;
  clearTimeout(id: number): void;
  document: { getElementById(id: string): DockedSectionsNode; createElement(): DockedSectionsNode; body: DockedSectionsNode };
  localStorage: { getItem(k: string): string | undefined; setItem(k: string, v: string): void };
  fetch(url: string): Promise<unknown>;
}

// that sandbox once card-logic.js has run in it: the two members the test sets and
// reads itself, and the page's own functions and state, any as a vm context's are
// (docked-sections.test.cts, world)
interface DockedSectionsContext {
  [k: string]: any;
  apply: (state: { boxes: DockedSectionsBox[] }) => void;
  lastState: { boxes: DockedSectionsBox[]; now: number; fetchedAt: number };
}

// the style of a stand-in element of the arrows test: setProperty writes onto the
// style itself, so any custom property the page sets reads back from it
// (docked-arrows.test.cts, element)
interface DockedArrowsStyle {
  [k: string]: any;
  setProperty(k: string, v: string): void;
}

// a running animation the arrows test hands an element (docked-arrows.test.cts, moving)
interface DockedArrowsAnimation {
  transitionProperty: string;
  finished: Promise<unknown>;
}

// a stand-in element of the arrows test: classes, attributes and listeners it fires
// with an event of its own (docked-arrows.test.cts, element)
interface DockedArrowsElement {
  style: DockedArrowsStyle;
  animations: DockedArrowsAnimation[];
  dataset: Record<string, string>;
  inert: boolean;
  children: unknown[];
  offsetLeft: number;
  offsetWidth: number;
  clientHeight: number;
  classList: { contains(c: string): boolean; add(...cs: string[]): void; remove(...cs: string[]): void; toggle(c: string, on?: boolean): void };
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | undefined;
  removeAttribute(k: string): void;
  addEventListener(k: string, fn: (e: object) => void): void;
  fire(k: string, extra?: object): void;
  getBoundingClientRect(): { width: number };
  getAnimations(): DockedArrowsAnimation[];
  querySelector(): null;
  tabIndex?: number;
  hidden?: boolean;
}

// the arrows test's stand-in document: an element with the members a document adds
// (docked-arrows.test.cts, drawer)
interface DockedArrowsDocument extends DockedArrowsElement {
  body?: DockedArrowsElement;
  documentElement?: DockedArrowsElement;
  getElementById?: (id: string) => DockedArrowsElement;
}

// a timer the arrows test keeps until it advances its clock past it
// (docked-arrows.test.cts, header)
interface DockedArrowsTimer {
  fn: () => void;
  due: number;
}

// the sandbox the arrows test runs the header's handlers in: the members it builds
// with bare arrows, the rest left open (docked-arrows.test.cts, header)
interface DockedArrowsHeaderSandbox {
  [k: string]: unknown;
  document: { getElementById(id: string): DockedArrowsElement };
  localStorage: { getItem(k: string): string | undefined; setItem(k: string, v: string): void };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

// what the arrows test's header() gives a test: the sandbox, its elements, storage,
// timers and calls, and its clicks and clock (docked-arrows.test.cts)
interface DockedArrowsHeader {
  ctx: import("node:vm").Context;
  nodes: Record<string, DockedArrowsElement>;
  stored: Map<string, string>;
  calls: string[];
  timers: Map<number, DockedArrowsTimer>;
  click(name: string): void;
  page(): number;
  advance(ms: number): void;
}

// a card as the reply keys test builds it (docked-reply-keys.test.cts, card)
interface DockedReplyKeysCard {
  id: string;
  project: string;
  ws: string;
  state: string;
  ts: number;
  docked?: boolean;
  parked?: boolean;
  done?: boolean;
  ball?: string;
  dockedTs?: number;
}

// the board state the reply keys test renders (docked-reply-keys.test.cts)
interface DockedReplyKeysState {
  boxes: DockedReplyKeysCard[];
}

// a stand-in element of the reply keys test; a section's pane also holds its rows and
// a row its scroll (docked-reply-keys.test.cts, node)
interface DockedReplyKeysNode {
  dataset: Record<string, string>;
  style: Record<string, string>;
  inert: boolean;
  classList: { toggle(k: string, on?: boolean): void; contains(k: string): boolean };
  setAttribute(): void;
  getAttribute(): string | null;
  removeAttribute(): void;
  querySelector(selector?: string): DockedReplyKeysNode | null;
  appendChild(): void;
  addEventListener(): void;
  value: string;
  tick(): void;
  closest(): DockedReplyKeysNode | null;
  focus(): void;
  children: DockedReplyKeysNode[];
  rows?: DockedReplyKeysNode[];
  querySelectorAll?: () => DockedReplyKeysNode[] | undefined;
  scrollIntoView?: () => void;
}

// a card's parts as the reply keys test stands them in for (docked-reply-keys.test.cts)
interface DockedReplyKeysEls {
  ta: DockedReplyKeysNode;
  tick(): void;
  send: object;
  sentItems: unknown[];
  meta: { textContent: string };
  trayItems: unknown[];
  trayHold: unknown;
  field?: { focused(): boolean };
}

// a key event the reply keys test hands the page's listeners; the page's handlers mark
// it (docked-reply-keys.test.cts, menuKey, command, key)
interface DockedReplyKeysKeyEvent {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  target: DockedReplyKeysNode;
  preventDefault(): void;
  stopImmediatePropagation?(): void;
  defaultPrevented?: boolean;
  stopped?: boolean;
}

// the sandbox the reply keys test runs the pages in: the members it builds with bare
// arrows, the rest left open; ensureCard hands back the test's own card parts
// (docked-reply-keys.test.cts, fixture)
interface DockedReplyKeysSandbox {
  [k: string]: unknown;
  document: { getElementById(id: string): DockedReplyKeysNode; querySelector(selector: string): DockedReplyKeysNode | null; body: DockedReplyKeysNode; activeElement: DockedReplyKeysNode };
  localStorage: { getItem(k: string): string | undefined; setItem(k: string, v: string): void };
  clearTimeout(id: number): void;
  ensureCard(id: string): any;
}

// that sandbox once the pages have run in it: the state the test sets and reads, and
// the pages' own functions and state, any as a vm context's are
// (docked-reply-keys.test.cts, fixture)
interface DockedReplyKeysContext {
  [k: string]: any;
  lastState: DockedReplyKeysState;
}

// a second press of Enter as the reply keys test arms it (docked-reply-keys.test.cts, intent)
interface DockedReplyKeysIntent {
  id: string;
  source: string;
  active: boolean;
  advance: boolean;
  deadline: number;
  view: string;
  op?: Record<string, unknown>;
}

// what the reply keys test's send() takes (docked-reply-keys.test.cts, fixture)
interface DockedReplyKeysSendOptions {
  confirmed?: boolean;
  beforeLand?: () => unknown;
  intent?: DockedReplyKeysIntent | null;
}

// ---- board-settings-unit, draft-store, curse-words-switch and default-layout-unit tests ----

// the browser's storage as board-settings-unit.test.cts stands it in (storage()): a map
// the test reads as data, behind localStorage's own calls
interface BoardSettingsUnitStorage extends Storage {
  data: Map<string, string>;
}
// one request the stand-in board was sent (board-settings-unit.test.cts): its address,
// its body as sent, and whether it was sent to outlive the page
interface BoardSettingsUnitCall {
  url: string;
  body: any;
  keepalive: boolean;
}
// the stand-in board of board-settings-unit.test.cts (board()): its settings, the
// requests it was sent, a promise that holds its answers back, and the page's fetch
interface BoardSettingsUnitBoard {
  rev: number;
  values: Record<string, string>;
  calls: BoardSettingsUnitCall[];
  hold: Promise<unknown> | null;
  fetch: BoardSettingsDeps["fetch"];
}
// a call the test's clock has waiting (board-settings-unit.test.cts)
interface BoardSettingsUnitTimer {
  at: number;
  fn: () => void;
}
// the test's own clock and timer queue (board-settings-unit.test.cts, clock()), run on
// by run(ms)
interface BoardSettingsUnitClock {
  t: number;
  queue: BoardSettingsUnitTimer[];
  now: () => number;
  later: (fn: () => void, ms: number) => number;
  run: (ms?: number) => Promise<void>;
}
// what the page was told of a reading that changed keys: the keys, and the
// waiting order setting as the store read it then (board-settings-unit.test.cts, onChange)
interface BoardSettingsUnitHeard {
  keys: string[];
  waitnewest: string | null;
}

// a stand-in element of draft-store.test.cts (el()): enough of a node for card-logic.js's
// tray and sent panel to build and class them
interface DraftStoreElement {
  tagName: string;
  style: Record<string, string>;
  className: string;
  children: DraftStoreElement[];
  textContent: string;
  dataset: Record<string, string>;
  parentNode: DraftStoreElement | null;
  attributes: Record<string, string>;
  classList: {
    add(...added: string[]): void;
    remove(...gone: string[]): void;
    toggle(name: string, force?: boolean): boolean;
    contains(name: string): boolean;
  };
  append(...kids: DraftStoreElement[]): void;
  appendChild(child: DraftStoreElement): DraftStoreElement;
  insertBefore(child: DraftStoreElement, before: DraftStoreElement): DraftStoreElement;
  remove(): void;
  setAttribute(name: string, value: unknown): void;
  addEventListener(type: string, listener: unknown): void;
  querySelector(selector: string): DraftStoreElement;
  querySelectorAll(selector: string): DraftStoreElement[];
}
// the vm sandbox card-logic.js runs in (draft-store.test.cts): the page's globals it
// reads and the functions it leaves there, with localStorage over the test's map
interface DraftStoreSandbox {
  localStorage: {
    getItem(key: string): string | null | undefined;
    setItem(key: string, value: unknown): unknown;
    removeItem(key: string): unknown;
  };
  [name: string]: any;
}
// a file in a card's tray as the test puts it there or reads it back: done ones with the
// board's address, the rest on their way or refused, and one with its upload's own
// counts (draft-store.test.cts; card-logic.js's TrayItem, partly)
interface DraftStoreTrayItem {
  state: string;
  name: string;
  kind: string;
  ext: string;
  total: number;
  url?: string;
  key?: string;
  sent?: number;
  tries?: number;
  measured?: boolean;
  urls?: string[];
  file?: File | null;
}
// a card as both pages build it, as far as the draft store reads one
// (draft-store.test.cts, card())
interface DraftStoreCard {
  ta: { value: string; selectionStart: number; selectionEnd: number; setSelectionRange(start: number, end: number): void };
  tray: DraftStoreElement;
  trayItems: DraftStoreTrayItem[];
  trayHold: null;
  ticks: number;
  tick: () => void;
  sentHeld?: { text: string }[];
  sentItems?: { text: string; stage?: string }[];
  trayHeld?: Set<string>;
}

// a stand-in that keeps the listener the page's wiring adds, by event, for the test
// to call (curse-words-switch.test.cts)
interface CurseWordsSwitchListener {
  events: Record<string, () => void>;
  addEventListener(type: string, fn: () => void): void;
}
// the switch itself, a checkbox (curse-words-switch.test.cts)
interface CurseWordsSwitchToggle extends CurseWordsSwitchListener {
  checked: boolean;
}
// any element the Mac page's settings wiring asks for by id (curse-words-switch.test.cts,
// macPage())
interface CurseWordsSwitchElement extends CurseWordsSwitchToggle {
  id: string;
  closest(selector: string): object;
  setAttribute(name: string, value: string): void;
}
// the stand-in board of the phone's side (curse-words-switch.test.cts, phonePage()): its
// settings, each request as [address, method, body], whether it refuses writes, and how
// often the word list was read
interface CurseWordsSwitchBoard {
  values: Record<string, string>;
  calls: [string, string, unknown][];
  refuse: boolean;
  listReads: number;
}
// the phone page's document as its curse words wiring reads it (curse-words-switch.test.cts)
interface CurseWordsSwitchDocument {
  getElementById(id: string): CurseWordsSwitchToggle | null;
  querySelector(selector: string): CurseWordsSwitchListener | null;
  readonly visibilityState: string;
  addEventListener(type: string, fn: () => void): void;
}

// a box's place and size in stage points (default-layout-unit.test.cts)
interface DefaultLayoutRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
// a box of the default starting layout, and whether it starts put away
// (default-layout-unit.test.cts, LAYOUT)
interface DefaultLayoutBox extends DefaultLayoutRect {
  hidden: boolean;
}
// a stand-in box element the layout code places and hides (default-layout-unit.test.cts)
interface DefaultLayoutElement {
  id: string;
  tagName: string;
  style: { left: string; top: string; width: string; height: string; setProperty(name: string, value: string): void };
  classList: { toggle(name: string, on: boolean): void; add(name: string): void };
}
// the fake page board() builds (default-layout-unit.test.cts): the sandbox the layout
// code runs in, its boxes, which boxes were put away, and the settings store
interface DefaultLayoutPage {
  sandbox: any;
  els: DefaultLayoutElement[];
  off: Record<string, boolean>;
  byId(id: string): DefaultLayoutElement;
  store: BoardSettingsStore;
}

// ---- board-line, edit-hidden-regions-unit, board-page-note and default-player-below-list tests ----

// the stand-in window default-player-below-list.test.cts runs the page's applySavedLayout
// in: its settings store is the page's kind, and the rest are stand-ins or what the
// page's code sets there (apply)
interface DefaultPlayerSandbox {
  settingsStore: SettingsStore;
  [name: string]: any;
}

// the listeners a stand-in window or document keeps, by event name, in
// board-page-note.test.cts; fire hands each the event the test makes
type BoardPageNoteListeners = Record<string, ((event: object) => void)[]>;

// one of the page's interval timers as the stand-in setInterval keeps it
// (board-page-note.test.cts)
interface BoardPageNoteTimer {
  fn: () => void;
  ms: number;
}

// the stand-in document the page note reads (board-page-note.test.cts): its hidden
// flag, Chrome's wasDiscarded, its listeners and the version label
interface BoardPageNoteDocument {
  hidden: boolean;
  wasDiscarded: boolean;
  addEventListener(name: string, fn: (event: object) => void): number;
  getElementById(id: string): { textContent: string } | null;
  // the key-trail tests set these on it
  activeElement?: { tagName: string; value: string };
  getElementsByTagName?: (tag: string) => { length: number };
}

// the stand-in performance (board-page-note.test.cts): the clock and the navigation
// entry; its memory is defined on it when the test gives the page a heap
interface BoardPageNotePerformance {
  now(): number;
  getEntriesByType(type: string): { type: string }[];
}

// the stand-in sessionStorage (board-page-note.test.cts): a map that two loads of the
// same tab share, read the way the page reads its storage
interface BoardPageNoteStore {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): boolean;
}

// one load of the page in one tab, as page() in board-page-note.test.cts hands it to a
// test: the vm context, the stand-in document, the note as the page wrote it
// (JSON.parse's), the clock's timers and the ways to move them, and what the page sent
// (the reporter's batches and lines, JSON.parse's)
interface BoardPageNoteLoad {
  context: import("node:vm").Context;
  document: BoardPageNoteDocument;
  record(): any;
  writes(): number;
  heap: { used: number };
  minute(): BoardPageNoteTimer[];
  watch(): BoardPageNoteTimer[];
  tick(): void;
  watchTick(): void;
  key(event?: object): void;
  run(code: string): any;
  sentNow(): { batch: any; line: any }[];
  hide(): void;
  show(): void;
  pagehide(event?: { persisted: boolean }): void;
  pageshow(event: { persisted: boolean }): void;
  windowEvent(name: string, event: object): void;
  atHide(): Promise<any[]>;
}

// a stand-in region box with just what the page's trackHandles reads off it
// (fakeRegion in edit-hidden-regions-unit.test.cts)
interface EditHiddenRegionsRegion {
  classList: { contains(c: string): boolean; add(c: string): void; remove(c: string): void };
  getBoundingClientRect(): { x: number; y: number; width: number; height: number };
}

// a stand-in resize handle or corner cross that trackHandles shows and hides through
// its style (fakeControl in edit-hidden-regions-unit.test.cts); the real control's
// class list is one the stand-in never has, which the test asserts
interface EditHiddenRegionsControl {
  style: { display?: string };
  title: string;
  classList?: DOMTokenList;
}

// what buildTrack in edit-hidden-regions-unit.test.cts reaches into the page's
// trackHandles through: the handle and cross items it tracks, one frame, and how many
// frames it asked for
interface EditHiddenRegionsTrack {
  setItems(h: { el: EditHiddenRegionsRegion; dir: string; hd: EditHiddenRegionsControl }[], k: { el: EditHiddenRegionsRegion; kill: EditHiddenRegionsControl }[]): void;
  frame(): void;
  rafCount(): number;
}

// what buildRegions in edit-hidden-regions-unit.test.cts reaches into the page's
// regionHidden and toggleRegionHidden through, with the settings store's keys and
// writes and the default-hidden set
interface EditHiddenRegionsRegions {
  regionHidden(o: string, id: string): boolean;
  toggle(id: string): void;
  setProject(o: string): void;
  setMounts(m: Record<string, { box: string }>): void;
  get(k: string): string | null;
  writes(): [string, string][];
  applyCalls(): number;
  defaultHidden: Set<string>;
}

// what a test of board-line.test.cts asks of the world it runs the line in: a hidden
// window, the SharedWorker the page may make (a stand-in class the test plays the
// worker's side of), and the line's code (board-line.js, or a changed copy)
interface BoardLineTestWorldOptions {
  hidden?: boolean;
  worker?: (new (url: string, opts: { name: string }) => object) | null;
  line?: string;
}

// the listeners the world's stand-in window or document keeps, by event name
// (board-line.test.cts); fire and fireDoc hand each the event the test makes
type BoardLineTestListeners = Record<string, ((event: object) => void)[]>;

// one of the world's timers (board-line.test.cts): when it falls due, what it runs,
// and its period for an interval (0 for a timeout)
interface BoardLineTestTimer {
  at: number;
  fn: () => void;
  every: number;
}

// a reading of the board as the tests of board-line.test.cts hand it to a page (the
// reading held, lastState) and as the page hands it to the clock's draw or to apply
interface BoardLineTestReading {
  rev: number;
  now: number;
  boxes: unknown[];
  listenerGap: Record<string, number>;
}

// one reading the board's page asked for through the stand-in poll
// (board-line.test.cts's desk): plain or timed, when, held until the test answers it
interface BoardLineTestPoll {
  timed: boolean;
  at: number;
  promise: Promise<void>;
  done: () => void;
  answered?: boolean;
}

// one reading the /page view asked for through its stand-in poll (board-line.test.cts's
// page): when, with how many arguments, held until the test answers it
interface BoardLineTestPagePoll {
  at: number;
  args: number;
  promise: Promise<void>;
  done: () => void;
}

// the port of the stand-in SharedWorker the page joins (board-line.test.cts's
// fakeWorker): what the page posts, its close, and the listener the page sets
interface BoardLineTestWorkerPort {
  postMessage(m: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

// a window's port as the line's worker side is handed it (board-line.test.cts): it
// keeps what the worker tells it, and whether it was closed
interface BoardLineTestWindowPort extends BoardLineTestWorkerPort {
  got: unknown[];
  closed?: boolean;
}

// the connect listener the line's worker side adds to its scope, as the test calls it
// for a window joining (board-line.test.cts)
type BoardLineTestConnect = (event: { ports: BoardLineTestWindowPort[] }) => void;

// what desk() in board-line.test.cts adds to its world: the readings the board's page
// asked for, the clock's draws, the page's probe (the vm's), whether a card moves (the
// page's cardsMoving answer, which the test sets: read back it is undefined, as a
// property with only a setter is), and the answer to the reading out
interface BoardLineTestDesk {
  polls: BoardLineTestPoll[];
  clocks: { state: BoardLineTestReading; gone: number }[];
  probe: any;
  moving: boolean | undefined;
  answer(rev: number, opts?: { failed?: boolean }): Promise<void>;
}
