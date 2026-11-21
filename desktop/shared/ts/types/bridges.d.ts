// what each of the app's preloads gives its page across the context bridge
// (desktop/electron/src/*/ *-preload.js), as the page reads it from window, and the
// terminal's key table, which the terminal page and an engine's main process both
// read (terminal/keys.js). global, types only

// the find field's bridge (find/find-preload.js)
interface FacilitatorFind {
  find: (text: string, forward?: boolean) => void;
  close: () => void;
  onResult: (listen: (result: { active: number; matches: number }) => void) => void;
  onOpen: (listen: (opened: { text?: string } | null) => void) => void;
}

// a failure report as a page of the app shows it before it goes, its properties in order,
// and what its send came to (failure-report.js in the main process)
type ReportPreview = Record<string, string>;
type ReportOutcome = { ok: boolean; error?: string };

// the status page's bridge (status/status-preload.js): Try again, and the report of the
// failure on show, seen first (null when there is none) and sent
interface FacilitatorStatus {
  retry: () => void;
  reportPreview: () => Promise<ReportPreview | null>;
  reportSend: () => Promise<ReportOutcome | null>;
}

// the setup page's bridge (setup/setup-preload.js): the installer's window. start asks
// the app to run the installer once the page has its size; write sends keys, resize
// the new size; again runs the installer again after it stopped; close puts the box away (only the
// phone's steps, "Set up your phone", have one: the page says so in its query, mode=phone, and the steps' end
// well comes as finished, with the word of the button that closes); on hears the
// installer's output and how it ended, with the button's words when it stopped. where the
// installer ended with an agent left to sign in, the page's second box is the sign-in's: the
// app says to open it (the words at its top and the button's) and the page slides it in and
// asks to start the program once it is in place and sized (signInStart); the program's output
// comes as signin-data, its end as signin-end (the done line, or the failure line with the
// button that runs it again, and, where another chosen agent remains, the question whether to
// continue without this one, with its two answers); signin-reset empties the box for
// the next agent or for another run; signin-close slides it out, and the page says when it has
// (signInClosed). keys, the new size, the button and the question's Yes go back through
// signInWrite, signInResize, signInAgain ("Open the page again" and "Try again") and signInSkip
type SignInBox = { title: string; lines: string[]; button: string; close?: string };
type SignInAsk = { question: string; yes: string; no: string };
type SetupMessage =
  | { type: "data"; text: string }
  | { type: "clear" }
  | { type: "stopped"; button: string; report?: boolean }
  | { type: "finished"; button: string }
  | ({ type: "signin-open" } & SignInBox)
  | ({ type: "signin-reset" } & SignInBox)
  | { type: "signin-data"; text: string }
  | { type: "signin-end"; ok: boolean; line: string; button?: string; ask?: SignInAsk }
  | { type: "signin-close" };
interface FacilitatorSetup {
  start: (size: { cols: number; rows: number }) => Promise<boolean>;
  write: (text: string) => void;
  resize: (cols: number, rows: number) => void;
  again: (size: { cols: number; rows: number }) => void;
  reload: () => void;
  close: () => void;
  open: (url: string) => void;
  on: (listen: (message: SetupMessage) => void) => void;
  reportPreview: () => Promise<ReportPreview | null>;
  reportSend: () => Promise<ReportOutcome | null>;
  signInStart: (size: { cols: number; rows: number }) => Promise<boolean>;
  signInWrite: (text: string) => void;
  signInResize: (cols: number, rows: number) => void;
  signInAgain: (size: { cols: number; rows: number }) => void;
  signInSkip: () => void;
  signInClosed: () => void;
}

// the board's page's bridge for signing in again from Settings, in the agent's row (board/board-preload.js,
// settings-sign-in.js): it is on facilitatorApp.signIn in the Mac app's board window only. assets gives the
// files the page draws the box with once, as text (xterm's script and sheet, the shared box's, and the
// layout numbers: SIGN_IN_LAYOUT), null where one cannot be read; begin presses Sign in for an agent
// ("ok": it is signed in already, "busy": another sign-in runs, "refused": not an agent, "opening": the
// box is told to open, as signin-open); start asks for the program once the row has opened and the box
// knows its size; write, resize, again ("Open the page again", "Try again"), stop (the x, Settings
// closing) and closed (the row has shrunk after the done line) go to the runner; open is a link pressed in
// the box; on hears the one stream of messages, the same shapes as the setup page's (signin-open,
// signin-reset, signin-data, signin-end, signin-close)
interface SignInAssets {
  xtermJs: string;
  xtermCss: string;
  boxJs: string;
  boxCss: string;
  layout: Record<string, unknown>;
}
interface FacilitatorSignIn {
  assets: () => Promise<SignInAssets | null>;
  begin: (name: string) => Promise<"ok" | "busy" | "opening" | "refused">;
  start: (size: { cols: number; rows: number }) => Promise<boolean>;
  write: (text: string) => void;
  resize: (cols: number, rows: number) => void;
  again: (size: { cols: number; rows: number }) => void;
  stop: () => void;
  closed: () => void;
  open: (url: string) => void;
  on: (listen: (message: SetupMessage) => void) => void;
}

// a shell as the engine started it for the terminal page
interface TerminalStarted {
  id: number;
  lane: string;
  folder: string;
  shell: string;
}

// one message from the engine to the terminal page (desktop/shared/README.md, The terminal)
type TerminalMessage =
  | { type: "data"; id: number; data: string }
  | { type: "exit"; id: number; code: number; signal: number }
  | { type: "project"; lane: string; name: string; folder: string; server?: string; visible: boolean }
  | { type: "title"; id: number; process: string }
  | { type: "command"; name: string; width?: number; height?: number; on?: boolean; points?: number; to?: number; ms?: number };

// the terminal page's bridge (terminal/terminal-preload.js); expand, resizePanel and
// bell are an engine's to give or leave out
interface FacilitatorTerminal {
  start: (request: { lane?: string; cols?: number; rows?: number }) => Promise<TerminalStarted>;
  write: (id: number, text: string) => void;
  resize: (id: number, cols: number, rows: number) => void;
  close: (id: number) => Promise<boolean>;
  hide: () => void;
  expand?: () => void;
  resizePanel?: (dy: number) => void;
  bell?: () => void;
  on: (listen: (message: TerminalMessage) => void) => void;
}

// where the board's page draws the terminal's glass (board/board-preload.js), as the
// main process tells it (terminal-panel.js): the panel's place in the window's points,
// its corner and the page's zoom, and for a fade the strength it goes to over fade ms
// (the two always together); or nothing shown while the panel is away
type TerminalGlass = ({ shown: false } | { shown: true; x: number; y: number; width: number; height: number; radius: number; zoom: number }) &
  { opacity?: number; fade?: number };

// what the board's page sends the app to share: pictures, read into bytes
// (board/board-preload.js, pure/share.js)
interface ShareRequest {
  files: { name: string; type: string; bytes: Uint8Array }[];
}
// the board preload's way to the app's share menu, from the page's own world
type ShareSend = (request: ShareRequest) => Promise<unknown>;
// the script the board preload runs in the page's own world: it is given the way to
// the share menu, and puts navigator.share and navigator.canShare on the page
interface ShareScript {
  args: [ShareSend];
  func: (send: ShareSend) => void;
}

// a key event in either shape keys.js reads: a page's KeyboardEvent (metaKey, ctrlKey)
// or electron's before-input-event input (meta, control)
interface TerminalKeyEvent {
  code?: string;
  metaKey?: boolean;
  meta?: boolean;
  shiftKey?: boolean;
  shift?: boolean;
  ctrlKey?: boolean;
  control?: boolean;
  altKey?: boolean;
  alt?: boolean;
}
// one row of the key table: the command, the key's code, and meta, shift and control
type TerminalKeyRow = [name: string, code: string, meta: boolean, shift: boolean, ctrl: boolean];
// the key table (terminal/keys.js): window.facilitatorTerminalKeys on the page, its
// module.exports for an engine
interface FacilitatorTerminalKeys {
  TABLE: TerminalKeyRow[];
  commandFor: (e: TerminalKeyEvent | null | undefined) => string | null;
}

interface Window {
  facilitatorFind: FacilitatorFind;
  facilitatorSetup: FacilitatorSetup;
  facilitatorStatus: FacilitatorStatus;
  facilitatorTerminal: FacilitatorTerminal;
}
// the key table on the terminal page, put on the global object by keys.js itself
declare var facilitatorTerminalKeys: FacilitatorTerminalKeys;
