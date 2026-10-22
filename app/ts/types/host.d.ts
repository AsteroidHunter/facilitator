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
  ta: HTMLTextAreaElement;
  send: HTMLElement;
  titleEl: HTMLElement;
  sun: HTMLElement;
  dock: HTMLElement;
  arc: HTMLElement;
  x: HTMLElement;
  pendwrap: HTMLElement;
  bottombar: HTMLElement;
  cardSpin: HTMLElement;
  histUp: HTMLElement;
  histDown: HTMLElement;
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
  sentItems: object[];
  // the row's own autosize and the send square's seat
  tick?: () => void;
  // the sent panel's room changed: the band is written again
  sentRoom?: () => void;

  // the board's and the onboarding's: the card's top bar and its history marks
  topbar?: HTMLElement;
  metaNote?: HTMLElement;
  histctl?: HTMLElement;
  hasHistory?: boolean;
  // the onboarding's
  barHint?: HTMLElement;
  // the phone's
  body?: HTMLElement;
  twin?: HTMLElement;
  // the board's and the phone's: the file input, the composer's handle and the tray
  clipfile?: HTMLInputElement;
  field?: ComposeField | null;
  tray?: HTMLElement;
  trayItems?: object[];
  trayHold?: unknown;
  // the board's: its line in the table of contents, its section, its worktree
  // picker and its history's version
  wstat?: HTMLElement;
  toc?: HTMLElement;
  tage?: HTMLElement | null;
  sec?: HTMLElement;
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
}

// every card's parts by its id (els)
type CardEls = Record<string, CardParts>;
