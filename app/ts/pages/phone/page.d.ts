// the phone page's own shapes (m.html): what its regions build as a literal and fill
// in later. global, types only

// a touch's intent as the developer trace writes it down (the touchmove listener): what
// the touch is doing, the card on show, and for a scroll of the answer its way, whether
// it went far, the frame's lag and the edge the answer stood at
interface TouchIntent {
  action: string;
  part: string;
  box: string | null;
  dir?: string;
  far?: boolean;
  lag?: number;
  edge?: string;
}

// the page's last breath (breathWrite, BREATH_KEY): when it was written, the card on
// show, what the page was doing, whether a sent message was merging, the window, whether
// the page closed, the watchdog's lateness, the last tap or key, and the last error
interface BreathNote {
  at: number;
  box: string;
  doing: string;
  merging: boolean;
  win: string;
  closed: boolean;
  late: number;
  lateMax: number;
  input?: { kind: string; at: number };
  err?: unknown;
}

// where the caret's line is in the typing row (revealCaret): the editor's band, or the
// plain row's line counted on its twin (caretLine), each saying whether it is the last
interface CaretAt {
  line?: number;
  last: boolean;
}

// what the drawer's magic box fetched for one card (phoneMagicFetch): the revision asked
// for and the one that came, the box's body and its picture once both are in, and the
// fetch itself
interface MagicFetch {
  asked: number;
  rev: number;
  box: MagicBody | null;
  seen: MagicPicture | null;
  wait?: Promise<MagicFetch | null>;
  // how much of the text is in, 0 to 1, for the loading ring (magicBodyRead), or null
  // while that is not known: before the answer has begun to come, or when the board
  // named no size for it (the ring turns, as a ring waiting to start does)
  share: number | null;
}

// the card on screen's magic box in the drawer (PB): its element and view (magicView,
// made for it on the line after it), the card and revision it shows, the last fetch asked, each card's fetch, whether it is drawn, whether
// it is held to come out once it can, the fetch the cards beside it wait for, the picture
// on show, and around its expanding: its move on the way, its foot in the drawer, the
// focus it goes back to and the one the press came from, the shade, its cut and the shade's timer, and
// the most it may be tall
interface PhoneMagicBox {
  el: HTMLElement;
  id: string | null;
  rev: number;
  asked: number;
  bodies: Map<string, MagicFetch>;
  drawn: boolean;
  held: boolean;
  after: Promise<MagicFetch | null> | null;
  view: MagicViewMade;
  seen?: MagicPicture | null;
  move?: Animation | null;
  foot?: number;
  bigFrom?: Element | null;
  pressFrom?: Element | null;
  shade?: HTMLElement;
  // the four boxes round it, the outermost first, which lift it over the page and cut it as
  // it glides (phoneMagicLift, boxGlide, .mbcut)
  cut: HTMLElement[];
  shadeDown?: number;
  cap?: number;
  // its two buttons' moves beside the box's own, or as it glides its parts' (phoneMagicMove)
  moveParts?: Animation[];
  // a page's frame held at its landed size for a move (phoneMagicHoldPage), with what it had
  pageHeld?: { frame: HTMLElement; body: HTMLElement; width: string; height: string; overflow: string } | null;
}

// a change the ticket drawer's observer hears (the MutationObserver on tickets): a change
// to an element's children or to its class, so always on an element, since the drawer's
// elements are what it watches, with their children and their class alone
interface DrawerChange extends MutationRecord {
  readonly target: Element;
}

// the phone's magic box as one frame of its move between the drawer and the whole screen
// (phoneMagicNow, phoneMagicTravel): its rectangle, its corner, its edge line's colour and
// its padding, where its two buttons stand, the share of the whole time the next move
// takes, and it and its parts as they are drawn, for a glide (boxSeen) (phoneMagicMoveStop)
interface PhoneMagicFrame {
  box: { left: string; top: string; width: string; height: string; borderRadius: string; borderColor: string; paddingTop: string; paddingBottom: string };
  grow: { left: string };
  close: { left: string };
  part?: number;
  seen?: BoxSeen;
}

// one try at the board that was not answered (6-phone.ts, THE RULE FOR "THE BOARD IS DOWN"): when it was
// asked, how long it ran before it failed, and how it failed
interface DownTry { asked: number; ms: number; error: "fetch" | "timeout" | "status" }

// the white "server down" screen's count to its next try (downRetry): started, stopped,
// and asked to try at once
interface DownRetry {
  start(): void;
  stop(): void;
  now(): void;
}

// the board as the phone draws it (readBoard, lastState): the phone's reading with its
// live section spread over it, where it came (data.live || {}), and the reading's own
// bookkeeping taken off (live, ops, epoch, delta, gone, after, ids, count), every card
// it holds, and when it was asked for
type PhoneBoard = Omit<PhoneState, "live" | "ops" | "epoch" | "delta" | "gone" | "after" | "ids" | "count" | "boxes"> & Partial<PhoneLive> & { boxes: PhoneBox[]; fetchedAt: number };

// where one of the phone's operations stands (ops): being sent and resent, sent no
// more with its outcome unknown, refused or never landed, or landed
type PhoneOpState = "pending" | "unsure" | "failed" | "applied";
// one operation the phone has asked the board and not yet heard back on (mintOp, kept in
// storage under OPS_KEY): its id, when it was made, its tries, whether it waits to try
// again, when a reading last asked after it, and where it stands; and as it goes,
// whether it names the card it makes, whether the card list moves on once it lands,
// why it failed and who said so, when the arrow sent it again, and whether the board
// refused it
interface PhoneOpBase {
  id: string;
  ts: number;
  tries: number;
  waiting: boolean;
  asked: number;
  state: PhoneOpState;
  fresh?: boolean;
  advance?: boolean;
  why?: string;
  by?: string;
  since?: number;
  refused?: boolean;
}
// what a send is asked to do (doSend): move on to the next card
interface PhoneSendOpts {
  advance?: boolean;
}
// a send (doSend): its card, its words, whether it opens a done card again, and the card
// list's move it may ask for once it lands (captureSentView). it names no project
interface PhoneSendOp extends PhoneOpBase {
  kind: "send";
  box: string;
  text: string;
  // the words the board will save, where they are not the words typed (sentCurseFree)
  saved?: string;
  // the cards its words name by [[title]], as the page found them at the press (sentRefsFor)
  refs?: CardRefs;
  // sent with words speech to text put in the box still in it (ComposeFormat.dictated),
  // which every try says to the board and its row shows; or a tap on a button of the Stopped
  // box ("allow" or "another"), which every try says to the board with the step it answers
  via?: "dictation" | "allow" | "another";
  // where the dictation begins among its words (ComposeFormat.dictatedFrom), which every try
  // says to the board (from=), and among the words saved when those are not the words typed
  viaFrom?: number;
  savedFrom?: number;
  // the step a button's tap answers (via allow or another): kept with the operation, so a send
  // tried again after a reload or a lost answer says the same to the board
  step?: string;
  reopen?: boolean;
  // the card was put in Done, Docked or Deferred while this send waited for the last spoken
  // words, so the board is told to leave it there (stay) and nothing reopens it
  stay?: boolean;
  // made at the press while speech to text still had the last words to bring, with the words as
  // they stood: not sent until they are in (doSend), and put down by a reload, which sends it
  // as it stands (loadOps)
  hold?: boolean;
  // a held send whose own last words were still coming at the press (its bubble's Transcribing sign),
  // not one that waits only behind an earlier send's words; let go with hold
  coming?: boolean;
  // set only while the bubble draws the words that came after the send (fillHeldSend), never saved
  lateIn?: boolean;
  // made at the press while files were still on their way (sendWithFiles): its words are the
  // typed ones, and it is not sent until they are all stored (letFilesGo), which also puts the
  // files in its words. a reload keeps it, and keeps its place in the card's order meanwhile
  waitFiles?: boolean;
  followView?: () => boolean;
  project?: undefined;
}
// a new card (createCard): the project it is made in. it has no card or words of its own
interface PhoneCreateOp extends PhoneOpBase {
  kind: "create";
  project: string;
  // what made it, for the board's log: the plus or the key (createCard)
  src?: string;
  // the reader left the card empty before the board made it: nothing is shown, it is never asked for
  // again, and the board's receipt says whether the request already out made it, which is then
  // discarded (dropCreate, reconcileOps)
  drop?: boolean;
  // when its last try went out (tryOp), which decides when the board's "unknown" proves it never landed
  tried?: number;
  box?: undefined;
  text?: undefined;
}
type PhoneOp = PhoneSendOp | PhoneCreateOp;
// the operation of one kind (mintOp), and what mintOp is handed for it: all of it but
// what mintOp writes itself
type PhoneOpOf<K extends PhoneOp["kind"]> = Extract<PhoneOp, { kind: K }>;
type PhoneOpFields<K extends PhoneOp["kind"]> = Omit<PhoneOpOf<K>, "id" | "kind" | "ts" | "tries" | "waiting" | "asked" | "state">;

// a second Enter or arrow press waited for (armPhoneEnterAgain, phoneEnterAgain): the
// card and the send it follows, which press it was, the list's view it was made in and
// until when it counts, whether the send has landed, whether the move was asked for and
// whether it opens the card list, whether it still stands, and its timer
interface EnterIntent {
  id: string;
  op: PhoneSendOp;
  source: string;
  view: string;
  deadline: number;
  delivered: boolean;
  advance: boolean;
  opens: boolean;
  active: boolean;
  timer: number | null;
}

// the developer trace of a card being made (createDiagnostics): the card once the board
// has named it, and the trace's open stages, each a token of the history's begin
interface CreateDiagnostic {
  box?: string;
  response?: unknown;
  insertion?: unknown;
  selected?: unknown;
}

// the home heading's mark and version as kept in this phone (brandAsk, BRAND_KEY): the
// version, the mark's picture as a data address, and when they were read
interface HomeBrand {
  version: string;
  mark: string;
  at: number;
}

// one ticket of the card list (phoneRow): the row, the node the section holds for it (the
// row, or the wrapper of a question card, questionNode), its title and its age, and the
// marks it wears (rowMarks)
interface PhoneRowParts {
  row: HTMLDivElement;
  node: HTMLElement;
  ttl: HTMLDivElement;
  age: HTMLSpanElement;
  marks: number;
  short: boolean;
}
// one section of the card list as it was last painted (phonePanes): its rows by card,
// and the note it shows while it has none
interface PhonePane {
  rows: Map<string, PhoneRowParts>;
  none: HTMLElement | null;
}

// the card list's spring worked out for one speed (listSpring's spring): how long it
// runs, the share still to go and its speed toward the rest at each millisecond, and the
// most it stands from its rest on the way
interface ListSpringPath {
  ms: number;
  left: (t: number) => number;
  rate: (t: number) => number;
  most: number;
}
// a run of the card list's fraction (listSpring, listRun): where it leaves from and goes
// to, how long it takes, its curve and its keyframes' [share of the run, fraction], its
// fraction and speed at each millisecond; and as it is played, whether it is played as
// keyframes and until when it moves, for a refit the drop and the lift it goes between,
// and whether its keyframes have started (playList)
interface PhoneListRun {
  from: number;
  to: number;
  ms: number;
  ease: string;
  points: [number, number][];
  at: (t: number) => number;
  velocity: (t: number) => number;
  keyed?: boolean;
  until?: number;
  fit?: [number, number];
  lift?: [number, number];
  played?: boolean;
  boxFade?: boolean;
}
// one keyframe of the card list's run for one of its parts (playList): made from the
// fraction, the card's drop and the drawer's lift at that point
type ListFrame = (v: number, drop: number, lift: number) => Keyframe;

// the end of a pull of a menu (the menu drag's end): a finger's lift or cancel, read
// for the fingers it lifted, or the mouse's release, read for where it was let go
type ReleaseEvent = (TouchEvent & Partial<Pick<MouseEvent, "clientX" | "clientY">>) | (MouseEvent & Partial<Pick<TouchEvent, "changedTouches">>);

// a touch as the developer trace follows it (the gesture diagnostics): what it is doing
// and the layer over the page that may take it, where it came down, whether it has
// shown its intent, and the menu's side the layer belongs to; on the answer, the
// scroller, the card, when it started and where the answer stood, how many scrolls it
// made, whether it went far, whether a handler cancelled it, whether it waits to be
// judged and its timer, whether a pull was on, what took it, and when it ended
interface GestureTouch {
  action: string | null;
  layer: string | null;
  x: number;
  y: number;
  intended: boolean;
  side?: string;
  scroller?: Element;
  box?: string | null;
  start?: number;
  top?: number;
  count?: number;
  far?: boolean;
  prevented?: boolean;
  armed?: boolean;
  dragging?: boolean;
  timer?: number;
  taken?: string;
  ended?: number;
}
// a touch on the answer, once the touchstart has set the answer's fields on it
// (watchSwaps): its scroller and when it started
type GestureScrollTouch = GestureTouch & { scroller: Element; start: number };
// where a card's answer stands in its scroller (the gesture diagnostics' measure), in
// whole pixels: its scroll, how far it can scroll, how tall it is seen, and its edge
interface ScrollerStand {
  top: number;
  range: number;
  view: number;
  edge: string;
}

// one frame of the startup curtain's stillness watch (startupFrame): the card frame's
// height and width, the typing row's height, the answer's height, scroll and seen height,
// the viewport's height, and how many of the card's pictures are still coming
interface StartupFrame {
  ph: number;
  pw: number;
  rh: number;
  sh: number;
  st: number;
  ch: number;
  vh: number;
  art: number;
}

// the cards of the reading last drawn, exactly as the board sent them (mergeReading,
// servedCards): its revision and the server run that made it, the cards by id and in
// order, and a fresh copy of each for the page to draw
interface ServedCards {
  rev: number;
  epoch: string | null;
  cards: Map<string, PhoneBox>;
  order: string[];
  boxes: PhoneBox[];
}

// the cards the page keeps between opens (copyRecord, in the page's own IndexedDB): the
// format of the code that made it, the address it belongs to, the revision and the board's
// run of the reading it holds, and the cards in the board's order as one JSON text, so
// that a copy that does not parse is thrown away whole
interface KeptCopy {
  format: string;
  origin: string;
  rev: number;
  epoch: string;
  text: string;
}

// an Enter as the developer trace reads it (notePhoneEnter): the key's press or the
// input it makes, in the row, its editor or the page, each read only for the fields it
// has
type EnterEvent = Event & Partial<Pick<KeyboardEvent, "key" | "code" | "keyCode" | "shiftKey" | "repeat" | "isComposing">> & Partial<Pick<InputEvent, "inputType">>;

// a finger swiping the card on show sideways (the card swipe's drag): where it came
// down, how far it has gone, the stage's width, whether it is a swipe and whether it
// was turned down, its last moves; and once the motion begins, the way it goes, the
// card coming in, and the two cards' boxes
interface CardDrag {
  x: number;
  y: number;
  dx: number;
  width: number;
  decided: boolean;
  rejected: boolean;
  moves: { t: number; dx: number }[];
  dir?: number;
  pick?: HostBox;
  out?: HTMLElement;
  into?: HTMLElement;
}
// the swipe once its motion has begun (beginMotion, which the drag's decided says has
// run): its way, the card coming in and the two cards' boxes are set
type CardDragMoving = CardDrag & { dir: number; pick: HostBox; out: HTMLElement; into: HTMLElement };

// a property of an element's style that reads as words, a length or a colour (the
// drawer's px, which reads one off the box's computed style as a number)
type StyleWords = Extract<{ [K in keyof CSSStyleDeclaration]: CSSStyleDeclaration[K] extends string ? K : never }[keyof CSSStyleDeclaration], string>;

// a card's parts as the phone builds them (makeBox): beside what every page builds, the
// card's body, the row's twin and its fit, the file input, the composer's handle and the
// tray with its files, all made with the card. the card's parts by its id (els)
interface PhoneCardParts extends CardParts {
  body: HTMLElement;
  twin: HTMLTextAreaElement;
  tick: RowTick;
  clipfile: HTMLInputElement;
  field: ComposeField;
  tray: HTMLElement;
  trayItems: TrayItem[];
}
type PhoneCardEls = Record<string, PhoneCardParts>;

// the card on show's id (selectedId): every string, written string & {}, which typescript
// does not take for one that may be empty, so selectedId && els[selectedId] reads as the
// card's parts or null. a card's id is never empty
type PhoneCardId = string & {};

// a card of the phone's reading read for its workspace (phoneEnterViewKey,
// navigationPool): the phone's reading carries none (_phone_box), so it reads undefined
// and the phone's view key always ends in ""
type PhoneAnchor = PhoneBox & { ws?: undefined };

// a card of the phone's reading with a magic box (phoneMagicCard, and the drawer's open)
type PhoneMagicCard = PhoneBox & { magic: CardMagic };

// a reading as readBoard lays it out, before it takes the reading's own bookkeeping off
// (the deletes after it): the board as the phone draws it, still holding those fields
type PhoneBoardRaw = PhoneBoard & Partial<Pick<PhoneState, "live" | "ops" | "epoch" | "delta" | "gone" | "after" | "ids" | "count" | "orderMark">>;

// the Mac board's white over a message waiting at the card's foot (waitAir, the board's
// script): card-logic.js adds it to the band of a turn's picture (turnPicture) only after
// typeof says it is there, and the phone has none
declare var waitAir: ((el: Partial<CardParts>) => number) | undefined;
