// the contract between card-logic.js and the page it runs in (index.html, m.html,
// onboarding.html): the names card-logic.js reads off the page and the shapes they
// hold. each page annotates its own declarations with these, so card-logic.js is
// checked against every page's real names. the onboarding page's opening comment
// names the same contract. pages only, global, types only

// a card's parts on the page, els[id]: built by each page for each card it draws,
// and added to by card-logic.js. a part every page builds is required; a part only
// some pages build, or one card-logic.js adds later, is optional
interface CardParts {
  box: HTMLElement;
  reply: HTMLElement;
  replyview: HTMLElement;
  meta: HTMLElement;
  ta: CardTextarea;
  send: HTMLButtonElement;
  titleEl: CardTitle;
  sun: HTMLElement;
  dock: HTMLElement;
  arc: HTMLElement;
  x: HTMLElement;
  pendwrap: HTMLElement;
  bottombar: HTMLElement;
  cardSpin: HTMLElement;
  histUp: HTMLButtonElement;
  histDown: HTMLButtonElement;
  histPos: HTMLElement;
  clip: HTMLElement;
  // the answered panel's wrapper, and the panel while the card shows a reply the
  // board recorded a batch for, with the name of that reply
  answwrap: HTMLElement;
  answ: HTMLElement | null;
  answId: string | null;
  // the sent panel's wrapper, and the panel while something sent is unanswered,
  // with what it was drawn from
  sentwrap: HTMLElement;
  sent: HTMLElement | null;
  sentKey: string;
  sentItems: SentItem[];
  // the row's own autosize and the send square's seat
  tick?: RowTick;
  // the sent panel's room changed: the band is written again
  sentRoom?: () => void;

  // the board's and the onboarding's: the card's top bar and its history marks
  topbar?: HTMLElement;
  metaNote?: HTMLElement;
  histctl?: HTMLElement;
  hasHistory?: boolean;
  // the onboarding's
  barHint?: HTMLElement;
  // the phone's: the card's body and the row's twin, how far its answer is scrolled,
  // and the place to scroll it back to once its words are drawn again
  body?: HTMLElement;
  twin?: HTMLElement;
  replyTop?: number;
  scrollDue?: { raw: string; top: number };
  // the phone's watch of the band at the answer's foot and of the card's size, and the
  // count of its older replies and the request asking for it
  bandObserver?: ResizeObserver;
  shownObserver?: ResizeObserver;
  historyCount?: number | null;
  historyRequest?: Promise<unknown> | null;
  // the board's and the phone's: the file input, the composer's handle and the tray
  clipfile?: HTMLInputElement;
  field?: ComposeField | null;
  tray?: HTMLElement;
  trayItems?: TrayItem[];
  trayHold?: TrayHold | null;
  // card-logic.js's: the card the tray's files are for, the uploads it has held, and
  // its close still running
  trayCard?: string;
  trayHeld?: Set<string>;
  trayClosing?: Animation | null;
  // the board's: its line in the table of contents, its section, its worktree
  // picker and its history's version
  wstat?: HTMLElement;
  toc?: HTMLElement;
  tage?: HTMLElement | null;
  sec?: string;
  tocTitle?: HTMLElement | null;
  branch?: HTMLElement;
  bname?: HTMLElement;
  wtpick?: HTMLElement;
  wtmenu?: HTMLElement;
  hasWt?: boolean;
  historyVersion?: unknown;

  // card-logic.js's band at the answer's foot (watchBand): its last height and its writer
  bandAt?: number;
  bandWrite?: () => void;
  // card-logic.js's: the loop left the card at its card stop, a turn of the answer held
  // while it is read, and the answered batch the board last named for the card
  cycleStop?: boolean;
  turnHeld?: number | null;
  liveMeta?: AnsweredMeta | null;
  // card-logic.js's: the timer that ends an answer's printing, when a send last let
  // the row go, and two sent bubbles merging into one
  printTimer?: number;
  sendGuard?: number;
  sentMerge?: SentMergeRun | null;
  // card-logic.js's: what was sent while the card's earlier sends were still on their
  // way, held to go after them, and how many sends are on their way
  sentHeld?: SentItem[];
  sendsOut?: number;
  // card-logic.js's: the title's sweep across its ticket while it runs (omniSweep)
  omniSweep?: OmniSweepRun | null;
  // the board's typing row grown out into the pipe: the row's height for its words and
  // its first step, how tall it is drawn and how high it stood, its rise, and the answer's
  // scroll kept while the pipe holds it
  rowWords?: number;
  rowFirst?: number;
  rowTall?: number;
  rowHigh?: number;
  rowRise?: { t: number; dir: number; raf: number; last: number };
  pipeScroll?: number | null;
}
// a card's typing row: the attachments it is still reading in (card-logic.js's attach)
interface CardTextarea extends HTMLTextAreaElement {
  attachmentPending?: number;
}
// a title's sweep across its ticket (card-logic.js's omniSweep): the card, its way, the
// title it goes to, its light, the latest card it was asked for, whether it has crossed
// and its glint, the title the row starts from and whether the row has crossed, and its
// start, frame and timer
interface OmniSweepRun {
  id: string;
  dir: string;
  title: string;
  light: HTMLElement | null;
  latest: HostBox | null;
  crossed: boolean;
  glint: HTMLElement | null;
  rowFrom: string;
  rowCrossed: boolean;
  start: number | null;
  frame: number;
  timer: number;
}

// a card's row fitted to its words (tick): on the phone, anything truthy for typed says a
// key was just typed, which also brings the caret's line into view; the onboarding's
// takes nothing, and is handed the font set when the faces land
type RowTick = (typed?: unknown) => void;

// a card's title (titleEl), marked once editTitle has held it to two lines
// (titleLimit, titleScrolled)
interface CardTitle extends HTMLElement {
  titleLimited?: boolean;
}

// every card's parts by its id (els)
type CardEls = Record<string, CardParts>;

// a card as card-logic.js reads it off the page's reading: the board's (BoardBox) and the
// phone's (PhoneBox) carry these fields, the onboarding's own cards only some of them
type HostBox = Partial<BoardBox> & { id: string };
// the page's last reading of the board (lastState): the cards, the board's clock when
// it was read, and when the page asked for it
interface HostState {
  boxes: HostBox[];
  now?: number;
  fetchedAt?: number;
}

// the page's way to show and select a card (select)
type SelectFn = (id: string, opts?: object) => void;
