// the onboarding page's own shapes (onboarding.html), and the signatures of its stand-ins
// for what card-logic.js calls on the board's page. global, types only

// one key of the drawn keyboard (KB_ROWS): its name, its width in keys, the words or
// letters it wears and on which side, its arrow, and a key that shares its column
// with the next, half its height
interface KeyCap {
  k: string;
  w?: number;
  word?: string;
  a?: string;
  fk?: string;
  main?: string;
  letter?: string;
  sym?: string;
  arrow?: string;
  half?: string;
  sameColumn?: boolean;
}
// one row of the drawn keyboard; fn is the row of function keys
interface KeyRow {
  fn?: boolean;
  keys: KeyCap[];
}

// a field of the profile a question fills (QUESTIONS, profile)
type ProfileField = "name" | "email" | "work";
// one of the profile's questions (QUESTIONS): the field it fills, what it asks, the
// word for its answer, what it says to an empty answer, its check, a note under it, and
// the choices a question may give (readAnswer), which none gives now
interface Question {
  field: ProfileField;
  ask: string;
  noun: string;
  empty: string;
  check?: (value: string) => string;
  note?: string;
  choices?: string[];
}

// the magic box beside the phone app's card (BOX): the box, the line to its card (an svg
// in the markup, #mbline), its bar, its body and the photo in it
interface OnboardingBox {
  el: HTMLElement;
  line: Element;
  bar?: HTMLElement;
  body?: HTMLElement;
  photo?: HTMLImageElement;
}

// where the onboarding's caret stands (fieldCaret, titleCaret): as the board's, with no
// scale of its own, and whether it stands in a card's title
interface OnboardingCaret extends Omit<CaretBox, "scaleX"> {
  title: boolean;
}

// the onboarding's stand-in for compose-format.js, which it does not load: the two
// answers card-logic.js asks of it here; the rest card-logic.js reaches only on a page
// that loads the composer
type ComposeStandIn = Pick<ComposeFormatApi, "focused" | "fieldOf"> & Partial<ComposeFormatApi>;

// the board's mark on a send that did not get through (sentMarkAct): the onboarding's
// stand-in takes the card's parts, the message's operation and the act, and does nothing
declare function sentMarkAct(el: Partial<CardParts>, op?: string, act?: string): void;

// whether a card's typing box has words speech to text still holds (draftHeld): the onboarding
// has no speech to text, and card-logic.js asks only where the page defines this
declare function speechHeard(id: string): boolean;

// the answers, held in the page until they are saved (profile, window.onboardingProfile):
// the three the questions fill, and the time zone read off the machine
interface OnboardingProfile {
  name: string | null;
  email: string | null;
  work: string | null;
  timeZone: string | null;
}

// one of the onboarding's cards (CARDS): its id and title, and what it holds: the
// onboarding card's questions, a 101 card's words and its key to go on, and whether it
// is the last card
interface OnboardingSpec {
  id: string;
  title: string;
  questions?: Question[];
  say?: string;
  next?: string;
  closing?: boolean;
}
// a reply of the onboarding card and the messages it answered (a page's meta, answer):
// the board's batch (AnsweredMeta), each message with its words alone
interface OnboardingMeta {
  id: string;
  answered: { text: string }[];
}
// one page of the onboarding card's history (card.pages): the field its question fills,
// null on the last page, which asks nothing; what it says of the answer before it; and
// the reply it is
interface OnboardingPage {
  field: ProfileField | null;
  head: string | null;
  meta: OnboardingMeta | null;
}
// a new answer as the card's pass over it reads it (land, card.held), as the board's
// reading of a card (apply in index.html): the card, the reply and the messages it
// answered, and what is done once it has landed
interface OnboardingLanding {
  id: string;
  replyKind: string;
  replyId: string;
  answered: { text: string }[];
  after: (() => void) | null;
}
// a card's parts as the onboarding builds them (makeCard): the board's, with the top bar,
// the bar's hint, the note under the reply and the history's marks it always makes
type OnboardingParts = CardParts & Required<Pick<CardParts, "topbar" | "barHint" | "metaNote" | "histctl">>;
// one card of the run (cards): its words and its parts, the messages sent and not yet
// answered, the frame of the answer's wait, an answer held back, its replies and its
// pages, and the line a refused send is asked again with and the page it is on
interface OnboardingCard {
  spec: OnboardingSpec;
  el: OnboardingParts;
  pending: SentItem[];
  replyTimer: number;
  held: OnboardingLanding | null;
  // a new answer held until a merge of the waiting bubbles has ended (land, turnAgain)
  waiting?: OnboardingLanding | null;
  replies: number;
  pages: OnboardingPage[];
  asking: string | null;
  askingAt: number | null;
}
// the onboarding card's older pages as the board's history keeps them (keepHistory, in
// histCache): each page's words, oldest first, with each one's reply, or nothing for a
// page that has none
type OnboardingHistory = string[] & { meta?: (OnboardingMeta | Record<string, never>)[] };

// the reading the ticket list is drawn from (paintTicketPane): the board's carries each
// lane's agent, the onboarding's none
type TicketPaneState = HostState & { agents?: Record<string, LaneAgent> };
// a section of the ticket list (tickBands): the depth of its foot's fade, beside its
// head's (_fade, _up)
interface TicketPane extends HTMLElement {
  _down?: number;
}
// a node of a card's words that the code reads as text once it has asked its node type
// (seatGhost, advanceOf): a text node has words and a length
type MaybeText = Node & Partial<Pick<CharacterData, "data" | "length">>;
// a key's name in a card's words, walked back through its siblings (chipKeys): what
// stands between two keys may be a text node, with words of its own
interface WordNode extends Node {
  readonly previousSibling: (WordNode & ChildNode & { readonly data?: string }) | null;
}
// the element a nudge plays on (nudge): the title, the reply box or the bar's hint, with
// the timer that ends it
type Nudged = HTMLElement & { nudgeTimer?: number };
// a font's measures as the onboarding's caret reads them (fmetrics): as the board's,
// with no line box
type OnboardingFontMetrics = Omit<FontMetrics, "boxH">;
// the field the block caret stands in (cur): the reply box or the title, of which only
// the first has a selection and a value
type CaretHost = HTMLElement & Partial<Pick<HTMLTextAreaElement, "selectionStart" | "selectionEnd" | "value">>;
