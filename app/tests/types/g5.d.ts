// types for the board's tests of batch g5, global, types only

// ---- sent-flight-cut, sent-motion-phases, sent-reword: the stand-in page -----------

// a box a send motion test lays a stand-in node out on by hand, in viewport px
interface SentStandInRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
// a stand-in node's inline style (inline()): a proxy whose own methods set, read and
// remove a property by its css name, and whose every other key, read or written by its
// js name, is that property ("" while it was never set)
interface SentStandInStyle {
  setProperty(name: string, value: unknown, priority?: string): void;
  getPropertyValue(name: string): string;
  getPropertyPriority(name?: string): string;
  removeProperty(name: string): void;
  [property: string]: any;
  [key: symbol]: any;
}
// a stand-in node's classList, over its set of classes
interface SentStandInClassList {
  add(...names: string[]): void;
  remove?(...names: string[]): void;   // only the fakes a selection moves through hold it
  contains(name: string): boolean;
  toggle(name: string, on?: boolean): boolean;
}
// a node of a send motion test's stand-in page (element()): its tag, classes, inline
// style, attributes, children and parent, the box the test laid it out on, what the
// sheet would give it (its type, padding, corners and fill), the animations it was asked
// for (as sent-flight-drawn.cts reads them) and the dom calls the flight makes on it.
// N is the test file's own node
interface SentStandInNode<N> {
  tagName: string;
  classes: Set<string>;
  style: SentStandInStyle;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  children: N[];
  parentElement: N | null;
  layout: SentStandInRect | null;
  offsetWidth: number;
  offsetHeight: number;
  scrollTop: number;
  scrollLeft: number;
  value: string;
  textContent: string;
  font: number;
  line: number;
  padLeft: number;
  padTop: number;
  radius: number;
  fill: string;
  animations: SentFlightDrawnRun[];
  className: string;
  classList: SentStandInClassList;
  readonly isConnected: boolean;
  getBoundingClientRect(): SentStandInRect & { right: number; bottom: number };
  setAttribute(name: string, value: unknown): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  appendChild(child: N): N;
  append(...kids: N[]): void;
  remove(): void;
  querySelectorAll(selector: string): N[];
  querySelector(selector: string): N | null;
  cloneNode(deep?: boolean): N;
  animate(keys: SentFlightDrawnKey[], options: SentFlightDrawnTiming): SentFlightDrawnRun;
}
// what a stand-in page's getComputedStyle gives for a node: the values the sheet would
// give it, each a css string, and getPropertyValue for a custom property
interface SentStandInComputed {
  getPropertyValue(name: string): string;
  [property: string]: string | ((name: string) => string);
}
// the window a send motion test runs card-logic.js in (vm.createContext): the console,
// the browser, the stand-in document, the clock, frames, timers, media queries and the
// computed style of a node, and the markdown renderer where the page draws words again.
// N is the test file's own node
interface SentStandInWindow<N> {
  console: Console;
  navigator: object;
  document: { body: N | null; documentElement?: { clientWidth: number; clientHeight: number }; createElement(tag: string): N };
  performance: { now(): number };
  requestAnimationFrame(fn: (ms: number) => void): number;
  cancelAnimationFrame(id?: number): void;
  setTimeout(fn?: () => void, ms?: number): number;
  clearTimeout(id?: number): void;
  matchMedia(query: string): { matches: boolean };
  getComputedStyle(node: N): SentStandInComputed;
  CardMarkdown?: { render(text: string): string; safeImageTarget(target: string): boolean };
}
// a card's parts as card-logic.js's send motion reads them (armSentMotion's el): the
// card, its typing row, the seat and the bubble a send landed in. N is the test file's
// own node
interface SentStandInCard<N> {
  box: N;
  ta: N;
  sentwrap: N;
  sent: N | null;
  answwrap?: N | null;
  reply?: N | null;
}

// sent-flight-cut.test.cts's node: also the scale of the stage it stands in, its border,
// how it treats overflow and how it is placed, and its client box
interface SentFlightCutNode extends SentStandInNode<SentFlightCutNode> {
  scale: number;
  border: number;
  overflow: string;
  position: string;
  readonly clientLeft: number;
  readonly clientTop: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
}
// a card of sent-flight-cut.test.cts's iPad measures (TALL, SHORT): the card pane's top
// and foot and the top of its body under the head
interface SentFlightCutCard {
  mainTop: number;
  mainBottom: number;
  bodyTop: number;
}

// sent-motion-phases.test.cts's node: also how far every glide over it moves it down,
// whether it is hidden, its computed transform and the strength it is drawn at
interface SentMotionPhasesNode extends SentStandInNode<SentMotionPhasesNode> {
  shiftY: number;
  hidden: boolean;
  transform: string;
  ink: string;
}
// the flight's shell on sent-motion-phases.test.cts's stand-in page (shell()): a node
// of the page, and the shell sent-flight-drawn.cts's drawn() reads, whose layers run the
// flight's offset keyframes and whose layers' style gives their transform and size
type SentMotionPhasesShell = SentMotionPhasesNode & SentFlightDrawnShell;
// a box by its four edges, as the iPhone readings give a bar and a landed bubble
interface SentMotionPhasesEdgeBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
// the box the browser draws at a moment (edges()): its edges and its size
interface SentMotionPhasesEdges extends SentMotionPhasesEdgeBox {
  width: number;
  height: number;
}
// one of the iPhone's recorded sends (tests/fixtures/iphone-send-readings.json): its
// typing bar, the bubble it landed in and the frames read between
interface SentMotionPhasesRecordedSend {
  what: string;
  bar: SentMotionPhasesEdgeBox;
  landed: SentMotionPhasesEdgeBox;
  frames: (number | null)[][];
}
// tests/fixtures/iphone-send-readings.json: what it is, the recorded sends by name and
// the glide of what stood before as [ms, share of the way]
interface SentMotionPhasesReadings {
  about: string;
  sends: Record<string, SentMotionPhasesRecordedSend>;
  glide: [number, number][];
}

// sent-reword.test.cts's node: also its computed transform and strength, its child
// nodes and its words drawn again, and on a row and a bubble what the page and the
// test hang there: the bubble's layout following its row's words (onFill) and the
// messages the bubble shows (sentMsgs)
interface SentRewordNode extends SentStandInNode<SentRewordNode> {
  transform: string;
  ink: string;
  readonly childNodes: SentRewordNode[];
  innerHTML: string;
  replaceChildren(...kids: SentRewordNode[]): void;
  onFill?: (words: string) => void;
  sentMsgs?: SentRewordMessage[];
}
// the flight's shell on sent-reword.test.cts's stand-in page (shell()): a node of the
// page, and the shell sent-flight-drawn.cts's drawn() reads, whose layers run the
// flight's offset keyframes and whose layers' style gives their transform and size
type SentRewordShell = SentRewordNode & SentFlightDrawnShell;
// a message a sent-reword.test.cts bubble shows (sentMsgs): the words it shows, the saved
// words worked out at the press, its operation and where it stands
interface SentRewordMessage {
  text: string;
  saved?: string;
  op: string;
  stage: string;
}
// a surface sent-reword.test.cts flies on (SURFACES): its typing row and the row's words,
// the bubble's words and corners, and the bubbles the typed and the saved words fill
interface SentRewordSurface {
  field: SentStandInRect;
  typed: { size: number; line: number; padLeft: number; padTop: number };
  words: { size: number; line: number };
  round: number;
  typedBox: SentStandInRect;
  savedBox: SentStandInRect;
}
// a box by its edges as sent-reword.test.cts reads the flight (edgesAt): left, top,
// right and foot
interface SentRewordEdges {
  l: number;
  t: number;
  r: number;
  b: number;
}

// ---- the ticket tests (ticket-*.test.cts): the small document and the sandbox -----

// a row's classList in the ticket tests' small document (their FakeElement), over the
// row's className
interface TicketRowClassList {
  add(...names: string[]): void;
  remove?(...names: string[]): void;   // only the fakes a selection moves through hold it
  contains(name: string): boolean;
  toggle(name: string, force?: boolean): boolean;
}
// what the ticket tests hand a row's click listeners: the point clicked, in viewport px
interface TicketRowClick {
  clientX: number;
  clientY: number;
}
// the window the ticket tests run card-logic.js in (vm.createContext): a document that
// makes the test's rows, timers and storage that do nothing, the computed style the
// fold is read from, a fetch, and every global the logic defines (cardState,
// queueState, cardShortcut and the rest), which the tests read back as any
interface TicketLogicSandbox {
  document: { createElement(tag: string): unknown; [member: string]: unknown };
  getComputedStyle?(el?: unknown): { getPropertyValue(name: string): string };
  fetch?(url: string, opts?: { method?: string }): Promise<{ ok: boolean; json(): Promise<unknown> }>;
  [name: string]: any;
}
// ticket-unfold.test.cts's drawn(): a row's class names, its text and what it holds,
// so two rows can be compared whole
interface TicketUnfoldDrawn {
  names: string[];
  text: string;
  inside: TicketUnfoldDrawn[];
}
// a surface ticket-test-fold.test.cts reads (SURFACES): its page, whether it links
// card-tokens.css, its fold in px, and its html and sheets as the test reads them in
// before the cases run
interface TicketTestFoldSurface {
  file: string;
  tokens: boolean;
  fold: number;
  html: string;
  css: string;
}
// the lengths ticket-test-fold.test.cts's measure() swaps in for var(--fold),
// var(--edge) and var(--edge-drawn), in px
interface TicketTestFoldLengths {
  fold: number;
  edge: number;
  drawn: number;
}

// the board server a ticket test starts itself (ticket-agent-name, ticket-tab-corners:
// spawn("python3", [server.py], { stdio: ["ignore", "pipe", "pipe"] })): no stdin, its
// output and errors piped
type TicketServerChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
// a list name as ticket-tab-corners.test.cts reads it in the page (boardTabs): its id,
// whether it is selected, its words, its weight, size, ink, fill and shade, its four
// borders as width and colour, what its ::before and ::after draw, and its box as
// [left, top, width, height]
interface TicketTabCornersName {
  id: string;
  on: boolean;
  label: string | null;
  weight: string;
  size: string;
  color: string;
  fill: string;
  shadow: string;
  borders: string[];
  before: string;
  after: string;
  rect: number[];
}
// the ticket list as ticket-tab-corners.test.cts reads it in the page (listBox): its
// shade, fill, border widths, corner and box
interface TicketTabCornersList {
  shadow: string;
  fill: string;
  borders: string[];
  radius: string;
  rect: number[];
}
// the divider under the names as ticket-tab-corners.test.cts reads it (dividerBox):
// what #tikhead::after draws, its width, style and colour, the --line colour, and
// how far under the names' foot it sits, in css px
interface TicketTabCornersDivider {
  content: string;
  width: string;
  style: string;
  color: string;
  line: string;
  gap: number;
}

// ---- members the shared declaration files lack ------------------------------------

interface Element {
  // whether an element is inert, as HTMLElement has it, for a tab name puppeteer hands
  // in typed only by its selector (ticket-sheet-navigation.test.cts:
  // $eval("#tv-" + name, el => el.inert))
  inert: boolean;
}
