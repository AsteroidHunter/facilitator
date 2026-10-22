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

// one of the profile's questions (QUESTIONS): the field it fills, what it asks, the
// word for its answer, what it says to an empty answer, its check, and a note under it
interface Question {
  field: string;
  ask: string;
  noun: string;
  empty: string;
  check?: (value: string) => string;
  note?: string;
}

// the magic box beside the phone app's card (BOX): the box, the line to its card, its
// bar, its body and the photo in it
interface OnboardingBox {
  el: HTMLElement;
  line: HTMLElement;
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
declare function sentMarkAct(el: CardParts, op?: string, act?: string): void;
