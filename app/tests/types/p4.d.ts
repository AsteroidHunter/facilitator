// types for the board's tests of batch p4, global, types only

// a listener the pinch guard adds to the fake document in phone-page-zoom.test.cts's
// gestureWorld(): its event type, its handler, and its options (capture, passive)
interface PhonePageZoomListener {
  type: string;
  fn: (event: object) => void;
  options: AddEventListenerOptions;
}

// a page's window as the fake service worker's clients hand it back in
// phone-notification-worker.test.cts: its address, focus, and the message the worker posts
interface PhoneNotificationWorkerClient {
  url: string;
  focus(): Promise<unknown>;
  postMessage(message: unknown): unknown;
}
// the fake service worker's clients in phone-notification-worker.test.cts's worker():
// the windows it finds (with the uncontrolled ones when asked) and the ones it opens
interface PhoneNotificationWorkerClients {
  claim(): Promise<void>;
  matchAll(options: { includeUncontrolled?: boolean; type?: string }): Promise<PhoneNotificationWorkerClient[]>;
  openWindow(target: string): Promise<void>;
}
// the event phone-notification-worker.test.cts's dispatch hands a handler of m-sw.js:
// the test's own fields (data, notification) and the waitUntil it watches
interface PhoneNotificationWorkerEvent {
  waitUntil(promise: Promise<unknown>): void;
  [field: string]: unknown;
}

// a notice card-report.js sends in phone-notify-check.test.cts: a notifycheck (the
// permission, the registration and the subscription) or a notifylost, from the start or
// a return
interface PhoneNotifyCheckNotice {
  kind: string;
  source: string;
  perm?: string;
  reg: boolean;
  sub?: string;
}
// a request to /clientlog as phone-notify-check.test.cts's reporter() keeps it: the
// fetch's init, and its body parsed (the page, the kind of window, its id, the notices)
interface PhoneNotifyCheckRequest {
  method: string;
  headers: Record<string, string>;
  body: { page: string; client: string; window: string; reports: PhoneNotifyCheckNotice[] };
}

// a promise with its resolve and reject held out, as phone-notify-kept-on.test.cts's
// deferred() makes it for a /push/subscribe the test answers later
interface PhoneNotifyKeptOnDeferred {
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}
// a response the fake board gives /push/subscribe in phone-notify-kept-on.test.cts: it is
// neither a deferred (no promise) nor a failed fetch (no message)
interface PhoneNotifyKeptOnResponse {
  ok: boolean;
  status: number;
  promise?: undefined;
  message?: undefined;
}
// what each /push/subscribe answers in phone-notify-kept-on.test.cts's page(): a deferred
// waited on, an Error thrown as a failed fetch, or the response
type PhoneNotifyKeptOnAnswer = PhoneNotifyKeptOnDeferred | Error | PhoneNotifyKeptOnResponse;
// a failure a return check meets in phone-notify-kept-on.test.cts: a failed fetch (an
// Error, with no status) or a refusal (a response)
type PhoneNotifyKeptOnFailure = (Error & { status?: undefined }) | PhoneNotifyKeptOnResponse;
// what phone-notify-kept-on.test.cts's page() is asked for: the saved choice, the
// permission, the link the push manager holds, the one the board last accepted, and how
// the board answers
interface PhoneNotifyKeptOnOptions {
  choice?: string | null;
  permission?: string;
  held?: string | null;
  remembered?: string | null;
  board?: () => PhoneNotifyKeptOnAnswer;
}
// a page element the notification switch tests' page() makes by id
// (phone-notify-kept-on.test.cts, phone-notify-no-flash.test.cts): the switch and its
// words, with the listeners the page adds
interface PhoneNotifySwitchElement {
  disabled: boolean;
  events: Record<string, () => unknown>;
  checked: boolean;
  textContent: string;
  hidden: boolean;
  addEventListener(name: string, fn: () => unknown): void;
}
// a push subscription the fake push manager holds in the notification switch tests
// (phone-notify-kept-on.test.cts gives it keys, phone-notify-no-flash.test.cts none)
interface PhoneNotifySwitchSubscription {
  endpoint: string;
  toJSON(): { endpoint: string; keys?: { auth: string; p256dh: string } };
  unsubscribe(): Promise<boolean>;
}
// the listeners m.html adds on the fake window or document in
// phone-notify-kept-on.test.cts, by event name; the test calls them with no event
type PhoneNotifyKeptOnListeners = Record<string, ((event?: unknown) => void)[]>;
// the vm context the notification switch tests run m.html's switch in
// (phone-notify-kept-on.test.cts, phone-notify-no-flash.test.cts): the globals handed
// through as they are, and the fakes whose members are functions
interface PhoneNotifySwitchContext {
  [global: string]: any;
  keyBytes(key: string): unknown;
  fetch(url: string, init?: RequestInit): Promise<unknown>;
  setTimeout(fn: () => void): number;
  clearTimeout(id: number): void;
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): unknown; removeItem(k: string): unknown };
}

// one record of a received push as m-sw.js sends it to the client log, which
// phone-push-record.test.cts's reports() gathers from every batch: shown, or skipped and
// why, how long display took, the auth answer, its age, its number and the worker
interface PhonePushRecordReport {
  kind: string;
  outcome: string;
  reason?: string;
  ms: number;
  status: number;
  ago: number;
  n: number;
  worker: string;
}

// a notifytap line m-sw.js writes for a tapped notification, as
// phone-notify-tap-worker.test.cts's lines() gathers them from the client log: the card,
// the tap id, the windows at /m, how the tap was routed, the focus, what opening gave,
// how long it took and the notification's age
interface PhoneNotifyTapLine {
  kind: string;
  box: string;
  tap: string;
  windows: number;
  route: string;
  focus: string;
  opened?: string;
  ms: number;
  age?: number;
}
// a notifytapready line m-sw.js writes before it looks up or opens a window, as
// phone-notify-tap-worker.test.cts's early() gathers them: received, then ready with the
// windows it found
interface PhoneNotifyTapReadyLine {
  kind: string;
  stage: string;
  tap: string;
  box: string;
  at: number;
  worker: string;
  windows?: number;
  visibility?: string;
  focused?: string;
}
// one batch of records m-sw.js sends to the client log, as phone-notify-tap-worker.test.cts
// reads it from harness.logged(): the page, and the records of every kind
interface PhoneNotifyTapBatch {
  page: string;
  reports: { kind: string; [field: string]: unknown }[];
}
// a window of the phone app as the worker's clients hand it back for a tap
// (phone-notify-tap-worker.test.cts's appWindow(), phone-notify-tap-route.test.cts): its
// address, whether it shows and has focus, focus, and the messages posted to it
interface PhoneNotifyTapWindow {
  url: string;
  visibilityState: string;
  focused: boolean;
  focus(): Promise<unknown>;
  postMessage(message: unknown): unknown;
}

// ---- the phone tests that start a fixture server (phone-notify-tap-route,
// phone-notify-tap-browser, phone-page-browser and phone-server-down-* .test.cts) ----

// the fixture server.py a phone server test spawns with its output piped
type PhoneServerTestsChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// ---- phone-page-guard.test.cts ----

// a timeout set on phone-page-guard.test.cts's fake clock: when it is due, what it runs
// with which arguments, and the order it was set in
interface PhonePageGuardTimer {
  at: number;
  fn: (...args: unknown[]) => void;
  args: unknown[];
  seq: number;
}
// the clock phone-page-guard.test.cts's fakeClock() makes: the time, the page's timeouts,
// and advance, which runs what falls due as the test moves the time on
interface PhonePageGuardClock {
  readonly now: number;
  setTimeout(fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number;
  clearTimeout(id: number): void;
  advance(ms: number): Promise<void>;
}
// the server down screen's count line in phone-page-guard.test.cts's fakeLine(): its class
// list and its "in N seconds" words
interface PhonePageGuardLine {
  classes: Set<string>;
  inWords: { textContent: string };
  classList: { add(name: string): unknown; remove(name: string): unknown; contains(name: string): boolean };
  querySelector(selector: string): { textContent: string } | null;
}
// the white screen's two lines and class list as downWords sets them in the tests' fakes (the
// text after the face, the text before the count): what each says, and the classes it wears
interface PhoneDownScreenFake {
  classes: Set<string>;
  said(): string[];
  querySelector(selector: string): { lastChild?: { textContent: string }; childNodes?: { textContent: string }[] } | null;
  classList: { toggle(name: string, on?: boolean): boolean };
}
// the listeners m.html's guard adds in phone-page-guard.test.cts, by event name: the
// page's own functions, handed the test's event or none
type PhonePageGuardListeners = Record<string, (event?: unknown) => void>;
// a fetch m.html's guard made in phone-page-guard.test.cts: what it asked for, and the
// hands that answer it
interface PhonePageGuardTry {
  url: string;
  init: RequestInit;
  resolve: (value: unknown) => void;
  reject: (reason?: any) => void;
}
// the vm context phone-page-guard.test.cts runs m.html's guard in: the shared files that
// "loaded" and the plain globals, handed through as they are, and the fakes whose members
// are functions
interface PhonePageGuardContext {
  [global: string]: any;
  clearTimeout(id: number): void;
  document: {
    hidden: boolean;
    body: { classList: { add(c: string): unknown; remove(c: string): unknown; contains(c: string): boolean } };
    querySelector(selector: string): PhonePageGuardLine | null;
    getElementById(id: string): PhoneDownScreenFake | null;
    addEventListener(type: string, fn: (event?: unknown) => void): void;
  };
  addEventListener(type: string, fn: (event?: unknown) => void): void;
  location: { href: string; search: string; hostname: string; reload(): void };
  fetch(url: string, init: RequestInit): Promise<unknown>;
}
// the page phone-page-guard.test.cts's startPage() hands each test: the clock, the body's
// classes, the count line, the listeners, the fetches and reloads, the error the script
// stopped on, and (set once the script has run) the vm context with a way to read a
// name in it
interface PhonePageGuardPage {
  clock: PhonePageGuardClock;
  classes: Set<string>;
  line: PhonePageGuardLine;
  screen: PhoneDownScreenFake;
  navigator: { onLine: boolean };
  place: { hostname: string };
  listeners: { window: PhonePageGuardListeners; document: PhonePageGuardListeners };
  tries: PhonePageGuardTry[];
  reloads: number;
  error: unknown;
  down(): boolean;
  fire(type: string, event: object): void;
  context?: PhonePageGuardContext;
  call?: (name: string) => unknown;
}

// ---- phone-project-hotkeys.test.cts ----

// a stand-in element of phone-project-hotkeys.test.cts's element(): its data, the
// listeners the page adds, its class list, and (on the ticket sheet) the pane a view's
// selector finds
interface PhoneProjectHotkeysElement {
  dataset: Record<string, string | undefined>;
  listeners: Record<string, (e: any) => void>;
  classList: { contains(name: string): boolean; add(name: string): unknown; remove(name: string): unknown; toggle(name: string, on?: boolean): void };
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, fn: (e: any) => void): void;
  closest(selector: string): unknown;
  contains(node: unknown): boolean;
  querySelector?: (selector: string) => PhoneProjectHotkeysPane;
}
// a view's pane of the ticket sheet in phone-project-hotkeys.test.cts: the rows the page
// painted in it
interface PhoneProjectHotkeysPane {
  rows: PhoneProjectHotkeysElement[];
}
// the stand-in document of phone-project-hotkeys.test.cts's fixture(): its body, and the
// focus and lookups the test gives it after
interface PhoneProjectHotkeysDocument {
  body: PhoneProjectHotkeysElement;
  addEventListener(type: string, fn: (e: any) => void): void;
  activeElement?: PhoneProjectHotkeysElement;
  getElementById?: (id: string) => PhoneProjectHotkeysElement;
  querySelectorAll?: () => PhoneProjectHotkeysElement[];
}
// a keydown phone-project-hotkeys.test.cts's key() hands the page's key listeners: the
// key and its modifiers, and whether a listener prevented or stopped it
interface PhoneProjectHotkeysKeyEvent {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: unknown;
  defaultPrevented: boolean;
  repeat: boolean;
  isComposing: boolean;
  stopped?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
// the vm context phone-project-hotkeys.test.cts runs card-logic.js and m.html's blocks
// in: the globals handed through as they are, and the fakes whose members are functions
interface PhoneProjectHotkeysContext {
  [global: string]: any;
  localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): unknown; removeItem(key: string): unknown };
  addEventListener(type: string, fn: (e: PhoneProjectHotkeysKeyEvent) => void): void;
}
// the page's parts phone-project-hotkeys.test.cts puts in the context in place of
// m.html's own: the state handed through as it is, and the stand-ins that take arguments
interface PhoneProjectHotkeysStandIns {
  [name: string]: any;
  saveDiagnostic(source: string): unknown;
  ensureCard(id: string): unknown;
  markSeen(id: string): unknown;
  setHome(on: boolean): void;
  paintPhonePane(pane: PhoneProjectHotkeysPane, pool: { id: string }[]): boolean;
  moveTicketSheet(view: string): void;
  apply(state: unknown): void;
}

// ---- phone-project-pill.test.cts ----

// the vm context phone-project-pill.test.cts's picker() runs the pill's press in: the
// pill, the body's class list, the bar's ends by id, and the globals handed through
interface PhoneProjectPillPickerContext {
  [global: string]: any;
  projBtn: {
    addEventListener(type: string, fn: (e: object) => void): void;
    setAttribute(name: string, value: string): void;
    getBoundingClientRect(): { left: number; width: number };
  };
  document: {
    body: { classList: { contains(name: string): boolean; add(name: string): unknown; remove(name: string): unknown } };
    documentElement: { clientWidth: number };
    getElementById(id: string): { getBoundingClientRect(): { left?: number; right?: number } };
  };
}
// a stand-in element of phone-project-pill.test.cts's newFolder(): its id, the listeners
// the page adds, and focus
interface PhoneProjectPillElement {
  id: string;
  addEventListener(type: string, fn: (e: object) => void): void;
  focus(): void;
}
// the board newFolder() in phone-project-pill.test.cts hands the page: the cards, the
// lanes' folders and the tab bar
interface PhoneProjectPillState {
  boxes: { id: string; project: string }[];
  projects: unknown[];
  pwds: Record<string, string>;
  tabs: BoardTabs;
}
// what phone-project-pill.test.cts's newFolder() is asked for: the board, the project a
// made folder becomes, the refusal the board gives, and whether the picker's bundle loads
interface PhoneProjectPillNewFolderOptions {
  state?: PhoneProjectPillState;
  made?: string;
  refused?: string;
  bundle?: boolean;
}
// a request the page makes in phone-project-pill.test.cts's newFolder(), as the fake
// fetch is given it and keeps it
interface PhoneProjectPillRequest {
  method?: string;
  body?: string;
}
// the vm context phone-project-pill.test.cts's newFolder() runs card-logic.js and the
// list's taps in: the globals and the board handed through as they are, and the fakes
// whose members are functions
interface PhoneProjectPillNewFolderContext {
  [global: string]: any;
  document: { getElementById(id: string): PhoneProjectPillElement; addEventListener(): void };
  toastNote(words: string): unknown;
  FolderPicker: { open(opts: any): Promise<null> };
  setHome(on: boolean): void;
  setTab(ow: string): unknown;
  fetch(url: string, init?: PhoneProjectPillRequest): Promise<unknown>;
}

// ---- phone-select-place.test.cts ----

// a stand-in class list of phone-select-place.test.cts's classes(), with the names it holds
interface PhoneSelectPlaceClassList {
  add(c: string): unknown;
  remove(c: string): unknown;
  contains(c: string): boolean;
  toggle(c: string, on?: boolean): unknown;
  list(): string[];
}
// the selection's range as phone-select-place.test.cts's pick() sets it: the nodes it
// starts and ends in, and whether it is collapsed
interface PhoneSelectPlaceRange {
  startContainer: object;
  endContainer: object;
  collapsed: boolean;
}

// ---- phone-send-keyboard.test.cts ----

// what a touch in phone-send-keyboard.test.cts starts on (the typing row, the send square
// inside it): only closest is read, which finds the row or nothing
interface PhoneSendKeyboardTarget {
  closest(selector: string): PhoneSendKeyboardTarget | null;
  parent?: PhoneSendKeyboardTarget;
}
// a drawer of phone-send-keyboard.test.cts's drawer() (the card list or the settings): the
// side it stands on
interface PhoneSendKeyboardPanel {
  dataset: { side: string };
}
// the vm context phone-send-keyboard.test.cts's drawer() runs the drawer's touch listeners
// in: the page's state handed through as it is, and the stand-ins that take arguments
interface PhoneSendKeyboardContext {
  [global: string]: any;
  document: { addEventListener(type: string, fn: (e: object) => void): unknown; body: { classList: { add(): void; remove(): void } } };
  menuSign(p: PhoneSendKeyboardPanel): number;
  dismissEditor(): unknown;
  paintMenu(p: PhoneSendKeyboardPanel, at: number): unknown;
  runMenu(p: PhoneSendKeyboardPanel, at: number): void;
}
// a card's typing row in phone-send-keyboard.test.cts's advance(): its words, the
// selection the page set in it, and focus
interface PhoneSendKeyboardRow {
  id: string;
  value: string;
  sel: [number, number] | null;
  setSelectionRange(from: number, to: number): void;
  focus(): void;
}
// a card's parts in phone-send-keyboard.test.cts's advance(): its typing row, and the
// field that says whether the row has the caret
interface PhoneSendKeyboardCardEls {
  ta: PhoneSendKeyboardRow;
  field: { focused(): boolean };
}
// the vm context phone-send-keyboard.test.cts's advance() runs the second press's move in:
// the board and the page's parts handed through as they are, and the stand-ins that
// take arguments
interface PhoneSendKeyboardAdvanceContext {
  [global: string]: any;
  navigationPool(state: { boxes: object[] }): object[];
  select(id: string): void;
}

// ---- phone-send-retry-window.test.cts ----

// a send phone-send-retry-window.test.cts keeps in the phone's storage before the page
// loads (phone(kept)), as m.html's saveOps writes one: its id, the card and words, when it
// was pressed, its tries and its state; a new card's request also names its project and
// what made it
interface PhoneSendRetryKeptOp {
  id: string;
  kind: string;
  box: string;
  text: string;
  ts: number;
  tries: number;
  waiting: boolean;
  asked: number;
  state: string;
  project?: string;
  src?: string;
  // a send made while files were still on their way (m.html: sendWithFiles)
  waitFiles?: boolean;
  // a dictated send: how it came, where its dictation begins among its words and among the saved ones
  via?: string;
  viaFrom?: number;
  savedFrom?: number;
  saved?: string;
}
// an unsent message's row as m.html's sentOf gives it in phone-send-retry-window.test.cts:
// its words, its operation and the mark it wears, and the record of its files while they are
// on their way
interface PhoneSendRetrySentRow {
  text: string;
  op: string;
  badge: string;
  stage?: string;
  pend?: unknown;
  via?: string;
  viaFrom?: number;
  savedFrom?: number;
}
// the globals phone-send-retry-window.test.cts's phone() hands the vm: the clock and the
// plain stand-ins handed through as they are, and the fakes whose members take arguments
interface PhoneSendRetrySandbox {
  [global: string]: any;
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): unknown };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): unknown;
  fetch(url: string, init?: RequestInit): Promise<unknown>;
}
// the vm context of phone-send-retry-window.test.cts's phone() once m.html's sending loop
// has run in it: its globals as the vm has them, m.html's sentOf, and the drawing the
// test puts in place of the page's
type PhoneSendRetryContext = import("node:vm").Context & {
  sentOf(el: object, id: string): PhoneSendRetrySentRow[];
  drawSent: (el: object, id: string) => unknown;
  landSend: (op: { id: string }) => unknown;
};

// ---- phone-sent-catch-up.test.cts ----

// a message in a card's sent panel as m.html's sent panel keeps it (el.sentItems), as
// phone-sent-catch-up.test.cts's drawSent reads it: its words and its stage
interface PhoneSentCatchUpSentItem {
  text: string;
  stage: string;
}
// the vm context phone-sent-catch-up.test.cts's page() runs m.html's readings and sends
// in: the globals and the drawing's stand-ins handed through as they are, and the fakes
// whose members take arguments
interface PhoneSentCatchUpContext {
  [global: string]: any;
  localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): unknown; removeItem(k: string): unknown };
  holdFlags(state: unknown): unknown;
  reportProblem(kind: string, e?: Error): void;
  fmt(s: string): string;
  omniCardTitle(t: string): string;
  drawSent(el: { sentItems: PhoneSentCatchUpSentItem[] }, id: string): void;
  fetch(url: string, opts?: RequestInit): Promise<Response>;
}
// what phone-sent-catch-up.test.cts's page script hands back (globalThis.probe): m.html's
// poll, mintOp and runOps, its cards' parts, its sends, the reading it holds, and a wait
// for the reading out
interface PhoneSentCatchUpProbe {
  poll(): Promise<unknown>;
  mintOp(kind: string, fields: object): { id: string };
  runOps(lane: string): unknown;
  els: Record<string, object>;
  readonly ops: unknown[];
  readonly lastState: { boxes: PhoneBox[] } | null;
  settle(): Promise<void>;
}
// the page phone-sent-catch-up.test.cts's page() hands each test: what each card's sent
// panel was drawn from, the problems reported, and the hands that build a card, read the
// card held, send, hold a reading back, and hold a send's answer back
interface PhoneSentCatchUpPage {
  shown: Record<string, [string, string][]>;
  problems: string[];
  build(id: string): void;
  held(id: string): PhoneBox;
  mintOp(kind: string, fields: object): { id: string };
  runOps(lane: string): unknown;
  ops(): unknown[];
  hold(): void;
  release(): void;
  holdSend(): void;
  releaseSend(): void;
  sendLanded(): Promise<unknown>;
  poll(): Promise<unknown>;
  read(): Promise<void>;
  settle(): Promise<void>;
}

// ---- phone-row-browser.test.cts ----

// what phone-row-browser.test.cts's state() reads off the phone page: whether the project
// list is open, the open project, whether home is up, the name the capsule shows, and
// whether the card list or the settings are out
interface PhoneRowBrowserState {
  open: boolean;
  project: string;
  home: boolean;
  name: string | null;
  drawer: boolean;
  settings: boolean;
}
// the capsule as phone-row-browser.test.cts's capsule() reads it: its drawn width,
// whether it wears its press, and its classes
interface PhoneRowBrowserCapsule {
  width: number;
  pressed: boolean;
  classes: string;
}
// the shade under the project list as phone-row-browser.test.cts's shade() reads it: its
// weight, whether it shows, and its colour
interface PhoneRowBrowserShade {
  opacity: number;
  visible: boolean;
  colour: string;
}


// ---- the phone server down tests (phone-server-down-browser, phone-server-down-fresh-open
// and phone-server-down-retry .test.cts) ----

// the browser phone-server-down-browser.test.cts and phone-server-down-fresh-open.test.cts
// drive: puppeteer's, with createIncognitoBrowserContext, the name puppeteer before 22
// gave createBrowserContext, which their openPhone() and newContext() fall back to
type PhoneServerDownBrowser = import("puppeteer-core").Browser & {
  createIncognitoBrowserContext?: () => Promise<import("puppeteer-core").BrowserContext>;
};
// the page open the server down tests hand m-sw.js's fetch handler (answerTo, openApp),
// which the worker passes on to fetch: its address, its mode and its method
interface PhoneServerDownWorkerRequest {
  url: string;
  mode: string;
  method: string;
}
// the fetch event answerTo and openApp hand m-sw.js's fetch handler: the page open, and
// respondWith, which keeps the worker's answer (the white screen it made, or the answer
// the test's fetch gave it)
interface PhoneServerDownWorkerFetchEvent {
  request: PhoneServerDownWorkerRequest;
  respondWith(answer: Promise<Response>): void;
}
// a handler m-sw.js adds on the fake self in loadWorker(), as the tests call it: the
// fetch handler, handed the fetch event above
type PhoneServerDownWorkerHandler = (event: PhoneServerDownWorkerFetchEvent) => void;
// the handlers m-sw.js adds on the fake self in loadWorker(), by event name
type PhoneServerDownWorkerHandlers = Record<string, PhoneServerDownWorkerHandler>;
// the fetch the tests hand m-sw.js in loadWorker(): handed the page open, it answers a
// stand-in response, fails, or never answers
type PhoneServerDownWorkerFetch = (request: PhoneServerDownWorkerRequest) => Promise<unknown>;

// ---- phone-server-down-retry.test.cts ----

// a timeout set on phone-server-down-retry.test.cts's fake clock: when it is due, what it
// runs with which arguments, and the order it was set in
interface PhoneServerDownRetryTimer {
  at: number;
  fn: (...args: unknown[]) => void;
  args: unknown[];
  seq: number;
}
// the clock phone-server-down-retry.test.cts's fakeClock() makes: the time, the delay of
// each timeout set so far, how many are waiting, the timeouts, advance, which runs what
// falls due as the test moves the time on, and the clock's own Date (set once the clock
// is made), whose now() is the clock's time
interface PhoneServerDownRetryClock {
  readonly now: number;
  armed: number[];
  pending: () => number;
  setTimeout(fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number;
  clearTimeout(id: number): void;
  advance(ms: number): Promise<void>;
  Date?: { new (): Date; now(): number };
}
// the timers phone-server-down-retry.test.cts's timerGlobals() hands a vm context: the
// clock's timeouts and its Date
type PhoneServerDownRetryTimerGlobals = Pick<PhoneServerDownRetryClock, "setTimeout" | "clearTimeout" | "Date">;
// the worker phone-server-down-retry.test.cts's loadWorker() runs m-sw.js as: the handlers
// it added, and the vm context it ran in, its globals as the vm has them (downRetry)
interface PhoneServerDownRetryWorker {
  handlers: PhoneServerDownWorkerHandlers;
  context: import("node:vm").Context;
}
// the worker's answer to a page open as phone-server-down-retry.test.cts's openApp()
// watches it: whether it has settled, when, and the answer
interface PhoneServerDownRetrySeen {
  settled: boolean;
  at: number | null;
  value: Response | undefined;
}
// the count's line in phone-server-down-retry.test.cts's fakeLine(): its class list and
// its "in N seconds" words
interface PhoneServerDownRetryLine {
  classes: Set<string>;
  inWords: { textContent: string };
  classList: { add(name: string): unknown; remove(name: string): unknown; contains(name: string): boolean };
  querySelector(selector: string): { textContent: string } | null;
}
// the count as m-sw.js and m.html make it (downRetry), as phone-server-down-retry.test.cts
// runs it: handed the line and the try, it starts, stops, and tries now
type PhoneServerDownRetryCount = (line: PhoneServerDownRetryLine, ask: () => Promise<boolean>) => {
  start(): void;
  stop(): void;
  now(): void;
};
// one copy of the count in phone-server-down-retry.test.cts's COPIES: the file it is
// taken from, and how it is made on a clock
type PhoneServerDownRetryCopy = [string, (clock: PhoneServerDownRetryClock) => Promise<PhoneServerDownRetryCount>];
// a try the count made in phone-server-down-retry.test.cts: when, and the hand that
// answers it (answered or not)
interface PhoneServerDownRetryAsk {
  at: number;
  resolve: (answered: boolean) => void;
}
// one rule of the screen's sheet as phone-server-down-retry.test.cts's rulesOf() reads
// it: its selector, the at-rule it sits in (null for none), and its declarations
interface PhoneServerDownRetryRule {
  selector: string;
  within: string | null;
  decls: Map<string, string>;
}
// the listeners the worker's down screen adds in phone-server-down-retry.test.cts's
// runDownPage(), by event name: the page's own functions, which the test calls with no
// event
type PhoneServerDownRetryListeners = Record<string, (event?: unknown) => void>;
// what the down screen's try hands fetch in runDownPage(): no-store, and the signal that
// lets the try go
interface PhoneServerDownRetryTryInit {
  cache: string;
  signal: AbortSignal;
}
// the fetch phone-server-down-retry.test.cts hands the down screen in runDownPage()
type PhoneServerDownRetryPageFetch = (url: string, init: PhoneServerDownRetryTryInit) => Promise<unknown>;
// a try of the down screen as phone-server-down-retry.test.cts keeps it: what it asked
// for, when, and the hands that answer it
interface PhoneServerDownRetryTry {
  url: string;
  init: PhoneServerDownRetryTryInit;
  at: number;
  resolve: (answer: unknown) => void;
  reject: (reason?: unknown) => void;
}
// the vm context phone-server-down-retry.test.cts's runDownPage() runs the down screen's
// script in: the globals handed through as they are, and the fake document whose
// lookup and listeners take arguments
interface PhoneServerDownRetryPageContext {
  [global: string]: any;
  document: {
    hidden: boolean;
    documentElement: { style: { setProperty(name: string, value: string): void } };
    head: { appendChild(): void };
    createElement: () => { addEventListener(): void };
    querySelector(selector: string): PhoneServerDownRetryLine | null;
    getElementById(id: string): PhoneDownScreenFake | null;
    addEventListener(type: string, fn: (event?: unknown) => void): void;
  };
}
// m.html's link rules as phone-server-down-retry.test.cts's runPageLink() takes them out
// of the page (__page.link): the opening, a failed and an answered reading, the reading
// schedule, a wake, the opening's time and the reading's timer
interface PhoneServerDownRetryLink {
  linkOpened(): void;
  linkDown(asked: number, response: { status: number; ok?: boolean } | null, error?: unknown): boolean;
  linkUp(asked: number): void;
  schedulePoll(ms: number): void;
  resume(): void;
  readonly openedAt: number;
  readonly pollTimer: unknown;
  readonly downWhy: unknown;
}
// the page phone-server-down-retry.test.cts's runPageLink() hands each test: the count's
// line, the readings asked for with the hands that answer them, the reloads, the tab's
// storage, whether the screen is up, and, set once the page is made, the reading
// m.html's poll stands in for and (set by the page's code once it has run in the vm) the
// link rules; runPageLink() hands it on with both set
interface PhoneServerDownRetryLinkPage {
  line: PhoneServerDownRetryLine;
  screen: PhoneDownScreenFake;
  nav: { onLine: boolean };
  place: { hostname: string };
  drawn: boolean;
  polls: { at: number; resolve: (value?: unknown) => void }[];
  reloads: number;
  kept: Map<string, string>;
  down(): boolean;
  poll?: () => Promise<unknown>;
  link?: PhoneServerDownRetryLink;
  // whether the board gives the page when the page asks for it itself, before it reloads (pageReload)
  boardGives?: boolean;
  // the hold behind the white screen (coverHold) as the test writes it down: each call it got, with whether the
  // screen was up as it did
  hold?: { on(who: string, cover: unknown): void; off(who: string): void };
  holds?: string[];
}
// the vm context runPageLink() runs m.html's link rules in: the globals and the page
// handed through as they are, and the fakes whose members take arguments
interface PhoneServerDownRetryLinkContext {
  [global: string]: any;
  sessionStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
  document: {
    hidden: boolean;
    body: { classList: { add(c: string): unknown; remove(c: string): unknown; contains(c: string): boolean } };
    querySelector(selector: string): PhoneServerDownRetryLine | null;
    getElementById(id: string): PhoneDownScreenFake | null;
  };
}
// ---- members the shared dom.d.ts lacks, for p4's page callbacks (kept here while
// the shared files are not edited) ----

// members of an element as p4's page callbacks read them where puppeteer hands the
// element in typed only by its selector, each as HTMLElement has it
interface Element {
  // an element's tooltip words (phone-row-browser.test.cts: $eval("#setbtn", el => el.title))
  title: string;
}
// the -webkit- spelling of backdrop-filter, which Safari's and Chrome's computed styles
// carry (phone-row-browser.test.cts: cs.backdropFilter || cs.webkitBackdropFilter)
interface CSSStyleDeclaration {
  webkitBackdropFilter: string;
}
