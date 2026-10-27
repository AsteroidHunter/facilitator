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
}

// the card on screen's magic box in the drawer (PB): its element and view, the card and
// revision it shows, the last fetch asked, each card's fetch, whether it is drawn, whether
// it is held to come out once it can, the fetch the cards beside it wait for, the picture
// on show, and around its expanding: its move on the way, its foot in the drawer, the
// focus it goes back to and the one the press came from, the shade and its timer, and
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
  view?: MagicView;
  seen?: MagicPicture | null;
  move?: Animation | null;
  foot?: number;
  bigFrom?: Element | null;
  pressFrom?: Element | null;
  shade?: HTMLElement;
  shadeDown?: number;
  cap?: number;
  // its two buttons' moves, beside the box's own (phoneMagicMove)
  moveParts?: Animation[];
}

// a change the ticket drawer's observer hears (the MutationObserver on tickets): a change
// to an element's children or to its class, so always on an element, since the drawer's
// elements are what it watches, with their children and their class alone
interface DrawerChange extends MutationRecord {
  readonly target: Element;
}

// the phone's magic box as one frame of its move between the drawer and the whole screen
// (phoneMagicNow, phoneMagicTravel): its rectangle, its corner, its edge line's colour and
// its padding, where its two buttons stand, and the share of the whole time the next move
// takes (phoneMagicMoveStop)
interface PhoneMagicFrame {
  box: { left: string; top: string; width: string; height: string; borderRadius: string; borderColor: string; paddingTop: string; paddingBottom: string };
  grow: { left: string };
  close: { left: string };
  part?: number;
}
