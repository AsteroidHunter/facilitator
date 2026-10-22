// the globals of the vendored xterm.js bundles the terminal page loads before its
// own script (terminal/vendor/xterm.js 6.0.0 and addon-fit.js 0.11.0), typed by the
// npm packages they were built from, which tools/typescript installs for their types
// alone (their bundles are the vendored files byte for byte). global, types only
declare var Terminal: typeof import("@xterm/xterm").Terminal;
declare var FitAddon: typeof import("@xterm/addon-fit");
