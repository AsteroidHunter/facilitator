// types for the board's tests of batch p3, global, types only

// the listeners the last breath block and card-report.js add on the fake window or
// document of phone-last-breath.test.cts, by event name (page's listen and fire)
type PhoneLastBreathListeners = Record<string, ((event: any) => void)[]>;
// the fake localStorage of phone-last-breath.test.cts, over a map two pages can share
interface PhoneLastBreathStorage {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): boolean;
}
// a timer the last breath block or the reporter set in phone-last-breath.test.cts
// (setInterval): what it runs, and every how many milliseconds
interface PhoneLastBreathTimer {
  fn: () => void;
  ms: number;
}
// one page load of phone-last-breath.test.cts (page): the vm context and its fake
// document, the stored record and how often it was written, the timers, and the hands
// that move the page: ticks, taps and keys, hides and shows, and what it sent
interface PhoneLastBreathPage {
  context: import("node:vm").Context;
  document: { hidden: boolean; addEventListener: (name: string, fn: (event: any) => void) => number };
  record(): any;
  writes(): number;
  breath(): PhoneLastBreathTimer[];
  watch(): PhoneLastBreathTimer[];
  tick(): void;
  watchTick(): void;
  touch(name: string, event?: object): void;
  sentNow(): any[];
  sentBatches(): any[];
  run(code: string): any;
  hide(): void;
  show(): void;
  pagehide(): void;
  windowEvent(name: string, event: object): void;
  slow(): Promise<any[]>;
}

// node's http server, named so an interface can extend it (freePort in
// phone-keyboard.test.cts, phone-motion.test.cts, phone-nearby-cards.test.cts and
// phone-new-card-first.test.cts)
type PhonePageHttpServer = import("node:http").Server;
// the server those phone page tests' freePort binds to a tcp port before it reads its
// address: bound to a port, its address is the port's, never a pipe's name
interface PhonePagePortProbe extends PhonePageHttpServer {
  address(): import("node:net").AddressInfo;
}
// the copied board's server.py a phone page test spawns, its output piped and read
// (child in phone-keyboard, phone-launch-screen, phone-motion, phone-nearby-cards and
// phone-new-card-first)
type PhonePageServerChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// the fake document the title catcher of phone-new-card-title.test.cts runs over
// (catcher): the element with the focus, the catcher field by its id, and the
// insertText command the name's hand-off types with
interface PhoneNewCardTitleCatcherDocument {
  activeElement: object;
  getElementById(id: string): object | null;
  execCommand(name: string, ui: unknown, text: string): boolean;
}
// the title catcher's three functions as m.html declares them, handed back from the
// vm by phone-new-card-title.test.cts (catcher): the tap's focus, the let go on a
// miss, and the hand-off to the drawn card's name (its els entry)
interface PhoneNewCardTitleCatcherApi {
  catchTitle(): void;
  letGoTitleCatch(): void;
  handOffTitleCatch(card: { titleEl: object }): void;
}

// the browser's EventSource as the line probe of phone-line-probe.test.cts sees it
// (eventSources): the address asked for, its state, whether it was closed, the
// handlers the probe sets on it, and the board's side: open, say a line, fail
interface PhoneLineProbeSource {
  url: string;
  readyState: number;
  closed: boolean;
  onopen?: (event: object) => void;
  onmessage?: (event: { data: string }) => void;
  onerror?: (event: object) => void;
  close(): void;
  open(): void;
  say(line: { rev: number; quiet: string }): void;
  fail(closed?: boolean): void;
}
// the listeners the line probe and card-report.js add on the fake document or window
// of phone-line-probe.test.cts (world) and phone-line-reports.test.cts (phone), by
// event name (on and fire)
type PhoneLineProbeListeners = Record<string, ((event: any) => void)[]>;
// the vm sandbox the line probe runs in, in phone-line-probe.test.cts (world) and
// phone-line-reports.test.cts (phone): the fake clock's timers, and the page's other
// globals handed through as they are
interface PhoneLineProbeSandbox {
  [global: string]: unknown;
  setTimeout(fn: () => void, ms?: number): number;
  clearTimeout(id: number): void;
}

// the browser's EventSource as the line probe of phone-line-reports.test.cts sees it
// (eventSources), with what the fake board keeps on each line it serves: the timer of
// its next repeat, and whether it went quiet
interface PhoneLineReportsSource extends PhoneLineProbeSource {
  next?: number;
  mute?: boolean;
}
// the fake navigator of phone-line-reports.test.cts (phone): online or not, the
// iPhone's agent and touch points, whether a beacon is taken, the network type a
// test gives it, and the beacon itself
interface PhoneLineReportsNavigator {
  onLine: boolean;
  userAgent: string;
  maxTouchPoints: number;
  beacon: boolean;
  connection?: { type: string };
  sendBeacon(url: string, blob: Blob): boolean;
}
// the fake board on the other end of the line in phone-line-reports.test.cts (phone):
// its revision and quiet mark, whether it never answers, and the hands that ring every
// open line and end one
interface PhoneLineReportsBoard {
  rev: number;
  quiet: string;
  deaf?: boolean;
  ring(): void;
  drop(line: PhoneLineReportsSource): void;
}
// a line report as phone-line-reports.test.cts reads it back (phone's reports): how it
// was sent and when, the batch it went in, its opens and losses and its long gaps, and
// the report's other fields as the reporter wrote them
interface PhoneLineReportsReport {
  via: string;
  time: number;
  batch: any;
  stream: LineStreamItem[];
  gaps: { at: number; ms: number }[];
  [field: string]: any;
}

// the long task observer phone-keyboard-scroll-timing.test.cts gives the page
// (PerformanceObserver, in phone's setup): the callback the page hands it, which a test
// calls with its own list of entries, whether it was disconnected, and what it was
// asked to observe
interface PhoneKeyboardScrollTimingObserver {
  fn: (list: { getEntries(): { startTime: number; duration: number; name?: string }[] }) => void;
  disconnected: boolean;
  options?: object;
}
// the vm context phone-history-fixture.cts hands the setup of
// phone-keyboard-scroll-timing.test.cts (phone): the frame clock it wraps with a real
// cancel, and the page's other globals, any as a vm hands them
interface PhoneKeyboardScrollTimingContext {
  [global: string]: any;
  requestAnimationFrame: (fn: (time: number) => void) => number;
  cancelAnimationFrame: (id: number) => void;
}
// a saved diagnostic history as phone-keyboard-scroll-timing.test.cts reads it back
// (latest, phone's save): card-report.js's incident, with the keyboard timing every
// history of schema 6 carries, its rows as json hands them (each a moment, a kind, a
// surface and the kind's numbers)
interface PhoneKeyboardScrollTimingReport extends Omit<IncidentReport, "timing"> {
  timing: Omit<IncidentTiming, "rows"> & { rows: any[][] };
}

// an element of the small page phone-no-select.test.cts works out user-select for
// (node): its tag, its classes, its attributes, its id and its parent
interface PhoneNoSelectNode {
  tag: string;
  classes: string[];
  attrs: Record<string, string>;
  id: string;
  parent?: PhoneNoSelectNode;
}
// one declaration of the page's sheets that phone-no-select.test.cts weighs (rules):
// its selector's parts, the property and its value, and its rank (specificity, then
// source order)
interface PhoneNoSelectRule {
  parts: string[];
  property: string;
  value: string;
  rank: number[];
}

// one plain http answer of the copied board in phone-launch-screen.test.cts (request):
// its status, its headers (the content rule among them, one string as node joins every
// header but set-cookie), and its body as bytes and as text
interface PhoneLaunchScreenAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders & { "content-security-policy"?: string };
  bytes: Buffer;
  text: string;
}
// the browser phone-launch-screen.test.cts runs the squid painter for (painterIn): its
// agent, whether it is an installed window, its touch points, its screen and its pixel
// ratio
interface PhoneLaunchScreenPainterOptions {
  ua: string;
  standalone?: boolean;
  touch?: number;
  screen?: { width: number; height: number };
  dpr?: number;
}
// the recording canvas the squid painter draws on in phone-launch-screen.test.cts
// (painterIn's createElement): its size, its recording context, and the picture it
// hands back
interface PhoneLaunchScreenCanvas {
  width: number;
  height: number;
  getContext(): object;
  toDataURL(type: string): string;
}
// the vm sandbox the squid painter runs in, in phone-launch-screen.test.cts (painterIn):
// the display mode query, the head the launch picture is put in and the maker of its
// elements, and the browser's other globals handed through as they are
interface PhoneLaunchScreenPainterSandbox {
  [global: string]: unknown;
  matchMedia(query: string): { matches: boolean };
  document: { head: { appendChild(el: object): unknown }; createElement(tag: string): object };
}
// the squid painter run in phone-launch-screen.test.cts (painterIn): what it put in the
// head, the squids and canvases it made, every call on the canvas, and a run of more
// code in its context
interface PhoneLaunchScreenPainter {
  appended: any[];
  images: any[];
  canvases: PhoneLaunchScreenCanvas[];
  calls: any[][];
  run(code: string): any;
}
// a link the web font sheets' script makes in phone-launch-screen.test.cts
// (fontScriptIn): its tag, rel, media and address, its listeners by event, and the
// test's hand that fires one
interface PhoneLaunchScreenFontLink {
  tagName: string;
  rel: string;
  media: string;
  href: string;
  listeners: Record<string, (() => void)[]>;
  addEventListener(type: string, fn: () => void): void;
  fire(type: string): void;
}
// the vm sandbox the web font sheets' script runs in, in phone-launch-screen.test.cts
// (fontScriptIn): a document whose head records what it is given
interface PhoneLaunchScreenFontSandbox {
  [global: string]: unknown;
  document: { head: { appendChild(el: PhoneLaunchScreenFontLink): unknown }; createElement(tagName: string): PhoneLaunchScreenFontLink };
}
// the startup curtain the curtain's rule lifts in phone-launch-screen.test.cts
// (curtainIn): its inline style, its classes, and whether it was taken away
interface PhoneLaunchScreenCurtain {
  style: Record<string, string>;
  classList: { add(): void; remove(): void };
  removed: boolean;
  remove(): void;
}
// the vm sandbox the curtain's rule runs in, in phone-launch-screen.test.cts
// (curtainIn): the curtain by its id and the font set, the frames and timers the test
// runs or records, and the browser's other globals handed through as they are
interface PhoneLaunchScreenCurtainSandbox {
  [global: string]: unknown;
  document: { getElementById(id: string): PhoneLaunchScreenCurtain | null; querySelector(selector: string): null; fonts: { ready: Promise<unknown> } };
  requestAnimationFrame(fn: () => void): number;
  setTimeout(fn: () => void, ms: number): number;
}

// a whole reading of /m/state in phone-lean-reads.test.cts (whole): the phone's
// reading with every card
type PhoneLeanReadsWhole = PhoneState & { boxes: PhoneBox[] };
// one answer off the fixture board in phone-lean-reads.test.cts (get): its status and
// headers, how many bytes came, and the json they decode to (a reading of /m/state
// unless the caller names another route's answer)
interface PhoneLeanReadsAnswer<T = PhoneState> {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  bytes: number;
  body: T;
}
// what the page's reading code hands its fetch in phone-lean-reads.test.cts (page): the
// signal that calls the reading off
interface PhoneLeanReadsFetchOptions {
  signal?: AbortSignal;
}
// a stand-in answer for the page's next reading in phone-lean-reads.test.cts (page's
// serve): given the fetch's options, the Response (or a promise of one) it answers with
type PhoneLeanReadsServe = (opts: PhoneLeanReadsFetchOptions) => unknown;
// the vm sandbox m.html's reading code runs in, in phone-lean-reads.test.cts (page): the
// stand-ins whose arguments the page hands in (its flags, its problems, its fetch), and
// the page's other globals handed through as they are
interface PhoneLeanReadsSandbox {
  [global: string]: unknown;
  holdFlags(state: object): object;
  reportProblem(kind: string, e: Error): void;
  fetch(url: string, opts?: PhoneLeanReadsFetchOptions): Promise<unknown>;
}
// what the board answered one of the page's readings, as phone-lean-reads.test.cts sums
// it (page's answers): whether it changed and was lean, the cards it brought, the cards
// gone and the places given, whether it held the whole order, its size and its encoding
interface PhoneLeanReadsPageAnswer {
  changed: boolean;
  lean: boolean;
  cards: string[];
  gone: string[] | undefined;
  after: Record<string, string> | undefined;
  ids: boolean;
  bytes: number;
  encoding: string;
}
// the board m.html's mergeReading builds from a reading, in phone-lean-reads.test.cts
// (pageMerge): the cards' order, the page's own copies of them, the kept cards by id,
// and the run it can be built on (null for never); the rest as the page makes it
interface PhoneLeanReadsMerged {
  order: string[];
  boxes: any[];
  cards: Map<string, any>;
  epoch: string | null;
  [field: string]: any;
}

// the stand-in visual viewport's geometry the phone's keyboard is played on in
// phone-keyboard.test.cts (fakeViewport): the height and width the keyboard leaves,
// null for the window's own, where it stands and its scale
interface PhoneKeyboardViewportGeometry {
  height: number | null;
  width: number | null;
  offsetTop: number;
  offsetLeft: number;
  pageTop: number;
  pageLeft: number;
  scale: number;
}

// one frame of a menu's run in phone-motion.test.cts (startMenuSamples): the menu's
// travel and lift, its box, its strength and whether it is on show, and the shade
// under it
interface PhoneMotionMenuSample {
  x: number;
  y: number;
  top: number;
  bottom: number;
  height: number;
  width: number;
  opacity: number;
  visibility: string;
  depth: number;
}
// one frame of the page under a menu in phone-motion.test.cts (startPageSamples): the
// page's steps in from each edge and its middle, its laid-out size and the screen's,
// how it is drawn (size, shift, lift, corners), how far the menu is out, and the
// shades under the menu and over the page
interface PhoneMotionPageSample {
  left: number;
  right: number;
  top: number;
  foot: number;
  midX: number;
  midY: number;
  layoutWidth: number;
  layoutHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  scale: number;
  scaleY: number;
  shift: number;
  lift: number;
  radius: string;
  out: number;
  depth: number;
  scrim: number;
}
// one frame of the card list's run in phone-motion.test.cts (startListSamples): how far
// the card and the box are along their runs, the card's sideways move and the box's
// up or down, where the card, the window and the box stand, whether the box is on
// show and both at full strength, the laid-out sizes that must not change, the page's
// size and the shade over it
interface PhoneMotionListSample {
  cardAt: number;
  boxAt: number;
  across: number;
  boxY: number;
  cardTop: number;
  windowFoot: number;
  boxTop: number;
  boxFoot: number;
  boxLeft: number;
  boxRight: number;
  visibility: string;
  boxOpacity: number;
  cardOpacity: number;
  paneTop: number;
  paneHeight: number;
  paneWidth: number;
  boxOffsetW: number;
  boxOffsetH: number;
  boxOffsetLeft: number;
  windowOffsetH: number;
  pageScale: number;
  scrim: number;
}
