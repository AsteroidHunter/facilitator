// the first-open page's view of the vendored xterm.js and its fit add-on, which it loads
// from the app's own files (setup/setup.ts). global, types only
interface SetupTerminal {
  cols: number;
  rows: number;
  open: (element: HTMLElement) => void;
  resize: (cols: number, rows: number) => void;
  write: (text: string) => void;
  _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } };
  reset: () => void;
  focus: () => void;
  onData: (listen: (text: string) => void) => void;
  buffer: { active: { length: number; getLine: (row: number) => { isWrapped: boolean; translateToString: (trim: boolean) => string } | undefined } };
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
}

// one terminal of the page in its box (setup.ts, makeBox): xterm, the cell count that fills the
// box, its lines as text, the word wrapper text goes through, and a note that its size is known
interface SetupBox {
  term: SetupTerminal;
  box: HTMLElement;
  refit: () => boolean;
  lines: () => string[];
  wrap: { write: (text: string) => void; reset: () => void };
  told: () => void;
}
// the sign-in box's parts: its terminal, the pair that holds both boxes, the install box's wrapper, its own
// wrapper (which slides), the row under it with its button, and the row asked in its place after a failure:
// the question whether to continue without that agent, with Yes and No
interface SignBox {
  box: SetupBox;
  pair: HTMLElement;
  install: HTMLElement;
  wrap: HTMLElement;
  action: HTMLElement;
  button: HTMLButtonElement;
  ask: HTMLElement;
  question: HTMLElement;
  yes: HTMLButtonElement;
  no: HTMLButtonElement;
}
