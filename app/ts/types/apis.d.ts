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
interface CardMarkdownApi {
  render(source: unknown): string;
  renderInline(source: unknown, depth?: number): string;
  escapeHTML(value: unknown): string;
  escapeAttribute(value: unknown): string;
  safeLinkTarget(raw: unknown): string | null;
  safeImageTarget(raw: unknown): string | null;
  copyCodeBlock(button: Element): Promise<void>;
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
  parse(text: unknown): { name: string; key: string };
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
// reads, whether a card is moving, whether its last reading did not get through, what
// it does as the line comes up and goes down, its reading at load, and for a page
// inside another, the relay it hears that page's line through
interface BoardLinePage {
  held?: () => number | null;
  read: () => unknown;
  moving?: () => boolean;
  failed?: () => boolean;
  up?: () => void;
  down?: () => void;
  first?: unknown;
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
// the one line itself, in the worker or in a page with no worker (hub)
interface BoardLineHub {
  start(): void;
  stop(): void;
  now(): BoardLineMessage;
}
interface BoardLineApi {
  connect(page: BoardLinePage): BoardLineClient;
  worker(scope: EventTarget): void;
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
// what the box's content asks for: its own size, and a head above it
interface MagicWant {
  width?: number;
  height?: number;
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
  WIDGET: string;
  pageDoc(html: unknown, word?: string, sized?: boolean, tall?: boolean, widget?: boolean): string;
  holderDoc(page: unknown): string;
  SITE_SANDBOX: string;
}

// ---- mac-phone-view.js (MacPhoneView) -------------------------------------------------

// one card's draft as the Mac's narrow view hands it between the two pages
interface PhoneViewDraft {
  value?: string;
  start?: number | null;
  end?: number | null;
  dir?: string | null;
  raw?: string;
  focus?: boolean;
  replyTop?: number;
  top?: number;
}
// a card's parts as the narrow view reads its draft from them and writes one back
// (readDrafts, writeDraft): the typing row, the answer and its words, the field the
// editor wears, and the row's own redraw
interface PhoneViewParts {
  ta?: HTMLTextAreaElement;
  reply?: HTMLElement;
  field?: { focused(): boolean };
  replyview?: HTMLElement;
  tick?: () => void;
}
// what a page hands the other at a hand-over (its adapter's capture): the project, the
// card on show and whether it is being browsed, whether the home page is up, the
// reading's revision, the list's view, each project's last card, and the drafts
interface PhoneViewState {
  owner: string;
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
  lost(source: Window): void;
  // the board's live line for the phone page inside the narrow view: a client that hears
  // the board page's own line (BoardLine's relay), or null for a page that is not the one
  // the view holds, or a board with no line
  listen(source: Window, page: BoardLinePage): BoardLineClient | null;
}
interface MacPhoneViewApi {
  portrait(width: number, height: number, leftRight: number, wasPortrait?: boolean): boolean;
  readDrafts(els: Record<string, object>, shelf?: Record<string, PhoneViewDraft>): Record<string, PhoneViewDraft>;
  writeDraft(el: object | null | undefined, saved: PhoneViewDraft): void;
  createHost(options: object): PhoneViewHost;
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
  enterTrace?: (...what: unknown[]) => void;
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
  preload(): Promise<boolean>;
  freshState(C: Cm6, field: object, text: string, at?: number | { anchor?: number; head?: number } | null):
    import("@codemirror/state").EditorState;
}

// ---- folder-picker.js (FolderPicker) --------------------------------------------------

// a folder the picker answers with
interface ChosenFolder {
  machine: string;
  path: string;
  name: string;
  short: string;
}
// how a page opens the picker: the panel or the phone's drop, what it does with a
// choice, the drop's capsule and the buttons at the ends of its row, and where the
// focus goes when what had it is gone
interface FolderPickerOptions {
  kind?: "panel" | "drop";
  choose?: (folder: ChosenFolder) => unknown;
  anchor?: Element | null;
  span?: (Element | null)[];
  back?: HTMLElement | null;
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
  json: (Partial<PickerListing> & { machines?: PickerMachine[]; error?: string }) | null;
}
// a new folder being named (newFolder)
interface PickerNaming {
  name: string;
  at: string;
  value: string;
  sending: boolean;
  focused: boolean;
}
// how the picker opens a folder (go): keepFwd keeps the forward list, typed is the
// words a typed path came from, from what a relative path is taken from, place the
// sidebar row, base the first column, up the first column this many folders above,
// hotPath the row to reach
interface PickerGo {
  keepFwd?: boolean;
  typed?: string;
  from?: string | null;
  place?: string;
  base?: string;
  up?: number;
  hotPath?: string;
}
// what a picker is made with for tests: its way to ask the board, its store, its clock
interface PickerDeps {
  ask?: (url: string, init?: RequestInit) => Promise<PickerAnswer>;
  store?: Storage | BoardSettingsStore | null;
  now?: () => number;
}
interface FolderPickerApi {
  open(opts?: FolderPickerOptions): Promise<ChosenFolder | null>;
  key(e: KeyboardEvent): void;
  isOpen(): boolean;
  close(): void;
  Picker: new (opts?: FolderPickerOptions) => object;
  when(sec: number, now?: number): string;
  whenShort(sec: number, now?: number): string;
  itemsText(row: object): string;
  readView(store: Storage | BoardSettingsStore | null | undefined): string;
  writeView(store: Storage | BoardSettingsStore | null | undefined, view: string): void;
  VIEW_KEY: string;
}

// ---- graph.js (LinkGraph) -------------------------------------------------------------

// a card as the link graph holds it (model)
interface GraphNode {
  id: string;
  title: string;
  owner: string;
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
// a link as the simulation reads it: made from one card's id to another's, which the
// simulation replaces with the cards themselves as it starts (forceLink's
// initialize), before its accessors read them
type GraphSimLink = import("d3-force").SimulationLinkDatum<GraphSimNode> & { source: GraphSimNode; target: GraphSimNode };
// a link as the link graph holds it (model)
interface GraphEdge {
  from: string;
  to: string;
  ts: number | null;
  agent: string;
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
// the timeline of a set of cards (timeline)
interface GraphTimeline {
  rows: GraphNode[];
  index: Map<string, number>;
  arcs: { edge: GraphEdge; a: number; b: number }[];
  t0: number;
  t1: number;
}
interface LinkGraphLogic {
  model(answer: AllLinksAnswer | null, lanes: { id: string; name?: string }[] | null | undefined): GraphModel;
  neighbours(m: GraphModel, id: string, depth: number): Set<string>;
  within(m: GraphModel, ids: Set<string> | null): GraphEdge[];
  upTo(edges: GraphEdge[], step: number): { edges: GraphEdge[]; ids: Set<string>; last: GraphEdge | null };
  colourOf(node: GraphNode, by: string, m: GraphModel): string;
  radius(degree: number): number;
  timeline(m: GraphModel, ids: Set<string> | null): GraphTimeline;
  ticks(t0: number, t1: number, px: number, gap?: number):
    { step: number; unit: string; ticks: { t: number; label: string; major: boolean }[] };
  matches(node: GraphNode, text: unknown, laneName?: string): boolean;
  when(ts: unknown, now?: unknown): string;
  day(ts: unknown, now?: unknown): string;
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
interface LinkGraphApi {
  logic: LinkGraphLogic;
  open(opts?: LinkGraphOptions): Promise<void>;
  close(how?: string): void;
  isOpen(): boolean;
  // for the checks on the page: what the sheet is showing
  peek(): object | null;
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
  refresh(): unknown;
  tick(): void;
  destroy(): void;
  download(): unknown;
  view(): string;
  overlay(): unknown;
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
  sharePicture?: (blob: Blob, name: string) => unknown;
  profile?: () => Promise<string | null> | null;
  share?: boolean;
  random?: () => number;
}
// one chart's layer on the panel: the model it last drew, which its pin and tip read,
// and the way to let go of what it listens to
interface ChartLayer extends HTMLElement {
  tkModel?: { kind: string; model: HeatmapModel | LineModel } | null;
  tkDispose?: () => void;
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
  refresh(follow?: number): unknown;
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
interface TokenWidgetsApi {
  PALETTE: string[];
  LINE: string;
  AVG_LINE: string;
  YEAR: number;
  WEEKS: number;
  FETCH_DAYS: number;
  VIEW_H: number;
  MIN_STEP: number;
  compact(n: unknown): string;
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
  spreadOf(S: TokenSeries): TokenSeries;
  fullness(vals: number[]): { used: number; even: number };
  calmOf(vals: number[]): number;
  FULL_DAYS: number[];
  FULL_EVEN: number[];
  screenMarks(calm: number): ScreenMarks;
  pictureMarks(calm: number): object;
  SHAPES: Record<string, number[]>;
  SHAPE_OF: Record<string, string>;
  PIC_SCALE: number;
  DICE: Record<string, string[][]>;
  LOOK_NAMES: Record<string, string>;
  SHOW_NAMES: Record<string, string>;
  LOOK: PictureLook;
  lookOf(node: Element): PictureLook;
  paintLook(ctx: CanvasRenderingContext2D, kind: string, pick: number, days: TokenDay[], installed?: string | null,
            face?: PictureLook, logo?: CanvasImageSource | null, calm?: number): void;
  pictureCanvas(doc: Document, kind: string, pick: number, days: TokenDay[], installed?: string | null,
                look?: PictureLook, logo?: CanvasImageSource | null, calm?: number): HTMLCanvasElement;
  pictureName(now: number, name?: string | null, n?: number): string;
  pictureCount(store: Storage | null | undefined): { next(now: number): number; take(now: number): number };
  PICTURES_KEY: string;
  picture(o: PictureAsk): Promise<Blob>;
  overlay(doc: Document, o: object): object;
  nextLook(bags: Record<string, number[]>, kind: string, now: number, random?: () => number): number;
  sharePicture(win: Window, blob: Blob, name: string): Promise<string>;
  ROLL_MS: number;
  SHOT_TITLES: Record<string, string>;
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
  limitRows(answer: unknown, now?: number | null): { label: string; used: number }[];
  ago(seconds: number): string;
  limits(root: HTMLElement, opts?: LimitsOptions): LimitsBox;
  LIMIT_FILL: string;
  LIMIT_TRACK: string;
  LIMITS_KEY: string;
  TOKENS_KEY: string;
}

// ---- card-report.js (the reporter, on window) ---------------------------------------

// what the watchdog and the error listener know now (reportPulse)
interface ReportPulse {
  late: number;
  lateMax: number;
  error: unknown;
}
// a page's report of a problem it caught: what kind, the error it caught (anything
// thrown, read for its message and its stack), and anything more
type ReportProblem = (kind: string, error: Partial<Error> | null | undefined, extra?: Record<string, unknown>) => void;
