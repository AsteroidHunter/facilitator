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
}
declare var Terminal: new (options: object) => SetupTerminal;

