// types for the board's tests of batch p1, global, types only

// a button on the box's face in phone-box-cross-keys.test.cts (the cross, and the
// green button that expands the box), as m.html's box setup and keepTabInMenu use it
interface PhoneBoxCrossKeysButton {
  tagName: string;
  tabIndex: number;
  disabled: boolean;
  hidden: boolean;
  listeners: Record<string, (e?: any) => void>;
  getClientRects(): object[];
  focus(): void;
  addEventListener(type: string, fn: (e?: any) => void): void;
}
// the fake document of phone-box-cross-keys.test.cts: the element the keys are on, and
// the box's face by its id
interface PhoneBoxCrossKeysDocument {
  activeElement: object;
  getElementById?: (id: string) => object | null;
}

// a class list of the fake code blocks in phone-code-reveal.test.cts
interface PhoneCodeRevealClassList {
  add(c: string): void;
  remove(c: string): void;
  contains(c: string): boolean;
}
// a code block's wrap in phone-code-reveal.test.cts: its class list and its copy button
interface PhoneCodeRevealWrap {
  classList: PhoneCodeRevealClassList;
  querySelector(sel: string): { innerHTML: string } | null;
  button: { innerHTML: string };
}
// a stand-in element of phone-code-reveal.test.cts: the code itself, a part inside the
// wrap, or one outside any block
interface PhoneCodeRevealPart {
  matches(sel: string): boolean;
  closest(sel: string): PhoneCodeRevealWrap | null;
}
// the event phone-code-reveal.test.cts fires on the fake document's listeners
interface PhoneCodeRevealEvent {
  target: object;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}
// a listener the copy button's reveal adds to the fake document in
// phone-code-reveal.test.cts; its options are true (the capture phase) or { passive: true }
interface PhoneCodeRevealListener {
  type: string;
  fn: (e: PhoneCodeRevealEvent) => void;
  options: any;
}
// the vm sandbox phone-code-reveal.test.cts runs the reveal in: a document that takes
// listeners, and timers run by hand
interface PhoneCodeRevealSandbox {
  document: { addEventListener(type: string, fn: (e: PhoneCodeRevealEvent) => void, options: any): void };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
}
// what world() in phone-code-reveal.test.cts hands each test: the listeners, the two
// blocks' wraps, and the hands that fire events, run the timers and make elements
interface PhoneCodeRevealWorld {
  listeners: PhoneCodeRevealListener[];
  wraps: Record<string, PhoneCodeRevealWrap>;
  shown(name: string): boolean;
  wait(ms: number): void;
  fire(type: string, target: object): PhoneCodeRevealEvent;
  code(name: string): PhoneCodeRevealPart;
  inside(name: string): PhoneCodeRevealPart;
  outside: PhoneCodeRevealPart;
}

// a typing row or its twin in phone-draft-row-shown.test.cts: its words, the styles the
// page writes on it, and the size the page reads off it
interface PhoneDraftRowField {
  value: string;
  style: Record<string, string>;
  readonly clientWidth?: number;
  readonly offsetWidth?: number;
  readonly scrollHeight?: number;
}
// a card of phone-draft-row-shown.test.cts as the page's watchShown and fitRow see it:
// the room its row has (no width while hidden), the row, its twin and the bar; the test
// hangs its tick on it, and the page its shownObserver
interface PhoneDraftRowCard {
  room: { width: number };
  ta: PhoneDraftRowField;
  twin: PhoneDraftRowField;
  bottombar: { name: string };
  ticks: number;
  tick?: () => void;
  shownObserver?: object;
}
// what the stand-in ResizeObserver of phone-draft-row-shown.test.cts hands its callback:
// each watched box with its new size, and the observer
type PhoneDraftRowResizeCallback = (entries: { target: object; contentRect: { width: number; height: number } }[], observer: object) => void;

// a class list of the stand-in elements in phone-code-swipe.test.cts, with its set of names
interface PhoneCodeSwipeClassList {
  set: Set<string>;
  add(...c: string[]): void;
  remove(...c: string[]): void;
  contains(c: string): boolean;
}
// a card's box in phone-code-swipe.test.cts: its class list, and the style properties the
// card swipe sets on it
interface PhoneCodeSwipeBox {
  id: string;
  classList: PhoneCodeSwipeClassList;
  style: { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  props: Record<string, string>;
}
// the element a touch of phone-code-swipe.test.cts starts on: only closest is read (a code
// block, a control, or nothing)
interface PhoneCodeSwipeTarget {
  closest(selector: string): object | null;
}
// a touch event phone-code-swipe.test.cts hands the card swipe's listeners
interface PhoneCodeSwipeTouch {
  touches: { clientX: number; clientY: number }[];
  target?: PhoneCodeSwipeTarget;
}
// the stand-in document of phone-code-swipe.test.cts
interface PhoneCodeSwipeDocument {
  body: { classList: PhoneCodeSwipeClassList };
  getElementById(id: string): object | null;
  querySelectorAll(selector: string): PhoneCodeSwipeBox[];
}
// the vm sandbox phone-code-swipe.test.cts runs the card swipe in: the functions it calls
// with an argument, and the rest of the page it reads
interface PhoneCodeSwipeSandbox {
  ensureCard(id: string): { box: PhoneCodeSwipeBox } | null;
  setTimeout(fn: () => void): number;
  cardStepTarget(dir: number): { id: string };
  browse(id: string): void;
  [name: string]: unknown;
}
// what world() in phone-code-swipe.test.cts hands each test: the page's calls, the body and
// the two boxes, and the hands that pick words and move a finger
interface PhoneCodeSwipeWorld {
  calls: string[][];
  body: { classList: PhoneCodeSwipeClassList };
  boxes: { m1: PhoneCodeSwipeBox; m2: PhoneCodeSwipeBox };
  picked(on: boolean): void;
  down(x: number, y: number, target: PhoneCodeSwipeTarget): void;
  move(x: number, y: number): void;
  up(): void;
  flush(): void;
}

// a stand-in element of phone-drawer-fit.test.cts's fixture (its element()): the page,
// the card, the list, its sections and buttons, the body and the document, with what
// the fixture adds to some of them (a section's rows, the list's and body's heights)
interface PhoneDrawerFitElement {
  id: string;
  dataset: Record<string, string>;
  parentNode: PhoneDrawerFitElement | null;
  parentElement?: PhoneDrawerFitElement;
  offsetLeft: number;
  offsetWidth: number;
  offsetHeight?: number;
  clientHeight?: number;
  rows?: number;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains: (name: string) => boolean; toggle(name: string, on?: boolean): boolean };
  style: { setProperty(name: string, value: string): void; getPropertyValue: (name: string) => string };
  setAttribute(): void;
  addEventListener(type: string, fn: (e: any) => void): void;
  fire(type: string, extra?: object): void;
  getBoundingClientRect: () => { width: number; left: number; right: number; top: number; bottom: number };
  getAnimations: () => PhoneDrawerFitAnimation[];
  querySelector: () => null;
  querySelectorAll: () => unknown[];
  closest: () => null;
  animate(keyframes: Record<string, any>[], options: Record<string, any>): PhoneDrawerFitAnimation;
}
// a run phone-drawer-fit.test.cts's stand-in animate() records: the element, the
// keyframes and options as the page asks for them, and the fixture's land() that
// finishes it
interface PhoneDrawerFitAnimation {
  el: PhoneDrawerFitElement;
  keyframes: Record<string, any>[];
  options: Record<string, any>;
  id: string | undefined;
  playState: string;
  currentTime: number;
  startTime: number | null;
  finished: Promise<unknown>;
  cancel(): void;
  land(): void;
}
// a class change the stand-in class lists of phone-drawer-fit.test.cts record for
// the page's mutation observers
interface PhoneDrawerFitRecord {
  type: string;
  attributeName: string;
  target: PhoneDrawerFitElement;
}
// a mutation observer the page sets up in phone-drawer-fit.test.cts, as the fixture
// keeps it: the page's callback, the element it watches and how
interface PhoneDrawerFitWatch {
  fn: (records: PhoneDrawerFitRecord[]) => void;
  target: PhoneDrawerFitElement;
  options: MutationObserverInit;
}
// what phone-drawer-fit.test.cts's fixture adds to its stand-in document: the page's
// lookups by id, by a section's data-view and by class
interface PhoneDrawerFitDocumentParts {
  getElementById: (id: string) => PhoneDrawerFitElement;
  querySelector: (selector: string) => PhoneDrawerFitElement | null;
  querySelectorAll: (selector: string) => PhoneDrawerFitElement[];
  [name: string]: unknown;
}
// the vm context phone-drawer-fit.test.cts runs the menu script in: the stand-ins
// whose callbacks the page hands in, and the rest as the fixture sets them
interface PhoneDrawerFitContext {
  CSS: { supports: (property: string, value: string) => boolean };
  matchMedia: (query: string) => { matches: boolean };
  requestAnimationFrame: (fn: (t: number) => void) => number;
  getComputedStyle: () => { getPropertyValue: (name: string) => string; opacity: string };
  [name: string]: any;
}
// what phone-drawer-fit.test.cts's fixture() hands a test: its parts, the page's own
// functions run on the fixture's clock, and the steps a test takes
interface PhoneDrawerFitFixture {
  nodes: Record<string, PhoneDrawerFitElement>;
  panes: Record<string, PhoneDrawerFitElement>;
  played: PhoneDrawerFitAnimation[];
  timeline: { currentTime: number };
  body: PhoneDrawerFitElement;
  run: (source: string) => any;
  point: (type: string, x: number, t: number) => void;
  tap: () => void;
  frame(ms?: number): void;
  land: () => void;
  playing: () => PhoneDrawerFitAnimation[];
  settle: () => Promise<void>;
  drop: () => number;
  paperUnder: () => number;
  show(name: string): void;
  rows(name: string, n: number): void;
  open(): Promise<void>;
  close(): Promise<void>;
}

// one answer of the fixture board or bridge as request() in phone-app-name.test.cts reads
// it: the status, the headers and the body as text
interface PhoneAppNameReply {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// the vm sandbox phone-app-name.test.cts runs the board page's naming rule in: the
// board's title after a reading, and a document that holds only the home screen tag
interface PhoneAppNameSandbox {
  state: { title: string };
  document: { querySelector(selector: string): { content: string | null } | null };
}

// an element of phone-drawer-glass.test.cts's fixture (node()): a pane, a ticket row,
// the drawer or the body, with the classes, styles and listeners the drawer code reads
interface PhoneDrawerGlassNode {
  dataset: Record<string, string>;
  clientTop: number;
  clientHeight: number;
  offsetHeight: number;
  rows: PhoneDrawerGlassNode[];
  style: { getPropertyValue(n: string): string; setProperty(n: string, v: string): void; removeProperty(n: string): void };
  classList: { contains(n: string): boolean; toggle(n: string, on?: boolean): void; add(n: string): void; remove(n: string): void };
  addEventListener(type: string, fn: PhoneDrawerGlassNodeListener): void;
  fire(type: string): void;
  closest(selector?: string): object | null;
  getAnimations(): unknown[];
  getBoundingClientRect(): { top: number; bottom: number };
  querySelectorAll(): PhoneDrawerGlassNode[];
  querySelector?(): PhoneDrawerGlassNode | undefined;
  scrollIntoView?(): void;
  pickScale?: number;
}
// a listener on one of phone-drawer-glass.test.cts's elements: fire() hands it the
// element as the event's target
type PhoneDrawerGlassNodeListener = (e: { target: PhoneDrawerGlassNode }) => void;
// a drawer pane of phone-drawer-glass.test.cts: an element whose scrollTop and
// scrollHeight the fixture defines over its rows
interface PhoneDrawerGlassPane extends PhoneDrawerGlassNode {
  scrollTop: number;
  scrollHeight: number;
}
// a change phone-drawer-glass.test.cts queues for the drawer code's MutationObserver
interface PhoneDrawerGlassMutation {
  type: string;
  target: PhoneDrawerGlassNode;
  oldValue?: string;
}
// a MutationObserver the drawer code made in phone-drawer-glass.test.cts's sandbox, as
// the fixture keeps it: the page's callback and what it observes
interface PhoneDrawerGlassObserver {
  fn: (changes: PhoneDrawerGlassMutation[]) => void;
  target: unknown;
  options: unknown;
}
// a ResizeObserver the drawer code made in phone-drawer-glass.test.cts's sandbox, kept
// the same way (resize() calls it with no entries)
interface PhoneDrawerGlassResizer {
  fn: () => void;
  target: unknown;
}
// the key event phone-drawer-glass.test.cts's key() hands the drawer's keydown listeners
interface PhoneDrawerGlassKey {
  key: string;
  code: string;
  isTrusted: boolean;
  keyCode: number;
  target: object;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  stopped?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
// a keydown listener of phone-drawer-glass.test.cts's document or window
type PhoneDrawerGlassKeyListener = (e: PhoneDrawerGlassKey) => void;
// the vm sandbox phone-drawer-glass.test.cts runs card-logic.js and m.html's drawer code
// in: the fakes that take their parameter types from here, and the page's own globals
// (any) that the run sets on it
interface PhoneDrawerGlassSandbox {
  getComputedStyle?: (p: PhoneDrawerGlassNode) => { paddingTop: string; getPropertyValue(name: string): string };
  queueMicrotask?: (fn: () => void) => void;
  localStorage?: { setItem(k: string, v: string): void };
  runMenu?: (panel: PhoneDrawerGlassNode, v: number) => void;
  phoneShortcutTyping?: (target: { typing?: boolean }) => boolean;
  ensureCard?: (id: string) => unknown;
  markSeen?: (id: string) => void;
  [name: string]: any;
}

// the reply box of phone-double-enter-drawer.test.cts's phone page: its words, the key
// handler the page adds to it, and refuse, which the stand-in doSend reads
interface PhoneDoubleEnterDrawerBox {
  value: string;
  refuse?: boolean;
  listeners: Record<string, (e: any) => void>;
  addEventListener(type: string, fn: (e: any) => void): void;
}
// the vm context of phone-double-enter-drawer.test.cts's phone page: the stand-ins the
// page calls with arguments of its own, and the rest as the test sets them
interface PhoneDoubleEnterDrawerContext {
  localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
  controlShiftEnter: (e: KeyboardEvent) => boolean;
  bareControlEnter: (e: KeyboardEvent) => boolean;
  imeKey: (e: KeyboardEvent) => boolean;
  ensureCard: (id: string) => any;
  navigationPool: (state: { boxes: object[] }) => object[];
  [name: string]: any;
}
// what phonePage() in phone-double-enter-drawer.test.cts hands a test: the vm context,
// the logs of what the page asked for and sent, the box, and the steps a test takes
interface PhoneDoubleEnterDrawerPage {
  ctx: import("node:vm").Context;
  calls: string[];
  sent: string[];
  ta: PhoneDoubleEnterDrawerBox;
  press: (init?: object) => boolean;
  type: (words: string) => void;
  land: () => unknown;
  refuse: () => unknown;
  view: () => any;
  settle: () => Promise<void>;
  done: () => unknown;
}

// a card's magic box as phone-box-close-reading.test.cts compares it: whether it is open
interface PhoneBoxCloseReadingMagic {
  open: boolean;
}
// the fixture board's /m/state answer as phone-box-close-reading.test.cts reads it: each
// card's id and magic box
interface PhoneBoxCloseReadingState {
  boxes: { id: string; magic: PhoneBoxCloseReadingMagic }[];
}
// the vm sandbox of phone-box-close-reading.test.cts: the page's calls the test answers
// with an argument (the fetch goes to the fixture board), and the rest of the page,
// stubbed out
interface PhoneBoxCloseReadingSandbox {
  holdFlags<T>(s: T): T;
  reportProblem(kind: string, e: unknown): never;
  fetch(url: string, opts?: RequestInit): Promise<Response>;
  [name: string]: unknown;
}
// what the page's reading code and phoneMagicClose hand back to
// phone-box-close-reading.test.cts from the vm (globalThis.probe)
interface PhoneBoxCloseReadingProbe {
  poll(): Promise<void>;
  phoneMagicClose(): void;
  PB: { id: string | null };
  settle(): Promise<void>;
  readonly lastState: { boxes: { id: string; magic?: PhoneBoxCloseReadingMagic }[] };
}
// what page() in phone-box-close-reading.test.cts hands each test: the switch that loses
// the cross's close, the page's kept magic box of a card, a reading, and the cross
interface PhoneBoxCloseReadingPage {
  state: { lose: boolean };
  magic(id: string): any;
  read(): Promise<void>;
  cross(id: string): Promise<void>;
}

// an element of phone-drawer-ease.test.cts's fixture (element()): a moving part of the
// menus, the document or the html element, with what the menu script reads and writes
interface PhoneDrawerEaseElement {
  id: string;
  dataset: Record<string, string>;
  offsetLeft: number;
  offsetWidth: number;
  animations: PhoneDrawerEaseAnimation[];
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, on?: boolean): boolean };
  style: { setProperty(name: string, value: string): void; getPropertyValue(name: string): string };
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, fn: PhoneDrawerEaseListener): void;
  fire(type: string, extra?: object): void;
  getBoundingClientRect(): { width: number; left: number; right: number; top: number; bottom: number };
  getAnimations(): PhoneDrawerEaseAnimation[];
  querySelector(selector: string): null;
  querySelectorAll(selector: string): unknown[];
  closest(selector: string): null;
  animate?: (keyframes: PhoneDrawerEaseKeyframe[], options: PhoneDrawerEaseAnimationOptions) => PhoneDrawerEaseAnimation;
}
// the body of phone-drawer-ease.test.cts's fixture: an element (Object.assign gives it
// element()'s members) with the page's height
interface PhoneDrawerEaseBody extends PhoneDrawerEaseElement {
  clientHeight: number;
}
// a listener on one of phone-drawer-ease.test.cts's elements: fire() hands it the event's
// type, its target and the touch or click fields it is given
type PhoneDrawerEaseListener = (e: { type: string; target: object; [field: string]: unknown }) => void;
// a keyframe the menu script hands element.animate() in phone-drawer-ease.test.cts: its
// offset and the value of each property it moves
type PhoneDrawerEaseKeyframe = { offset: number; [property: string]: string | number };
// the options the menu script hands element.animate() in phone-drawer-ease.test.cts
type PhoneDrawerEaseAnimationOptions = { id?: string; duration: number; easing: string; [option: string]: unknown };
// an animation as phone-drawer-ease.test.cts's animation() hands it back from
// element.animate(): what the menu script reads, and the test's land()
interface PhoneDrawerEaseAnimation {
  el: PhoneDrawerEaseElement;
  keyframes: PhoneDrawerEaseKeyframe[];
  options: PhoneDrawerEaseAnimationOptions;
  id: string | undefined;
  playState: string;
  currentTime: number;
  startTime: number | null;
  finished: Promise<unknown>;
  cancel(): void;
  land(): void;
}
// a style property write phone-drawer-ease.test.cts logs: the element's id, the
// property and its value
interface PhoneDrawerEaseWrite {
  id: string;
  name: string;
  value: string;
}
// what phone-drawer-ease.test.cts puts on its fake document besides element()'s members
interface PhoneDrawerEaseDocumentParts {
  body: PhoneDrawerEaseBody;
  documentElement: PhoneDrawerEaseElement;
  activeElement: null;
  getElementById: (id: string) => PhoneDrawerEaseElement;
  timeline: { currentTime: number };
}
// the vm sandbox phone-drawer-ease.test.cts runs m.html's menu script in: the fakes
// that take their parameter types from here, and the rest (any)
interface PhoneDrawerEaseSandbox {
  CSS: { supports(property: string, value: string): boolean };
  matchMedia: (query: string) => { matches: boolean };
  requestAnimationFrame: (fn: (now: number) => void) => void;
  getComputedStyle: () => { getPropertyValue(name: string): string; opacity: string };
  [name: string]: any;
}
// what phone-drawer-ease.test.cts's fixture() hands a test: the parts, the style writes,
// the animations played, and the browser's clock, frames and touches
interface PhoneDrawerEaseFixture {
  nodes: Record<string, PhoneDrawerEaseElement>;
  log: PhoneDrawerEaseWrite[];
  body: PhoneDrawerEaseBody;
  played: PhoneDrawerEaseAnimation[];
  timeline: { currentTime: number };
  run: (source: string) => any;
  tap: () => void;
  frame(ms?: number): void;
  land(): void;
  fire: (type: string, x: number, t: number, y?: number) => void;
  drag(x0: number, speed: number, ms: number, t0?: number): number;
}
// a run phone-drawer-ease.test.cts's played() reads off a part with a length and a
// curve: from its keyframes (animation) or from its transition
interface PhoneDrawerEaseTimedRun {
  timing: string;
  ms: number;
  from: number;
  to: number;
  at(t: number): number;
  animation?: PhoneDrawerEaseAnimation;
  untimed?: undefined;
}
// a part phone-drawer-ease.test.cts's played() finds with no run: it follows the finger,
// with no timing, length, curve or animation
interface PhoneDrawerEaseUntimedRun {
  untimed: true;
  from: number;
  to: number;
  timing?: undefined;
  ms?: undefined;
  at?: undefined;
  animation?: undefined;
}
// what phone-drawer-ease.test.cts's played() reads off a part
type PhoneDrawerEaseRun = PhoneDrawerEaseTimedRun | PhoneDrawerEaseUntimedRun;

// a stand-in element of phone-developer-mode.test.cts as element() builds it for the
// page's settings builder and save handler (h, the nodes by id, the settings groups)
interface PhoneDeveloperModeElement {
  tag: string;
  textContent: string;
  dataset: Record<string, string>;
  childNodes: PhoneDeveloperModeElement[];
  disabled: boolean;
  classList: { contains(name: string): boolean; add(name: string): void; toggle(name: string, on?: boolean): void };
  append(...nodes: PhoneDeveloperModeElement[]): void;
  appendChild(node: PhoneDeveloperModeElement): void;
  replaceChildren(...nodes: PhoneDeveloperModeElement[]): void;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  toggleAttribute(name: string, on?: boolean): void;
  remove(): void;
  focus(): void;
  addEventListener(name: string, fn: (e?: unknown) => unknown): void;
  click(): unknown;
  querySelectorAll?: () => PhoneDeveloperModeElement[];
}
// the history fixture's vm context as phone() in phone-developer-mode.test.cts sets it up:
// the document's body and elements by id, and the page's local storage; the rest of the
// page it sets or reads is the page's own
interface PhoneDeveloperModeContext {
  document: { body: PhoneDeveloperModeElement; activeElement: PhoneDeveloperModeElement; getElementById(id: string): PhoneDeveloperModeElement };
  localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  [name: string]: any;
}
// what phone() in phone-developer-mode.test.cts adds to the history fixture: the nodes by
// id, the stored switch, and the hands that run page code, move the clock, tap the
// version and press the shortcut
interface PhoneDeveloperModePhone {
  nodes: Record<string, PhoneDeveloperModeElement>;
  store: Map<any, any>;
  runPage(code: string): any;
  on(): boolean;
  at(ms: number): void;
  tap(gap?: number): void;
  taps(n?: number, gap?: number): void;
  key(): { prevented: boolean; preventDefault(): void };
  sectionShown(): boolean;
}
// one event of a saved history in phone-developer-mode.test.cts: its name, and the
// free-form detail the page noted with it (box, part and the like)
interface PhoneDeveloperModeHistoryEvent {
  event: string;
  [detail: string]: any;
}
// one report of a batch card-report.js sent, as phone-developer-mode.test.cts reads it: its
// kind, and on an incident (a saved history) its reason, when it was marked and its events
interface PhoneDeveloperModeReport {
  kind: string;
  reason?: string;
  marked?: number;
  events?: PhoneDeveloperModeHistoryEvent[];
}
// a batch card-report.js posted or beaconed, as phone-developer-mode.test.cts reads it
interface PhoneDeveloperModeBatch {
  page: string;
  reports: PhoneDeveloperModeReport[];
}
// the stand-in reply scroller of phone-developer-mode.test.cts the page's gesture samples
// measure
interface PhoneDeveloperModeScroller {
  readonly scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  isConnected: boolean;
  querySelector(selector?: string): object;
  closest(selector: string): PhoneDeveloperModeScroller | null;
}

// a phone page of phone-attachments-browser.test.cts (puppeteer's page, from openCard):
// the errors it threw, every request it made, and the promise its uploads wait on
// while one is set. its pageerror handler takes what the page threw as any, as a value
// the page hands back (puppeteer types it Error | unknown), since the test reads its
// message
type PhoneAttachmentsBrowserPage = { on(type: "pageerror", handler: (error: any) => void): PhoneAttachmentsBrowserPage } & import("puppeteer-core").Page & {
  errors: string[];
  requests: string[];
  hold: Promise<void> | null;
};
// a file in the tray as phone-attachments-browser.test.cts reads it once the tray has
// settled (settled): its name, state, upload address and how many tries it took
interface PhoneAttachmentsBrowserItem {
  name: string;
  state: string;
  url: string;
  tries: number;
}
// a square in the tray as phone-attachments-browser.test.cts reads its dress (squares):
// the ring's opacity, the red mark's display and whether a tap retries it
interface PhoneAttachmentsBrowserSquare {
  name: string;
  state: string;
  ring: string;
  mark: string;
  tappable: boolean;
}
// a card's thread as phone-attachments-browser.test.cts reads it from the board's
// /thread: each message's kind and text
interface PhoneAttachmentsBrowserThread {
  messages: { kind: string; text: string }[];
}
// the http server phone-bridge-browser.test.cts opens to find a free port (freePort):
// it listens on a tcp port, so its address is that port's
type PhoneBridgeBrowserServer = { address(): import("node:net").AddressInfo } & import("node:http").Server;
// a request phone-bridge-browser.test.cts saw the phone page make (page.seen): its
// path, query, method and when
interface PhoneBridgeBrowserSeen {
  path: string;
  search: string;
  method: string;
  at: number;
}
// an answer phone-bridge-browser.test.cts saw come back to the phone page
// (page.answers), with its json body when it had one
interface PhoneBridgeBrowserAnswer {
  path: string;
  search: string;
  status: number;
  at: number;
  body?: any;
}
// what phone-bridge-browser.test.cts's network does with a request: let it through,
// abort it, deliver it and lose the answer, hold it for ms, or answer a bare status
type PhoneBridgeBrowserAct = { act: "continue" | "abort" | "lose" } | { act: "hold"; ms: number } | { act: "status"; status: number };
// a phone page's rule in phone-bridge-browser.test.cts (page.rule): asked about every
// request, and null lets it through
type PhoneBridgeBrowserRule = (request: PhoneBridgeBrowserSeen) => PhoneBridgeBrowserAct | null;
// a phone page of phone-bridge-browser.test.cts (puppeteer's page, from openPhone):
// every request and answer it saw, and the rule its network follows. its pageerror
// handler takes what the page threw as any, as a value the page hands back (puppeteer
// types it Error | unknown), since the test reads its message
type PhoneBridgeBrowserPage = { on(type: "pageerror", handler: (error: any) => void): PhoneBridgeBrowserPage } & import("puppeteer-core").Page & {
  seen: PhoneBridgeBrowserSeen[];
  answers: PhoneBridgeBrowserAnswer[];
  rule: PhoneBridgeBrowserRule;
};
// an operation kept on the phone, as phone-bridge-browser.test.cts seeds the phone's
// store with it (fiftyKept, and the records an earlier page left)
interface PhoneBridgeBrowserOp {
  id: string;
  kind: string;
  box: string;
  text: string;
  ts: number;
  tries: number;
  waiting: boolean;
  asked?: number;
  state: string;
  why?: string;
  by?: string;
}
// the board's /state as phone-bridge-browser.test.cts reads it: its cards, each with
// the texts waiting on it
interface PhoneBridgeBrowserState {
  boxes: { id: string; title: string; pendingTexts: string[] }[];
}
// the red mark on a failed send's row as phone-bridge-browser.test.cts measures it
// (markLook): the arrow's and the cross's sizes, the arrow's colour, its gap to the
// row's right edge, whether it is centred, and whether it draws its glyph
interface PhoneBridgeBrowserMarkLook {
  arrow: number[];
  cross: number[];
  colour: string;
  gap: number;
  centred: boolean;
  arrowGlyph: boolean;
}

// a class list of the stand-in elements in phone-answer-pan.test.cts, with its set of names
interface PhoneAnswerPanClassList {
  set: Set<string>;
  add(...c: string[]): void;
  remove(...c: string[]): void;
  contains(c: string): boolean;
  toggle(c: string, on?: boolean): void;
}
// a card's box in phone-answer-pan.test.cts: its class list, and the style properties the
// card swipe sets on it
interface PhoneAnswerPanBox {
  id: string;
  classList: PhoneAnswerPanClassList;
  style: { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  props: Record<string, string>;
}
// a touch event of phone-answer-pan.test.cts as the drawer pull, the recorder and the card
// swipe see it; a touch that starts or moves counts the page's tries to cancel it
interface PhoneAnswerPanTouch {
  touches: { clientX: number; clientY: number }[];
  target: { closest(selector: string): object | null };
  cancelable?: boolean;
  timeStamp?: number;
  prevented?: number;
  preventDefault?(): void;
}
// a listener the page adds in phone-answer-pan.test.cts: where (document, #cards or
// window), its event type, its function and its options (true, or { passive })
interface PhoneAnswerPanListener {
  where: string;
  type: string;
  fn: (e: PhoneAnswerPanTouch) => void;
  options?: any;
}
// the addEventListener of the document, #cards and the window in phone-answer-pan.test.cts
type PhoneAnswerPanAdd = (type: string, fn: (e: PhoneAnswerPanTouch) => void, options?: any) => void;
// a side panel of phone-answer-pan.test.cts (the tickets on the left, the settings on the
// right); the tickets panel is given an empty pane list and a listener that does nothing
interface PhoneAnswerPanPanel {
  dataset: { side: string };
  querySelectorAll?: () => unknown[];
  addEventListener?: (...args: any[]) => void;
}
// the stand-in document of phone-answer-pan.test.cts
interface PhoneAnswerPanDocument {
  addEventListener: PhoneAnswerPanAdd;
  body: { classList: PhoneAnswerPanClassList };
  activeElement: object;
  getElementById(id: string): object | null;
  querySelectorAll(selector: string): PhoneAnswerPanBox[];
}
// the vm sandbox phone-answer-pan.test.cts runs the drawer pull, the recorder and the card
// swipe in: the page's calls the test answers with an argument, and the rest of the page
// they read
interface PhoneAnswerPanSandbox {
  ensureCard(id: string): { box: PhoneAnswerPanBox } | null;
  setTimeout(fn: () => void, ms: number): number;
  menuSign(p: PhoneAnswerPanPanel): number;
  paintMenu(p: PhoneAnswerPanPanel, at: number): void;
  runMenu(p: PhoneAnswerPanPanel, v: number): void;
  cardStepTarget(dir: number): { id: string };
  select(id: string): void;
  browse(id: string): void;
  wearEditor(id: string): void;
  openAtHead(el: { box: PhoneAnswerPanBox }): void;
  [name: string]: unknown;
}
// what world() in phone-answer-pan.test.cts hands each test: the listeners, the page's
// calls, the timers, the body, the boxes and every event fired, and the hands that move
// a finger
interface PhoneAnswerPanWorld {
  listeners: PhoneAnswerPanListener[];
  calls: unknown[][];
  timers: Array<() => void>;
  body: { classList: PhoneAnswerPanClassList };
  boxes: Record<string, PhoneAnswerPanBox>;
  events: PhoneAnswerPanTouch[];
  down(x: number, y: number): void;
  move(x: number, y: number): void;
  up(): void;
  flush(): void;
  prevented(): number;
}

// a section of the phone's card list as compareWithFreshDraw in
// phone-card-list-rows.test.cts reads it, on the page and drawn afresh: a div whose
// children are its rows (or its empty note), html elements all
interface PhoneCardListRowsPane extends HTMLDivElement {
  readonly children: HTMLCollectionOf<HTMLElement>;
}
// the server freePort() in phone-card-list-rows.test.cts opens to find a free port: it
// listens on a tcp port, so its address is that port's
type PhoneCardListRowsServer = Omit<import("node:http").Server, "address"> & { address(): import("node:net").AddressInfo };

// a drawer of phone-drawer-flick.test.cts (tickets or settings): the side it comes in from
interface PhoneDrawerFlickMenu {
  dataset: { side: string };
}
// a listener the drawer code adds in phone-drawer-flick.test.cts: fire() and click() hand
// it the event's type, its clock and the touch, mouse or click fields
type PhoneDrawerFlickListener = (e: { type: string; timeStamp: number; [field: string]: unknown }) => void;
// the vm sandbox phone-drawer-flick.test.cts runs the drawer listeners in: menuSign, whose
// bare arrow takes its parameter type from here, and the rest (any)
interface PhoneDrawerFlickSandbox {
  menuSign: (p: PhoneDrawerFlickMenu) => number;
  [name: string]: any;
}

// node's http server, named so an interface can extend it (phone-caret-end.test.cts)
type PhoneCaretEndHttpServer = import("node:http").Server;
// the loopback server freePort() in phone-caret-end.test.cts binds to a tcp port before it
// reads its address: bound to a port, its address is the port's, never a pipe's name
interface PhoneCaretEndBoundServer extends PhoneCaretEndHttpServer {
  address(): import("node:net").AddressInfo;
}
// a style change the phone-caret-end.test.cts page callbacks watch for under a card's bar:
// its target is an element, whose transform they read
interface PhoneCaretEndStyleRecord extends MutationRecord {
  readonly target: HTMLElement;
}
// one caret move the phone-caret-end.test.cts page callback records from the box's
// setSelectionRange (window.__moves): where to, and whether it came after the hold ended
interface PhoneCaretEndMove {
  from: number | null;
  to: number | null;
  back: boolean;
}
// one transform the phone-caret-end.test.cts page callback saw set on the empty box's
// field (window.__transforms): when, and what
interface PhoneCaretEndTransform {
  t: number;
  value: string;
}
// one focus call the phone-caret-end.test.cts page callback records (window.__focusCalls):
// the card's box it was in, and whether it asked not to scroll
interface PhoneCaretEndFocusCall {
  box: string | null;
  preventScroll: boolean;
}
// one change of the classes of a card's bar the phone-caret-end.test.cts page callback
// records (window.__hold): when, and the classes besides bottombar
interface PhoneCaretEndHold {
  t: number;
  classes: string[];
}
// what phone-caret-end.test.cts reads back after a step: the timed focus calls and the
// bar's class changes
interface PhoneCaretEndFocusWatch {
  calls: (PhoneCaretEndFocusCall & { t: number })[];
  hold: PhoneCaretEndHold[];
}

// the phone page phone-browse-and-read.test.cts opens in a browsing context of its own
// (openPhone): the page, its devtools session, the page errors seen, and the context's
// close
interface PhoneBrowseAndReadPhone {
  page: import("puppeteer-core").Page;
  cdp: import("puppeteer-core").CDPSession;
  problems: string[];
  close: () => Promise<void>;
}
// what look() in phone-browse-and-read.test.cts reads off the phone page: the card on
// screen and the one selected, whether it is browsed or lowered, the shadow its pane
// wears, whether the reply box has the caret, and the cards read
interface PhoneBrowseAndReadLook {
  shown: string | null;
  selected: string | null;
  browsing: boolean;
  bodyBrowsing: boolean;
  lowered: boolean;
  shadow: string;
  typing: boolean;
  read: string[];
}
// a phone page of phone-caret-end.test.cts, watched for the page's uncaught errors: puppeteer
// types what a page throws unknown, and the test reads it as the error the phone page
// threw (error.message), any as a value the page hands back
type PhoneCaretEndPage = { on(type: "pageerror", handler: (error: any) => void): PhoneCaretEndPage } & import("puppeteer-core").Page;

// the phone page of phone-card-list-rows.test.cts's openPhone: puppeteer's page, whose
// pageerror listener the test reads for the error's message. puppeteer types what a
// page throws as unknown (a page may throw what is not an Error), so the listener is
// typed first, any, as the page hands it in
type PhoneCardListRowsPage = { on(type: "pageerror", handler: (error: any) => void): import("puppeteer-core").Page } & import("puppeteer-core").Page;
// the phone page of phone-browse-and-read.test.cts's openPhone, typed as
// PhoneCardListRowsPage is and for the same reason: its pageerror listener reads the
// message of what the page throws
type PhoneBrowseAndReadPage = { on(type: "pageerror", handler: (error: any) => void): import("puppeteer-core").Page } & import("puppeteer-core").Page;
// the fixture board's /state answer as seenOf() in phone-browse-and-read.test.cts reads it:
// each card's id and how many times it was read
interface PhoneBrowseAndReadState {
  boxes: { id: string; seen?: number }[];
}
