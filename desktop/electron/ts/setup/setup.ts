// the first-open screen's page: the installer's output drawn by xterm.js in the box, keys
// sent back to it, and one button that appears only where the installer stopped, or where
// the page itself could not start. the installer's links (OSC 8) are handed to the app,
// which opens only the official install pages, in the browser. it speaks only to
// window.facilitatorSetup. xterm's files are named by the query (the app knows where it
// keeps them), and the version under the logo too
(() => {
  const query = new URLSearchParams(location.search);
  const vendor = (query.get("vendor") || "").replace(/\/?$/, "/");
  const bridge = window.facilitatorSetup;
  document.getElementById("homeversion")!.textContent = query.get("version") || "";
  (document.getElementById("xtermcss") as HTMLLinkElement).href = vendor + "xterm.css";
  const again = document.getElementById("again") as HTMLButtonElement;
  const action = document.getElementById("action")!;
  // what the button does: run the installer again, or load the page again when it could not start
  let press = () => {};
  again.addEventListener("click", () => {
    again.disabled = true;
    press();
  });

  const SYSTEM_MONO = 'ui-monospace, "SF Mono", Menlo, monospace';
  const THEME = {
    background: "#FFFFFF", foreground: "#211D17", cursor: "#211D17", cursorAccent: "#FFFFFF",
    selectionBackground: "#DCDCDC", selectionInactiveBackground: "#E6E4DF",
    black: "#211D17", red: "#A8442A", green: "#007200", yellow: "#8A6D1F",
    blue: "#3E5F8A", magenta: "#9A4E68", cyan: "#2E6E72", white: "#B9B2A6",
    brightBlack: "#75695A", brightRed: "#C2573A", brightGreen: "#007200", brightYellow: "#A88A2E",
    brightBlue: "#4F74A6", brightMagenta: "#B5647F", brightCyan: "#3E8C90", brightWhite: "#E6E2DA",
  };

  // the installer's words are put on lines by word, not by xterm's columns, which break a
  // line in the middle of a word. text goes through here on its way to the box: a word that
  // does not fit on what is left of the line begins the next one, the escape sequences that
  // colour it take no room, and a word longer than a line is left for xterm to break. the
  // last word of what has arrived waits a moment for its end, so a prompt that ends in a
  // space (nothing after it until a key is pressed) is shown whole
  function wrapper(columns: () => number, out: (text: string) => void) {
    let col = 0;          // the cells used on the line so far
    let word = "";        // the word being read, with any escape sequences in it
    let width = 0;        // its cells
    let gap = "";         // the spaces before it
    let escape = "";      // "", or what an escape sequence in progress is: esc, csi, osc
    let timer = 0;
    const release = () => {
      if (!word && !gap) return;
      // spaces at the end of a full line are left out: xterm would carry them to a line of their own
      if (!word) gap = gap.slice(0, Math.max(0, columns() - col));
      if (word && col > 0 && col + gap.length + width > columns() && width <= columns()) {
        out("\r\n");
        col = 0;
        gap = "";
      }
      out(gap + word);
      col += gap.length + width;
      gap = "";
      word = "";
      width = 0;
    };
    function feed(c: string) {
      if (escape) {
        word += c;
        if (escape === "esc") escape = c === "[" ? "csi" : c === "]" ? "osc" : "";
        else if (escape === "csi") { if (c >= "@" && c <= "~") escape = ""; }
        else if (c === "\x07" || c === "\\") escape = "";
      } else if (c === "\x1b") {
        word += c;
        escape = "esc";
      } else if (c === "\n" || c === "\r") {
        release();
        out(c);
        col = 0;
        gap = "";
      } else if (c === " ") {
        release();
        gap += c;
      } else if (c === "\b") {
        release();
        out(c);
        col = Math.max(0, col - 1);
      } else if (c === "\t" || c < " ") {
        release();
        out(c);
      } else {
        word += c;
        width += 1;
      }
    }
    return {
      write(text: string) {
        for (const c of text) feed(c);
        clearTimeout(timer);
        if (word || gap) timer = window.setTimeout(release, 30);
      },
      reset() {
        clearTimeout(timer);
        col = 0; word = ""; width = 0; gap = ""; escape = "";
      },
    };
  }

  function load(name: string) {
    return new Promise<void>((done, fail) => {
      const script = document.createElement("script");
      script.src = vendor + name;
      script.onload = () => done();
      script.onerror = () => fail(new Error(name));
      document.head.appendChild(script);
    });
  }

  async function main() {
    await load("xterm.js");
    const term = new Terminal({
      fontFamily: SYSTEM_MONO, fontSize: 17, lineHeight: 1.3, theme: THEME, cursorBlink: false, cursorStyle: "block",
      scrollback: 2000, minimumContrastRatio: 1, drawBoldTextInBrightColors: false, allowProposedApi: false,
      linkHandler: { activate: (event: MouseEvent, uri: string) => bridge.open(uri) },
    });
    const box = document.getElementById("term")!;
    term.open(box);
    let sent = { cols: 0, rows: 0 };
    // the cells that fill the box inside its padding (16px above and below, 18px at the sides):
    // counted here, not by xterm's fit add-on, which also takes a scrollbar's width off the
    // line, so that a line of the installer's words has the room it has on the mock
    const refit = () => {
      const cell = term._core._renderService.dimensions.css.cell;
      if (!cell.width || !cell.height) return false;
      const cols = Math.max(20, Math.floor((box.clientWidth - 36) / cell.width));
      // the text block stands in the middle of the box: the same room on both sides, at least 18px, as on the mock
      (box.firstElementChild as HTMLElement).style.padding = `16px ${Math.floor((box.clientWidth - cols * cell.width) / 2)}px`;
      const rows = Math.max(4, Math.floor((box.clientHeight - 32) / cell.height));
      if (cols !== term.cols || rows !== term.rows) term.resize(cols, rows);
      if (term.cols !== sent.cols || term.rows !== sent.rows) {
        sent = { cols: term.cols, rows: term.rows };
        bridge.resize(term.cols, term.rows);
      }
      return true;
    };
    // the box's lines as text, for a test run to read back
    (window as unknown as { setupLines: () => string[] }).setupLines = () => {
      const buffer = term.buffer.active;
      const out: string[] = [];
      for (let i = 0; i < buffer.length; i++) {
        const row = buffer.getLine(i)!;
        const text = row.translateToString(true);
        if (row.isWrapped && out.length) out[out.length - 1] += text; else out.push(text);
      }
      while (out.length && !out[out.length - 1]) out.pop();
      return out;
    };
    const wrap = wrapper(() => term.cols, text => term.write(text));
    term.onData(text => bridge.write(text));
    box.addEventListener("click", () => term.focus());
    new ResizeObserver(refit).observe(box);
    bridge.on(message => {
      if (message.type === "data") wrap.write(message.text);
      else if (message.type === "clear") { wrap.reset(); term.reset(); action.hidden = true; again.disabled = false; term.focus(); }
      // the installer has stopped: its cursor is hidden (the clear before the next run shows it again)
      else if (message.type === "stopped") { term.write("\x1b[?25l"); again.textContent = message.button; action.hidden = false; again.disabled = false; }
    });
    press = () => {
      refit();
      bridge.again({ cols: term.cols, rows: term.rows });
    };
    // the cell's size is known once xterm has drawn its first frame
    for (let tries = 0; tries < 100 && !refit(); tries++) await new Promise(done => setTimeout(done, 30));
    sent = { cols: term.cols, rows: term.rows };
    term.focus();
    await bridge.start(sent);
  }
  // the page could not start (xterm.js did not load, say): the line, and under it the
  // window's own Try again, which loads the page again
  main().catch(() => {
    const note = document.createElement("p");
    note.id = "notstarted";
    note.textContent = "The setup could not start.";
    action.before(note);
    press = () => bridge.reload();
    again.textContent = "Try again";
    again.disabled = false;
    action.hidden = false;
  });
})();
