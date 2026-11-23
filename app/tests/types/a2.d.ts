// types for the board's tests of batch a2, global, types only

// the fixture freeze-watchdog.test.cts builds around card-report.js: the page's
// document and the hands that move its two clocks, tick it and read what it sent
interface FreezeWatchdogFixture {
  document: { hidden: boolean; addEventListener: (name: string, fn: Function) => number };
  pass(ms: number): void;
  sleep(ms: number): void;
  tick(): void;
  hidden(value: boolean): void;
  fire(name: string): void;
  slow(): Promise<any[]>;
}

// what home-project-hotkeys.test.cts's fixture lets a test set over the page's globals:
// any of them, and a document whose getElementById hands back an element to click
interface HomeHotkeysOverrides {
  document?: { getElementById(id: string): { click(): void } };
  [name: string]: unknown;
}

// the vm context home-return-card.test.cts runs setTab in: the page's globals, any,
// and the setTab the phone's run wraps
interface HomeReturnCardContext {
  [name: string]: any;
  setTab: (project: string) => void;
}

// what limits-keeps-live.test.cts's run prints: each step's reading as the page would
// be told it, and the source switches noted as [old, new, why]
interface LimitsKeepsLiveRun {
  out: { weekly: number | null; fetched: number; now: number; source: string; notes: number }[];
  notes: (string | null)[][];
}

// a fake element of feedback-box.test.cts (fakeElement): the fields feedbackBox writes,
// its classes, attributes and style properties, one listener of each type, and what a
// page's block reads of it (its id, checked, closest)
interface FeedbackBoxFakeElement {
  id?: string;
  value: string;
  disabled: boolean;
  readOnly: boolean;
  checked?: boolean;
  dataset: Record<string, string>;
  textContent: string;
  attrs: Record<string, string>;
  props: Record<string, string>;
  listeners: Record<string, Function>;
  style: { setProperty(k: string, v: string): void; props: Record<string, string> };
  classList: { toggle(c: string, on: boolean): void; add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  setAttribute(k: string, v: string): void;
  addEventListener(type: string, fn: Function): void;
  closest?(selector: string): FeedbackBoxFakeElement;
}
// the options feedbackBox (card-logic.js) is made with, as feedback-box.test.cts hands
// them in (box) and reads them back from a page's block (macPage, phonePage): the
// wait, whether the profile is filled in, the send, the Enter rule and who is told
// the box was emptied
interface FeedbackBoxTestOptions {
  wait?: number;
  ready?: boolean;
  send: (text: string) => unknown;
  enter: (e: Partial<KeyboardEvent>) => boolean;
  moved?: () => void;
}
// what feedback-box.test.cts's fake feedbackBox keeps of a page's call: the box's parts
// and the options the page's block made
interface FeedbackBoxPageBuilt {
  els: Record<string, FeedbackBoxFakeElement>;
  opts: FeedbackBoxTestOptions;
}
// the profile feedback-box.test.cts's pages read from GET /profile
interface FeedbackBoxProfile {
  name?: string;
  email?: string | null;
}
// what an overlay of feedback-box.test.cts's macPage is told to call as it opens and
// closes (settingsOverlay, feedbackOverlay)
interface FeedbackBoxSheetHooks {
  onOpen(): void;
  onClose(): void;
}
// feedback-box.test.cts's macPage's record of the fake feedback sheet: how often it was
// opened, closed, seated and focused, the hooks and the row it was given
interface FeedbackBoxMacSheet {
  opened: number;
  closed: number;
  seated: number;
  focused: number;
  hooks: FeedbackBoxSheetHooks | null;
  row: unknown;
}
// the document feedback-box.test.cts's phonePage gives the phone's block
interface FeedbackBoxPhoneDocument {
  getElementById(id: string): FeedbackBoxFakeElement;
  querySelector(sel: string): FeedbackBoxFakeElement | null;
  body: { classList: { contains(c: string): boolean } };
}
// a fake element of feedback-box.test.cts's sheetDom, enough of a tree for the feedback
// sheet to move its row about; disabled, value and querySelector are set on some
interface FeedbackSheetNode {
  tag: string;
  text: string;
  parent: FeedbackSheetNode | null;
  kids: FeedbackSheetNode[];
  attrs: Record<string, string>;
  listeners: Record<string, Function[]>;
  tabIndex: number;
  focused: number;
  cls: Set<string>;
  isConnected: boolean;
  classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  setAttribute(k: string, v: string): void;
  addEventListener(type: string, fn: Function): void;
  appendChild(k: FeedbackSheetNode): FeedbackSheetNode;
  before(k: FeedbackSheetNode): void;
  after(k: FeedbackSheetNode): void;
  contains(k: FeedbackSheetNode | null): boolean;
  focus(): void;
  blur(): void;
  disabled?: boolean;
  value?: string;
  querySelector?: (sel: string) => FeedbackSheetNode | null;
}
// a key feedback-box.test.cts hands the feedback sheet, counting how often it was stopped
// and how often its default was prevented
interface FeedbackSheetKey {
  key: string;
  stopped: number;
  prevented: number;
  stopPropagation(): void;
  preventDefault(): void;
}

// what file-navigator-lane-mounts-unit.test.cts's build hands a test over the page's real
// mount map and visibility code: the mount map's calls and reads, regionHidden, and the
// fake settings store's write and wipe
interface FileNavMountsControl {
  fileNavMounts(lanes: string[] | undefined): void;
  regionHidden(project: string, id: string): boolean;
  defaultHidden: Set<string>;
  slotBoxes(): string[];
  boxOf(lane: string): string | null;
  lanes(): string[];
  set(k: string, v: string): void;
  clear(): void;
}

// what file-navigator-race-unit.test.cts's build hands a test over the page's real file
// navigator code: its globals set, the browse folder moved, the generation bumped, the
// real functions called, the fetches resolved by hand, and the elements and state they
// left (the page's own values, read as the page wrote them)
interface FileNavRaceControl {
  set(o: Record<string, unknown>): void;
  setDir(d: string): void;
  bump(): unknown;
  gen(): number;
  callList(): unknown;
  callActivate(entry: object, ctx: object): unknown;
  callOpenFile(root: string, rel: string, meta: object, gen: number): unknown;
  callOpenImage(root: string, rel: string, meta: object, gen: number): unknown;
  fetches(): { url: string; resolve(value: unknown): void }[];
  resolveFetch(i: number, status: number, ok: boolean, body: unknown): void;
  els(): any[];
  imgEl(): any;
  info(): { reason: string }[];
  tempty(): string[];
  state(): { fileNavGen: number; fileNavData: any; fileNavOpen: any; fileNavShown: any };
}

// what file-navigator-save-race-unit.test.cts's build hands a test over the page's real
// fileNavSave: the save, the editor and host it sees, its state with the notes and
// requests it made, and the response and its body resolved by hand
interface FileNavSaveControl {
  save(): Promise<unknown>;
  setEditor(e: { view: unknown; open: unknown; clean: string } | null): void;
  setHost(h: object): void;
  state(): { fileNavOpen: any; fileNavClean: string; fileNavSig: string; notes: { host: unknown; text: string; bad: boolean }[]; fetchCalls: { url: string; opts: any }[]; dirtyCalls: number };
  resolveFetch(status: number, ok: boolean): void;
  resolveFetchNull(): void;
  resolveJson(value: unknown): void;
  resolveJsonNull(): void;
}

// a fake element of first-run-intro.test.cts (element): its name, style, the animations
// the curtain's code ran on it, how often it was removed, and its classes; the
// curtain's querySelector, and the frame's addEventListener, document and window, are
// set on those two
interface FirstRunElement {
  name: string;
  style: Record<string, string>;
  anims: FirstRunAnimation[];
  removed: number;
  isConnected: boolean;
  classList: { add(...c: string[]): void; remove(...c: string[]): void; contains(c: string): boolean };
  readonly classes: string[];
  animate(keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options: KeyframeAnimationOptions): FirstRunAnimation;
  remove(): void;
  removeAttribute(n: string): void;
  querySelector?: (sel: string) => FirstRunElement | null;
  addEventListener?: (type: string, fn: () => void) => void;
  contentDocument?: { getElementById(id: string): object | null; fonts: { ready: Promise<unknown> } };
  contentWindow?: { requestAnimationFrame(fn: (time: number) => void): number };
}
// an animation first-run-intro.test.cts's fake element hands back: what it was asked
// for, when it was set to start, whether it was cancelled, and its end, run by hand
interface FirstRunAnimation {
  keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
  options: KeyframeAnimationOptions;
  startTime: number | null;
  cancelled: boolean;
  finished: Promise<FirstRunAnimation>;
  finish(): void;
  cancel(): void;
}
// an audio parameter of first-run-intro.test.cts's fake Web Audio (param): its value and
// each [method, value, time] the page scheduled on it, by the methods set on it
interface FirstRunParam {
  value: number;
  events: [string, number, number][];
  [method: string]: unknown;
}
// a gain node of first-run-intro.test.cts's fake AudioContext, and what it is connected to
interface FirstRunGainNode {
  kind: string;
  gain: FirstRunParam;
  to?: unknown;
  connect(d: unknown): void;
}
// an oscillator of first-run-intro.test.cts's fake AudioContext: its wave, its frequency,
// what it is connected to, and when it was started and stopped
interface FirstRunOscillator {
  kind: string;
  type: string | null;
  frequency: FirstRunParam;
  to?: unknown;
  started?: number;
  stopped?: number;
  connect(d: unknown): void;
  start(t: number): void;
  stop(t: number): void;
}
// a paint entry of first-run-intro.test.cts's page (its performance's first paint)
interface FirstRunPaint {
  name: string;
  startTime: number;
}
// what first-run-intro.test.cts's page keeps of a PerformanceObserver the curtain's code
// makes: its callback, handed the paint entries by the test
type FirstRunPaintWatch = (list: { getEntries(): FirstRunPaint[] }) => void;
// the globals first-run-intro.test.cts's page gives the curtain's code that it calls
// back with arguments: the curtain by id, the body it is put back in, the browser's
// frame and the first paint by name; the page's other globals are its fakes
interface FirstRunGlobals {
  document: { getElementById(id: string): FirstRunElement | null; body: { prepend(e: FirstRunElement): void } };
  requestAnimationFrame(fn: (time: number) => void): number;
  performance: { now(): number; getEntriesByName(name: string): FirstRunPaint[]; getEntriesByType(): FirstRunPaint[] };
  [name: string]: unknown;
}
// what first-run-intro.test.cts's page hands a test that is called with arguments or on
// itself: run (code in the page) and draw (the browser drawing a frame, as load does)
interface FirstRunPage {
  run(code: string): any;
  draw(): void;
  [name: string]: unknown;
}

// the folder picker (folder-picker.js's Picker, app/ts/shared/folder-picker.ts) as the
// folder picker's tests drive it whole without a page: what it holds and the steps a
// page's clicks and keys take, each typed as the class has it
interface FolderPickerTestPicker {
  view: string;
  machineId: string;
  heading: { trail: { name: string; path: string }[]; name: string; short: string } | null;
  machines: PickerMachine[];
  readonly M: PickerMachine | null;
  place: string;
  at: PickerListing | null;
  fwd: string[];
  kept: Map<string, PickerKept>;
  pending: { key: string; dir: number } | null;
  move: number;
  readonly unready: boolean;
  hot: number;
  menu: string | null;
  typed: string | null;
  note: string;
  edit: boolean;
  naming: PickerNaming | null;
  trust: PickerTrust | null;
  failed: string;
  targets: string[];
  readonly off: boolean;
  start(): Promise<boolean>;
  go(path: string, how?: PickerGo): Promise<boolean>;
  up(): Promise<boolean> | null;
  forward(): Promise<boolean>;
  choosePlace(id: string | undefined): Promise<boolean> | null;
  goTyped(text: string | null | undefined): Promise<boolean> | null;
  openRow(i: number): Promise<boolean> | null;
  rows(): PickerRow[];
  moveHot(step: number): void;
  newFolder(): boolean;
  nameFolder(value?: string | null): Promise<boolean>;
  cancelName(): void;
  choose(): Promise<ChosenFolder | null>;
  acceptTrust(): Promise<ChosenFolder | null>;
  setView(view: string | undefined): Promise<void>;
  columns(): { path: string; name: string; pick: string | null; listing: PickerListing | null }[];
  remember(chosen: boolean): void;
  seg(): string;
  crumbs(cut?: number): string;
  pathRow(cut?: number): string;
  paneKey(): string;
  dropPane(): string;
  drawPanel(): string;
  drawDrop(): string;
}
// folder-picker.js's module as the folder picker's tests use it: its Picker made with
// the test's own way to ask the board, store and clock (PickerDeps)
interface FolderPickerTestApi extends FolderPickerApi {
  Picker: new (opts?: FolderPickerOptions, deps?: FolderPickerTestDeps) => FolderPickerTestPicker;
}
// what the folder picker's tests make a Picker with (PickerDeps): their made-up server's
// answers, a stand-in store and a clock
interface FolderPickerTestDeps {
  ask?: (url: string, init?: RequestInit) => Promise<PickerAnswer>;
  store?: FolderPickerTestStore | null;
  now?: () => number;
}
// the stand-in store the folder picker's tests hand a Picker for its view setting: a
// Map behind getItem and setItem, all of a store the picker reads and writes
interface FolderPickerTestStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): unknown;
}
// folder-picker-unit.test.cts's stand-in store, with its Map for the test to read
interface FolderPickerUnitStore extends FolderPickerTestStore {
  m: Map<string, string>;
}
// what folder-picker-unit.test.cts's made-up server and picker may be given in place of
// their own: the folders the board may not read, its answer to /machines, the
// picker's store, the folders the board does not trust yet, and whether its trust
// route refuses a yes, refuses the folder, or does not answer
interface FolderPickerUnitOver {
  unreadable?: string[];
  machines?: PickerAnswer;
  store?: FolderPickerUnitStore;
  untrusted?: string[];
  trustRefused?: boolean;
  trustBad?: boolean;
  trustDown?: boolean;
}

// a fake element of home-drag-arrows.test.cts's press-script run (make): its listeners
// and classes, and fire to hand it an event
interface HomeDragFakeElement {
  listeners: Record<string, Function[]>;
  classes: Set<string>;
  classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  addEventListener(type: string, fn: Function): void;
  fire(type: string, e?: object): void;
}

// the usage answer home-refresh-marker.test.cts's limitAnswer makes: per tool, per
// window, how much is used and when it resets
type HomeRefreshLimits = Record<string, Record<string, { used: number; resets: number }>>;
// the vm sandbox home-refresh-marker.test.cts's page runs the Home widgets in: the
// browser storage and fetch the widgets call with their arguments, and the page's other
// globals, its fakes
interface HomeRefreshSandbox {
  localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  fetch(url: string): Promise<unknown>;
  [name: string]: unknown;
}

// the /tokens answer home-widgets-cache.test.cts's tokens(n) makes: one day of n tokens,
// all of them Claude's
interface HomeWidgetsTokensAnswer {
  days: { date: string; total: number; claude: number; codex: number }[];
  found: { claude: boolean };
}
// the /limits answer home-widgets-cache.test.cts's limits(n) makes: Claude's five hours
// at n% and its week at 48%, read at 1000 by the server's clock
interface HomeWidgetsLimitsAnswer {
  claude: { five_hour: { used: number; resets: number }; weekly: { used: number; resets: number } };
  fetched: number;
  now: number;
}
// a stand-in browser store of home-widgets-cache.test.cts (storage, and the blocked
// one): what the widgets read and write
interface HomeWidgetsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): unknown;
}
// home-widgets-cache.test.cts's storage: a Map behind the store, for the test to read
interface HomeWidgetsStorage extends HomeWidgetsStore {
  values: Map<string, string>;
}
// the fake document home-widgets-cache.test.cts's harness makes over its fake element
// E: the listeners the widgets add, the measure a test watches the layers with, and
// the element factory and listener calls, set after it is made
interface HomeWidgetsDoc<E> {
  listeners: Record<string, Set<Function>>;
  measure?: (layer: E) => void;
  createElement?: (tag: string) => E;
  addEventListener?: (name: string, fn: Function) => unknown;
  removeEventListener?: (name: string, fn: Function) => unknown;
}
// what home-widgets-cache.test.cts's harness may be given: the store, a watch on each
// layer the widgets measure (E, the fake element), and a storage getter that throws
interface HomeWidgetsHarnessOptions<E> {
  store?: HomeWidgetsStore;
  onMeasure?: (layer: E) => void;
  storageDenied?: boolean;
}
// the class list home-widgets-cache.test.cts's fake element hands out
interface HomeWidgetsClassList {
  contains(name: string): boolean;
  toggle(name: string, on: boolean): void;
  remove(name: string): void;
  add(name: string): void;
}

// a usage window of limits-box-height.test.cts (win): how much is used and when it resets
interface LimitsBoxHeightWindow {
  used: number;
  resets: number;
}
// a /limits answer of limits-box-height.test.cts (answer, THREE): when it was read, by the
// server's clock, and each tool's windows by their span
interface LimitsBoxHeightAnswer {
  fetched: number;
  now: number;
  claude?: Record<string, LimitsBoxHeightWindow>;
  codex?: Record<string, LimitsBoxHeightWindow>;
}
// limits-box-height.test.cts's stand-in browser store: a Map behind getItem and setItem
interface LimitsBoxHeightStorage {
  values: Map<string, string>;
  getItem(k: string): string | null;
  setItem(k: string, v: string): unknown;
}

// graph.js's LinkGraph.logic as link-graph-logic.test.cts calls it: its model handed
// made-up and malformed answers, with or without the board's lanes
interface LinkGraphLogicTest extends LinkGraphLogic {
  model(answer: unknown, lanes?: { id: string; name?: string }[] | null): GraphModel;
}

// what native-fullscreen-refit-unit.test.cts's buildMachine hands a test over the page's
// real fullscreen settle code: the window's resize and display-mode events, its fake
// clock and size, and the fits and phone requests the code made
interface NativeFullscreenControl {
  fireResize(): void;
  fireChange(): void;
  advance(ms: number): void;
  setSize(w: number, h: number): void;
  setLastFitW(v: number): void;
  setFocus(v: boolean): void;
  calls(): { iw: number; ih: number }[];
  phoneRequests(): boolean[];
  lastCall(): { iw: number; ih: number };
  hasHandlers(): boolean;
}

// the Mac page of new-card-plus.test.cts's board: hotkey-pages.cts's macPage, with the
// plus under the ticket list wired as the page wires it, and a click on it that answers
// the actions it asked for
type NewCardPlusMac = ReturnType<import("../hotkey-pages.cts").Api["macPage"]>;
interface NewCardPlusBoard extends NewCardPlusMac {
  plus: ReturnType<NewCardPlusMac["doc"]["make"]>;
  click(): string[];
}
// the plus new-card-plus.test.cts hands the names' press script: its classes and its
// listeners
interface NewCardPlusFakeButton {
  classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean };
  addEventListener(type: string, fn: Function): void;
}
// the ticket list new-card-plus.test.cts's fit hands fitTicketList: its style, where the
// fit is written, and its open section
interface NewCardPlusFitElement {
  style: { getPropertyValue(k: string): string; setProperty(k: string, v: string): void };
  querySelector(sel: string): object | null;
  // the pinned strip's element is this one too: it says it is not on
  classList: { contains(name: string): boolean };
}

// the vm sandbox next-card-logic.test.cts runs card-logic.js in: the page's globals and
// card-logic.js's own functions, any, and poolOf, whose answer the test maps over
interface NextCardSandbox {
  [name: string]: any;
  poolOf?: (state: object | null) => { id: string }[];
}

// a fake element of omni-art-guard.test.cts's build (el): what card-logic.js's picture
// watcher reads and writes, its src over the address it keeps with each set counted
// (sets), and the three selectors the watcher asks with
interface OmniArtNode {
  tagName: string;
  style: Record<string, string>;
  className: string;
  children: OmniArtNode[];
  textContent: string;
  dataset: Record<string, string>;
  parentNode: OmniArtNode | null;
  attributes: Record<string, string>;
  isConnected: boolean;
  inWords: boolean;
  classList: { add(...added: string[]): void; remove(...gone: string[]): void; toggle(name: string, force?: boolean): boolean; contains(name: string): boolean };
  appendChild(child: OmniArtNode): OmniArtNode;
  insertBefore(child: OmniArtNode, before: OmniArtNode | null): OmniArtNode;
  remove(): void;
  setAttribute(name: string, value: unknown): void;
  sets: number;
  address?: string;
  src?: string;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  addEventListener(...args: unknown[]): void;
  matches(selector: string): boolean;
  querySelector(selector: string): OmniArtNode | null;
  querySelectorAll(): OmniArtNode[];
}
