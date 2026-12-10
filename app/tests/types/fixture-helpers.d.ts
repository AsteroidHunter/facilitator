// the board tests' shared helpers as their callers see them: the boards, sandboxes
// and fakes that fixture-auth.cts, board-fixture.cts, board-sandbox.cts,
// phone-board-fixture.cts, phone-history-fixture.cts, push-record-fixture.cts,
// limits-fixture.cts, installer-sandbox.cts and fixture.mts start and hand back.
// global, types only

// ---- fixture-auth.cts -----------------------------------------------------------

// node's tcp server, named so an interface can extend it (fixture-auth.cts)
type FixtureAuthNetServer = import("node:net").Server;
// a loopback server the port search binds to a tcp port before it reads its address
// (freePortPair): bound to a port, its address is the port's, never a pipe's name
interface FixtureAuthBoundServer extends FixtureAuthNetServer {
  address(): import("node:net").AddressInfo;
}

// ---- the board's seed.json, as board-fixture.cts and board-sandbox.cts write it ----

// one card of a seed.json (server.py _seed_state reads these fields): its place, its
// title, its lane, and the context it opens with
interface FixtureBoardSeedItem {
  id: string;
  bucket: string;
  title: string;
  project?: string;
  context?: string;
}
// a seed.json: the board's title and its first cards
interface FixtureBoardSeed {
  title: string;
  items: FixtureBoardSeedItem[];
}

// ---- board-fixture.cts ----------------------------------------------------------

// the copy's folders (startBoard): its code, its data, its logs and the sandbox
// holding them, as prepare is given them before the server starts
interface BoardFixtureFolders {
  app: string;
  data: string;
  logs: string;
  outer: string;
}
// what startBoard is asked for: the seed, the run.config.json, extra environment,
// more repo files beside the server, a step before the server starts, and the lock
interface BoardFixtureOptions {
  seed?: FixtureBoardSeed;
  config?: Record<string, unknown>;
  env?: Record<string, string>;
  extra?: string[];
  prepare?: (folders: BoardFixtureFolders) => unknown;
  lock?: boolean;
}
// one raw request's answer (call): its status, its headers and its body as text
interface BoardFixtureResponse {
  status: number;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// a started copy of the board (startBoard): its folders and address, the running
// server, and the calls a test makes on it
interface BoardFixture extends BoardFixtureFolders {
  origin: string;
  port: number;
  child: import("node:child_process").ChildProcess | null;
  key(): string;
  keyed(): Record<string, string>;
  call(method: string, route: string, body?: string, headers?: Record<string, string>): Promise<BoardFixtureResponse>;
  say(box: string, text: string, query?: string): Promise<{ status: number; body: any }>;
  windowCookie(): Promise<string>;
  restart(between?: () => unknown): Promise<void>;
  stop(): Promise<void>;
}

// ---- board-sandbox.cts ----------------------------------------------------------

// what sandbox is asked for: the run.config.json beside the lanes (null writes none)
// and the seed
interface BoardSandboxOptions {
  config?: Record<string, unknown> | null;
  seed?: FixtureBoardSeed;
}
// a whole board's sandbox (sandbox): the folder (also the board's clone), its code
// and data, the fake tailscale's bin and state folders, the log folder, and every
// server a test started in it
interface BoardSandbox {
  outer: string;
  clone: string;
  app: string;
  data: string;
  bin: string;
  fake: string;
  logs: string;
  children: import("node:child_process").ChildProcess[];
}
// what the fake tailscale answers (setTailscale): its status, its Serve config and
// its controls, each written as its own json file
interface BoardSandboxTailscale {
  status?: Record<string, unknown>;
  serve?: Record<string, unknown>;
  control?: Record<string, unknown>;
}
// a sandbox server started by launch: the process, what it has printed so far and
// the sandbox it runs in
interface BoardSandboxRun {
  child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
  output: string;
  place: BoardSandbox;
}

// ---- phone-board-fixture.cts ----------------------------------------------------

// what boardState is asked for: how many cards, which seed, and the folder the
// lanes' projects are named under
interface PhoneBoardFixtureStateOptions {
  cards?: number;
  seed?: number;
  dir?: string;
}
// one invented card of boardState's board, as server.py keeps a card in state.json
interface PhoneBoardFixtureBox {
  id: string;
  bucket: string;
  title: string;
  reply: string;
  reply_full: string;
  reply_short: string;
  pending: unknown[];
  done: boolean;
  parked: boolean;
  replies: number;
  full_replies: number;
  reply_kind: string;
  reply_id: string;
  reply_ts: number;
  answered: { text: string; ts: number }[];
  state: string;
  hb: number;
  ball: string;
  ts: number;
  project: string;
  agent_ts: number;
  seen: number;
  turn_ts: number;
  testing: boolean;
}
// one lane's project on boardState's board: its id, its name and its folder
interface PhoneBoardFixtureProject {
  id: string;
  name: string;
  dir: string;
}
// boardState's whole board, as server.py keeps it in state.json: the cards, the
// agents' empty claims and queues, the counters, the lanes' projects and the tabs
interface PhoneBoardFixtureState {
  title: string;
  boxes: PhoneBoardFixtureBox[];
  inbox: string[];
  busy: Record<string, string | null>;
  claimed: Record<string, unknown[]>;
  busy_ts: Record<string, number>;
  ack: Record<string, unknown>;
  next_mid: number;
  next_bid: number;
  rev: number;
  ops: Record<string, unknown>;
  reply_variants_version: number;
  history_counts_version: number;
  projects: PhoneBoardFixtureProject[];
  tabs: { order: string[]; closed: string[] };
}
// what startBoard is asked for: the server.py source, the board's state, and more
// [from, to] patches to make in the source
interface PhoneBoardFixtureStartOptions {
  source?: string;
  state?: PhoneBoardFixtureState;
  extraPatches?: [string, string][];
}
// a server started on the board (startBoard): its address, its port, its code folder
// and how to stop it
interface PhoneBoardFixtureServer {
  origin: string;
  port: number;
  dir: string;
  stop(): Promise<void>;
}

// ---- phone-history-fixture.cts --------------------------------------------------

// the listeners card-report.js adds on the fake window or document, by event name
// (fixture): each is the page's own function, handed the fake event
type PhoneHistoryFixtureListeners = Record<string, ((event: any) => void)[]>;
// a timeout card-report.js set on the virtual clock: what it runs, and when
interface PhoneHistoryFixtureTimer {
  fn: () => void;
  at: number;
}
// an interval card-report.js set: what it runs, and every how many milliseconds
interface PhoneHistoryFixtureInterval {
  fn: () => void;
  ms: number;
}
// one beacon card-report.js sent through the fake navigator: the route and the
// json blob it carried
interface PhoneHistoryFixtureBeacon {
  url: string;
  body: Blob;
}
// how the fake receiver answers a /clientlog post (answer): a word ("saved",
// "throw", "v4", "timeout", "status" or another, which drops the batch), or a
// function of the request and the batch it carried whose result fetch answers
type PhoneHistoryFixtureAnswer = string | ((url: string, init: RequestInit, batch: any) => unknown);
// the incident history a fixture of the page named N hands back (history): the
// phone's (card-report.js's phoneHistory, as reports.d.ts types it) for the phone,
// whose reporter the fixture or its setup starts, and none for a page named otherwise.
// a name known only as a string (and the fixture read as ReturnType<typeof fixture>)
// is taken to be the phone's, which is what the tests reading history hold
type PhoneHistoryFixtureHistory<N extends string> = string extends N ? PhoneHistory : N extends "phone" ? PhoneHistory : undefined;
// card-report.js run in a vm with a fake window, document, navigator and clock
// (fixture), all but its history: the context, what was posted and beaconed, and
// the controls that move the clock and fire the page's events
interface PhoneHistoryFixtureParts {
  context: any;
  calls: any[];
  beacons: PhoneHistoryFixtureBeacon[];
  navigator: { onLine: boolean; sendBeacon(url: string, body: Blob): boolean };
  document: any;
  classes: Set<string>;
  fireDocument(name: string, value?: unknown): void;
  frames(): number;
  frame(time: number): void;
  now(value: number): void;
  answer(value: PhoneHistoryFixtureAnswer): void;
  tick(ms: number): void;
  intervals(): number[];
  hidden(value: boolean): void;
  fire(name: string, value?: unknown): void;
  run(): Promise<void>;
  mark(source?: string, detail?: Record<string, unknown>, retry?: boolean): Promise<MarkResult>;
}
// the phone's fixture (fixture() and fixture("phone")), with the phone's history
type PhoneHistoryFixture = PhoneHistoryFixtureParts & { history: PhoneHistory };

// ---- push-record-fixture.cts: the fake IndexedDB --------------------------------

// a request the fake IndexedDB answers a moment later (fakeIndexedDB): what it gave,
// or the error it failed with, and the handlers m-sw.js set on it
interface PushRecordFakeRequest {
  result?: unknown;
  error?: Error;
  onsuccess?: (event: { target: PushRecordFakeRequest }) => void;
  onerror?: (event: { target: PushRecordFakeRequest }) => void;
  onupgradeneeded?: (event: { target: PushRecordFakeRequest }) => void;
}
// the fake's one store as a transaction hands it out: add, getAll, getAllKeys and
// delete, each a request
interface PushRecordFakeObjectStore {
  add(row: Record<string, unknown>): PushRecordFakeRequest;
  getAll(): PushRecordFakeRequest;
  getAllKeys(): PushRecordFakeRequest;
  delete(key: number): PushRecordFakeRequest;
}
// a transaction on the fake: its requests still running, whether it is over, the
// handler m-sw.js set for its end, and its store
interface PushRecordFakeTransaction {
  pending: number;
  done: boolean;
  oncomplete?: (event: { target: PushRecordFakeTransaction }) => void;
  objectStore?: () => PushRecordFakeObjectStore;
}
// a store the fake keeps: its key path, the next key it gives, and its rows by key
interface PushRecordFakeStore {
  key: string;
  next: number;
  rows: Map<number, any>;
}
// a database the fake keeps: its stores by name
interface PushRecordFakeDatabase {
  stores: Map<string, PushRecordFakeStore>;
}
// the fake IndexedDB (fakeIndexedDB): whether every open fails, how many opens it
// was asked for, the open the worker calls, and the rows it has kept
interface PushRecordFakeIndexedDB {
  fail: boolean;
  opens: number;
  open(name: string): PushRecordFakeRequest;
  rows(store?: string, name?: string): any[];
}

// ---- push-record-fixture.cts: the worker ---------------------------------------

// how the fake board answers the worker (loadWorker's net, and the harness's board):
// GET /auth/check given the request, and POST /clientlog given its parsed body and
// the request; each a response the worker reads, or a throw
interface PushRecordFakeBoard {
  auth(init: RequestInit): unknown;
  log(body: any, init: RequestInit): unknown;
}
// what loadWorker is asked for: the fake IndexedDB, the fake board's answers, the
// worker's clock, no IndexedDB at all, a step each notification waits on (a throw
// refuses it), and the random bytes the worker's crypto hands back
interface PushRecordWorkerOptions {
  idb?: PushRecordFakeIndexedDB;
  net?: Partial<PushRecordFakeBoard>;
  clock?: { now: number };
  noIndexedDB?: boolean;
  shouldShow?: (title: string, options: NotificationOptions) => unknown;
  random?: ArrayLike<number>;
}
// an event the harness hands one of the worker's handlers: the fields the test gave,
// and waitUntil, which keeps the event open until the promise settles
interface PushRecordWorkerEvent {
  [field: string]: unknown;
  waitUntil(promise: Promise<unknown>): void;
}
// the windows the worker finds and what opening one does, for a tapped notification:
// matchAll's answer, openWindow's answer, and what each was asked
interface PushRecordFakeWindows {
  all(options: { type?: string; includeUncontrolled?: boolean }): Promise<unknown[]>;
  open(target: string): Promise<unknown>;
  asked: unknown[];
  opened: string[];
}
// the worker's global scope (loadWorker): the timeout signal, the fake fetch and
// caches, self with its registration and clients, the IndexedDB and crypto when
// given, and the plain globals m-sw.js reads, handed through as they are
interface PushRecordWorkerContext {
  [global: string]: unknown;
  AbortSignal: { timeout(ms: number): AbortSignal };
  fetch(url: string, init?: RequestInit): Promise<unknown>;
  caches: { keys(): Promise<string[]>; open(name: string): Promise<{ addAll(urls: string[]): Promise<void> }> };
  self: {
    location: { origin: string };
    addEventListener(type: string, fn: (event: PushRecordWorkerEvent) => void): void;
    skipWaiting(): void;
    registration: { showNotification(title: string, options: NotificationOptions): Promise<void> };
    clients: {
      claim(): Promise<void>;
      matchAll(options: { type?: string; includeUncontrolled?: boolean }): Promise<unknown[]>;
      openWindow(target: string): Promise<unknown>;
    };
  };
  indexedDB?: PushRecordFakeIndexedDB;
  crypto?: { getRandomValues(bytes: Uint8Array): Uint8Array };
}
// m-sw.js run against the fakes (loadWorker): events to hand it, what it showed,
// asked and logged, and the fakes themselves for a test to change
interface PushRecordWorker {
  dispatch(type: string, event?: Record<string, unknown>): Promise<void>;
  push(payload?: Record<string, unknown>): Promise<void>;
  click(box?: string, notification?: Record<string, unknown>): Promise<void>;
  closed: { n: number };
  shown: { title: string; options: any }[];
  calls: { url: string; init: RequestInit }[];
  order: string[];
  deadlines: number[];
  idb: PushRecordFakeIndexedDB;
  clock: { now: number };
  board: PushRecordFakeBoard;
  logged(): any[];
  handlers: Record<string, (event: PushRecordWorkerEvent) => void>;
  windows: PushRecordFakeWindows;
}

// ---- push-record-fixture.cts: the page's start-up check ------------------------

// what the phone has, for startPage: the notification permission, service worker
// support, the subscription, PushManager, an active worker, a controller, a
// registration already held, and the page's clock
interface PushRecordPageOptions {
  permission?: "granted" | "denied" | "default" | "unsupported";
  worker?: boolean | "none";
  subscription?: "yes" | "no" | "throws";
  pushManager?: boolean;
  active?: boolean;
  controller?: boolean;
  registered?: boolean;
  clock?: { now: number };
}
// the listeners the start-up check adds on the fake window or document, by event name
type PushRecordPageListeners = Record<string, ((event: any) => void)[]>;
// the fake navigator the start-up check reads: its service worker, when supported
interface PushRecordPageNavigator {
  serviceWorker?: { controller: object | null; getRegistration(): Promise<object | undefined> };
}
// the start-up check's vm context (startPage): the page's globals, and reportNotice,
// which the fixture sets to keep what the check reports
interface PushRecordPageContext {
  [global: string]: any;
  reportNotice?: (report: unknown) => void;
}
// m.html's start-up check run against the fake browser (startPage): what it reported
// and posted to the worker, how often it asked, and the controls that fire the page's
// events
interface PushRecordPage {
  reports: any[];
  posted: any[];
  asked: { registration: number; subscription: number };
  address: string;
  clock: { now: number };
  settle(): Promise<void>;
  fire(name: string, value?: unknown): void;
  visible(): void;
  hide(): void;
  listeners(): { window: string[]; document: string[] };
}

// ---- limits-fixture.cts ---------------------------------------------------------

// one window of a Codex limit as the app server hands it over (windowOf): the share
// used, the window's length in minutes and when it resets, in epoch seconds
interface LimitsFixtureWindow {
  usedPercent: number;
  windowDurationMins: number;
  resetsAt: number;
}
// one bucket of Codex limits (codexReply): its id, its two windows (null when the
// bucket has none) and the plan
interface LimitsFixtureSnapshot {
  limitId: string;
  limitName: null;
  primary: LimitsFixtureWindow | null;
  secondary: LimitsFixtureWindow | null;
  credits: null;
  planType: string;
}
// the result of account/rateLimits/read (codexReply): the account's own bucket, and
// every bucket by its id
interface LimitsFixtureCodexReply {
  rateLimits: LimitsFixtureSnapshot;
  rateLimitsByLimitId: Record<string, LimitsFixtureSnapshot>;
}
// how the fake codex behaves (installCodex): "ok" answers, "error" refuses the
// limits read, "hang" never answers
type LimitsFixtureCodexMode = "ok" | "error" | "hang";
// what installCodex is asked for: the limits read's result and how the fake behaves
interface LimitsFixtureCodexOptions {
  reply?: LimitsFixtureCodexReply;
  mode?: LimitsFixtureCodexMode;
}
// what installCopy is asked for besides: the folder whose agent_operator/agents/codex
// holds the pinned lockfile, the person's answers at setup, and a stamp to write in
// place of the right one
interface LimitsFixtureCopyOptions extends LimitsFixtureCodexOptions {
  code?: string;
  chosen?: { claude: boolean; codex: boolean } | null;
  stamp?: string | null;
}
// a fake codex in a bin folder (installCodex): what it answers, how, and after how
// long, and what it was asked: its starts, their pids and the methods called, and
// the folder it and its state files are in
interface LimitsFixtureCodex {
  setReply(value: LimitsFixtureCodexReply): void;
  setMode(value: LimitsFixtureCodexMode): void;
  setDelay(seconds: number): void;
  starts(): number;
  pids(): number[];
  calls(): string[];
  reset(): void;
  folder: string;
}
// one window of a Codex session log's limits (logLine): used percent, window minutes,
// resets at
type LimitsFixtureLogWindow = [used: number, minutes: number, resets: number];
// what serve is asked for: a fake codex as Facilitator's own copy, the claude-limits.json the board
// holds, the log level, and the seconds between two asks of Codex
interface LimitsFixtureServeOptions {
  codex?: LimitsFixtureCopyOptions | null;
  claude?: Record<string, unknown> | null;
  level?: string;
  every?: number;
}
// a board of its own on a spare port (serve): its folders, its server once started,
// its operator folder (data/operator) and its fake codex, its address and files, and
// the calls a test makes on it
interface LimitsFixtureBoard {
  dir: string;
  home: string;
  bin: string;
  operator: string;
  child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null;
  codex: LimitsFixtureCodex | null;
  origin: string;
  claudeFile: string;
  cacheFile: string;
  start(): Promise<LimitsFixtureBoard>;
  stop(): Promise<void>;
  get(route: string): Promise<{ status: number; body: any }>;
  limits(): Promise<any>;
  logLines(): string[];
  remove(): Promise<void>;
}

// ---- installer-sandbox.cts ------------------------------------------------------

// what the throwaway machine has, for sandbox: what the agent download does, which python3, how uv is got, what the fake venv and uv say they are, a fake
// node and npm, a step that hangs, a step that fails, and a fake Homebrew
interface InstallerSandboxOptions {
  // what the stand-in for the operator's agent download does (see sandbox)
  download?: "ready" | "fails" | "unsigned" | "counts";
  python?: "system" | "missing" | "old" | "apple";
  uv?: "present" | "curl" | "curl-tampered" | "curl-fails" | "curl-empty" | "absent";
  venvPython?: string;
  uvVersion?: string;
  // a uv on PATH as well, saying this version and logging as "path-uv", as
  // Homebrew's old uv would sit there beside the one uv's own installer puts in
  // the home folder
  pathUv?: string;
  node?: boolean;
  hang?: "" | "sync" | "python";
  fail?: "" | "python";
  brew?: boolean;
}
// one answer on the pseudo terminal (terminal, commandTerminal): the text to wait
// for, then the keys to send
type InstallerSandboxStep = [wait: string, keys: string];
// how a piped run ended: its exit code and its output and errors together
interface InstallerSandboxRun {
  code: number;
  text: string;
}
// how a run on the pseudo terminal ended: its exit code (-9 when it ran out of time),
// what the terminal showed, and the steps never sent
interface InstallerSandboxTerminalRun extends InstallerSandboxRun {
  unsent: InstallerSandboxStep[];
}
// a throwaway home and checkout (sandbox): its folders, the environment every run
// gets, the fakes' calls, and the runs of install.sh and of the facilitator command
interface InstallerSandbox {
  dir: string;
  home: string;
  repo: string;
  app: string;
  data: string;
  tools: string;
  env: { HOME: string; SHELL: string; TERM: string; LANG: string; PATH: string };
  calls(): Promise<string[]>;
  clean(): Promise<void>;
  has(file: string): Promise<boolean>;
  piped(args?: string[], options?: { answers?: string; input?: string }): Promise<InstallerSandboxRun>;
  terminal(steps: InstallerSandboxStep[], args?: string[], options?: { color?: boolean; answers?: string }): Promise<InstallerSandboxTerminalRun>;
  commandPiped(args: string[]): Promise<InstallerSandboxRun>;
  commandTerminal(args: string[], steps: InstallerSandboxStep[], options?: { color?: boolean }): Promise<InstallerSandboxTerminalRun>;
}

// ---- fixture.mts (the card snooze fixture of snooze.test.mts) --------------------

// the virtual clock (makeClock): the time in milliseconds and seconds, its timers,
// and the turns that run every timer due on the way
interface SnoozeFixtureClock {
  readonly ms: number;
  readonly sec: number;
  setTimeout(fn: () => void, delay?: number): number;
  clearTimeout(id: number): void;
  advance(by: number): Promise<void>;
  settle(): Promise<void>;
}
// one timer on the virtual clock: when it runs, and what
interface SnoozeFixtureTimer {
  at: number;
  fn: () => void;
}
// the small DOM's element (newEl): its data, its children and parent, its classes,
// the calls a page makes that it ignores (so each argument may be left out), and
// text that, written, throws its children away as the DOM's own does
interface SnoozeFixtureElement {
  dataset: Record<string, string>;
  children: SnoozeFixtureElement[];
  parentNode: SnoozeFixtureElement | null;
  classList: {
    add(...c: string[]): void;
    remove(...c: string[]): void;
    contains(c: string): boolean;
    toggle(c: string, on?: boolean): boolean;
  };
  appendChild(n: SnoozeFixtureElement): SnoozeFixtureElement;
  setAttribute(name?: string, value?: string): void;
  removeAttribute(name?: string): void;
  addEventListener(type?: string, fn?: (event: any) => void): void;
  querySelector(selector?: string): null;
  textContent: string;
  className: string;
}
// the page's localStorage in the sandbox (makeStorage)
interface SnoozeFixtureStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: unknown): void;
  removeItem(k: string): void;
}
// a card on the invented board, as makeBoard keeps it before its shown state is
// worked out (shownState reads these)
interface SnoozeFixtureCardFields {
  id: string;
  title: string;
  project: string;
  bucket: string;
  done: boolean;
  parked: boolean;
  replies: number;
  seen: number;
  agentTs: number;
  ts: number;
  pending: { text: string; ts: number }[];
  ball: string;
}
// a card on the invented board with its shown state (makeBoard's boxes)
interface SnoozeFixtureCard extends SnoozeFixtureCardFields {
  state: string;
}
// a card a test gives makeBoard (openPage's cards): its id, title and lane, and any
// field it sets over the defaults
type SnoozeFixtureCardSeed = Pick<SnoozeFixtureCardFields, "id" | "title" | "project"> & Partial<SnoozeFixtureCardFields>;
// a rule for the requests to one path (board.drop, board.mute): the path, and how many
// more times it holds (for ever when left out)
interface SnoozeFixtureRule {
  path: string;
  times?: number;
}
// a refusal (board.refuse): a rule that answers its status and never applies
interface SnoozeFixtureRefusal extends SnoozeFixtureRule {
  status: number;
}
// a one-shot answer (board.answers): the path, the status and body it answers, an
// answer that will not parse, and whether the board still acts (apply: false, not)
interface SnoozeFixtureAnswer {
  path: string;
  status?: number;
  body?: unknown;
  broken?: boolean;
  apply?: boolean;
}
// one request as it was made (board.log, board.asked): its path and query, its method,
// when it was made and delivered, and what the board answered
interface SnoozeFixtureRequest {
  path: string;
  params: Record<string, string>;
  method: string;
  at: number;
  delivered: number | null;
  answer: unknown;
  status: number;
}
// what the board's handlers answer (route, fetchSync): a status and a json body
type SnoozeFixtureRouteAnswer = [status: number, body: Record<string, unknown>];
// what the pages hand the board's fetch: the method, the body, the cache mode, and the
// sandbox's timeout signal, which carries the moment it gives up
interface SnoozeFixtureFetchInit {
  method?: string;
  body?: unknown;
  cache?: string;
  signal?: { deadlineAt?: number };
}
// the board's answer to a fetch: its status and its json
interface SnoozeFixtureResponse {
  ok: boolean;
  status: number;
  json(): Promise<any>;
}
// the invented board (makeBoard): its cards and log, the delays and faults a test
// sets, its ordering record, and the calls on it
interface SnoozeFixtureBoard {
  rev: number;
  boxes: SnoozeFixtureCard[];
  log: SnoozeFixtureRequest[];
  delays: Record<string, number>;
  delayQueue: Record<string, number[]>;
  refuse: SnoozeFixtureRefusal | null;
  drop: SnoozeFixtureRule | null;
  mute: SnoozeFixtureRule | null;
  answers: SnoozeFixtureAnswer[];
  parkOrder: Record<string, { seq: number; at: number }>;
  carryNow: boolean;
  box(id: string): SnoozeFixtureCard | undefined;
  send(id: string, text: string): SnoozeFixtureCard;
  remove(id: string): void;
  asked(path: string): SnoozeFixtureRequest[];
  fetchSync(url: string, body?: unknown): SnoozeFixtureRouteAnswer;
  fetch(url: string, init?: SnoozeFixtureFetchInit): Promise<SnoozeFixtureResponse>;
}
// the board while makeBoard builds it: its fetch is the last thing set
type SnoozeFixtureBoardBuilding = Omit<SnoozeFixtureBoard, "fetch"> & Partial<Pick<SnoozeFixtureBoard, "fetch">>;
// the shared helper's sandbox as loadLogic makes it: the clock's timers, the timeout
// signal and the markdown renderer it hands in, and the other globals a page
// declares, handed through as they are
interface SnoozeFixtureSandbox {
  [global: string]: unknown;
  setTimeout(fn: () => void, ms?: number): number;
  clearTimeout(id: number): void;
  AbortSignal: { timeout(ms: number): { deadlineAt: number } };
  CardMarkdown: { render(t: unknown): string };
}
// the sandbox once card-logic.js has run in it (loadLogic): the helper's globals, the
// two pools the page models list, and the hooks the page models set
interface SnoozeFixtureContext {
  [global: string]: any;
  viewPool(state: unknown): { id: string }[];
  poolOf(state: unknown): { id: string }[];
  select(id: string): void;
  reportProblem: ((what: string, err: any) => void) | null;
}
// a reading as the page models draw it: its cards, each with its id
interface SnoozeFixtureReading {
  boxes: { id: string }[];
}
// the phone's elements for one card (makePhone's els entries)
interface SnoozeFixturePhoneCard {
  box: SnoozeFixtureElement;
  meta: SnoozeFixtureElement;
  reply: SnoozeFixtureElement;
  titleEl: SnoozeFixtureElement;
}
// the desktop's elements for one card (makeDesktop's els entries): the note element
// is a child of the meta box
interface SnoozeFixtureDesktopCard {
  box: SnoozeFixtureElement;
  meta: SnoozeFixtureElement;
  metaNote: SnoozeFixtureElement;
  toc: SnoozeFixtureElement;
}
// m.html's pass over a reading (makePhone): what it lists and shows, its readings and
// failures, and the taps and looks a test makes
interface SnoozeFixturePhonePage {
  list: string[];
  view: string;
  problems: string[];
  lastRev: number | null;
  reads: number;
  fails: number;
  poll(): Promise<void | null>;
  pollNow(ms?: number): Promise<void | null>;
  tap(id: string): unknown;
  card(id: string): SnoozeFixturePhoneCard | undefined;
  classes(id: string): string[] | null;
  parked(id: string): boolean;
  waiting(id: string): boolean;
  note(id: string): string;
  setView(v: string): void;
  select(id: string): void;
  selected(): string | null;
}
// the phone page while makePhone builds it: the fields it starts with, then its calls
type SnoozeFixturePhonePageBuilding = Pick<SnoozeFixturePhonePage, "list" | "view" | "problems" | "lastRev" | "reads" | "fails"> & Partial<SnoozeFixturePhonePage>;
// index.html's pass (makeDesktop): each card's section, the order and list once a
// reading is drawn, its readings and failures, and the taps and looks a test makes
interface SnoozeFixtureDesktopPage {
  sections: Record<string, string>;
  problems: string[];
  reads: number;
  fails: number;
  order?: string[];
  list?: string[];
  poll(): Promise<void>;
  pollNow(ms?: number): Promise<void>;
  tap(id: string): unknown;
  tapMini(id: string): unknown;
  card(id: string): SnoozeFixtureDesktopCard | undefined;
  parked(id: string): boolean;
  waiting(id: string): boolean;
  note(id: string): string;
  section(id: string): string | undefined;
  toc(id: string): string | null;
}
// the desktop page while makeDesktop builds it: the fields it starts with, then its calls
type SnoozeFixtureDesktopPageBuilding = Pick<SnoozeFixtureDesktopPage, "sections" | "problems" | "reads" | "fails"> & Partial<SnoozeFixtureDesktopPage>;
// the page models by the kind openPage is asked for
interface SnoozeFixturePages {
  phone: SnoozeFixturePhonePage;
  desktop: SnoozeFixtureDesktopPage;
}
// one page ready to tap (openPage): the clock, the board, the helper's context and
// the page model of the kind asked for
interface SnoozeFixtureOpened<K extends keyof SnoozeFixturePages> {
  clock: SnoozeFixtureClock;
  board: SnoozeFixtureBoard;
  ctx: SnoozeFixtureContext;
  page: SnoozeFixturePages[K];
}
