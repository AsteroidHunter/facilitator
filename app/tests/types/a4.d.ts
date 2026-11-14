// types for the board's tests of batch a4, global, types only

// the vm sandbox tab-order-logic.test.cts runs card-logic.js in: its fake markdown,
// and the logic's own functions read back from it after the run (viewPoolFor, poolOf)
interface TabOrderSandbox {
  CardMarkdown: Pick<CardMarkdownApi, "render">;
  [name: string]: any;
}

// a fake element in usage-counts-switch.test.cts's pages, holding the listeners the
// page's wiring gave it, by event (the Improvements item on the phone)
interface UsageCountsListening {
  events: Record<string, () => void>;
  addEventListener(type: string, fn: () => void): void;
}
// the switch itself (setusage), on either page
interface UsageCountsSwitch extends UsageCountsListening {
  checked: boolean;
}
// an element of the Mac page's settings block, by its id (usage-counts-switch's macPage)
interface UsageCountsMacElement extends UsageCountsSwitch {
  id: string;
  closest(selector: string): object;
  setAttribute(name: string, value: string): void;
}
// the vm sandbox usage-counts-switch's macPage runs the Mac page's settings block in:
// its elements, store and overlay, and the other blocks' fakes beside them
interface UsageCountsMacSandbox {
  document: { getElementById(id: string): UsageCountsMacElement; body: { classList: { add(name: string): void; remove(name: string): void } } };
  settingsStore: { getItem(key: string): string | null | undefined; setItem(key: string, value: unknown): void; removeItem(key: string): void };
  settingsOverlay(host: unknown, source: unknown, opts: { onOpen(): void }): { open(): void };
  [name: string]: unknown;
}
// the vm sandbox usage-counts-switch's phonePage runs the phone's switch in: its two
// elements and the board answering /settings
interface UsageCountsPhoneSandbox {
  document: { getElementById(id: string): UsageCountsSwitch | null; querySelector(selector: string): UsageCountsListening | null };
  fetch(url: string, init?: { method?: string; body?: string }): Promise<unknown>;
}

// a fake element of update-view-unit.test.cts's fakeDocument, enough of one to drive
// updateView: its classes, attributes, children and listeners by event
interface UpdateViewFakeElement {
  tag: string;
  kids: UpdateViewFakeElement[];
  on: Record<string, (event: object) => void>;
  dataset: Record<string, string>;
  style: Record<string, string>;
  attrs: Record<string, string>;
  hidden: boolean;
  isConnected: boolean;
  textContent: string;
  className: string;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, want?: boolean): unknown };
  setAttribute(name: string, value: unknown): void;
  append(...nodes: UpdateViewFakeElement[]): void;
  appendChild(node: UpdateViewFakeElement): UpdateViewFakeElement;
  addEventListener(type: string, fn: (event: object) => void): void;
  focus(): void;
  blur(): void;
  contains(node: unknown): boolean;
  click(): void;
}
// update-view-unit's fakeDocument: the element holding the focus, its listeners by
// event, and the elements it makes
interface UpdateViewFakeDocument {
  activeElement: UpdateViewFakeElement | null;
  listeners: Record<string, (event: object) => void>;
  addEventListener(type: string, fn: (event: object) => void): void;
  createElement(tag: string): UpdateViewFakeElement;
}
// a timer update-view-unit's hand-turned clock holds, run once the clock passes at
interface UpdateViewTimer {
  fn: () => void;
  at: number;
  done?: boolean;
}
// the vm sandbox update-view-unit's harness runs card-logic.js in: the clock's timers
// beside the document and the real globals
interface UpdateViewSandbox {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  [name: string]: unknown;
}
// what update-view-unit's harness hands a test: the context, the document and the
// view, the view's calls and the answers its asks get, the view's elements, and
// the test's hands on the start, the clock and the page
interface UpdateViewHarness {
  context: import("node:vm").Context;
  document: UpdateViewFakeDocument;
  view: any;
  calls: { ask: number; start: number; later: number; reload: number; restart: number };
  answers: unknown[];
  // the person's hands and the page's other screens, which the test sets: ms since a key or speech to
  // text (0 while one talks), whether the restart cover or another pop-up is up, and the app's answer
  // to Restart now
  page: { hands: number; covered: boolean; restart: string | null };
  veil: UpdateViewFakeElement;
  box: UpdateViewFakeElement;
  work: UpdateViewFakeElement;
  title: UpdateViewFakeElement;
  line: UpdateViewFakeElement;
  code: UpdateViewFakeElement;
  later: UpdateViewFakeElement;
  yes: UpdateViewFakeElement;
  words: UpdateViewFakeElement;
  answerStart(answer: unknown): Promise<void>;
  pass(ms: number): Promise<void>;
  settle(): Promise<unknown>;
}
// the vm sandbox update-view-unit's phone test runs m.html's new-version block in:
// a timer that runs at once, beside the document and the reload
interface UpdateViewPhoneSandbox {
  setTimeout(fn: () => void): unknown;
  [name: string]: unknown;
}

// the vm sandbox wait-order-setting.test.cts's logicWith runs card-logic.js in: its
// fake markdown and select, and the logic's own functions, there once it has run
interface WaitOrderSandbox {
  CardMarkdown: Pick<CardMarkdownApi, "render">;
  select(id: string, opts?: unknown): void;
  poolOf?(state: object): { id: string }[];
  viewPoolFor?(state: object, section: string): { id: string }[];
  jumpNextYellow?(from: string, opts: unknown, list?: { id: string }[]): void;
  [name: string]: any;
}
// a fake element in wait-order-setting's pages, holding the listeners the page's
// wiring gave it, by event (the Appearance item on the phone)
interface WaitOrderListening {
  events: Record<string, () => void>;
  addEventListener(type: string, fn: () => void): void;
}
// the switch itself (setwait), on either page
interface WaitOrderSwitch extends WaitOrderListening {
  checked: boolean;
}
// an element of the Mac page's settings block, by its id (wait-order-setting's macPage)
interface WaitOrderMacElement extends WaitOrderSwitch {
  id: string;
  textContent: string;
  closest(selector: string): object;
  setAttribute(name: string, value: string): void;
}
// the vm sandbox wait-order-setting's macPage runs the Mac page's settings block in:
// its store, overlay and list, and the other blocks' fakes beside them
interface WaitOrderMacSandbox {
  settingsStore: { getItem(key: string): string | null | undefined; setItem(key: string, value: unknown): void; removeItem(key: string): void };
  settingsOverlay(host: unknown, source: unknown, opts: { onOpen(): void }): { open(): void };
  renderCarousel(state: unknown): void;
  [name: string]: unknown;
}
// the vm sandbox wait-order-setting's phonePage runs the phone's switch in: its
// elements, its list and the board answering /settings
interface WaitOrderPhoneSandbox {
  document: { getElementById(id: string): WaitOrderSwitch | { textContent: string } | null; querySelector(selector: string): WaitOrderListening | null };
  renderTickets(state: unknown): void;
  fetch(url: string, init?: { method?: string; body?: string }): Promise<unknown>;
  [name: string]: unknown;
}

// a card chip sun-section-chips.test.cts names: the sun, the dock, the moon (arc) and
// the cross
type SunChipName = "sun" | "dock" | "arc" | "x";
// an element of sun-section-chips's small DOM (element): its tag, children and parent,
// attributes, classes and click listeners. className and textContent are put on it as
// accessors afterwards, and only the pages read them
interface SunChipsElement {
  tagName: string;
  children: SunChipsElement[];
  parentNode: SunChipsElement | null;
  dataset: Record<string, string>;
  style: Record<string, string>;
  innerHTML: string;
  title: string;
  type: string;
  tabIndex: number;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, on?: boolean): boolean };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: unknown): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: (event: object) => void): void;
  appendChild(node: SunChipsElement): SunChipsElement;
  append(...nodes: SunChipsElement[]): void;
  insertBefore(node: SunChipsElement, ref: SunChipsElement): SunChipsElement;
  focus(): void;
  click(): void;
}
// a request sun-section-chips's recording fetch caught
interface SunChipsRequest {
  url: string;
  method: string;
}
// what sun-section-chips's asked reads off a request
interface SunChipsAsked {
  path: string;
  box: string | null;
  v: string | null;
  method: string;
}
// the vm sandbox sun-section-chips's context runs card-logic.js in: the names a page
// declares, with its storage, its markdown and the recording fetch
interface SunChipsSandbox {
  localStorage: { getItem(key: string): string | null | undefined; setItem(key: string, value: unknown): void; removeItem(key: string): void };
  CardMarkdown: Pick<CardMarkdownApi, "render">;
  fetch(url: string, init?: { method?: string }): Promise<unknown>;
  [name: string]: unknown;
}
// the vm context of a sun-section-chips surface, card-logic.js run in it: the select a
// test puts in to record the hops, beside the page's own names
interface SunChipsContext {
  select?(id: string): void;
  [name: string]: any;
}
// a card a sun-section-chips surface mounted: its box and bar, its four chips, and
// the other parts of the page's entry for it (ta and the like), by name
interface SunChipsMounted {
  box: SunChipsElement;
  topbar?: SunChipsElement;
  sun: SunChipsElement;
  dock: SunChipsElement;
  arc: SunChipsElement;
  x: SunChipsElement;
  [part: string]: any;
}
// a card surface of sun-section-chips (desktopLarge, desktopMini, phone): its page, its
// context and the requests caught there, how it mounts a card, and the order of the
// chips in its bar
interface SunChipsSurface {
  name: "desktop large card" | "desktop small card" | "phone card";
  html: string;
  env: { ctx: SunChipsContext; requests: SunChipsRequest[] };
  mount(b: { id: string }): SunChipsMounted;
  order?(el: SunChipsMounted): SunChipsElement[];
}
// a key sun-section-chips presses through a page's action table, the rest of the event
// filled in by the test
interface SunChipsKey {
  key: string;
  code: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
}

// a big title's sheet in title-fit.test.cts's small document: the letters' size, the
// line height and the room for the words, and how an engine rounds a line (round)
interface TitleFitSheet {
  fontSize: number;
  lineHeight: number;
  width: number;
  round?: (lineHeight: number) => number;
}
// a card the title limit holds a title to, as title-fit reads card-logic.js's TITLE_CARDS
interface TitleFitCard {
  card: string;
  room: number;
  wrap: string;
}
// the vm sandbox title-fit's world runs card-logic.js in: the small document's makers
// and its editing, and the fetch that records the posts, beside the page's other names
interface TitleFitSandbox {
  document: { createElement(tag: string): unknown; createTextNode(data: string): unknown; execCommand(cmd: string, ui: boolean, text: string): boolean; [name: string]: unknown };
  fetch(url: string, opts?: { body?: string }): Promise<unknown>;
  [name: string]: unknown;
}

// an element's class list in token-home.test.cts's small DOM (El's classList)
interface TokenHomeClassList {
  add(...names: string[]): void;
  remove(...names: string[]): void;
  contains(name: string): boolean;
  toggle(name: string, on?: boolean): boolean;
}
// token-home's small document (makeDocument): its listeners by event, whether it is
// hidden, its body and head, the element holding the focus, and the elements it makes.
// E is the test's own element class (El)
interface TokenHomeDocument<E> {
  listeners: Record<string, ((event?: unknown) => void)[]>;
  hidden: boolean;
  createElement(tag: string): E;
  body: E;
  head: E;
  activeElement: E;
  addEventListener(type: string, fn: (event?: unknown) => void): void;
  removeEventListener?(type: string, fn: (event?: unknown) => void): void;
  getElementById?(id: string): E | null;
  defaultView?: TokenHomeView<E>;
  documentElement?: E;
}
// a store as token-home's makeStore makes one: localStorage's three calls over a map,
// and the map itself
interface TokenHomeStore {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): void;
  map: Map<string, string>;
}
// a wheel event as token-home's wheelAt hands one to a chart: the browser's own parts,
// and whether the chart's handler held it back
interface TokenHomeWheel<E> {
  type: string;
  target: E;
  deltaY: number;
  deltaX: number;
  deltaMode: number;
  prevented: boolean;
  preventDefault(): void;
}
// home-widgets.js's TokenWidgets as token-home.test.cts drives it, out of its sandbox:
// what the test reads its answers with, in the page's own types (apis.d.ts) where the
// answer is the page's, the panel and the overlay as they are handed the test's fakes,
// and the rest, which the test only calls, hands on or finds gone, as the sandbox gives
// it. E is the test's own element class (El)
interface TokenHomeWidgets<E> {
  PALETTE: string[];
  DICE: Record<string, string[][]>;
  heatmapModel(days: object[], h?: number): HeatmapModel;
  lineModel(days: object[], h?: number): LineModel;
  geometry(h: number, weeks?: number): ChartGeometry;
  scale(values: number[]): TokenScale;
  niceAxis(max: number): TokenAxis;
  spreadOf(series: object): SpreadSeries;
  panel(root: E, opts?: TokenHomePanelOptions): any;
  overlay(doc: TokenHomeDocument<E>, opts: TokenHomeShotOptions): TokenHomeShot<E>;
  [name: string]: any;
}
// what token-home hands the token panel (W.panel): the reading, the stores, whether
// the phone shares, the clock, the profile's name, the timers and the dice
interface TokenHomePanelOptions {
  load?: () => Promise<unknown>;
  store?: TokenHomeStore | null;
  cacheStore?: TokenHomeStore;
  share?: boolean;
  now?: () => number;
  profile?: () => Promise<string | null>;
  later?: (fn: () => void, ms: number) => number;
  cancel?: (id: number) => void;
  random?: () => number;
}
// a picture's file as token-home's openShot makes them, a size and a name for its address
interface TokenHomeBlob {
  size: number;
  id: string;
}
// what token-home's openShot hands the overlay (W.overlay): the picture and its name, its
// chart, whether it is saved, how another look is made, kept and shared, the timers and
// the dice's luck
interface TokenHomeShotOptions {
  blob: TokenHomeBlob;
  name: string | null;
  kind: string;
  saved: boolean;
  make(kind: string, pick: number): Promise<TokenHomeBlob>;
  keep(blob: TokenHomeBlob): Promise<{ outcome: string; name?: string }>;
  share(blob: TokenHomeBlob, name?: string | null): Promise<string>;
  later(fn: () => void, ms: number): number;
  cancel(id: number): void;
  random?: () => number;
}
// the overlay as token-home reads it (W.overlay): its veil and box, its title, chart
// buttons, dice, download and share buttons, note, frame and cover, its putting away,
// and the picture on show and which chart and look it is. E is the test's El
interface TokenHomeShot<E> {
  root: E;
  box: E;
  title: E;
  kinds: Record<string, E>;
  dice: E;
  keep: E;
  share: E;
  note: E;
  frame: E;
  cover: E;
  close(): void;
  isOpen(): boolean;
  image(): E;
  at(): { kind: string; pick: number };
  picture(): unknown;
}
// what token-home hands a share sheet, and what the sheet is asked to take: the files
// the page made (its File, the test's fake) and the title
interface TokenHomeShareData {
  files: any[];
  title: string;
}
// a navigator as token-home describes one: whether it can share a file, its share sheet,
// and its clipboard
interface TokenHomeNavigator {
  canShare?(data: TokenHomeShareData): boolean;
  share?(data: TokenHomeShareData): Promise<unknown>;
  clipboard?: { write(items: any[]): Promise<unknown> };
}
// the window of token-home's small document (its defaultView): the navigator, the
// download it records, and the styles and media a motion page answers. E is the El
interface TokenHomeView<E> {
  navigator?: TokenHomeNavigator;
  clickDownload?(a: { download: string; href: string }): void;
  getComputedStyle?(node: E): Record<string, unknown>;
  matchMedia?(query: string): { matches: boolean };
}
// an animation token-home's motion page runs for an element (its animate): the element,
// its frames and timing as the page gave them, where it is held, its state, and its end
interface TokenHomeRun<E> {
  node: E;
  frames: Record<string, any>[];
  opts: { duration: number; easing?: string; fill?: string };
  currentTime: number;
  playState: string;
  onfinish: (() => void) | null;
  cancel(): void;
  finish(): void;
}
// what token-home's savingPanel saw the panel do: what it shared, downloaded and painted,
// the button's states, the name asked for, and the overlay it opened
interface TokenHomeSaving {
  shared: unknown[][];
  clicked: [string, string][];
  canvases: unknown[][];
  states: string[];
  asked: number;
  painted: { calls: any[][]; texts(): any[] }[];
  start?: string;
  busyAria?: string | null;
  spinWait?: number[];
  overlays?: number;
  title?: string;
  look?: string;
  doneWait?: number[];
}
// what token-home's recording, pathed and inked canvas contexts answer a read of a part
// with: a function for every call a picture makes (a measure, a gradient, or a call
// written down), or a value the picture set on it before
type TokenHomeCanvasPart = ((...args: any[]) => unknown) | string | number | boolean | object;
// the box of a word painted on a picture (token-home's boxes): the word and its edges
interface TokenHomeWordBox {
  s: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
// a year of chart-start-years.json (token-home's line picture start): its name, first
// day and length, its runs of days without and with use, and the start found for it
interface TokenHomeStartYear {
  name: string;
  first: string;
  days: number;
  runs: number[];
  start: string;
}
// a node whose window gives the page's inks (token-home's lookOf check)
interface TokenHomeLookNode {
  ownerDocument: { defaultView: { getComputedStyle(): { getPropertyValue(name: string): string } } };
}
// what token-home's widgets hands the sandbox beside its console: the page's File, its
// timer and its addresses for a picture
interface TokenHomeSandboxExtra {
  URL?: { createObjectURL(blob: TokenHomeBlob): string; revokeObjectURL(url: string): void };
  [name: string]: unknown;
}
// the vm sandbox token-home's homeBlock runs the page's home block in: the board's
// arranging, its tabs, the timers and the reading, beside the page's other names
interface TokenHomeBlockContext {
  editMode: boolean;
  setEditMode(on: boolean): void;
  renderTabs(state: unknown): void;
  setInterval(fn: () => void, ms: number): number;
  clearInterval(id: number): void;
  fetch(url: string): Promise<unknown>;
  [name: string]: any;
}
