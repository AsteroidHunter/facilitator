// types for the board's tests of batch g1, global, types only

// ---- answered-panel.test.cts: the stand-in dom ------------------------------------

// a line box a test lays a text node out on (layText, laidWords): its top, its foot
// and its height, as a range reports them
interface AnsweredPanelLineBox {
  top: number;
  bottom: number;
  height: number;
}
// a text node of the stand-in dom (textNode): its words, the element it hangs in, and
// the line boxes a test lays it out on
interface AnsweredPanelText {
  nodeType: 3;
  textContent: string;
  data: string;
  parentNode: AnsweredPanelElement | null;
  rects: AnsweredPanelLineBox[];
  splitText(at: number): AnsweredPanelText;
  remove(): void;
}
// any node of the stand-in dom: an element or a text node
type AnsweredPanelNode = AnsweredPanelElement | AnsweredPanelText;
// a stand-in element's inline style (inlineStyle): every height and every transform
// written, in order, and the properties as the page's script writes and reads them
interface AnsweredPanelStyle {
  heights: string[];
  transforms: string[];
  transform: string;
  setProperty(name: string, value: string, priority?: string): void;
  removeProperty(name: string): void;
  getPropertyValue(name: string): string;
  getPropertyPriority(name: string): string;
  opacity: string;
  height: string;
  // the plain properties card-logic.js writes on it as it would on a real style, there
  // once written
  top?: string;
  width?: string;
  visibility?: string;
  clipPath?: string;
  overflow?: string;
  maskImage?: string;
}
// the box a test gives a stand-in element of its own (rect), the way a picture has
// one: its top and its foot, and its sides where the test names them
interface AnsweredPanelOwnBox {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
  width?: number;
}
// the box a stand-in element reports (getBoundingClientRect)
interface AnsweredPanelRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}
// a listener on a stand-in element, handed the event a test fires (fire): a partial
// event, as the test writes it
type AnsweredPanelListener = (event: any) => void;
// the class list of a stand-in element
interface AnsweredPanelClassList {
  add(...names: string[]): void;
  remove(...names: string[]): void;
  contains(name: string): boolean;
  toggle(name: string, on?: boolean): boolean;
}
// a stand-in element (element): classes, attributes, children, listeners a test fires
// by hand, an inline style, the heights a test writes for the browser it stands in
// for, and an innerHTML that builds the children its tags name. the run's two ends
// are card-logic.js's own, set on the panel (openAnswered)
interface AnsweredPanelElement {
  tagName: string;
  nodeType: 1;
  parentNode: AnsweredPanelElement | null;
  dataset: { [name: string]: string | undefined };
  style: AnsweredPanelStyle;
  id: string;
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
  offsetWidth: number;
  midRun: number | null;
  midShade: number | null;
  rect: AnsweredPanelOwnBox | null;
  readonly parentElement: AnsweredPanelElement | null;
  readonly childNodes: AnsweredPanelNode[];
  readonly children: AnsweredPanelElement[];
  readonly firstElementChild: AnsweredPanelElement | null;
  getBoundingClientRect(): AnsweredPanelRect;
  cloneNode(deep?: boolean): AnsweredPanelElement;
  keepMarkup(value: string): void;
  removeEventListener(type: string, fn: AnsweredPanelListener): void;
  listening(type: string): number;
  className: string;
  classList: AnsweredPanelClassList;
  setAttribute(name: string, value: unknown): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: AnsweredPanelListener): void;
  fire(type: string, event?: object): void;
  appendChild<N extends AnsweredPanelNode>(node: N): N;
  append(...added: AnsweredPanelNode[]): void;
  prepend(...added: AnsweredPanelNode[]): void;
  replaceChildren(...added: AnsweredPanelNode[]): void;
  insertBefore<N extends AnsweredPanelNode>(node: N, ref: AnsweredPanelNode | null): N;
  remove(): void;
  textContent: string;
  innerHTML: string;
  querySelector(selector: string): AnsweredPanelElement | null;
  querySelectorAll(selector: string): AnsweredPanelElement[];
  closest(selector: string): AnsweredPanelElement | null;
  contains(node: AnsweredPanelNode | null): boolean;
  // a picture's or a field's own, and a node the test has put on the page
  src?: string;
  value?: string;
  hidden?: boolean;
  isConnected?: boolean;
  offsetHeight?: number;
  // the browser's animations, given to a scene's nodes by hand (animated): the runs
  // asked for, kept on the node as sent-flight-drawn.cts reads them
  animations?: SentFlightDrawnRun[];
  animate?: (keys: SentFlightDrawnKey[], options: SentFlightDrawnTiming) => object;
  // card-logic.js's own on a panel: the two ends of its run (openAnswered) and the
  // answer's scroller it rides in
  answSpan?: { from: number; to: number; band: number | null } | null;
  answView?: AnsweredPanelElement | null;
}
// a range over a text node (document.createRange): the node it was set to and the
// line boxes the test laid that node out on
interface AnsweredPanelRange {
  node: AnsweredPanelText | null;
  selectNodeContents(node: AnsweredPanelText): void;
  getClientRects(): AnsweredPanelLineBox[];
}
// what getComputedStyle reports for a stand-in node: the panel's one line, the
// dissolve's strength and the properties written inline or given by the sheet, and the
// other values a test's own getComputedStyle reports over them
interface AnsweredPanelComputed {
  readonly lineHeight: string;
  readonly opacity: string;
  getPropertyValue(name: string): string;
  width?: string;
  marginTop?: string;
  marginBottom?: string;
  maxHeight?: string;
  display?: string;
  visibility?: string;
  backgroundColor?: string;
  borderTopLeftRadius?: string;
  borderTopRightRadius?: string;
  borderBottomLeftRadius?: string;
  borderBottomRightRadius?: string;
}
// a timer the sandbox holds rather than runs (setTimeout): its callback and its delay
interface AnsweredPanelTimer {
  fn: () => void;
  ms: number;
}
// the globals the sandbox hands card-logic.js (sandbox): the stand-in document, the
// markdown, timers and frames the test lets go of by hand, the reduced motion setting,
// the computed style, and the spies a test reads
interface AnsweredPanelGlobals {
  Date: DateConstructor;
  Promise: PromiseConstructor;
  console: Console;
  AbortSignal: typeof AbortSignal;
  crypto: Crypto;
  document: {
    createElement: (tag: string) => AnsweredPanelElement;
    createRange: () => AnsweredPanelRange;
    createTreeWalker: (root: AnsweredPanelElement, what: number) => { nextNode(): AnsweredPanelText | null };
    querySelector: (selector: string) => object | null;
  };
  CardMarkdown: CardMarkdownApi;
  NodeFilter: { SHOW_TEXT: number };
  line: number;
  ResizeObserver: new (callback: (entries: unknown[]) => void) => object;
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  requestAnimationFrame: (fn: (now: number) => void) => number;
  cancelAnimationFrame: (id: number) => void;
  setInterval: () => number;
  clearInterval: () => void;
  stillness: boolean;
  matchMedia: (query: string) => { matches: boolean };
  getComputedStyle: (node: AnsweredPanelElement, pseudo?: string) => AnsweredPanelComputed;
  picked: AnsweredPanelElement | null;
  boxHasSelection: (node: AnsweredPanelElement) => boolean;
  roomSpy: () => void;
}
// a card as both pages build it (card): the scroller holding the seat over the
// answer, the panel standing in it while a reply has a batch, with that reply's name,
// and the history marks the stepper writes
interface AnsweredPanelCard {
  box: AnsweredPanelElement;
  replyview: AnsweredPanelElement;
  answwrap: AnsweredPanelElement;
  reply: AnsweredPanelElement;
  answ: AnsweredPanelElement | null;
  answId: string | null;
  histPos: { textContent: string };
  histUp: { disabled: boolean };
  histDown: { disabled: boolean };
}
// a large card (fullCard): the answer's scroller in the card's body, the wrapper
// holding the sent panel's seat, the sent panel while something sent is unanswered
// with what it was drawn from, and the row to type in
interface AnsweredPanelFullCard extends AnsweredPanelCard {
  body: AnsweredPanelElement;
  pendwrap: AnsweredPanelElement;
  sentwrap: AnsweredPanelElement;
  sent: AnsweredPanelElement | null;
  sentKey: string;
  sentItems: AnsweredPanelSentItem[];
  ta: AnsweredPanelElement;
  // card-logic.js's own on the card: the room the sent panel tells when it changes, the
  // guard on a reading while sends are out, what was sent while earlier sends were on
  // their way and how many are, the flights of sent words and the latest of them, two
  // bubbles merging, and the page turn while it runs
  sentRoom?: (() => void) | null;
  sendGuard?: number;
  sentHeld?: AnsweredPanelSentItem[];
  sendsOut?: number;
  sentMotions?: Set<unknown>;
  sentMotion?: unknown;
  sentMerge?: AnsweredPanelMerge | null;
  turning?: unknown;
}
// one message on a card's sent panel as card-logic.js keeps it (sentItems, sentHeld):
// its words and its stage on the way
interface AnsweredPanelSentItem {
  text: string;
  stage?: string;
}
// two sent bubbles merging into one, while it runs (card-logic.js's sentMerge): the
// earlier bubble and the later, the panels it moves, its stage, the ground laid over
// the earlier bubble as it falls, and for a column the moment its fall ends
interface AnsweredPanelMerge {
  a: AnsweredPanelElement;
  b: AnsweredPanelElement;
  panels: AnsweredPanelElement[];
  stage: string;
  floor?: AnsweredPanelElement;
  end?: number;
}
// the tops a test lays a batch's text nodes out on (laidWords, sentShown,
// answeredShown): one entry per text node, a list of tops where the browser wrapped it
// onto several lines, null where it is not laid out
type AnsweredPanelTops = (number | number[] | null)[];
// the sandbox's global object once card-logic.js has run in it (sandbox's context): the
// globals the sandbox handed in, those a test puts in or replaces, and card-logic.js's
// own functions and state, read through the index. typed by name: what a test hands
// card-logic.js in place of the browser's (the document's body and focus, fetch, the
// composer), and the script's own functions whose answers a test's callbacks walk or
// which a test wraps, as the tests call them
interface AnsweredPanelContext extends AnsweredPanelGlobals {
  [name: string]: any;
  document: AnsweredPanelGlobals["document"] & { body?: AnsweredPanelElement; activeElement?: AnsweredPanelElement | null };
  fetch?(url: string, init?: RequestInit): Promise<unknown>;
  ComposeFormat?: { focused?(ta: AnsweredPanelElement): boolean; fieldOf?(): unknown };
  sentPanels(el: object | null): AnsweredPanelElement[];
  sentRows(panel: AnsweredPanelElement): AnsweredPanelElement[];
  sentJoin(el: object, a: AnsweredPanelElement, b: AnsweredPanelElement): void;
}
// the small card's record as a test builds it by hand: its box, the seat over its
// answer and the answer, and the panel standing in the seat with its reply's name
interface AnsweredPanelSmallCard {
  box: AnsweredPanelElement;
  answwrap: AnsweredPanelElement;
  reply: AnsweredPanelElement;
  answ: AnsweredPanelElement | null;
  answId: string | null;
}
// a run a test's own animate() hands back and keeps to read (the send morph tests'
// older.animate and el.reply.animate): the keyframes and timing it was handed, whether
// it was cancelled, and its cancel
interface AnsweredPanelGlide {
  keys: SentFlightDrawnKey[];
  options: SentFlightDrawnTiming;
  cancelled?: boolean;
  cancel(): void;
}

// ---- card-picture.test.cts: the document model -----------------------------------

// page-event-model.cts's node, named so the model's nodes can extend it
type CardPictureModelNode = InstanceType<import("../page-event-model.cts").Api["Node"]>;
// a keyframe the page's picture code hands animate(): the transform of the copy or of
// a box of its cut, and the copy's or the veil's strength
interface CardPictureKeyframe {
  transform?: string;
  opacity?: number | string;
}
// the timing the page's picture code hands animate(): its length, its curve and its fill
interface CardPictureTiming {
  duration: number;
  easing?: string;
  fill?: string;
}
// an animation the model's animate() hands back and keeps on its node (fixture's
// element): what it was handed, where it stands, its finish handler, and its cancel
// and finish, which a test calls to run it out
interface CardPictureAnimation {
  keyframes: CardPictureKeyframe[];
  timing: CardPictureTiming;
  playState: string;
  currentTime: number;
  onfinish: (() => void) | null;
  cancel(): void;
  finish(): void;
}
// a box as the model lays a node out (rect): its place and its size
interface CardPictureBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
// a box as the model reports it (getBoundingClientRect): its place, its size and its
// far edges
interface CardPictureRect extends CardPictureBox {
  right: number;
  bottom: number;
}
// the class list of a model element, over its own set of classes
interface CardPictureClassList {
  add(...c: string[]): void;
  remove(...c: string[]): void;
  contains(c: string): boolean;
  toggle(c: string, on?: boolean): unknown;
}
// what a magic box was asked by the page guard (magicBox's view): the picture clicked
// and what had the focus before the press
interface CardPictureAsk {
  picture: CardPictureElement;
  back: CardPictureElement;
}
// a magic box's view as a test stands it in (magicBox): whether the box is expanded and
// can expand, what it was asked, and its way to expand for a picture
interface CardPictureBoxView {
  big: boolean;
  can: boolean;
  asked: CardPictureAsk[];
  picture(picture: CardPictureElement, back: CardPictureElement): boolean;
}
// an element of the model (fixture's element): page-event-model.cts's node, which
// events travel through, given an element's parts by the lines that make it, as the
// page guard and the picture code read and set them. its parent is an element, or for
// the html element the document; its matches and closest take a selector, where the
// node's own take none
interface CardPictureElement extends Omit<CardPictureModelNode, "parent" | "matches" | "closest"> {
  parent: CardPictureElement | CardPictureDocument | null;
  tag: string;
  tagName: string;
  ownerDocument: CardPictureDocument;
  children: CardPictureElement[];
  attrs: Record<string, string>;
  style: Record<string, string>;
  animations: CardPictureAnimation[];
  classList: CardPictureClassList;
  className: string;
  readonly parentElement: CardPictureElement | null;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  hasAttribute(k: string): boolean;
  href?: string;
  src?: string;
  download?: string;
  appendChild(child: CardPictureElement): CardPictureElement;
  append(...kids: CardPictureElement[]): void;
  remove(): void;
  readonly isConnected: boolean;
  focus(): void;
  contains(child: PageEventModelTarget | null): boolean;
  matches(sel: string): boolean;
  closest(sel: string): CardPictureElement | null;
  querySelector(sel: string): CardPictureElement | null;
  querySelectorAll(sel: string): CardPictureElement[];
  rect: CardPictureBox;
  getBoundingClientRect(): CardPictureRect;
  offsetWidth: number;
  offsetHeight: number;
  // the computed values it reports, and getPropertyValue where a test reads a custom property
  computed: Record<string, string | ((name: string) => string)>;
  animate(keyframes: CardPictureKeyframe[], timing: CardPictureTiming): CardPictureAnimation;
  click(): void;
  // a test's or the page's own: its id, a picture's words and size and whether it has
  // drawn, whether it drags, and a magic box's view
  id?: string;
  alt?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  complete?: boolean;
  draggable?: boolean;
  _view?: CardPictureBoxView;
}
// the model's document (fixture's doc): the window's node, holding its address, its
// window, its html and body, the focus, and the page's ways to make and find elements.
// it has no tag, no classes, no attributes and no children of its own: the html element
// hangs under it by its parent only, and the walks up stop at it or pass it by
interface CardPictureDocument extends Omit<CardPictureModelNode, "parent" | "getElementById" | "body" | "activeElement"> {
  parent: CardPictureWindow;
  tag?: undefined;
  classList?: undefined;
  getAttribute?: undefined;
  children?: CardPictureElement[];
  baseURI: string;
  defaultView: CardPictureWindow;
  documentElement: CardPictureElement;
  body: CardPictureElement;
  activeElement: CardPictureElement;
  createElement(tag: string): CardPictureElement;
  getElementById(id: string): CardPictureElement | null;
}
// an event as the model's elements are sent it (dispatch, through the test's own send,
// press, touch and wheel): at an element, with a pointer's, a click's and the fingers'
// fields where it has them
interface CardPictureEvent extends PageEventModelEvent {
  target: CardPictureElement;
  pointerType?: string;
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  detail?: number;
  touches?: { clientX: number; clientY: number }[];
  changedTouches?: { clientX: number; clientY: number }[];
}
// the fields a test's event carries over dispatch's own (fixture's send and press)
type CardPictureEventFields = Partial<Omit<CardPictureEvent, "target">> & { target?: PageEventModelTarget };
// the model's window (fixture's win): the root of the model, with its document, the
// browser's navigator, address and size, and the page's media and style queries. no tag,
// no classes and no attributes, as the walks up read it; its listeners hear events sent
// at the model's elements
interface CardPictureWindow extends CardPictureModelNode {
  parent: null;
  tag?: undefined;
  classList?: undefined;
  getAttribute?: undefined;
  document: CardPictureDocument;
  navigator: { platform: string; clipboard: { writeText(text: string): Promise<void> } };
  location: URL;
  innerWidth: number;
  innerHeight: number;
  matchMedia(q: string): { matches: boolean };
  getComputedStyle(el: CardPictureElement): Record<string, string | ((name: string) => string)>;
  addEventListener(type: string, fn: (e: CardPictureEvent) => void, options?: any): void;
}
// any node of the model a walk up the parents passes: an element, the document or the
// window
type CardPictureModelPlace = CardPictureElement | CardPictureDocument | CardPictureWindow;
// a timer the model holds rather than runs (fixture's fake setTimeout): its callback and
// the model's time it is due at
interface CardPictureTimer {
  fn: () => void;
  at: number;
}

// ---- card-display-helpers.test.cts ----------------------------------------------------

// a stand-in element of the sandbox's document (el): its tag, classes, words, data,
// attributes and children, as card-logic.js's display helpers read and set them, and a
// picture's address once the helpers have made it one
interface CardDisplayFakeNode {
  tagName: string;
  style: Record<string, string>;
  className: string;
  children: CardDisplayFakeNode[];
  textContent: string;
  dataset: Record<string, string>;
  parentNode: CardDisplayFakeNode | null;
  attributes: Record<string, string>;
  classList: CardDisplayFakeClassList;
  appendChild(child: CardDisplayFakeNode): CardDisplayFakeNode;
  prepend(child: CardDisplayFakeNode): CardDisplayFakeNode;
  insertBefore(child: CardDisplayFakeNode, before: CardDisplayFakeNode | null): CardDisplayFakeNode;
  remove(): void;
  setAttribute(name: string, value: unknown): void;
  addEventListener(type: string, listener: unknown): void;
  querySelector(selector: string): CardDisplayFakeNode | null;
  querySelectorAll(selector: string): CardDisplayFakeNode[];
  src?: string;
}
// the class list of a stand-in element, over its className
interface CardDisplayFakeClassList {
  add(...added: string[]): void;
  remove(...gone: string[]): void;
  toggle(name: string, force?: boolean): boolean;
  contains(name: string): boolean;
}

// ---- card-links.test.cts and card-links-all.test.cts ------------------------------------

// a link as a card keeps it in state.json (server.py's box links): the card it goes to,
// and when it was made and by which agent, as the board or a hand edit left them
interface CardLinksSavedLink {
  to: string;
  ts: unknown;
  agent: unknown;
}
// a card in state.json as the link tests read and edit it: its id, its lane, when it
// was made, and the links it starts, where it has any
interface CardLinksSavedCard {
  id: string;
  project?: string;
  ts?: number;
  links?: CardLinksSavedLink[];
}
// state.json as the link tests read and write it: its revision, its cards, and the Bin,
// each entry with when it went in and its card
interface CardLinksState {
  rev: number;
  boxes: CardLinksSavedCard[];
  bin: { ts: number; card: CardLinksSavedCard }[];
}

// ---- card-formatting.test.cts -------------------------------------------------------------

// node's http server, named so the interface below can extend it
type CardFormattingHttpServer = import("node:http").Server;
// the loopback server card-formatting.test.cts serves the pages from, bound to a tcp
// port before it reads its address: its address is the port's, never a pipe's name
interface CardFormattingServer extends CardFormattingHttpServer {
  address(): import("node:net").AddressInfo;
}
