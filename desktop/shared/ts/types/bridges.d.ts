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

// the status page's bridge (status/status-preload.js)
interface FacilitatorStatus {
  retry: () => void;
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
  facilitatorStatus: FacilitatorStatus;
  facilitatorTerminal: FacilitatorTerminal;
  facilitatorTerminalKeys: FacilitatorTerminalKeys;
}
