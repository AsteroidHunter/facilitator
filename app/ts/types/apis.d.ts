// the public api of each page module that publishes one, as the pages and the tests
// read it: what each module hands to module.exports or sets on the global object. the
// module's own export is checked against its interface here. global, types only; the
// tests' project reads this file too

// ---- card-markdown.js (CardMarkdown) -----------------------------------------------

// an uploaded file's kind and type, by its extension (attachmentInfo)
interface AttachmentInfo {
  ext: string;
  kind: string;
  type: string;
}
// a file the reader picked, checked before it is sent (attachmentFile): its kind and
// type when they are known, the name it is sent under, and why it is refused, or ""
interface AttachmentChecked extends Partial<AttachmentInfo> {
  name: string;
  error: string;
}
// an inline run's escapes and brackets, found once (inlineStructure): which bytes are
// escaped, the next unescaped ] from each byte, and each ( to its )
interface MarkdownStructure {
  escaped: Uint8Array;
  nextBracket: Int32Array;
  parenClose: Int32Array;
}
// the cards a message or a reply names by [[title]], as the board found them when it was
// written: each title to the id of the card it named, or to "" where no card has the title yet
type CardRefs = Record<string, string>;
// or, where they are not known yet, what answers the id of the card a title names, "" for a
// title no card has yet, or null for one that is not drawn as a card's
type CardResolver = (title: string) => string | null;
// what answers the title a named card has now, by its id, or null to draw the title as typed
type CardTitles = (id: string) => string | null;
// a picture's bytes as a download button has fetched them: the file once it is in, the fetch itself, and its address
interface PictureEntry { file: File | null; done: Promise<File>; src: string }
interface CardMarkdownApi {
  render(source: unknown, refs?: CardRefs | CardResolver | null, titles?: CardTitles | null): string;
  renderInline(source: unknown, depth?: number): string;
  cardLinkParts(inner: string): { title: string; label: string } | null;
  cardLinkAt(text: string, at: number): string | null;
  escapeHTML(value: unknown): string;
  escapeAttribute(value: unknown): string;
  safeLinkTarget(raw: unknown): string | null;
  safeImageTarget(raw: unknown): string | null;
  copyCodeBlock(button: Element): Promise<void>;
  downloadPicture(button: Element): Promise<void>;
  warmPicture(button: Element): void;
  downloadButton(name?: string): string;
  pictureName(src: string, given: string | undefined, type: string): string;
  renderAttachment(raw: string, alt?: string, imageSyntax?: boolean): string;
  attachmentInfo(name: unknown): AttachmentInfo | null;
  attachmentFile(file: { name?: string; type?: string; size: number }): AttachmentChecked;
  // extension -> [kind, type]
  ATTACHMENT_TYPES: Readonly<Record<string, string[]>>;
  ATTACHMENT_ACCEPT: string;
  MAX_ATTACHMENT_SIZE: number;
}

// ---- board-settings.js (the module, and boardSettings, the page's store) ------------

// what a store is made of: the board's values written in front of the file, this
// browser's own storage, the page's fetch, and for tests a clock and a timer
interface BoardSettingsDeps {
  seed?: SettingsAnswer | null;
  local: Storage;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  now?(): number;
  later?(fn: () => void, ms: number): unknown;
}
// the board's settings, read and written the way localStorage is
interface BoardSettingsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
  // /state's settingsRev: a newer one is read
  notice(serverRev: unknown): void;
  // fn(keys) is called with the keys a reading from the board changed
  onChange(fn: (keys: string[]) => void): void;
  flush(leaving?: boolean): void;
  readonly rev: number;
  readonly busy: boolean;
}
// a page's settings store: the board's (boardSettings) or this browser's own
// (localStorage), either of which keeps a value as a string
interface SettingsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): void;
  // the board's store alone: /state's settingsRev, a newer one read
  notice?(serverRev: unknown): void;
}
interface BoardSettingsModule {
  create(deps: BoardSettingsDeps): BoardSettingsStore;
  isSetting(key: unknown): boolean;
  SETTINGS_KEY: RegExp;
  SETTINGS_HOLD: number;
  COPIED: string;
}

// ---- hover-labels.js (HoverLabels) ---------------------------------------------------

// the window a label keeps inside (place)
type HoverLabelView = { left: number; top: number; right: number; bottom: number };
// where a label stands for a control (place)
interface HoverLabelSpot {
  left: number;
  top: number;
  w: number;
  h: number;
  side: string;
  px: number;
}
interface HoverLabelsApi {
  install(win: Window): void;
  parse(text: unknown, plain?: boolean): { name: string; key: string };
  place(r: DOMRectReadOnly, w: number, h: number, view: HoverLabelView): HoverLabelSpot;
  bubble(w: number, bh: number, P: number, px: number, down: boolean, r: number): string;
  DELAY: number;
  RISE: number;
  WARM: number;
  GAP: number;
  POINTER: number;
  INSET: number;
  EDGE: number;
}

// ---- board-line.js (BoardLine) -------------------------------------------------------

// what the board's live line says to whoever hears it (board-line.js's hub): a line the
// board wrote, with the revision on disk and the board clock's mark of what moves with
// no save; that the line is down; or, from a worker that can hold no line, that it has
// none
type BoardLineMessage = { type: "line"; rev: number; quiet: string } | { type: "down" } | { type: "none" };
// one that hears them: a page's client, or a page inside it through its relay
type BoardLineListener = (message: BoardLineMessage) => void;
// what a page tells its client (connect): the revision of the reading it holds, how it
// reads (a promise for the reading, or nothing for a page that reads on its own
// schedule), whether a card is moving, whether its last reading did not get through,
// what it does as the line comes up and goes down, its reading at load, still out,
// whether it holds its own line and joins no shared worker, and for a page inside
// another, the relay it hears that page's line through
interface BoardLinePage {
  held?: () => number | null;
  read: () => PromiseLike<unknown> | void;
  moving?: () => boolean;
  failed?: () => boolean;
  up?: () => void;
  down?: () => void;
  first?: PromiseLike<unknown> | null;
  own?: boolean;
  feed?: (hear: BoardLineListener) => () => void;
}
// a page's client (connect's answer): whether the line is up, one reading now through
// the same gate, a client for a page inside this one, and its end
interface BoardLineClient {
  readonly up: boolean;
  check(): void;
  relay(child: BoardLinePage): BoardLineClient;
  stop(): void;
}
// a shared worker's own scope as the line's worker side reads it (worker): each window
// that joins is a connect event, a message event that carries the window's port
interface BoardLineScope {
  addEventListener(type: "connect", listener: (event: MessageEvent) => void): void;
}
// the one line itself, in the worker or in a page with no worker (hub)
interface BoardLineHub {
  start(): void;
  stop(): void;
  now(): BoardLineMessage;
}
interface BoardLineApi {
  connect(page: BoardLinePage): BoardLineClient;
  worker(scope: BoardLineScope): void;
  hub(say: BoardLineListener): BoardLineHub;
  FLOOR_MS: number;
  RING_WAIT_MS: number;
  RETRY_MS: number;
  DEAD_MS: number;
  CLOSED_MS: number;
  WORKER_DEAD_MS: number;
}

// ---- magic-box.js (MagicBox) ----------------------------------------------------------

// a box's size and place, in the stage's units or the screen's
interface MagicRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
// what the box's content asks for: its own height always, and a picture its width and a
// head above it too (card-logic.js's view.want, the phone's drawer frame)
interface MagicWant {
  width?: number;
  height: number;
  head?: number;
}
// the workspace a card's box stands in (place): its edges on the screen, the stage's
// scale and offset, and the room kept clear at its sides
interface MagicFit {
  scale?: number;
  // read only for a box standing left of its card
  left?: number;
  right: number;
  tx: number;
  clear?: number;
}
interface MagicBoxApi {
  TALL: number;
  WIDE: number;
  SHAPE: number;
  GAP: number;
  place(card: MagicRect, fit: MagicFit, want?: MagicWant | null, side?: string): MagicRect & { shown: boolean };
  fit(room: { width: number; height: number }, want?: MagicWant | null): { width: number; height: number };
  BIG: { mac: number; phone: number };
  grow(room: MagicRect, share: number, square?: boolean, inside?: MagicRect | null): MagicRect;
  PAGE_SANDBOX: string;
  PAGE_POLICY: string;
  KEYS_GUARD: string;
  ZOOM_GUARD: string;
  // the script that mutes a page kept loaded out of sight (magicView's keep)
  PAGE_HUSH: string;
  // the script that says whether audio or video in a page is playing and heard (magicView's hooks.sounding)
  PAGE_PLAYING: string;
  WIDGET: string;
  // what the box gives every page (BASE sheet, PAGE_KIT for storage, fields and copying) and
  // the check's own script (PAGE_CHECK), the places the check draws a page at, a design
  // width's range and how it is drawn, and the board's verdict from what each place said
  BASE: string;
  PAGE_KIT: string;
  PAGE_CHECK: string;
  STORE_MAX: number;
  CHECK_PLACES: { place: string; width: number; tall: boolean; sized: boolean; height: number }[];
  DESIGN_MIN: number;
  DESIGN_MAX: number;
  DESIGN_FIT: boolean;
  designLaid(design: number, room: number): number;
  designScale(design: number, room: number): number;
  judge(reports: Record<string, MagicCheckReport | null | undefined>, design?: number): MagicVerdict;
  PAGE_LINKS: string;
  readTitles(text: string, has?: ((title: string) => boolean) | null): MagicTitleRead[];
  pageDoc(html: unknown, word?: string, sized?: boolean, tall?: boolean, widget?: boolean, options?: MagicPageOptions): string;
  holderDoc(page: unknown): string;
  SITE_SANDBOX: string;
}
// pageDoc's options: what the board kept of a page ({local: its localStorage, fields: its
// fields by id or place}), and whether it is a hidden copy for the check
// a card title read in a page's text (MagicBox.readTitles)
interface MagicTitleRead {
  from: number;
  start: number;
  end: number;
  title: string;
  label: string;
  marked: boolean;
}
interface MagicPageOptions {
  // the cards a page names, by title: {now: the card's title now} for a card, 0 for a title no
  // card has yet (MagicBox.PAGE_LINKS); never an id
  links?: Record<string, { now: string } | 0> | null;
  store?: MagicStore | null;
  check?: boolean;
}
interface MagicStore {
  local?: Record<string, string>;
  fields?: Record<string, unknown>;
}
// what a hidden copy of a page said it measured (PAGE_CHECK), or why it could not
interface MagicCheckReport {
  fail?: string;
  W: number;
  H: number;
  spill: number;
  causes: [string, number, number][];
  fixedCut: string[];
  cutLeft: number;
  fixed: number;
  sticky: number;
  scrollers: number;
  ctls: number;
  ctl44: number;
  small: [string, number, number][];
  narrow: [number, string, number, string][];
  wide: Record<string, string>;
  empty: boolean;
  height: number;
  errors: string[];
  res: string[];
  csp: [string, string][];
}
// one thing the check found: a refusal carries the fix too
interface MagicFinding {
  code: string;
  text: string;
  fix?: string;
}
// the board's verdict on a page (MagicBox.judge): whether any copy answered, what is
// refused, what is only warned of, and the places that answered
interface MagicVerdict {
  ran: boolean;
  refuse: MagicFinding[];
  warn: MagicFinding[];
  seen: string[];
}

// ---- mac-phone-view.js (MacPhoneView) -------------------------------------------------

// one card's draft as the Mac's narrow view hands it between the two pages: its
// words and the caret's ends and way, which every draft carries (readDrafts, and the
// phone's shelf, which copies them from its typing row)
interface PhoneViewDraft {
  value: string;
  start: number;
  end: number;
  dir: "forward" | "backward" | "none";
  raw?: string;
  focus?: boolean;
  replyTop?: number;
  top?: number;
}
// a card's parts as the narrow view reads its draft from them and writes one back
// (readDrafts, writeDraft): the typing row, the answer and its words, the field the
// editor wears (null on a row that wears none), and the row's own redraw
interface PhoneViewParts {
  ta?: HTMLTextAreaElement;
  reply?: HTMLElement;
  field?: { focused(): boolean } | null;
  replyview?: HTMLElement;
  tick?: () => void;
}
// what a page hands the other at a hand-over (its adapter's capture): the project (null
// from the board while the server names none, the board's activeProject), the
// card on show and whether it is being browsed, whether the home page is up, the
// reading's revision, the list's view, each project's last card, and the drafts
interface PhoneViewState {
  project: string | null;
  id: string | null;
  browsing: boolean;
  home: boolean;
  rev?: number;
  view: string;
  lastSel: Record<string, string>;
  drafts: Record<string, PhoneViewDraft>;
}
// a page's side of a hand-over: what it holds now, whether it has read the board as far
// as a state the other held, taking that state, and the focus that came with it
interface PhoneViewAdapter {
  capture(): PhoneViewState;
  ready(state: PhoneViewState): boolean;
  restore(state: PhoneViewState): void;
  prepare?(): void;
  focus?(state: PhoneViewState): void;
  busy(): boolean;
}
interface PhoneViewHost {
  request(on: boolean): void;
  connect(source: Window, adapter: PhoneViewAdapter): boolean;
  accepts(source: unknown): boolean;
  current(): PhoneViewState | null;
  active(): boolean;
  refresh(): void;
  // lets the phone page go (the frame, and all this host holds of it) when the board is on
  // show and the page holds nothing; true when it went. The host calls it itself, two
  // minutes after the board is back on show (options.dropMs); a check may call it
  drop(): boolean;
  // the phone page is going: closed, navigated away, or reloading itself onto new code
  // (reloading), when the view stays on screen and the new page is handed the words back
  lost(source: Window, reloading?: boolean): void;
  // the board's live line for the phone page inside the narrow view: a client that hears
  // the board page's own line (BoardLine's relay), or null for a page that is not the one
  // the view holds, or a board with no line
  listen(source: Window, page: BoardLinePage): BoardLineClient | null;
}
// what a page hands createHost: the window the view stands in, its own side of a
// hand-over, its live line to relay to the phone page inside (BoardLine's client, or
// null for a board with no line), what it does as that page connects, and after each
// hand-over
interface PhoneViewHostOptions {
  window: Window;
  adapter: PhoneViewAdapter;
  line?: BoardLineClient | null;
  // how long after the board is back on show the phone page is let go; the board passes
  // none (two minutes), a check passes a shorter wait
  dropMs?: number;
  childConnected?(child: Window): void;
  changed?(): void;
}
// the page's document as the view reads it (createHost's show): the body's children
// are read for an html element's members (inert), which an svg element reads as
// undefined
interface PhoneViewDocument extends Document {
  readonly body: PhoneViewBody;
}
interface PhoneViewBody extends HTMLElement {
  readonly children: HTMLCollectionOf<PageElement>;
}
interface MacPhoneViewApi {
  portrait(width: number, height: number, leftRight: number, wasPortrait?: boolean): boolean;
  readDrafts(els: Record<string, PhoneViewParts>, shelf?: Record<string, PhoneViewDraft>): Record<string, PhoneViewDraft>;
  writeDraft(el: PhoneViewParts | null | undefined, saved: PhoneViewDraft): void;
  createHost(options: PhoneViewHostOptions): PhoneViewHost;
}

// ---- compose-format.js (ComposeFormat) ------------------------------------------------

// where the caret's line stands in a composer's scrolled content (caretBand)
interface CaretBand {
  top: number;
  bottom: number;
  last: boolean;
}
// what a page keeps for one composer row: its field, the editor when it wears one,
// and the moves a page makes on it, whichever face it wears (attach). the row is a
// textarea, or for a row attached with textValue an element whose words are its text
interface ComposeField<T extends HTMLElement = HTMLElement> {
  ta: T;
  view: import("@codemirror/view").EditorView | null;
  changed(reader?: boolean): void;
  text(): string;
  formatted(): boolean;
  refreshPlaceholder(): void;
  focused(): boolean;
  focusEl(): HTMLElement;
  autosize(): void;
  contentHeight(): number;
  caretBand(): CaretBand | null;
  want(on: boolean): boolean;
  detach(): void;
}
// what the composer's editor draws, the value of its state field (layer): whether
// the caret's span is on show, held still under a press, the pick it was drawn for,
// and the drawing and the ranges the caret steps over whole
interface ComposeLayer {
  awake: boolean;
  held: boolean;
  shown: boolean;
  picked: import("@codemirror/state").EditorSelection;
  deco: import("@codemirror/view").DecorationSet;
  atoms: import("@codemirror/view").DecorationSet;
}
type ComposeLayerField = import("@codemirror/state").StateField<ComposeLayer>;
// how a page attaches a row (attach)
interface ComposeOptions {
  held?: boolean;
  className?: string;
  textValue?: boolean;
  placeholder?: () => string;
  newline?: (event: KeyboardEvent) => boolean;
  // the page's developer trace of an Enter the row decided (noteEnter): where it was
  // decided, the key, and what the row made of it
  enterTrace?: (step: string, event: KeyboardEvent, branch: string) => void;
  // the page told the words heard so far at the caret changed (listening), for a page
  // that sizes the row to the words it shows
  heard?: () => void;
}
// the editor's own state, view and line of text (@codemirror/state, @codemirror/view),
// by the short names compose-format.js's functions take them under
type CmState = import("@codemirror/state").EditorState;
type CmView = import("@codemirror/view").EditorView;
type CmLine = import("@codemirror/state").Line;
type CmText = import("@codemirror/state").Text;
// the editor's view with its own measuring pass, which the package's typings keep
// internal (EditorView.measure, there at runtime in the vendored bundle):
// compose-format.js finishes the editor's measuring with it before it writes a row's
// scroll (wearFace)
type CmMeasuredView = CmView & { measure(flush?: boolean): void };
// the parse the editor's markdown language makes (@lezer/common, named here through the
// editor's language package, which hands it out): its tree, a node of it, and a node as
// a walk over the tree meets it
type CmTree = ReturnType<typeof import("@codemirror/language").syntaxTree>;
type CmNode = ReturnType<CmTree["resolveInner"]>;
type CmNodeRef = Parameters<Parameters<CmTree["iterate"]>[0]["enter"]>[0];
// an extension of the markdown parser (@lezer/markdown's MarkdownConfig), as the editor's
// markdown package takes one (LIST_BREAK)
type CmMarkdownConfig = Exclude<NonNullable<NonNullable<Parameters<typeof import("@codemirror/lang-markdown").markdown>[0]>["extensions"]>, readonly unknown[]>;
// the element a composer row is (attach): a textarea, or for a row attached with
// textValue an element whose words are its text, read for a textarea's members, which
// such an element has none of
type ComposeHost = HTMLElement & Partial<HTMLTextAreaElement>;
// a listener a page put on a row, moved onto the editor while the editor is on
// (trackListeners, moveListeners)
interface ComposeListener {
  type: string;
  fn: EventListenerOrEventListenerObject;
  opts?: boolean | AddEventListenerOptions;
}
// a row's pick in its own characters (hostSelection): its anchor, and its head where
// the pick has one apart from it
interface ComposeSelection {
  anchor: number;
  head?: number;
}
// the handle compose-format.js keeps for a row (attach): what a page keeps
// (ComposeField), and the row's own bookkeeping: the editor bundle it wears, whether it
// was let go, the listeners the page put on it, the focus bridge and the return key's
// listener, the field's own style and editable mark from before, where the field
// stood, whether the editor is in its own update, the page's latest scroll write, the
// pointer hold's timer, whether the editor is wanted, the state put aside as it came
// off and the pick it was put aside with, whether the editor changed the words, the
// editor's class and the field's typing attributes, whether its words are its text,
// and the page's placeholder, its test of a new line, its trace of the return key and
// what it is told when the words heard at the caret change
interface ComposeRow<T extends HTMLElement = ComposeHost> extends ComposeField<T> {
  C: Cm6 | null;
  dropped: boolean;
  listeners: ComposeListener[];
  bridge: (() => void) | null;
  enter: ((event: KeyboardEvent) => void) | null;
  heldStyle: string;
  heldEditable: string | null;
  seat: ChildNode | null;
  inUpdate: boolean;
  scrollAsk: number;
  holdTimer: number;
  wanted: boolean;
  parked: { state: CmState; pick: ComposeSelection } | null;
  edited: boolean;
  shellClass: string;
  typing: Record<string, string>;
  textValue: boolean;
  placeholder: (() => string) | null;
  newline: (event: KeyboardEvent) => boolean;
  enterTrace: ((step: string, event: KeyboardEvent, branch: string) => void) | null;
  heard: (() => void) | null;
}
// how a line of a fenced block of code stands in it (the layer's walk): whether it is the
// block's first line, which holds the opening fence, and whether it is its last
interface ComposeCodeLine {
  first: boolean;
  last: boolean;
}
// the run a line's quote angles take (the layer's walk): where it starts and ends, its
// space included, whether that space has been typed, and where its last angle stands
interface ComposeQuoteRun {
  from: number;
  to: number;
  live: boolean;
  end: number;
}
// a container in front of a position in a row (containers): a quote's angle, with
// whether its space has been typed, or a list item, with its node, whether its marker
// is on the position's own line, its number and its mark; each with where its marker
// starts and ends on its own first line, its space included, and that space
interface ComposeContainer {
  quote?: boolean;
  live?: boolean;
  item?: CmNode;
  own?: boolean;
  number?: number | null;
  mark?: string;
  from: number;
  to: number;
  space: string;
}
// one change a new line makes (newlineChange, renumber)
interface ComposeChange {
  from: number;
  to: number;
  insert: string;
}
// a node of a pasted page (htmlMarkdown): one of a parsed body's nodes, a text node read
// for its words or an element read for its tag, its attributes and its children
type PastedNode = ChildNode & Partial<Pick<Element, "tagName" | "getAttribute" | "children">> & Partial<Pick<Text, "data">>;
// a walk over an element's text nodes alone (NodeFilter.SHOW_TEXT): every node it gives
// is text (compose-format.js's pointOffset and offsetPoint; the board
// names the same in its own declarations)
interface TextWalker extends TreeWalker {
  currentNode: Text;
  nextNode(): Text | null;
}
interface ComposeFormatApi {
  STORE_KEY: string;
  enabled(): boolean;
  setEnabled(on: unknown): boolean;
  onChange(fn: (on: boolean) => void): void;
  attach<T extends HTMLElement>(ta: T, options?: ComposeOptions): ComposeField<T>;
  focused(ta: unknown): boolean;
  fieldOf(ta: unknown): ComposeField | null;
  readerInput(event: Event | null | undefined): boolean;
  settled(): Promise<boolean>;
  available(): boolean;
  outgoing(text: string): string;
  preload(): Promise<boolean>;
  freshState(C: Cm6, field: object, text: string, at?: number | { anchor?: number; head?: number } | null):
    import("@codemirror/state").EditorState;
  newlineChange(C: Cm6, state: import("@codemirror/state").EditorState): {
    changes: { from: number; to: number; insert: string }[] | { from: number; to: number; insert: string };
    selection: { anchor: number };
    carries: boolean;
  };
  pasteChange(C: Cm6, state: import("@codemirror/state").EditorState, words: string): {
    changes: { from: number; to: number; insert: string }[] | { from: number; to: number; insert: string };
    selection: { anchor: number };
  } | null;
  listening(ta: unknown, state: ListeningState | null): void;
  dictating(ta: unknown): boolean;
  shownText(ta: unknown): string;
  heardHeight(ta: unknown): number;
  drawnScroll(ta: unknown): number;
  insertWords(ta: unknown, text: string, place?: ComposePlace | null): false | ComposePlace;
  placeOf(ta: unknown): ComposePlace | null;
  caretOf(ta: unknown): number;
  withWords(text: string, at: number, words: string): string;
  unType(ta: unknown, ch: string): boolean;
  dictated(ta: unknown): boolean;
  dictatedAt(ta: unknown): number;
  dictatedFrom(ta: unknown): number;
  outgoingAt(text: string, at: number): number;
  wordsFrom(text: string, at: number, words: string, from: number): number;
}
// a line in a reply box's scrolled content, top and bottom in the scroller's own pixels
interface ComposeBand {
  top: number;
  bottom: number;
}
// a listening open on a reply box (ComposeFormat.dictating): the line the newest words
// stood on at the last update, which the box follows while the reader has not scrolled
// away from it
interface ComposeFollow {
  band: ComposeBand | null;
  // where the box was left by the last follow, so a move of the words under it is not taken for
  // the reader's scroll
  left: number | null;
  // which update is the latest, for the follow that is made once more a frame after it
  turn: number;
}
// a place in a reply box's words (ComposeFormat.placeOf, insertWords): where, and the words
// before it, so a place is still where it was only while the words before it are the same;
// insertWords answers the place at the end of the phrase it put in
interface ComposePlace {
  at: number;
  before: string;
}
// what a reply box shows at its caret while it listens (ComposeFormat.listening): the
// words heard so far in the phrase, and how loud the microphone hears them, 0 to 1,
// which nothing draws yet
interface ListeningState {
  words: string;
  level?: number;
}
// the editor's side of a listening row (the listen field): the words drawn at the caret
// and the drawing
interface ComposeListen {
  words: string | null;
  deco: import("@codemirror/view").DecorationSet;
}
// the plain field's side of a listening row (shadeOn): the layer laid over the field,
// the field, the words, the field's own text fill and caret colour from before, the
// frame that keeps the layer over the field, what the layer was last drawn from, the
// faint words' element in it, and whether the layer stands scrolled past the field
interface ComposeShade {
  el: HTMLDivElement;
  ta: HTMLTextAreaElement;
  words: string;
  fill: string;
  caret: string;
  frame: number;
  drawn: string;
  faint: HTMLSpanElement | null;
  apart: boolean;
}
// the words speech to text put in a row (insertWords), as dictated reads them: the row's
// words when they were last looked at, and the spans of them, [from, to), that came from
// speech to text, in order and apart
interface ComposeSpoken {
  text: string;
  spans: [number, number][];
}

// ---- dictation.js (Dictation) ---------------------------------------------------------

// where a page runs: the phone page, or the Mac's board page
type DictationPlatform = "phone" | "mac";
// a key event as the space hold reads it (spaceHold)
type HoldKey = Pick<KeyboardEvent, "key" | "repeat" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey" |
  "isComposing" | "keyCode" | "preventDefault">;
// a pointer event as a press hold reads it (pressHold)
type HoldPointer = Pick<PointerEvent, "pointerId" | "button" | "isPrimary" | "clientX" | "clientY" | "pointerType">;
// the reply box a hold listens into: its card and its field
interface DictationTarget {
  box: string;
  ta: HTMLElement;
}
// the clock holds and listenings run on: the page's own, or a test's
interface DictationClock {
  now(): number;
  // the wall clock, in ms, which keeps counting while the page is frozen in the background
  // (now may not); a page's idle time is read from it, and from now where it is not given
  wall?(): number;
  wait(ms: number, fn: () => void): number;
  cancel(timer: number): void;
}
// the microphone's two sounds: one when it turns on, one when it turns off (playCue)
type DictationCue = "on" | "off";
// one note of a microphone sound: a sine tone at f that starts t seconds into the sound,
// rises linearly to peak over attack seconds, then falls to silence by len seconds
interface CueNote {
  f: number;
  t: number;
  peak: number;
  attack: number;
  len: number;
}
// the page's two sounds' stand (cues): a sound for the microphone, which is dropped when
// its context could not start in time, and answered once it is over (or at once where none is
// made); prime starts the context inside a press (idle: no listening is on, so the phone's
// audio may be set to playback); settle puts the page's own context to rest once nothing plays
interface DictationCues {
  play(kind: DictationCue): Promise<void>;
  prime(): void;
  settle(): void;
}
// a hold's state: nothing pressed, pressed and not yet a hold, a hold
type HoldState = "idle" | "armed" | "held";
// the space hold (spaceHold): the clock, the reply box a press may listen into now, and
// what a hold starts and ends
interface SpaceHoldOptions {
  clock: DictationClock;
  armed(event: HoldKey): DictationTarget | null;
  onHold(target: DictationTarget): void;
  onEnd(why: string): void;
}
interface SpaceHold {
  state(): HoldState;
  keydown(event: HoldKey): void;
  keyup(event: HoldKey): void;
  stop(why: string): void;
}
// a press held on the Mac's paperclip or the phone's reply box (pressHold): the clock,
// the reply box a press on an element may listen into now, whether a point is still
// on what was pressed, how far in px the press may move from where it came down, the
// press itself and a press that ended before it was a hold (why: tap, moved or cancel, and
// the ms since it came down), a hold the browser took for itself (cancel), and what a hold
// starts and ends
interface PressHoldOptions {
  clock: DictationClock;
  armed(pressed: Element, event: HoldPointer): DictationTarget | null;
  inside?(pressed: Element, x: number, y: number): boolean;
  slop?: number;
  onPress?(target: DictationTarget): void;
  onLetGo?(target: DictationTarget, why: string, ms: number): void;
  onCancel?(): void;
  onHold(target: DictationTarget): void;
  onEnd(why: string): void;
}
interface PressHold {
  state(): HoldState;
  down(event: HoldPointer, pressed: Element): void;
  move(event: HoldPointer): void;
  up(event: HoldPointer): void;
  cancel(event: HoldPointer): void;
  click(event: Pick<Event, "preventDefault" | "stopImmediatePropagation">): boolean;
  stop(why: string): void;
}
// the microphone while it is open (openMic): its audio as 16 kHz 16-bit mono pieces with
// their level, its closing, and, once closed, what it read of the hold (stats; a microphone
// that cannot say, as the phone app's native one, has none)
interface DictationMic {
  frames(take: (pcm: Int16Array, level: number) => void): void;
  close(): void;
  stats?(): DictationMicStats;
  // what the browser said it would do about the microphone as it was asked for: prompt, granted,
  // denied or unknown (a page that cannot say, the Mac's own, the phone app's)
  ask?: string;
  // a microphone the page opened for a hold that waited for the last listening to end (wire's
  // early): early, the page has already shown its record button and made its on sound; cued, it has
  // made its on sound already, ahead of asking for this microphone (wire's leadCue); over,
  // the hold was let go of (or stopped: the why) while it waited, its microphone closed then
  // and its button and sounds over, and what it heard is still to go
  early?: boolean;
  cued?: boolean;
  over?: string;
  // where the page stood as the microphone was asked for (front, blurred or hidden), for the report
  doc?: string;
}
// what the microphone read of its hold, for the hold's report: numbers and the names of
// states only, never audio, words, a track's label or a device's id. Each is left out when
// it could not be read, and is named as in the report's query. ctx and ctx_end are the
// audio context's state when the microphone answered and when it closed (running,
// suspended, interrupted, closed), ctx_int the times it turned interrupted, clock the
// ms its clock moved while the microphone was open (0: the graph never drew), rate its
// sample rate and mic_rate the track's, wakes the 500 ms looks that found the clock
// still and woke those after which it moved, resumes the starts asked of the context
// after the microphone connected and resumed the ones answered, frames the 100 ms sound
// frames that arrived, first the ms to the first, gap the longest ms with none, loud the
// loudest frame (0 to 100, the record button's scale) and still the frames of pure
// digital silence, calls, bare and perr the capture step's calls as it last reported them,
// the calls with no input and its processor errors, track and track_end the microphone
// track's state (live, muted, ended) at opening and closing and mutes its mute events,
// and, where the browser has an audio session, sess_type, sess and sess_end its type
// and its state at opening and closing and sess_int the times it turned interrupted
interface DictationMicStats {
  ctx?: string;
  ctx_end?: string;
  ctx_int?: number;
  clock?: number;
  rate?: number;
  mic_rate?: number;
  wakes?: number;
  woke?: number;
  resumes?: number;
  resumed?: number;
  frames?: number;
  first?: number;
  gap?: number;
  loud?: number;
  still?: number;
  calls?: number;
  bare?: number;
  perr?: number;
  track?: string;
  track_end?: string;
  mutes?: number;
  sess_type?: string;
  sess?: string;
  sess_end?: string;
  sess_int?: number;
}
// an answer of the board's speech routes as a listening reads it (ask): whether it was
// a success, its status and its body; null for a request that never got an answer
interface SpeechAnswer {
  ok: boolean;
  status: number;
  data: SpeechReply | null;
}
// one of the words a session heard, as the board hands it out: an update (the phrase so
// far) or a final (a finished phrase), and its number in the session's run of words,
// from 1 in the order the board heard them
interface SpeechEvent {
  kind: string;
  text: string;
  n?: number;
}
// the body of a speech route's answer: a session (and hold, when the page asked for it with
// hold=1 and the board holds, the seconds it waits for audio: a board that holds keeps
// every piece's place, waits for the pieces before an end and answers an end sent again;
// resend, which says the same of an older board, is no longer read; and audio: "opus", when
// the page asked with audio=opus and the board takes its pieces as Opus packets: no audio
// says they are 16-bit samples), the
// words heard, an error's kind, and whether the session is over; and, in the 410 for a
// session the board no longer has, the last words its provider had (words), the whole
// phrase in place of the faint ones, or for a page that says got the events above it, and
// done where its own end had closed the session (an end sent again)
interface SpeechReply {
  session?: string;
  resend?: boolean;
  hold?: number;
  audio?: string;
  events?: SpeechEvent[];
  error?: string;
  kind?: string;
  done?: boolean;
  words?: string;
}
// what the record button shows besides the microphone: a piece the board has not answered
// for a while while the hold goes on (stuck), the last words still coming after it (coming),
// or neither (null)
type DictationLook = "stuck" | "coming" | null;
// a post on its way, kept until the board has answered it: its name (audio or end), its
// number, its piece, when it was first sent, the timer of its next try and how many tries
// it has had (each is given a longer time, POST_MS up to POST_MAX_MS)
interface DictationPost {
  name: string;
  seq: number;
  body: ArrayBuffer | null;
  at: number;
  timer: number;
  tries: number;
}
// the browser's Opus encoder as a listening uses it (opusEncoder): its packets come to onPacket
// as bytes led by their length in two bytes with the size in bytes of the 16-bit audio each
// stands for, a failure to onError; encode takes 16 kHz 16-bit audio, flush resolves once every
// packet for what was encoded has come (or after ms), and close ends it, once
interface DictationOpusRun {
  encode(pcm: Int16Array): void;
  flush(ms?: number): Promise<void>;
  close(): void;
}
// the page's Opus encoder: ok says whether this browser's passed its self-test (false until
// check, which runs once and answers it, has) and an encoder made beforehand is ready, make an
// encoder, take hands the ready one to a listening, and listening says one opened or is over
interface DictationOpus {
  ok(): boolean;
  check(): Promise<boolean>;
  make(onPacket: (bytes: Uint8Array, pcm: number) => void, onError: (error: unknown) => void): DictationOpusRun;
  take(onPacket: (bytes: Uint8Array, pcm: number) => void, onError: (error: unknown) => void): DictationOpusRun;
  listening(on: boolean): void;
}
// the encoder made for the next listening (opusEncoder): ready once it has given a packet, failed
// once it has failed, the packets it gave before it was taken, and the listening's own two calls
// once it is taken
interface DictationOpusSpare {
  run: DictationOpusRun | null;
  ready: boolean;
  failed: boolean;
  packets: DictationPacket[];
  onPacket: ((bytes: Uint8Array, pcm: number) => void) | null;
  onError: ((error: unknown) => void) | null;
}
// one Opus packet of a listening waiting to be posted: its bytes, led by its length, and the
// size in bytes of the 16-bit audio it stands for
interface DictationPacket {
  bytes: Uint8Array;
  pcm: number;
}
// what a listening is handed (session): the page's fetch and clock, where it runs, how
// to open the microphone, the reply box's two calls, where a line for a reply box
// goes, which card is on screen where that reply box is, the page's own steps
// around the microphone, the step that shows the record button from the moment it
// listens until the microphone closes, and the step told a listening is open, from its start until
// its words have landed and the faint words have gone
interface DictationSessionOptions {
  fetch(url: string, init: RequestInit): Promise<Response>;
  clock: DictationClock;
  platform: DictationPlatform;
  mic(): Promise<DictationMic>;
  // the browser's Opus encoder, when the page has one: a page that has one that works asks the
  // board for Opus (audio=opus) and sends its pieces as Opus when the board says it takes them
  opus?: Pick<DictationOpus, "ok" | "take" | "listening">;
  // how loud each piece of the microphone's audio heard while listening is (its root
  // mean square, 0 to 1), which the record button's red follows
  sound?(level: number): void;
  compose: Pick<ComposeFormatApi, "listening" | "shownText"> & {
    insertWords(ta: unknown, text: string, place?: ComposePlace | null): boolean | ComposePlace;
    placeOf?(ta: unknown): ComposePlace | null;
  };
  note(target: DictationTarget, text: string, report?: string): void;
  shown?(target: DictationTarget): string | null;
  beforeMic?(): void;
  afterMic?(): void;
  // the page's on sound made ahead of the microphone (a phone's: its audio session would mute it
  // once it records): a promise answered once the sound is over, whereupon beforeMic is taken and
  // the microphone asked for; null where the page makes the sound as the microphone answers
  lead?(): Promise<void> | null;
  // the microphone refused without the browser's question (refused): true when the page takes it
  // in hand, loading itself again, and then the refusal's own line is not said
  unasked?(target: DictationTarget): boolean;
  // called with each piece of audio posted while it listens: the person is talking
  talked?(): void;
  recording?(target: DictationTarget, on: boolean): void;
  listens?(on: boolean): void;
  // a sound for the microphone: "on" the moment it listens, "off" the moment it closes, once
  // each, and only for a listening that opened
  cue?(kind: DictationCue): void;
  // what the record button shows besides the microphone, told each time it changes
  loading?(target: DictationTarget, look: DictationLook): void;
  // the provider in use, whose own lines a failure is said in
  provider?(): string;
  // told once when each hold ends, how it ended (see holdReport in dictation.ts); keys is the
  // Space key's trail of a hold a Space press began (spaceKeys), and wait the ms the report is to
  // wait for the trail to take in the presses after the hold
  report?(report: DictationHoldReport, keys?: SpaceTrail | null, wait?: number): void;
  // the Space trail the hold being started was begun by, once, or null where no Space press began it
  keys?(): SpaceTrail | null;
  // when the page last came on screen, on the clock's own time (null where it does not know),
  // which the report says how long before the hold it was (shown)
  shownAt?(): number | null;
  // each step of a listening, for the page's own record (DictationPage's trail): the step's fixed
  // word (go, mic, nomic, listen, end, close), the ms since the hold began and a fixed word of what
  // it was (a kind or a state's name), never a word heard or typed
  trail?(step: string, ms?: number, why?: string): void;
}
// how one hold ended, sent to the board's log once and never carrying audio, words or a key.
// end: early (the hold ended before the microphone opened), asked (the same, the microphone
// having taken ASK_MS or more, so the browser's question was on screen), denied (the
// microphone was refused), error (the microphone failed, or the board ended the listening, the
// name in err and kind), opened (it listened and sent no sound), sent (it sent sound).
// by is what ended the hold (release, blur, hidden, cap, silence and so on, empty when nothing did),
// held the ms it lasted, mic the ms the microphone took to open (-1 when it never did),
// idle whether the page had been idle IDLE_MS or more before it, pieces the pieces of audio sent.
// After those, each optional and left out when unknown (holdReportUrl writes them in this order):
// since the ms from the page's last microphone closing to this hold's start (none for the page's
// first hold), shown the ms from the page last coming on screen to it, the microphone's own
// (DictationMicStats, named as there), enc_in the frames an Opus hold fed its encoder and enc_out
// the packets it gave, not counting its warm-up, and phrases the finished phrases the hold put in
// the box or handed to a send, a count and never the words.
// keys, keys_lead and keys_cut are the Space key's own trail, of a hold a Space press began
// (spaceKeys): each Space keydown and key up, as runs (d a keydown whose repeat flag was false, r
// one whose flag was true, u a key up, each with its time in ms from the hold's first keydown, and a
// run of keydowns with the time of its last and how many it was) up to a few seconds after the hold
// ended, keys_lead the ms from that first keydown to the hold's start (the microphone's time, mic, is
// counted from there), keys_cut the runs left out past the cap. No other key is in it.
// ask is what the browser said it would do about the microphone as it was asked for (prompt,
// granted, denied), and doc where the page stood then (front: on screen with the window's focus,
// blurred: on screen without it, hidden), each left out where unknown: an iPhone refused the
// microphone without asking, seven holds in six minutes on Dec 5, and the report did not say why
// by "ahead" is the ask at load that pages loaded before it was taken away still make, not a hold: its
// end is allowed (the microphone opened, and was closed at once), denied, error or skipped (it was not
// asked), and its kind is what the browser said (prompt, granted, denied, unknown) or busy. The board
// still takes it; this page never sends one
interface DictationHoldReport {
  device: "board" | "app" | "phone";
  end: "early" | "asked" | "denied" | "error" | "opened" | "sent" | "allowed" | "skipped";
  by: string;
  kind: string;
  err: string;
  held: number;
  mic: number;
  idle: boolean;
  pieces: number;
  since?: number;
  shown?: number;
  ctx?: string;
  ctx_end?: string;
  ctx_int?: number;
  clock?: number;
  rate?: number;
  mic_rate?: number;
  wakes?: number;
  woke?: number;
  resumes?: number;
  resumed?: number;
  frames?: number;
  first?: number;
  gap?: number;
  loud?: number;
  still?: number;
  calls?: number;
  bare?: number;
  perr?: number;
  track?: string;
  track_end?: string;
  mutes?: number;
  sess_type?: string;
  sess?: string;
  sess_end?: string;
  sess_int?: number;
  enc_in?: number;
  enc_out?: number;
  phrases?: number;
  keys?: string;
  keys_lead?: number;
  keys_cut?: number;
  ask?: string;
  doc?: string;
}
// one run of the Space key's trail (spaceKeys): the kind (d keydown, r keydown with the repeat flag
// set, u key up), when it began and ended in ms from the trail's start, and how many events it holds
interface SpaceRun {
  k: "d" | "r" | "u";
  from: number;
  to: number;
  n: number;
}
// the Space key's trail of one hold (spaceKeys): the clock time of its first keydown, when the hold
// began (null until it does), its runs, how many runs past the cap were left out, whether it has
// been reported, and its fields for the hold's report
interface SpaceTrail {
  t0: number;
  heldAt: number | null;
  runs: SpaceRun[];
  cut: number;
  shut: boolean;
  fields(): Pick<DictationHoldReport, "keys" | "keys_lead" | "keys_cut">;
}
// the Space key's trails (spaceKeys): down and up are told of every Space press and let go of, down
// saying whether it may begin a hold, adopt takes the trail the press that began the hold made
// (held once the hold begins), and shut ends one when its report is made
interface SpaceKeys {
  down(repeat: boolean, begins: boolean): void;
  up(): void;
  adopt(): SpaceTrail | null;
  shut(trail: SpaceTrail): void;
  open(): number;
}
// a hold made while the last listening was still ending, which waits for it (wire): the box and
// the way it was pressed (space, finger or clip), when, its microphone opening at once (opening)
// and once open (mic), the sound it heard while it waited (kept) and the listening's own taker of
// it once handed over (take), what the page showed of it (shown: its record button and on sound;
// cued: its on sound made ahead of its microphone, wire's leadCue), what ended it if it was let go of with something heard (over), whether its microphone failed
// (failed) or was closed (closed), and whether a listening has taken it (handed)
interface DictationWaiting {
  to: DictationTarget;
  way: string;
  at: number;
  opening: Promise<DictationMic> | null;
  mic: DictationMic | null;
  kept: [Int16Array, number][];
  take: ((pcm: Int16Array, level: number) => void) | null;
  shown: boolean;
  cued: boolean;
  over: string;
  failed: unknown;
  closed: boolean;
  handed: boolean;
}
// a listening's state: none, the microphone and the session opening, listening, and
// waiting for the last words after the hold ended
type SessionState = "idle" | "opening" | "listening" | "ending";
// pending: whether a reply box has words speech to text has not put in it yet (faint
// words, a listening still open, or one that just ended whose last words have not come); takeWords: a send
// takes them, and is handed them, joined, once the last words are in
interface DictationSession {
  state(): SessionState;
  start(target: DictationTarget): void;
  end(why: string): void;
  pending(ta: unknown): boolean;
  takeWords(ta: unknown, fn: (words: string) => void): boolean;
  faintWords(ta: unknown): string;
  // whether the open listening's board holds: it waits for the audio this page keeps
  holds(): boolean;
}
// one listening, from its hold to its last words (session): its state and why it is
// ending, the reply box, the board's session, the open microphone and whether it has
// opened, whether the hold ended while the microphone was still opening (its answer is
// then waited for), the card on screen when it began, the audio gathered
// and not yet posted, the posts numbered and on their way, the number of the next
// words to apply, the words come ahead of one still on its way, how the board said the
// listening is over (null until it has), the words heard so far, the level, its
// timers, whether the end has been posted, whether the page's step after the
// microphone has run, whether the page has been told it is recording, whether it ever
// listened, the send that has taken its words (takeWords) and the words that send is
// waiting for, the last words the board handed back for a session it ended for want of
// audio (finished), the faint words that went into the box when it closed (landed: null
// where a send took them, or once an answer after it has been dealt with), when it
// closed and the box's words as it left them (left), the seconds the board said it waits for
// audio (hold: 0 for a board that does not hold), the posts not yet answered by their
// numbers (sent), the give-up clock's timer (alive: 0 while no post is failing), the look the record
// button shows (look), the highest word number the listening applied when it closed (seen) and
// the place its last words went in, or where it began before any did (place), whether the board
// takes its pieces as Opus (opus), its encoder while it has one (enc), the packets made and not
// yet posted (packets, whose sizes queued counts in 16-bit audio, as it counts samples) and whether
// the encoder's last packets are being waited for before the end goes (flushing)
interface DictationRun {
  state: SessionState;
  why: string;
  target: DictationTarget;
  id: string;
  mic: DictationMic | null;
  micReady: boolean;
  waits: boolean;
  shownAt: string | null;
  queue: Int16Array[];
  queued: number;
  seq: number;
  inFlight: number;
  next: number;
  ahead: Map<number, SpeechEvent>;
  over: string | null;
  words: string;
  level: number;
  // when a piece as loud as a voice, or new words, last came (SILENT_MS counts from it)
  voiceAt: number;
  pump: number;
  cap: number;
  tail: number;
  endSent: boolean;
  micDone: boolean;
  rec: boolean;
  spoke: boolean;
  claim: ((words: string) => void) | null;
  taken: string[];
  finished: string;
  landed: string | null;
  closedAt: number;
  left: string;
  hold: number;
  sent: Map<number, DictationPost>;
  alive: number;
  look: DictationLook;
  seen: number;
  place: ComposePlace | null;
  opus: boolean;
  enc: DictationOpusRun | null;
  packets: DictationPacket[];
  flushing: boolean;
  // whether the board has answered the start (went), the clock that gives up on it (goTimer),
  // whether the page asked for Opus (wantsOpus) and the board agreed (audio), the sound frames
  // taken (frames), and what the browser said of the microphone's question (ask). retrying: a
  // try of the start got no answer and the next is still to go or on its way
  went: boolean;
  goTimer: number;
  retrying: boolean;
  wantsOpus: boolean;
  audio: boolean;
  frames: number;
  ask: string;
  // where the page stood as the microphone was asked for (the report's doc), "" until known
  doc: string;
  // for the hold's report (holdReport): when it began, when the microphone was asked for (micAskedAt,
  // the start unless the page's on sound went first), whether that sound was made ahead of it (cued),
  // when the microphone answered, when and
  // by what the hold ended, the microphone's error name, the pieces of audio posted, and
  // whether the page had been idle before it; and what the report adds to say why a hold
  // heard nothing: what the microphone read of its hold (stats, null where it has none), the ms
  // since the page's last microphone closed (since) and since the page last came on screen
  // (shown), each undefined where unknown, the frames fed to the Opus encoder (encIn) and the
  // packets it gave once it was taken, not the warm-up's (encOut), and the finished phrases
  // put in the box or handed to a send (phrases)
  startedAt: number;
  micAskedAt: number;
  cued: boolean;
  micAt: number;
  endedAt: number;
  endBy: string;
  err: string;
  pieces: number;
  idle: boolean;
  keys: SpaceTrail | null;
  stats: DictationMicStats | null;
  since: number | undefined;
  shown: number | undefined;
  encIn: number;
  encOut: number;
  phrases: number;
}
// the page's audio processing, made at the first press and kept (audioPrime): started
// at a press, put to rest after a tap or a listening, the context itself, and the
// worklet loaded into it once; resume asks the context to run, every start going through
// it so that starts counts those asked and those answered (never an answer a refusal gave)
interface DictationAudio {
  prime(): void;
  // a press leaves the context at rest for the next microphone to start (true), or starts it (false)
  forMic(on: boolean): void;
  rest(): void;
  running(): boolean;
  context(): AudioContext;
  worklet(context: AudioContext): Promise<void>;
  resume(context: AudioContext): Promise<void>;
  starts(): { asked: number; answered: number };
}
// what a page hands Dictation.wire: where it runs, the card whose reply box has the
// caret when a held space may listen into it now, the card a paperclip belongs to when
// a press on it may listen now (the Mac's), the card whose reply box a finger pressed
// when a hold on it may listen now (the phone's), the page's own step while a finger
// holds a reply box (on as the hold starts, off once its press is over), the button
// that is the record button while a reply box listens, the card on screen where a
// reply box is, where a line for a reply box goes, the page's own steps around the
// microphone, and the page's own step while a listening is open (on as it starts, off
// once its words have landed and the faint words have gone)
interface DictationPage {
  platform: DictationPlatform;
  // what a hold's report names the page as, where its platform does not say: the Mac's narrow view
  // runs the phone page inside the Mac's own window, and reports "app"
  device?: DictationHoldReport["device"];
  focusedBox(): DictationTarget | null;
  clipBox?(clip: Element): DictationTarget | null;
  pressBox?(at: Element): DictationTarget | null;
  holdBox?(target: DictationTarget, on: boolean): void;
  recordButton?(target: DictationTarget): Element | null;
  shown(target: DictationTarget): string | null;
  // report, when given, is the problem's kind of a line "Report to developer" goes with
  note(target: DictationTarget, text: string, report?: string): void;
  beforeMic?(): void;
  afterMic?(): void;
  // the page's step before the on sound it makes ahead of the microphone (a phone's): it reads what
  // its sound switch says, and answers once it has, which is waited for a moment (wire's leadCue)
  beforeCue?(): Promise<unknown> | void;
  // the page loads itself again, keeping what is typed and the card that is open: true once it is
  // reloading, false when it could not (the phone page's own, not the Mac's narrow view's: wire,
  // unasked). still says whether the load is still wanted, and is looked at the moment the page
  // reloads, after the page has been fetched: when it says no the page does not reload, and the
  // wire reloads it itself once the hold has been let go
  reload?(still?: () => boolean): Promise<boolean>;
  // the off sound that took the phone's audio for itself is over: the page puts it where it wants it
  // (a page with none leaves it "ambient")
  soundOver?(): void;
  talked?(): void;
  listens?(on: boolean): void;
  // the audio context the page already keeps for its reply chime, which the microphone's two
  // sounds play on (a page with none gets its own), and whether the person has muted sounds
  chimeContext?(): AudioContext | null;
  muted?(): boolean;
  // the page's own record of what became of each press that may start a listening and each step of
  // a listening (the phone's input trail, in developer mode): a step's fixed word, the way it was
  // pressed (space, finger or clip), a time in ms and a fixed word of what it was
  trail?(step: string, way?: string, ms?: number, why?: string): void;
}
// the page around wire, which a test hands in: its document and window
interface DictationEnv {
  doc: Document;
  win: Window & typeof globalThis;
}
// what wire hands back: the switch the board's reading turns, whether it is on, a
// stop for whatever is listening, and the three calls a send makes: whether speech to
// text has words for a reply box that are not in it yet (pending), whether a send
// pressed now must wait, for those words or for an earlier send of the card (waits),
// and the wait itself, which calls go once with the words when they are all in; and
// whether a card has a send waiting (held); and the provider the board's reading names,
// whose own lines a failure is said in (use)
interface DictationWiring {
  setOn(on: boolean): void;
  on(): boolean;
  stop(why: string): void;
  pending(target: DictationTarget): boolean;
  waits(target: DictationTarget): boolean;
  heard(target: DictationTarget): string;
  wait(target: DictationTarget, go: (words: string) => void): boolean;
  held(box: string): boolean;
  // a send pressed while the last words are coming has drawn its bubble: the card's record
  // button stops its ring and shows the paperclip dimmed until the words have landed
  sentOut(target: DictationTarget): void;
  use(provider: string): void;
}
// GET /speech's answer: the provider in use and each provider with whether a key is
// kept for it and whether the provider has refused it since, its live speech to text
// models (its own list, in speech_to_text.py) and the one picked. A board that has no
// models answers neither field
interface SpeechProviders {
  provider: string;
  providers: { value: string; title: string; key: boolean; refused: boolean;
               model?: string; models?: { value: string; name: string }[] }[];
}
// the Speech to text item in Settings (settings): the key's field, its two buttons and
// the line under the item's name
interface SpeechSettingsParts {
  input: HTMLInputElement;
  add: HTMLButtonElement;
  remove: HTMLButtonElement;
  note: HTMLElement;
  // the page's question box (a question and the word on its yes button, with Cancel beside it),
  // answered true when the yes button is chosen and false for Cancel and Escape
  ask?(question: string, yes: string): Promise<boolean>;
  // the item's help line, whose sentence naming where the voice goes is the provider
  // in use's own, and its choice of provider (settingsPick), made with the call that
  // takes a choice
  help?: HTMLElement;
  pick?(choose: (value: string) => void): SettingsPickApi;
  // the choice of the provider's model under it (settingsPick), made the same way, and
  // its row, which is put away while the board lists no model for the provider
  pickModel?(choose: (value: string) => void): SettingsPickApi;
  modelRow?: HTMLElement;
}
interface SpeechSettingsOptions {
  fetch?(url: string, init?: RequestInit): Promise<Response>;
  changed?(): void;
}
interface DictationApi {
  HOLD_MS: number;
  KEYS_TAIL_MS: number;
  KEYS_RUNS: number;
  KEYS_GAP_MS: number;
  MOVE_PX: number;
  TAIL_MS: number;
  CAP_MS: number;
  SILENT_MS: number;
  VOICE_LEVEL: number;
  END_MS: number;
  KEEP_MS: number;
  RETRY_MS: number;
  POST_MS: number;
  POST_MAX_MS: number;
  OFFLINE_MS: number;
  STUCK_MS: number;
  OPEN_MS: number;
  ASK_MS: number;
  PERMISSION_MS: number;
  IDLE_MS: number;
  WAKE_MS: number;
  PIECE_MS: number;
  PIECE_MAX: number;
  IN_FLIGHT: number;
  RATE: number;
  OPUS: { codec: string; sampleRate: number; numberOfChannels: number; bitrate: number };
  FLUSH_MS: number;
  CHECK_MS: number;
  WARM_MS: number;
  CARET_FADE_MS: number;
  CARET_BACK_MS: number;
  SPARE_MS: number;
  PACKET_MAX: number;
  LINES: Record<string, string>;
  SETTINGS_WORDS: Record<string, string>;
  RECORD_LABEL: string;
  COMING_LABEL: string;
  FILL_BASE: number;
  FILL_RISE: number;
  FILL_FALL: number;
  FILL_STILL: number;
  QUIET_DB: number;
  LOUD_DB: number;
  HEARD_MS: number;
  CUE_LEVEL: number;
  CUE_NOTES: Record<DictationCue, CueNote[]>;
  line(kind: string, platform: DictationPlatform, provider?: string): string | null;
  // the url a hold's report is posted to (POST /speech/hold)
  holdReportUrl(held: DictationHoldReport): string;
  playCue(ctx: BaseAudioContext, kind: DictationCue, when: number): number;
  resampler(from: number, to?: number): (input: Float32Array) => Float32Array;
  toPcm16(samples: Float32Array): Int16Array;
  level(samples: Float32Array): number;
  loudness(rms: number): number;
  fillStep(voice: number, target: number): number;
  fillLevel(voice: number): number;
  spaceHold(options: SpaceHoldOptions): SpaceHold;
  spaceKeys(clock: DictationClock): SpaceKeys;
  pressHold(options: PressHoldOptions): PressHold;
  opusEncoder(win: Window & typeof globalThis, clock: DictationClock, idle?: () => boolean): DictationOpus;
  session(options: DictationSessionOptions): DictationSession;
  wire(page: DictationPage, env?: DictationEnv): DictationWiring;
  settings(parts: SpeechSettingsParts, options?: SpeechSettingsOptions): { read(): Promise<void> };
}

// ---- folder-picker.js (FolderPicker) --------------------------------------------------

// a folder the picker answers with
interface ChosenFolder {
  machine: string;
  path: string;
  name: string;
  short: string;
}
// a page's own step on a choice (FolderPickerOptions): handed the chosen folder, it
// answers words to show in place of closing, or nothing to close with the folder
type PickerChoose = (folder: ChosenFolder) => string | null | undefined | Promise<string | null | undefined>;
// how a page opens the picker: the panel or the phone's drop, what it does with a
// choice, and where the focus goes when what had it is gone
interface FolderPickerOptions {
  kind?: "panel" | "drop";
  choose?: PickerChoose;
  back?: HTMLElement | null;
  // a folder to open the picker on, as a path or ~ and a path, in place of the home folder (a
  // folder the board cannot list is passed over for the home folder), and whether a chosen
  // folder is chosen with no question about trusting it: Find folder on a project whose folder
  // was renamed, whose trust the board carries itself
  start?: string;
  skipTrust?: boolean;
  ask?: (url: string, init?: RequestInit) => Promise<unknown>;
  store?: Storage | BoardSettingsStore | null;
}
// a place in a machine's sidebar (/machines, _machines)
interface PickerPlace {
  id: string;
  name: string;
  path: string;
}
// a machine the picker may list: this one, or one of the board's linked servers (_machines)
interface PickerMachine {
  id: string;
  name: string;
  kind?: string;
  online?: boolean;
  top: string;
  home: string;
  sep?: string;
  places?: PickerPlace[];
}
// one folder of a listing (/dirs, _get_dirs); draft is the picker's own row for a
// new folder being named
interface PickerRow {
  name: string;
  path?: string;
  modified?: number;
  items?: number | null;
  itemsCut?: boolean;
  draft?: boolean;
}
// one folder's listing (/dirs, _get_dirs)
interface PickerListing {
  machine: string;
  path: string;
  name: string;
  short: string;
  top: string;
  parent: string | null;
  trail: { name: string; path: string }[];
  dirs: PickerRow[];
  more: number;
  cut: boolean;
  unreadable: boolean;
}
// what the board answered one of the picker's requests (askBoard): the json, when
// there was any, is one of its routes' answers or an error
interface PickerAnswer {
  ok: boolean;
  status: number;
  json: (Partial<PickerListing> & { machines?: PickerMachine[]; error?: string; trusted?: boolean }) | null;
}
// a new folder being named (newFolder)
interface PickerNaming {
  name: string;
  at: string;
  value: string;
  sending: boolean;
  focused: boolean;
}
// a chosen folder Claude Code's folder trust question is asked about (choose): the
// folder, its path as the board reads it, whether the yes is on its way to the board,
// and whether the question has taken the focus yet
interface PickerTrust {
  folder: ChosenFolder;
  path: string;
  sending: boolean;
  focused: boolean;
}
// where a machine the picker has left stood, for when it is gone back to (switchMachine)
interface PickerKept {
  at: PickerListing | null;
  place: string;
  fwd: string[];
  base: string | null;
  cache: Map<string, PickerListing>;
}
// how the picker opens a folder (go): keepFwd keeps the forward list, typed is the
// words a typed path came from, from what a relative path is taken from, place the
// sidebar row, base the first column, up the first column this many folders above,
// hotPath the row to reach, dir which way it comes in (1 into a folder, -1 back out,
// 0 in place) and listing one already in hand
interface PickerGo {
  keepFwd?: boolean;
  typed?: string;
  from?: string | null;
  place?: string;
  base?: string;
  up?: number;
  hotPath?: string;
  dir?: number;
  listing?: PickerListing;
}
// the picker open on the page (live): its Picker, the shade and the panel, what it was
// opened with, how its promise is answered and the promise, where the focus was, whether
// it is being drawn, the working spinner's timer and step, the watch on the page's
// body, and the listeners it took for the window's resizes and keys. the drop's own: whether
// its frame is built, the markup each of its parts was last drawn with, where each pane was
// scrolled to, the panes moving, the pane a waiting pane covers, the pane and machine on
// show; the panel's: the listing and view it last drew; and the watch on the picker's
// size. P is the Picker class, which is the factory's own
interface FolderPickerLive<P> {
  picker: P;
  veil: HTMLDivElement;
  panel: HTMLDivElement;
  opts: FolderPickerOptions;
  resolve: (folder: ChosenFolder | null) => void;
  promise: Promise<ChosenFolder | null>;
  was: Element | null;
  drawing: boolean;
  spin: number;
  frame: number;
  watch: MutationObserver | null;
  onResize?: () => void;
  keys?: (e: Targeted<KeyboardEvent, PickerKeyTarget>) => void;
  built: boolean;
  html: Record<string, string>;
  scroll: Map<string, number>;
  anims: Animation[];
  under: string;
  paneAt: string;
  paneMachine: string;
  shownAt: PickerListing | null;
  shownView: string;
  ro: ResizeObserver | null;
}
// a key's target as the picker reads it (key): a node of the page, an element of the
// picker when it is inside it, read for a field's words once it is matched as one
type PickerKeyTarget = MaybeElement & { value?: string };
// what a picker is made with for tests: its way to ask the board, its store, its clock
interface PickerDeps {
  ask?: (url: string, init?: RequestInit) => Promise<PickerAnswer>;
  store?: Storage | BoardSettingsStore | null;
  now?: () => number;
}
interface FolderPickerApi {
  open(opts?: FolderPickerOptions, asking?: PickerTrust): Promise<ChosenFolder | null>;
  ask(folder: ChosenFolder, opts?: FolderPickerOptions): Promise<boolean>;
  key(e: KeyboardEvent): void;
  isOpen(): boolean;
  close(): void;
  Picker: new (opts?: FolderPickerOptions) => object;
  // a folder's modified time, in seconds; a row with none reads as nothing
  when(sec: number | undefined, now?: number): string;
  whenShort(sec: number | undefined, now?: number): string;
  itemsText(row: { items?: number | null; itemsCut?: boolean }): string;
  readView(store: Storage | BoardSettingsStore | null | undefined): string;
  writeView(store: Storage | BoardSettingsStore | null | undefined, view: string): void;
  VIEW_KEY: string;
}

// ---- graph.js (LinkGraph) -------------------------------------------------------------

// a card as the link graph holds it (model)
interface GraphNode {
  id: string;
  title: string;
  project: string;
  section: string;
  made: number | null;
  changed: number | null;
  branch: string;
  status: string;
  out: number;
  in: number;
  degree: number;
  first: number | null;
  firstStep: number;
}
// a card as the link graph's simulation moves it (the graph view's layout): its place,
// where it is held, its speed, and its radius on the drawing
type GraphSimNode = GraphNode & import("d3-force").SimulationNodeDatum & { r?: number };
// a card the simulation holds (the sheet's sim): layout sets its radius before it starts
// it, and the simulation writes its place as it starts (initializeNodes)
type GraphLaidNode = GraphSimNode & { r: number; x: number; y: number };
// a link as the simulation reads it: made from one card's id to another's, which the
// simulation replaces with the cards themselves as it starts (forceLink's
// initialize), before its accessors read them
type GraphSimLink = import("d3-force").SimulationLinkDatum<GraphLaidNode> & { source: GraphLaidNode; target: GraphLaidNode };
// a link as the link graph holds it (model)
interface GraphEdge {
  from: string;
  to: string;
  ts: number | null;
  // who made the link, by the agent's real name and by the name the person sees for it
  agent: string;
  agentShown: string;
  step: number;
  mutual: boolean;
  at: number | null;
}
// a lane in the board's tab order, with its colour
interface GraphLane {
  id: string;
  name: string;
  colour: string;
}
// /links/all as the views use it (model)
interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  byId: Map<string, GraphNode>;
  adj: Map<string, Set<string>>;
  lanes: GraphLane[];
  laneOf: Map<string, GraphLane>;
  now: number | null;
}
// a link on the timeline (timeline's arcs): the link, and the rows of the card it leaves
// and the card it reaches
interface GraphArc {
  edge: GraphEdge;
  a: number;
  b: number;
}
// the timeline of a set of cards (timeline)
interface GraphTimeline {
  rows: GraphNode[];
  index: Map<string, number>;
  arcs: GraphArc[];
  t0: number;
  t1: number;
}
interface LinkGraphLogic {
  model(answer: AllLinksAnswer | null, lanes: { id: string; name?: string }[] | null | undefined): GraphModel;
  neighbours(m: GraphModel, id: string, depth: number): Set<string>;
  within(m: GraphModel, ids: Set<string> | null): GraphEdge[];
  upTo(edges: GraphEdge[], step: number): GraphShown;
  colourOf(node: GraphNode, by: string, m: GraphModel): string;
  radius(degree: number): number;
  timeline(m: GraphModel, ids: Set<string> | null): GraphTimeline;
  ticks(t0: number, t1: number, px: number, gap?: number):
    { step: number; unit: string; ticks: { t: number; label: string; major: boolean }[] };
  matches(node: GraphNode, text: unknown, laneName?: string): boolean;
  when(ts: number | null, now?: number | null): string;
  day(ts: number | null, now?: number | null): string;
  number(id: string): string;
  laneColour(i: number): string;
  SECTIONS: string[];
  SECTION_NAMES: Record<string, string>;
  SECTION_COLOURS: Record<string, string>;
  LANE_COLOURS: string[];
}
// how the board opens the sheet: its lanes, the card on screen, its way to show a
// card, its own bookkeeping, where the reader's choices are kept, and for tests a fetch
interface LinkGraphOptions {
  lanes?: { id: string; name?: string }[];
  focus?: { id: string; title?: string } | null;
  openCard?(id: string): boolean;
  onOpen?(): void;
  onClose?(): void;
  store?: Storage | BoardSettingsStore | null;
  fetch?(url: string, init?: RequestInit): Promise<Response>;
}
// what a replay step shows (upTo, and the sheet's shown): the links, the cards they
// touch, and the last of them
interface GraphShown {
  edges: GraphEdge[];
  ids: Set<string>;
  last: GraphEdge | null;
}
// a point on the sheet's drawing, in its css pixels
interface GraphPoint {
  x: number;
  y: number;
}
// the graph view's zoom and place (the sheet's tf)
interface GraphTransform {
  k: number;
  x: number;
  y: number;
}
// the span of time the timeline shows (the sheet's tv)
interface GraphSpan {
  t0: number;
  t1: number;
}
// a box on the drawing (litBoxes, drawLabels' places): its left, right, top and bottom
interface GraphBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
// the reading as the sheet holds it (the sheet's m): the model's, its cards moved by the
// simulation, which writes their places on them
interface GraphSheetModel extends GraphModel {
  nodes: GraphSimNode[];
  byId: Map<string, GraphSimNode>;
}
// a row of choices on the sheet (pill): its box, its way to show a value as the one on,
// and to turn one of its values off, with why
interface GraphPill {
  box: HTMLElement;
  set(value: string | number): void;
  disable(value: string | number, off: boolean, why?: string): void;
}
// the sheet's parts (build): the veil and the page on it, the head with its choices,
// the find box and the count, the body with the canvas, the legend, the zoom buttons,
// the hover card and the note, the foot with the play button, the slider and the time,
// and the canvas's pen
interface GraphSheetParts {
  veil: HTMLElement;
  page: HTMLElement;
  head: HTMLElement;
  view: GraphPill;
  scope: GraphPill;
  depth: GraphPill;
  depthWrap: HTMLElement;
  colour: GraphPill;
  find: HTMLInputElement;
  count: HTMLElement;
  body: HTMLElement;
  canvas: HTMLCanvasElement;
  legend: HTMLElement;
  zoom: HTMLElement;
  tip: HTMLElement;
  note: HTMLElement;
  play: HTMLButtonElement;
  slider: HTMLInputElement;
  at: HTMLElement;
  ctx: CanvasRenderingContext2D;
}
// what is under a point on the timeline (timelineAt): a link, or a card's row
interface GraphHit {
  arc?: GraphEdge;
  id?: string;
}
// a press on the drawing (onDown): on the graph a card it drags, or the paper, which
// pans the view; on the timeline what was under it, and it pans. where it went down,
// where the view stood (the graph's zoom and place, or the timeline's span and scroll),
// and whether it has moved
interface GraphPress {
  node?: GraphSimNode;
  hit?: GraphHit | null;
  pan?: boolean;
  p: GraphPoint;
  from?: Partial<GraphTransform> & { tv?: GraphSpan; scroll?: number };
  moved: boolean;
}
// the sheet as it stands (graph.js's S): made yet and open, how it was opened, its parts,
// the reading and what went wrong reading it; the reader's choices (the view, the cards,
// the depth, the colours, the find box's words and the groups hidden); the card at the
// local graph's centre, the cards and links in scope, the replay's step and what it
// shows, and the cards the find box matches; the replay's timer and the last card come
// in; the card and the link under the pointer, the cards lit and how far their fade has
// gone, a press and the frame asked for; the simulation, the view's zoom and place,
// whether the reader has moved it, each card's last place and each title's width; the
// timeline, its span and its scroll; the focus to go back to, and whether motion is cut
interface GraphSheet {
  built: boolean;
  open: boolean;
  opts: LinkGraphOptions;
  ui: GraphSheetParts | null;
  m: GraphSheetModel | null;
  error: string;
  view: "graph" | "timeline";
  scope: "global" | "local";
  depth: number;
  colour: "lane" | "section";
  find: string;
  hidden: Set<string>;
  focus: { id: string; title?: string } | null;
  ids: Set<string> | null;
  edges: GraphEdge[];
  step: number;
  shown: GraphShown | null;
  hits: Set<string> | null;
  play: number;
  pulse: { step: number; at: number };
  hover: string | null;
  hoverArc: GraphEdge | null;
  lit: Set<string> | null;
  mix: number;
  press: GraphPress | null;
  frame: number;
  sim: import("d3-force").Simulation<GraphLaidNode, GraphSimLink> | null;
  tf: GraphTransform;
  moved: boolean;
  pos: Map<string, GraphPoint>;
  labelW: Map<string, number>;
  tl: GraphTimeline | null;
  tv: GraphSpan | null;
  scroll: number;
  back: Element | null;
  reduce: boolean;
}
// what the sheet is showing, for the checks on the page (peek): its choices, the replay's
// step and steps, the cards in scope and shown, the local graph's centre, the view's zoom
// and place, and where a card's dot and a card's row are drawn
interface GraphPeek {
  view: string;
  scope: string;
  depth: number;
  colour: string;
  step: number;
  steps: number;
  cards: number;
  shown: number;
  focus: string | null;
  tf: GraphTransform;
  at(id: string): GraphPoint | null;
  row(id: string): GraphPoint | null;
}
interface LinkGraphApi {
  logic: LinkGraphLogic;
  open(opts?: LinkGraphOptions): Promise<void>;
  close(how?: string): void;
  isOpen(): boolean;
  // for the checks on the page: what the sheet is showing
  peek(): GraphPeek | null;
}

// ---- home-widgets.js (TokenWidgets) ---------------------------------------------------

// a chart view's place: at its latest end, or scrolled back to left
interface ChartSpot {
  end: boolean;
  left: number;
}
// the size a chart is drawn at (geometry)
interface ChartGeometry {
  height: number;
  width: number;
  left: number;
  step: number;
  gap: number;
  cell: number;
  rows: number;
  top: number;
  radius: number;
  weeks: number;
}
// the colour scale of a year's days (scale)
interface TokenScale {
  cuts: number[];
  level(v: number): number;
  colour(v: number): string;
}
// one square of the heatmap
interface HeatCell {
  i: number;
  date: string;
  total: number;
  col: number;
  row: number;
  level: number;
  fill: string;
  x: number;
  y: number;
}
interface HeatmapModel {
  cells: HeatCell[];
  months: { col: number; label: string }[];
  weeks: number;
  cuts: number[];
  geo: ChartGeometry;
  total: number;
}
// a median and its one sigma range
interface TokenSpread {
  lo: number;
  mid: number;
  hi: number;
}
// a week's bin of a line picture (spreadOf)
interface TokenBin extends TokenSpread {
  a: number;
  b: number;
  u0: number;
  u1: number;
  at: number;
}
// the days a line shows (seriesOf), with the spread a picture adds (spreadOf)
interface TokenSeries {
  shown: TokenDay[];
  vals: number[];
  avg: number[];
  since: string[];
  span: number[];
  gap: boolean[];
  runs: [number, number][];
  months: { i: number; label: string }[];
  n: number;
  install: number;
  total: number;
  first: string | null;
  last: string | null;
  band?: TokenSpread[];
  bins?: TokenBin[];
  blocks?: number[];
}
// a series with the spread a picture adds (spreadOf), which sets all three: the band, the
// bins and the blocks
type SpreadSeries = TokenSeries & Required<Pick<TokenSeries, "band" | "bins" | "blocks">>;
// the count axis (niceAxis)
interface TokenAxis {
  top: number;
  step: number;
  ticks: number[];
}
// the marks of the line on the screen at a calm (screenMarks)
interface ScreenMarks {
  alpha: number;
  width: number;
  line: number;
}
// one day of the line on the screen
interface LinePoint {
  i: number;
  date: string;
  total: number;
  avg: number;
  from: string;
  span: number;
  gap: boolean;
  x: number;
  y: number;
  ya: number;
}
interface LineModel {
  points: LinePoint[];
  runs: [number, number][];
  months: { x: number; label: string }[];
  top: number;
  ticks: number[];
  yAt(v: number): number;
  geo: ChartGeometry;
  width: number;
  height: number;
  box: { left: number; right: number; top: number; bottom: number; w: number; h: number };
  step: number;
  calm: number;
  marks: ScreenMarks;
}
// the inks and faces a picture is painted in
interface PictureLook {
  ink: string;
  sub: string;
  line: string;
  paper: string;
  sans: string;
  mono: string;
  inter: string;
}
// the token panel on the home page (panel)
interface TokenPanel {
  root: HTMLElement;
  show(view: string): void;
  refresh(): Promise<void>;
  tick(): void;
  destroy(): void;
  download(): Promise<void>;
  view(): string;
  overlay(): ShotOverlay | null;
}
// what a page, or a test, hands the token panel (panel): the store the chart's choice
// is kept in and the one its last reading is cached in, the clock, the reading and the
// timers, and for its picture: how a picture is shared, the profile's first name,
// whether this phone shares through its share sheet, and the dice
interface TokenPanelOptions {
  store?: Storage | BoardSettingsStore | null;
  cacheStore?: Storage | null;
  now?: () => number;
  load?: () => Promise<TokensDaily>;
  later?: (fn: (value?: unknown) => void, ms: number) => number;
  cancel?: (id: number) => void;
  sharePicture?: (blob: Blob, name: string) => string | Promise<string>;
  profile?: () => Promise<string | null> | null;
  share?: boolean;
  random?: () => number;
}
// one chart's layer on the panel: the model it last drew, which its pin and tip read,
// whether its listeners are on, the drag of its lane the mouse has hold of, and the
// way to let go of what it listens to
interface ChartLayer extends HTMLElement {
  tkModel?: { kind: "heatmap"; model: HeatmapModel } | { kind: "line"; model: LineModel } | null;
  tkWired?: boolean;
  tkDrag?: ChartDrag | null;
  tkDispose?: () => void;
}
// the mouse's hold of a chart's lane (grab, drag): the pointer, where it took hold and
// where the lane stood, the lane, whether it has moved, and the scale it is drawn at
interface ChartDrag {
  id: number;
  x: number;
  left: number;
  box: HTMLElement;
  moved: boolean;
  k: number;
}
// a picture asked of the token charts (picture): the document it is drawn in, its kind
// and which of its looks, the days, the install day, its inks, and its calm
interface PictureAsk {
  doc: Document;
  kind: string;
  pick?: number;
  days: TokenDay[];
  installed?: string | null;
  look?: PictureLook;
  calm?: number;
}
// how a picture made on the panel went: its outcome, and the file when there is one
interface PictureMade {
  outcome: string;
  blob?: Blob;
  name?: string;
}
// what a page, or a test, hands the limits box (limits): its store, the clock, the
// reading and the timers
interface LimitsOptions {
  store?: Storage | null;
  now?: () => number;
  load?: () => Promise<LimitsAnswer>;
  later?: (fn: () => void, ms: number) => number;
  cancel?: (id: number) => void;
}
// the limits box on the home page (limits)
interface LimitsBox {
  root: HTMLElement;
  refresh(follow?: number): Promise<void>;
  tick(): void;
  pause(): void;
  destroy(): void;
}
// the board's 7-day average over the days from a first day (averageOf): for each day its
// average, the first day and the number of days it was taken over, and whether the day is
// in a gap
interface TokenAverage {
  avg: number[];
  since: string[];
  span: number[];
  gap: boolean[];
}
// the marks that say an answer failed (successful): an error, or ok or success false
interface ReadingMarks {
  error?: unknown;
  ok?: unknown;
  success?: unknown;
}
// the pictures' daily marks at a calm (pictureMarks): Editorial's columns, their
// strength, width and 7-day line, and Lab's dots, their radius, strength and line
interface PictureMarks {
  col: number;
  colWidth: number;
  colLine: number;
  dot: number;
  dotAlpha: number;
  dotLine: number;
}
// the squid as a picture paints it (loadLogo): its image, and its ink's box as
// fractions of the file (inkBox)
interface PictureLogo {
  image: CanvasImageSource;
  ink: { x0: number; y0: number; x1: number; y1: number };
}
// a little key in a run of words on a picture (run): its width, and how it is drawn
// at a place on the baseline
interface PictureKey {
  w: number;
  draw: (x: number, y: number) => void;
}
// where a line picture's days and counts stand (the looks' draw): a day's place across
// and a count's height
interface PictureFrame {
  xAt: (i: number) => number;
  yAt: (v: number) => number;
}
// Editorial's frame: the floor too, and a day's step
interface EditorialFrame extends PictureFrame {
  base: number;
  step: number;
}
// Poster's frame: the chart's top and its floor too
interface PosterFrame extends PictureFrame {
  top: number;
  base: number;
}
// a mark's box on a Poster line (posterMarks): its edges
interface NoteBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
// what posterMarks places the Poster line's marks in: the series and what it shows,
// the plot's edges, the tag's width, and the widest line of each note's words
interface PosterMarksInput {
  S: SpreadSeries;
  c: string;
  x0: number;
  x1: number;
  top: number;
  base: number;
  tagW: number;
  nw: number;
  qw: number;
}
// the install day's tag: its line's place across, its pill's box and its line's box
interface PosterTag extends NoteBox {
  x: number;
  line: NoteBox;
}
// a day the quiet start's stem may take: the day, its place across, where its words
// start, and whether they would stand across the tag's line
interface QuietTry {
  d: number;
  ax: number;
  tx: number;
  clash: boolean;
}
// the quiet start's note: its day, its dot's height (none in the weekly dots, where
// the stem stops over the week's own dot), its stem and its words
interface PosterQuiet extends QuietTry {
  ay: number | null;
  stem: NoteBox;
  words: NoteBox;
}
// a place the high point's note may stand: left or right, its height, and whether it
// stands across the tag's line from its ring
interface PosterSpot {
  side: number;
  ny: number;
  apart: boolean;
}
// that place worked out: the note's box, its leader, whether it meets no mark and is
// inside the plot, whether it is clear of the data too, and where its words start
interface PosterSpotMade extends PosterSpot {
  box: NoteBox;
  leader: NoteBox[];
  valid: boolean;
  clear: boolean;
  align: CanvasTextAlign;
  nx: number;
}
// the place chosen, with its ring's place
interface PosterNote extends PosterSpotMade {
  hx?: number;
  hy?: number;
}
// where the Poster line's marks stand (posterMarks)
interface PosterMarks {
  axis: TokenAxis;
  g: PosterFrame;
  tag: PosterTag | null;
  quiet: PosterQuiet | null;
  note: PosterNote | null;
  hx: number;
  words: string[];
}
// a look of the pictures (looks): its line picture of a series and what it shows, and
// its heatmap of the days
interface PictureLookPainter {
  line(S: SpreadSeries, shows: string): void;
  heat(days: TokenDay[]): void;
}
// the Editorial look: its keys and the key row under the title, its marks, and its head
interface EditorialLook extends PictureLookPainter {
  keys: {
    col: () => PictureKey;
    line: (width: number) => PictureKey;
    band: () => PictureKey;
    gap: () => PictureKey;
  };
  keyRow(c: string): (string | PictureKey)[];
  draw(S: SpreadSeries, c: string, g: EditorialFrame): void;
  head(L: number, R: number): void;
}
// the Lab look: its marks, the highest thing drawn at each place across, its legend's
// rows (a key's drawing and its words), and its head
interface LabLook extends PictureLookPainter {
  draw(S: SpreadSeries, c: string, g: PictureFrame): void;
  highs(S: SpreadSeries, c: string, g: { xAt: (i: number) => number }): number[][];
  legend(c: string): [(x: number, y: number) => void, string][];
  head(L: number, R: number): void;
}
// the Poster look: its shading by height, its marks, its keys, and its head over the
// year's total
interface PosterLook extends PictureLookPainter {
  shade(top: number, base: number, alpha?: number): CanvasGradient;
  draw(S: SpreadSeries, c: string, g: PosterFrame): void;
  keys(c: string): (string | PictureKey)[];
  head(tot: number, L: number, R: number): void;
}
// a picture made in the overlay (overlay's made): its file, its address, and once it
// is saved, its file's name
interface ShotEntry {
  blob: Blob;
  url: string;
  name: string | null | undefined;
}
// an animation on the document's timeline, as Element.animate makes one: its times are
// milliseconds, where the dom types them as any of css's numbers (the overlay's grow)
interface MsAnimation extends Animation {
  currentTime: number | null;
}
// a picture in the overlay's frame, with the fade it is running (place, veiled)
interface ShotPicture extends HTMLImageElement {
  tkFade?: Animation | null;
}
// what the overlay is shown with (overlay): the picture just made and its file's name,
// its chart, whether the file is saved, and how another look is made, how one is saved
// as a new file and how one is shared, its timers, and the dice's luck
interface ShotOptions {
  blob: Blob;
  name: string | null | undefined;
  kind: string;
  saved: boolean;
  make: (kind: string, pick: number) => Promise<Blob>;
  keep: (blob: Blob) => Promise<{ outcome: string; name?: string }>;
  share: (blob: Blob, name?: string | null) => string | Promise<string>;
  later: (fn: (value?: unknown) => void, ms: number) => number;
  cancel: (id: number) => void;
  random?: () => number;
}
// the overlay on the page (overlay): its veil and box, its putting away and whether it
// is up, its title, chart buttons, dice, download and share buttons and its note, its
// frame and the dice's cover, and for the checks the picture on show, which chart and
// look it is, and its file
interface ShotOverlay {
  root: HTMLElement;
  box: HTMLElement;
  close(): void;
  isOpen(): boolean;
  title: HTMLElement;
  kinds: Record<string, HTMLButtonElement>;
  dice: HTMLButtonElement;
  keep: HTMLButtonElement;
  share: HTMLButtonElement;
  note: HTMLElement;
  frame: HTMLElement;
  cover: HTMLElement;
  image(): HTMLImageElement;
  at(): { kind: string; pick: number };
  picture(): ShotEntry | undefined;
}
interface TokenWidgetsApi {
  PALETTE: string[];
  LINE: string;
  AVG_LINE: string;
  YEAR: number;
  WEEKS: number;
  FETCH_DAYS: number;
  VIEW_H: number;
  MIN_STEP: number;
  compact(n: number): string;
  longDay(date: string): string;
  scale(values: number[]): TokenScale;
  rolling(values: number[], n?: number): number[];
  niceAxis(max: number): TokenAxis;
  geometry(h: unknown, weeks?: number): ChartGeometry;
  yearWeeks(days: TokenDay[]): number;
  totalLine(total: number, when?: string): string;
  yearStart(days: TokenDay[]): number;
  fetchDays(now: number): number;
  useStart(days: TokenDay[]): number;
  pictureStart(days: TokenDay[]): number;
  MIN_SILENCE: number;
  MIN_SHOWN: number;
  GAP_DAYS: number;
  MARK_AFTER: number;
  averageOf(days: TokenDay[], from?: number): TokenAverage;
  seriesOf(days: TokenDay[], from?: number, installed?: string | null): TokenSeries;
  spreadOf(S: TokenSeries): SpreadSeries;
  fullness(vals: number[]): { used: number; even: number };
  calmOf(vals: number[]): number;
  posterMarks(o: PosterMarksInput): PosterMarks;
  FULL_DAYS: number[];
  FULL_EVEN: number[];
  screenMarks(calm: number): ScreenMarks;
  pictureMarks(calm: number): PictureMarks;
  SHAPES: Record<string, number[]>;
  SHAPE_OF: Record<string, string>;
  PIC_SCALE: number;
  DICE: Record<string, string[][]>;
  LOOK_NAMES: Record<string, string>;
  SHOW_NAMES: Record<string, string>;
  LOOK: PictureLook;
  lookOf(node: Element): PictureLook;
  paintLook(ctx: CanvasRenderingContext2D, kind: string, pick: number, days: TokenDay[], installed?: string | null,
            face?: PictureLook, logo?: PictureLogo | null, calm?: number): void;
  pictureCanvas(doc: Document, kind: string, pick: number, days: TokenDay[], installed?: string | null,
                look?: PictureLook, logo?: PictureLogo | null, calm?: number): HTMLCanvasElement;
  pictureName(now: number, name?: string | null, n?: number): string;
  pictureCount(store: Storage | null | undefined): { next(now: number): number; take(now: number): number };
  PICTURES_KEY: string;
  picture(o: PictureAsk): Promise<Blob>;
  overlay(doc: Document, o: ShotOptions): ShotOverlay;
  nextLook(bags: Record<string, number[]>, kind: string, now: number, random?: () => number): number;
  sharePicture(win: Window | null, blob: Blob, name: string): Promise<string>;
  ROLL_MS: number;
  SHOT_TITLES: Record<string, string>;
  SHOT_NOTE_MS: number;
  SHOT_GLIDE_MS: number;
  SHOT_GLIDE_EASE: string;
  SHOT_STILL_MS: number;
  SHOT_COVER_MS: number;
  SHOT_COVER_EASE: string;
  heatmapModel(days: TokenDay[], h: unknown): HeatmapModel;
  heatmapSvg(model: HeatmapModel): string;
  heatPin(model: HeatmapModel): string;
  heatTip(cell: HeatCell): string;
  drawHeatmap(el: HTMLElement, days: TokenDay[], spot?: ChartSpot | null): HeatmapModel;
  lineModel(days: TokenDay[], h: unknown): LineModel;
  lineSvg(model: LineModel): string;
  linePin(model: LineModel): string;
  lineTip(p: LinePoint, marks?: ScreenMarks): string;
  drawLine(el: HTMLElement, days: TokenDay[], spot?: ChartSpot | null): LineModel;
  viewHtml(chart: string, pin: string, pinWidth: number): string;
  seat(el: HTMLElement, spot?: ChartSpot | null): void;
  panel(root: HTMLElement, opts?: TokenPanelOptions): TokenPanel;
  limitRows(answer: LimitsAnswer | null | undefined, now?: number | null): { label: string; used: number }[];
  ago(seconds: number): string;
  limits(root: HTMLElement, opts?: LimitsOptions): LimitsBox;
  LIMIT_FILL: string;
  LIMIT_TRACK: string;
  LIMIT_LINE: string;
  LIMITS_KEY: string;
  TOKENS_KEY: string;
}

// ---- card-report.js (the reporter, on window) ---------------------------------------

// what the watchdog and the error listener know now (reportPulse)
interface ReportPulse {
  late: number;
  lateMax: number;
  error: ReportError | null;
}
// a page's report of a problem it caught: what kind, the error it caught (anything
// thrown, read for its message and its stack), and anything more
type ReportProblem = (kind: string, error: Partial<Error> | null | undefined, extra?: Record<string, unknown>) => void;
