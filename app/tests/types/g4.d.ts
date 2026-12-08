// types for the board's tests of batch g4, global, types only

// ---- mac-text-selection.test.cts ---------------------------------------------------

// a stand-in element of the selection cascade checks (body, and what node() makes): its
// tag, its classes, the element it sits in, its attributes and its id
// (mac-text-selection.test.cts)
interface MacTextSelectionNode {
  tag: string;
  classes: string[];
  parent?: MacTextSelectionNode;
  attrs: Record<string, string>;
  id?: string;
}
// a user-select declaration of the shipped css as the cascade checks rank it (rules):
// its selector's parts, the property, its value, and its rank (important, specificity,
// source order) (mac-text-selection.test.cts)
interface MacTextSelectionRule {
  parts: string[];
  property: string;
  value: string;
  rank: number[];
}

// ---- magic-box-expanded-keys.test.cts ----------------------------------------------

// a message the stand-in windows hand their message listeners: from the page's parent
// (the board), the box's page, or elsewhere, with what it carries (pageSide's send and
// stray, boardSide's load; magic-box-expanded-keys.test.cts)
interface MagicBoxExpandedKeysMessage {
  source: unknown;
  data: unknown;
}
// a message listener the widget's page script or the box's view adds to its stand-in
// window (addEventListener; magic-box-expanded-keys.test.cts)
type MagicBoxExpandedKeysOnMessage = (e: MagicBoxExpandedKeysMessage) => void;
// a listener the widget's page script adds to its stand-in window: its event, its
// function and whether it is in capture (pageSide; magic-box-expanded-keys.test.cts)
interface MagicBoxExpandedKeysListener {
  type: string;
  f: MagicBoxExpandedKeysOnMessage;
  capture?: boolean;
}
// the widget's page with its own script running in a stand-in window (pageSide): its
// context, its parent and the element with its focus, the keydowns the script
// dispatched there (made by the context's own KeyboardEvent, any as the vm hands them
// back), and a message to it from the board or from elsewhere
// (magic-box-expanded-keys.test.cts)
interface MagicBoxExpandedKeysPage {
  ctx: import("node:vm").Context;
  parent: { postMessage(): void };
  focused: { dispatchEvent: (e: unknown) => number };
  dispatched: any[];
  send: (data: unknown) => void;
  stray: (data: unknown) => void;
}

// ---- magic-box-kept-browser.test.cts -----------------------------------------------

// the meter every page in the test's browser gets ahead of the hush (__tap): the
// loudest sample a context has sent its own output of late, and a clip's muted as the
// browser has it, past the page's own (magic-box-kept-browser.test.cts)
interface MagicBoxKeptBrowserTap {
  peak: (c: BaseAudioContext) => number;
  muted: (m: HTMLMediaElement) => boolean;
}

// ---- magic-box-key.test.cts --------------------------------------------------------

// the stand-in document of the key's world (world): what has the focus, and the body
// (magic-box-key.test.cts)
interface MagicBoxKeyDoc {
  activeElement: object | null;
  body: { id: string };
}
// the card's stand-in typing box (world's ta): its selection, kept as a start, an end
// and a way, the focus taken and let go, and the selection set (magic-box-key.test.cts)
interface MagicBoxKeyField {
  start: number;
  end: number;
  dir: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly selectionDirection: string;
  focus(o: FocusOptions): void;
  blur(): void;
  setSelectionRange(a: number, b: number, d: string): void;
}
// what the stand-in typing box was asked (world's calls): the focus with its options,
// letting it go, and a selection with its ends and way (magic-box-key.test.cts)
type MagicBoxKeyCall = ["focus", FocusOptions] | ["blur"] | ["range", number, number, string];
// a card's parts as the page reads them (els, and the card holding the board's keys):
// its typing box, and whether that has the focus and wears the editor (magic-box-key.test.cts)
interface MagicBoxKeyCardEl {
  ta: MagicBoxKeyField;
  field: { focused: () => boolean; formatted: () => boolean };
}
// the card holding the board's keys (boardResponseCard): its id and its parts
// (magic-box-key.test.cts)
interface MagicBoxKeyCard {
  id: string;
  el: MagicBoxKeyCardEl;
}
// the stand-in box beside the card (MB.el): its style, what is in it, and its classes
// (magic-box-key.test.cts)
interface MagicBoxKeyBoxEl {
  style: { visibility?: string };
  contains: (n: unknown) => boolean;
  classList: { contains: (c: string) => boolean; toggle: (c: string, yes: boolean) => unknown };
}
// where the person was on the card as the box took the keys (MB.came, the page's
// keysCame): the card, its typing box and that box's selection (magic-box-key.test.cts)
interface MagicBoxKeyCame {
  id: string;
  ta: MagicBoxKeyField;
  start: number;
  end: number;
  dir: string;
}
// the page's box as the key's functions read it (MB): its element, its card's id, and
// where the person came from, which the page writes (magic-box-key.test.cts)
interface MagicBoxKeyMB {
  el: MagicBoxKeyBoxEl;
  id: string;
  came?: MagicBoxKeyCame | null;
}
// a listener the page adds to the board's stand-in window (the box's pointerdown),
// handed what was pressed (world's click; magic-box-key.test.cts)
type MagicBoxKeyPointerListener = (e: { target: unknown }) => void;
// the page's names the key's functions run with (world's sandbox): the box, the cards'
// parts, the document, the card on screen, whether one is being drafted, the piped
// response's key, the card holding the board's keys, and the window's listeners
// (magic-box-key.test.cts)
interface MagicBoxKeySandbox {
  MB: MagicBoxKeyMB;
  els: Record<string, MagicBoxKeyCardEl>;
  document: MagicBoxKeyDoc;
  shownId: string;
  draft: boolean;
  pipeJump: () => boolean;
  boardResponseCard: () => MagicBoxKeyCard | null;
  card: MagicBoxKeyCard | null;
  addEventListener: (type: string, fn: MagicBoxKeyPointerListener) => void;
}
// a key pressed in the key's world (world's press): control and option held unless
// said, the key, and whether its default was prevented (magic-box-key.test.cts)
interface MagicBoxKeyPress {
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  key: string;
  defaultPrevented: boolean;
  preventDefault(): void;
}
// a world with a card on screen and a box beside it (world): its document, the box's
// classes, a frame in the box, the typing box, the cards' parts, the box, the context
// the page's functions run in, what the typing box was asked, the page's names and
// listeners, a key pressed and whether the box is held, what is in the box, and a
// click (magic-box-key.test.cts)
interface MagicBoxKeyWorld {
  doc: MagicBoxKeyDoc;
  classes: Set<string>;
  frame: { where: string; blur(): void };
  ta: MagicBoxKeyField;
  els: Record<string, MagicBoxKeyCardEl>;
  MB: MagicBoxKeyMB;
  ctx: import("node:vm").Context;
  calls: MagicBoxKeyCall[];
  sandbox: MagicBoxKeySandbox;
  listeners: Record<string, MagicBoxKeyPointerListener[]>;
  press: (key: string, extra?: object) => { e: MagicBoxKeyPress; done: boolean };
  held: () => boolean;
  inBox: Set<unknown>;
  click: (target: unknown) => void;
}
// a listener the box's page script adds to its stand-in window (the page's own page
// tests): its event, its function and whether it is in capture (magic-box-key.test.cts)
interface MagicBoxKeyPageListener {
  type: string;
  f: (e: unknown) => void;
  capture?: boolean;
}
// a message listener the box's view adds to the board's stand-in window, as the test
// hands it what a frame said (magic-box-key.test.cts)
type MagicBoxKeyOnMessage = (e: { source: unknown; data: unknown }) => void;
// the stand-in box the view is made on: its body, found by its class, and no child
// (magic-box-key.test.cts)
interface MagicBoxKeyViewBox {
  querySelector: (s: string) => object | null;
  lastElementChild: null;
}

// ---- magic-box-navigation-browser.test.cts -----------------------------------------

// the outside listener and the board's stand-in site (before), each bound to a tcp
// port on 127.0.0.1 before its address is read: its address is the port's, never a
// pipe's name (magic-box-navigation-browser.test.cts)
interface MagicBoxNavigationBrowserServer extends MagicBoxNavigationBrowserHttpServer {
  address(): import("node:net").AddressInfo;
}
// node's http server, named so an interface can extend it (magic-box-navigation-browser.test.cts)
type MagicBoxNavigationBrowserHttpServer = import("node:http").Server;

// ---- magic-box-page-scroll.test.cts ------------------------------------------------

// a scroll the page's own script asks of its root (scrollTo): where to, and how
// (pageSide; magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollAsk {
  top: number;
  behavior: string;
}
// the page's scrolling root in its stand-in window (pageSide): where it stands, how
// tall it and the window are, and the scroll it is asked for (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollRoot {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  scrollTo: (o: MagicBoxPageScrollAsk) => void;
}
// a listener the page's own script adds to its stand-in window: its event, its
// function and whether it is in capture (pageSide; magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollListener {
  type: string;
  f: (e: unknown) => void;
  capture?: boolean;
}
// the stand-in window the page's own script runs in (pageSide): the board it posts
// its words to, its timers, its listeners, and its document, whose root is the one it
// scrolls and whose documentElement it bounces (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollWindow {
  parent: { postMessage: (...a: string[]) => number };
  setTimeout: (f: () => void) => number;
  addEventListener: (type: string, f: (e: unknown) => void, capture?: boolean) => number;
  document: {
    addEventListener(): void;
    body: null;
    scrollingElement: MagicBoxPageScrollRoot;
    documentElement: { animate: (...a: unknown[]) => { cancel(): void } };
  };
}
// a message listener the box's view adds to the board's stand-in window, as the test
// tells it what a page said or hands it a message as given (boardSide; magic-box-page-scroll.test.cts)
type MagicBoxPageScrollOnMessage = (e: { source: unknown; data: unknown }) => void;
// a key the box's view hands the board (its key hook) for what a page said of its
// keys: a keydown or keyup with what was held, on the board's body, that can be
// prevented (boardSide; magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollKey {
  type: string;
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  target: { id: string };
  preventDefault(): void;
}
// the hooks the board hands the box's view (boardSide): whether a page is laid out at
// the box's size, the placing after a draw, and where a page's keys go
// (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollHooks {
  sized?: boolean;
  placed?(): void;
  key?: (e: MagicBoxPageScrollKey) => unknown;
}
// the stand-in body of the box (boardSide): what the view writes on it and the kind of
// what it shows (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollBody {
  style: { setProperty(): void; removeProperty(): void };
  textContent: string;
  dataset: Record<string, string>;
  append(): void;
  addEventListener(): void;
  querySelector(): null;
}
// the stand-in box the view is made on (boardSide): its document and its body
// (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollBox {
  ownerDocument: unknown;
  querySelector: (s: string) => object | null;
  lastElementChild: null;
}
// the box's view with an agent's page drawn in it (boardSide): the view and its page as
// the vm hands them back, the page's window and what was posted to it, the keys the
// board heard, the box's body and the box, and a message to the board in the page's
// words or as given (magic-box-page-scroll.test.cts)
interface MagicBoxPageScrollBoard {
  v: any;
  run: any;
  win: { postMessage: (...a: unknown[]) => number };
  sent: unknown[][];
  heard: MagicBoxPageScrollKey[];
  body: MagicBoxPageScrollBody;
  el: MagicBoxPageScrollBox;
  tell: (text: string, source?: unknown) => void;
  hear: (message: { source: unknown; data: unknown }) => void;
}

// ---- magic-box-picture-browser.test.cts --------------------------------------------

// what the box shows in one animation frame (watchFrames, read by firstFrame): whether
// it is on screen, its picture's address, whether the picture is in and its own width,
// the box's width and height, and the picture's as drawn (magic-box-picture-browser.test.cts)
interface MagicBoxPictureBrowserFrame {
  shown: boolean;
  src: string | null;
  complete: boolean;
  natural: number;
  w: number;
  h: number;
  pw: number;
  ph: number;
}

// ---- magic-box-routes.test.cts -----------------------------------------------------

// the copied board's state.json as the test edits it before a restart (a box saved
// with a line style before the change): its cards, each with its id and its box's
// fields as saved, the rest as the board writes it (magic-box-routes.test.cts)
interface MagicBoxRoutesSavedState {
  boxes: { id: string; magic?: Record<string, unknown>; [field: string]: unknown }[];
  [field: string]: unknown;
}

// ---- magic-box-unit.test.cts -------------------------------------------------------

// the box's script as the tests read it (api()): MagicBox, with the genie it no longer
// has, which a test reads to see it is gone
interface MagicBoxUnitApi extends MagicBoxApi {
  genie?: undefined;
}

// the workspace a test hands MagicBox.place (fitAt, and the fits written out by hand):
// the stage's scale and shift, the room's right edge and the fit's clearance, each set
interface MagicBoxUnitFit extends MagicFit {
  scale: number;
  clear: number;
}

// a value a test hands a vm sandbox (vm.createContext({ ... })) or puts on a stand-in:
// a function or class standing in for the page's own (any, as a stand-in's arguments
// are), an object of such values, or a plain value
type MagicBoxUnitFake =
  | ((...args: any[]) => any)
  | (new (...args: any[]) => any)
  | { [name: string]: MagicBoxUnitFake }
  | object
  | string
  | number
  | boolean
  | null
  | undefined;
// the globals a test's vm sandbox starts with: the page's names, each a stand-in
type MagicBoxUnitSandbox = { [name: string]: MagicBoxUnitFake };

// the stand-in body of the box the view's two bands are worked on (the bands' tests):
// its scroll, the style properties it is given, its scroll listener and its words
interface MagicBoxUnitBandsBody {
  dataset: Record<string, string>;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  textContent: string;
  style: { setProperty: (k: string, v: string) => void };
  addEventListener: (type: string, fn: () => void) => void;
  appendChild(): void;
  querySelector: (s: string) => unknown;
}
// a stand-in a test hands the page's code running in a vm (an element, the view's
// hooks, a frame): its members, each a stand-in as a sandbox's globals are
type MagicBoxUnitStandIn = { [name: string]: MagicBoxUnitFake };

// a message listener the page's code adds to its window in a vm, as the tests call it
// with what a frame posted (the kept and loading views, the holder)
type MagicBoxUnitOnMessage = (e: { source: unknown; data: unknown }) => void;

// a stand-in node of the hold and keys checks (node(where)): where it is (the box,
// the card or the board), the times it took the focus, and its own focus and blur
interface MagicBoxUnitHoldNode {
  where: string;
  isConnected: boolean;
  focused: number;
  closest: (sel: string) => object | null;
  focus(): void;
  blur(): void;
}
// the stand-in box of the hold and keys checks: the nodes in it and its classes
interface MagicBoxUnitHoldBox {
  contains: (n: unknown) => boolean;
  classList: { contains: (c: string) => boolean; toggle: (c: string, yes?: boolean) => unknown };
}

// a listener a page's script added to its stand-in window (addEventListener), with the
// options it gave: true or an options object, any as the page's script hands it (the
// zoom guard's page, the phone's box script)
interface MagicBoxUnitWindowListener {
  fn: (e: object) => void;
  opts: any;
}
// an agent's page run on a Mac or a phone with the zoom guard (page(platform)): the
// listeners the guard added to its window, and an event fired at them, saying whether
// it was cancelled
interface MagicBoxUnitZoomPage {
  on: Record<string, MagicBoxUnitWindowListener[]>;
  fire: (type: string, e?: object) => boolean;
}

// the stand-in frame the holder makes for the agent's page (holderSide): its window
// once it is in the body, the page it was given, and its attributes and listeners
interface MagicBoxUnitHolderFrame {
  contentWindow: unknown;
  srcdoc: string;
  setAttribute: (k: string, v: string) => void;
  addEventListener: (type: string, f: () => void) => void;
}

// a stand-in frame the view makes for a page as its loads are counted (h): the
// events it was given listeners for, and its window
interface MagicBoxUnitLoadFrame {
  listens: string[];
  setAttribute(): void;
  addEventListener(type: string): void;
  clientWidth: number;
  isConnected: boolean;
  contentWindow: { id: number };
}

// a stand-in node the kept view makes (keptView's h): its tag and class, its style,
// whether it is in the body, and for a frame its window, the page it was given, its
// blurs and the body it went into
interface MagicBoxUnitKeptNode {
  tag: string;
  className?: string;
  style: { display?: string };
  listens: unknown[];
  setAttribute(): void;
  addEventListener(): void;
  clientWidth: number;
  readonly isConnected: boolean;
  remove(): void;
  contentWindow?: { id: number; postMessage: (m: unknown) => unknown };
  blur?: () => void;
  blurs?: number;
  parent?: MagicBoxUnitKeptBody;
  srcdoc?: string;
}
// the stand-in body of the kept view's box (keptView): its children in order
interface MagicBoxUnitKeptBody {
  style: { setProperty(): void; removeProperty(): void };
  dataset: Record<string, string>;
  childNodes: MagicBoxUnitKeptNode[];
  textContent: string;
  append(...n: MagicBoxUnitKeptNode[]): void;
  appendChild(n: MagicBoxUnitKeptNode): void;
  addEventListener(): void;
  querySelector(): null;
  classList: { remove(): void; add(): void };
}
// a page of the kept view as a test hands it back to say its loads and words (load,
// send, said): its frame, and its word once it is known
interface MagicBoxUnitKeptRun {
  frame: MagicBoxUnitKeptNode;
  word?: string;
}
// the kept view as the page's code hands it back from the vm (magicView), any, with
// the pages it keeps a list the tests look through (kept().some(r => ...))
type MagicBoxUnitKeptView = { kept(): any[]; [member: string]: any };

// the phone's box script run against stand-ins for its page (phoneBoxScript,
// phoneBoxPictures, and the phone's expand tests)

// keyframes played on a stand-in part (animate(part)): the part, what was asked, and the
// run's own state as the script and the test leave it (cancelled, finished, done by the
// test, and the end and place the script gives it)
interface MagicBoxUnitPhoneAnim {
  part: string;
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  startTime: number | null;
  cancelled: boolean;
  done?: boolean;
  finished: Promise<unknown>;
  cancel(): void;
  finish(): void;
  onfinish?: () => void;
  playState?: string;
  currentTime?: number;
  // set to null by the page once it puts the run away
  timeline?: unknown;
}
// a stand-in part's animate, which records what it played
type MagicBoxUnitPhoneAnimate = (keys: Keyframe[], opts: KeyframeAnimationOptions) => MagicBoxUnitPhoneAnim;
// a stand-in part's style: the properties the script writes, any as it writes them, and
// the setProperty and getPropertyValue the box's and the drawer's styles have
interface MagicBoxUnitPhoneStyle {
  [name: string]: any;
  setProperty?(name: string, value: string): void;
  getPropertyValue?(name: string): string;
}
// a stand-in part of the drawer (the list's names and rows): its animate, its style and
// where it ends
interface MagicBoxUnitPhonePart {
  animate: MagicBoxUnitPhoneAnimate;
  style: MagicBoxUnitPhoneStyle;
  getBoundingClientRect?: () => Partial<DOMRectReadOnly>;
}
// the stand-in box (#mbface): its height, style, button and listeners, and what the
// expand tests give it (its classes, and its popover's attributes and whether it is up)
interface MagicBoxUnitPhoneBox {
  offsetHeight: number;
  style: MagicBoxUnitPhoneStyle;
  querySelector: () => object;
  animate: MagicBoxUnitPhoneAnimate;
  getBoundingClientRect: () => Partial<DOMRectReadOnly>;
  on: Record<string, ((e: object) => void)[]>;
  addEventListener(type: string, fn: (e: object) => void): void;
  classList?: { add: (c: string) => unknown; remove: (c: string) => unknown; contains: (c: string) => boolean };
  attrs?: Record<string, string>;
  up?: boolean;
}
// the stand-in drawer (#tickets): its side, any as the script writes it (a test reads it
// again after the script has turned it), its size, classes and runs, and the style and
// top the test adds after (Object.assign)
interface MagicBoxUnitPhoneTickets {
  dataset: { side: any };
  clientWidth: number;
  clientHeight: number;
  classList: { contains: (c: string) => boolean; toggle: (c: string, on?: boolean) => unknown; remove: (c: string) => boolean; add: (c: string) => unknown };
  getAnimations: () => object[];
  animate: MagicBoxUnitPhoneAnimate;
  querySelector: () => null;
  style?: MagicBoxUnitPhoneStyle;
  getBoundingClientRect?: () => Partial<DOMRectReadOnly>;
}
// the stand-in body of the box the words scroll in
interface MagicBoxUnitPhoneBody {
  scrollHeight: number;
  clientHeight: number;
  querySelector: (s: string) => unknown;
  getBoundingClientRect: () => Partial<DOMRectReadOnly>;
  matches: () => boolean;
}
// the page's parts by id (getElementById): the box, the list's two parts and where the
// list ends
interface MagicBoxUnitPhoneParts {
  [id: string]: unknown;
  mbface: MagicBoxUnitPhoneBox;
  tikhead: MagicBoxUnitPhonePart;
  tiklist: MagicBoxUnitPhonePart;
  listEnd: number;
}
// the drawer's run as the stand-ins play it: whether the settings are out, the runs the
// drawer has going, and the landing of its run back once it is shut (closeDrawer)
interface MagicBoxUnitPhoneDrawer {
  settings: boolean;
  runs: { id?: string; transitionProperty?: string; finished: Promise<unknown> }[];
  land?: () => Promise<void>;
}
// the spring the page's runs use (listSpring), a straight one here
interface MagicBoxUnitPhoneSpring {
  ms: number;
  at: (t: number) => number;
  velocity: () => number;
}
// a card of the stand-in reading (lastState): its id, project, whether it is done, and
// its box
interface MagicBoxUnitPhoneCard {
  id: string;
  project: string;
  done: boolean;
  magic?: { open: boolean; rev: number; kind?: string };
}
// what the phone's box script hands the stand-in view (magicView's hooks): the two it is
// tested on, the page shown having loaded, and only pages that have loaded being kept
interface MagicBoxUnitPhoneHooks {
  loaded?: () => void;
  keepLoaded?: boolean;
  [name: string]: unknown;
}
// a box the stand-in view is drawn with: its kind, and an agent's page's card, revision
// and html, which a box whose body has not come yet is drawn without
interface MagicBoxUnitPhoneShown {
  kind: string;
  box?: string;
  rev?: number;
  html?: string;
  [name: string]: unknown;
}
// the stand-in view the phone's box script runs on: what it draws, holds and makes, the
// page it shows, and the parts that would glide with the box (none: it shows no picture)
interface MagicBoxUnitPhoneView {
  body: MagicBoxUnitPhoneBody;
  page: MagicBoxUnitPhoneShown | null;
  want: () => { height: number };
  waiting: () => boolean;
  draw: (box: MagicBoxUnitPhoneShown, seen: unknown, hold?: boolean) => void;
  load: () => boolean;
  loading: () => boolean;
  clear(): void;
  solo(): void;
  widgetSync(): void;
  keepOnly(): void;
  parts: () => { moves: unknown[]; picture: null; rides: unknown[] };
}
// the agents' pages the stand-in view was asked for: the one held for the card's
// settling, those made in order, those the test has let load, and the script's hooks
interface MagicBoxUnitPhonePages {
  held: MagicBoxUnitPhoneShown | null;
  made: MagicBoxUnitPhoneShown[];
  loaded: Set<MagicBoxUnitPhoneShown>;
  hooks: MagicBoxUnitPhoneHooks | null;
}
// the phone's globals the box script runs among, the vm's context: any as the script
// leaves them, with the ones a test replaces with its own (its fetch and its computed
// style) and the reading a test changes
interface MagicBoxUnitPhoneContext extends NodeJS.Dict<any> {
  fetch: (url: string) => Promise<unknown>;
  getComputedStyle: (el: any) => unknown;
  lastState: { boxes: MagicBoxUnitPhoneCard[] };
}
// the stand-in body of the phone's tall page checks: the style properties the view sets
interface MagicBoxUnitTallBody {
  style: { props: Record<string, string>; setProperty(k: string, v: string): void; removeProperty(k: string): void };
  textContent: string;
  dataset: Record<string, string>;
  append(): void;
  addEventListener(): void;
  querySelector(): null;
}

// the shared view's expand and zoom checks, and the Mac's expanded box (expandView,
// zoomBox, boardBig)

// the stand-in body of the shared view's expand checks (expandView): its data, and
// its style, which keeps the properties set on it (props)
interface MagicBoxUnitExpandBody {
  dataset: Record<string, string>;
  addEventListener(): void;
  querySelector: () => null;
  style: { props: Record<string, string>; setProperty(k: string, v: string): void; getPropertyValue(k: string): string };
}

// a keyframe animation played on a stand-in node of the zoom checks (make's animate):
// its frames and options as the view gave them, and whether it was cancelled
interface MagicBoxUnitZoomBoxAnim {
  keys: unknown;
  opts: unknown;
  cancelled: boolean;
  finish(): void;
  cancel(): void;
}
// a stand-in node of the zoom checks' small model of the box (zoomBox's make): its tag,
// the node it is in and its children, its classes, style, data and animations, the
// lookups the view makes, and the sizes and picture fields the tests and the view
// give it as they go (offsetWidth, naturalWidth, src, captured and the like, any as
// they are set)
interface MagicBoxUnitZoomBoxNode {
  tag: string;
  parent: MagicBoxUnitZoomBoxNode | null;
  children: MagicBoxUnitZoomBoxNode[];
  style: Record<string, string>;
  dataset: Record<string, string>;
  anims: MagicBoxUnitZoomBoxAnim[];
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  classList: {
    add: (...c: string[]) => void;
    remove: (...c: string[]) => void;
    contains: (c: string) => boolean;
    toggle: (c: string, on?: boolean) => unknown;
  };
  appendChild(c: MagicBoxUnitZoomBoxNode): MagicBoxUnitZoomBoxNode;
  remove(): void;
  querySelector(sel: string): MagicBoxUnitZoomBoxNode | null;
  closest(sel: string): MagicBoxUnitZoomBoxNode | null;
  animate(keys: unknown, opts: unknown): MagicBoxUnitZoomBoxAnim;
  setPointerCapture(): void;
  [member: string]: any;
}
// what a zoom check asks of its box (zoomBox): an image or a markdown box, the
// stage's scale, and the view's hooks (the page's expand, given what had the focus)
interface MagicBoxUnitZoomBoxOptions {
  kind?: string;
  scale?: number;
  hooks?: { expand?: (back: unknown) => boolean };
}

// a class list kept in a set, as boardBig's stand-ins wear it (set(s))
interface MagicBoxUnitBoardBigClasses {
  add: (...c: string[]) => void;
  remove: (...c: string[]) => void;
  contains: (c: string) => boolean;
}
// a stand-in field of the board that takes the focus (boardBig's field): its name, and
// a blur a test gives a page in the box
interface MagicBoxUnitBoardBigField {
  name: string;
  isConnected: boolean;
  focus(): void;
  blur?: () => void;
}
// the stand-in document of the board's expanded box (boardBig): what has the focus,
// the body's classes, and the stage it finds by id
interface MagicBoxUnitBoardBigDoc {
  activeElement: unknown;
  body: { classList: MagicBoxUnitBoardBigClasses };
  getElementById: () => { getBoundingClientRect: () => { x: number; y: number } };
}
// a keyframe animation a Mac check's stand-in animate hands back (MB.el.animate,
// MB.line.animate): its frames and options (flat copies, any as JSON hands them back),
// how far it has got, and the onfinish the page gives it
interface MagicBoxUnitBoardBigAnim {
  keys: any;
  opts: any;
  cancelled?: boolean;
  playState?: string;
  currentTime?: number;
  cancel(): void;
  onfinish?: () => void;
}
// the board's MB as boardBig stands it in: the box, its lines to the card, its body
// and shade, where the keys came from, the view's expand and the parts that would glide
// with the box (none: it shows no picture), and the move and the lines' fade the page
// keeps on it as they play
interface MagicBoxUnitBoardBigMB {
  el: { classList: MagicBoxUnitBoardBigClasses; style: Record<string, string>; contains: (x: unknown) => boolean; animate: (keys: unknown, opts: unknown) => unknown };
  body: { style: Record<string, string>; querySelector: (sel: string) => unknown };
  shade: { style: Record<string, string> };
  came: { ta: MagicBoxUnitBoardBigField } | null;
  // the veil that draws the box's strength on its way, and the moves of its parts
  veil: { animate: (keys: unknown, opts: unknown) => { cancel(): void } };
  moveParts: unknown[];
  view: { big: boolean; waiting: () => boolean; expand(on: boolean): void; solo: (img: unknown) => unknown;
    parts: () => { moves: unknown[]; picture: null; rides: unknown[] }; page?: unknown };
  move?: unknown;
}
// the vm context the board's expanded box runs in (boardBig): the page's names, any as
// the vm holds them, and the hold a test puts in place of the page's (magicHold)
interface MagicBoxUnitBoardBigContext extends NodeJS.Dict<any> {
  magicHold?: (inside: boolean) => void;
}

// an animation the box's popover motions play on a stand-in box (the board's box motions test):
// what it was asked, whether it was let go, its end and a way to end it
interface MagicBoxUnitMotion {
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  cancelled: boolean;
  onfinish: (() => void) | null;
  cancel: () => void;
  finish: () => void;
}

// the stand-in MB of the check of the keys moving while the box is on its way: the
// box's classes and its animate, and its move and where the keys came from
interface MagicBoxUnitMacKeysMB {
  el: { classList: { contains: (c: string) => boolean; toggle: (c: string, yes?: boolean) => unknown } };
  veil: { animate: (keys: unknown, opts: unknown) => { cancel(): void } };
  moveParts: unknown[];
  move: unknown;
  came: unknown;
}

// ---- sent-attachments.test.cts -----------------------------------------------------

// a node of the stand-in dom the bubbles are drawn in: an element or a text node, told
// apart by nodeType (sent-attachments.test.cts)
type SentAttachmentsNode = SentAttachmentsElement | SentAttachmentsText;
// a text node of the stand-in dom (textNode): its words, the element it stands in and
// its removal (sent-attachments.test.cts)
interface SentAttachmentsText {
  nodeType: 3;
  textContent: string;
  parentNode: SentAttachmentsElement | null;
  remove(): void;
}
// a stand-in element's style (styleOf): its three methods, and each property the page
// writes as a string (sent-attachments.test.cts)
interface SentAttachmentsStyle {
  setProperty(name: string, value: unknown): void;
  getPropertyValue(name: string): string;
  removeProperty(name: string): void;
  [property: string]: any;
}
// what a stand-in element's listener is handed when the test fires an event on it:
// the event's type and the element (fire; sent-attachments.test.cts)
type SentAttachmentsListener = (e: { type: string; target: SentAttachmentsElement }) => void;
// a drawing a stand-in canvas was asked for: what was drawn and at what size (drawn;
// sent-attachments.test.cts)
interface SentAttachmentsDrawing {
  source: unknown;
  w: number;
  h: number;
}
// what a stand-in canvas hands toBlob's callback in place of a file: the type and
// quality asked for and the canvas's size (sent-attachments.test.cts)
interface SentAttachmentsBlob {
  type?: string;
  quality?: number;
  width?: number;
  height?: number;
}
// what a stand-in canvas is given on top of an element (element, for a canvas): its
// size, the drawings it was asked for, its context and its toBlob
// (sent-attachments.test.cts)
interface SentAttachmentsCanvasParts {
  width: number;
  height: number;
  drawn: SentAttachmentsDrawing[];
  getContext: () => { drawImage: (source: unknown, x: number, y: number, w: number, h: number) => void };
  toBlob: (done: (blob: SentAttachmentsBlob) => void, type?: string, quality?: number) => void;
}
// an element of the stand-in dom (element): its tag, classes, attributes and place in
// the tree, its listeners and the events the test fires, its markup and words, its
// selector reads and its copy, and what a video, a canvas or a picture is given on top
// (Object.assign there, Image, and what card-logic.js sets: a player's frame, a
// picture's size, decode and onload, an address) (sent-attachments.test.cts)
interface SentAttachmentsElement {
  tagName: string;
  readonly isConnected: boolean;
  nodeType: 1;
  parentNode: SentAttachmentsElement | null;
  dataset: Record<string, string>;
  style: SentAttachmentsStyle;
  childNodes: SentAttachmentsNode[];
  readonly parentElement: SentAttachmentsElement | null;
  readonly children: SentAttachmentsElement[];
  className: string;
  classList: {
    add: (...n: string[]) => void;
    remove: (...n: string[]) => void;
    contains: (c: string) => boolean;
    toggle: (c: string, on?: boolean) => boolean;
  };
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  hasAttribute: (name: string) => boolean;
  removeAttribute: (name: string) => void;
  appendChild(kid: SentAttachmentsNode): SentAttachmentsNode;
  append: (...added: SentAttachmentsNode[]) => void;
  insertBefore(kid: SentAttachmentsNode, ref: SentAttachmentsNode): SentAttachmentsNode;
  remove(): void;
  addEventListener(type: string, fn: SentAttachmentsListener): void;
  removeEventListener(type: string, fn: SentAttachmentsListener): void;
  fire(type: string): void;
  listening: (type: string) => number;
  innerHTML: string;
  textContent: string;
  querySelectorAll: (selector: string) => SentAttachmentsElement[];
  querySelector: (selector: string) => SentAttachmentsElement | null;
  closest(selector: string): SentAttachmentsElement | null;
  cloneNode(deep?: boolean): SentAttachmentsElement;
  readyState?: number;
  currentTime?: number;
  videoWidth?: number;
  videoHeight?: number;
  width?: number;
  height?: number;
  drawn?: SentAttachmentsDrawing[];
  getContext?: SentAttachmentsCanvasParts["getContext"];
  toBlob?: SentAttachmentsCanvasParts["toBlob"];
  naturalWidth?: number;
  naturalHeight?: number;
  decode?: () => Promise<void>;
  onload?: () => void;
  src?: string;
}
// the stand-ins the sandbox's context starts with that the page calls with arguments:
// the document over the stand-in body and the object urls, the rest as the test
// writes them (sandbox; sent-attachments.test.cts)
interface SentAttachmentsGlobals {
  document: {
    body: SentAttachmentsElement;
    createElement: (tag: string) => SentAttachmentsElement;
    querySelectorAll: (s: string) => SentAttachmentsElement[];
    querySelector: (s: string) => SentAttachmentsElement | null;
  };
  URL: { createObjectURL: () => string; revokeObjectURL: (url: string) => void };
  [name: string]: unknown;
}
// the context card-logic.js and the desktop's deskMessage run in (sandbox), with the
// reader of its constants the test sets on it (context.read); its other names stay
// any (sent-attachments.test.cts)
type SentAttachmentsContext = import("node:vm").Context & { read: (name: string) => any };
// a sandbox (sandbox): its context, the stand-in body, and the object urls made and
// let go (sent-attachments.test.cts)
interface SentAttachmentsSandbox {
  context: SentAttachmentsContext;
  body: SentAttachmentsElement;
  urls: { made: number; revoked: string[] };
}
// what card-logic.js keeps of a square's picture (the tray item's still): its address
// and its size (sent-attachments.test.cts)
interface SentAttachmentsStill {
  url: string;
  width: number;
  height: number;
}
// a file picked into the tray, as trayAdd makes one (picked): its key, file, name,
// kind and size, its upload's progress and state, the urls the tray lets go, the
// square and its parts, and the still card-logic.js keeps once the square has drawn
// (sent-attachments.test.cts)
interface SentAttachmentsTrayItem {
  key: string;
  file: object;
  name: string;
  kind: string;
  ext: string;
  total: number;
  sent: number;
  tries: number;
  measured: boolean;
  urls: string[];
  state: string;
  sq: SentAttachmentsElement;
  face: SentAttachmentsElement;
  veil: SentAttachmentsElement;
  arc: SentAttachmentsElement;
  still?: SentAttachmentsStill;
  // the draw record trayAdd starts for it (mediaMake); the tests only hand it on and ask if it is there
  rec?: object;
}

// ---- sent-box-scroll-motion.test.cts -----------------------------------------------

// the waiting panel's lane as readLane reads it in the page on a frame of a run: whether
// the panel is in motion and open, whether the lane overflows, its overflow and
// scrollbar width, its gutter, and its last message's right edge, null with none
// (pressAndWatch's frames; sent-box-scroll-motion.test.cts)
interface SentBoxScrollMotionLane {
  motion: boolean;
  open: boolean;
  overflows: boolean;
  overflowY: string;
  scrollbarWidth: string;
  gutter: number;
  rowRight: number | null;
}

// ---- sent-bubble-fixes.test.cts ----------------------------------------------------

// the context card-logic.js runs in (load), with the reader of its constants the test
// sets on it (context.read); its other names stay any (sent-bubble-fixes.test.cts)
type SentBubbleFixesContext = import("node:vm").Context & { read: (name: string) => any };
// a frame callback a stand-in page's requestAnimationFrame keeps: the flight's frames
// are run with the clock, the band's held room with nothing (sent-bubble-fixes.test.cts)
type SentBubbleFixesFrame = (now?: number) => void;
// a box laid out on a stand-in page by its left, top, width and height (FROM, TO, set,
// the flying box read back; sent-bubble-fixes.test.cts)
interface SentBubbleFixesRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
// a box as getBoundingClientRect hands one back on a stand-in page, its right and
// bottom too (sent-bubble-fixes.test.cts)
interface SentBubbleFixesClientRect extends SentBubbleFixesRect {
  right: number;
  bottom: number;
}
// the style a stand-in page's element is made with (page's style): its four methods,
// each write noted; the proxy over it answers every other property
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesStyleApi {
  setProperty(name: string, value: unknown): void;
  getPropertyValue(name: string): string;
  getPropertyPriority(): string;
  removeProperty(name: string): void;
  [property: string | symbol]: any;
}
// a stand-in element's style as the proxy answers it: the methods above, and every
// property the page writes, "" until written, the transform and the clip's size among
// them (sent-bubble-fixes.test.cts)
interface SentBubbleFixesStyle extends SentBubbleFixesStyleApi {
  transform: string;
  width: string;
  height: string;
}
// an element of the stand-in page a flight runs on (page's element): its tag, classes,
// style, attributes and place in the tree, the box it is laid out at and the sizes,
// font, fill and corner the page reads, its tree's reads and writes, and the
// animations it was handed, which the test reads back (sent-bubble-fixes.test.cts)
interface SentBubbleFixesNode {
  tagName: string;
  classes: Set<string>;
  style: SentBubbleFixesStyle;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  children: SentBubbleFixesNode[];
  parentElement: SentBubbleFixesNode | null;
  layout: SentBubbleFixesRect;
  offsetWidth: number;
  offsetHeight: number;
  scrollTop: number;
  scrollLeft: number;
  value: string;
  textContent: string;
  font: number;
  line: number;
  fill: string;
  radius: number;
  className: string;
  classList: {
    add: (...n: string[]) => void;
    remove: (...n: string[]) => void;
    contains: (n: string) => boolean;
    toggle: (n: string, on?: boolean) => unknown;
  };
  readonly isConnected: boolean;
  getBoundingClientRect(): SentBubbleFixesClientRect;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  removeAttribute: (k: string) => void;
  appendChild(child: SentBubbleFixesNode): SentBubbleFixesNode;
  append: (...kids: SentBubbleFixesNode[]) => void;
  remove(): void;
  querySelectorAll(sel: string): SentBubbleFixesNode[];
  querySelector: (sel: string) => SentBubbleFixesNode | null;
  cloneNode(deep?: boolean): SentBubbleFixesNode;
  animations: SentFlightDrawnLayerRun[];
  animate(keys: SentFlightDrawnLayerKey[], options: SentFlightDrawnTiming): SentFlightDrawnLayerRun;
}
// the stand-ins a test hands load for card-logic.js's context: the stand-in page's
// document, its frames, and its computed styles, the rest as the test writes them
// (page, the band's and the fade's tests; sent-bubble-fixes.test.cts)
interface SentBubbleFixesFakes {
  document?: { body: SentBubbleFixesNode; createElement: (tag: string) => SentBubbleFixesNode };
  requestAnimationFrame?: (fn: SentBubbleFixesFrame) => number;
  getComputedStyle?: (node: SentBubbleFixesNode) => Partial<CSSStyleDeclaration>;
  [name: string]: unknown;
}
// the parts of the card a flight is armed on (page's el): the card, its typing box,
// the bubble the send lands in, the seat, and the answer's parts a test sets
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesCardParts {
  box: SentBubbleFixesNode;
  ta: SentBubbleFixesNode;
  sent: SentBubbleFixesNode | null;
  sentwrap: SentBubbleFixesNode;
  answwrap: SentBubbleFixesNode | null;
  reply: SentBubbleFixesNode | null;
}
// the flight armSentMotion hands back, played once the bubble stands in its seat
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesMotion {
  play(): void;
}
// the stand-in page a flight runs on (page): the context and the card's parts, arming,
// seating and flying a send, a frame at a moment of the clock, the flying shell and
// the box it draws, making and laying out an element, and the log of the page's reads
// and writes with its switch (sent-bubble-fixes.test.cts)
interface SentBubbleFixesPage {
  context: SentBubbleFixesContext;
  el: SentBubbleFixesCardParts;
  arm: () => SentBubbleFixesMotion;
  seat: (motion: SentBubbleFixesMotion, landing?: SentBubbleFixesRect) => SentBubbleFixesNode;
  fly: () => SentBubbleFixesNode;
  frame: (now: number) => void;
  shell: () => SentBubbleFixesNode | null;
  box: () => SentBubbleFixesRect;
  make: (tag?: string, cls?: string) => SentBubbleFixesNode;
  set: (node: SentBubbleFixesNode, r: SentBubbleFixesRect) => void;
  log: string[];
  logging: (on: boolean) => void;
}
// the scroller the answer stands in for the band's test (scroller): its scroll, its
// height, the band's run-out, its style's custom properties and its scroll listener
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesScroller {
  scrollTop: number;
  clientHeight: number;
  band: number;
  readonly scrollHeight: number;
  style: {
    setProperty: (k: string, v: unknown) => void;
    getPropertyValue: (k: string) => string;
    removeProperty: (k: string) => void;
  };
  addEventListener(): void;
}
// a stand-in part's style for the snap test (style): the two methods the snap calls,
// and the proxy over it answering every other property, "" until written
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesSnapStyle {
  getPropertyValue(k: string): string;
  setProperty(k: string, v: string): void;
  [property: string | symbol]: any;
}
// the stand-in card the desktop's snapCard is run on (the snap test's el): its box,
// selected, the answer and its scroller, the bars under it, and the title
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesSnapCard {
  box: { classList: { contains: (c: string) => boolean } };
  reply: { style: SentBubbleFixesSnapStyle; children: { getBoundingClientRect: () => SentBubbleFixesClientRect }[]; childNodes: SentBubbleFixesSnapText[] };
  replyview: { style: SentBubbleFixesSnapStyle; scrollTop: number; getBoundingClientRect: () => SentBubbleFixesClientRect };
  pendwrap: { getBoundingClientRect: () => SentBubbleFixesClientRect };
  sentwrap: { getBoundingClientRect: () => SentBubbleFixesClientRect };
  answ: null;
  answwrap: null;
  titleEl: { style: SentBubbleFixesSnapStyle };
}
// the stand-in answer's words (the snap test's text node): a text node, its words, the
// answer it stands in and the boxes of its lines, which a range set on it reads back
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesSnapText {
  nodeType: number;
  textContent: string;
  parentElement: unknown;
  rects: SentBubbleFixesClientRect[];
}
// the context the snap test runs the desktop's boxBand, snapCard and answerLines in:
// the page's focus, its cards and the selected one, and the stand-ins they call
// (sent-bubble-fixes.test.cts)
interface SentBubbleFixesSnapGlobals {
  FOCUS: boolean;
  els: { card: SentBubbleFixesSnapCard };
  selectedId: string;
  stageScale: number;
  sentPanels: () => unknown[];
  getComputedStyle: (node: unknown) => Partial<CSSStyleDeclaration>;
  document: { createRange: () => { selectNodeContents: (n: SentBubbleFixesSnapText) => void; getClientRects: () => SentBubbleFixesClientRect[] } };
  Element: new () => object;
}
// the clip a bubble opening is measured by in the fade test (clip): its height and
// its box (sent-bubble-fixes.test.cts)
interface SentBubbleFixesFadeClip {
  height: number;
  getBoundingClientRect(): { height: number };
}
// the bubble the fade test opens and cuts back (panel): a panel, the run it is in the
// middle of (answSpan) or none, and its clip (sent-bubble-fixes.test.cts)
interface SentBubbleFixesFadePanel {
  classList: { contains: (k: string) => boolean };
  answSpan: { from: number; to: number; band: null } | null;
  querySelector: () => SentBubbleFixesFadeClip;
}

// ---- sent-coalesce.test.cts --------------------------------------------------------

// a box by its four edges, in the joined bubble's own px, as the merge's and the
// column's boxes stand (spec, columnOf, card-logic.js's EdgeBox; sent-coalesce.test.cts)
interface SentCoalesceEdgeBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
// a message as the tests hand card-logic.js one and read it back (m, bot, sent): its
// words, where it stands, who sent it, the operation it went under and the phone's own
// state for it (sent-coalesce.test.cts)
interface SentCoalesceMessage {
  text: string;
  stage?: string;
  by?: string;
  op?: string;
  state?: string;
}
// a bubble as card-logic.js's sentGroups hands it back: its id and its messages
// (sent-coalesce.test.cts)
interface SentCoalesceGroup {
  id: number;
  msgs: SentCoalesceMessage[];
}
// a bubble's fall in a column's plan (sentColumnPlan's falls): where it stands before
// and after, its height, how far it drops, the room under it and over what it lands,
// and the moments it lands and touches (sent-coalesce.test.cts)
interface SentCoalesceColumnFall {
  U0: SentCoalesceEdgeBox;
  U1: SentCoalesceEdgeBox;
  tall: number;
  drop: number;
  gap: number;
  under: number;
  lands: number;
  touch: number;
}
// a column's fall worked out once (sentColumnPlan): its falls, the foot before and
// after, the joined bubble's width and corner, the pull, the last landing and the end
// (sent-coalesce.test.cts)
interface SentCoalesceColumnPlan {
  falls: SentCoalesceColumnFall[];
  L0: SentCoalesceEdgeBox;
  L1: SentCoalesceEdgeBox;
  W: number;
  r: number;
  pull: number;
  last: number;
  end: number;
}
// a bubble's joint with the one under it at a moment of a column's fall
// (sentColumnShape's joints): how far it has fallen, flowed out, sunk and settled,
// and how far its sides bulge and its union reaches (sent-coalesce.test.cts)
interface SentCoalesceColumnJoint {
  share: number;
  ew: number;
  sunk: number;
  settle: number;
  bow: number;
  k: number;
}
// a column at a moment of its fall (sentColumnShape): its boxes top to foot, the
// joints between them, and how far the foot has flowed out (sent-coalesce.test.cts)
interface SentCoalesceColumnShape {
  boxes: SentCoalesceEdgeBox[];
  joints: SentCoalesceColumnJoint[];
  ewFoot: number;
}
// the functions of card-logic.js the tests read back through the context and look
// through (sent-coalesce.test.cts); the context's other names stay any
interface SentCoalesceLogic {
  sentGroups(before: SentCoalesceMessage[][], shown: SentCoalesceMessage[], own: SentCoalesceMessage | null): SentCoalesceGroup[];
  sentColumnPlan(B0: SentCoalesceEdgeBox[], W: number, H: number, r: number): SentCoalesceColumnPlan;
  sentColumnShape(plan: SentCoalesceColumnPlan, ms: number): SentCoalesceColumnShape;
  sentBoxPath(b: SentCoalesceEdgeBox, r: number, px: (v: number) => string, py: (v: number) => string): string;
}
// the context card-logic.js runs in (load), its functions as above
type SentCoalesceContext = import("node:vm").Context & SentCoalesceLogic;
// what load hands back: the context, and a reader of an expression in it
interface SentCoalesceLoaded {
  context: SentCoalesceContext;
  run: (source: string) => any;
}

// ---- page globals --------------------------------------------------------------------

// boxFrames: what the box showed in each animation frame, which watchFrames gathers on
// the board's or the phone's window and the test reads back (magic-box-picture-browser.test.cts)
declare var boxFrames: MagicBoxPictureBrowserFrame[];

// the frames a test's sampler gathers on the page's window while a run plays, typed
// any as the page globals are (window.__frames; sent-box-scroll-motion.test.cts)
declare var __frames: any;
