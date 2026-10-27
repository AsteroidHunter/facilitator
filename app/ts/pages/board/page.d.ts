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
  line: HTMLElement;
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
// the boxes the board knew were open, each card's fetch, each picture read and each
// page's height at a width, a page being measured, its view and body, its move and its
// line's fade, whether the pointer is over it, the moment Tab was last pressed, where
// the keys were before it took them, its shade and its expand button, the focus a
// press came from, the watch on its words' size, around its expanding (the focus it
// goes back to, whether it was held, the shade's timer), and its scroller for
// control+S
interface MacMagicBox extends RiseBox {
  id: string | null;
  rev: number;
  asked: number;
  known: Set<string> | null;
  bodies: Map<string, MacMagicFetch>;
  pictures: Map<string, MagicPicture>;
  heights: Map<string, { w: number; h: number }>;
  measuring: MacMagicMeasure | null;
  view?: MagicView;
  body?: HTMLElement;
  move?: Animation | null;
  lineFade?: Animation | null;
  over?: boolean;
  tabbed?: number;
  back?: MaybeElement | null;
  came?: KeysCame | null;
  shade?: HTMLElement;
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
  view?: MagicView;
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
// of whichever widget it holds now
interface HomeSeat extends HTMLElement {
  _sp?: SpotParts;
  _p3?: PanelParts;
  _c3?: ChatParts | null;
  _filenav?: FileNavParts | null;
}
// the home page's list of projects (#homerows): the band it last set below its rows
interface HomeRows extends HTMLElement {
  _down?: number;
}

// a page of the ticket drawer (#tiksheet .tikpane): its rows' ages, each row with the
// card it stands for, written again on each reading (writeAges)
interface TicketPane extends HTMLElement {
  ages?: { id: string; span: HTMLElement; text: string }[];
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
  mtime: number;
  clean: string;
  state: import("@codemirror/state").EditorState;
  top: number;
}
// where the block caret is drawn (fieldCaret, ceCaret): its left and its baseline, the
// font's size, its fallback ascent and descent, its capitals' height, the caret's width,
// the scale across and the clip
interface BlockCaret {
  x: number;
  base: number;
  fs: number;
  fbA?: number;
  fbD?: number;
  capH?: number;
  width?: number | null;
  scaleX?: number;
  clip?: { left: number; top: number; right: number; bottom: number };
}
// a walk over a part's text nodes alone (NodeFilter.SHOW_TEXT): every node it gives is text
interface TextWalker extends TreeWalker {
  currentNode: Text;
  nextNode(): Text | null;
}
// a card of magic box 2's small copy of the board (miniEls): the parts it has of a
// card's, with its title as title, where a card on the board keeps it as titleEl
interface MiniCardParts extends Partial<CardParts> {
  title: HTMLElement;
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
