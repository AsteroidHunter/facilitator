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
// it may still be a tap)
interface PictureTouch {
  pinch: boolean;
  spread?: number;
  mid?: ScreenPoint;
  from?: PictureRect;
  start?: ScreenPoint;
  last?: ScreenPoint;
  tap?: boolean;
}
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
// card's picture and its large copy, the layer and veil they stand in, where it
// rests and where it is now, where the focus goes back to, and its animations
interface CardPictureView {
  img: HTMLImageElement;
  big: HTMLImageElement;
  layer: HTMLElement;
  veil: Element;
  to: PictureRect;
  at: PictureRect;
  back: HTMLElement | null;
  closing: boolean;
  touch: PictureTouch | null;
  drag: PictureDrag | null;
  tapped: PictureTap | null;
  pinch?: number | null;
  grow?: Animation;
  opening?: Animation;
  dim?: Animation;
}

// the field a drop lands in (installCardPageGuard): a text field, which may be disabled
// or read only, an editable element or the editor's content, which are neither
type DropField = Node & Partial<Pick<HTMLInputElement, "disabled" | "readOnly">>;

// one message on a card's sent panel (sentLaunch, sentItems): its words, its stage on
// the way, its operation id, when it was sent and by which route, where it stands with
// the agent, and on the onboarding the profile field it answers
// one of the settings sheet's three lights (settingsLights): the red one a button that
// closes the sheet, the other two plain marks
type SettingsLight = HTMLElement & Partial<Pick<HTMLButtonElement, "type">>;
// a card's answered panel (answeredPanel), and a sent bubble made of one (sentBubble):
// the room it tells when its size changes and the watch that tells it, and for a sent
// bubble the messages it holds and its way to ask for the next merge
interface AnsweredPanel extends HTMLDivElement {
  answRoom?: (() => void) | null;
  answWatch?: ResizeObserver;
  sentMsgs?: unknown[];
  sentAgain?: () => void;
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

// the reply a card shows and the messages it was given (liveAnswered, histAnswered)
interface AnsweredMeta {
  id: string;
  answered: AnsweredMessage[] | null;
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
  escape: true;
  enter: true;
  unfold: true;
  advance: true;
  random: true;
  sectionChord: string;
  sectionKey: string;
  drawerSection: number;
  bubble: string;
  responseScroll: true;
}
// what cardShortcut recognized in a key: the action, and its value
type CardShortcutHit<A extends keyof CardShortcutValues = keyof CardShortcutValues> = { action: A; value: CardShortcutValues[A] };
// a page's answer to each card shortcut it takes, by the shortcut's action
// (dispatchCardShortcut): the key's event, aimed at the focused element or the body
type ShortcutActions = {
  [A in keyof CardShortcutValues]?: (e: Targeted<KeyboardEvent, HTMLElement>, shortcut: CardShortcutHit<A>) => unknown;
};

// two sent bubbles merging into one (sentMove): the earlier bubble and the later, the
// panels it moves, where it stands, its timers, and the shifts it made
interface SentMergeRun {
  a: HTMLElement;
  b: HTMLElement;
  panels: HTMLElement[];
  stage: string;
  timers: number[];
  shifts: unknown[];
}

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
  tries: unknown;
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
  // a widget's page (widgetNote): whether it has asked widget/ready, the record's
  // revision it was last told, when it last sent (the last minute's), its saves, and
  // the reading its asks share and whether a fresh one is on its way
  ready: boolean;
  wrev: number | null;
  sends: number[];
  save: MagicWidgetSave | null;
  reads?: Promise<{ status: number; body: MagicWidgetRecord | null }>;
  readAt?: number;
  reading?: boolean;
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
  placed?: () => void;
  moving?: () => boolean;
  openSite?: (url: string) => void;
  sized?: boolean;
  tall?: boolean;
  back?: () => void;
  create?: () => void;
  escape?: () => void;
  key?: (key: { type: string; key: string; ctrlKey?: boolean; [k: string]: unknown }) => void;
  heard?: (tall: number, width: number) => void;
  pageHeight?: (width: number) => number;
  expand?: (back?: unknown) => boolean;
  // whether the person is at the box now, for a widget's message to be passed on
  atBox?: () => boolean;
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
  draw?: (box: MagicShown, seen?: MagicPicture | null) => void;
  pageScroller?: () => MagicScroller | null;
  want?: (room: { width: number; height: number }, scale?: number) => MagicWant | null;
  waiting?: () => boolean;
  expand?: (on: boolean) => void;
  solo?: (img: HTMLImageElement | null) => void;
  picture?: (img: HTMLImageElement, back?: unknown) => boolean;
  widget?: MagicWidget | null;
  widgetSync?: (magic: CardMagic | null | undefined) => void;
}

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
  picked?: () => unknown;
  type?: (q: string) => void;
  move?: (step: number) => void;
  point?: (at: number) => void;
  settle?: (told: (picked: unknown) => void) => void;
  halt?: () => void;
}
// what a card search is made with: the page's fetch, the lane it keeps to, a timer, and
// who is told of a change (cardSearch)
interface CardSearchOptions {
  ask: (url: string, signal?: AbortSignal) => Promise<{ status: number; body: unknown }>;
  lane?: string | null;
  later?: (fn: () => void, ms: number) => number;
  cancel?: (id: number) => void;
  changed?: (s: CardSearchState) => void;
}
