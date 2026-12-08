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
  replyview: AnswerView;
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
  answ: AnsweredPanel | null;
  answId: string | null;
  // the sent panel's wrapper, and the panel while something sent is unanswered,
  // with what it was drawn from
  sentwrap: HTMLElement;
  sent: AnsweredPanel | null;
  sentKey: string;
  sentItems: SentItem[];
  // the row's own autosize and the send square's seat
  tick?: RowTick;
  // the sent panel's room changed: the band is written again. the board and the phone
  // let it go (null) as they take a card away
  sentRoom?: (() => void) | null;

  // the board's and the onboarding's: the card's top bar and its history marks
  topbar?: HTMLElement;
  metaNote?: HTMLElement;
  histctl?: HTMLElement;
  hasHistory?: boolean;
  // the onboarding's
  barHint?: HTMLElement;
  // the phone's: the card's body and the row's twin, how far its answer is scrolled,
  // and the place to scroll it back to once its words are drawn again, with the answer
  // it was left on (a draft's, which may name none), null once it is taken
  body?: HTMLElement;
  twin?: HTMLTextAreaElement;
  replyTop?: number;
  scrollDue?: { raw?: string; top: number } | null;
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
  // card-logic.js's: who the tray's files report to (trayOwner)
  trayOwn?: UploadOwner;
  // card-logic.js's: the card the tray's files are for, the uploads it has held, and
  // its close still running
  trayCard?: string;
  trayHeld?: Set<string>;
  trayClosing?: Animation | null;
  // the board's: its line in the table of contents, its section, its worktree
  // picker and its history's version. the worktree picker is dormant today, and the
  // board stores its four parts as null
  wstat?: HTMLElement;
  toc?: HTMLElement;
  tage?: HTMLElement | null;
  sec?: string;
  tocTitle?: HTMLElement | null;
  branch?: HTMLElement | null;
  bname?: HTMLElement | null;
  wtpick?: HTMLElement | null;
  wtmenu?: HTMLElement | null;
  hasWt?: boolean;
  historyVersion?: unknown;

  // card-logic.js's: the band at the sent bubbles' top the page last wrote (sentKeepScroll),
  // a scroll back to the head owed for when the card is next laid out (headOnSwap), and
  // its page turn while it runs (turnBegin)
  sentBandWas?: number;
  headDue?: boolean;
  turning?: TurnRun | null;
  // the phone's: the reading its sent panel was last drawn from (sentCatchUp)
  sentDrawnAt?: number;
  // card-logic.js's: the merge a new answer waits for (turnWaits)
  turnWait?: TurnWait | null;
  // card-logic.js's: where the reader's caret last stood in the answer (replyCaret)
  replyMark?: Range;
  // card-logic.js's: the count of replies this page last drew on the card (readOnArrival)
  replyCount?: number;
  // card-logic.js's band at the answer's foot (watchBand): its last height and its writer
  bandAt?: number;
  bandWrite?: () => void;
  // the Mac board's: the height of the foot's own part (rowSnap) the snap was last read against
  ownAt?: number;
  // the Mac board's white over a waiting message (waitAir): the face it last measured,
  // and that face's boxes and the ink of its tall letters
  inkFont?: string;
  inkFace?: InkFace;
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
  // card-logic.js's: the flights of sent words from the row to their bubble, and the
  // latest of them (armSentMotion)
  sentMotions?: Set<SentMotion>;
  sentMotion?: SentMotion | null;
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
  // card-logic.js's watch of the reader's own scrolling of the answer (watchReading): when
  // the reader last scrolled it, and when the page itself last moved it (scrollCardTop,
  // and the phone's seatScroll), which is not the reader's
  readAt?: number;
  quietScroll?: number;
  // the phone's: the messages not getting through whose marks the sent panel was last
  // opened to show (drawSent)
  sentWarned?: string;
  // card-logic.js's: whether the card's agent is writing words for it, as the page's
  // last reading said, the answer it is writing (typingAnswer, which its sign's word is
  // worked out from), and the sign that stands under the newest sent bubble then, a
  // turning symbol and a word (sentTyping); whether the card's lane holds it (the
  // reading's writing), which keeps a sign standing until the answer; whether the answer
  // the sign stood for has landed since; and the sign's motion as it comes or goes
  agentTyping?: boolean;
  typingFor?: string;
  sentSign?: HTMLElement | null;
  agentHolds?: boolean;
  signAnswered?: boolean;
  signRun?: SignRun | null;
  // the Mac board's pass over the cards (applyPass): the card this one was last drawn from, what its
  // draw read besides that card, and whether that reading was past the card's send guard. a card
  // drawn from the same card under the same of the rest is passed over
  drawnFrom?: HostBox | null;
  drawnWide?: string;
  drawnGuard?: boolean;
}

// one face's measures as the canvas reports them (waitAir, the Mac board): its ascent and
// descent boxes, and the ink ascent of its tall letters
interface InkFace {
  up: number;
  down: number;
  ink: number;
}
// a card's answer scroller (replyview), marked by card-logic.js while a panel over the
// answer is cut back: the room under the answer is held, and its scroll is watched
// (holdSlack, trimSlack)
interface AnswerView extends HTMLElement {
  answHeld?: boolean;
  answSlackWatch?: boolean;
}
// a card's typing row: the attachments it is still reading in (card-logic.js's attach)
interface CardTextarea extends HTMLTextAreaElement {
  attachmentPending?: number;
  // when a key was last typed in it (card-logic.js's typing watch, turnHolding)
  typedAt?: number;
}
// a title's sweep across its ticket (card-logic.js's omniSweep): the card, its way, the
// title it goes to, its light, the latest card it was asked for, whether it has crossed
// and its glint, the title the row starts from and whether the row has crossed, and its
// start, frame and timer
interface OmniSweepRun {
  id: string;
  dir: string;
  title: string;
  light: HTMLElement;
  latest: HostBox | null | undefined;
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
// (titleLimit), with the name its rename began with and whether that name was
// already past the limit (titleHeld: undefined until measured)
interface CardTitle extends HTMLElement {
  titleLimited?: boolean;
  titleBegan?: string;
  titleBeganOver?: boolean;
}

// every card's parts by its id (els)
type CardEls = Record<string, CardParts>;

// a card as card-logic.js reads it off the page's reading: the board's (BoardBox) and the
// phone's (PhoneBox) carry these fields, the onboarding's own cards only some of them, and
// no reply id (null) until their first answer lands (onboarding.html's cards, land)
type HostBox = Partial<Omit<BoardBox, "replyId">> & { id: string; replyId?: string | null; standIn?: "pending" | "failed" };
// the page's last reading of the board (lastState): the cards, the board's clock when
// it was read, and when the page asked for it
interface HostState {
  boxes: HostBox[];
  now?: number;
  fetchedAt?: number;
  // the projects, the tab bar's record and each lane's folder: the board's reading and
  // the phone's carry them, the onboarding's does not (allRowsOf, tabRecord, labelOf)
  projects?: BoardProject[];
  tabs?: BoardTabs;
  pwds?: Record<string, string>;
  // the projects whose folder is in question, in the board's reading and the phone's (folderTroubleLine)
  folderTrouble?: Record<string, FolderTrouble>;
  // the lanes whose folder the board's record trusts, in the board's reading and the phone's:
  // trustHold opens them without asking GET /trust
  trustedLanes?: string[];
  // each lane's workspaces, in the board's reading: what the board's poolScope reads off
  // the reading it is handed (curWs)
  workspaces?: Record<string, Workspace[]>;
  // each server's link, in the board's reading and the phone's (remoteFaded, lanePlace)
  remote?: RemoteReading;
}

// the page's way to show and select a card (select), with how: chosen, browsed to, or
// stepped to, and with the focus; jumpNextYellow hands on what its caller gave it, which
// on the phone is null
type SelectFn = (id: string, opts?: { browse?: boolean; hop?: boolean; focus?: boolean } | null) => void;
