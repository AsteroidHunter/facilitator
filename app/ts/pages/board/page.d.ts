// the board page's own shapes (index.html): what its script builds as a literal and
// fills in later. global, types only

// a box's rise over the board (magicRise, magicRiseSet): how far it has risen, its way
// and how fast, its frame, when it last moved, and what it does once it is there
interface BoardRise {
  t: number;
  dir: number;
  fast: number;
  raf: number;
  last: number;
  then: (() => void) | null;
}
// a box that rises over the board (magicRise and the rest): the magic box (MB) and the
// pipe (PIPE). its element, the line that joins it to its card, its rise, and for the
// pipe the patch of the board under it, what it dims as it comes and its own time
interface RiseBox {
  el: HTMLElement;
  line?: HTMLElement;
  rise: BoardRise;
  ground?: HTMLElement;
  dim?: (p?: number) => void;
  ms?: number;
}
// where the keys were in a card's typing row as they went to a box (keysCame): the
// card, its row, and the caret and selection in it
interface KeysCame {
  id: string;
  ta: HTMLTextAreaElement;
  start: number;
  end: number;
  dir: "forward" | "backward" | "none";
}
// what a card's magic box holds, fetched once for each revision (magicFetch): the
// revision, the box's body once it is in, and the fetch itself
interface MacMagicFetch {
  rev: number;
  box: MagicBody | null;
  wait?: Promise<MagicBody | null>;
  // how much of the text is in, 0 to 1, for the loading ring (magicBodyRead), or null
  // while that is not known: before the answer has begun to come, or when the board
  // named no size for it (the ring turns, as a ring waiting to start does)
  share: number | null;
  // the width a page was last measured at (magicMeasure), so it is measured there once
  tried?: number;
}
// a page measured at the box's width in a frame of its own (magicMeasure): the frame,
// its word, the page it is, the width, its wait for the height to settle, its longest
// wait and its end
interface MacMagicMeasure {
  frame: HTMLIFrameElement;
  word: string;
  key: string;
  width: number;
  settle: number;
  most: number;
  done: () => void;
}
// the Mac board's magic box (MB): the card and revision it shows, the last fetch asked,
// the boxes the board knew were open, each card's fetch, each picture read (null while it
// is being read) and each page's height at a width, a page being measured, the height
// the card's next page stands at until it says its own, its view and body, its move,
// its parts' moves and its line's fade, whether the pointer is over it, the moment Tab was last pressed,
// where the keys were before it took them, its shade, its cast and its expand button, the focus a
// press came from, the watch on its words' size, around its expanding (the focus it goes
// back to, whether it was held, the shade's timer), and its scroller for control+S
// the page in the box as the box moves (magicSwapStart): the size it will land at, whether it has
// been laid out there (swapped) and has said it has drawn there (said), the page's own word being
// there at all (word: a website says none), whether the box has landed, whether the page is
// showing again, and the timers and fades of it
interface MacPageSwap {
  move: Animation;
  time: { duration: number; easing: string };
  expanding: boolean;
  land: { w: string; h: string };
  word: boolean;
  swapped: boolean;
  said: boolean;
  landed: boolean;
  shown: boolean;
  timer: number;
  frame: number;
  never: number;
  fades: Animation[];
}
interface MacMagicBox {
  el: HTMLElement;
  // its coming in or going out (magicArrive, magicSink), whether it is to come in once it is
  // first shown, and whether it is going out
  fade: Animation | null;
  arrive: boolean;
  sinking: boolean;
  id: string | null;
  rev: number;
  asked: number;
  known: Set<string> | null;
  bodies: Map<string, MacMagicFetch>;
  pictures: Map<string, MagicPicture | null>;
  heights: Map<string, { w: number; h: number }>;
  measuring: MacMagicMeasure | null;
  keep?: number;
  view?: MagicViewMade;
  body?: HTMLElement;
  move?: Animation | null;
  // the moves of its parts beside its own, as it glides (boxGlide)
  moveParts?: Animation[];
  over?: boolean;
  tabbed?: number;
  back?: MaybeElement | null;
  came?: KeysCame | null;
  shade?: HTMLElement;
  // its cut, the four boxes round it that cut it to the rectangle on its way and draw its
  // outline round that as it glides (boxGlide, .mbcut), the outermost first
  cut?: HTMLElement[];
  // its veil, the cover of the board's colour that draws its strength as it moves (boxGlide), and
  // the page's fade through on a move that has one (magicSwapStart)
  veil?: HTMLElement | null;
  swap?: MacPageSwap | null;
  grow?: HTMLElement;
  pressFrom?: Element | null;
  words?: ResizeObserver;
  bigFrom?: Element | null;
  bigHeld?: boolean;
  bigDown?: number;
  scroller?: { replyview: HTMLElement; box: HTMLElement };
}
// the pipe's words as a card's answer (PIPE.part): the scroller, the box, and the words
interface PipePart {
  replyview: HTMLElement;
  box: HTMLElement;
  readonly reply: Element | null;
}
// the pipe (PIPE): the card's answer risen out of it as its typing row grows. its card
// and the words it shows, the board's parts it dims and what it dimmed them to, the
// side it stands on, where the keys were, its top, its view and body, the watch on its
// words' size, its parts as a card's answer, the line drawn last, its pen for
// measuring words, and the card's parts it stands in for while the card is typed in
interface PipeBox extends RiseBox {
  line: HTMLElement;
  ground: HTMLElement;
  id: string | null;
  raw: string | null;
  ms: number;
  aside: HTMLElement[];
  dim: (p?: number) => void;
  dimmed: CardParts | null;
  dimAt: { reply: string; aside: string };
  side: string | null;
  came: KeysCame | null;
  top: number | null;
  view?: MagicViewMade;
  body?: HTMLElement;
  sized?: ResizeObserver;
  part?: PipePart;
  drawn?: string;
  pen?: CanvasRenderingContext2D | null;
  typedFor?: CardParts;
  typed?: CardParts;
}

// the board's sign-in to the music player (spotSession): the board's answer, a sign-in
// kept in this browser from before, or nothing yet
interface SpotSession {
  access?: string;
  refresh?: string;
  expires?: string | number;
  scopes?: string;
}
// the music player's parts on its seat (spotBuild)
interface SpotParts {
  artA: HTMLImageElement;
  artB: HTMLImageElement;
  front: HTMLImageElement;
  meta: HTMLElement;
  title: HTMLElement;
  artist: HTMLElement;
  play: HTMLElement;
}
// the picture panel's parts on its seat (panelBuild): the stub and the picture
interface PanelParts {
  stub: HTMLElement;
  img: HTMLImageElement;
}
// the chat's parts on its seat (chatBuild): its messages, what is waiting to go, its
// bar, the typing row and its field, the send and attach buttons, the file picker, the
// jump to the latest, the read mark and the typing dots
interface ChatParts {
  msgs: HTMLElement;
  pend: HTMLElement;
  bar: HTMLElement;
  field: HTMLElement;
  ta: HTMLTextAreaElement;
  send: HTMLButtonElement;
  attach: HTMLButtonElement;
  file: HTMLElement;
  jump: HTMLElement;
  rcpt: HTMLElement | null;
  typing: HTMLElement | null;
}
// the file navigator's parts on its seat (fileNavBuild): its head and tabs, the folder
// bar with its up button and crumbs, the list, the file's bar with its name and save
// button, the editor, the reader and the note under them
interface FileNavParts {
  head: HTMLElement;
  tabs: HTMLElement[];
  nav: HTMLElement;
  up: HTMLButtonElement;
  crumbs: HTMLElement;
  list: HTMLElement;
  bar: HTMLElement;
  name: HTMLElement;
  save: HTMLElement;
  edit: HTMLElement;
  view: HTMLElement;
  note: HTMLElement;
}
// one of the home page's seats (#magic1, #magic3 and the file navigator's): the parts
// of whichever widget it holds now, null once that widget has let the seat go
interface HomeSeat extends HTMLElement {
  _sp?: SpotParts;
  _p3?: PanelParts | null;
  _c3?: ChatParts | null;
  _filenav?: FileNavParts | null;
}
// the home page's list of projects (#homerows): the band it last set below its rows
interface HomeRows extends HTMLElement {
  _down?: number;
}

// a page of the ticket drawer (#tiksheet .tikpane): its rows' ages, each row with the
// card it stands for, written again on each reading (writeAges), the band tickBands
// last set below its rows, and its rows themselves (paintTicketPane), each a div
// a row's time as drawn, kept for the clock to move on (writeAge)
interface PaneAge { id: string; span: HTMLElement; text: string }
// a section's row as paintRows keeps it, by card: the node the list holds (the row, or its
// .qkid), the row, what its face was drawn from and its age (none while it shows its spinner)
interface TicketRowPart { node: HTMLElement; row: HTMLElement; face: string; age: PaneAge | null }
interface TicketPane extends HTMLElement {
  ages?: PaneAge[];
  rows?: Map<string, TicketRowPart>;   // card id -> its row
  wide?: string;                       // what every row of it shares, as last drawn
  order?: string;                      // the cards in it, in order, as last drawn
  on?: string | null;                  // the card whose row paintRows last marked open
  none?: HTMLElement | null;           // the line that says it holds no card

  _down?: number;
  readonly children: HTMLCollectionOf<HTMLElement>;
}
// a seat the file navigator may stand in (FILENAV_SLOTS, FILENAV_MOUNTS): its box and
// the stub's words
interface FileNavSlot {
  box: string;
  stub: string;
}
// a file left open in a tab of the file navigator, kept whole for that tab
// (fileNavKeep): where it is, what kind, its path and time, the text it was saved
// with, the editor's state and how far it was scrolled
interface FileNavKept {
  root: string;
  kind: string;
  rel: string;
  mtime: string;
  clean: string;
  state: import("@codemirror/state").EditorState;
  top: number;
}
// where the block caret is drawn (fieldCaret, ceCaret): its left and its baseline, the
// font's size, its fallback ascent and descent, its capitals' height, the caret's width,
// the scale across and the clip, which every caret carries
interface BlockCaret {
  x: number;
  base: number;
  fs: number;
  fbA?: number;
  fbD?: number;
  capH?: number;
  width?: number | null;
  scaleX?: number;
  clip: { left: number; top: number; right: number; bottom: number };
}
// a walk over a part's text nodes alone (NodeFilter.SHOW_TEXT): every node it gives is text
interface TextWalker extends TreeWalker {
  currentNode: Text;
  nextNode(): Text | null;
}
// a card of magic box 2's small copy of the board (miniEls): the parts it has of a
// card's, with its title as title, where a card on the board keeps it as titleEl, and
// the box, the answer, the typing row with its editor and the row's fit it is always
// built with (renderMiniCards)
interface MiniCardParts extends Partial<CardParts> {
  title: HTMLElement;
  box: HTMLElement;
  reply: HTMLElement;
  ta: CardTextarea;
  field: ComposeField;
  tick: RowTick;
}
// a function that keeps its own timer on itself, set inside its own body, where
// typescript sees no property declared: the project note's (projNote) and the pane's
// panning mark (setPane)
declare namespace projNote {
  let t: number;
}
declare namespace setPane {
  let _t: number;
}

// the board hands a style's setProperty a number (graph.js's pill: how many choices it
// has and which is on), which it reads as its words, as css's own conversion does
interface CSSStyleDeclaration {
  setProperty(property: string, value: string | number | null, priority?: string): void;
}

// the board's reading as the page holds it (lastState): /state's answer, with when the
// page asked for it (poll)
interface BoardReading extends BoardState {
  fetchedAt?: number;
}
// the onboarding laid over the board (onboard): its frame, its way of going, whether a
// frame failed to load it, the timer that takes it away, when it last ended, and whether
// its last card has saved the profile
interface BoardOnboard {
  frame: HTMLIFrameElement | null;
  away: (() => void) | null;
  failed: boolean;
  leaving: number;
  ended: number;
  saved: boolean;
}
// a lane's worktrees as /worktrees names them (_lane_worktrees, laneWorktrees): the
// lane's standing branch and every name the bar's fork offers
interface LaneWorktrees {
  current: string;
  names: string[];
}
// an element whose words the board writes from a count (secEls' cnt): the dom writes a
// number as its words
interface CountWords extends HTMLElement {
  get textContent(): string | null;
  set textContent(value: string | number | null);
}
// a section of the board's two lists (secEls): its list of cards and its count
interface BoardSectionEls {
  list: HTMLElement;
  cnt: CountWords;
}
// a press on a row of the project list, before and during its carry (projCarry): the row
// and its lane, where the press began, whether the row has lifted, whether it is pulled
// out of its box, the list it is in and that box
interface ProjCarry {
  el: Element;
  lane: string;
  x: number;
  y: number;
  lifted: boolean;
  out: boolean;
  list: HTMLElement;
  box: HTMLElement;
}
// a piece of the bar's glass the pointer holds (glassPress): its press, its release after
// the least time a press shows, and its drop with no wait
interface GlassPress {
  press(): void;
  release(): void;
  drop(): void;
}
// the new project tab while it chooses its folder (draft): the screen it shows, the lane
// it came from, and its folder picker being open. nothing on the page sets it today, so
// it stays null
interface BoardDraft {
  screen: string;
  from: string;
  picking: boolean;
}

// a page of a project, as the board's record holds it (state.pages[project], _page_record):
// its id, its kind ("board" or "blank") and when it was made; a page this browser has just
// made and no reading names yet (pageRow) has no time
interface BoardPage {
  id: string;
  kind: string;
  created?: number;
}

// the board's own parts of a card (els[id]) beyond the contract in host.d.ts: the words
// its age in the outline last read (writeAge), and the typing row's box as rowBox last
// wrote it: its height, and what of the words stood under the row, its scroll and its
// height then
interface CardParts {
  tageText?: string;
  rowBoxAt?: string;
  rowKept?: { under: number; top: number; height: number };
}
// a send's second press, waited for (armEnterAgain): the card, the press it came from
// (Enter or the arrow), the view it was made in and its deadline, whether the send has
// landed, whether the second press came, whether it still stands, and its timer
interface EnterIntent {
  id: string;
  source: string;
  view: string;
  deadline: number;
  delivered: boolean;
  advance: boolean;
  active: boolean;
  timer: number | null;
}
// what a send is asked to do after it lands (doSend): move on to the next card, and the
// second press it waits for; and, from a send that waited for the last spoken words, the
// box and files the press took with the words that came
interface DeskSendOpts {
  advance?: boolean;
  enterIntent?: EnterIntent | null;
  late?: WordsLate;
}
// the music player as the board last heard it (spotState): playing, the item and its
// kind, shuffle and repeat, whether the item is in the library, and its length and how
// far it has played, in milliseconds
interface SpotState {
  playing: boolean;
  id: string | null;
  kind: string;
  shuffle: boolean;
  repeat: string;
  saved: boolean;
  dur: number;
  progress: number;
}
// the item the player shows, kept in this browser (spotAsk, spotRemember): its id, name
// and kind, the artist or the show, the album or the publisher, and the cover
interface SpotTrack {
  id: string | null;
  name: string;
  kind: string;
  artist: string;
  album: string;
  img: string;
}
// the item of the music player's answer (/me/player's item, spotify's web api): a song,
// or a podcast episode with its show; its artists, album and covers, and its length
interface SpotItem {
  id?: string;
  name?: string;
  type?: string;
  show?: { name?: string; publisher?: string };
  artists?: { name: string }[];
  album?: { name?: string; images?: { url: string }[] };
  images?: { url: string }[];
  duration_ms?: number;
}
// spotify's answer to a sign-in or a renewal (accounts.spotify.com/api/token)
interface SpotTokenAnswer {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

// the reading card-logic.js hands the board's own hooks (poolScope) is the board's, which
// carries its lanes' workspaces (curWs)
interface HostState {
  workspaces?: Record<string, Workspace[]>;
}

// a card's parts as pipeTall reads them: the send square's parent, the row's compose, is
// read for an element's size, where the dom names only a parent node (null for a button
// out of the page), which a document or a fragment would read as undefined
type PipeCardParts = CardParts & { send: { readonly parentNode: (ParentNode & Partial<Pick<Element, "getBoundingClientRect">>) | null } };

// a picture or a file picked into the quick chat's tray (c3Pick, c3Picks): its blob's
// address, its name and kind, its size once read, its thumbnail, and whether a send took it
interface C3Pick {
  url: string;
  name: string;
  kind: string;
  w: number;
  h: number;
  wrap: HTMLElement;
  taken: boolean;
}
// a picture of a line the quick chat sent (c3Out's shots): its blob's address, its size,
// kind and name
interface C3Shot {
  url: string;
  w: number;
  h: number;
  kind: string;
  name: string;
}
// a line of the quick chat handed over and not yet back from /thread (c3Out): its id,
// when, its words, whether it failed and whether the board refused it, its operation id,
// the addresses its files went to, the files and their pictures, how many files a reload
// lost, and whether the board is being asked about it
interface C3Out {
  id: string;
  at: number;
  text: string;
  failed: boolean;
  op: string;
  refused: boolean;
  urls: string[];
  files: File[];
  shots: C3Shot[];
  missingFiles?: number;
  asking?: boolean;
}
// one piece of a quick chat message (c3Events' blocks): a picture by its address, a file
// with its kind, name and the address it went to, or words
interface C3Block {
  shot: boolean;
  text?: string;
  src?: string;
  attachment?: boolean;
  kind?: string;
  name?: string;
  uploaded?: string;
}
// one thing the quick chat draws (c3Events): its key, its side, its time, the line of
// this page's it stands for, and its pieces
interface C3Event {
  key: string;
  role: string;
  at: number;
  out?: C3Out;
  blocks: C3Block[];
}

// one entry of a folder as the file navigator lists it (_nav_entry): its name and kind,
// whether it may be opened, for a file its extension, size and time (nanoseconds, in
// words, so no digit is rounded away), and for one that may not be opened, why
interface NavEntry {
  name: string;
  type: "dir" | "file" | "other";
  avail: boolean;
  ext?: string;
  size?: number;
  mtime?: string;
  reason?: string;
}
// one of a lane's two folders (_get_navfiles' roots): its name, its kind and whether it is
// there
interface NavRoot {
  root: string;
  kind: string;
  exists: boolean;
}
// /navfiles (_get_navfiles): the lane's two folders, the folder listed (its kind, its name
// and the directory under it), whether that directory is there, and what is in it
interface NavFilesAnswer {
  roots: NavRoot[];
  kind: string;
  root: string;
  dir: string;
  exists: boolean;
  entries: NavEntry[];
}
// /navfile (_get_navfile): a file's words, with its folder, its path, its time and whether
// its lines end in windows endings
interface NavFileAnswer {
  root: string;
  rel: string;
  text: string;
  mtime: string;
  crlf: boolean;
}
// /navsave's answer (_post_navsave): saved and the file's new time, or what went wrong
interface NavSaveAnswer {
  ok?: boolean;
  mtime?: string;
  error?: string;
}
// where the file navigator stands in one lane's folder (fileNavBrowseState): the
// directory, the row selected and how far the list is scrolled
interface FileNavPlace {
  dir: string;
  selected: string;
  scroll: number;
}
// the text file open in the navigator's editor (fileNavOpen): its lane, its folder and
// that folder's kind, its path and its time as it was read
interface FileNavOpen {
  lane: string;
  root: string;
  kind: string;
  rel: string;
  mtime: string;
}
// a picture or an info card open in the navigator in place of the list (fileNavShown)
interface FileNavShown {
  lane: string;
  root: string;
  rel: string;
  type: "image" | "info";
}
// what a row of the navigator's list was drawn in (fileNavDrawList's ctx): the lane, the
// folder and its kind, the directory and the navigator's generation then
interface FileNavRowContext {
  lane: string;
  root: string;
  kind: string;
  dir: string;
  gen: number;
}
// the board's own layer over the editor's live preview (mdLayer): whether the editor has
// the focus, and the decorations drawn for it
interface MdLayerValue {
  lit: boolean;
  deco: import("@codemirror/view").DecorationSet;
}

// a picture's rectangle on the screen (p3Fit): its left, top, width and height
interface P3Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
// the picture panel's picture opened over the board (p3Zoom): the picture, where it
// stands open, the veil under it, whether it is going back, and its own and the veil's
// motion
interface P3Zoom {
  img: HTMLImageElement;
  to: P3Rect;
  veil: Element;
  closing: boolean;
  anim?: Animation;
  veilAnim?: Animation;
}
// the first run's intro (introRun): whether it holds the curtain, whether the board's
// first reading came meanwhile, the onboarding's frame, the page's own sound and the fades
interface IntroRun {
  on: boolean;
  drawn: boolean;
  frame: HTMLIFrameElement | null;
  audio: AudioContext | null;
  fades: Animation[];
}
// one note of the startup sound (startupSound's note): its pitch and start, its peak,
// attack and length, its partials ([frequency ratio, level, length ratio]), and a glide
interface StartupNote {
  f: number;
  t: number;
  peak?: number;
  attack?: number;
  len?: number;
  partials?: number[][];
  glideTo?: number;
  glideTime?: number;
}
// written in front of board-settings.js while the board has not yet made its startup
// sound (server.py's board settings script)
declare var BOARD_STARTUP_SOUND: boolean | undefined;

// a reading of the board as /state answers the board (readState, deskMerge): a whole
// reading, or a lean one built on the reading the page holds (_desk_reading), read for the
// fields of either; one with no delta is a whole reading
type DeskAnswer = Partial<BoardState> & Partial<BoardDelta>;
// the reading the page holds as the board sent it (deskHeld): its revision, the run to build
// on (null for one never to be built on), the run it came from (null from a board that names
// none), the whole reading, read by field name as the lean readings name them, each card by
// its id, and the cards' order
interface DeskHeld {
  rev: number;
  epoch: string | null;
  run: string | null;
  reading: BoardState & Record<string, unknown>;
  cards: Map<string, BoardBox>;
  order: string[];
}

// a box being dragged on the stage (dragging): the box, where the press stood in it, the
// stage's origin on the screen, and where the box stands now on the stage
interface BoardDrag {
  el: Element;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  x: number;
  y: number;
}
// a press on a box in edit mode, which becomes a drag only once it moves (editPending):
// the box, where the press began, where it stood in the box, and the stage's origin
interface BoardEditPress {
  el: Element;
  px: number;
  py: number;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
}
// a box being sized by an edit mode handle (sizing): the box and the handle's way, where
// the press began, the box's edges and size as it began (ResizeStart), whether it has
// moved, and as it moves its new left and top and its new width and height
interface BoardSizing extends ResizeStart {
  el: Element;
  dir: string;
  px: number;
  py: number;
  moved: boolean;
  x?: number;
  y?: number;
  outw?: number;
  outh?: number;
}
// a field the block caret follows (the fat caret's trackable): a textarea, a text input
// or an editable element, read for a field's caret and words where it is one
type CaretField = HTMLElement & Partial<Pick<HTMLInputElement, "selectionStart" | "selectionEnd" | "value" | "type" | "placeholder">>;

// a card's id as the page holds the one it shows (selectedId, magic box 2's miniId):
// every string, written string & {}, which typescript does not take for one that may be
// empty, so selectedId && els[selectedId] reads as the card's parts or null. a card's id
// is never empty (the phone's PhoneCardId)
type BoardCardId = string & {};

// the page note this window keeps in its sessionStorage (pageNoteWrite): the window, when
// the page started and when the note was written, the card open, what the page was doing,
// whether it was on screen, its JS heap in MB at the last writes and the most it has been,
// how late its timer ran, the page's version, and when the last key was pressed and where
// the last error was thrown; the last key presses with their work steps (keys: the key's
// time, then each step's name, start and end in ms after it, -1 for one not ended), the
// composer's text length (-1 when none), and the page's element and iframe counts
type PageNoteStep = [name: string, start: number, end: number];
type PageNoteKey = { t: number; s: PageNoteStep[] };
interface PageNote {
  win: string;
  start: number;
  at: number;
  box: string;
  doing: string;
  shown: boolean;
  heaps: number[];
  peak: number;
  late: number;
  lateMax: number;
  version: string;
  key?: number;
  els?: number;
  frames?: number;
  len?: number;
  keys?: [number, PageNoteStep[]][];
  err?: { file: string; line: number; at: number };
}
// this browser's own store has none of the board store's onChange, which the board reads
// off the store it uses to tell the two apart (settingsStore.onChange)
interface Storage {
  readonly onChange?: undefined;
}

// a new card the board has not made yet (newCard, 5-board.ts): kept in localStorage under MAC_CREATES_KEY and asked for under its one
// id until the board answers; drop: the reader left it empty, so it is never asked for again and its receipt
// says whether it was made, which is then discarded; tried: when its last try went out
type MacCreate = { id: string; project: string; src: string; ts: number; tries: number; state: "pending" | "failed";
  refused?: boolean; drop?: boolean; tried?: number };
