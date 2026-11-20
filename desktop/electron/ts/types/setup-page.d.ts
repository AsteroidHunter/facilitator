// the first-open page's view of the vendored xterm.js and its fit add-on, which it loads
// from the app's own files (setup/setup.ts). global, types only
interface SetupTerminal {
  cols: number;
  rows: number;
  open: (element: HTMLElement) => void;
  resize: (cols: number, rows: number) => void;
  // done, where given, is called once the text (and all written before it) has been drawn into the buffer
  write: (text: string, done?: () => void) => void;
  options: { lineHeight: number; fontSize: number };
  _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } };
  reset: () => void;
  focus: () => void;
  onData: (listen: (text: string) => void) => void;
  buffer: { active: { length: number; viewportY?: number; getLine: (row: number) => { isWrapped: boolean; translateToString: (trim: boolean) => string } | undefined } };
  onScroll?: (listen: () => void) => void;
  scrollToTop: () => void;
  scrollToLine: (line: number) => void;
  registerLinkProvider: (provider: SetupLinkProvider) => void;
}
// a link provider for text addresses the program printed plainly (xterm.js's ILinkProvider): given
// a buffer line (counted from 1), it hands back the links on it, each with its range in cells
// (counted from 1) and what to do when it is clicked
interface SetupLink {
  range: { start: { x: number; y: number }; end: { x: number; y: number } };
  text: string;
  activate: (event: MouseEvent, text: string) => void;
}
interface SetupLinkProvider {
  provideLinks: (line: number, callback: (links: SetupLink[] | undefined) => void) => void;
}
declare var Terminal: new (options: object) => SetupTerminal;


// the sign-in box's layout and motion constants as the page is handed them in its query (the
// app's SIGN_IN_LAYOUT, pure/setup.js)
interface SetupLayout {
  PAIR_GAP_PX: number;
  SLIDE_MS: number;
  SLIDE_EASE: string;
  ENTER_FROM: "right-edge" | "below";
  FADE_MS: number;
  PAIR_MIN_BOX_PX: number;
  DONE_HOLD_MS: number;
  BAR_PX: number;
  FADE_UNDER_BAR_PX: number;
  BOX_PAD: SetupBoxPad;
}

// one terminal of the page in its box (setup/sign-in-box.ts, makeBox): xterm, the cell count that fills
// the box, its lines as text, the word wrapper text goes through, and a note that its size is known
interface SetupBox {
  term: SetupTerminal;
  box: HTMLElement;
  refit: () => boolean;
  lines: () => string[];
  wrap: { write: (text: string) => void; reset: () => void };
  told: () => void;
  // the room the text block keeps inside the box: above it, at the least at each side, and below it
  pad: SetupBoxPad;
}
// what a terminal in its box tells the page that makes it (makeBox), and the room its text block has
interface SetupBoxTell {
  size: (cols: number, rows: number) => void;
  keys: (text: string) => void;
  open: (uri: string) => void;
  redraw?: () => void;
  fitted?: (side: number) => void;
}
interface SetupBoxPad { top: number; side: number; foot: number }
interface SignInBoxOptions {
  open: (uri: string) => void;
  keys: (text: string) => void;
  size: (cols: number, rows: number) => void;
  press: (size: { cols: number; rows: number }) => void;
  close?: () => void;
  layout: { BAR_PX: number; FADE_UNDER_BAR_PX: number; BOX_PAD: SetupBoxPad };
}
// the sign-in box as the shared module makes it (sign-in-box.ts, signInBox)
interface SignInBoxHandle {
  frame: HTMLElement;
  bar: HTMLElement;
  acts: HTMLElement;
  button: HTMLButtonElement;
  box: SetupBox;
  draw: (words: SignInBox) => void;
  write: (text: string) => void;
  end: (message: { ok: boolean; line: string; button?: string }, focus?: boolean) => void;
  focus: () => void;
  refit: () => boolean;
  lines: () => string[];
  title: () => string;
}
// what sign-in-box.js puts on window for the pages that show the box
interface FacilitatorSignInBoxApi {
  SYSTEM_MONO: string;
  THEME: Record<string, string>;
  wrapper: (columns: () => number, out: (text: string) => void) => { write: (text: string) => void; reset: () => void };
  makeBox: (box: HTMLElement, tell: SetupBoxTell, pad?: SetupBoxPad) => SetupBox;
  addressLinks: (term: SetupTerminal, open: (uri: string) => void) => void;
  focusRing: (element: HTMLElement) => void;
  marked: (line: string) => string;
  signInBox: (host: HTMLElement, options: SignInBoxOptions) => SignInBoxHandle;
}
interface Window {
  FacilitatorSignInBox: FacilitatorSignInBoxApi;
}
// the sign-in box's parts on the setup page: the shared box in its host, the pair that holds both
// boxes, the install box's wrapper, its own wrapper (which slides), and the row asked in place of the
// box's button after a failure: the question whether to continue without that agent, with Yes and No
interface SignBox {
  box: SignInBoxHandle;
  pair: HTMLElement;
  install: HTMLElement;
  wrap: HTMLElement;
  ask: HTMLElement;
  question: HTMLElement;
  yes: HTMLButtonElement;
  no: HTMLButtonElement;
}

// xterm's buffer as the phone's code centring reads it: the cells of a row, with their characters and background modes
interface InkCell { getChars(): string; getBgColorMode(): number; getWidth(): number }
interface InkBuffer { length: number; viewportY: number; getNullCell(): InkCell; getLine(row: number): { getCell(x: number, into: unknown): InkCell | undefined } | undefined }
