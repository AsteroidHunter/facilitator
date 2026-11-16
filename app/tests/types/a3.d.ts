// types for the board's tests of batch a3, global, types only

// a card as quick-note-refs.test.cts hands it to card-logic.js's quick note functions:
// its id and title only
interface QuickNoteRefsBox {
  id: string;
  title: string;
}
// a quick note as quick-note-refs.test.cts makes one: its id, the card it is on and
// when it was touched last
interface QuickNoteRefsNote {
  id: string;
  card: string | null;
  updated: number;
}
// card-logic.js's quick note functions, as quick-note-refs.test.cts takes them out of
// its vm sandbox (quickNoteRef, quickNoteCard, quickNoteAttachStep, quickNotesByCard,
// quickNotesNewestFirst)
interface QuickNoteRefsLogic {
  quickNoteRef(text: string | null | undefined): string | null;
  quickNoteCard(boxes: QuickNoteRefsBox[] | null | undefined, num: string | null): QuickNoteRefsBox | null;
  quickNoteAttachStep(before: string, after: string, card: string | null, boxes: QuickNoteRefsBox[]): { attach?: string; detach?: boolean; missing?: string } | null;
  quickNotesNewestFirst(notes: QuickNoteRefsNote[] | null | undefined): QuickNoteRefsNote[];
  quickNotesByCard(notes: QuickNoteRefsNote[] | null | undefined): Record<string, QuickNoteRefsNote[]>;
}

// an element remote-fade-unit.test.cts's fake document makes (createElement): the fade's
// line, which the page gives an id, words and a role
interface RemoteFadeElement {
  id?: string;
  hidden: boolean;
  textContent: string;
  attrs: Record<string, string>;
  setAttribute(k: string, v: string): void;
}
// the fake body of remote-fade-unit.test.cts: its classes, and the line the page adds
interface RemoteFadeBody {
  classList: { toggle(name: string, on: boolean): unknown; contains(n: string): boolean };
  appendChild(el: RemoteFadeElement): void;
}
// the fake document of remote-fade-unit.test.cts, with the parts card-logic.js's fade uses
interface RemoteFadeDocument {
  body: RemoteFadeBody;
  getElementById(id: string): RemoteFadeElement | null;
  createElement(): RemoteFadeElement;
}
// one of the person's servers as remote-fade-unit.test.cts's board state names it: its
// name, whether its link is up, and whether it has been down long enough to fade
interface RemoteFadeServer {
  name: string;
  up: boolean;
  faded: boolean;
  outdated?: boolean;
}
// the board state remote-fade-unit.test.cts hands card-logic.js (state): each project's
// folder, the projects, and the servers by id
interface RemoteFadeState {
  pwds: Record<string, string>;
  projects: { id: string; name: string; dir: string; server?: string }[];
  remote: { servers: Record<string, RemoteFadeServer> };
}

// a box's limits as resize-limits-unit.test.cts reads them (card-logic.js's
// RESIZE_LIMITS, and the old grid's sizes beside them): its smallest and largest width
// and height in cells, each read by its name too
interface ResizeLimitsLimit {
  [side: string]: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
}
// a box as a drag of its edge began, in resize-limits-unit.test.cts (box): its left, top,
// width and height, and its far edges, in stage pixels
interface ResizeLimitsBox {
  left: number;
  top: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}
// a box's size after a drag of its edge, in resize-limits-unit.test.cts (clampResize, and
// run in cells): its width and height, and its left or top when a west or north pull moved it
interface ResizeLimitsOut {
  w: number;
  h: number;
  left?: number;
  top?: number;
}
// card-logic.js's resize limits, as resize-limits-unit.test.cts takes them out of its vm
// sandbox (clampResize, RESIZE_LIMITS)
interface ResizeLimitsLogic {
  clampResize(s: ResizeLimitsBox, dir: string, dx: number, dy: number, grid: number, lim: ResizeLimitsLimit | null | undefined): ResizeLimitsOut;
  RESIZE_LIMITS: Record<string, ResizeLimitsLimit>;
}

// a fake element of sample-project-hidden.test.cts (el): the phone's project button,
// menu, list, name and rows, with the parts m.html's renderTabs uses
interface SampleProjectElement {
  id: string;
  children: SampleProjectElement[];
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  _text: string;
  scrollTop: number;
  readonly classList: { add(c: string): unknown; remove(c: string): unknown; contains(c: string): boolean; toggle(c: string, on?: boolean): void };
  textContent: string;
  appendChild(k: SampleProjectElement): SampleProjectElement;
  insertAdjacentHTML(): void;
  setAttribute(k: string, v: unknown): void;
  querySelectorAll(sel: string): SampleProjectElement[];
}
// the globals sample-project-hidden.test.cts adds to card-logic.js's vm context (logic):
// the phone's fake document, a storage and the Mac's refusal, among page values of
// every kind
interface SampleProjectGlobals {
  [name: string]: unknown;
  document?: { getElementById(id: string): SampleProjectElement | undefined; body: SampleProjectElement; createElement(): SampleProjectElement };
  localStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  showProjectRefusal?: (words: string) => unknown;
}
// the vm context sample-project-hidden.test.cts runs card-logic.js and the pages' parts
// in (logic): the page's own values, and the setTab a test puts in place of the page's
interface SampleProjectContext {
  [name: string]: any;
  setTab?: (lane: string) => void;
}

// an element's classes in raised-by-default.test.cts's small document (classes)
interface RaisedByDefaultClassList {
  toggle(name: string, on?: boolean): boolean;
  add(name: string): unknown;
  remove(name: string): unknown;
  contains(name: string): boolean;
}
// raised-by-default.test.cts's small document (phone), N its own element class: the
// element with the focus, the body, and the lookups m.html's selection code makes
interface RaisedByDefaultDocument<N> {
  activeElement: N | null;
  body: N;
  getElementById(id: string): N | null;
  querySelectorAll(): unknown[];
}
// the vm sandbox raised-by-default.test.cts runs card-logic.js and m.html's selection
// code in (phone): the page's own values, and the card a test hands the page by its id
interface RaisedByDefaultSandbox {
  [name: string]: any;
  ensureCard(id: string): unknown;
}

// a box on the screen in omni-card-motion.test.cts (rect): its edges and its size
interface OmniMotionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
// a fake element of omni-card-motion.test.cts's small DOM (makeSandbox's el): the parts
// card-logic.js's Omni card, row, light and glint read and write, the box a test lays it
// out at (rect), its words' own box (wordsRect), its corner (radius), and the listeners
// the page sets on a card's title
interface OmniMotionNode {
  tagName: string;
  className: string;
  children: OmniMotionNode[];
  textContent: string;
  innerHTML: string;
  dataset: Record<string, string>;
  parentNode: OmniMotionNode | null;
  attributes: Record<string, string>;
  listeners: Record<string, ((e: { type: string }) => void)[]>;
  rect: OmniMotionRect | null;
  wordsRect: OmniMotionRect | null;
  radius?: string;
  style: { [name: string]: unknown; setProperty(name: string, value: unknown): void };
  classList: { add(...added: string[]): void; remove(...gone: string[]): void; toggle(name: string, force?: unknown): boolean; contains(name: string): boolean };
  readonly isContentEditable: boolean;
  readonly firstChild: object | null;
  appendChild(child: OmniMotionNode): OmniMotionNode;
  insertBefore(child: OmniMotionNode, before: OmniMotionNode): OmniMotionNode;
  remove(): void;
  setAttribute(name: string, value: unknown): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: (e: { type: string }) => void): void;
  fire(type: string): void;
  focus(): void;
  blur(): void;
  querySelector(selector: string): OmniMotionNode | null;
  querySelectorAll(): OmniMotionNode[];
  closest(selector?: string): OmniMotionNode | null;
  getBoundingClientRect(): OmniMotionRect;
  onblur?: () => void;
  onkeydown?: (e: OmniMotionKey) => void;
}
// a key press omni-card-motion.test.cts hands a card's title (key)
interface OmniMotionKey {
  key: string;
  shiftKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
// a range omni-card-motion.test.cts's small DOM makes (document.createRange): the node it
// was set to, whose words' box it answers
interface OmniMotionRange {
  node: OmniMotionNode | null;
  selectNodeContents(n: OmniMotionNode): void;
  getBoundingClientRect(): OmniMotionRect;
}
// a desktop card's parts as omni-card-motion.test.cts builds them (makeCard, the page's
// els entry): its box, title, composer, archive button and outline title, and the light
// the page runs on it
interface OmniMotionCard {
  box: OmniMotionNode;
  titleEl: OmniMotionNode;
  ta: OmniMotionNode;
  arc: OmniMotionNode;
  tocTitle: OmniMotionNode;
  omniSweep?: unknown;
}
// the vm sandbox omni-card-motion.test.cts runs card-logic.js in (makeSandbox): its small
// document and the timers, frames and requests it records, among the page's own values
interface OmniMotionSandbox {
  [name: string]: any;
  document: {
    createElement(tag?: string): OmniMotionNode;
    getElementById(): null;
    querySelector(): null;
    querySelectorAll(selector: string): OmniMotionNode[];
    addEventListener(): void;
    body: OmniMotionNode;
    activeElement: OmniMotionNode | null;
    createRange(): OmniMotionRange;
  };
  getComputedStyle(node: OmniMotionNode): { borderTopRightRadius: string };
  setTimeout(fn: () => void, ms: number): number;
  requestAnimationFrame(cb: (now: number) => void): number;
  fetch(url: string, opts?: { body?: string }): Promise<{ ok: boolean }>;
  rows: OmniMotionNode[];
}

// a range over response-caret.test.cts's stand-in nodes (range): a container and an
// offset at each end
interface ResponseCaretRange {
  startContainer: object | null;
  startOffset: number;
  endContainer: object | null;
  endOffset: number;
  selectNodeContents(n: object): void;
  setStart(n: object, o: number): void;
  collapse(toStart?: boolean): void;
  cloneRange(): ResponseCaretRange;
}
// the selection response-caret.test.cts keeps as a page keeps it (world's sel)
interface ResponseCaretSelection {
  ranges: ResponseCaretRange[];
  readonly rangeCount: number;
  getRangeAt(i: number): ResponseCaretRange;
  removeAllRanges(): void;
  addRange(r: ResponseCaretRange): void;
}
// a stand-in node of response-caret.test.cts (world's node): its name, attributes and
// listeners, and the focus kept as a page keeps it; and what one kind adds: the answer's
// text node, markup and box, the title's words, the typing box's value, an editable face,
// the closest a test hands it, and the blur a page sets
interface ResponseCaretNode {
  name: string;
  nodeType: number;
  attrs: Record<string, string>;
  listeners: Record<string, ((e?: object) => void)[]>;
  setAttribute(n: string, v: unknown): void;
  getAttribute(n: string): string | null;
  removeAttribute(n: string): void;
  addEventListener(type: string, fn: (e?: object) => void): void;
  contains(n: unknown): boolean;
  focus(opts?: FocusOptions): void;
  blur(): void;
  words?: { nodeType: number; data: string };
  innerHTML?: string;
  textContent?: string;
  value?: string;
  readonly isContentEditable?: boolean;
  getBoundingClientRect?(): { left: number; top: number; bottom: number };
  closest?(sel: string): unknown;
  onblur?: () => void;
}
// what one kind of node lays on response-caret.test.cts's node, its getters reading the
// node it makes
type ResponseCaretExtra = Partial<ResponseCaretNode> & ThisType<ResponseCaretNode>;
// the focus and the listeners response-caret.test.cts keeps for its page (world's doc)
interface ResponseCaretDoc {
  active: ResponseCaretNode | null;
  hasFocus: boolean;
  listeners: Record<string, (() => void)[]>;
  focusOpts: FocusOptions | null | undefined;
  log: string[];
}
// the answer's scroller in response-caret.test.cts (world's replyview)
interface ResponseCaretView {
  scrollTop: number;
  getBoundingClientRect(): { top: number; bottom: number };
  ownerDocument?: object;
}
// the card response-caret.test.cts puts in the page's els (world's el): its title,
// response, scroller, typing box and button, and what card-logic.js keeps on it
interface ResponseCaretCard {
  titleEl: ResponseCaretNode;
  reply: ResponseCaretNode;
  replyview: ResponseCaretView;
  ta: ResponseCaretNode;
  sun: ResponseCaretNode;
  field: { focused(): boolean };
  replyMark?: ResponseCaretRange;
  cycleStop?: boolean;
}
// the document response-caret.test.cts hands card-logic.js (world's context), and the
// caretRangeFromPoint a test adds
interface ResponseCaretPageDocument {
  readonly activeElement: ResponseCaretNode | null;
  hasFocus(): boolean;
  createRange(): ResponseCaretRange;
  createTreeWalker(root: ResponseCaretNode): { nextNode(): unknown };
  addEventListener(type: string, fn: () => void): void;
  caretRangeFromPoint?: (x: number, y: number) => ResponseCaretRange;
}
// the vm context response-caret.test.cts runs card-logic.js in (world): its document and
// cards, the editTitle a test stands in, and card-logic.js's cardPlace, among the page's
// own values
interface ResponseCaretContext {
  [name: string]: any;
  document: ResponseCaretPageDocument;
  els: Record<string, ResponseCaretCard>;
  editTitle(id: string): void;
  cardPlace(id: string, step: number, toBox: (e: ResponseCaretCard) => void): boolean;
}
// one call of the place key's cardPlace that response-caret.test.cts records: the card,
// the step and how the box takes the caret
type ResponseCaretPlaceCall = [id: string, step: number, toBox: (e: { ta: { focus(): void } }) => void];
// the globals the Mac board's place key reads in response-caret.test.cts
interface ResponseCaretBoardGlobals {
  draft: boolean;
  card: { id: string } | null;
  cardPlace(...a: ResponseCaretPlaceCall): unknown;
  boardResponseCard?: () => { id: string } | null;
}
// the globals the phone's place key reads in response-caret.test.cts
interface ResponseCaretPhoneGlobals {
  card: { id: string } | null;
  cardPlace(...a: ResponseCaretPlaceCall): unknown;
  focusBoxAtEnd(): void;
  phoneResponseCard?: () => { id: string } | null;
}
// an element's classes in response-caret.test.cts's block caret check (cls)
interface ResponseCaretClassList {
  add(n: string): unknown;
  remove(n: string): unknown;
  contains(n: string): boolean;
  toggle(n: string, on?: boolean): unknown;
}
// the globals the Mac board's block caret listener reads in response-caret.test.cts
interface ResponseCaretFocusGlobals {
  [name: string]: unknown;
  trackable(t: unknown): unknown;
  document: { addEventListener(type: string, fn: (e: { target: unknown }) => void): void };
}

// a text node of a response as piped-reply-unit.test.cts lays it out (laidOut, cardAt):
// its words, the element it stands in, and the boxes a range over it reads
interface PipedReplyText {
  data: string;
  parentElement: { closest(sel: string): unknown };
  rects: { top: number; bottom: number; height: number; width?: number }[];
}
// a range piped-reply-unit.test.cts's document makes (domFor): the text node it was set to
interface PipedReplyRange {
  t?: PipedReplyText;
  selectNodeContents(t: PipedReplyText): void;
  getClientRects(): PipedReplyText["rects"];
}
// a computed style as piped-reply-unit.test.cts's stepper answers it: the typing row's
// cap, line and padding, the answer's clear air, or the card's fade
interface PipedReplyStyle {
  maxHeight?: string;
  lineHeight?: string;
  paddingTop?: string;
  marginBottom?: string;
  getPropertyValue?(k: string): string;
}
// the globals piped-reply-unit.test.cts runs index.html's functions under (domFor,
// stepper): the document domFor adds, and the styles and frames a stepper answers, among
// the page's own values
interface PipedReplyPage {
  [name: string]: any;
  NodeFilter?: { SHOW_TEXT: number };
  document?: {
    createTreeWalker(reply: { readonly texts: PipedReplyText[] }): { nextNode(): PipedReplyText | null };
    createRange(): PipedReplyRange;
  };
  getComputedStyle?: (node: unknown) => PipedReplyStyle;
  requestAnimationFrame?: (cb: (t: number) => void) => number;
  cancelAnimationFrame?: (id: number) => unknown;
}
// an element's classes in piped-reply-unit.test.cts's stand-ins
interface PipedReplyClassList {
  contains(c: string): boolean;
  add(c: string): unknown;
  remove(c: string): unknown;
  toggle(c: string, yes?: boolean): boolean;
}
// the typing row of piped-reply-unit.test.cts's card (cardAt): its height as typed, its
// box on the screen, and its scroll as a browser keeps it
interface PipedReplyRow {
  style: { height: string };
  getBoundingClientRect(): { height: number; bottom: number };
  readonly scrollHeight: number;
  readonly clientHeight: number;
  scrollTop: number;
}
// the parts of piped-reply-unit.test.cts's card the page reads (cardAt's el): its box,
// top bar, answer, response, typing row, its foot and the send square's seat, its field;
// and what the page's steps keep on it (the second step, the words' height, the rise)
interface PipedReplyCardEl {
  box: { classList: PipedReplyClassList; style: { setProperty(k: string, v: string): void; getPropertyValue(k: string): string } };
  topbar: { getBoundingClientRect(): { bottom: number } };
  replyview: { scrollTop: number };
  reply: { readonly texts: PipedReplyText[]; getBoundingClientRect(): { top: number }; textContent: string };
  ta: PipedReplyRow;
  pendwrap: { getBoundingClientRect(): { top: number } };
  send: { parentNode: { getBoundingClientRect(): { height: number } } };
  field: { view: null; text(): string };
  rowTall?: number;
  rowWords?: number;
  rowRise?: { dir: number };
}
// the brace index.html's pipeBrace draws, as piped-reply-unit.test.cts reads it: its
// spine, its six lines (x1, y1, x2, y2) in their two sets, its top, point and foot
interface PipedReplyBrace {
  spine: number;
  segments: number[][];
  upper: number[][];
  lower: number[][];
  top: number;
  point: number;
  foot: number;
}
// one call of pipeLine that piped-reply-unit.test.cts's placer records: the card, the
// pipe's place, its side, the box's largest place there, and the brace's top
type PipedReplyLineCall = [card: MagicRect, at: MagicRect, side: string, most: unknown, lead: number | null];
// what piped-reply-unit.test.cts's placer is set up with: the card's box out, room each
// side, the words' height, the card's first line and typing box, the stage's scale and top
interface PipedReplyPlacerOptions {
  box?: boolean;
  roomRight?: boolean;
  roomLeft?: boolean;
  want?: number;
  card?: { first: number; pend: number } | null;
  S?: number;
  sy?: number;
}
// the pipe as piped-reply-unit.test.cts's placer stands it in for index.html's PIPE: its
// side, rise, card, place, words' scroll, box, brace, what it dims, its view and the
// response it is a part of
interface PipedReplyPipe {
  side: string | null;
  rise: { t: number; raf: number; then: (() => void) | null };
  id: string;
  top: number | null;
  body: { scrollTop: number };
  el: { classList: { contains(c: string): boolean }; style: Record<string, string>; getBoundingClientRect(): { top: number } };
  line: { classList: { remove(): void; add(): void } };
  aside: { style: { opacity: string } }[];
  dimmed: unknown;
  dimAt: { reply: string; aside: string };
  view: { want(): { height: number } };
  part?: { reply: { readonly first: { top: number; bottom: number } } | null };
}
// the globals piped-reply-unit.test.cts's placer runs pipePlace under: the magic box's
// place with the room it is given, the brace drawn and the lines read, among the page's
// own values
interface PipedReplyPlacerPage {
  [name: string]: unknown;
  MagicBox: Pick<MagicBoxApi, "place">;
  pipeLine(...args: PipedReplyLineCall): unknown;
  pipeLines(node: { readonly first: unknown }): unknown;
}
// what piped-reply-unit.test.cts's placer hands a test: the page's context, the pipe, its
// style, what stands dimmed, the brace's calls, the card, its answer, the workspace, and
// a way to set the page's values
interface PipedReplyPlacer {
  context: import("node:vm").Context;
  PIPE: PipedReplyPipe;
  style: Record<string, string>;
  dims(): { tickets: string; clock: string; reply: string };
  drawn: PipedReplyLineCall[];
  card: { first: number; pend: number } | null;
  view: { scrollTop: number };
  fit: Required<MagicFit>;
  set(v: object): unknown;
}
// an element the brace's type is read from in piped-reply-unit.test.cts (node): its font
// size and weight, and whether it is in a button
interface PipedReplyInkNode {
  size: string;
  weight?: string;
  closest(): object | null;
}
// the globals piped-reply-unit.test.cts runs pipeInk under, among the page's own values
interface PipedReplyInkPage {
  [name: string]: unknown;
  getComputedStyle(node: PipedReplyInkNode): object;
}
// a stand-in for a box's element in piped-reply-unit.test.cts (fake): its style's
// properties and its classes
interface PipedReplyFakeEl {
  style: { props: Record<string, string>; setProperty(k: string, v: string): void; visibility: string };
  classList: PipedReplyClassList;
}
// a box that rises and sinks in piped-reply-unit.test.cts (box): its element, its line
// and its rise
interface PipedReplyRiseBox {
  el: PipedReplyFakeEl;
  line: { style: Record<string, string> };
  rise: { t: number; dir: number; fast: number; raf: number; last: number; then: (() => void) | null };
}
// the pipe of piped-reply-unit.test.cts's dimming test: a rising box with its patch of
// board, its card and side, what it dims, and the time and dimming the page gives it
interface PipedReplyDimPipe extends PipedReplyRiseBox {
  ground: { style: Record<string, string> };
  id: string;
  side: string;
  aside: { style: { opacity: string } }[];
  dimmed: unknown;
  dimAt: { reply: string; aside: string };
  ms?: number;
  dim?: unknown;
}
// the animation frames piped-reply-unit.test.cts hands the page, among its other values
interface PipedReplyFrames {
  [name: string]: unknown;
  requestAnimationFrame(cb: (t: number) => void): number;
  cancelAnimationFrame(id: number): unknown;
}
// the vm context of piped-reply-unit.test.cts's place key test: card-logic.js's values,
// and the card and the piped response a test sets on it
interface PipedReplyKeysContext {
  [name: string]: any;
  els?: Record<string, { titleEl: { contains(n: unknown): boolean; isContentEditable: boolean }; reply: object; field: { focused(): boolean } }>;
  out?: { holds(n: unknown): boolean; go(): unknown };
}
// a node of piped-reply-unit.test.cts's little tree (node): its parent, its animations,
// contains and closest walking the parents, whether it is a field, and its children
interface PipedReplyNode {
  parent: PipedReplyNode | null;
  isConnected: boolean;
  animations: { f: unknown; o: unknown; cancel(): void }[];
  animate(f: unknown, o: unknown): { f: unknown; o: unknown; cancel(): void };
  contains(other: PipedReplyNode | null): boolean;
  closest(sel: string): PipedReplyNode | null;
  field: boolean;
  children?: PipedReplyNode[];
}
// a scroller of piped-reply-unit.test.cts's little tree (scroller): its document, its
// heights, its scroll and every scroll written to it
interface PipedReplyScroller extends PipedReplyNode {
  ownerDocument: PipedReplyTreeDoc;
  scrollHeight: number;
  clientHeight: number;
  writes: number[];
  scrollTop: number;
  children: PipedReplyNode[];
}
// the document of piped-reply-unit.test.cts's little tree
interface PipedReplyTreeDoc {
  visibilityState: string;
  body: PipedReplyNode;
  activeElement: PipedReplyNode | null;
}
// the card of piped-reply-unit.test.cts's little tree: its box, answer, response, foot,
// answered panel, title and typing box
interface PipedReplyTreeCard {
  box: PipedReplyNode;
  replyview: PipedReplyScroller;
  reply: PipedReplyNode;
  pendwrap: PipedReplyNode;
  answwrap: PipedReplyNode;
  titleEl: PipedReplyNode;
  ta: PipedReplyNode;
}
// one layer of a box shadow as piped-reply-unit.test.cts reads it (layers)
interface PipedReplyShadow {
  y: number;
  blur: number;
  spread: number;
  a: string;
}
// the vm context of piped-reply-unit.test.cts's pipeCard test: the body's classes and the
// card on screen, among the page's own values
interface PipedReplyPipeCard {
  [name: string]: any;
  document: { body: { classList: { contains(c: string): boolean } } };
  els: Record<string, { box: { classList: { contains(c: string): boolean } }; reply: { textContent: string } }>;
}

// an animation a node of response-page-keys.test.cts records (node's animate): its
// keyframes and options, whether it was cancelled, and the start the page gives it
interface ResponsePageKeysRun {
  frames: { translate: string; offset?: number; easing?: string }[];
  options: { duration?: number; fill?: string };
  cancelled: boolean;
  cancel(): void;
  startTime?: number;
}
// a node of response-page-keys.test.cts's tiny tree (node): its parent, whether it is
// an editor or a CodeMirror root, its animations, contains and closest walking the
// parents; and the classes and the element's kind a test or the page lays on one
interface ResponsePageKeysNode {
  parent: ResponsePageKeysNode | null;
  editor: boolean;
  cm: boolean;
  isConnected: boolean;
  animations: ResponsePageKeysRun[];
  animate(frames: ResponsePageKeysRun["frames"], options: ResponsePageKeysRun["options"]): ResponsePageKeysRun;
  contains(other: ResponsePageKeysNode | null): boolean;
  closest(selector: string): ResponsePageKeysNode | null;
  classList?: { contains(v: string): boolean; add?(): void; remove?(): void; toggle?(): void };
  nodeType?: number;
}
// a scroller of response-page-keys.test.cts's tree (a card's answer, a magic box's
// words): its document, its heights, its scroll and every scroll written to it
interface ResponsePageKeysScroller extends ResponsePageKeysNode {
  ownerDocument: ResponsePageKeysDoc;
  clientHeight: number;
  scrollHeight: number;
  writes: number[];
  scrollTop: number;
  children: ResponsePageKeysNode[];
}
// the document of response-page-keys.test.cts's tree (world): its visibility, root,
// body and focus, and the listener and the lookup a test hands it
interface ResponsePageKeysDoc {
  visibilityState: string;
  documentElement: ResponsePageKeysNode;
  body: ResponsePageKeysNode;
  activeElement: ResponsePageKeysNode | null;
  addEventListener?: (type: string, fn: (e: object) => void) => void;
  querySelector?: (selector: string) => ResponsePageKeysNode | null;
}
// a card's parts as the page keeps them in els, in response-page-keys.test.cts
// (world's makeCard), and the worktree menu and the cross a test lays on it
interface ResponsePageKeysCardEl {
  box: ResponsePageKeysNode;
  replyview: ResponsePageKeysScroller;
  reply: ResponsePageKeysNode;
  pendwrap: ResponsePageKeysNode;
  answwrap: ResponsePageKeysNode;
  ta: ResponsePageKeysNode;
  titleEl: ResponsePageKeysNode;
  wtmenu?: { classList: { contains(v: string): boolean } } | null;
  x?: { getAttribute(name: string): string | null };
}
// one of response-page-keys.test.cts's cards (world's makeCard): its parts as the page
// keeps them, and the parts a key comes from
interface ResponsePageKeysCard {
  el: ResponsePageKeysCardEl;
  parts: {
    title: ResponsePageKeysNode;
    reply: ResponsePageKeysNode;
    answeredRow: ResponsePageKeysNode;
    pendRow: ResponsePageKeysNode;
    content: ResponsePageKeysNode;
    ta: ResponsePageKeysNode;
  };
}
// a key as response-page-keys.test.cts sends it (chord): control+s by default, and the
// stop a test adds to see it stopped
interface ResponsePageKeysChord {
  key: string;
  target: ResponsePageKeysNode | null;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  code?: string;
  preventDefault(): void;
  stopped?: boolean;
  stopPropagation?: () => void;
}
// a listener card-logic.js adds in response-page-keys.test.cts (logic), the document's
// named so
interface ResponsePageKeysListener {
  type: string;
  fn: (e: object) => void;
  capture?: boolean;
}
// a section key's move as response-page-keys.test.cts records it (sectionKeyMove): the
// card, the section, the parts it was handed and its close
interface ResponsePageKeysMove {
  id: string;
  section: string;
  el: ResponsePageKeysCardEl;
  close(id: string): void;
}
// the globals response-page-keys.test.cts lays on card-logic.js's context (logic,
// page): the page's commands it records and the motion setting, among the page's own
// values
interface ResponsePageKeysGlobals {
  [name: string]: unknown;
  histStep?(id: string, dir: number): unknown;
  nav?(dir: number): unknown;
  stepCard?(dir: number): unknown;
  setCardDestination?(id: string, where: string): unknown;
  sectionKeyMove?(id: string, section: string, el: ResponsePageKeysCardEl, close: (id: string) => void): boolean;
  closeCard?(id: string): unknown;
  selectNextCard?(id: string): unknown;
  fetch?(url: string, init?: { method?: string }): Promise<unknown>;
  matchMedia?(query: string): { matches: boolean };
}
// the desktop board's magic box element in response-page-keys.test.cts (boxPage): its
// classes, held in a set, and whether it is on the page
interface ResponsePageKeysBox {
  classList: Set<string> & { contains?: (v: string) => boolean };
  isConnected: boolean;
}
// the desktop board's magic box as response-page-keys.test.cts stands it in (boxPage's
// MB): its element, card, words and view, and the scroller a test takes away
interface ResponsePageKeysMagicBox {
  el: ResponsePageKeysBox;
  id: string | null;
  body: ResponsePageKeysScroller | null;
  view: { pageScroller(): null };
  scroller?: null;
}

// a node of page-event-model.cts, which page-guard.test.cts makes its window, document
// and elements of
type PageGuardEventNode = InstanceType<import("../page-event-model.cts").Api["Node"]>;
// an element of page-guard.test.cts's page (fixture's element): a node of the event model
// with the parts the head installer, the link menu and the upload handler read, the link
// a card holds (cardmd), and a field's kind
interface PageGuardElement extends PageGuardEventNode {
  parent: PageGuardElement | null;
  tagName: string;
  children: PageGuardElement[];
  attrs: Record<string, string>;
  style: Record<string, string>;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean };
  setAttribute(key: string, value: string): void;
  getAttribute(key: string): string | null;
  hasAttribute(key: string): boolean;
  href?: string;
  download?: string;
  appendChild(child: PageGuardElement): PageGuardElement;
  remove(): void;
  readonly isConnected: boolean;
  focus(): void;
  contains(child: PageGuardElement | null): boolean;
  getBoundingClientRect(): { left: number; bottom: number };
  offsetWidth: number;
  offsetHeight: number;
  matches(selector?: string): boolean;
  closest(selector?: string): PageGuardElement | null;
  querySelectorAll(): PageGuardElement[];
  querySelector(selector: string): PageGuardElement | undefined;
  click(): void;
  cardmd?: boolean;
  className?: string;
  disabled?: boolean;
  readOnly?: boolean;
}
// the document of page-guard.test.cts's page (fixture): its address, its root and body,
// the focus, and its elements
interface PageGuardDocument extends PageGuardEventNode {
  baseURI: string;
  documentElement: PageGuardElement;
  body: PageGuardElement;
  activeElement: PageGuardElement;
  createElement(tag: string): PageGuardElement;
}
// a request page-guard.test.cts's window records (fetch): the address and what is sent
type PageGuardRequest = [url: string, init: { method?: string; body?: string }];
// the window of page-guard.test.cts's page (fixture): its document, platform and
// clipboard, address and size, the windows opened and the requests made, which are
// recorded, and the page's own download
interface PageGuardWindow extends PageGuardEventNode {
  document: PageGuardDocument;
  navigator: { platform: string; clipboard: { writeText(url: string): Promise<unknown> } };
  location: URL;
  innerWidth: number;
  innerHeight: number;
  open(...args: unknown[]): unknown;
  fetch(...args: PageGuardRequest): Promise<unknown>;
  clickDownload?: (link: PageGuardElement) => void;
}
// the vm context page-guard.test.cts runs card-logic.js in (fixture's ctx): the upload
// handler a test wires, among the page's own values
interface PageGuardContext {
  [name: string]: any;
  wireAttachmentTransfer(field: PageGuardElement, pick: (files: unknown[]) => void): void;
}
// what page-guard.test.cts sends over the event model's event (fixture's send): a key, a
// click with its button, or a drag with what it carries
type PageGuardEventFields = Partial<PageEventModelEvent> & { button?: number; dataTransfer?: { types: string[]; files?: object[] } };
