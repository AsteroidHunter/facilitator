// types for the board's tests of batch g3, global, types only

// ---- compose-lines-unit -----------------------------------------------------------

// the window card-logic.js runs in for the empty typing box's line: its stand-in
// storage, and the page's globals the vm leaves on it (composeSync, composeLine,
// composeShow, composeTurn, read back as any) (compose-lines-unit.test.cts)
interface ComposeLinesSandbox {
  [name: string]: any;
  localStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

// ---- compose-multi-field-browser ----------------------------------------------------

// what one of the typed page's two lines says of the pick (pickState's read, in the
// page): its words, whether it wears an editor, the editor's pick, the document's pick
// when it is inside the line, and whether the line holds the caret
// (compose-multi-field-browser.test.cts)
interface ComposeMultiFieldPick {
  text: string | null;
  formatted: boolean;
  editorPick: string | null;
  documentPick: string | null;
  holdsCaret: boolean;
}

// ---- compose-option-arrows ----------------------------------------------------------

// a chord the arrow checks press: its key and the modifiers held with it
// (compose-option-arrows.test.cts)
interface ComposeArrowsChord {
  key: string;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
}
// a command of the bundle's keymap as the arrow checks run it, on their stand-in view,
// which has a state and a dispatch and nothing else (compose-option-arrows.test.cts)
type ComposeArrowsCommand = (view: object) => boolean;
// what a key name reaches (resolve): its commands in the order the keymap handler
// tries them, and whether one of them prevents the browser's own
// (compose-option-arrows.test.cts)
interface ComposeArrowsEntry {
  runs: ComposeArrowsCommand[];
  preventDefault: boolean;
}
// a binding of the editor's stock keymap as the bundle hands it out (CM6.defaultKeymap):
// its key names, its scope, its commands and whether it prevents the browser's own
// (compose-option-arrows.test.cts)
interface ComposeArrowsBinding {
  key?: string;
  mac?: string;
  win?: string;
  linux?: string;
  scope?: string;
  run?: ComposeArrowsCommand;
  shift?: ComposeArrowsCommand;
  preventDefault?: boolean;
}
// the vendored editor bundle as the arrow checks load it into their context (CM6), its
// stock keymap read for its bindings and the rest handed on (compose-option-arrows.test.cts)
interface ComposeArrowsBundle {
  [name: string]: any;
  defaultKeymap: readonly ComposeArrowsBinding[];
}

// ---- compose-quote-browser ----------------------------------------------------------

// a page the quote checks open a card on (SURFACES): its name, its viewport, the route
// for a card and how a card is picked on it (compose-quote-browser.test.cts)
interface ComposeQuoteSurface {
  name: string;
  viewport: import("puppeteer-core").Viewport;
  route: (id: string) => string;
  pick: import("../compose-cdp-fixture.cts").Api["pickDesktopCard"];
}

// ---- compose-send-source-browser ----------------------------------------------------

// a page the send checks open a card on (DESKTOP_CARD, PHONE_CARD): its viewport, the
// route for a card, how a card is picked on it and how its tab is opened
// (compose-send-source-browser.test.cts)
interface ComposeSendSurface {
  viewport: import("puppeteer-core").Viewport;
  route: (id: string) => string;
  pick: import("../compose-cdp-fixture.cts").Api["pickDesktopCard"];
  opts?: ComposeCdpOpenOptions;
}

// ---- compose-walk-browser -----------------------------------------------------------

// the characters beyond letters and digits the typing walk types with a key of their
// own (charKey's table); any other character goes in as the keyboard's insertion
// (compose-walk-browser.test.cts)
type ComposeWalkBrowserKeyChar = " " | "-" | "_" | "*" | "#" | "." | ">" | "`";
// the key a character is typed with (charKey): its virtual key code, its code and
// whether Shift is held for it (compose-walk-browser.test.cts)
interface ComposeWalkBrowserKey {
  vk: number;
  code: string;
  shift?: boolean;
}
// what the row says of itself in the page (the walk helper's readNow): its words,
// whether it holds the caret, whether it wears the editor, its selection, and the
// lines the editor draws when they were asked for (compose-walk-browser.test.cts)
interface ComposeWalkBrowserRead {
  doc: string;
  focused: boolean;
  formatted: boolean;
  anchor?: number;
  head?: number;
  lines?: ComposeWalkDrawnLine[];
}
// one line of the row's words as the page lays it out (the walk helper's rows): where
// it starts and ends, and the positions its visual rows start at
// (compose-walk-browser.test.cts)
interface ComposeWalkBrowserLineRows extends ComposeWalkRange {
  starts: number[];
}
// a background tab the walk types in (openPage, readyPage): the tab, its page and its
// face, the page's name, its card, the sends it has made and its CDP session, which
// readyPage gives it before the walk (compose-walk-browser.test.cts)
interface ComposeWalkBrowserTab extends ComposeCdpTab {
  surface: string;
  face: string;
  name: string;
  id: string;
  sent: (string | undefined)[];
  cdp: import("puppeteer-core").CDPSession;
}
// a cell of the walk that failed (runCell, sendCell, walkTab): the page, the shape and
// its words, the position and its selection, the edit, what went wrong and by which
// rule, and what was expected and what the row did (compose-walk-browser.test.cts)
interface ComposeWalkBrowserFailure {
  page: string;
  shape: string;
  doc: string;
  at: string;
  anchor?: number;
  head?: number;
  edit: string;
  aspect: string;
  rule?: string;
  expected?: unknown;
  actual: unknown;
}
// what a page's walk comes to (walkTab, walkPage): the cells walked, the cells that
// failed and the problems seen on the tabs (compose-walk-browser.test.cts)
interface ComposeWalkBrowserResult {
  cells: number;
  failures: ComposeWalkBrowserFailure[];
  problems: string[];
}
// the failures of one kind (summarise): their key, how many and one of them
// (compose-walk-browser.test.cts)
interface ComposeWalkBrowserGroup {
  key: string;
  count: number;
  example: ComposeWalkBrowserFailure;
}

// ---- mac-attach-rail ---------------------------------------------------------------

// a listener the stand-in page's node keeps for an event, handed a stand-in event
// (mac-attach-rail.test.cts)
type MacAttachRailListener = (event: { stopPropagation(): void; preventDefault(): void }) => unknown;
// a file the rail checks hand the rail (file): its name, its size and its type
// (mac-attach-rail.test.cts)
interface MacAttachRailFile {
  name: string;
  size: number;
  type: string;
}
// the window card-logic.js runs in for the rail checks (page): a stand-in object
// address for a file and a document that makes the stand-in page's nodes, beside the
// rest handed in as it is (mac-attach-rail.test.cts)
interface MacAttachRailWindow {
  [name: string]: unknown;
  URL: { createObjectURL: (file: MacAttachRailFile) => string; revokeObjectURL(): void };
  document: { createElement: (tag: string) => object; createElementNS: (ns: string, tag: string) => object; addEventListener(): void };
}
// one file in the stand-in card's rail as the rail's script keeps it (card-logic.js's
// trayAdd): its name, kind and state, the board's address once uploaded, and its
// square, the square's face and its ring, which are nodes N of the stand-in page
// (mac-attach-rail.test.cts)
interface MacAttachRailItem<N> {
  name: string;
  kind: string;
  state: string;
  url?: string;
  sq?: N;
  face?: N;
  arc?: N;
}
// the desktop card with only what the rail reads off it (card): its typing row, its
// rail of nodes N and the files in it, a send held for them, its ticks, and the send
// button the desktop's send reads (mac-attach-rail.test.cts)
interface MacAttachRailCard<N> {
  ta: { value: string };
  tray: N;
  trayItems: MacAttachRailItem<N>[];
  trayHold: { advance?: boolean; wait: Set<string> } | null;
  ticks: number;
  tick(): void;
  send?: { disabled: boolean };
  // the messages drawn in the card's sent panel, which the outbox tests read (mac-attach-rail.test.cts)
  sentItems?: unknown[];
}
// what the desktop's send is asked with (doSend): whether it moves on to the next card
// (mac-attach-rail.test.cts)
interface MacAttachRailSendOptions {
  advance?: boolean;
}
// what the old attach path is given beside card-logic.js: an upload that answers with
// the board's address, a notice that says nothing and a stand-in Event
// (mac-attach-rail.test.cts)
interface MacAttachRailOldPage {
  uploadAttachment: (file: MacAttachRailFile) => Promise<string>;
  attachmentNotice(): void;
  Event: unknown;
}

// ---- mac-glass-press-browser --------------------------------------------------------

// a frame the press sampler reads off the button while it is pressed (__pressFrames):
// the time since the press, the button's painted scale and whether it wears "pressed"
// (mac-glass-press-browser.test.cts)
interface MacGlassPressBrowserFrame {
  ms: number;
  scale: number;
  pressed: boolean;
}
// what the page says of one short click (the result read back): the transition the
// button pressed with, its properties, durations and curves (the curves a regex match,
// null when none), the frames sampled, the clicks seen and the duration it returns with
// (mac-glass-press-browser.test.cts)
interface MacGlassPressBrowserResult {
  transition: { properties: string[]; durations: string[]; curves: string[] | null };
  frames: MacGlassPressBrowserFrame[];
  clicks: number;
  returnDuration: string;
}

// ---- mac-install -------------------------------------------------------------------

// what the bar shows of a control (barShape's seen, in the page): whether it shows, where
// it stands, its type, colours, corner, padding and border, and its words
// (mac-install.test.cts)
interface MacInstallBarPart {
  shown: boolean;
  top: number;
  height: number;
  middle: number;
  font: string;
  colour: string;
  background: string;
  radius: string;
  padding: string;
  border: string;
  text: string | null;
}
// the board's manifest as the install checks read it (/manifest.json): its name, start,
// scope, display mode and id, and its pictures with their sizes and addresses
// (mac-install.test.cts)
interface MacInstallManifest {
  name: string;
  start_url: string;
  scope: string;
  display: string;
  id?: string;
  icons: { sizes: string; src: string }[];
}

// ---- mac-list-section-keys ---------------------------------------------------------

// the Mac page as the section checks build it (board): macPage's, with the list's
// drawings the spy saw, each its section and whether it slid, and the section on show
// (mac-list-section-keys.test.cts)
interface MacListSectionKeysBoard extends HotkeyPagesMac {
  drawn: [string, boolean][];
  view: () => string;
}

// ---- mac-glass-press ---------------------------------------------------------------

// the stand-in event a glass check hands the press script's listeners (fire): the mouse
// button pressed, and the two calls a secondary click must never make
// (mac-glass-press.test.cts)
interface MacGlassPressEvent {
  button?: number;
  preventDefault?(): void;
  stopPropagation?(): void;
}
// a listener the press script puts on a stand-in button or on the window
// (mac-glass-press.test.cts)
type MacGlassPressListener = (e: MacGlassPressEvent) => void;
// a glass button of the stand-in page (fixture's element): its classes, its attributes,
// its size, the custom properties its style was given, its listeners, and fire, which
// hands an event to its listeners for the event's name (mac-glass-press.test.cts)
interface MacGlassPressButton {
  classList: { add: (c: string) => unknown; remove: (c: string) => unknown; contains: (c: string) => boolean };
  getAttribute: (name: string) => string | null;
  setAttribute: (name: string, value: unknown) => void;
  offsetWidth: number;
  offsetHeight: number;
  props: Record<string, string>;
  style: { setProperty: (name: string, value: string) => void };
  addEventListener(type: string, fn: MacGlassPressListener): void;
  fire(type: string, e?: MacGlassPressEvent): void;
}
// the stand-in document the press script runs over (fixture's document): whether the
// page shows, its glass buttons by id and all together, and its listeners, which the
// check calls with nothing (mac-glass-press.test.cts)
interface MacGlassPressDocument {
  visibilityState: string;
  getElementById: (id: string) => MacGlassPressButton;
  querySelectorAll: () => MacGlassPressButton[];
  addEventListener(type: string, fn: () => void): void;
}
// the window the press script runs in (fixture's context): the document, whether Home
// is open, the check's own clock and timers, and the window's listeners
// (mac-glass-press.test.cts)
interface MacGlassPressWindow {
  document: MacGlassPressDocument;
  homeOpen: boolean;
  performance: { now: () => number };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout: (id: number) => unknown;
  addEventListener(type: string, fn: MacGlassPressListener): void;
}
// a rule of a page's style sheets (rules): its selector, its place among the rules, and
// its declarations by property (mac-glass-press.test.cts)
interface MacGlassPressRule {
  selector: string;
  order: number;
  values: Record<string, string>;
}

// ---- mac-phone-view ----------------------------------------------------------------

// a node of the stand-in page the narrow view's controller runs over (node): an
// element, with its tag, its two switches, its data and children, the id, address and
// words the controller gives it, the frame's window, and its few calls; or the
// document, which has its body and makes the controller's elements
// (mac-phone-view.test.cts)
interface MacPhoneViewNode {
  tagName: string;
  hidden: boolean;
  inert: boolean;
  dataset: Record<string, string>;
  children: MacPhoneViewNode[];
  parent?: MacPhoneViewNode;
  removed?: boolean;
  id?: string;
  src?: string;
  textContent?: string;
  contentWindow?: MacPhoneViewSource;
  body?: MacPhoneViewNode;
  createElement?: (tag: string) => MacPhoneViewNode;
  append(...items: MacPhoneViewNode[]): void;
  appendChild(item: MacPhoneViewNode): MacPhoneViewNode;
  remove(): void;
  setAttribute(k: string, v: unknown): void;
  hasAttribute(k: string): boolean;
  addEventListener(k: string, fn: (value: object) => void): void;
  fire(k: string, value?: object): void;
  classList: { toggle(k: string, on?: boolean): void; contains: (k: string) => boolean };
}
// one card's draft the view hands between the pages, as the checks write it: its words,
// the caret's ends and way (mac-phone-view.test.cts)
interface MacPhoneViewDraft {
  value: string;
  start: number;
  end: number;
  dir?: string;
}
// what a stand-in page holds and hands over (the adapter's state): the project, the card,
// whether Home is up and the card browsed, the list's view, and the drafts by card
// (mac-phone-view.test.cts)
interface MacPhoneViewState {
  project: string;
  id: string;
  home?: boolean;
  browsing?: boolean;
  view?: string;
  drafts: Record<string, MacPhoneViewDraft>;
}
// a stand-in page's side of a hand-over (adapter): what it holds, whether it is held by
// an upload or send and whether it is ready, how often it was read and written, the
// state that came with the focus, the step a check gives it before a hand-over, and
// its calls (mac-phone-view.test.cts)
interface MacPhoneViewAdapter {
  state: MacPhoneViewState;
  held: boolean;
  available: boolean;
  captures: number;
  restores: number;
  focused?: MacPhoneViewState;
  prepare?: () => void;
  capture(): MacPhoneViewState;
  restore(value: MacPhoneViewState): void;
  ready(): boolean;
  busy(): boolean;
  focus(value: MacPhoneViewState): void;
}
// the phone page's stand-in window inside the frame (source): its origin, its focus and
// how often it was given it, and whether the controller set it inactive
// (mac-phone-view.test.cts)
interface MacPhoneViewSource {
  location: { origin: string };
  focusCount?: number;
  macPhoneInactive?: boolean;
  focus(): void;
  dispatchEvent?(event: { type: string }): boolean;
}
// the Mac page's stand-in window (win): its document, origin and focus, its timers,
// which the check runs itself, and whether the controller set it inactive
// (mac-phone-view.test.cts)
interface MacPhoneViewWindow {
  document: MacPhoneViewNode;
  location: { origin: string };
  macPhoneInactive?: boolean;
  focus(): void;
  dispatchEvent?(event: { type: string }): boolean;
  setTimeout(fn: () => void, ms?: number): object;
  clearTimeout(token: object): void;
}
// a card's parts a draft is written back to (writeDraft's out): its typing row with the
// words and the selection written to it, its answer's scroller, and its redraw, with
// whether it ran (mac-phone-view.test.cts)
interface MacPhoneViewDraftCard {
  ta: { value?: string; selection?: unknown[]; setSelectionRange(...args: unknown[]): void };
  replyview: { scrollTop?: number };
  ticked?: boolean;
  tick(): void;
}

// ---- mac-phone-adapters ------------------------------------------------------------

// the typing row of a stand-in card (composer's ta): its words and selection, whether it
// took the focus, the notice the uploader left on it, its two calls, and the fields the
// page's own code and the checks set on a row (attachmentPending, dispatchEvent)
// (mac-phone-adapters.test.cts)
interface MacPhoneAdaptersRow {
  [field: string]: unknown;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: string;
  focused?: boolean;
  notice?: string;
  focus(): void;
  setSelectionRange(start: number, end: number, dir: string): void;
}
// a file in a stand-in card's rail: its state, and its kind and the board's address once
// it is uploaded (mac-phone-adapters.test.cts)
interface MacPhoneAdaptersTrayItem {
  state: string;
  kind?: string;
  url?: string;
}
// a stand-in card as the pages' adapters read it (composer): its typing row, its answer's
// scroller, its editor's field, the files in its rail and a send held for them, its
// redraw, and the fields the page's own code and the checks set on a card (sendsOut,
// sentHeld) (mac-phone-adapters.test.cts)
interface MacPhoneAdaptersCard {
  [field: string]: unknown;
  ta: MacPhoneAdaptersRow;
  replyview: { scrollTop: number };
  field: { focused: () => boolean };
  trayItems: MacPhoneAdaptersTrayItem[];
  trayHold?: object | null;
  tick(): void;
}
// the page around an adapter (adapter's context): the calls with parameters the adapter
// and the rail's rules make on it, and the rest of the page's globals as they are handed
// in (mac-phone-adapters.test.cts)
interface MacPhoneAdaptersPage {
  [name: string]: unknown;
  localStorage: { setItem: (key: string, value: string) => unknown };
  setTicketViewOf(project: string, section: string): void;
  setTab(project: string): void;
  setHome(on: boolean): void;
  setBrowsing(on: boolean): void;
  select(id: string): void;
  trayTake(el: MacPhoneAdaptersCard): void;
  draftCardOf: (el: MacPhoneAdaptersCard) => string | null;
  draftSave(id: string): void;
}
// the page around card-logic.js's markSeen (its context): the totals seen so far, and the
// call that keeps them (mac-phone-adapters.test.cts)
interface MacPhoneAdaptersSeenPage {
  seenTotals: Record<string, number>;
  setSeenMany: (value: Record<string, number>) => unknown;
}

// ---- mac-browser-shortcuts ---------------------------------------------------------

// a node of page-event-model.cts, which the shortcut checks make their windows,
// documents and elements of (mac-browser-shortcuts.test.cts)
type MacBrowserShortcutsNode = InstanceType<import("../page-event-model.cts").Api["Node"]>;
// the platform a stand-in page says it runs on (world's and phoneFrame's options): the
// navigator's platform and, where a check gives them, its client hints
// (mac-browser-shortcuts.test.cts)
interface MacBrowserShortcutsPlatform {
  platform?: string;
  userAgentData?: { platform: string };
}
// what the stand-in page has done (world's state): whether the board's keys are live,
// how often a card was unselected and the file saved, and the page actions asked for,
// each its name and its arguments (mac-browser-shortcuts.test.cts)
interface MacBrowserShortcutsState {
  live: boolean;
  unselected: number;
  saved: number;
  calls: unknown[][];
}
// the page around the guard (world's context): its timers, which the check runs itself,
// the board's actions the keys ask for, and the rest of the page's globals as they are
// handed in (mac-browser-shortcuts.test.cts)
interface MacBrowserShortcutsPage {
  [name: string]: unknown;
  setTimeout(fn: () => void): number;
  clearTimeout: (id: number) => unknown;
  newCard: (project: string) => unknown;
  setTab: (project: string) => unknown;
  nav: (...args: unknown[]) => unknown;
  histStep: (...args: unknown[]) => unknown;
}
// the parent of the phone page's frame (phoneFrame's parent): the frame's own window
// when the page is opened directly, or the Mac board's window, with its origin and the
// host the phone page's gate asks and connects through (mac-browser-shortcuts.test.cts)
type MacBrowserShortcutsParent = MacBrowserShortcutsNode | {
  location: { origin: string };
  macPhoneHost: { accepts: (child: MacBrowserShortcutsNode) => boolean; connect: (child: MacBrowserShortcutsNode) => void };
};
// the phone page in its frame (phoneFrame): its window and body, and a wheel sent to the
// body with the fields given (mac-browser-shortcuts.test.cts)
interface MacBrowserShortcutsFrame {
  window: MacBrowserShortcutsNode;
  body: MacBrowserShortcutsNode;
  send: (options: Partial<PageEventModelEvent>) => PageEventModelEvent;
}

// ---- mac-glass-bar-browser ---------------------------------------------------------

// where the selection lens is drawn (seat, in the page): its four edges and its
// opacity, and the open name it should sit under, with that name's edges and its
// project ("home" for the house), or null when no name is open
// (mac-glass-bar-browser.test.cts)
interface MacGlassBarSeat {
  left: number;
  right: number;
  top: number;
  bottom: number;
  opacity: number;
  on: { left: number; right: number; top: number; bottom: number; project: string | undefined } | null;
}
// one frame's reading of the lens's clean copies (copyAlignment, in the page): how far
// the worst copy stands off where the lens's zoom puts it, and how many copies there are
// (mac-glass-bar-browser.test.cts)
interface MacGlassBarCopyAlignment {
  error: number;
  copies: number;
}

// ---- mac-project-pill --------------------------------------------------------------

// where an element of the stand-in page stands (box, and an element's rect): its edges
// and its size (mac-project-pill.test.cts)
interface MacProjectPillBox {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}
// a listener the bar's script puts on a stand-in element, the document or the window,
// handed the stand-in event, or nothing where a check calls one itself
// (mac-project-pill.test.cts)
type MacProjectPillListener = (e?: object) => void;
// the event a stand-in element sends up the tree (fire): its name and target, the
// mouse's buttons and place, the clicks it counts, whether it was prevented and the
// two calls on it, and the fields a check adds (mac-project-pill.test.cts)
interface MacProjectPillEvent {
  type: string;
  target: MacProjectPillElement;
  button: number;
  buttons: number;
  detail: number;
  clientX: number;
  clientY: number;
  screenX: number;
  screenY: number;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
// a stand-in element's classList (element's classList), over the element's own set of
// classes (mac-project-pill.test.cts)
interface MacProjectPillClassList {
  add: (...n: string[]) => void;
  remove: (...n: string[]) => void;
  contains: (n: string) => boolean;
  toggle: (n: string, on?: boolean) => void;
}
// an element of the small DOM the bar's script runs over (element): its tag, id and
// classes, its place in the tree, its data, style, attributes and listeners, its
// switches, title and type, its own words and the markup written on it, the geometry
// a check gives it, the tab stop and inertness the script sets, and the members of an
// element the script reads and calls (mac-project-pill.test.cts)
interface MacProjectPillElement {
  tagName: string;
  id: string;
  classes: Set<string>;
  children: MacProjectPillElement[];
  parentNode: MacProjectPillElement | null;
  dataset: Record<string, string>;
  style: { [property: string]: unknown; setProperty(k: string, v: unknown): void };
  attributes: Record<string, string>;
  listeners: Record<string, MacProjectPillListener[]>;
  hidden: boolean;
  disabled: boolean;
  title: string;
  type: string;
  _text: string;
  _html?: string;
  rect?: () => MacProjectPillBox;
  tabIndex?: number;
  inert?: boolean;
  readonly classList: MacProjectPillClassList;
  className: string;
  textContent: string;
  set innerHTML(v: string);
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  appendChild(c: MacProjectPillElement): MacProjectPillElement;
  remove(): void;
  contains(o: MacProjectPillElement | null): boolean;
  closest(sel: string): MacProjectPillElement | null;
  querySelectorAll(sel: string): MacProjectPillElement[];
  querySelector(sel: string): MacProjectPillElement | null;
  addEventListener(type: string, fn: MacProjectPillListener): void;
  fire(type: string, extra?: object): MacProjectPillEvent;
  getBoundingClientRect(): MacProjectPillBox;
  focus(): void;
  scrollIntoView(): void;
  click(): MacProjectPillEvent;
}
// the board's tab order and its closed projects, as /state reads them and as the bar
// writes them to /tabs (mac-project-pill.test.cts)
interface MacProjectPillTabs {
  order: string[];
  closed: string[];
}
// a card of the stand-in board (card): its id and project, its section and title where
// it was made with them, whose turn it is, its replies and its two times, and the fields
// a check adds (mac-project-pill.test.cts)
interface MacProjectPillCard {
  [field: string]: unknown;
  id: string;
  project: string;
  bucket?: string;
  title?: string;
  ball: string;
  replies: number;
  ts: number;
  agentTs: number;
}
// a project of the stand-in board (sampleBoard's lane): its id, name and folder, and
// whether the onboarding made it as the sample (mac-project-pill.test.cts)
interface MacProjectPillLane {
  id: string;
  name: string;
  dir: string;
  sample?: boolean;
}
// the stand-in board's reading the bar is drawn from (fixture's state): its cards, its
// projects and their folders, and its tabs (mac-project-pill.test.cts)
interface MacProjectPillState {
  boxes: MacProjectPillCard[];
  projects: MacProjectPillLane[];
  pwds?: Record<string, string>;
  tabs: MacProjectPillTabs;
}
// what a check asks of the stand-in page (fixture's over): the board's reading, the
// browser's storage, the window's locked project, whether Home is open and the project
// on show (mac-project-pill.test.cts)
interface MacProjectPillOptions {
  state?: MacProjectPillState;
  store?: Record<string, string>;
  LOCKED?: string;
  homeOpen?: boolean;
  activeProject?: string;
}
// a request the bar made (fixture's fetch): its address, method and body
// (mac-project-pill.test.cts)
interface MacProjectPillFetch {
  url: string;
  method: string;
  body: string | undefined;
}
// what the bar asked the folder picker for (FolderPicker.open's options): the kind of
// picker and the element the focus goes back to, beside the rest it hands on
// (mac-project-pill.test.cts)
interface MacProjectPillPicker {
  [field: string]: unknown;
  kind: string;
  back: MacProjectPillElement;
}
// the page around the bar's script (fixture's context): the calls with parameters the
// script makes on it, typed here, and the rest of the page's globals as they are handed
// in (mac-project-pill.test.cts)
interface MacProjectPillPage {
  [name: string]: unknown;
  setTimeout: (fn: () => void) => number;
  localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: unknown) => unknown; removeItem: (k: string) => unknown };
  document: {
    [name: string]: unknown;
    getElementById: (id: string) => MacProjectPillElement | null;
    createElement: (tag: string) => MacProjectPillElement;
    addEventListener(type: string, fn: MacProjectPillListener, capture?: unknown): void;
  };
  addEventListener(type: string, fn: MacProjectPillListener): void;
  h: (tag: string, cls?: string, text?: string) => MacProjectPillElement;
  fetch: (url: string, options?: { method?: string; body?: string }) => Promise<unknown>;
  open: (...args: string[]) => void;
  FolderPicker: { open: (opts: MacProjectPillPicker) => Promise<{ machine: string; path: string; name: string; short: string }> };
  browse(id: string): void;
  apply(st: MacProjectPillState): void;
  setHome(on: boolean): void;
  projNote(msg: string): void;
}
// the calls with parameters the stand-in page hands a check (fixture's result): a value
// read off the page's context by its code, and an event sent to the document's
// listeners, beside the rest as fixture makes them (mac-project-pill.test.cts)
interface MacProjectPillFixtureCalls {
  [name: string]: unknown;
  get: (code: string) => any;
  doc: (type: string, e: object) => void;
}

// ---- page globals and element members page-globals.d.ts and dom.d.ts lack ----------

// the pages' own globals and the tests' hooks on a page's window, as the page callbacks
// read them, typed any as page-globals.d.ts types its own: page.html's docSelect
// (compose-multi-field-browser.test.cts), the press sampler's transition hook
// (mac-glass-press-browser.test.cts)
declare var docSelect: any;
declare var __pressTransition: any;

// chromium's client hints on the navigator, where the browser has them, as the pages'
// own globals.d.ts declares them (app/ts/types/globals.d.ts), which the tests project
// does not include (mac-browser-shortcuts-browser.test.cts: navigator.userAgentData?.platform)
interface Navigator {
  userAgentData?: { platform?: string; mobile?: boolean; brands?: { brand: string; version: string }[] };
}

// the property a css transition moves, as CSSTransition has it and as the pages' own
// globals.d.ts declares it on any animation (app/ts/types/globals.d.ts): the animations
// a page callback reads off getAnimations() are the page's transitions, and no type
// argument reaches them (mac-glass-bar-browser.test.cts: s.getAnimations({ subtree: true }).map(a => a.transitionProperty))
interface Animation {
  readonly transitionProperty?: string;
}
