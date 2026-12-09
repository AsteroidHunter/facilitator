// the sign-in box, one module for both pages that show it: the first-open screen's (setup.ts)
// and Settings' on the board's page, which has the app hand it over (settings-sign-in.ts reads
// this file's output, with xterm.js's, from the app's own files) and puts it into itself. a plain
// script with no Electron in it: it sets window.FacilitatorSignInBox and does nothing else.
// it holds what the two boxes are made of: the terminal's theme, the word wrapper the program's
// words go through, the terminal in its box with the cells that fill it counted here, the
// addresses a program printed as plain text made links, and the sign-in box itself: a white box
// with a bar at its top holding the title (bold, with a rule under it as wide as the title) and,
// where the page can close the box, an x; under the bar the terminal; and under the box the
// button row. the bar stays where it is while the output scrolls under it, and once it has
// scrolled a short fade shows under the bar. the box's look is sign-in-box.css, which holds a
// copy of nothing of either page's sheets. it never speaks to the app: what a press or a key or a
// link does is what the page that makes the box hands it
(() => {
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
  // space (nothing after it until a key is pressed) is shown whole. a line the installer
  // draws again in place (a carriage return, then the line erased, as its download line
  // does with each new count) that this has put on more than one row is erased from its
  // first row: the erase goes up the rows this began and clears what is below, so the line
  // is drawn again where it began and a wrapped one never stacks. on Windows the installer
  // goes up those rows itself (a carriage return, up, clear below), counted at its own width;
  // this goes up the rows it put the line on instead, so that the box's width and the
  // installer's count never have to agree
  // a code block (the installer's raw line, on a background colour) that does not fit on
  // its line stays one even block: each line it goes on to begins at the cell the block
  // began on, uncoloured before it, then coloured with the same space the first line has,
  // and every line of it is coloured to the box's right edge, keeping a space there too,
  // so its colour is one clean rectangle. a word longer than a line of the block is broken
  // where the block's line ends, and not by xterm at the box's left edge
  function wrapper(columns: () => number, out: (text: string) => void) {
    let col = 0;          // the cells used on the line so far
    let word = "";        // the word being read, with any escape sequences in it
    let width = 0;        // its cells
    let gap = "";         // the spaces before it
    let escape = "";      // "", or what an escape sequence in progress is: esc, csi, osc
    let begun = 0;        // where in the word the escape sequence being read begins
    let rows = 0;         // the rows the line being written has gone on to, which the wrapper began; a line end or the line erased makes it 0
    let last = "";        // the last character that was not part of an escape sequence
    let from = false;     // whether the escape sequence being read came straight after a carriage return
    // the code block being laid out: the cell it began on, the escape sequence that gave
    // its colour, whether it has gone on to another line, and whether its line has words
    let block: { left: number; tint: string; wrapped: boolean; words: boolean } | null = null;
    let timer = 0;
    // what an escape sequence in progress is once c has been read; "" once it has ended
    const escaping = (state: string, c: string) =>
      state === "esc" ? (c === "[" ? "csi" : c === "]" ? "osc" : "")
        : state === "csi" ? (c >= "@" && c <= "~" ? "" : "csi")
          : (c === "\x07" || c === "\\" ? "" : "osc");
    // the start of text that takes cells cells; its escape sequences take none
    const cut = (text: string, cells: number) => {
      let at = 0, taken = 0, state = "";
      for (const c of text) {
        if (!state && taken === cells) break;
        at += c.length;
        if (state) state = escaping(state, c);
        else if (c === "\x1b") state = "esc";
        else taken += 1;
      }
      return text.slice(0, at);
    };
    // what a colour sequence (its parameters) does to the background: true where it sets
    // one, false where it takes it off, null where it leaves it as it was
    const background = (params: string) => {
      let set: boolean | null = null;
      const codes = params.split(";").map(p => (p === "" ? 0 : Number(p)));
      for (let i = 0; i < codes.length; i++) {
        const n = codes[i];
        const more = codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
        if (n === 0 || n === 49) set = false;
        else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) set = true;
        else if (n === 48) { set = true; i += more; }
        else if (n === 38 || n === 58) i += more;
      }
      return set;
    };
    // the block goes on at the next line: this one coloured to the box's edge, the next
    // uncoloured up to the cell the block began on, then coloured, with the block's space
    const breakLine = () => {
      const b = block!;
      out("\x1b[K\x1b[49m\r\n" + " ".repeat(b.left) + b.tint + " ");
      col = b.left + 1;
      gap = "";
      b.wrapped = true;
      b.words = false;
    };
    // a word in the block: on its line when it fits there with a cell to spare for the
    // block's space at the right, else on the block's next line; a word that no line of the
    // block holds, or that a line with no words yet cannot hold, goes in pieces
    const releaseInBlock = () => {
      const b = block!;
      const last = columns() - 1;
      if (!word) gap = gap.slice(0, Math.max(0, last - col));
      else if (col + gap.length + width > last) {
        if (b.words && width <= last - b.left - 1) breakLine();
        else {
          gap = gap.slice(0, Math.max(0, last - col));
          out(gap);
          col += gap.length;
          gap = "";
          while (col + width > last) {
            const room = last - col;
            if (room > 0) {
              const head = cut(word, room);
              out(head);
              word = word.slice(head.length);
              width -= room;
              col += room;
            }
            breakLine();
          }
        }
      }
      out(gap + word);
      col += gap.length + width;
      if (width) b.words = true;
      gap = "";
      word = "";
      width = 0;
    };
    // a colour sequence has been read, at the end of the word: where it sets a background
    // a block begins at the cell it lands on, and where it takes it off the block ends, its
    // last line coloured to the box's edge when the block went on to another line
    const colour = (sequence: string) => {
      const set = background(sequence.slice(2, -1));
      if (set === null || (set && block)) {
        if (set && block) block.tint = sequence;
        return;
      }
      if (set) {
        word = word.slice(0, begun);
        release();
        out(sequence);
        // a block needs a cell for each space and one for its words
        if (columns() - col >= 3) block = { left: col, tint: sequence, wrapped: false, words: false };
        return;
      }
      if (!block) return;
      word = word.slice(0, begun);
      if (word) release();
      gap = gap.slice(0, Math.max(0, columns() - col));
      out(gap);
      col += gap.length;
      gap = "";
      if (block.wrapped) out("\x1b[K");
      block = null;
      out(sequence);
    };
    const release = () => {
      if (!word && !gap) return;
      if (block) return releaseInBlock();
      // spaces at the end of a full line are left out: xterm would carry them to a line of their own
      if (!word) gap = gap.slice(0, Math.max(0, columns() - col));
      if (word && col > 0 && col + gap.length + width > columns() && width <= columns()) {
        out("\r\n");
        col = 0;
        gap = "";
        rows += 1;
      }
      out(gap + word);
      col += gap.length + width;
      gap = "";
      word = "";
      width = 0;
    };
    function feed(c: string) {
      const plain = !escape && c !== "\x1b";
      if (escape) {
        word += c;
        const was = escape;
        escape = escaping(escape, c);
        if (was === "csi" && !escape && c === "m") colour(word.slice(begun));
        // a line is drawn again as the installer does it, a carriage return and the line erased: where the wrapper
        // has put it on more than one row, the erase goes up to its first row and clears the rest below too
        else if (was === "csi" && !escape && c === "K" && from && rows > 0 && word.slice(begun) === "\x1b[2K") {
          word = word.slice(0, begun) + "\x1b[" + rows + "A\x1b[J";
          rows = 0;
        }
        // the same on Windows, where the installer goes up the rows of its line itself (a carriage return, up, clear below): up as
        // many rows as this put the line on, none when it is on one (the box has changed width, or the words wrap differently from
        // the installer's count), and the line begins again on its first row, so what this has counted of it is gone
        else if (was === "csi" && !escape && c === "J" && from) {
          word = word.replace(/\x1b\[\d*A(\x1b\[J)$/, (_, erase: string) => (rows > 0 ? "\x1b[" + rows + "A" : "") + erase);
          rows = 0;
        }
      } else if (c === "\x1b") {
        begun = word.length;
        from = last === "\r";
        word += c;
        escape = "esc";
      } else if (c === "\n" || c === "\r") {
        release();
        out(c);
        col = 0;
        gap = "";
        if (c === "\n") rows = 0;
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
      if (plain) last = c;
    }
    return {
      write(text: string) {
        for (const c of text) feed(c);
        clearTimeout(timer);
        if (word || gap) timer = window.setTimeout(release, 30);
      },
      reset() {
        clearTimeout(timer);
        col = 0; word = ""; width = 0; gap = ""; escape = ""; begun = 0; block = null; rows = 0; last = ""; from = false;
      },
    };
  }

  // the room the installer's text block has inside its box: above it, at the least at each side, and below
  // it (the sign-in box's is the app's, SIGN_IN_LAYOUT's BOX_PAD, handed to signInBox)
  const INSTALL_PAD = { top: 16, side: 18, foot: 16 };

  // one terminal in one box: xterm in the box, the word wrapper for what is written to it, the cells
  // that fill the box counted here (tell.size is told when they change, tell.redraw, where given, when
  // the cells across do once the box has been fitted, and tell.fitted, where given, the room left at
  // each side of the text block, which the box's bar is given too) and the keys typed in it handed to
  // tell.keys; a link xterm finds is handed to tell.open
  function makeBox(box: HTMLElement, tell: { size: (cols: number, rows: number) => void; keys: (text: string) => void; open: (uri: string) => void; redraw?: () => void; fitted?: (side: number) => void }, pad = INSTALL_PAD) {
    const term = new Terminal({
      fontFamily: SYSTEM_MONO, fontSize: 17, lineHeight: 1.3, theme: THEME, cursorBlink: false, cursorStyle: "block",
      scrollback: 2000, minimumContrastRatio: 1, drawBoldTextInBrightColors: false, allowProposedApi: false,
      linkHandler: { activate: (event: MouseEvent, uri: string) => tell.open(uri) },
    });
    term.open(box);
    let sent = { cols: 0, rows: 0 };
    let fitted = false;
    // the cells that fill the box inside its padding: counted here, not by xterm's fit add-on, which also
    // takes a scrollbar's width off the line, so that a line of the installer's words has the room it has
    // on the mock
    const refit = () => {
      const cell = term._core._renderService.dimensions.css.cell;
      // a box with no size (Settings' section is not showing) is left as it was: its program is not told 20 cells
      if (!cell.width || !cell.height || !box.clientWidth || !box.clientHeight) return false;
      const cols = Math.max(20, Math.floor((box.clientWidth - 2 * pad.side) / cell.width));
      // the text block stands in the middle of the box: the same room on both sides, at least pad.side, as on the mock
      const side = Math.floor((box.clientWidth - cols * cell.width) / 2);
      (box.firstElementChild as HTMLElement).style.padding = `${pad.top}px ${side}px ${pad.foot}px`;
      if (tell.fitted) tell.fitted(side);
      const rows = Math.max(4, Math.floor((box.clientHeight - pad.top - pad.foot) / cell.height));
      const across = term.cols;
      if (cols !== term.cols || rows !== term.rows) term.resize(cols, rows);
      if (term.cols !== sent.cols || term.rows !== sent.rows) {
        sent = { cols: term.cols, rows: term.rows };
        tell.size(term.cols, term.rows);
      }
      if (term.cols !== across && fitted && tell.redraw) tell.redraw();
      fitted = true;
      return true;
    };
    // the box's lines as text, for a test run to read back
    const lines = () => {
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
    term.onData(tell.keys);
    new ResizeObserver(refit).observe(box);
    return { term, box, refit, lines, wrap, told: () => { sent = { cols: term.cols, rows: term.rows }; }, pad };
  }

  // addresses a program printed as plain text, as links: the https:// ones on a line, the rows
  // xterm wrapped joined, each handed to open, which the app lets open only the sign-in pages'
  // (Claude Code writes its address as a link of its own, which linkHandler already hands over)
  function addressLinks(term: SetupTerminal, open: (uri: string) => void) {
    term.registerLinkProvider({
      provideLinks(line, callback) {
        const buffer = term.buffer.active;
        let first = line - 1;
        while (first > 0 && buffer.getLine(first) && buffer.getLine(first)!.isWrapped) first--;
        let last = line - 1;
        while (buffer.getLine(last + 1) && buffer.getLine(last + 1)!.isWrapped) last++;
        let text = "";
        for (let row = first; row <= last; row++) text += buffer.getLine(row)!.translateToString(row === last);
        const found: SetupLink[] = [];
        for (const match of text.matchAll(/https:\/\/[^\s<>"'`]+/g)) {
          const address = match[0].replace(/[.,;:!?)\]}]+$/, "");
          const start = match.index!, end = start + address.length - 1;
          const range = { start: { x: (start % term.cols) + 1, y: first + Math.floor(start / term.cols) + 1 },
                          end: { x: (end % term.cols) + 1, y: first + Math.floor(end / term.cols) + 1 } };
          if (line < range.start.y || line > range.end.y) continue;
          found.push({ range, text: address, activate: (event, uri) => open(uri) });
        }
        callback(found.length ? found : undefined);
      },
    });
  }

  // a line the app wrote: its tick in the installer's green
  const marked = (line: string) => (line.startsWith("✓") ? "\x1b[32m✓\x1b[0m" + line.slice(1) : line);

  // a button the page moves the focus to itself (after a failure, so Enter presses it) shows its
  // outline: a focus the page gives is not one the browser takes for a keyboard's, unless it is asked to
  function focusRing(element: HTMLElement) {
    element.focus({ focusVisible: true } as FocusOptions);
  }

  function made<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement) {
    const element = document.createElement(tag);
    element.className = className;
    parent.appendChild(element);
    return element;
  }

  const CLOSE_MARK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" ' +
                     'stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

  // the sign-in box, made in host: the box (the bar over the terminal) and, under it, the button row.
  // options: open is a link pressed in the box, keys what is typed in it, size the cells that fill it
  // (told when they change), press the button's press (with the cells), close the x's press (no x when
  // it is not given), and layout the numbers of the app's SIGN_IN_LAYOUT the box is made by: BAR_PX,
  // FADE_UNDER_BAR_PX and BOX_PAD
  function signInBox(host: HTMLElement, options: SignInBoxOptions) {
    const frame = made("div", "sib-box", host);
    frame.style.setProperty("--sib-bar", options.layout.BAR_PX + "px");
    frame.style.setProperty("--sib-fade", options.layout.FADE_UNDER_BAR_PX + "px");
    const bar = made("div", "sib-bar", frame);
    const heading = made("span", "sib-title", bar);
    let x: HTMLButtonElement | null = null;
    if (options.close) {
      x = made("button", "sib-x", bar);
      x.type = "button";
      x.innerHTML = CLOSE_MARK;
      x.addEventListener("click", options.close);
    }
    const room = made("div", "sib-term", frame);
    const acts = made("div", "sib-acts", host);
    const button = made("button", "sib-btn", acts);
    button.type = "button";
    const box = makeBox(room, { size: options.size, keys: options.keys, open: options.open,
                                fitted: side => { bar.style.padding = `0 ${side}px`; } }, options.layout.BOX_PAD);
    addressLinks(box.term, options.open);
    // the fade under the bar shows once the output has scrolled
    const scrolled = () => frame.classList.toggle("scrolled", (box.term.buffer.active.viewportY || 0) > 0);
    if (box.term.onScroll) box.term.onScroll(scrolled);
    frame.addEventListener("click", () => box.term.focus());
    button.addEventListener("click", () => {
      button.disabled = true;
      options.press({ cols: box.term.cols, rows: box.term.rows });
    });
    return {
      frame, bar, acts, button, box,
      // empty and titled, the program's first words under it, the button as the app words it
      draw(words: SignInBox) {
        box.wrap.reset();
        box.term.reset();
        heading.textContent = words.title;
        if (x && words.close) x.setAttribute("aria-label", words.close);
        box.wrap.write(words.lines.map(line => line + "\r\n\r\n").join(""));
        button.textContent = words.button;
        button.disabled = false;
        acts.hidden = false;
        acts.classList.remove("empty");
        scrolled();
      },
      write(text: string) { box.wrap.write(text); },
      // the program has ended and the app has read the sign-in: the done line, the button's row left
      // empty (its height kept, so nothing under the box moves), or the failure line with the button that
      // runs it again, focused so Enter presses it unless the page asks the question in its place
      end(message: { ok: boolean; line: string; button?: string }, focus = true) {
        box.wrap.write("\r\n" + marked(message.line) + "\r\n");
        box.term.write("\x1b[?25l");
        acts.hidden = false;
        if (message.ok) { acts.classList.add("empty"); return; }
        acts.classList.remove("empty");
        button.textContent = message.button || "";
        button.disabled = false;
        if (focus) focusRing(button);
      },
      focus() { box.term.focus(); },
      refit() { return box.refit(); },
      lines() { return box.lines(); },
      title() { return heading.textContent || ""; },
    };
  }

  window.FacilitatorSignInBox = { SYSTEM_MONO, THEME, wrapper, makeBox, addressLinks, focusRing, marked, signInBox };
})();
