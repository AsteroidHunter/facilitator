// the first-open screen's page: the installer's output drawn by xterm.js in the box, keys
// sent back to it, and one button that appears only where the installer stopped, or where
// the page itself could not start. the installer's links (OSC 8) are handed to the app,
// which opens only the official install pages, in the browser. it speaks only to
// window.facilitatorSetup. xterm's files are named by the query (the app knows where it
// keeps them), and the version under the logo too. where the installer stopped with Try
// again and the app has a report of it, "Report to developer" stands beside that button: a
// press shows the report as the app will send it, over the box, with REPORT_WAIT seconds
// to cancel, then the app sends it itself and the page says whether it went, and why not.
// where the installer ended with an agent left to sign in to, a second box of the same size
// comes in beside the install box (or over it, in a window too narrow for two): the install
// box moves left and the new one slides in from the window's right edge, so the two stay
// centred together, and when the last sign-in is done it slides out and the install box
// returns to the centre. the box holds the sign-in program's output and takes its keys; the
// words at its top, its done and failure lines and its buttons' words all come from the app
// in the messages. its layout and motion constants come in the query (the app's
// SIGN_IN_LAYOUT), and are set as CSS variables before anything is drawn. with Reduce motion
// nothing travels: the second box fades in and out where it stands. the page's text lines
// for a test run to read back are window.setupLines (the install box) and window.signInLines,
// and window.setupPlaces says where the boxes stand
(() => {
  const query = new URLSearchParams(location.search);
  const vendor = (query.get("vendor") || "").replace(/\/?$/, "/");
  const bridge = window.facilitatorSetup;
  // the sign-in box's constants, as the app has them; set as CSS variables on <html> before
  // anything is drawn, so setup.css holds no copy of them
  let layout = {} as SetupLayout;
  try { layout = JSON.parse(query.get("layout") || "{}"); } catch (e) { /* the sign-in box has none to go by */ }
  const root = document.documentElement;
  if (root && root.style) {
    root.style.setProperty("--pair-gap", layout.PAIR_GAP_PX + "px");
    root.style.setProperty("--slide-ms", layout.SLIDE_MS + "ms");
    root.style.setProperty("--slide-ease", layout.SLIDE_EASE);
    root.style.setProperty("--fade-ms", layout.FADE_MS + "ms");
  }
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
  const reporting = reportButton();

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
  // space (nothing after it until a key is pressed) is shown whole.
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
        const was = escape;
        escape = escaping(escape, c);
        if (was === "csi" && !escape && c === "m") colour(word.slice(begun));
      } else if (c === "\x1b") {
        begun = word.length;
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
        col = 0; word = ""; width = 0; gap = ""; escape = ""; begun = 0; block = null;
      },
    };
  }

  // "Report to developer" beside the button: the report shown over the box as the app will
  // send it, REPORT_WAIT seconds to cancel, then sent by the app; reset(on) shows the button
  // for a run that stopped with a report, and takes it and what it said away for one without
  function reportButton() {
    const REPORT_WAIT = 3;
    const WORDS = {
      title: "This report goes to the developer",
      counting: (n: number) => `Sending in ${n} second${n === 1 ? "" : "s"}.`,
      cancel: "Cancel",
      sending: "Sending…",
      close: "Close",
      sent: "Report sent.",
      failed: (why: string) => `Report not sent: ${why}.`,
      none: "the app could not put the report together",
    };
    const LABELS: Record<string, string> = {
      step: "Where it failed", reason: "What you saw", error: "Error", lines: "Last lines",
      facilitator_version: "Facilitator version", macos_version: "macOS version",
    };
    // its parts are found the first time a run stops with a report, so a page that never has
    // one never touches them
    let button: HTMLButtonElement, done: HTMLElement, sheet: HTMLElement, body: HTMLElement, line: HTMLElement;
    let cancel: HTMLButtonElement, found = false;
    const find = () => {
      if (found) return;
      found = true;
      button = document.getElementById("report") as HTMLButtonElement;
      done = document.getElementById("reportdone")!;
      sheet = document.getElementById("reportsheet")!;
      body = document.getElementById("reportbody")!;
      line = document.getElementById("reportline")!;
      cancel = document.getElementById("reportcancel") as HTMLButtonElement;
      document.getElementById("reporttitle")!.textContent = WORDS.title;
      // the box takes a click for the installer; one on the report stays here
      sheet.addEventListener("click", event => event.stopPropagation());
      button.addEventListener("click", press);
      cancel.addEventListener("click", () => { if (phase === "counting" || phase === "done") close(); });
    };
    let left = 0, timer = 0, phase = "idle";
    const show = (props: ReportPreview) =>
      Object.entries(props).map(([key, value]) => (key === "lines" ? `${LABELS[key] || key}:\n${value}` : `${LABELS[key] || key}: ${value}`)).join("\n");
    const close = () => {
      clearInterval(timer);
      phase = "idle";
      sheet.hidden = true;
      button.disabled = false;
    };
    const finish = (outcome: ReportOutcome | null) => {
      phase = "done";
      const ok = !!outcome && outcome.ok;
      line.textContent = ok ? WORDS.sent : WORDS.failed((outcome && outcome.error) || WORDS.none);
      done.textContent = line.textContent;
      cancel.textContent = WORDS.close;
      cancel.disabled = false;
      if (ok) button.hidden = true;
    };
    const tick = () => {
      left -= 1;
      if (left > 0) { line.textContent = WORDS.counting(left); return; }
      clearInterval(timer);
      phase = "sending";
      line.textContent = WORDS.sending;
      cancel.disabled = true;
      bridge.reportSend().then(finish, () => finish(null));
    };
    const press = async () => {
      if (phase !== "idle") return;
      button.disabled = true;
      done.textContent = "";
      const props = await bridge.reportPreview().catch(() => null);
      if (!props) { done.textContent = WORDS.failed(WORDS.none); button.disabled = false; return; }
      body.textContent = show(props);
      left = REPORT_WAIT;
      phase = "counting";
      line.textContent = WORDS.counting(left);
      cancel.textContent = WORDS.cancel;
      cancel.disabled = false;
      // over the box, as tall as the box stands now
      const box = document.getElementById("term")!;
      sheet.style.top = box.offsetTop + "px";
      sheet.style.height = box.offsetHeight + "px";
      sheet.hidden = false;
      timer = window.setInterval(tick, 1000);
    };
    return {
      reset(on: boolean) {
        if (!on && !found) return;
        find();
        close();
        done.textContent = "";
        button.hidden = !on;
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

  // one terminal in one of the two boxes: xterm in the box, the word wrapper for what is written
  // to it, the cells that fill the box counted here (tell.size is told when they change, and
  // tell.redraw, where given, when the cells across do once the box has been fitted) and the
  // keys typed in it handed to tell.keys
  function makeBox(box: HTMLElement, tell: { size: (cols: number, rows: number) => void; keys: (text: string) => void; redraw?: () => void }) {
    const term = new Terminal({
      fontFamily: SYSTEM_MONO, fontSize: 17, lineHeight: 1.3, theme: THEME, cursorBlink: false, cursorStyle: "block",
      scrollback: 2000, minimumContrastRatio: 1, drawBoldTextInBrightColors: false, allowProposedApi: false,
      linkHandler: { activate: (event: MouseEvent, uri: string) => bridge.open(uri) },
    });
    term.open(box);
    let sent = { cols: 0, rows: 0 };
    let fitted = false;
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
    return { term, box, refit, lines, wrap, told: () => { sent = { cols: term.cols, rows: term.rows }; } };
  }

  // addresses a program printed as plain text, as links: the https:// ones on a line, the rows
  // xterm wrapped joined, each handed to the app, which opens only the sign-in pages' (Claude
  // Code writes its address as a link of its own, which linkHandler already hands over)
  function addressLinks(term: SetupTerminal) {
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
          found.push({ range, text: address, activate: (event, uri) => bridge.open(uri) });
        }
        callback(found.length ? found : undefined);
      },
    });
  }

  // the sign-in box and where the two boxes stand. its parts and its terminal are made the first
  // time the app asks to open it, so a page that never has one never touches them
  let sign: SignBox | null = null;
  const standing = { open: false, mode: "single" as "single" | "two" | "narrow", shift: 0 };
  const STAGE_PADDING = 28;       // the stage's 14px at each side (setup.css)
  const motionReduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const cssNumber = (name: string, fallback: number) => {
    try { return parseFloat(window.getComputedStyle(root).getPropertyValue(name)) || fallback; } catch (e) { return fallback; }
  };
  const around = (n: number) => Math.round(n * 100) / 100;

  // what the window can show now: two boxes (each as wide as the stage allows, up to the box's own
  // width) or, in a window too narrow for them, one at a time
  function plan() {
    const stage = window.innerWidth - STAGE_PADDING;
    const two = stage >= 2 * layout.PAIR_MIN_BOX_PX + layout.PAIR_GAP_PX;
    const width = two ? Math.min(cssNumber("--boxw", 520), Math.floor((stage - layout.PAIR_GAP_PX) / 2)) : 0;
    // both boxes end this far to the left of where the install box stood: the middle of the gap, and so of both
    // boxes together, on the middle of the window
    return { two, width, shift: two ? (width + layout.PAIR_GAP_PX) / 2 : 0 };
  }

  // a wait for a transition to end, with a timer a little longer than it, so a missed event never strands the page
  function settled(el: HTMLElement, ms: number) {
    return new Promise<void>(done => {
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        window.clearTimeout(timer);
        el.removeEventListener("transitionend", onEnd);
        done();
      };
      const onEnd = (event: Event) => { if (event.target === el) end(); };
      el.addEventListener("transitionend", onEnd);
      const timer = window.setTimeout(end, ms + 50);
    });
  }

  function ensureSign(installBox: ReturnType<typeof makeBox>): SignBox {
    if (sign) return sign;
    const pair = document.getElementById("pair")!;
    const wrap = document.getElementById("signwrap")!;
    const box = makeBox(document.getElementById("signterm")!, { size: (cols, rows) => bridge.signInResize(cols, rows),
                                                              keys: text => bridge.signInWrite(text) });
    addressLinks(box.term);
    const made: SignBox = { box, pair, install: document.getElementById("boxwrap")!, wrap, action: document.getElementById("signaction")!,
                            button: document.getElementById("signbutton") as HTMLButtonElement, ask: document.getElementById("signask")!,
                            question: document.getElementById("signquestion")!, yes: document.getElementById("signyes") as HTMLButtonElement,
                            no: document.getElementById("signno") as HTMLButtonElement };
    // the box is as tall as the install box at every moment, so the two are the same size
    new ResizeObserver(() => syncHeight(made)).observe(installBox.box);
    window.addEventListener("resize", () => relayout(made));
    box.box.addEventListener("click", () => box.term.focus());
    made.button.addEventListener("click", () => {
      made.button.disabled = true;
      bridge.signInAgain({ cols: box.term.cols, rows: box.term.rows });
    });
    // the question asked after a failure: Yes goes on without that agent, No leaves the box as it is, with Try again
    made.yes.addEventListener("click", () => {
      made.yes.disabled = true;
      made.no.disabled = true;
      bridge.signInSkip();
    });
    made.no.addEventListener("click", () => {
      made.ask.hidden = true;
      made.action.hidden = false;
      made.button.disabled = false;
      made.button.focus();
    });
    sign = made;
    return made;
  }

  function syncHeight(s: SignBox) {
    const own = s.box.box, shown = document.getElementById("term")!;
    if (shown.offsetHeight) own.style.height = shown.offsetHeight + "px";
  }

  // where both boxes stand once open, with no motion: the window was resized, or the move ended
  function arrange(s: SignBox) {
    const p = plan();
    standing.mode = p.two ? "two" : "narrow";
    standing.shift = p.shift;
    s.pair.classList.toggle("two", p.two);
    s.pair.classList.toggle("narrow", !p.two);
    s.pair.classList.toggle("covered", !p.two);
    if (p.two) s.pair.style.setProperty("--pairw", p.width + "px");
    else s.pair.style.removeProperty("--pairw");
    s.install.style.transform = p.two ? `translateX(${around(-p.shift)}px)` : "";
    s.wrap.style.transform = `translateX(${around(-p.shift)}px)`;
    s.wrap.style.opacity = "";
  }

  function relayout(s: SignBox) {
    if (!standing.open || s.pair.classList.contains("sliding") || s.pair.classList.contains("fading")) return;
    arrange(s);
    syncHeight(s);
  }

  // where the sign-in box stands with no transform, in the window's own measures
  function natural(s: SignBox) {
    const at = s.pair.getBoundingClientRect();
    return { left: at.left + (standing.mode === "two" ? s.pair.offsetWidth + layout.PAIR_GAP_PX : 0), top: at.top };
  }

  // the transform the sign-in box stands at off the window, on the side it comes from
  function away(s: SignBox) {
    const at = natural(s);
    return layout.ENTER_FROM === "below" ? `translate(${around(-standing.shift)}px, ${around(window.innerHeight - at.top)}px)`
                                         : `translate(${around(window.innerWidth - at.left)}px, 0)`;
  }

  // the layout the open box will have, with the box still off the window: how many boxes the window
  // shows, each one's width, and its height, so that its size is known before anything is written to it
  function lay(s: SignBox) {
    const p = plan();
    standing.open = true;
    standing.mode = p.two ? "two" : "narrow";
    standing.shift = p.shift;
    s.pair.classList.remove("sliding", "fading");
    s.pair.classList.toggle("two", p.two);
    s.pair.classList.toggle("narrow", !p.two);
    if (p.two) s.pair.style.setProperty("--pairw", p.width + "px");
    syncHeight(s);
    s.wrap.classList.add("shown");
  }

  // the install box moves left while the sign-in box comes in, together, on transform alone, so xterm is not
  // refitted on every frame; with Reduce motion nothing travels and the box fades in where it stands
  async function slideIn(s: SignBox) {
    const shift = standing.shift;
    if (motionReduced()) {
      s.install.style.transform = standing.mode === "two" ? `translateX(${around(-shift)}px)` : "";
      s.wrap.style.transform = `translateX(${around(-shift)}px)`;
      s.wrap.style.opacity = "0";
      void s.pair.offsetWidth;
      s.pair.classList.add("fading");
      s.wrap.style.opacity = "1";
      await settled(s.wrap, layout.FADE_MS);
    } else {
      s.wrap.style.transform = away(s);
      void s.pair.offsetWidth;
      s.pair.classList.add("sliding");
      s.install.style.transform = standing.mode === "two" ? `translateX(${around(-shift)}px)` : "";
      s.wrap.style.transform = `translateX(${around(-shift)}px)`;
      await settled(s.wrap, layout.SLIDE_MS);
    }
    s.pair.classList.remove("sliding", "fading");
    arrange(s);
  }

  // the reverse: the sign-in box goes back out the way it came and the install box returns to the centre
  async function slideOut(s: SignBox) {
    s.pair.classList.remove("covered");
    if (motionReduced()) {
      s.install.style.transform = "";
      void s.pair.offsetWidth;
      s.pair.classList.add("fading");
      s.wrap.style.opacity = "0";
      await settled(s.wrap, layout.FADE_MS);
    } else {
      s.pair.classList.add("sliding");
      s.install.style.transform = "";
      s.wrap.style.transform = away(s);
      await settled(s.wrap, layout.SLIDE_MS);
    }
    s.pair.classList.remove("sliding", "fading", "two", "narrow", "covered");
    s.pair.style.removeProperty("--pairw");
    s.wrap.classList.remove("shown");
    s.wrap.style.transform = "";
    s.wrap.style.opacity = "";
    s.install.style.transform = "";
    standing.open = false;
    standing.mode = "single";
    standing.shift = 0;
  }

  // the bold title with a rule under it, in the installer's section style, then the lines under it
  const intro = (m: SignInBox) => `\x1b[1m${m.title}\x1b[0m\r\n${"─".repeat([...m.title].length)}\r\n\r\n` +
                                  m.lines.map(line => line + "\r\n\r\n").join("");
  // a line the app wrote: its tick in the installer's green
  const marked = (line: string) => (line.startsWith("✓") ? "\x1b[32m✓\x1b[0m" + line.slice(1) : line);

  // what the install box has been given since it was last cleared, kept so that once the installer has ended the
  // box can be drawn again at a new width (below): its last KEPT characters, from the start of a line
  const KEPT = 262144;
  let written = "";
  let ended = false;
  const keep = (text: string) => {
    written += text;
    if (written.length > KEPT) {
      const cut = written.length - KEPT;
      const line = written.indexOf("\n", cut);
      written = line < 0 ? written.slice(cut) : written.slice(line + 1);
    }
  };

  async function main() {
    await load("xterm.js");
    // the installer has ended and the install box is made narrower or wider (the sign-in box beside it takes half
    // the window, and gives it back): its text is drawn again through the word wrapper at the new width, so that no
    // word is broken where xterm would carry the rest of a row over. never while the installer runs
    const redraw = () => {
      if (!ended) return;
      wrap.reset();
      term.reset();
      wrap.write(written);
      term.write("\x1b[?25l");
    };
    const install = makeBox(document.getElementById("term")!, { size: (cols, rows) => bridge.resize(cols, rows), keys: text => bridge.write(text), redraw });
    const { term, refit, wrap, box } = install;
    (window as unknown as { setupLines: () => string[] }).setupLines = () => install.lines();
    (window as unknown as { signInLines: () => string[] }).signInLines = () => (sign ? sign.box.lines() : []);
    // both boxes' rectangles, the window's size and the layout in use, for a test run
    (window as unknown as { setupPlaces: () => object }).setupPlaces = () => {
      const rect = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return { window: { width: window.innerWidth, height: window.innerHeight }, mode: standing.mode, open: standing.open,
               install: rect(box), sign: sign ? rect(sign.box.box) : null };
    };
    // a click on the install box goes to the program that can be typed to: the sign-in's while its box is open
    box.addEventListener("click", () => (standing.open && sign ? sign.box.term : term).focus());
    bridge.on(message => {
      if (message.type === "data") { keep(message.text); wrap.write(message.text); }
      else if (message.type === "clear") { written = ""; ended = false; wrap.reset(); term.reset(); action.hidden = true; again.disabled = false; reporting.reset(false); term.focus(); }
      // the installer has stopped: its cursor is hidden (the clear before the next run shows it again)
      else if (message.type === "stopped") { ended = true; term.write("\x1b[?25l"); again.textContent = message.button; action.hidden = false; again.disabled = false; reporting.reset(!!message.report); }
      else if (message.type === "signin-open") { ended = true; signingIn(message); }
      else if (message.type === "signin-reset") nextSignIn(message);
      else if (message.type === "signin-data") { if (sign) sign.box.wrap.write(message.text); }
      else if (message.type === "signin-end") endSignIn(message);
      else if (message.type === "signin-close") closeSignIn();
    });
    // the second box opens: the installer is over, so its cursor goes; the title and lines are drawn, the box
    // slides in, and the app is asked to start the program once it is in place and its size is known
    async function signingIn(message: SignInBox & { type: "signin-open" }) {
      const s = ensureSign(install);
      term.write("\x1b[?25l");
      // its size is known before its first words are written, which are put on rows by word at that width
      lay(s);
      s.box.refit();
      draw(s, message);
      await slideIn(s);
      s.box.refit();
      s.box.told();
      s.box.term.focus();
      await bridge.signInStart({ cols: s.box.term.cols, rows: s.box.term.rows });
    }
    // the next agent, or the same one again, in the same box: cleared, titled, its program started by the app
    function nextSignIn(message: SignInBox & { type: "signin-reset" }) {
      if (!sign) return;
      draw(sign, message);
      sign.box.term.focus();
    }
    function draw(s: SignBox, message: SignInBox) {
      s.box.wrap.reset();
      s.box.term.reset();
      s.box.wrap.write(intro(message));
      s.button.textContent = message.button;
      s.button.disabled = false;
      s.ask.hidden = true;
      s.action.hidden = false;
    }
    // the program has ended and the app has read the sign-in: the done line, or the failure line with the button
    // that runs it again (focused, so Enter presses it), or, where the app asks it, the question whether to continue
    // without that agent in the button's place, with No focused, so Enter never goes on without it
    function endSignIn(message: { ok: boolean; line: string; button?: string; ask?: SignInAsk }) {
      if (!sign) return;
      const s = sign;
      s.box.wrap.write("\r\n" + marked(message.line) + "\r\n");
      s.box.term.write("\x1b[?25l");
      if (message.ok) { s.action.hidden = true; s.ask.hidden = true; return; }
      s.button.textContent = message.button || "";
      s.button.disabled = false;
      if (message.ask) {
        s.question.textContent = message.ask.question;
        s.yes.textContent = message.ask.yes;
        s.no.textContent = message.ask.no;
        s.yes.disabled = false;
        s.no.disabled = false;
        s.action.hidden = true;
        s.ask.hidden = false;
        s.no.focus();
        return;
      }
      s.ask.hidden = true;
      s.action.hidden = false;
      s.button.focus();
    }
    async function closeSignIn() {
      if (!sign) return;
      await slideOut(sign);
      term.focus();
      bridge.signInClosed();
    }
    press = () => {
      refit();
      bridge.again({ cols: term.cols, rows: term.rows });
    };
    // the cell's size is known once xterm has drawn its first frame
    for (let tries = 0; tries < 100 && !refit(); tries++) await new Promise(done => setTimeout(done, 30));
    install.told();
    term.focus();
    await bridge.start({ cols: term.cols, rows: term.rows });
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
