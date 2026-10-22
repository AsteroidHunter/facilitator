// shapes the terminal panel's page (terminal/terminal.js) keeps to itself: what a
// command from the engine carries beside its name, and what the page gives a test.
// global, types only

// a command's options from the engine (desktop/shared/README.md, The terminal); a
// key's command carries none
type TerminalRunOptions = Partial<Omit<Extract<TerminalMessage, { type: "command" }>, "type" | "name">>;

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
