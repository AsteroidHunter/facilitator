// card-logic.js's own shapes: the objects it builds as a literal and fills in later,
// and what one of its functions hands another. pages only, global, types only

// a point on the screen
interface ScreenPoint {
  x: number;
  y: number;
}
// a picture's place on the screen: its top left, width and height (cardPictureFit)
interface PictureRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
// fingers on an open picture: two pinching (their spread, their middle, the place
// they started from) or one moving it (where it started and last was, and whether
// it may still be a tap). each names the other's parts as missing, so a check
// without strictNullChecks, which does not narrow on a false pinch, still reads them
type PictureTouch =
  { pinch: true; spread: number; mid: ScreenPoint; from: PictureRect; start?: undefined; last?: undefined; tap?: undefined } |
  { pinch: false; start: ScreenPoint; last: ScreenPoint; tap: boolean; spread?: undefined; mid?: undefined; from?: undefined };
// the mouse holding an open picture
interface PictureDrag {
  start: ScreenPoint;
  last: ScreenPoint;
  moved: boolean;
}
// a tap on an open picture, kept to tell a second one
interface PictureTap {
  t: number;
  x: number;
  y: number;
  timer?: number | null;
}
// a card's picture standing at full size over the board (openCardPicture): the
// card's picture and its large copy, the layer and veil they stand in, the two
// boxes that cut the copy (cardPictureCut), where it rests and where it is now,
// where the focus goes back to, and its animations
interface CardPictureView {
  img: HTMLImageElement;
  big: HTMLImageElement;
  layer: HTMLElement;
  veil: Element;
  cut: HTMLElement[];
  to: PictureRect;
  at: PictureRect;
  back: Element | null;
  closing: boolean;
  touch: PictureTouch | null;
  drag: PictureDrag | null;
  tapped: PictureTap | null;
  pinch?: number | null;
  // its motion of the moment, let go of (null) once a gesture has run it out
  // (cardPictureSettle)
  grow?: Animation | null;
  opening?: Animation;
  dim?: Animation;
  // the cut's two boxes sliding with it, let go of with it (cardPictureSettle)
  slides?: Animation[] | null;
}
// the parts of a magic box that are moved on their own as it glides (boxGlide, the
// view's parts): its bar and the bar's two buttons, the picture it shows alone, and
// the buttons that ride on that picture's top right corner (its save button); and the
// page's cast for it, which draws its outline on the way (a filter on the cast round a
// copy of the box, its one child), none where the page has none
interface BoxParts {
  moves: HTMLElement[];
  picture: HTMLImageElement | null;
  rides: HTMLElement[];
  cast?: HTMLElement | null;
  // the cover that draws the box's strength on the way, where the box is whole (boxGlide): the
  // Mac's, none on the phone
  veil?: HTMLElement | null;
}
// a magic box as it is drawn on the screen (boxSeen): its inside's rectangle (within its
// edge line), the radius of that inside's corners in its own pixels, its outline (its
// edge line and shadow as drop shadows, boxLook, or none) and how strongly that is drawn
// (0 for none), its strength, where each of its moving parts stands, and where its
// picture is drawn (null with none)
interface BoxSeen {
  box: PictureRect;
  round: number;
  look: string;
  outline: number;
  opacity: string;
  parts: Map<Element, PictureRect>;
  picture: PictureRect | null;
}

// the field a drop lands in (installCardPageGuard): a text field, which may be disabled
// or read only, an editable element or the editor's content, which are neither
type DropField = Node & Partial<Pick<HTMLInputElement, "disabled" | "readOnly">>;
// an event the page guard reads for a link or a picture under it (installCardPageGuard's
// linkFor and activate): a click, a press, a drag or the Enter key, with a mouse's button
// where it has one
type LinkEvent = Targeted<MouseEvent | (KeyboardEvent & Partial<Pick<MouseEvent, "button" | "clientX" | "clientY">>), MaybeElement>;
// a card's magic box, which holds its view for the page guard (magicView, magicBoxPicture)
interface MagicBoxElement extends HTMLElement {
  _view?: MagicView;
}

// one message on a card's sent panel (sentLaunch, sentItems): its words, its stage on
// the way, its operation id, when it was sent and by which route, where it stands with
// the agent, and on the onboarding the profile field it answers
// one of the settings sheet's three lights (settingsLights): the red one a button that
// closes the sheet, the other two plain marks
type SettingsLight = HTMLElement & Partial<Pick<HTMLButtonElement, "type">>;
// a card's answered panel (answeredPanel), and a sent bubble made of one (sentBubble):
// the room it tells when its size changes and the watch that tells it, and for a sent
// bubble the messages it holds and its way to ask for the next merge
// a lane that scrolls and wears the board's two fades, and what it last wrote (laneBands)
interface BandLane extends HTMLElement {
  bandUp?: number;
  bandDown?: number;
  bandArmed?: boolean;
  endArmed?: boolean;
  endStuck?: boolean;
  flipAt?: number;
  flips?: number;
  endSet?: number;
  followUntil?: number;
  following?: boolean;
  endPad?: number;
  endTail?: number;
}
interface AnsweredPanel extends HTMLDivElement {
  answRoom?: (() => void) | null;
  answWatch?: ResizeObserver;
  // an opened waiting message's watch on the card's foot, the room it is given (sentStop)
  roomWatch?: ResizeObserver;
  // its runs open and cut back, numbered, the answer's scroller it rides in, and the two
  // ends of the run on its way (openAnswered)
  answRun?: number;
  answView?: AnswerView | null;
  // the refs its messages were drawn with, and the titles they named then (syncAnswered)
  answRefs?: string;
  answSpan?: { from: number; to: number; band: number | null } | null;
  // a cut back is on its way or landing (openAnswered), which the band coming down
  // with a sent bubble reads (sentKeepScroll)
  answCut?: boolean;
  // the card whose foot this panel's run dresses (footRun)
  footBox?: FootBox;
  // a sent bubble's glide as a send pushes it up (armSentMotion)
  sentGlide?: SentGlide;
  sentMsgs?: PanelMessage[];
  sentAgain?: () => void;
  // the bubble's word is held for a merge, and its runs of the word coming in are
  // numbered (setMark, showMark)
  markHeld?: boolean;
  markRun?: number;
  // the sign for the last words still coming (sentSign): when its clock started (the bubble on
  // its seat), when it came on show, and the timer that works the mark out again
  signLand?: number;
  signAt?: number;
  signTimer?: number;
  // a landed bubble's change to its saved words, while it runs (sentReword)
  sentReword?: SentRewordRun | null;
}
// a sent bubble (sentBubble): an answered panel standing in a card's seat at its foot,
// which always holds its messages, from the moment it is made
interface SentBubble extends AnsweredPanel {
  sentMsgs: PanelMessage[];
}
interface SentItem {
  // the board's: what is done once the message's flight has landed
  landed?: () => void;
  text: string;
  stage?: string;
  op?: string;
  ts?: number;
  route?: string;
  state?: string;
  field?: string;
  // the mark its row wears while it is not getting through: a ring while it is tried
  // again, fail once it is not sent (the phone's opBadge, card-logic.js's sentFailed)
  badge?: string;
  // card-logic.js's, for a send held under the fail mark (sentFailed, sentCross): the
  // board refused it, the board has been asked about it since, and an ask is on its way
  refused?: boolean;
  // the board's reason for refusing it (sentTry), which "Report to developer" sends
  why?: string;
  checked?: boolean;
  asking?: boolean;
  // who sent it, where it was not the reader (sentFrom, pendingBy)
  by?: "agent";
  // how it came, where its bubble shows it: sent with dictated words in it (sentFrom,
  // pendingVia, and sentLaunch for a send of this page's)
  via?: "dictation";
  // where its dictation begins: the place of the first dictated word among its words
  // (ComposeFormat.dictatedFrom, which the press posts as from=), and among the words
  // the board will save for it when those are not the words typed (savedFrom); the
  // bubble's microphone stands there
  viaFrom?: number;
  savedFrom?: number;
  // the words the board will save for it, where they are not the words typed
  // (sentCurseFree), which its bubble shows
  saved?: string;
  // the cards its words name by [[title]], as the page finds them before the board has it
  // (sentRefsFor)
  refs?: CardRefs;
  // drawn at the press with the words as they stood while speech to text still had the last
  // words to bring, and not yet tried (sentFill gives it its finished words)
  held?: boolean;
  // the dictated words of a send held the same way are still coming (the Transcribing sign shows
  // while it is set, sentSign), cleared when they land; lateIn is set while the page draws the bubble
  // with them, so the words that are new fade in rather than roll (sentReword)
  late?: boolean;
  lateIn?: boolean;
  // a send that waited on its files (outboxStart): the record whose files its row shows
  // under the words until they are in, and whether the record is kept until the board has
  // the message, so the draft keeps nothing of it
  pend?: OutboxSend | null;
  durable?: boolean;
  // a send that is a tap on a button of the Stopped box ("Allow it", "Ask for another way"): the
  // card and the step it answers. its words are the button's, so a send taken back gives none to the
  // typing row and the draft keeps none, and a refusal lets the buttons go live again
  pick?: { card: string; step: string };
}
// how a page sends the tap on a button of the Stopped box (stepAnswerBox): the card, the step the
// board has waiting, which button, and the words on it, which are the message
interface StepAnswerPage {
  send(card: string, step: string, via: "allow" | "another", text: string): void;
}

// the page's global scope as attach reads the composer off it (globalThis.ComposeFormat):
// the board and the phone load compose-format.js, which sets it there; the onboarding
// keeps a stand-in of its own in a const, which is not on globalThis, so there it is
// undefined
type ComposerGlobal = typeof globalThis & { ComposeFormat?: ComposeFormatApi };

// a box's new place and size from a drag of its edge (clampResize): its left and top
// only where the drag moved them
interface ResizeOut {
  left?: number;
  top?: number;
  w: number;
  h: number;
}

// one file in a card's tray (trayAdd, trayRestore): its upload's key, the file, its
// name, kind and extension, how much of it is sent, how many tries, its pictures,
// where it stands, the board's address for it once uploaded, and its square on the
// tray
interface TrayItem {
  key: string;
  file: File | null;
  name: string;
  kind: string;
  ext: string;
  total: number;
  sent: number;
  tries: number;
  measured: boolean;
  urls: string[];
  state: string;
  url?: string;
  sq?: HTMLElement;
  face?: HTMLElement;
  veil?: HTMLElement;
  arc?: SVGElement;
  // taken out of the tray, its upload asked for, the request on its way, the timers
  // that give up on a quiet upload and try again, and the still a sent bubble wears
  gone?: boolean;
  posted?: boolean;
  xhr?: XMLHttpRequest | null;
  quiet?: number;
  timer?: number;
  still?: TrayStill;
  // the address its message's row stands it under until the board gives it one (pendAddress)
  ghost?: string;
  // who the file's upload reports to (trayOwner, outboxOwner), when it last gave up, how
  // many times in a row the board named another byte than the one sent, whether its bytes
  // are kept in the page's storage (null before that is known), and whether they are gone
  owner?: UploadOwner;
  failedAt?: number;
  skew?: number;
  kept?: boolean;
  lost?: boolean;
  // the id its upload goes under when it is not the key: a file sent again whole to a board that
  // does not take pieces (upNoPieces)
  op?: string;
}
// whoever holds a set of files that upload one at a time: a card's tray, or a sent message
// waiting on its files. it draws them, hears every try's end (settled), starts the next file
// (pump) and wakes them with the page. durable is a message's, whose files are given another
// round when the app wakes
interface UploadOwner {
  durable: boolean;
  items(): TrayItem[];
  redraw(): void;
  settled(it: TrayItem): void;
  pump(): void;
  wake(): void;
}
// a send waiting on its files (outboxStart): the message's id for the board, its card, the
// words as typed with no file in them, which page laid it out, when and in what order it
// was pressed, its files, where it stands (up: files on their way, ready: all stored,
// failed: not sent) and why, and what the page needs to post it. as the page runs it: whether
// its card has drawn it, whether it was let go to be posted, the last form it was written
// down in and the last it was drawn in
interface OutboxSend {
  op: string;
  box: string;
  typed: string;
  layout: "phone" | "desk";
  at: number;
  seq: number;
  items: TrayItem[];
  state: "up" | "ready" | "failed";
  why?: string;
  extra: OutboxExtra;
  owner: UploadOwner;
  attached?: boolean;
  released?: boolean;
  written?: string;
  drawn?: string;
  // the desk's: where the card stood at the press and what the press was asked (doSend)
  press?: { place: string; followView: () => boolean; advance: boolean };
}
// what a record keeps beyond its words: that the words were dictated, and where the
// dictation begins among them (ComposeFormat.dictatedFrom)
interface OutboxExtra {
  dictated?: boolean;
  from?: number;
}
// a record as it is written down: the files' states and nothing of their bytes
interface OutboxSavedFile {
  key: string;
  name: string;
  kind: string;
  ext: string;
  total: number;
  state: "done" | "failed" | "refused" | "pending";
  url?: string;
  lost?: boolean;
}
interface OutboxSaved {
  op: string;
  box: string;
  typed: string;
  layout: "phone" | "desk";
  at: number;
  seq: number;
  state: "up" | "ready" | "failed";
  why?: string;
  extra: OutboxExtra;
  files: OutboxSavedFile[];
}
// the page's storage for them (outboxStoreOpen): records, and the bytes of each file under its key
interface OutboxStore {
  all(): Promise<OutboxSaved[]>;
  put(rec: OutboxSaved): Promise<boolean>;
  del(op: string): Promise<void>;
  putBlob(key: string, blob: Blob): Promise<boolean>;
  getBlob(key: string): Promise<Blob | null>;
  delBlob(key: string): Promise<void>;
}
// what a page does about a record (outboxPage)
interface OutboxPage {
  layout: "phone" | "desk";
  redraw(rec: OutboxSend): void;
  ready(rec: OutboxSend, text: string): void;
  restored(rec: OutboxSend): "yes" | "wait" | "drop";
}
// what the cross gives back: the words, the files that are stored and the files that were
// still going
interface OutboxBack {
  typed: string;
  stored: DraftFile[];
  files: File[];
}
// what a sent bubble shows of a file until the board's copy comes back (trayKeep): its
// address, its size, and the picture decoded from it
interface TrayStill {
  url: string;
  width: number;
  height: number;
  img: HTMLImageElement;
}
// a send held while the tray's files were on their way (trayHoldSend): whether the
// send moves on to the next card, and the keys of the files it waits for
interface TrayHold {
  advance?: boolean;
  wait: Set<string>;
}
// what a send takes from a card's reply box at the press, when speech to text still has
// words for it (wordsHeldTake): the words the box held and where its caret stood in
// them, whether any of the words in it were dictated, and the message's files put
// with whatever words come (the page's own way of putting them, taken before the tray
// emptied). from is where the first spoken character of the box stood in its words
// (ComposeFormat.dictatedAt, -1 for none) and lead how far into the message build
// makes the box's words begin (files put before them)
interface WordsHeld {
  row: string;
  at: number;
  dictated: boolean;
  from: number;
  lead: number;
  build(typed: string): string;
}
// a send that waited for the last spoken words, coming back to the page's doSend once they
// are in: what the press took, the words that came, and the section the card stood in at
// the press (sectionShown), which says whether the card was moved while the send waited
interface WordsLate {
  held: WordsHeld;
  words: string;
  place: string;
  // the message as drawn at the press, which the words finish (the Mac's large card and
  // small card), and the card list's move it may ask for once it lands (captureSentView)
  item?: SentItem;
  followView?: () => boolean;
}

// the reply a card shows and the messages it was given (liveAnswered, histAnswered)
interface AnsweredMeta {
  id: string;
  answered: PanelMessage[] | null;
}
// a message a panel shows (stackAnswered): its words, and as far as it has them who sent
// it, when, its stage and state on the way, its operation and the badge its row wears.
// the onboarding's answered messages carry their words alone
type PanelMessage = { text: string; badge?: string } & Partial<Omit<AnsweredMessage, "text">> & Partial<Omit<SentItem, "text">>;
// a card's older replies as the board answers them (histList): their words, oldest
// first, and as far as the board says it, what each was given (ReplyMeta). the
// onboarding's own pages carry their messages' words alone, or nothing
type HistoryList = readonly string[] & { meta?: HistoryMeta[] };
interface HistoryMeta extends Partial<ReplySteps> {
  id?: string | null;
  ts?: number;
  answered?: PanelMessage[] | null;
  refs?: CardRefs;
}

// what each card shortcut's value is (CARD_SHORTCUT_DEFINITIONS): a step of -1 or 1,
// the index of a project's tab, a section's name, which bubble, or true
interface CardShortcutValues {
  diagnostic: true;
  navigate: number;
  plainNavigate: number;
  drawerWalk: number;
  cardsDrawer: true;
  boxDrawer: true;
  history: number;
  place: number;
  magicJump: number;
  create: true;
  tab: number;
  home: true;
  cardTrail: number;
  escape: true;
  enter: true;
  unfold: true;
  advance: true;
  random: true;
  sectionChord: string;
  drawerSection: number;
  bubble: string;
  pin: true;
  responseScroll: true;
}
// what cardShortcut recognized in a key: the action, and its value
type CardShortcutHit<A extends keyof CardShortcutValues = keyof CardShortcutValues> = { action: A; value: CardShortcutValues[A] };
// a page's answer to each card shortcut it takes, by the shortcut's action
// (dispatchCardShortcut): the key's event, aimed at the focused element or the body
type ShortcutActions = {
  [A in keyof CardShortcutValues]?: (e: Targeted<KeyboardEvent, HTMLElement>, shortcut: CardShortcutHit<A>) => unknown;
};
// a page's answer to a card shortcut as dispatchCardShortcut calls it: with the key's
// event and the shortcut it matched, which is always of the answer's own action, as the
// answer is the one that action names (actions[shortcut.action]). the checker cannot
// follow that pairing through the union of the answers, so this is a method's type,
// whose parameters it compares both ways
type ShortcutCall = { call(event: KeyboardEvent, shortcut: CardShortcutHit): unknown }["call"];

// two sent bubbles merging into one (sentMove): the earlier bubble and the later, the
// panels it moves, where it stands, its timers, and the shifts it made
interface SentMergeRun {
  a: SentBubble;
  b: SentBubble;
  panels: SentBubble[];
  // the ground laid over the earlier bubble as it falls into the later (sentMerge)
  floor?: SentGlider;
  stage: string;
  timers: number[];
  shifts: Animation[];
  // the merge's layer in the joined bubble, the seat's position before the merge set
  // it, and for a column the moment its fall ends (sentMerge, sentColumnMerge)
  layer?: HTMLElement;
  seatPosition?: string;
  end?: number;
  // the fall's frame, the earlier bubble's own visibility while it is hidden for the fall,
  // and how far the seat's band is held for it (sentMerge, sentBand)
  raf?: number;
  visibility?: string;
  held?: number;
}

// a waiting bubble's run in a large card's foot (footRun): the band held where the run
// found it and the answer's scroll end then
interface FootHeld { band: number; end: number }
interface FootBox extends HTMLElement { footRun?: FootHeld | null }
// the measures read before the run's toggle (footStart)
interface FootStart extends FootHeld { top: number; air: number; moves: boolean }

// a cubic bezier's two control points, x1, y1, x2, y2 (sentCurve)
type CubicCurve = [number, number, number, number];

// a run that cuts the answered panel back while the answer scrolls with it
// (followCut): where the view was, whether something else moved it, and its last
// write
interface FollowRun {
  seen: number;
  moved: boolean;
  land?: (to: number) => void;
}

// the quick note's session (quickNoteSession): the note on show, its words as typed
// and as saved, the card it is for, the line under it, the notes kept, who is told
// of a change, and the moves on it
interface QuickNoteSession {
  id: string | null;
  text: string;
  saved: string;
  card: string | null;
  status: string;
  notes: QuickNote[];
  onChange: ((s: QuickNoteSession) => void) | null;
  input?: (text: string) => unknown;
  flush?: () => Promise<unknown>;
  open?: () => Promise<unknown>;
  openNote?: (id: string) => Promise<unknown>;
  close?: () => Promise<unknown>;
  step?: (dir: number) => Promise<unknown>;
}

// a page a magic box shows in its frame (magicView): the frame, its word, its loads
// and what it said, its height and scroll, and when it was asked for
interface MagicPage {
  frame: HTMLIFrameElement;
  word: string;
  loads: number;
  said: number;
  tries: number;
  // how far past its frame the page last said it stood, and how many times in a row the
  // same (pageTall)
  over?: number;
  same?: number;
  height: number;
  seen: { top: number; whole: number; client: number };
  sent: number;
  since?: number;
  laid?: string;
  // the box's height the page had said before the box was expanded, and its stand-in
  // for a card's answer
  small?: number;
  scroller?: MagicScroller;
  // the page's own holder said it loaded (MagicBox.holderDoc)
  loaded?: () => void;
  // the page said audio or video in it is playing and heard (MagicBox.PAGE_PLAYING)
  sounding?: boolean;
  // the cover over its frame, the card's box it is, the card:revision it is kept under
  // and the widget it is (magicView's build)
  cover: HTMLElement;
  box?: string | null;
  key: string | null;
  widget: MagicWidget | null;
  // a widget's page (widgetNote): whether it has asked widget/ready, the record's
  // revision it was last told, when it last sent (the last minute's), its saves, and
  // the reading its asks share and whether a fresh one is on its way
  ready: boolean;
  wrev: number | null;
  sends: number[];
  save: MagicWidgetSave | null;
  reads?: Promise<{ status: number; body: WidgetRecordAnswer | null }>;
  readAt?: number;
  reading?: boolean;
  // the width it says it is laid out at, or 0, and whether the frame is drawn at it now
  // (fitDesign); the card's revision it is and the "card@name" its store is kept under, and
  // its saves of that store (pageStore); when it last asked to copy (pageCopy)
  design: number;
  fitted?: boolean;
  rev: number | null;
  storeAt: string | null;
  storing: MagicStoreSave | null;
  copies: number;
}
// a page's saves of its store (storeSave): one on its way, the latest asked, when the last
// one went and the timer for the next
interface MagicStoreSave {
  busy: boolean;
  next: MagicStore | null;
  at: number;
  timer: number;
}
// a widget's saves of its memory (widgetSave): one on its way, the latest asked, when
// the last one went and the timer for the next
interface MagicWidgetSave {
  busy: boolean;
  next: { id: string; state: unknown } | null;
  at: number;
  timer: number;
}
// the widget a magic box's page is (view.widget): its card, the box's revision and its
// name
interface MagicWidget {
  box: string;
  rev: number;
  name: string;
}
// a page's stand-in for a card's answer, so the board's scroll motion runs on it
// (pageScroller): the box, and a scroller whose writes are asked of the page
interface MagicScroller {
  box: HTMLElement;
  replyview: {
    scrollTop: number;
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly isConnected: boolean;
    ownerDocument: Document;
    children: { animate(frames: Keyframe[], timing: { duration?: number }): { cancel(): void } }[];
    // it is no element of this page: it has no node type and no contains of its own
    readonly nodeType?: undefined;
    contains?: undefined;
  };
}
// what a magic box's view draws: a magic box's body, or the pipe's words as markdown
// (pipeDraw)
type MagicShown = Pick<MagicBody, "kind"> & Partial<MagicBody>;
// a picture the page has already fetched and read (the view's seen): its address, its
// own width and height, and the picture
interface MagicPicture {
  src: string;
  natural: [number, number];
  img?: HTMLImageElement;
}
// what a page asks of a magic box's view (magicView's hooks)
interface MagicHooks {
  // how many agents' pages stay loaded out of sight while their cards are not shown,
  // and what is told when one made ahead has loaded (magicView's keep)
  keep?: number;
  made?: () => void;
  // only pages that have loaded are kept (one still loading goes with its card), and what is
  // told when the page shown has loaded (magicView's keep, and the word it says)
  keepLoaded?: boolean;
  loaded?: () => void;
  placed?: () => void;
  moving?: () => boolean;
  openSite?: (url: string) => void;
  sized?: boolean;
  tall?: boolean;
  back?: () => void;
  create?: () => void;
  escape?: () => void;
  // the page shown has drawn itself at a new size, its window's width and height (the Mac's)
  drawn?: (width: number, height: number) => void;
  key?: (key: ScrollKey) => void;
  heard?: (tall: number, width: number) => void;
  pageHeight?: (width: number) => number;
  expand?: (back?: Element | null) => boolean;
  // whether the person is at the box now, for a widget's message to be passed on
  atBox?: () => boolean;
  // the kind of each key typed in a box page and the modifier keys held, for the phone's input trail
  trail?: (kind: string, mods: string) => void;
  // the person clicked, tapped or pressed a key in the box's page (the window's user activation, which no page can make), for the active minutes
  input?: () => void;
  // whether the page shown has audio or video playing and heard, told each time that changes (the
  // phone plays through its silent switch while it does)
  sounding?: (on: boolean) => void;
}
// a magic box's view (magicView): its parts, what it shows, and its moves
interface MagicView {
  el: HTMLElement;
  body: HTMLElement;
  bar: HTMLElement;
  url: string;
  natural: [number, number] | null;
  page: MagicPage | null;
  fade?: number | null;
  lead?: number | null;
  up?: number;
  down?: number;
  big?: boolean;
  known?: boolean;
  alone?: HTMLImageElement | null;
  wordsTop?: number;
  clear?: () => void;
  draw?: (box: MagicShown, seen?: MagicPicture | null, hold?: boolean) => void;
  // the page held by a draw made, and whether an agent's page is on its way (held, or not yet loaded)
  load?: () => boolean;
  loading?: () => boolean;
  // which part of that wait it is in, and the ring it shows (magicSign)
  stage?: () => "" | "text" | "start";
  ring?: HTMLElement;
  pageScroller?: () => MagicScroller | null;
  want?: (room: { width: number; height: number }, scale?: number) => MagicWant | null;
  waiting?: () => boolean;
  expand?: (on: boolean) => void;
  solo?: (img: HTMLImageElement | null) => void;
  picture?: (img: HTMLImageElement, back?: Element | null) => boolean;
  // the parts of the box that move on their own as it glides, its save buttons
  // placed for the layout it has now (boxGlide)
  parts?: () => BoxParts;
  widget?: MagicWidget | null;
  widgetSync?: (magic: CardMagic | null | undefined) => void;
  // a page made ahead for a card of wanted (card:revision), the kept pages let go
  // but those of keys, what is kept, and a key handed to a widget's page
  prepare?: (box: MagicShown | null | undefined, wanted?: Set<string> | null) => boolean;
  keepOnly?: (keys: Set<string>) => void;
  kept?: () => { key: string | null; said: boolean; age: number }[];
  widgetKey?: (e: KeyboardEvent) => boolean;
}

// a magic box's view as magicView hands it back: its moves, whether it is expanded and
// the picture it shows alone, all set on it before it is returned (the view starts as a
// literal without them, and the page guard finds it on its box from that moment)
type MagicViewMade = MagicView & Required<Pick<MagicView, "clear" | "draw" | "widgetSync" | "pageScroller" | "want" |
  "waiting" | "expand" | "solo" | "picture" | "parts" | "big" | "alone" | "prepare" | "keepOnly" | "kept" | "widgetKey" | "load" | "loading" | "stage">>;

// a card the search found (/search's results, card_search.py): the card, its title,
// lane and section, when it was made and last changed, and the message it matched in,
// with the words around the match and where the matched words are in them
interface SearchHit {
  card: string;
  title: string;
  lane: string;
  section: string;
  created?: number;
  changed?: number;
  score?: number;
  mode?: string;
  match: { kind: string; message: string | null; ts: number; snippet: string; marks: [number, number][] } | null;
}
// the cards found in one project (searchGroups)
interface SearchGroup {
  lane: string;
  rows: SearchHit[];
}
// the card search's state (cardSearch): the words, its phase, the groups and rows
// it answered, the row picked, the line under it, whether an index is being built
// or an answer awaited, and its moves
interface CardSearchState {
  q: string;
  phase: string;
  groups: SearchGroup[];
  rows: SearchHit[];
  hot: number;
  note: string;
  building: boolean;
  waiting: boolean;
  picked?: () => SearchHit | null;
  type?: (q: string) => void;
  move?: (step: number) => void;
  point?: (at: number) => void;
  settle?: (told: (picked: SearchHit | null) => void) => void;
  halt?: () => void;
}
// what a card search is made with: the page's fetch, the lane it keeps to, a timer, and
// who is told of a change (cardSearch)
interface CardSearchOptions {
  ask: (url: string, signal?: AbortSignal) => Promise<{ status: number; body: SearchAnswer | null }>;
  lane?: string | null;
  later?: (fn: () => void, ms: number) => number;
  cancel?: (id: number) => void;
  changed?: (s: CardSearchState) => void;
}

// what a page makes the search bar with (cardSearchBar): its panel, field and list, the
// project a narrow window keeps to, the board's last reading, where Command + F may open it,
// what else lets go of the keys, what had the focus, how the page opens a card found, the
// browser shortcuts the page keeps blocked while it is open, and its own marks
interface CardSearchBarOptions {
  panel: HTMLElement;
  field: HTMLInputElement;
  list: HTMLElement;
  lane?: string | null;
  state?: () => HostState | null | undefined;
  free?: () => boolean;
  beforeOpen?: () => void;
  back?: () => Element | null;
  found: (hit: SearchHit | null) => void;
  blocked?: (e: KeyboardEvent) => boolean;
  opened?: () => void;
  closed?: () => void;
  shutOnBlur?: boolean;
}
// the search bar a page holds: open and shut it, whether it is open, and its search
interface CardSearchBar {
  open: () => void;
  close: (returnFocus?: boolean) => void;
  isOpen: () => boolean;
  search: CardSearchState;
  field: HTMLInputElement;
}

// one card shortcut (CARD_SHORTCUT_DEFINITIONS): its action, whether the mini card's
// keys see it, and its test of a key, answering its value or null
type CardShortcutDefinition = {
  [A in keyof CardShortcutValues]: { action: A; mini: boolean; match: (e: KeyboardEvent) => CardShortcutValues[A] | null };
}[keyof CardShortcutValues];

// a key read for its name and modifiers alone (responseScrollChord, responseScrollKeyUp)
type KeyChord = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "metaKey" | "altKey" | "isComposing">;
// a key the response scroll reads (responseScrollKey and the rest): a page's keydown or
// keyup, or the key an agent's page in a box says it took, made up to read as one
// (magicView's hooks.key): its kind and name, its modifiers, whether it repeats, and the
// element it was aimed at
interface ScrollKey {
  type: string;
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  readonly target: MaybeElement | null;
  preventDefault(): void;
}
// what the response scroll moves (responseScrollKey's find): a card's parts, or a stand-in
// for them with the scroller and, where it has one, the box around it: a magic box's words,
// the pipe's, an agent's page asked through its frame (pageScroller), the phone's list
type ScrollParts = { replyview: HTMLElement | MagicScroller["replyview"]; box?: HTMLElement } & Partial<Omit<CardParts, "replyview" | "box">>;
// the page's word on what may be scrolled now (responseScrollKey's find): its id, its
// project and its parts
interface ScrollCard {
  id: string;
  project: string;
  el: ScrollParts;
}
// a press of control+s (responseScrollKey): what it was on, the page and the focus it
// found, when it came, and when it was let go
interface ResponseScrollPress extends ScrollCard {
  doc: Document;
  focus: Element | null;
  at: number;
  released?: number;
}
// the response scroll's motion under way (responseScrolling): the press, the page's word
// asked each frame, its way, the last frame's time, where it stands, how long it has been
// held and eased, the speed it eases from, its frame and the compositor's glide
interface ResponseScrollRun extends ResponseScrollPress {
  find: () => ScrollCard | null;
  dir: number;
  last: number;
  pos: number;
  held: number;
  eased: number | null;
  from: number;
  frame: number;
  glide?: { at: number; path: (t: number) => number; runs: Animation[] } | null;
}

// a card as cardState reads it: a page's reading of it, or a copy of one with its state
// taken off (state: null), so its state is worked out again from its flags (queueState,
// ticketGreen)
type StateCard = Omit<HostBox, "state"> & { state?: CardShownState | null };

// the pinned strip as the pages draw it (pinnedStrip): its cards in order, and how each question card
// in it stands under its card. the cards are a kept list, which no one changes
type PinnedStrip<B extends HostBox> = { cards: readonly B[], shape: Map<string, { last: boolean, short: boolean }> };

// a file a card's kept draft holds (draftFile): the board's address for its upload, and
// what its square on the tray shows
interface DraftFile {
  url: string;
  name: string;
  kind: string;
  ext: string;
  total: number;
}
// what a card's row was left holding (draftsRead): its words and its uploaded files
interface CardDraft {
  text: string;
  files: DraftFile[];
}
// where a card's draft stands with the board (draftMarksRead): the words a stamp belongs to, the stamp
// of this device's last change to them, and the stamp of the version the board is known to hold
interface DraftMark {
  text: string;
  at: number;
  sent: number;
}
// a draft store as last parsed (draftStoreRead): the stored text it was made from and what it held
interface DraftParsed<T> {
  raw: string | null;
  kept: Record<string, T>;
}
// a card's draft as the board keeps it (GET /drafts, POST /draft): the words and the stamp
interface BoardDraft {
  text: string;
  at: number;
}
// the ticket list's slide in flight (moveTicketSheet, tikJoinTravel), in sections on
// the document timeline's clock: the sheet stands at `from` plus each step's `by`,
// eased by the board's curve over `ms` from `at` (null until first drawn) and held
// from `stop` on
interface TicketTravel {
  from: number;
  steps: { at: number | null; ms: number; by: number; stop: number }[];
}
// an Omni ticket's number, its artwork and the artwork's address (omniTicket)
interface OmniTicketInfo {
  number: number;
  variant: number;
  src: string;
}

// how small and how large a box may be dragged, in grid cells (RESIZE_LIMITS)
interface ResizeLimit {
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
}
// a box as a drag of its edge began (clampResize): its left, top, width and height, and its
// far edges, in stage pixels
interface ResizeStart {
  left: number;
  top: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}

// a drop or a paste on a typing row (wireAttachmentTransfer): read for the files a drop's
// data or a paste's clipboard carries, whichever the event is
type DropOrPaste = (DragEvent | ClipboardEvent) & Partial<Pick<DragEvent, "dataTransfer"> & Pick<ClipboardEvent, "clipboardData">>;
// the board's answer to an upload and to a question after one (POST and GET /upload): the
// file's address once stored, its size, whether a try already stored it, whether it is
// still arriving, or why it was refused
interface UploadAnswer {
  url?: string;
  size?: number;
  replayed?: boolean;
  arriving?: boolean;
  // how many bytes of a large file the board holds, which the file goes on from
  received?: number;
  error?: string;
}

// the flight of a sent message's words from the typing row to their bubble
// (armSentMotion): its end at once, the stop of the bubbles it pushes, the bubble it lands
// in, and its start once the bubble stands
interface SentMotion {
  cancel(): void;
  stopShifts(): void;
  panel: AnsweredPanel | null;
  play(): void;
  // other saved words, taken while the flight is in the air (sentReword)
  reword?: (late?: boolean) => void;
}

// a box in the viewport's pixels: its left and top, its width and height (sentMorphBox and
// the flight's frames)
interface ViewBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
// a bubble's glide up as a later send pushes it (armSentMotion): the animation and how far
// it set off from
interface SentGlide {
  shift: Animation;
  x: number;
  y: number;
}
// the ground laid over a bubble falling into a merge, pushed up by a send as the bubbles
// are (armSentMotion)
interface SentGlider extends HTMLElement {
  sentGlide?: SentGlide;
}
// the flight's seat (armSentMotion): the new bubble as laid out, the glide a later send
// gives it and the flight's moment it set off at, and the last glide seen on it
interface SentSeat {
  base: ViewBox;
  glide: SentGlide | null;
  since: number;
  seen: SentGlide | null;
  // the ease from the seat the flight was heading for over to the one laid out, once
  // saved words have been read in the air (reword)
  swap: SentSwap | null;
}
// how far the seat the flight was heading for stands from the one laid out, the
// flight's moment the ease set off at, and how long it runs (armSentMotion's reword)
type SentSwap = ViewBox & { since: number; length?: number };
// one moment of a flight (armSentMotion's at): the travelling box, and where the words
// stand and their scale
interface SentFlightFrame {
  box: ViewBox;
  x: number;
  y: number;
  k: number;
}
// a copy of the typing row or a bubble for a flight (sentSnapshot): each of the bubble's
// messages with its copy
interface SentCopy extends HTMLElement {
  sentInk?: { source: Element; copy: Element }[];
}

// one bubble's share of the messages shown (sentGroups): the standing bubble it is, or a
// number past them for a new one, and its messages
interface SentGroup {
  id: number;
  msgs: PanelMessage[];
}

// a box by its four edges, in a bubble's own pixels (the merge's U0, L0, U1 and L1)
interface EdgeBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
// two bubbles' merge as it is planned (sentMerge's spec): where the earlier and the later
// stand before and after, and their corner
interface MergeSpec {
  U0: EdgeBox;
  L0: EdgeBox;
  U1: EdgeBox;
  L1: EdgeBox;
  r: number;
}
// the joined bubble's foot through a merge (sentMergeFoot): its nodes in the layer, and its
// ways to hold the copies of the words in its window, to quiet a copy's own foot, to stand
// at a frame, and to fade a copy's own cut as it comes down into the joined one
interface MergeFoot {
  nodes: HTMLElement[];
  hold(holder: HTMLElement): void;
  quiet(copy: Element): void;
  place(L: EdgeBox, p: number): void;
  under(cut: Element, y: number): void;
}
// one bubble's fall in a column (sentColumnPlan): where it stands, its height, its drop,
// the room under it, where its foot meets what it lands on, the box it ends as, and the
// moments it lands and touches
interface ColumnFall {
  U0: EdgeBox;
  tall: number;
  drop: number;
  gap: number;
  under: number;
  U1: EdgeBox;
  lands?: number;
  touch?: number;
}
// a bubble's fall once the plan has worked out the moments it lands and touches,
// as every fall of a plan has (sentColumnPlan's loop)
type LandedFall = ColumnFall & { lands: number; touch: number };
// a column's fall worked out once (sentColumnPlan)
interface ColumnPlan {
  falls: LandedFall[];
  L0: EdgeBox;
  L1: EdgeBox;
  W: number;
  r: number;
  pull: number;
  last: number;
  end: number;
}
// a bubble's joint with what is under it at a moment of a column's fall
// (sentColumnShape): its share of its drop, how far it has flowed out and sunk, how far
// it has settled, its bulge and its reach
interface ColumnJoint {
  share: number;
  ew: number;
  sunk: number;
  settle: number;
  bow?: number;
  k?: number;
}
// a new answer's turn of the card's page (turnBegin): a print or a glide, where the sheet
// stands and where the sent panel stood, the sheet and its page, the part of the card it is
// laid in, and the clock that ends it
// a merge a new answer waits for (turnWaits): the merge's run
interface TurnWait {
  run: SentMergeRun;
}
interface TurnRun {
  mode: string;
  top?: number;
  left?: number;
  from?: number;
  sheet?: HTMLElement;
  page?: HTMLElement;
  region?: HTMLElement;
  seat?: HTMLElement;
  stays?: number;
  timer?: number;
  closing?: [HTMLElement, number][];
}
// one of the card's three flags as a tap sets it (FLAG_KINDS): its kind, the card's field
// for it, the class it paints and the word a note names it by
interface FlagSpec {
  kind: string;
  field: "docked" | "parked" | "done";
  cls: string;
  word: string;
}

// a card's new answer as the page turn reads it (turnBegin, turnStays): the board's
// reading of the card, or the onboarding's landing, with its id, the kind of reply on the
// card and the messages the reply was given
type TurnBox = { id: string; replyKind?: string; answered?: PanelMessage[] | null };

// what a card's flag stood at in the last reading that spoke of it (holdFlags): its three
// flags and its state, as the reading's card carries them, which the onboarding's own
// cards do not, and the state taken away where an answer named a flag newer than it
interface FlagTruth {
  docked: boolean | undefined;
  parked: boolean | undefined;
  done: boolean | undefined;
  state: CardShownState | null | undefined;
  // the section stamps, kept only while cards go with the card (FlagHold riders)
  dockedTs?: number | undefined;
  parkedTs?: number | undefined;
  doneTs?: number | undefined;
}
// a card that goes with the tapped card to its section: what the board last said of it and the copy the
// hold wrote into
interface FlagRider {
  id: string;
  truth: FlagTruth | null;
  boxRef: StateCard | null;
}
// a tap on one of a card's flags this page stands behind until the board answers it
// (flagHolds, setFlag): the card and the flag, the board's last word on it and the card
// it was written into, the attempt on its way, the value wanted, whether it is still owed
// to the board, when it gives up, the board's clock at the tap, whether the board has
// answered it, its window's timer, and the moment before which no reading may repaint it
interface FlagHold {
  id: string;
  kind: string;
  truth: FlagTruth | null;
  // the reading's card the hold wrote into, which dropFlag gives the truth back to, a
  // state taken away (null) included, for cardState to work out from the flags
  boxRef: StateCard | null;
  sending: number;
  want?: boolean;
  owed?: boolean;
  until?: number;
  basis?: number;
  settled?: boolean;
  timer?: number | null;
  guard?: number;
  // the cards drawn under the tapped card, which move with it (clusterRiders), and the tap's moment,
  // their shared stamp on screen until the board's own comes
  riders?: FlagRider[];
  at?: number;
}
// the grey a send gives its card, kept from the press until the board's own word can be had (sendHolds):
// the card, the sends of this page still out for it by operation id, the moment the board last confirmed
// one (0 while none has), when the last reading that spoke of the card was asked for (0 before one has),
// whether the card was waiting on the reader and so is painted grey, the card's
// own state, unread count, ball and turn stamp in the last reading that spoke of it, the board's clock at the
// latest press (the stamp the card is painted with), and the card that reading was written into
interface SendHold {
  id: string;
  out: Set<string>;
  guard: number;
  seen: number;
  grey: boolean;
  stamp: number;
  truth: { state: CardShownState | null | undefined; pending: number | undefined; ball: HostBox["ball"]; ts: number | undefined; settled?: number } | null;
  boxRef: StateCard | null;
}
// the board's answer to a flag's tap (POST /dock, /park, /done): taken or not, why it kept
// what it had, and the flags as it holds them now
interface FlagAnswer {
  ok?: boolean;
  stale?: string;
  docked?: boolean;
  parked?: boolean;
  done?: boolean;
}
// a tap on a card's pin this page stands behind until the board answers it (pinHolds,
// setPin): the card, the value wanted and, when it is a pin, the board's time it was
// made at, the card's own pin as the last reading that spoke of it carried it (the time,
// 0 for none), the reading's card the hold wrote into, the attempt on its way, whether the
// board has answered it, when it gives up, and the moment before which no reading may
// judge it
interface PinHold {
  id: string;
  want: boolean;
  at: number;
  truth: number;
  boxRef: StateCard | null;
  sending: number;
  settled: boolean;
  until: number;
  guard: number;
}
// the board's answer to a pin (POST /pin)
interface PinAnswer {
  ok?: boolean;
  pinnedTs?: number;
}
// a card's answer as the reader's caret stands in it (replyCaret, readOnlyReply): an
// element of the page, kept read only from the first time the caret goes in
type CaretReply = PageElement & { readOnlyKept?: boolean };
// what the reader's caret can be put into the answer of (replyCaret): a card's parts, or
// the pipe's stand-in for them, with where the caret last stood in it
interface CaretParts {
  reply: CaretReply;
  replyview?: HTMLElement;
  replyMark?: Range;
  cycleStop?: boolean;
}

// what one saved edit of a quick note asks of its attachment (quickNoteAttachStep): the
// card its words now name, that the reference attaching it was deleted, or a figure no
// card carries
interface QuickNoteStep {
  attach?: string;
  detach?: boolean;
  missing?: string;
}
// what a quick note's session is made with (quickNoteSession's deps): the page's fetch, a
// storage, the cards the board holds now, and a timer
interface QuickNoteDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage: QuickNoteStorage;
  boxes: () => HostBox[];
  schedule: (fn: () => void, ms: number) => number;
  cancel: (id: number) => void;
}
// where a session keeps the note on show (one key, read, written and removed): the
// page's localStorage, or a memory of the session's own (the parked notes panel's)
interface QuickNoteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
// what the quick note's overlay is made with (quickNoteOverlay's opts): the session's
// needs, and who is told as it opens, closes, changes and comes to rest
interface QuickNoteOverlayOptions extends QuickNoteDeps {
  onOpen?: () => void;
  onClose?: () => void;
  onChange?: (s: QuickNoteSession) => void;
  onMoved?: () => void;
}

// what says when the settings page is narrow (settingsPage's narrow): the window's query
// (matchMedia), the width of one element (widthQuery), or a page's own word, which hears
// no change
interface SettingsNarrow {
  readonly matches: boolean;
  addEventListener?(type: string, fn: () => void): void;
}
// what the settings page is made with (settingsPage's opts): its close, the Mac window's
// buttons, the Mac's look, and what says it is narrow
interface SettingsPageOptions {
  close: () => void;
  lights?: boolean;
  mac?: boolean;
  narrow?: SettingsNarrow;
  // told each time a section is chosen from the list (the press on its name), with its id
  onSection?: (id: string) => void;
}
// what an overlay tells its page as it opens and closes (settingsOverlay, feedbackOverlay)
interface OverlayHooks {
  onOpen?: () => void;
  onClose?: () => void;
  // the settings page only: a section chosen from its list (settingsPage's onSection)
  onSection?: (id: string) => void;
}
// the Agents section's rows for signing in to each agent (agentSignInRows). the board's answer to
// GET /agent-sign-ins for one agent: where its sign-in stands (ok, signed-out, api-key, other-way
// or unread) and whether the board uses the agent
interface AgentSignInEntry {
  name: string;
  label?: string;
  state: string;
  used?: boolean;
}
// the numbers the box in a row is made and moved by (SIGN_IN_LAYOUT in the app's pure/setup.js, handed
// to the page with the box's files)
interface AgentSignInLayout {
  ROW_GAP_PX: number;
  ROW_BOX_SHARE: number;
  ROW_MIN_BOX_PX: number;
  SCROLL_MARGIN_PX: number;
  SLIDE_MS: number;
  SLIDE_EASE: string;
  FADE_MS: number;
  BAR_PX: number;
  FADE_UNDER_BAR_PX: number;
  BOX_PAD: { top: number; side: number; foot: number };
}
// the files the page draws the box with, as text, once (facilitatorApp.signIn.assets)
interface AgentSignInAssets {
  xtermJs: string;
  xtermCss: string;
  boxJs: string;
  boxCss: string;
  layout: AgentSignInLayout;
}
// what the app tells the row about the sign-in it runs (the same shapes the setup page is told)
type AgentSignInMessage =
  | { type: "signin-open"; title: string; lines: string[]; button: string; close?: string }
  | { type: "signin-reset"; title: string; lines: string[]; button: string; close?: string }
  | { type: "signin-data"; text: string }
  | { type: "signin-end"; ok: boolean; line: string; button?: string }
  | { type: "signin-close" };
// the Mac app's way to signing in again from Settings (board-preload.js, facilitatorApp.signIn): only the
// board's own page in the app has it
interface AgentSignInBridge {
  assets(): Promise<AgentSignInAssets | null>;
  begin(name: string): Promise<string>;
  start(size: { cols: number; rows: number }): Promise<boolean>;
  write(text: string): void;
  resize(cols: number, rows: number): void;
  again(size: { cols: number; rows: number }): void;
  stop(): void;
  closed(): void;
  open(url: string): void;
  on(listen: (message: AgentSignInMessage) => void): void;
}
// the shared sign-in box (the app's setup/sign-in-box.js, put into the page by the first Sign in) as a row
// uses it: made in a host, drawn with an agent's words, written to, ended, focused and measured
interface AgentSignInBox {
  frame: HTMLElement;
  acts: HTMLElement;
  box: { term: { cols: number; rows: number }; told: () => void };
  draw(words: { title: string; lines: string[]; button: string; close?: string }): void;
  write(text: string): void;
  end(message: { ok: boolean; line: string; button?: string }, focus?: boolean): void;
  focus(): void;
  refit(): boolean;
  lines(): string[];
}
interface AgentSignInBoxApi {
  signInBox(host: HTMLElement, options: {
    open: (uri: string) => void; keys: (text: string) => void; size: (cols: number, rows: number) => void;
    press: (size: { cols: number; rows: number }) => void; close?: () => void;
    layout: { BAR_PX: number; FADE_UNDER_BAR_PX: number; BOX_PAD: { top: number; side: number; foot: number } };
  }): AgentSignInBox;
}
// what the Agents rows are made with (agentSignInRows): the board's reading, the app's bridge (none in a
// browser or on the phone), where the focus goes when a box closes with no Sign in to give it to, and a
// page's own window and document for a test run
interface AgentSignInOptions {
  read: () => Promise<{ agents?: AgentSignInEntry[] } | null>;
  bridge?: AgentSignInBridge | null;
  focusPage?: () => void;
  doc?: Document;
  win?: Window & { FacilitatorSignInBox?: AgentSignInBoxApi };
}
// one row of the Agents section as agentSignInRows holds it: its parts, what the board last said of its agent,
// whether the sign-in could not start, and its box once made
interface AgentSignInRow {
  el: HTMLElement;
  name: string;
  optional: boolean;      // data-optional: the row is hidden until the board's answer lists its agent, and has no Sign in
  state: HTMLElement;
  note: HTMLElement;
  button: HTMLButtonElement;
  slot: HTMLElement;
  slotin: HTMLElement;
  entry: AgentSignInEntry | null;
  failed: boolean;
  box: AgentSignInBox | null;
}
// what the rows give back: read the board's answer again (never while a box is open), put a sign-in
// away at once with no motion (Settings closing), and, for a test run, the box's lines, the row's
// Sign in press, the box's button press and the x
interface AgentSignInRowsApi {
  read(): Promise<void>;
  close(): void;
  lines(): string[];
  begin(name: string): void;
  press(): void;
  stop(): void;
  isOpen(): boolean;
}
// what the Mac board's page puts on window for the app's test channel while it has the sign-in bridge
interface AgentSignInTestHooks {
  settingsSignInLines: () => string[];
  settingsSignInBegin: (name: string) => void;
  settingsSignInPress: () => void;
  settingsSignInStop: () => void;
}
// one entry of a pick from a list (settingsPick): the value kept, and the name shown
interface PickEntry {
  value: string;
  name: string;
}
// a pick from a list's moves for its page (settingsPick): its entries and the value
// chosen, shown again, and the list put away
interface SettingsPickApi {
  show(entries: PickEntry[] | null, value: string | null | undefined): void;
  close(): void;
}
// what GET /agent-models answers (agent_names.choices): the harnesses and the models, Default
// first in each, each model with its harness, first, the harness Default is, and the Effort
// lists, by a harness's name (its default model's) and a model's value
interface AgentModelEntry extends PickEntry {
  harness?: string;
}
interface AgentChoices {
  harnesses: PickEntry[];
  first: string;
  models: AgentModelEntry[];
  efforts: Record<string, PickEntry[]>;
}
// the three picks as the board keeps them (agentharness, agentmodel, agenteffort), "" for Default
interface OrchestratorPicks {
  harness: string;
  model: string;
  effort: string;
}
// the three picks as shown (orchestratorView): the lists and the value shown of each
interface OrchestratorView extends OrchestratorPicks {
  harnesses: PickEntry[] | null;
  models: PickEntry[] | null;
  efforts: PickEntry[] | null;
}
// the three picks' moves for their page (orchestratorPicks): the board's lists, when they came,
// and the picks it keeps, shown again, and the lists put away
interface OrchestratorApi {
  show(choices: AgentChoices | null, kept: Partial<OrchestratorPicks>): void;
  close(): void;
}
// the auto-handoff field's move for its page (handoffField): the board's autohandoff value
// shown again (none for the default)
interface HandoffFieldApi {
  show(value: string | null | undefined): void;
}
// the approved addresses' parts in the page's markup (approvedAddressesField's els): the list drawn,
// the field a new address is typed in, its Add button and the note line
interface ApprovedAddressesEls {
  list: HTMLElement;
  input: HTMLInputElement;
  add: HTMLButtonElement;
  note: HTMLElement;
}
// the approved addresses' move for its page: the board's approvedaddresses value shown again
interface ApprovedAddressesApi {
  show(value: string | null | undefined): void;
}
// the feedback box's parts in the page's markup (feedbackBox's els): the element wearing
// its state, its textarea, its send arrow and its note line
interface FeedbackEls {
  box: HTMLElement;
  ta: HTMLTextAreaElement;
  send: HTMLButtonElement;
  note: HTMLElement;
}
// what the feedback box is made with (feedbackBox's opts): its wait, whether the profile
// has its name and email, the send that answers whether it went, the page's Enter rule,
// and who is told once the words are changed from code
interface FeedbackOptions {
  wait?: number;
  ready?: boolean;
  send: (text: string) => unknown;
  enter: (e: KeyboardEvent) => boolean;
  moved?: () => void;
}
// the feedback box's moves for its page (feedbackBox): the profile's name and email came
// or went, a count down is called off, and where it stands
interface FeedbackBoxApi {
  setReady(now: boolean): void;
  cancel(): void;
  state(): string;
}

// a picture's fit in its box (magicView's zoomFit): its place and size, and the box's own
// width and height
type ZoomFit = PictureRect & { W: number; H: number };
// the zoom of the picture a magic box shows expanded (magicView's z): the picture, its fit
// and where it stands now, its motion, the fingers or the mouse on it, the last tap, and a
// Safari pinch's start
interface ZoomState {
  img: HTMLImageElement | null;
  to: ZoomFit | null;
  at: PictureRect | null;
  grow: Animation | null;
  touch: PictureTouch | null;
  drag: PictureDrag | null;
  tapped: { t: number; x: number; y: number } | null;
  pinch: number | null;
}
// Safari's gesture events, a trackpad's pinch (gesturestart, gesturechange, gestureend):
// the pinch's scale and where it is
type GestureLike = UIEvent & { scale: number; clientX: number; clientY: number };
// the events the magic box's picture zooms by (magicView's zoomOn): an element's own, and
// Safari's gestures
interface ZoomEventMap extends HTMLElementEventMap {
  gesturestart: GestureLike;
  gesturechange: GestureLike;
  gestureend: GestureLike;
}
// a widget page's request (widgetNote): a JSON-RPC message as the page posted it, every
// part unchecked until it is read
interface WidgetRequest {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}
// a widget request's params, unchecked: a message's words and the id it is about, and the
// widget's memory
interface WidgetParams {
  text?: unknown;
  about?: unknown;
  state?: unknown;
  // a page's store (page/store)
  store?: unknown;
}

// what /search answers (_get_search, card_search.py): the cards found, the index's state
// while it is still being built, or why it could not search
interface SearchAnswer {
  results?: SearchHit[];
  index?: { ready?: boolean };
  error?: string;
}
// a run of a snippet's or a title's words, marked where they matched or not (searchSplit)
interface SearchPiece {
  text: string;
  mark: boolean;
}
// what GET /update answers (_update_progress): the run's epoch, the version shown, and the
// update this run started: where it stands, its stage, a refusal's first line and, when
// that line ends in the command to try again, the command
interface UpdateAnswer {
  epoch: string;
  version: string;
  state: string;
  stage?: string;
  message?: string;
  command?: string;
}
// what POST /update answers (_post_update): started, the run that started it, or why not
interface UpdateStart {
  ok?: boolean;
  epoch?: string;
  error?: string;
}
// what the update's progress view does with one answer (updateNext): reload the page, say
// the update failed, show a stage on the run to wait on, or wait while nothing answers
type UpdateStep = { do: "reload" } | { do: "fail"; message: string; command?: string } | { do: "stage"; stage: string; epoch: string } | { do: "wait"; stage: string; epoch?: undefined };
// what the update's pop-up is made with (updateView's opts): one answer to GET /update,
// the start, the later, and the reload
interface UpdateViewOptions {
  ask: () => Promise<UpdateAnswer | null>;
  start: () => Promise<UpdateStart | null>;
  later: () => unknown;
  reload: () => void;
  // the downloaded app's ready line: hands() is the ms since the person last pressed a key or
  // talked to speech to text (0 while one is going), covered() whether the restart cover or
  // another pop-up is up, and restart() the app's Restart now, which answers "restarting",
  // "kept" (Quit's question was answered Cancel) or "none" (no download is held). Outside
  // the app there is no restart(), and the ready line is not shown
  hands?: () => number;
  covered?: () => boolean;
  restart?: () => Promise<string | null> | null;
}
// the update's pop-up for its page (updateView): each reading's update shown, where it
// stands, and its veil
interface UpdateViewApi {
  see(update: UpdateReading | null | undefined, held: boolean): void;
  mode(): string;
  root: HTMLElement;
}
// what the Check for Updates row of Settings is made with (updateCheckRow's opts): its row, its button and the
// line under its name, and the app's check (null where the page has no app), which answers with the line to show
interface UpdateCheckRowOptions {
  row: HTMLElement;
  button: HTMLButtonElement;
  note: HTMLElement;
  check: (() => Promise<{ line?: string } | null>) | null;
}
// the row for its page: the last line taken away, and whether a check runs
interface UpdateCheckRowApi {
  reset(): void;
  running(): boolean;
}
// what the phone's setup items are made with (phoneSetupItems' opts): the bar's round button, Settings' row and its
// button, and the app's call that opens the setup box (null where the page has no app)
interface PhoneSetupItemsOptions {
  // the app's call: false for a press ("ask" says the phone is not set up, so the person is asked first), true once the
  // person has said yes; null where the page has no app
  open: ((confirmed: boolean) => Promise<unknown>) | null;
  bar: HTMLElement;
  row: HTMLElement;
  button: HTMLButtonElement;
  // where the question's pop-up is built, when it is first wanted (the page's body)
  host?: HTMLElement;
}
// whether the items are there (the app has the call), whether a press is waiting for the app's answer, and whether the
// question's pop-up is up
interface PhoneSetupItemsApi {
  shown(): boolean;
  asking(): boolean;
  asked(): boolean;
}
// what glassAsk builds (card-logic.ts): ids come from id; text is the optional explanation line; veil and box add
// classes; outside makes a tap on the veil No; plainEnter makes an Enter with a modifier no answer, and the rest of
// an Enter held after its Yes reaches nothing
interface AskBoxOptions {
  id: string; title: string; text?: string; line: string; no: string; yes: string;
  veil?: string; box?: string; outside?: boolean; plainEnter?: boolean;
}
// the question's pop-up (phoneAsk): show(yes) puts it up, and yes is called when the person says yes
interface PhoneAskApi {
  show(yes: () => void, no?: () => void): void;
  retitle?(words: string): void;
  shown(): boolean;
  root: HTMLElement;
}
// what the board's POST /update/check answers the phone's page (updateLookLine): whether the board is the downloaded app's,
// and, there, how its look at once went, the version the board shows, the newer one found and what the app last said of
// its download
interface UpdateLookAnswer {
  ok?: boolean;
  app?: boolean;
  outcome?: string;
  version?: string;
  latest?: string | null;
  download?: { state?: string; version?: string } | null;
}
// the Open at Login setting as the app answers it (the app's pure/login.js, loginItem): checked when it is on, and
// what a press does: toggle it, open macOS's Login Items pane (settings, while macOS waits for approval), or
// nothing (skip, a copy that never registers). the label is the menus' own words and the page does not use it
interface AppLoginItem {
  label: string;
  checked: boolean;
  action: "toggle" | "settings" | "skip";
}
// the app's two calls for it (the preload's facilitatorApp.login): the item now, and the item after wanting it on or off
interface AppLoginBridge {
  get(): Promise<AppLoginItem | null>;
  set(on: boolean): Promise<AppLoginItem | null>;
}
// what the Open at Login row of Settings is made with (loginRow's opts): its row, its switch, the button that
// stands in the switch's place while macOS waits for approval, the line under its name, and the app's calls
// (null where the page has no app)
interface LoginRowOptions {
  row: HTMLElement;
  input: HTMLInputElement;
  allow: HTMLButtonElement;
  note: HTMLElement;
  login: AppLoginBridge | null;
}
// the row for its page: the setting read again from the app
interface LoginRowApi {
  read(): Promise<void>;
}
// what the cover over the downloads the agents wait on is made with (setupView's opts):
// the ask to try a failed run again, with the status the board answered (0 when none
// did), and a fresh reading of the board
interface SetupViewOptions {
  again: () => Promise<number>;
  refresh: () => unknown;
}
// the cover for its page (setupView): each reading's setup shown, where it stands,
// whether it is up, and its veil
interface SetupViewApi {
  see(setup: SetupReading | null | undefined, held: boolean): void;
  mode(): string;
  isOpen(): boolean;
  root: HTMLElement;
}

// one answer of the board's port to GET /app-move, as the cover over a move into the Mac app asks it: the
// status, and the JSON when there was one (the reading the readings carry, and the board's epoch)
interface AppMoveAnswer {
  status: number;
  body: (Partial<AppMoveReading> & { epoch?: string }) | null;
}
// what the cover does with one answer (appMoveNext): show a line (with the fresh reading when the board
// gave one), show a failure, end on the last message, shut, or hold what shows
type AppMoveStep = { do: "line"; line: string; reading?: AppMoveReading } | { do: "fail"; reading: AppMoveReading } | { do: "final" } | { do: "shut" } | { do: "hold" };
// what the cover over a move into the Mac app is made with (appMoveView's opts): the ask to the port,
// the ask to try a failed move again (the status the board answered, 0 when none did), a fresh reading
interface AppMoveViewOptions {
  ask: () => Promise<AppMoveAnswer | null>;
  again: () => Promise<number>;
  refresh: () => unknown;
}
// the cover for its page (appMoveView): each reading's appMove shown, where it stands, whether it is
// up, and its veil
interface AppMoveViewApi {
  see(move: AppMoveReading | null | undefined, held: boolean): void;
  mode(): string;
  isOpen(): boolean;
  asksPort(): boolean;
  root: HTMLElement;
}

// a landed bubble's change to its saved words (sentReword): how it is landed at once;
// quiet, by a redraw, which asks for the next merge itself (a frame's clock, when a frame
// lands it, is not quiet)
interface SentRewordRun {
  land: ((quiet?: boolean | number) => void) | null;
}
// the agent's sign coming (open) or going (signMove): its one motion, and the clock that
// ends it
interface SignRun {
  open: boolean;
  motion: Animation;
  timer: ReturnType<typeof setTimeout>;
}
// what a bubble's change to its saved words starts from (sentRewording): the flight
// still carrying it, or its box and a copy of it as it stood
type SentRewordFrom = { flight: SentMotion; rect?: undefined; copy?: undefined } |
  { flight?: undefined; rect: DOMRect; copy: SentCopy };
// a word of a copy's messages where the copy lays it out (sentRoll's read): its text
// node and where in it the word starts, the word, how many line boxes it takes, the
// block it stands in, its first box's top and foot, whether it starts a line it
// wrapped to, and the span it is set in once pinned (pin)
interface SentRollWord {
  node: Text;
  at: number;
  text: string;
  lines: number;
  block: HTMLElement | null;
  top: number;
  bottom: number;
  wrapped?: boolean;
  word?: HTMLSpanElement;
}
// where a node stands in a copy and how big it is, in the copy's own px (sentRoll's placer)
interface SentRollBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
// a copy as sentRoll measures it: where a node stands in it, its scale and its cut
interface SentRollPlace {
  at: (node: Element) => SentRollBox;
  s: { x: number; y: number };
  cut: number;
}
// a word going or coming in a roll, and its box (sentRoll)
interface SentRollSide {
  one: SentRollWord;
  box: SentRollBox;
}
// a line of the change, by its middle and its height, and what stands on it (sentRoll)
interface SentRollLine {
  mid: number;
  height: number;
  top: number;
  items: SentRollItem[];
}
// what stands on a line of the change (sentRoll): from x0 to x1, a still or sliding
// word, or a roll with the word going and the word coming and the word its box is set
// beside; then its place in order and its line, and for a roll its box, whether it is
// set in the copy as it stood, its spans and where the box stands as set down
interface SentRollItem {
  x0: number;
  x1: number;
  slide?: { word: HTMLElement; dx: number; dy: number };
  shift?: HTMLSpanElement;
  glyph?: { x: number; y: number };
  out?: SentRollSide;
  in?: SentRollSide;
  host?: HTMLElement | null;
  n?: number;
  line?: SentRollLine;
  inWas?: boolean;
  box?: HTMLSpanElement;
  spans?: { side: "out" | "in"; span: HTMLSpanElement; word: SentRollSide; dx?: number; dy?: number }[];
  set?: SentRollBox;
}
// the board's word list as its pages read it (GET /expletives, expletives.page_rules)
interface CurseRules {
  anywhere: string[];
  alone: string[];
  never: string[];
  endings?: string[];
  infixes?: string[];
  joinMax?: number;
  tag: string;
  linkTag: string;
}
// the list made into patterns (curseWords): the words, the tags, what an address is, one word
// read whole, a run of letters, and the most letters of a joined word's leftover looked up
interface CurseWords {
  pattern: RegExp;
  tag: string;
  linkTag: string;
  address: RegExp;
  whole: RegExp;
  run: RegExp;
  joinMax: number;
}
// a span of a text, from its start to its end (curseMarkdownLinks, curseMerged)
type CurseSpan = [number, number];
// a swap: from its start to its end, and the tag that takes its place (curseMask)
type CurseSwap = [number, number, string];
// what the page knows of the board's curse words (SENT_CURSES): the switch as last read,
// the list as patterns, the page's own read of the switch, and its asks
interface SentCurses {
  on: boolean;
  words: CurseWords | null;
  switch: (() => boolean) | null;
  asked: number;
}

// what GET /magic/widget answers (_get_magic_widget): the widget's record, or why not
type WidgetRecordAnswer = MagicWidgetRecord & { error?: string };

// the list of cards under a [[ in a card's typing row while it stands (cardLinkShown): the row
// it is for and the card that row is on, the titles it offers, the one picked, what was typed
// after the brackets to find them and where they start, the element drawn, and the side of the
// line being typed it stands on, kept while it stays open on these brackets (cardLinkPlace)
interface CardLinkShown {
  ta: HTMLTextAreaElement;
  id: () => string | null;
  rows: { id: string; title: string }[];
  at: number;
  from: number;
  query: string;
  list: HTMLElement;
  side: "above" | "below" | null;
}

// one press on a card's title in a message, as a page hears it once it is done (cardLinkPressed):
// whether the card opened, why not when it did not ("keys", a click with a key held; "picked", a drag
// that picked some of the words; "page", a card the page could not open), the keys held (one of
// ctrl, meta, shift, alt, or several; "" for none) and whether a finger made the press
interface CardLinkPress {
  opened: boolean;
  why: "" | "keys" | "picked" | "page";
  keys: string;
  finger: boolean;
}

// the cards a window has shown, for back and forward (cardTrailAdd): the steps, oldest first,
// each a card's id, and the one the window stands on, -1 while there are none
interface CardTrail {
  steps: string[];
  at: number;
}

// what a page tells handMadeMoved about itself (handMadeView): the cards on screen, and its
// own test for words a card holds that card-logic.js cannot see
interface HandMadeView {
  shown: () => string[];
  more: (id: string) => boolean;
}

// "Report to developer" (card-logic.js): what failed, as a place hands it in (step, where;
// reason, what the person saw; error, the raw error; lines, the last lines of the step's
// output); what the board answered a report, its properties as they go and, on a send,
// whether it went; the sheet that shows it, one at a time; and an agent that stopped
// unexpectedly, as a reading carries it (crashes, _crash_reading in server.py)
interface ReportFieldsIn {
  step: string;
  reason?: string;
  error?: string;
  lines?: string | string[];
}
interface ReportAnswer {
  ok: boolean;
  report?: Record<string, string> | null;
  error?: string;
}
interface ReportSheet {
  close: () => void;
  id: string;
  root: HTMLElement;
}
interface CrashNotice {
  id: number;
  box: string;
  project: string;
  restartable: boolean;
  text: string;
  report: ReportFieldsIn;
}
// what a page's cover for the board restarting is made with (restartCover's o): the
// element it goes in, the tab's key for the mark the page last reloaded for, what holds
// the page's reload onto new files back, whether another screen of the page's own stands
// for the restart now, what it does just before, and the reload, which may answer false, as a
// promise, when the page could not be had and a later try is wanted
interface RestartCoverOptions {
  root: HTMLElement;
  kept: string;
  typing: () => boolean;
  held?: () => boolean;
  back?: () => boolean;
  leaving?: () => void;
  reload: () => void | Promise<boolean>;
}
interface HoldBox {
  ta: HTMLTextAreaElement;
  text: string;
  start: number;
  end: number;
  dir: "forward" | "backward" | "none";
}
// the frame that had the focus when the hold began, the cover the focus was given to, and the
// element of the frame (of this origin) that had it, with its selection
interface HoldFrame {
  frame: HTMLElement;
  cover: HTMLElement;
  inner: { el: HTMLElement; start: number | null; end: number | null } | null;
}
// what the page tells the hold behind a cover once (coverHold.page): the reply box that has the
// caret, and how to end a listening as letting go ends it. both are the page's to say
interface CoverHoldPage {
  box?: () => HTMLTextAreaElement | null;
  quiet?: () => void;
}
// the page held behind the covers that stand (makeCoverHold): a cover turns it on for itself with a
// name (on) and off again (off); the page is free only when no cover holds. own runs a change the
// page makes itself with the browser's own typing, which the hold lets through
interface CoverHoldApi {
  page(o: CoverHoldPage): void;
  on(who: string, cover: HTMLElement | null): void;
  off(who: string): void;
  own<T>(fn: () => T): T;
  held(): boolean;
}
// the cover for its page (restartCover): what each reading says handed to it, a reply
// box listening or done, a reload that waited tried again, and where the reload stands
interface RestartCoverApi {
  away(): void;
  longAway(): boolean;
  answered(run: string | null | undefined): void;
  codeSeen(mark: string | null | undefined): void;
  listens(on: boolean): void;
  retry(): void;
  recheck(): void;
  reloading(): boolean;
  waiting(): boolean;
  listening(): boolean;
  root: HTMLElement;
}

// the sound a card's finished work asks for (alertRings, alertLoudest): its level, and what a
// page remembers between readings so a ring plays once. at is the board's clock
type AlertLevel = "gentle" | "attention" | "urgent";
interface AlertSeen {
  first: boolean;
  at: Map<string, number>;
  clock: number;
}
// one note of a sound: its semitone on the keyboard, its pitch, its start in seconds, its
// loudness, its attack, its length and its partials, each [frequency ratio, level, length ratio]
type AlertPartial = [number, number, number];
interface AlertNote {
  m?: number;
  f: number;
  t: number;
  peak?: number;
  attack?: number;
  len?: number;
  partials?: AlertPartial[];
}
// one level of a set: its steps above the root and when each starts, how long they ring, how
// loud, and how the last one rings (alertNotes)
interface AlertStep {
  s: number;
  t: number;
  last?: boolean;
}
interface AlertLevelSet {
  desc: string;
  notes: AlertStep[];
  ring: number;
  lastLen?: number;
  lastOnly?: boolean;
  attack: number;
  peak: number;
  partials: AlertPartial[];
}
interface AlertSet {
  id: string;
  name: string;
  root: number;
  shifts: number[];
  levels: Record<AlertLevel, AlertLevelSet>;
}
// the sliders of a set (ALERT_TUNE)
interface AlertTune {
  pitch: number;
  speed: number;
  ring: number;
  volume: number;
  step: number;
}

// what was done to a card the board has not made yet, kept with the page until it is (standHold,
// card-logic.js): a Done, a pin or a flag, and the name typed, or the made-up name shown when the naming
// was walked away from (madeUp: the board is asked to give that one, madeUpName)
type StandLater = { kind: "close" | "flag" | "pin"; id: string; args: (string | boolean)[] };
type StandKept = { name?: string; madeUp?: boolean; later?: StandLater[] };
// what the page that draws the stand-ins hands card-logic.js (standHooks): drop a stand-in left empty, draw the
// name typed in one on its ticket, and say whether messages typed to a card are still going up
type StandHooks = { drop?: (stand: string) => void; named?: (stand: string, name: string) => void; busy?: (real: string) => boolean };

// the veil over a project that is opening (veilBegin, card-logic.js). what has happened so far, in
// milliseconds from the moment the veil came up: when each step began (at[0] is 0), when the last step was
// done and the new board drawn under the veil, and when the run was cut short (a refusal, a failure)
interface VeilRun {
  steps: number;
  at: number[];
  ready: number | null;
  left: number | null;
}
// what the veil shows at a moment (veilFrame): its words, whether they are the last ones, how far the bar
// has to go (0 to 1), how strong the veil and its words are (0 to 1), how white the veil is (0 to 1),
// whether the run is over and the veil going out, and whether it has left
interface VeilFrame {
  words: string;
  ready: boolean;
  bar: number;
  veil: number;
  text: number;
  wash: number;
  out: boolean;
  done: boolean;
}
// the veil's drawing: what a frame is painted on, and the taking away of it
interface VeilParts {
  paint(f: VeilFrame & { bar: number }): void;
  remove(): void;
}
// what a veil runs on, so a test runs it on a clock of its own: the time, a frame and a later moment,
// whether the page reduces motion or is hidden, and the parts it is drawn on
interface VeilHost {
  now(): number;
  frame(go: () => void): unknown;
  unframe(id: unknown): void;
  later(go: () => void, ms: number): unknown;
  unlater(id: unknown): void;
  still(): boolean;
  hidden(): boolean;
  make(): VeilParts;
}
// what a page tells the veil as the project opens (veilBegin): the step it has reached, the new board drawn
// and the project standing, and the end of it all, which is safe to say more than once
interface VeilHandle {
  step(n: number): void;
  ready(): void;
  end(): void;
}

// a small notice (showNotice): its kind, what is asked for, and what is on show
type NoticeKind = "err" | "warn" | "ok";
interface NoticeAsk {
  text: string;
  kind: NoticeKind;
  report: ReportFieldsIn | null;
  source: string;
  // what the notice's Undo button does, when it has one
  undo?: (() => void) | null;
}
interface NoticeShown extends NoticeAsk {
  wrap: HTMLElement;
  box: HTMLElement;
  stay: number;
  timer: number;
  gone: number;
  leaving: boolean;
  // held under a pointer or finger: its time to hide waits (left, ms) and carries on at let go
  held: boolean;
  left: number;
  // when its time to hide runs out, as Date.now() says
  due: number;
}
