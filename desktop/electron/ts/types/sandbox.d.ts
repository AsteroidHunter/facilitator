// what a sandboxed preload may require (src/*/*-preload.js): electron's renderer
// modules. the sandbox also gives events, timers and url, which no preload here uses.
// the preload project has no node types (sandbox-node stands in for the ones
// electron's types name), so a preload that reaches for anything else is a type
// error. global, types only
declare function require(id: "electron"): typeof import("electron/renderer");
