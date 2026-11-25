// types for the board's tests of batch p5, global, types only

// a rule of the phone page's sheets in phone-ticket-redraw.test.cts: its selectors and
// its declarations by property
interface PhoneTicketRedrawRule {
  selectors: string[];
  decls: Record<string, string>;
}
// a ticket's age slot or its data- attributes in phone-ticket-redraw.test.cts, a proxy
// that logs each write the spinner makes, by any key
type PhoneTicketRedrawSlot = Record<string | symbol, any>;
// a ticket of phone-ticket-redraw.test.cts, a proxy that logs each write: its id, its
// age slot, and the one query the spinner makes
interface PhoneTicketRedrawRow {
  [key: string | symbol]: any;
  dataset: PhoneTicketRedrawSlot;
  age: PhoneTicketRedrawSlot;
  querySelector(sel: string): PhoneTicketRedrawSlot | null;
}
// the vm sandbox phone-ticket-redraw.test.cts runs card-logic.js's spinner in: a clock,
// a ticker run by hand, the board's cards and the list's working tickets
interface PhoneTicketRedrawSandbox {
  Date: { now(): number };
  setInterval(fn: () => void): number;
  clearInterval(): void;
  lastState: { boxes: { id: string; ts?: number }[] };
  ticketGreen(b: { id: string }): boolean;
  document: {
    querySelectorAll(sel: string): PhoneTicketRedrawRow[];
    querySelector(sel: string): PhoneTicketRedrawSlot | null;
  };
}

// a stand-in element's class list in phone-swipe-landing.test.cts, with the set it keeps
interface PhoneSwipeLandingClassList {
  set: Set<string>;
  add(...c: string[]): void;
  remove(...c: string[]): void;
  contains(c: string): boolean;
}
// a card's box in phone-swipe-landing.test.cts: its class list, and the style
// properties the swipe sets on it, kept in props
interface PhoneSwipeLandingBox {
  id: string;
  classList: PhoneSwipeLandingClassList;
  style: { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  props: Record<string, string>;
}
// a touch event phone-swipe-landing.test.cts fires on the card swipe's listeners
interface PhoneSwipeLandingTouch {
  touches: { clientX: number; clientY: number }[];
  target?: { closest(): null };
  timeStamp: number;
}
// the stand-in document of phone-swipe-landing.test.cts: the body, the cards and pane
// by id, and the boxes still easing in
interface PhoneSwipeLandingDocument {
  body: { classList: PhoneSwipeLandingClassList };
  getElementById(id: string): object | null;
  querySelectorAll(selector: string): PhoneSwipeLandingBox[];
}
// the vm sandbox phone-swipe-landing.test.cts runs m.html's card swipe in
interface PhoneSwipeLandingSandbox {
  document: PhoneSwipeLandingDocument;
  innerWidth: number;
  selectedId: string;
  els: Record<string, { box: PhoneSwipeLandingBox }>;
  getSelection(): { isCollapsed: boolean };
  ensureCard(id: string): { box: PhoneSwipeLandingBox } | null;
  setTimeout(fn: () => void): number;
  clearTimeout(n: number): void;
  matchMedia(): { matches: boolean };
  menuOut(): unknown;
  cardStepTarget(dir: number): { id: string };
  browse(id: string): void;
  wearEditor(): void;
  openAtHead(): void;
  seatScroll(): void;
}
// what world() in phone-swipe-landing.test.cts hands a test: the cards shown, the
// boxes, touches stamped with their time, and the timers run by hand
interface PhoneSwipeLandingWorld {
  calls: [string, string][];
  body: { classList: PhoneSwipeLandingClassList };
  boxes: { m1: PhoneSwipeLandingBox; m2: PhoneSwipeLandingBox; m3: PhoneSwipeLandingBox };
  down(x: number, t: number): void;
  move(x: number, t: number): void;
  up(t: number): void;
  drag(x0: number, x1: number, t0: number, ms: number, hold?: number): void;
  flush(): void;
}

// the board's answer to one request of phone-code-kept-server.test.cts: its status, its
// headers, and its body's bytes exactly as they came
interface PhoneCodeKeptAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  bytes: Buffer;
}

// a timer on the hand-moved clock of phone-worker-page-code.test.cts
interface PhoneWorkerPageCodeTimer {
  at: number;
  fn: (...args: any[]) => void;
  args: any[];
  seq: number;
}
// a download the phone's service worker asked for in phone-worker-page-code.test.cts,
// held until the test answers or fails it
interface PhoneWorkerPageCodeFetch {
  request: unknown;
  init: RequestInit | undefined;
  resolve(value: Response): void;
  reject(reason: Error): void;
}
// what phone-worker-page-code.test.cts writes down of the worker's asks: its downloads,
// its deadlines, and what it adds to or puts in its cache
interface PhoneWorkerPageCodeSeen {
  fetches: PhoneWorkerPageCodeFetch[];
  timeouts: number[];
  adds: string[];
  addAll: number;
  puts: string[];
}
// a request as the worker hands it to the cache in phone-worker-page-code.test.cts
interface PhoneWorkerPageCodeRequest {
  url: string;
}
// the service worker's listeners by event in phone-worker-page-code.test.cts, and the
// events the test fires on the three it calls
interface PhoneWorkerPageCodeHandlers {
  [type: string]: (e: any) => void;
  fetch(e: { request: { url: string; mode: string; method: string }; respondWith(promise: Promise<Response>): void; waitUntil(promise: Promise<unknown>): void }): void;
  install(e: { waitUntil(promise: Promise<unknown>): void }): void;
  message(e: { data: { kind: string }; ports: { postMessage(message: unknown): void }[]; waitUntil(promise: Promise<unknown>): void }): void;
}
// the vm sandbox phone-worker-page-code.test.cts runs m-sw.js in: the network and the
// cache written down, timers on the hand-moved clock, and the worker's own self
interface PhoneWorkerPageCodeSandbox {
  URL: typeof URL;
  Promise: PromiseConstructor;
  Response: typeof Response;
  Request: typeof Request;
  Headers: typeof Headers;
  AbortController: typeof AbortController;
  ReadableStream: typeof ReadableStream;
  TextEncoder: typeof TextEncoder;
  TextDecoder: typeof TextDecoder;
  setTimeout(fn: (...args: any[]) => void, ms?: number, ...args: any[]): number;
  clearTimeout(id: number): void;
  AbortSignal: { timeout(ms: number): AbortSignal };
  fetch(request: unknown, init?: RequestInit): Promise<Response>;
  caches: {
    keys(): Promise<string[]>;
    match(request: string | PhoneWorkerPageCodeRequest): Promise<Response | undefined>;
    open(): Promise<{
      add(path: string): Promise<void>;
      addAll(): Promise<void>;
      put(request: string | PhoneWorkerPageCodeRequest, response: Response): Promise<void>;
      match(request: string | PhoneWorkerPageCodeRequest): Promise<Response | undefined>;
    }>;
  };
  self: {
    location: { origin: string };
    addEventListener(type: string, fn: (e: any) => void): void;
    skipWaiting(): void;
    registration: object;
    clients: { claim(): Promise<void> };
  };
}

// node's http server, named so an interface can extend it (PhoneStartupPortProbe)
type PhoneStartupHttpServer = import("node:http").Server;
// the fixture board phone-startup.test.cts's startFixture serves on a loopback port:
// bound to a port, its address is the port's, never a pipe's name
interface PhoneStartupPortProbe extends PhoneStartupHttpServer {
  address(): import("node:net").AddressInfo;
}
// the copied board's server.py that phone-startup-worker.test.cts, phone-shell.test.cts
// and phone-typing-row.test.cts spawn, its output piped and read
type PhoneStartupServerChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// the state m.html writes into its own history entries in phone-spare-page.test.cts
// ({ phonePage: "board" } or "spare"), null on an entry it never wrote
type PhoneSparePageState = { phonePage: string } | null;
// an entry of one tab's session history in phone-spare-page.test.cts: which document it
// is, the state the page wrote, its address, and whether WebKit marked it as written
// with no tap
interface PhoneSparePageEntry {
  doc: string;
  state: PhoneSparePageState;
  url: string;
  marked: boolean;
}
// the tab phone({ ... }) in phone-spare-page.test.cts builds: pages behind the board,
// the board's state and address, whether it is framed or reads the activation, and
// entries already ahead of it, each with its state
interface PhoneSparePageOptions {
  behind?: number;
  state?: PhoneSparePageState;
  search?: string;
  framed?: boolean;
  activationApi?: boolean;
  ahead?: (Partial<PhoneSparePageEntry> & { state: PhoneSparePageState })[];
}
// the stand-in history phone-spare-page.test.cts hands m.html's spare page: the entries,
// the one at the cursor, and the steps back and forward queued until the test goes
interface PhoneSparePageHistory {
  readonly length: number;
  readonly state: PhoneSparePageState;
  scrollRestoration: string;
  pushState(value: PhoneSparePageState, title: string, url: string): void;
  replaceState(value: PhoneSparePageState, title: string, url: string): void;
  back(): void;
  forward(): void;
}
// what phone() in phone-spare-page.test.cts hands a test: the tab's entries, the taps the
// page noted, its history and vm context, and the touches and swipes it can make
interface PhoneSparePagePhone {
  entries: PhoneSparePageEntry[];
  notes: unknown[][];
  history: PhoneSparePageHistory;
  context: import("node:vm").Context;
  readonly at: number;
  readonly current: PhoneSparePageEntry;
  read(name: string): unknown;
  tap(counts?: boolean): void;
  click(): void;
  touchstart(): void;
  forget(): void;
  swipe(lift?: boolean): string;
}

// a promise phone-settings-notifications.test.cts settles by hand (deferred()): the
// board's answer to a save, or the phone's subscription still being made
interface PhoneSettingsNotificationsDeferred {
  promise: Promise<unknown>;
  resolve(value?: unknown): void;
  reject(reason?: unknown): void;
}
// the page page({ ... }) in phone-settings-notifications.test.cts builds: the saved
// choice and storage, the permission, a subscription already there, the answers held by
// hand, and the failures and missing parts it fakes
interface PhoneSettingsNotificationsOptions {
  choice?: string | null;
  existing?: boolean;
  permission?: string;
  storage?: Map<string, string>;
  gestureOnly?: boolean;
  accepted?: PhoneSettingsNotificationsDeferred | null;
  creating?: PhoneSettingsNotificationsDeferred | null;
  removeFails?: boolean;
  lookupFails?: boolean;
  phoneRemoveFails?: boolean;
  logoutFails?: boolean;
  noPush?: boolean;
  noWorker?: boolean;
}
// a listener m.html's notification code adds on the window or the document in
// phone-settings-notifications.test.cts, fired with a pageshow event or nothing
type PhoneSettingsNotificationsListener = (event?: { persisted: boolean }) => void;
// a stand-in element of phone-settings-notifications.test.cts (the switch, its note, the
// sign-out button): its state, and its listeners by event
interface PhoneSettingsNotificationsElement {
  checked: boolean;
  disabled: boolean;
  textContent: string;
  events: Record<string, () => unknown>;
  addEventListener(name: string, fn: () => unknown): void;
}
// a push subscription the stand-in push manager of phone-settings-notifications.test.cts makes
interface PhoneSettingsNotificationsSubscription {
  endpoint: string;
  toJSON(): { endpoint: string; keys: { auth: string; p256dh: string } };
  unsubscribe(): Promise<boolean>;
}
// the stand-in service worker registration of phone-settings-notifications.test.cts: its
// shown notifications and its push manager
interface PhoneSettingsNotificationsRegistration {
  getNotifications(): Promise<{ tag: string; close(): void }[]>;
  pushManager: {
    getSubscription(): Promise<PhoneSettingsNotificationsSubscription | null>;
    subscribe(options?: unknown): Promise<PhoneSettingsNotificationsSubscription>;
  };
}
// the vm sandbox phone-settings-notifications.test.cts runs m.html's notification and
// sign-out code in: the fakes whose callbacks take values (timers, storage, the address,
// the network), and the rest of the page's browser as the test hands it in
interface PhoneSettingsNotificationsSandbox {
  [name: string]: unknown;
  setTimeout(fn: () => void): number;
  clearTimeout(id: number): void;
  keyBytes(key: string): string;
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  location: { replace(url: string): void };
  fetch(url: string, init?: { body?: string }): Promise<unknown>;
}
// what page() in phone-settings-notifications.test.cts hands a test: the sandbox, the
// calls written down, the stand-ins, and the taps and page events it can make
interface PhoneSettingsNotificationsPage {
  context: import("node:vm").Context;
  calls: [string, unknown?][];
  storage: Map<string, string>;
  closed: string[];
  navigated: string[];
  element(id: string): PhoneSettingsNotificationsElement;
  reg: PhoneSettingsNotificationsRegistration;
  observer(): unknown;
  ids(): string[];
  subscription(): PhoneSettingsNotificationsSubscription | null;
  lose(): void;
  later(): void;
  run(code: string): any;
  tap(id: string, checked?: boolean): Promise<void>;
  return(): void;
  pageshow(): void;
}

// the stand-in visual viewport's geometry in phone-shell.test.cts and
// phone-typing-row.test.cts (fakeViewport, run in the phone page): the height and width
// the keyboard leaves, null for the window's own, its offsets and its scale
interface PhoneStandInViewportGeometry {
  height: number | null;
  width: number | null;
  offsetTop: number;
  offsetLeft: number;
  pageTop: number;
  pageLeft: number;
  scale: number;
}
// the card's tray above the typing row as phone-typing-row.test.cts reads it in the phone
// page: whether it shows, its gap to the row, its place and its first square's
interface PhoneTypingRowTray {
  on: boolean;
  gap: number;
  width: number;
  left: number;
  squareWidth: number;
  squareLeft: number;
}

// a card of phone-startup.test.cts's fixture board (fixtureBox): its id, words and lane,
// and the rest of a card's fields at their fixed start
interface PhoneStartupBox {
  id: string;
  title: string;
  project: string;
  bucket: string;
  ball: string;
  state: string;
  context: string;
  reply: string;
  replies: number;
  pending: unknown[];
  pendingOps: unknown[];
  agentTs: number;
  seen: number;
  turnTs: number;
  writing: boolean;
  bg: boolean;
  queuePos: number;
  done: boolean;
  park: boolean;
  ws: string;
}
// the fixture board of phone-startup.test.cts (startFixture) as the tests steer it: how
// it answers a reading, its revision and cards, the launch image and picture it serves,
// what it holds back and the writes waiting on that, the readings it counts and the
// ones it leaves hanging, its address, and its releases, reset and close
interface PhoneStartupControl {
  mode: string;
  rev: number;
  boxes: PhoneStartupBox[];
  holdDoc: boolean;
  splash: Buffer | null;
  picture: Buffer;
  holdImage: boolean;
  holdEditor: boolean;
  editor: string;
  reads: number;
  waitingDocs: (() => void)[];
  waitingImages: (() => void)[];
  waitingEditors: (() => void)[];
  hung: import("node:http").ServerResponse[];
  origin: string;
  releaseDoc(): void;
  releaseImage(): void;
  releaseEditor(): void;
  reset(): void;
  close(): Promise<unknown>;
}
// the phone's screen phoneScreen in phone-startup.test.cts sets through the protocol
interface PhoneStartupScreen {
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
}
// how openInstalled in phone-startup.test.cts opens the app: the phone's screen,
// reduced motion, and a layout made never to hold still
interface PhoneStartupOpenOptions {
  viewport?: PhoneStartupScreen;
  reducedMotion?: boolean;
  restlessLayout?: boolean;
}

// ---- what the shared page-globals.d.ts and dom.d.ts lack, kept here ------------------

// an animation's name, as CSSAnimation has it, for the animations a page callback reads
// off an element's getAnimations(): the page's CSS animations and transitions, of which
// only an animation has a name, and no type argument reaches them (phone-shell.test.cts:
// content.getAnimations().find(a => a.animationName === "focus-blink"); phone-startup.test.cts:
// earth.getAnimations().map(a => a.animationName)). b2.d.ts declares the same member alike
interface Animation {
  readonly animationName?: string;
}
// m.html's drewBoard, whether a reading has been drawn, read by a page callback
// (phone-startup.test.cts: page.evaluate(() => ({ drewBoard, ... })))
declare var drewBoard: any;
