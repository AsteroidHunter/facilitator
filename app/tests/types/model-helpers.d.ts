// the tests' model helpers as their callers see them: the typing walk's reference and
// matrix (compose-walk-model.cts, compose-walk-matrix.cts), the small key dispatch
// (page-event-model.cts), the limits box's height (limits-box-model.cts), the phone
// page's rest (phone-rest-geometry.cts), a send's flight read back
// (sent-flight-drawn.cts) and the old progress notes (saved-notes.cts).
// global, types only

// ---- compose-walk-model.cts: the document ------------------------------------------

// a caret or a selection: where it started and where it stands now
interface ComposeWalkSelection {
  anchor: number;
  head: number;
}
// the row's words and its selection (st): what an edit starts from and leaves
interface ComposeWalkState extends ComposeWalkSelection {
  doc: string;
}
// a stretch of the document, from one position to another: a selection's span, a
// visual row (rows) or a container's marker
interface ComposeWalkRange {
  from: number;
  to: number;
}
// a change written into the document: what it replaces and what it puts there
// (withFixes, renumber, tab)
interface ComposeWalkChange extends ComposeWalkRange {
  insert: string;
}
// where the visual row a position stands on starts and ends (the walk's layout.rows,
// lineBoundary); a line that does not wrap is its own one row
type ComposeWalkRows = (pos: number) => ComposeWalkRange;
// one line of the document (splitLines): its index, where it starts and ends, its words
interface ComposeWalkLine extends ComposeWalkRange {
  n: number;
  text: string;
}

// ---- compose-walk-model.cts: what each line is (structure) -------------------------

// what a line is, as structure() reads it
type ComposeWalkLineKind = "plain" | "code" | "fence" | "blank" | "rule" | "item" | "cont" | "heading";
// a list item, from the line its marker is written on: the marker's and the words'
// columns, the quote in front of it, its kind (a number with its closer, or a bullet),
// the space after the marker, the items nested in it and the one it is nested in, and
// the item before it in its list (prev, null for a list's first)
interface ComposeWalkItem {
  line: number;
  markCol: number;
  contentCol: number;
  quoteLen: number;
  ordered: boolean;
  number: number | null;
  closer: string | null;
  bullet: string | null;
  gap: string;
  children: ComposeWalkItem[];
  parent: ComposeWalkItem | null;
  first: boolean;
  prev: ComposeWalkItem | null;
}
// the list items open at one quote depth, innermost last, with the last item written
// at the list's root (structure's stacks)
interface ComposeWalkItemStack extends Array<ComposeWalkItem> {
  lastRoot: ComposeWalkItem | null;
}
// a container a line stands in, as the editor's markdown commands read it (a line's
// contexts): a quote's angle or a list item's marker, where it starts and ends in its
// own line and the space it ends with; own when its marker is written on this line, and
// for a quote whether it is drawn away (live)
interface ComposeWalkContainer extends ComposeWalkRange {
  quote?: boolean;
  item?: ComposeWalkItem;
  own: boolean;
  space: string;
  live?: boolean;
}
// a quote's angle at a line's head or inside an item (a line's quotes and inners)
interface ComposeWalkQuote extends ComposeWalkContainer {
  quote: boolean;
}
// a list item's marker written on its line (a line's items), with where the marker and
// its space end in the document
interface ComposeWalkOwnItem extends ComposeWalkContainer {
  item: ComposeWalkItem;
  markerFrom: number;
  markerTo: number;
  gapTo: number;
}
// a line inside a list that is not an item of its own (cont): the item it belongs to,
// whether it is a lazy line, written short of the item's words, and its indent
interface ComposeWalkCont {
  project: ComposeWalkItem;
  lazy: boolean;
  indent: number;
}
// a heading's level and the hashes and space drawn away in front of its words
interface ComposeWalkHeading extends ComposeWalkRange {
  level: number;
}
// each line as Obsidian's live preview reads it (structure): its kind, its quote depth,
// how far its angles are drawn away (live) and carried (carry), its own quotes, items
// and inner quotes, its heading, the items carried from above, where its own words
// start (inline, null where nothing inline is drawn), whether it is code, and the
// containers the editor's commands see, outermost first
interface ComposeWalkLineRecord extends ComposeWalkLine {
  kind: ComposeWalkLineKind;
  depth: number;
  live: number;
  carry?: number;
  quotes: ComposeWalkQuote[];
  items: ComposeWalkOwnItem[];
  inners: ComposeWalkQuote[];
  heading: ComposeWalkHeading | null;
  carried: ComposeWalkItem[];
  cont?: ComposeWalkCont;
  inline: number | null;
  code: boolean;
  block?: ComposeWalkBlock;
  fenceAt?: number;
  contexts: ComposeWalkContainer[];
}
// where a line of a fenced block of code stands in it (block): whether it is the first
// line, with the opening fence, and whether it is the last
interface ComposeWalkBlock {
  first: boolean;
  last: boolean;
}

// ---- compose-walk-model.cts: what is drawn on each line ------------------------------

// an inline span's style: e(mphasis), s(trong), (strike)x, c(ode) or l(ink)
type ComposeWalkSpanStyle = "e" | "s" | "x" | "c" | "l";
// an inline span of one line's words (inlineSpans), in the line's own positions: its
// style, where it starts and ends, the markup it hides and where its words stand
interface ComposeWalkSpan extends ComposeWalkRange {
  style: ComposeWalkSpanStyle;
  marks: [number, number][];
  text: [number, number];
}
// what one line shows (drawn): the characters on show, each run of them in one style,
// and whether the line carries the quote bar, hangs on an item, paints a bullet round,
// its heading level (0 for none), and whether it is a line of a fenced block of code
interface ComposeWalkDrawnLine {
  shown: string;
  runs: [string, string][];
  quote: boolean;
  item: boolean;
  bullet: boolean;
  heading: number;
  code: boolean;
}

// ---- compose-walk-model.cts: the vendored editor, read for its markdown parser ------

// the vendored editor bundle (cm-markdown.js's CM6), as loadEditor reads it in node
// for its markdown language's parser alone
interface ComposeWalkEditor {
  markdownLanguage: { parser: ComposeWalkParser };
}
// the markdown parser (@lezer/markdown's MarkdownParser), as the model parses a line
// or a document with it and configures it with one more block rule (docParser)
interface ComposeWalkParser {
  parse(text: string): ComposeWalkTree;
  configure(spec: { parseBlock: ComposeWalkBlockParser[] }): ComposeWalkParser;
}
// a block rule added to the parser (@lezer/markdown's BlockParser): a list marker ends a
// leaf block of text above it (ListBreak)
interface ComposeWalkBlockParser {
  name: string;
  endLeaf(cx: unknown, line: { text: string; pos: number }): boolean;
}
// a parse (@lezer/common's Tree), as the model walks it: over a stretch, entering each
// node (false skips its children) and leaving it
interface ComposeWalkTree {
  iterate(spec: { from?: number; to?: number; enter(node: ComposeWalkNodeRef): boolean | void; leave?(node: ComposeWalkNodeRef): void }): void;
}
// a node as the walk over a parse meets it (@lezer/common's SyntaxNodeRef)
interface ComposeWalkNodeRef extends ComposeWalkRange {
  name: string;
  node: ComposeWalkSyntaxNode;
}
// a node of a parse (@lezer/common's SyntaxNode), with its parent, first child and
// next sibling
interface ComposeWalkSyntaxNode extends ComposeWalkRange {
  name: string;
  parent: ComposeWalkSyntaxNode | null;
  firstChild: ComposeWalkSyntaxNode | null;
  nextSibling: ComposeWalkSyntaxNode | null;
}

// ---- compose-walk-model.cts: edits ----------------------------------------------------

// what an edit leaves (newline, backspace, tab): the state, the rule it follows, and
// for a Tab that steps out of the box, blurred
interface ComposeWalkEdit {
  state: ComposeWalkState;
  rule: string;
  blurred?: boolean;
}
// what a paste hands the row (the matrix's PASTES): its plain text, and for rich text
// its html and the markdown the editor turns it into
interface ComposeWalkPaste {
  plain: string;
  html?: string;
  markdown?: string;
}

// ---- compose-walk-matrix.cts ---------------------------------------------------------

// one step of an edit (the matrix's edits): a typed character, a key, the row's new
// line key, or a paste
type ComposeWalkStep = ["type", string] | ["key", string] | ["nl"] | ["paste", ComposeWalkPaste];
// one edit of the matrix: its name and its steps
interface ComposeWalkMatrixEdit {
  name: string;
  steps: ComposeWalkStep[];
}
// a caret or a selection the matrix generates (positions), with the name of its place
interface ComposeWalkPosition extends ComposeWalkSelection {
  label: string;
}
// the page's own layout a step reads (the walk's layout): where each visual row starts
// and ends
interface ComposeWalkLayout {
  rows: ComposeWalkRows;
}
// what one step should leave (step): the state with the rule it follows (state null
// for a move this file has no answer for), with blurred when the key leaves the box;
// or, for an up or down move, vertical (1 down, -1 up), and for a paragraph move with
// Shift, paragraph, each with shift, which only the page's layout can place
interface ComposeWalkOutcome {
  state?: ComposeWalkState | null;
  rule?: string;
  blurred?: boolean;
  vertical?: number;
  paragraph?: number;
  shift?: boolean;
}

// ---- page-event-model.cts ------------------------------------------------------------

// a node an event goes through (dispatch): its parent, null at the root of the path,
// and the listeners put on it. page-event-model.cts's Node is one, and so is the small
// DOM's node in hotkey-pages.cts
interface PageEventModelTarget {
  parent: PageEventModelTarget | null;
  listeners: PageEventModelListener[];
}
// a listener put on a node (addEventListener): its event, its function, and whether it
// listens in the capture phase and is passive
interface PageEventModelListener {
  type: string;
  fn: (e: PageEventModelEvent) => void;
  capture: boolean;
  passive?: boolean;
}
// the event dispatch sends through capture, target and bubble: a Command+S keydown
// unless the caller's fields say otherwise (a key, a wheel with its deltas, a click),
// with the node it is at and its phase while it travels (0, 1 capture, 2 target,
// 3 bubble) and whether the listener it is in is passive; a pointer's or the fingers'
// places when the caller gives them (a wheel's clientX, a touch's touches)
interface PageEventModelEvent {
  type: string;
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  cancelable: boolean;
  bubbles: boolean;
  defaultPrevented: boolean;
  cancelBubble: boolean;
  immediate: boolean;
  target: PageEventModelTarget;
  deltaX?: number;
  deltaY?: number;
  deltaMode?: number;
  clientX?: number;
  clientY?: number;
  touches?: { clientX: number; clientY: number }[];
  changedTouches?: { clientX: number; clientY: number }[];
  currentTarget?: PageEventModelTarget | null;
  eventPhase?: number;
  passive?: boolean;
  composedPath(): PageEventModelTarget[];
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

// ---- limits-box-model.cts ------------------------------------------------------------

// a node the limits widget draws, as the box's height is read from them (boxHeight):
// its class and the nodes it holds
interface LimitsBoxModelNode {
  className: string;
  children: LimitsBoxModelNode[];
}

// ---- sent-flight-drawn.cts -----------------------------------------------------------

// a keyframe a send motion test's stand-in page was handed by animate(): the flight's
// layers each get an offset and a transform, other runs may leave either out
interface SentFlightDrawnKey {
  offset?: number;
  transform?: string;
}
// the timing a stand-in page's animate() was handed: the run's length in ms, its curve,
// its fill and its delay
interface SentFlightDrawnTiming {
  duration: number;
  easing?: string;
  fill?: string;
  delay?: number;
}
// an animation a stand-in page keeps on its node (node.animations): the keyframes and
// timing it was handed, its play state, whether it was cancelled or finished, the time
// and the name the page gave it, and its cancel
interface SentFlightDrawnRun {
  keys: SentFlightDrawnKey[];
  options: SentFlightDrawnTiming;
  playState: string;
  cancelled?: boolean;
  finished?: boolean;
  currentTime?: number | null;
  startTime?: number | null;
  id?: string;
  cancel(): void;
}
// a keyframe of a flight layer's run (card-logic.js's sentMorph keys): its moment as a
// share of the flight and the layer's transform there
interface SentFlightDrawnLayerKey extends SentFlightDrawnKey {
  offset: number;
  transform: string;
}
// a run of a flight layer, its keyframes each with its offset and transform
interface SentFlightDrawnLayerRun extends SentFlightDrawnRun {
  keys: SentFlightDrawnLayerKey[];
}
// a layer of a send's flight on a stand-in page (a clip, the ground, the words): the
// runs it was handed and its inline style
interface SentFlightDrawnLayer {
  animations?: SentFlightDrawnLayerRun[];
  style: { transform: string; width: string; height: string };
}
// the shell a send's flight is drawn in on a stand-in page, whose querySelectorAll hands
// back an array of its layers
interface SentFlightDrawnShell {
  querySelectorAll(selector: string): SentFlightDrawnLayer[];
  querySelector(selector: string): SentFlightDrawnLayer | null;
}

// ---- saved-notes.cts -----------------------------------------------------------------

// a message queued on a card in a stopped board's state.json (server.py's pending and
// batch records): its id, its words, when it was sent and how
interface SavedNotesMessage {
  mid: number;
  text: string;
  ts: number;
  via?: string;
}
// a card in a stopped board's state.json, by the fields saveNotes and saveProgress
// write and read; the rest of a saved card is kept as it was
interface SavedNotesCard {
  id: string;
  reply?: string;
  reply_full?: string;
  reply_short?: string;
  replies?: number;
  reply_kind?: string;
  agent_ts?: number;
  ts?: number;
  hb?: number;
  changed?: number;
  ball?: string;
  state?: string;
  pending: SavedNotesMessage[];
  batch?: SavedNotesMessage[];
  handed?: unknown[];
  [field: string]: unknown;
}
// a stopped board's state.json as saved-notes.cts writes into it: its cards and the
// cards with messages queued (inbox); the rest is kept as it was
interface SavedNotesState {
  boxes: SavedNotesCard[];
  inbox?: string[];
  [field: string]: unknown;
}
