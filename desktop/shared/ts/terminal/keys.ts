// the terminal's own keys, as Terminal.app has them, in one table both sides read:
// the terminal page (a script tag, facilitatorTerminalKeys) and an engine that takes
// the keys before the page does (electron's main process, require). a key is named by
// its physical code where a shift changes the character it types
(function (root: typeof globalThis) {
  "use strict";
  // [command name, code or key, meta, shift, ctrl]; alt never takes part, so an
  // option chord stays the shell's
  const TABLE: TerminalKeyRow[] = [
    ["new-tab", "KeyT", true, false, false],
    ["close-tab", "KeyW", true, false, false],
    ["clear", "KeyK", true, false, false],
    ["select-all", "KeyA", true, false, false],
    ["toggle", "KeyJ", true, false, false],
    ["next-tab", "BracketRight", true, true, false],
    ["previous-tab", "BracketLeft", true, true, false],
    ["next-tab", "Tab", false, false, true],
    ["previous-tab", "Tab", false, true, true],
    ["font-bigger", "Equal", true, false, false],
    ["font-bigger", "Equal", true, true, false],
    ["font-smaller", "Minus", true, false, false],
    ["font-reset", "Digit0", true, false, false],
  ];
  for (let n = 1; n <= 9; n++) TABLE.push(["select-" + n, "Digit" + n, true, false, false]);

  // a key event in either shape: a page's KeyboardEvent (metaKey, ctrlKey) or
  // electron's before-input-event input (meta, control); the command, or null
  function commandFor(e: TerminalKeyEvent | null | undefined): string | null {
    if (!e) return null;
    const meta = !!(e.metaKey || e.meta);
    const shift = !!e.shiftKey || e.shift === true;
    const ctrl = !!(e.ctrlKey || e.control);
    const alt = !!(e.altKey || e.alt);
    if (alt || (!meta && !ctrl)) return null;
    const code = e.code || "";
    for (const [name, want, m, s, c] of TABLE)
      if (code === want && meta === m && shift === s && ctrl === c) return name;
    return null;
  }

  const api: FacilitatorTerminalKeys = { TABLE, commandFor };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.facilitatorTerminalKeys = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
