// types for the board's tests of batch p2, global, types only

// the object a phone test hands vm.createContext (or runInNewContext) as the globals
// m.html's code runs against: plain values, objects made the same way (a stand-in
// document, window or storage), and stand-ins for the page's functions and the
// browser's, which the page's code calls with arguments of its own
type PhonePageVmSandbox = { [name: string]: PhonePageVmValue };
// a value in such a sandbox: anything, where an object may be made the same way, and a
// function is a stand-in called with the page's own arguments that answers with a
// value of the same kind
type PhonePageVmValue = ((...args: any[]) => PhonePageVmValue) | PhonePageVmSandbox | NonNullable<unknown> | null | undefined | void;

// ---- phone-drawer-taps.test.cts ----

// an element the PWA's ticket row code builds with the sandbox's h() in
// phone-drawer-taps.test.cts: its tag, class and words, its children, its data, and
// the one listener of each type the row adds
interface PhoneDrawerTapsElement {
  tagName: string;
  className: string;
  textContent: string | undefined;
  children: PhoneDrawerTapsElement[];
  dataset: Record<string, string>;
  listeners: Record<string, (e: any) => unknown>;
  appendChild(el: PhoneDrawerTapsElement): void;
  addEventListener(type: string, fn: (e: any) => unknown): void;
}
// what fixture() in phone-drawer-taps.test.cts hands each test: the stand-ins' calls,
// the vm context, the two ticket rows phoneRow made (by card id), and the hands that
// move the clock, tap a row and reopen the drawer
interface PhoneDrawerTapsFixture {
  calls: unknown[][];
  context: import("node:vm").Context;
  rows: Record<string, { row: PhoneDrawerTapsElement; marks: number }>;
  tick(ms: number): void;
  opened(): boolean;
  tap(id: string, extra?: { fold?: boolean }): unknown;
  reopen(): void;
}

// ---- phone-enter-send.test.cts ----

// the options phone-enter-send.test.cts opens the phone's card page with
// (compose-cdp-fixture.cts's open): the stand-in viewport its keyboard is played on,
// and the formatting setting, left out for the page's own default
interface PhoneEnterSendOptions {
  fakeViewport: boolean;
  setting?: string;
}
// the surface phone-enter-send.test.cts opens a card on (phoneCard): the phone's
// viewport, the card's address on the phone page, how the card is picked there, and
// the page's options
interface PhoneEnterSendSurface {
  viewport: import("../compose-cdp-fixture.cts").Api["PHONE"];
  route(id: string): string;
  pick: import("../compose-cdp-fixture.cts").Api["pickPhoneCard"];
  opts: PhoneEnterSendOptions;
}

// ---- phone-files-gzip.test.cts ----

// the board's answer to one request of phone-files-gzip.test.cts (request): its
// status, its headers, and its body's bytes exactly as they came
interface PhoneFilesGzipAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  bytes: Buffer;
}

// ---- phone-home-key.test.cts ----

// the stand-in for the Home row's house button in phone-home-key.test.cts: the click
// listeners the page's handler adds, and a press that runs them
interface PhoneHomeKeyHouse {
  listeners: (() => void)[];
  addEventListener(type: string, fn: () => void): void;
  click(): void;
}
// the vm context phone-home-key.test.cts runs the page's key code in: the sandbox's
// globals, and the Home page's stand-in the test sets on it after card-logic.js has run
interface PhoneHomeKeyContext {
  [name: string]: any;
  setHome?: (on: boolean) => void;
}
// what a key press's target answers in phone-home-key.test.cts: a typing box when the
// selector names a textarea, or nothing
interface PhoneHomeKeyTarget {
  closest(selector: string): object | null;
}
// the keydown event phone-home-key.test.cts hands the page's key listeners (key):
// Command + 0 unless the test's extra says otherwise, and what the listeners did with it
interface PhoneHomeKeyEvent {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: PhoneHomeKeyTarget;
  defaultPrevented: boolean;
  repeat: boolean;
  isComposing: boolean;
  stopped?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

// ---- phone-drawer-state-keys.test.cts ----

// a stand-in node of phone-drawer-state-keys.test.cts (node): its parent, its data,
// whether it is the card's editor (cm) or a typing field, its attributes, and the
// walks up the tree the page's typing check makes
interface PhoneDrawerStateKeysNode {
  parent: PhoneDrawerStateKeysNode | null;
  style: Record<string, string>;
  dataset: Record<string, string>;
  cm?: boolean;
  field?: boolean;
  attrs?: Record<string, string>;
  getAttribute(k: string): string | null;
  contains(other: PhoneDrawerStateKeysNode | null): boolean;
  closest(selector: string): PhoneDrawerStateKeysNode | null;
}
// the keydown event phone-drawer-state-keys.test.cts hands the page's listeners
// (press): the key, Control + Shift unless the test says otherwise, its target, and
// what the listeners did with it
interface PhoneDrawerStateKeysEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  stopped: boolean;
  target: PhoneDrawerStateKeysNode;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

// ---- phone-drawer-section-keys.test.cts ----

// a stand-in node of phone-drawer-section-keys.test.cts (node): its parent, its data,
// its classes and attributes, its listeners, whether it is the card's editor (cm) or a
// typing field, and the walks up the tree the page's typing check makes
interface PhoneDrawerSectionKeysNode {
  parent: PhoneDrawerSectionKeysNode | null;
  style: Record<string, string>;
  dataset: Record<string, string>;
  inert: boolean;
  children: unknown[];
  cm?: boolean;
  field?: boolean;
  tabIndex?: number;
  classList: { contains(c: string): boolean; add(...cs: string[]): void; remove(...cs: string[]): void; toggle(c: string, on?: boolean): void };
  getAttribute(k: string): string | null | undefined;
  setAttribute(k: string, v: unknown): void;
  removeAttribute(k: string): void;
  addEventListener(k: string, fn: (e: { target: PhoneDrawerSectionKeysNode }) => void): void;
  fire(k: string): void;
  getBoundingClientRect(): { width: number };
  contains(other: PhoneDrawerSectionKeysNode | null): boolean;
  closest(selector: string): PhoneDrawerSectionKeysNode | null;
}
// a key as phone-drawer-section-keys.test.cts presses it: its physical key and what
// it types
interface PhoneDrawerSectionKeysKey {
  code: string;
  key: string;
}
// the keydown event phone-drawer-section-keys.test.cts hands the page's listeners
// (press): the key, Control + Shift unless the test says otherwise, its target, and
// what the listeners did with it
interface PhoneDrawerSectionKeysEvent extends PhoneDrawerSectionKeysKey {
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  stopped: boolean;
  target: PhoneDrawerSectionKeysNode;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
// the phone phone-drawer-section-keys.test.cts builds for each test (phone): the vm
// context, the drawer's nodes by id, the stored choices, the timers, the stand-ins'
// calls, the cards a walk browsed, the press targets, the drawer's state, the two
// keys, and the hands that press a key, tap a name and read the drawer
interface PhoneDrawerSectionKeysPhone {
  ctx: import("node:vm").Context;
  nodes: Record<string, PhoneDrawerSectionKeysNode>;
  store: Map<string, string>;
  timers: Map<number, () => void>;
  calls: string[];
  browsed: string[];
  targets: Record<string, PhoneDrawerSectionKeysNode>;
  state: { drawer: boolean; menu: string | null };
  quote: PhoneDrawerSectionKeysKey;
  semicolon: PhoneDrawerSectionKeysKey;
  press(key: PhoneDrawerSectionKeysKey, over?: Partial<PhoneDrawerSectionKeysEvent>, target?: PhoneDrawerSectionKeysNode): PhoneDrawerSectionKeysEvent;
  tap(name: string): void;
  snapshot(): any;
  view(): string;
}

// ---- phone-drawer-smooth.test.cts ----

// the options the menu script plays a part's run with (playList's el.animate), as
// phone-drawer-smooth.test.cts reads them
interface PhoneDrawerSmoothRunOptions {
  duration: number;
  easing: string;
  fill: string;
  id: string;
}
// an animation a stand-in part of phone-drawer-smooth.test.cts hands back from
// animate(), as far as the menu script reads one: the part, the keyframes the script
// asked for (its own objects, typed any), the options, its state and clock, and the
// hands that cancel or land it
interface PhoneDrawerSmoothAnimation {
  el: PhoneDrawerSmoothElement;
  keyframes: Record<string, any>[];
  options: PhoneDrawerSmoothRunOptions;
  id: string;
  playState: string;
  currentTime: number;
  startTime: number | null;
  finished: Promise<unknown>;
  cancel(): void;
  land(): void;
}
// a stand-in part of phone-drawer-smooth.test.cts (element): the drawer's parts, the
// body and the document, with the classes, custom properties, listeners and runs the
// menu script uses; the body also has a height
interface PhoneDrawerSmoothElement {
  id: string;
  dataset: Record<string, string>;
  offsetLeft: number;
  offsetWidth: number;
  clientHeight?: number;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, on?: boolean): boolean };
  style: { setProperty(name: string, value: string): void; getPropertyValue(name: string): string };
  setAttribute(): void;
  addEventListener(type: string, fn: (e: object) => void): void;
  fire(type: string, extra?: object): void;
  getBoundingClientRect(): { width: number; left: number; right: number; top: number; bottom: number };
  getAnimations(): PhoneDrawerSmoothAnimation[];
  querySelector(): null;
  querySelectorAll(): object[];
  closest(): null;
  animate(keyframes: Record<string, any>[], options: PhoneDrawerSmoothRunOptions): PhoneDrawerSmoothAnimation;
}
// what fixture() in phone-drawer-smooth.test.cts hands each test: the parts by id, the
// custom properties the script set, the body, the runs it played, the document's
// timeline, and the hands that touch, tap, run page code, step frames and land runs
interface PhoneDrawerSmoothFixture {
  nodes: Record<string, PhoneDrawerSmoothElement>;
  log: { id: string; name: string; value: string }[];
  body: PhoneDrawerSmoothElement;
  played: PhoneDrawerSmoothAnimation[];
  timeline: { currentTime: number };
  fire(type: string, x: number, t: number): void;
  run(source: string): any;
  tap(): void;
  frame(ms?: number): void;
  wait(ms: number): void;
  curve(id: string): string;
  land(): void;
  playing(): PhoneDrawerSmoothAnimation[];
  drag(x0: number, speed: number, ms: number, t0?: number): void;
}

// ---- phone-drawer-pick-still.test.cts ----

// a run a stand-in part of phone-drawer-pick-still.test.cts plays: a slide of one of
// the stylesheet's transitions (its property and its end), or, with keyframes, the run
// animate() hands back (its keyframes, state and clock, and the hands that cancel or
// land it)
interface PhoneDrawerPickStillRun {
  transitionProperty?: string;
  keyframes?: object[];
  id?: string;
  playState?: string;
  currentTime?: number;
  startTime?: number | null;
  finished: Promise<unknown>;
  done?: (value?: unknown) => void;
  cancel?(): void;
  land?(): void;
}
// a stand-in node of phone-drawer-pick-still.test.cts (element): a ticket, the list's
// section, the drawer's parts, the body or the document, with the classes, custom
// properties, listeners and runs the menu and pick code use; what the test sets on one
// later (whether it is in the list or a ticket row, heights, the scroll, the document's
// own parts) is any
interface PhoneDrawerPickStillElement {
  [name: string]: any;
  id: string;
  dataset: Record<string, string>;
  animations: PhoneDrawerPickStillRun[];
  classList: { contains(name: string): boolean; toggle(name: string, on?: boolean): boolean; add(...names: string[]): void; remove(...names: string[]): void };
  style: { getPropertyValue(name: string): string; setProperty(name: string, value: string): void };
  setAttribute(): void;
  addEventListener(type: string, fn: (e: object) => void): void;
  fire(type: string, extra?: object): void;
  getAnimations(): PhoneDrawerPickStillRun[];
  getBoundingClientRect(): { top: number; bottom: number };
  querySelector(selector?: string): PhoneDrawerPickStillElement | null;
  querySelectorAll(selector?: string): PhoneDrawerPickStillElement[];
  closest(selector?: string): PhoneDrawerPickStillElement | null;
  animate?: (keyframes: object[], options: { id: string }) => PhoneDrawerPickStillRun;
}
// the sandbox's stand-in MutationObserver in phone-drawer-pick-still.test.cts, as its
// one-line class keeps the pick's callback on itself (fn)
interface PhoneDrawerPickStillObserver {
  fn: (batch: PhoneDrawerPickStillMutation[]) => void;
}
// a mutation record phone-drawer-pick-still.test.cts hands the pick's observer: a
// class change on a part in the list, with the classes it had
interface PhoneDrawerPickStillMutation {
  type: string;
  target: PhoneDrawerPickStillElement;
  oldValue: string;
}
// a ticket's class change phone-drawer-pick-still.test.cts records: the ticket, the
// class, whether it went on, and whether the drawer was moving then
interface PhoneDrawerPickStillChange {
  id: string;
  name: string;
  on: boolean;
  sliding: boolean;
}
// what fixture() in phone-drawer-pick-still.test.cts hands each test: the tickets, the
// section, the list and the body, the recorded changes, the vm context, and the hands
// that run page code, read the pick, press a key, scroll, tap, touch, drag and land
interface PhoneDrawerPickStillFixture {
  rows: PhoneDrawerPickStillElement[];
  pane: PhoneDrawerPickStillElement;
  tickets: PhoneDrawerPickStillElement;
  body: PhoneDrawerPickStillElement;
  changes: PhoneDrawerPickStillChange[];
  context: import("node:vm").Context;
  run(source: string): any;
  sliding(): boolean;
  picks(): string[];
  movedWhileSliding(): PhoneDrawerPickStillChange[];
  key(): void;
  scroll(top: number): void;
  tap(): void;
  touch(type: string, x: number, t: number): void;
  drag(x0: number, speed: number, ms: number, t0?: number): void;
  land(): Promise<void>;
}

// ---- phone-home-drawer.test.cts ----

// an event a stand-in node of phone-home-drawer.test.cts fires (fire): its target,
// what the listeners did with it, and the test's own fields (touches, keys), any
interface PhoneHomeDrawerEvent {
  [name: string]: any;
  target: PhoneHomeDrawerElement;
  defaultPrevented?: boolean;
  stopped?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
// a stand-in node of phone-home-drawer.test.cts (element): the drawer's parts, the
// window and the document, with the classes, custom properties, attributes and
// listeners the menu and Home code use; the document's own parts the test sets later
// (body, documentElement, activeElement) are any
interface PhoneHomeDrawerElement {
  [name: string]: any;
  id: string;
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  offsetLeft: number;
  offsetWidth: number;
  clientHeight: number;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean; toggle(name: string, on?: boolean): boolean };
  style: { transition?: string; setProperty(name: string, value: string): unknown; getPropertyValue(name: string): string };
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, fn: (e: PhoneHomeDrawerEvent) => void): void;
  fire(type: string, extra?: object): PhoneHomeDrawerEvent;
  getBoundingClientRect(): { width: number };
  getAnimations(): object[];
  querySelector(): PhoneHomeDrawerElement | null;
  querySelectorAll(): object[];
  closest(): null;
  getElementById?: (id: string) => PhoneHomeDrawerElement;
}

// ---- phone-home.test.cts ----

// the class list a stand-in element of phone-home.test.cts hands out (El's classList),
// kept in its className
interface PhoneHomeClassList {
  add(...n: string[]): void;
  remove(...n: string[]): void;
  contains(n: string): boolean;
  toggle(n: string, on?: unknown): boolean;
}
// the stand-in document phone-home.test.cts runs the page's home block against
// (phoneHome), E being the test's stand-in element class (El): its listeners by type,
// whether it is hidden, its body and head, and the parts the block uses
interface PhoneHomeDocument<E> {
  listeners: Record<string, (() => void)[]>;
  hidden: boolean;
  createElement: (tag: string) => E;
  body: E;
  head: E;
  addEventListener: (type: string, fn: () => void) => void;
  getElementById: (id: string) => E | null;
}
// what phoneHome() in phone-home.test.cts hands each test, E being the test's stand-in
// element class (El): the vm context, the document and its elements by id, the stored
// keys, what the page fetched, drew, blurred and unselected, its idle and timed calls,
// whether the board's files can be had, and a read of a name in the page
interface PhoneHomeVm<E> {
  ctx: import("node:vm").Context;
  doc: PhoneHomeDocument<E>;
  byId: Record<string, E>;
  store: Map<string, string>;
  fetched: string[];
  tabs: unknown[];
  blurred: boolean[];
  unselected: boolean[];
  idle: (() => unknown)[];
  timers: Map<number, { fn: () => void; ms: number }>;
  net: { serve: boolean };
  is(name: string): any;
}
// the board phone-home.test.cts starts for its bridge tests (before): its folder, its two
// ports, the server process, and the session cookie its sign-in was given
interface PhoneHomeServer {
  outer: string;
  port: number;
  bridge: number;
  child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
  cookie?: string;
}
// a part of the board's token chart as phone-home.test.cts's page callbacks read it (a
// .tk-layer or the .tk-stage): an element home-widgets.js has hung its model on
// (tkModel, the widget's own, any)
interface PhoneHomeTokenChartPart extends HTMLElement {
  tkModel: any;
}

// ---- the phone browser tests (phone-drawer-keyboard, phone-drawer-keys-browser and
// phone-incident-browser .test.cts) ----

// node's http server, named so an interface can extend it (the tests' port search)
type PhoneBrowserTestHttpServer = import("node:http").Server;
// the server a phone browser test binds to a tcp port before it reads its address
// (fixture's probe): bound to a port, its address is the port's, never a pipe's name
interface PhoneBrowserTestBoundServer extends PhoneBrowserTestHttpServer {
  address(): import("node:net").AddressInfo;
}
// a target puppeteer reports created or waited for, as a phone browser test finds the
// page target it made (backgroundPage, fixture): puppeteer's target, with the id
// puppeteer keeps on it privately (_targetId), which its types do not name
type PhoneBrowserTestTarget = import("puppeteer-core").Target & { _targetId?: string };

// ---- phone-drawer-keys-browser.test.cts ----

// what read() in phone-drawer-keys-browser.test.cts takes from the phone page: whether
// each drawer is out, the card on screen and whether the list is browsing, the lifted
// and seen tickets' ids, the focused element's tag, and the page's scale
interface PhoneDrawerKeysRead {
  drawer: boolean;
  settings: boolean;
  selected: string | null;
  browsing: boolean;
  menuOut: boolean;
  on: (string | undefined)[];
  seen: (string | undefined)[];
  focus: string | null;
  scale: string;
}
// the page functions phone-drawer-keys-browser.test.cts stands in for on the phone page's
// window (spy) to see which keys still reach the card behind a drawer
type PhoneDrawerKeysSpied = "stepCard" | "histStep" | "createCard" | "phoneAdvance" | "pickRandomCard" | "responseScrollKey" | "phoneSectionMove" | "unfoldSelected" | "unselectShown" | "setTab";

// ---- phone-incident-browser.test.cts and phone-incident-history.test.cts ----

// an event of the phone's diagnostic history as the incident tests read it from a saved
// report: its fields as card-report.js wrote them (the event, its step, part, branch,
// timings and the like), any
type PhoneIncidentEvent = Record<string, any>;
// a report of the phone's client log as the incident tests read it (a line of the
// board's log, a report card-report.js posted or beaconed): its kind, why it was saved,
// its schema and its events, the rest as it was written (phone-incident-browser's
// server lines are read for their op alone)
interface PhoneIncidentReport {
  kind: string;
  reason: string;
  v: number;
  events: PhoneIncidentEvent[];
  [field: string]: any;
}
// a batch card-report.js posted or beaconed to /clientlog, as the incident tests keep
// it: its reports, the rest as it was written
interface PhoneIncidentBatch {
  reports: PhoneIncidentReport[];
  [field: string]: any;
}

// ---- phone-incident-browser.test.cts ----

// what fixture() in phone-incident-browser.test.cts hands each test: the phone page, the
// board's address, the batches the page posted, its errors, and the hands that read the
// board's log, give the agent key's header, and set how /clientlog answers and how late
// /m/state comes
interface PhoneIncidentBrowserFixture {
  page: BrowserFixturePage;
  origin: string;
  requests: PhoneIncidentBatch[];
  errors: string[];
  readLog(prefix?: string): Promise<PhoneIncidentReport[]>;
  keyed(): Record<string, string>;
  telemetry(value: string): void;
  stateLatency(value: number): void;
}
// the browser phone-incident-browser.test.cts makes its pages in: puppeteer's browser,
// whose wait for the page target it made reads the target's private id
// (PhoneBrowserTestTarget)
interface PhoneIncidentBrowserTargetWait {
  waitForTarget(predicate: (target: PhoneBrowserTestTarget) => boolean, options?: import("puppeteer-core").WaitForTargetOptions): Promise<import("puppeteer-core").Target>;
}
// puppeteer's browser with that wait, as phone-incident-browser.test.cts holds it (browser)
type PhoneIncidentBrowserBrowser = PhoneIncidentBrowserTargetWait & import("puppeteer-core").Browser;

// ---- phone-incident-history.test.cts ----

// the stand-in response scroller phone-incident-history.test.cts runs the page's
// gesture block against (responseScroller): its scroll numbers, set by hand, whether
// it is on the card on screen and still in the page, its reply, and the parts of an
// element the block reads
interface PhoneIncidentHistoryScroller {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  isConnected: boolean;
  selected: boolean;
  reply: object;
  matches(selector: string): boolean;
  closest(selector: string): object | null;
  querySelector(selector: string): object | null;
  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number };
}
// a layer over the phone page in phone-incident-history.test.cts (layerTarget): it
// answers the one selector that names it, and the drawers' selector with its side
interface PhoneIncidentHistoryLayer {
  closest(asked: string): object | null;
}
// a stand-in MutationObserver phone-incident-history.test.cts hands the gesture block:
// the block's callback, and what it watches
interface PhoneIncidentHistoryObserver {
  fn: (records: object[]) => void;
  target: object | null;
}
