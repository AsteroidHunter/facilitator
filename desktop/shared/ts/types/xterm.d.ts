// the globals of the vendored xterm.js bundles the terminal page loads before its
// own script (terminal/vendor/xterm.js 6.0.0 and addon-fit.js 0.11.0), typed by the
// npm packages they were built from, which tools/typescript installs for their types
// alone (their bundles are the vendored files byte for byte). global, types only
declare var Terminal: typeof import("@xterm/xterm").Terminal;
declare var FitAddon: typeof import("@xterm/addon-fit");

// the cell size xterm's renderer keeps, which its fit addon reads and the page reads
// too, to count the cells of a page nobody sees (terminal.js, fitTo): xterm's own
// insides, which its published types leave out
declare module "@xterm/xterm" {
  interface Terminal {
    _core: { _renderService: { dimensions: { css: { cell: { width: number; height: number } } } } };
  }
}
