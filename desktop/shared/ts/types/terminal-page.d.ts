// shapes the terminal panel's page (terminal/terminal.js) keeps to itself: its tabs
// and the projects they are grouped by, what a command from the engine carries beside
// its name, and what the page gives a test. global, types only

// one tab: its shell's id (null until the engine answers its start), its xterm and fit
// addon (null until the face is known and the tab opened), its screen and its pill
// (null until the tab bar first shows it), and where it stands
interface TerminalTab {
  id: number | null;
  lane: string;
  folder: string;
  shell: string;
  process: string;
  title: string;
  term: import("@xterm/xterm").Terminal | null;
  fit: import("@xterm/addon-fit").FitAddon | null;
  el: HTMLElement;
  button: HTMLElement | null;
  opened: boolean;
  ended: boolean;
  closing: boolean;
  cols: number;
  rows: number;
}

// a project's tabs (groups, by lane): its words, its folder, the server its folder is
// on (empty when this Mac), its tabs and the one shown
interface TerminalGroup {
  lane: string;
  name: string;
  folder: string;
  server: string;
  tabs: TerminalTab[];
  active: TerminalTab | null;
}

// the project the engine shows (desktop/shared/README.md, The terminal)
type TerminalProject = Extract<TerminalMessage, { type: "project" }>;

// a command's options from the engine; a key's command carries none
type TerminalRunOptions = Partial<Omit<Extract<TerminalMessage, { type: "command" }>, "type" | "name">>;

// an element whose listener names its event by a type argument: the glass press's
// pointer down, which reads its target as an element, as a pointer event's always is
interface NamedEventListeners {
  addEventListener<E extends Event>(type: string, listener: (this: HTMLElement, ev: E) => unknown,
                                    options?: boolean | AddEventListenerOptions): void;
}

// the overview ruler's options, whose width the page reads (fitTo)
type TerminalRulerOptions = import("@xterm/xterm").IOverviewRulerOptions;

// what a test reads and does on the page (window.facilitatorTerminalPage): the same
// things a person sees and types
interface FacilitatorTerminalPage {
  state: () => object;
  lines: (options?: { id?: number | null; count?: number }) => string[];
  type: (text: string) => boolean;
  selection: () => string;
  run: (name: string, message?: TerminalRunOptions) => void;
}

interface Window {
  facilitatorTerminalPage: FacilitatorTerminalPage;
}
