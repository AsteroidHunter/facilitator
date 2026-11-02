// types for the board's tests of batch s4, global, types only

// the job password-app-env.test hands its pseudo-terminal driver (job, DRIVER): the
// command and its words, its folder, its environment, and each step as [text to wait
// for, keys to send]
interface PasswordAppEnvJob {
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  steps: [string, string][];
}
// what password-app-env.test's pseudo-terminal driver prints (typed): the command's
// exit code and the steps it never got to send
interface PasswordAppEnvDriven {
  code: number;
  unsent: [string, string][];
}
// one answer omni-art-cache.test's request reads off its own socket: the status, the
// headers and the body's bytes exactly as they came
interface OmniArtCacheAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  bytes: Buffer;
}
// one answer reply-variants.test's request reads whole over node:http: its status,
// whether that is a 2xx, its headers and its body as text
interface ReplyVariantsResponse {
  status: number | undefined;
  ok: boolean;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// the page's localStorage in quick-notes.test's realm (storage): the map it keeps,
// and the three calls a page makes on it
interface QuickNotesStorage {
  map: Map<string, string>;
  getItem(k: string): string | null;
  setItem(k: string, v: unknown): void;
  removeItem(k: string): void;
}
// what quick-notes.test makes card-logic.js's quickNoteSession with (newSession): the
// realm's fetch, a storage, the board's cards, and node's timer
interface QuickNotesSessionDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage: QuickNotesStorage;
  boxes: () => BoardBox[];
  schedule: (fn: () => void, ms: number) => NodeJS.Timeout;
  cancel: (id: NodeJS.Timeout) => void;
}
// the sandbox quick-notes.test runs card-logic.js in (logicRealm): the frame timer,
// the storage and the fetch it hands in, the window's listener the page test adds,
// the session card-logic.js defines, and the other globals, handed through as they are
interface QuickNotesLogicSandbox {
  [global: string]: any;
  requestAnimationFrame(fn: () => void): NodeJS.Timeout;
  localStorage: QuickNotesStorage;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  addEventListener?(type: string, fn: (event: any) => void): void;
  quickNoteSession?(deps: QuickNotesSessionDeps): any;
}
// the listeners on quick-notes.test's small dom, by event name (smallDom): each is the
// page's own function, handed the fake event
type QuickNotesListeners = Record<string, ((event: any) => void)[]>;
// where an element of quick-notes.test's small dom stands (smallDom's rect): a test
// that places one gives its left, top and size only
interface QuickNotesSmallRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right?: number;
  bottom?: number;
}
// an element's classList in quick-notes.test's small dom (smallDom's classList)
interface QuickNotesSmallClassList {
  add(...c: string[]): void;
  remove(...c: string[]): void;
  contains(c: string): boolean;
  toggle(c: string, force?: boolean): boolean;
}
// an element of quick-notes.test's small dom (smallDom's Node): its tag, children,
// parent, listeners, attributes and look, the words it holds, where it stands, the
// glides it was asked for, and the few calls the quick note makes on it
interface QuickNotesSmallNode {
  tagName: string;
  children: QuickNotesSmallNode[];
  parentNode: QuickNotesSmallNode | null;
  listeners: QuickNotesListeners;
  attributes: Record<string, string>;
  dataset: Record<string, string>;
  style: Record<string, string>;
  hidden: boolean;
  value: string;
  own: string;
  classes: Set<string>;
  rect: QuickNotesSmallRect;
  glides?: { frames: any[]; timing: unknown }[];
  selectionStart?: number;
  selectionEnd?: number;
  placeholder?: string;
  className: string;
  readonly classList: QuickNotesSmallClassList;
  textContent: string;
  appendChild(child: QuickNotesSmallNode): QuickNotesSmallNode;
  append(...nodes: QuickNotesSmallNode[]): void;
  insertBefore(child: QuickNotesSmallNode, ref: QuickNotesSmallNode): QuickNotesSmallNode;
  contains(node: QuickNotesSmallNode | null): boolean;
  readonly isConnected: boolean;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  addEventListener(type: string, fn: (event: any) => void): void;
  getBoundingClientRect(): QuickNotesSmallRect;
  animate(frames: any[], timing: unknown): { finished: Promise<void> };
  setSelectionRange(a: number, b: number): void;
  focus(): void;
  blur(): void;
}
// the document of quick-notes.test's small dom (smallDom's doc): its listeners, the
// element holding the keys, its body and size, and the calls the quick note makes
interface QuickNotesSmallDocument {
  listeners: QuickNotesListeners;
  activeElement: QuickNotesSmallNode | null;
  body: QuickNotesSmallNode;
  documentElement: { clientWidth: number; clientHeight: number };
  createElement(tag: string): QuickNotesSmallNode;
  addEventListener(type: string, fn: (event: any) => void): void;
  getElementById(id: string): null;
  querySelector(selector: string): null;
  querySelectorAll(selector: string): QuickNotesSmallNode[];
}
// one of a lane's two folders as /navfiles names it (pastureland-owner-hard-cut.test,
// server.py _get_navfiles): the folder's name, the tab it answers to and whether it exists
interface PasturelandOwnerNavRoot {
  root: string;
  kind: string;
  exists: boolean;
}
// one child of the folder /navfiles lists (pastureland-owner-hard-cut.test, server.py
// _nav_entry): its name and type, whether it can be opened and why not, and a file's
// extension, size and stamp
interface PasturelandOwnerNavEntry {
  name: string;
  type: "dir" | "file" | "other";
  avail: boolean;
  reason?: string;
  ext?: string;
  size?: number;
  mtime?: string;
}
// a route's json answer as pastureland-owner-hard-cut.test's api reads it: /state's
// cards and /navfiles' folders and listing where the route gives them, and any other field
interface PasturelandOwnerAnswer {
  boxes?: BoardBox[];
  roots?: PasturelandOwnerNavRoot[];
  entries?: PasturelandOwnerNavEntry[];
  [field: string]: any;
}
// one push the stub push service of push-routes.test received (pushes): the path it
// was sent to, its headers and its encrypted body
interface PushRoutesPush {
  path: string;
  headers: import("node:http").IncomingHttpHeaders;
  body: Buffer;
}
// one phone's push subscription as server.py keeps it in state.json (push-routes.test,
// _post_push_subscribe): its endpoint, its keys, when it was stored and the sign-in it
// was made under
interface PushRoutesSubscription {
  endpoint: string;
  keys: { p256dh?: string; auth?: string };
  ts: number;
  session: string;
}
// state.json as push-routes.test's stateFile reads it, once a phone has subscribed: the
// subscriptions, the last push that worked (null before one has) and the rest of the board
interface PushRoutesSavedState {
  push_subs: PushRoutesSubscription[];
  push_last_ok: { ts: number; host: string } | null;
  [field: string]: unknown;
}
// a card of the phone's reading as operation-ids.test reads it: the phone's card, and
// the fields of the desktop's card it checks the phone's reading leaves out
interface OperationIdsPhoneCard extends PhoneBox {
  [field: string]: unknown;
}
// the phone's reading (/m/state) as operation-ids.test reads it, its cards as above
interface OperationIdsPhoneState extends PhoneState {
  boxes?: OperationIdsPhoneCard[];
}
// node's http server, named so an interface can extend it (onboarding.test)
type OnboardingTestHttpServer = import("node:http").Server;
// the server onboarding.test's fake PostHog and refusingPort bind to a loopback port
// before they read its address: bound to a port, its address is the port's, never a
// pipe's name
interface OnboardingTestBoundServer extends OnboardingTestHttpServer {
  address(): import("node:net").AddressInfo;
}
// the board's answer to onboarding.test's frameOpen, the onboarding asked for as a
// frame's document: its status, its headers and its body as text
interface OnboardingTestFrameAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// the answers the onboarding's questions fill, as onboarding.test's vm runs hand the
// page its profile (finishWith, moves): each a string, or null when not given
type OnboardingTestAnswers = Partial<Pick<ProfileAnswer, "name" | "email" | "work">>;
// one of the onboarding's questions (onboarding.html QUESTIONS, read by onboarding.test):
// the field its answer fills, its ask, what a correction calls the answer, the line an
// empty send is asked again with, its check, and the choices and note a question may give
interface OnboardingTestQuestion {
  field: string;
  ask: string;
  noun: string;
  empty: string;
  check?: (text: string) => string;
  choices?: string[];
  note?: string;
}
// the onboarding card onboarding.test's sendOn hands the page's sendFrom: its one page
// with the field its question fills, the answers on their way, the line a refused send
// is asked again with and the page it is on, and the card's elements
interface OnboardingTestQuestionCard {
  pages: { field: string }[];
  pending: unknown[];
  asking: string | null;
  askingAt: number | null;
  el: { ta: { value: string }; tick(): void; metaNote: object };
}
// what onboarding.test's sendOn hands back: whether the page's sendFrom took the send,
// what the stubs around it recorded, the card, and the page's questions
interface OnboardingTestSent {
  sent: boolean;
  calls: unknown[][];
  card: OnboardingTestQuestionCard;
  QUESTIONS: OnboardingTestQuestion[];
}
// what onboarding.test's finishWith hands back: what the stubs recorded (each call's
// name and the page's arguments), the onboarding card, whether the run ended, and the
// line a question's empty send is asked again with
interface OnboardingTestFinished {
  calls: any[][];
  onboard: { asking: string | null; askingAt: number | null };
  finished: boolean;
  empty(field: string): string;
}
// where a keydown lands in onboarding.test's done chord test: the page or a field, each
// with the closest the page's handler asks and the blur it may call
interface OnboardingTestTarget {
  closest(sel: string): OnboardingTestTarget | null;
  blur(): void;
}
// one of the onboarding's cards (onboarding.html CARDS, read by onboarding.test): its id
// and title, its words, its questions, the key line it goes on with, whether it ends
// the run, and lights, which no card has any more
interface OnboardingTestCardSpec {
  id: string;
  title: string;
  say?: string;
  questions?: OnboardingTestQuestion[];
  next?: string;
  closing?: boolean;
  lights?: unknown;
}
// what the onboarding's card words leave on a vm's global in onboarding.test (its
// Object.assign(this, ...)): the cards, the marks, and the lines the cards are made of
interface OnboardingTestCardWords {
  CARDS: OnboardingTestCardSpec[];
  MARK: Record<string, string>;
  HI: string;
  BLURB: string;
  WELCOME: string;
  NEXT: string;
  FINISH: string;
  PHONE_APP: string;
  NEXT_PHONE: string;
}
// a stand-in for a node of a card's reply that the page's chipKeys reads
// (onboarding.test): a bold key's name or the words between two, and the node before it
interface OnboardingTestChipNode {
  nodeType: number;
  nodeName?: string;
  textContent?: string;
  data?: string;
  previousSibling: OnboardingTestChipNode | null;
}
// the stand-in frame the board's onboarding gate makes (onboarding.test's gate): its
// fields as the gate sets them, whether it was faded away, its listeners by event,
// whether it was removed, and its window and document
interface OnboardingTestFrame {
  id: string;
  title: string;
  src: string;
  classList: { add(c: string): void };
  gone?: boolean;
  events: Record<string, () => void>;
  removed: boolean;
  contentWindow: { focus(): void };
  contentDocument: null;
  addEventListener(type: string, fn: () => void): void;
  remove(): void;
}
// a timeout the board's onboarding gate set on onboarding.test's clock: what it runs,
// when, and whether it was cleared or has run
interface OnboardingTestTimer {
  fn: () => void;
  at: number;
  cleared?: boolean;
  ran?: boolean;
}
// the window onboarding.test's gate runs the board's onboarding gate in: the document,
// the flag, the origin and clock, the timers and listeners, and the board's moves to
// its home page and tabs
interface OnboardingTestGateWindow {
  document: { body: { inert: boolean } };
  globalThis: { BOARD_ONBOARDING: boolean };
  location: { origin: string };
  Date: { now(): number };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  addEventListener(type: string, fn: (event: any) => void): void;
  removeEventListener(type: string): void;
  FOCUS: boolean;
  LOCKED: string | null;
  homeOpen: boolean;
  setHome(on: boolean): void;
  setTab(id: string): void;
  reopenTab(id: string): void;
  leaveOnboarding(open: () => void): void;
}
// what onboarding-skill.test's laneDirs is handed (fixture): the sandbox, the board's
// code folder and the two project folders the lanes may be given
interface OnboardingSkillFolders {
  outer: string;
  app: string;
  project: string;
  second: string;
}
// one lane of the run.config.json onboarding-skill.test's fixture writes: its owner and
// its folder
interface OnboardingSkillLane {
  owner: string;
  dir: string;
}
// one answer onboarding-skill.test's raw request reads off the board's own port: its
// status, its headers and its body as text
interface OnboardingSkillRawAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// one message typed in a card's widget, as the card's agent is handed it (server.py
// _widget_entry), read by onboarding-skill.test from wait --reply's answer
interface OnboardingSkillWidgetMessage {
  from: "widget";
  widget: string;
  about: string;
  text: string;
  ts: number;
}
// wait --reply's answer when something new came first (onboard.py, read by
// onboarding-skill.test): "fresh", the card, its new messages, and the messages typed
// in its widget when there are any
interface OnboardingSkillFreshAnswer {
  status: string;
  box: string;
  messages: string[];
  widget_messages?: OnboardingSkillWidgetMessage[];
}
// one queued message of a card in state.json (server.py's box["pending"]), as
// send-by-agent.test reads it: its number, words and time, where it was typed, who
// sent it when it was not the reader, and the operation it came under
interface SendByAgentStoredMessage extends MessageSender {
  mid: number;
  text: string;
  ts: number;
  via?: string;
  op?: string;
}
// a card in state.json, as send-by-agent.test reads it: its id and its queued messages
interface SendByAgentStoredCard {
  id: string;
  pending: SendByAgentStoredMessage[];
}
// one answer send-by-agent.test's call reads off the phone's door: its status, its
// headers and its body as text
interface SendByAgentAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
