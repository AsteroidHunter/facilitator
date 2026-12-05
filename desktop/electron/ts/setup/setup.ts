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
// words in its bar at the top, its done and failure lines and its buttons' words all come from
// the app in the messages. the terminal in its box, the word wrapper and the sign-in box itself
// are the shared module's (sign-in-box.ts, loaded before this page), the same box Settings
// shows. its layout and motion constants come in the query (the app's SIGN_IN_LAYOUT), and
// are set as CSS variables before anything is drawn. with Reduce motion nothing travels: the
// second box fades in and out where it stands. the page's text lines for a test run to read
// back are window.setupLines (the install box), window.signInLines and window.signInTitle,
// and window.setupPlaces says where the boxes stand. the same page is the phone's box (Set up your phone) when its query says
// mode=phone: the box holds the phone's steps, never a sign-in, and carries a Close from the start; a run that ends well is a
// finished message, with Done in the button's place (and Close gone, since Done puts the box away just the same), and every
// other end is the installer's stopped, with Try again and Close. nothing on the phone's screen appears or goes in a single frame:
// the page fades in over the board and out again, and the box's text and the buttons under it fade out and in where what they
// show is changed for something else, all on first run's own fade (FADE_MS, linear, as its second box comes and goes with Reduce
// motion); while the box has nothing yet to show it shows the installer's wait line (its Spinner: a braille frame and the words,
// drawn again every 100ms), never an empty box with a cursor in it. the first-open screen comes and goes by the same page fade:
// in over the startup globe the window shows first, and out over it once the setup has ended well and the board starts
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
  // the phone's box (mode=phone: Set up your phone) holds the phone's steps in place of the installer. it is the person's to
  // put away: its Close stands under the box from the start, the button appears only once the steps have ended (Try again, or
  // Done where they ended well, which puts the box away and stands alone: Close goes), and a run's clear brings Close back
  const phone = query.get("mode") === "phone";
  // the rows of the phone's box stand as the installer's do (1.3 of the type's height), except while the code is on show: it is
  // drawn in half-blocks, which meet only where the rows have no space between them, so for the code they stand 1 apart
  const ROWS_STEPS = 1.3, ROWS_CODE = 1;
  // the smallest type the code is drawn in, where a box is too short for it at the installer's own: a module of the code is a cell
  // across and half a cell down, about 6px square at 10px, which a phone's camera still reads from the screen
  const CODE_TYPE_LEAST = 10;
  // the installer's wait line (Spinner in app/facilitator, which first run's downloads show): its frames, one every SPINNER_MS, and
  // the words the app hands over (PHONE_WORDS.wait, in the query)
  const SPINNER_FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏", SPINNER_MS = 100;
  const waitWords = query.get("wait") || "";
  const closeButton = document.getElementById("close") as HTMLButtonElement;
  let finished = false;
  if (phone) {
    // the installer's page as it is, the whole window on the paper; the only thing of its own is where its Close stands (setup.css, html.phone).
    // until the page adds .in it is clear, and the board shows through it (the app's view under it is clear too), as the startup
    // globe shows through the first-open setup's
    if (root && root.classList) root.classList.add("phone");
    closeButton.hidden = false;
    again.hidden = true;
    action.hidden = false;
    closeButton.addEventListener("click", () => { leave(); });
  }
  // a fade's end, as its transitionend says, with room to spare for a frame or two late in starting: the wait's timer is only for an
  // end that is never told
  const faded = (el: HTMLElement) => settled(el, 2 * layout.FADE_MS);
  // Close, and Done once the steps ended well: the page fades out over the board, and once it has the app puts it away. the button
  // keeps its look while the page fades with it (a second press does nothing)
  let leaving = false;
  async function leave() {
    if (leaving) return;
    leaving = true;
    root.classList.remove("in");
    await faded(root);
    bridge.close();
  }
  // what the button does: run the installer again, or load the page again when it could not start
  let press = () => {};
  again.addEventListener("click", () => {
    if (finished) { leave(); return; }
    again.disabled = true;
    press();
  });
  const reporting = reportButton();

  // the shared box (sign-in-box.js): the terminal in its box, the word wrapper, and the sign-in box itself
  const shared = window.FacilitatorSignInBox;

  // "Report to developer" beside the button: the report shown over the box as the app will
  // send it, REPORT_WAIT seconds to cancel, then sent by the app; reset(on) shows the button
  // for a run that stopped with a report, and takes it and what it said away for one without
  function reportButton() {
    const REPORT_WAIT = 3;
    const WORDS = {
      title: "This report goes to the developer",
      counting: (n: number) => `Sending in ${n} second${n === 1 ? "" : "s"}`,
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

  function ensureSign(installBox: SetupBox): SignBox {
    if (sign) return sign;
    const pair = document.getElementById("pair")!;
    const wrap = document.getElementById("signwrap")!;
    const box = shared.signInBox(document.getElementById("signhost")!, {
      open: uri => bridge.open(uri),
      keys: text => bridge.signInWrite(text),
      size: (cols, rows) => bridge.signInResize(cols, rows),
      press: size => bridge.signInAgain(size),
      layout,
    });
    const made: SignBox = { box, pair, install: document.getElementById("boxwrap")!, wrap, ask: document.getElementById("signask")!,
                            question: document.getElementById("signquestion")!, yes: document.getElementById("signyes") as HTMLButtonElement,
                            no: document.getElementById("signno") as HTMLButtonElement };
    // the box is as tall as the install box at every moment, so the two are the same size
    new ResizeObserver(() => syncHeight(made)).observe(installBox.box);
    window.addEventListener("resize", () => relayout(made));
    // the question asked after a failure: Yes goes on without that agent, No leaves the box as it is, with Try again
    made.yes.addEventListener("click", () => {
      made.yes.disabled = true;
      made.no.disabled = true;
      bridge.signInSkip();
    });
    made.no.addEventListener("click", () => {
      made.ask.hidden = true;
      box.acts.hidden = false;
      box.button.disabled = false;
      shared.focusRing(box.button);
    });
    sign = made;
    return made;
  }

  function syncHeight(s: SignBox) {
    const own = s.box.frame, shown = document.getElementById("term")!;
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
    // the box was fitted again (the window was resized): the phone's code, where on show, is fitted and put in the middle again once
    // its rows are drawn (after what the fitting wrote again, where the box's width changed)
    let centreAgain = () => {};
    const install = shared.makeBox(document.getElementById("term")!, { size: (cols, rows) => bridge.resize(cols, rows), keys: text => bridge.write(text),
                                                                      open: uri => bridge.open(uri), redraw, fitted: () => centreAgain() });
    const { term, refit, wrap, box, pad } = install;
    // the installer's own type, which the phone's steps' words always stand in
    const TYPE_FULL = phone ? term.options.fontSize : 0;
    // the phone's box draws the code with its rows touching and the steps' words with the installer's spacing and type
    let touching = false;
    const rowsTouch = (on: boolean) => {
      if (!phone || on === touching) return;
      touching = on;
      centred = on;
      if (!on) centreCode();
      term.options.lineHeight = on ? ROWS_CODE : ROWS_STEPS;
      if (!on) term.options.fontSize = TYPE_FULL;
      refit();
    };
    const cellOf = () => term._core._renderService.dimensions.css.cell;
    // the code and its line, as the cells with a character or a background colour: their first and last lines in the terminal's
    // buffer (its scrollback too, which the code's clear empties, so the lines are the code's and its line's alone), their first and
    // last columns, and whether the first line holds only lower half-blocks and the last only upper ones (each drawn in half its cell)
    const inkOf = () => {
      const buffer = term.buffer.active as unknown as InkBuffer;
      let top = -1, bottom = -1, left = Infinity, right = -1, topOnlyLower = true, bottomOnlyUpper = true;
      const probe = buffer.getNullCell();
      for (let y = 0; y < buffer.length; y++) {
        const row = buffer.getLine(y);
        if (!row) continue;
        for (let x = 0; x < term.cols; x++) {
          const c = row.getCell(x, probe);
          if (!c || (!c.getChars().trim() && !c.getBgColorMode())) continue;
          if (top < 0) top = y;
          const mark = c.getChars().trim();
          if (y === top && mark && mark !== "\u2584") topOnlyLower = false;
          if (y !== bottom) bottomOnlyUpper = true;
          if (mark && mark !== "\u2580") bottomOnlyUpper = false;
          bottom = y;
          left = Math.min(left, x);
          right = Math.max(right, x + Math.max(1, c.getWidth()) - 1);
        }
      }
      return top < 0 ? null : { top, bottom, left, right, topOnlyLower, bottomOnlyUpper, viewportY: buffer.viewportY };
    };
    // the type the code and its line fit the box in, whole: the installer's own where they fit, else the largest that fits, never smaller
    // than CODE_TYPE_LEAST. the type is set on the terminal as each is tried; whether the last tried fits is the answer
    const fitType = (lines: number, columns: number) => {
      for (let size = TYPE_FULL; ; size--) {
        if (term.options.fontSize !== size) term.options.fontSize = size;
        const cell = cellOf();
        const fits = lines * cell.height <= box.clientHeight - pad.top - pad.foot && columns * cell.width <= box.clientWidth - 2 * pad.side;
        if (fits || size <= CODE_TYPE_LEAST) return fits;
      }
    };
    // while the phone's code is on show, the code and its line stand as one group, whole, in the middle of the white box, both ways.
    // where the box is too short for them in the installer's type, the type is made smaller until they fit, down to CODE_TYPE_LEAST;
    // in a box too short even for that the group stands from the box's top, the code's first line in view, and the box scrolls to the rest.
    // the screen is then moved by what is missing to the middle of the box. the rows' spacing and the gap between the code and its line
    // are untouched
    let centred = false;
    const centreCode = (): void => {
      const screen = box.querySelector<HTMLElement>(".xterm-screen");
      if (!screen) return;
      screen.style.transform = "";
      if (!centred) return;
      if (!cellOf().width || !cellOf().height) return;
      const ink = inkOf();
      if (!ink) return;
      const type = term.options.fontSize;
      const fits = fitType(ink.bottom - ink.top + 1, ink.right - ink.left + 1);
      // a new type changes the cells the box holds: the box is fitted again, and is centred once that has been drawn (centreAgain)
      if (term.options.fontSize !== type) { refit(); return; }
      const cell = cellOf();
      const at = screen.getBoundingClientRect(), frame = box.getBoundingClientRect();
      const inkX = at.left + (ink.left + ink.right + 1) / 2 * cell.width;
      const dx = frame.left + frame.width / 2 - inkX;
      if (!fits) {
        term.scrollToTop();
        screen.style.transform = `translate(${Math.round(dx)}px, 0px)`;
        return;
      }
      // the group fits: its lines are all in view (the box shows the buffer's last rows, or the ones the person scrolled to)
      let view = ink.viewportY;
      if (ink.top < view || ink.bottom >= view + term.rows) {
        term.scrollToLine(ink.top);
        view = (term.buffer.active as unknown as InkBuffer).viewportY;
      }
      const top = ink.top - view, bottom = ink.bottom - view;
      const inkY = at.top + (top + bottom + 1 + (ink.topOnlyLower ? 0.5 : 0) - (ink.bottomOnlyUpper ? 0.5 : 0)) / 2 * cell.height;
      const dy = frame.top + frame.height / 2 - inkY;
      screen.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
    };
    centreAgain = () => { if (centred) setTimeout(() => term.write("", centreCode), 0); };
    (window as unknown as { setupLines: () => string[] }).setupLines = () => install.lines();
    (window as unknown as { signInLines: () => string[] }).signInLines = () => (sign ? sign.box.lines() : []);
    // the sign-in box's title, which stands in its bar and no longer among its lines
    (window as unknown as { signInTitle: () => string }).signInTitle = () => (sign ? sign.box.title() : "");
    // both boxes' rectangles, the window's size and the layout in use, for a test run
    (window as unknown as { setupPlaces: () => object }).setupPlaces = () => {
      const rect = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return { window: { width: window.innerWidth, height: window.innerHeight }, mode: standing.mode, open: standing.open,
               install: rect(box), sign: sign ? rect(sign.box.frame) : null };
    };
    // a click on the install box goes to the program that can be typed to: the sign-in's while its box is open
    box.addEventListener("click", () => (standing.open && sign ? sign.box.box.term : term).focus());

    // ---- the phone's screen: how what it shows comes and goes ------------------------------------------------------------------
    // the box's text (xterm's screen) and the row of buttons under the box fade out (.gone) and in again around a change of what they
    // show, on first run's fade (setup.css). the phone's messages are taken one at a time, each once the one before has done its fading,
    // so that what the steps write lands in the box in the order they wrote it
    const screenOf = () => box.querySelector<HTMLElement>(".xterm-screen");
    const fade = async (parts: (HTMLElement | null)[], on: boolean) => {
      const moving = parts.filter((el): el is HTMLElement => !!el && el.classList.contains("gone") === on);
      for (const el of moving) el.classList.toggle("gone", !on);
      await Promise.all(moving.map(faded));
    };
    // what the box shows now: nothing, the wait line alone, the steps' words, or the code and its line (drawn unseen, and shown with
    // the steps' end); codeNext once the code's clear has come, as the next words are the code (or a stop's words in its place)
    let shows: "empty" | "wait" | "words" | "code" = "empty";
    let codeNext = false;
    // the wait line from the start of an empty box, with no cursor, drawn again every SPINNER_MS with the next frame. before (the
    // terminal's own reset, where the box is emptied for it) goes in the same write, so that the box is never drawn empty between them
    let spin = 0, spinTimer = 0;
    const waitLine = () => "\r\x1b[2K" + SPINNER_FRAMES[spin % SPINNER_FRAMES.length] + (waitWords ? " " + waitWords : "");
    const startWait = (before = "") => {
      window.clearInterval(spinTimer);
      spin = 0;
      term.write(before + "\x1b[?25l" + waitLine());
      spinTimer = window.setInterval(() => { spin += 1; term.write(waitLine()); }, SPINNER_MS);
      shows = "wait";
    };
    // the wait line goes, its row left empty with the cursor at its start, shown again where the steps' words come next
    const stopWait = (cursor: boolean) => {
      window.clearInterval(spinTimer);
      term.write("\r\x1b[2K" + (cursor ? "\x1b[?25h" : ""));
      shows = "empty";
    };
    // whether text has anything to see in it, past its escape sequences, spaces and line ends
    const ESCAPES = /\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[()][0-9A-Za-z]|[0-~])/g;
    const inked = (text: string) => text.replace(ESCAPES, "").replace(/[\x00-\x20\x7f ]/g, "") !== "";
    // where a run never says it has ended after its code (it always does), the code is shown this long after it began to come all the same
    const REVEAL_MS = 1000;
    let reveal = 0;
    let queue: Promise<void> = Promise.resolve();
    const queued = (step: () => Promise<void>) => { queue = queue.then(step).catch(() => {}); };

    // a run begins (the box's first, or Try again's): the box is emptied to the wait line, with Close alone under it. what was on show
    // (a stop's words, Try again beside Close) fades out first, and the box fades in again with the wait line
    async function phoneClear() {
      window.clearTimeout(reveal);
      const screen = screenOf();
      await fade([shows !== "wait" ? screen : null, !again.hidden || closeButton.hidden ? action : null], false);
      written = ""; ended = false; finished = false; codeNext = false; rowsTouch(false); wrap.reset();
      startWait("\x1bc");
      again.hidden = true; closeButton.hidden = false; again.disabled = false; reporting.reset(false); term.focus();
      await fade([screen, action], true);
    }
    // the code's clear (phone-setup.sh): the box is emptied for the code and its line, its scrollback too, so that what it holds from
    // then on is the code and its line alone, which the box fits whole (centreCode). the steps' words on show fade out first, and
    // the box comes back with the wait line, which stays until the code comes
    async function codeClear() {
      codeNext = true;
      const screen = screenOf();
      await fade([shows !== "wait" ? screen : null], false);
      keep("\x1b[2J\x1b[3J\x1b[H");
      wrap.reset();
      startWait("\x1b[2J\x1b[3J\x1b[H");
      await fade([screen], true);
    }
    async function phoneData(text: string) {
      const at = text.indexOf("\x1b[2J");
      if (at >= 0) {
        if (at > 0) await phoneData(text.slice(0, at));
        await codeClear();
        if (text.length > at + 4) await phoneData(text.slice(at + 4));
        return;
      }
      keep(text);
      if (!inked(text) || (shows !== "wait" && shows !== "empty")) {
        wrap.write(text);
        if (centred) term.write("", centreCode);
        return;
      }
      const screen = screenOf();
      if (!codeNext) {
        // the steps' first words, where the wait line stood: it fades out, and they fade in, the cursor after them
        await fade([screen], false);
        stopWait(true);
        shows = "words";
        wrap.write(text);
        await fade([screen], true);
        return;
      }
      // the code (or a stop's words in its place): the wait line and Close fade out, and it is drawn unseen with the rows touching,
      // in the middle of the box, to come in whole with the steps' end (phoneEnd)
      await fade([screen, action], false);
      stopWait(false);
      shows = "code";
      rowsTouch(true);
      wrap.write(text);
      term.write("", centreCode);
      reveal = window.setTimeout(() => queued(() => fade([screenOf(), action], true)), REVEAL_MS);
    }
    // the steps have ended: Done in Close's place where they ended well, Try again beside Close where they did not, coming in with the
    // code drawn unseen (a stop's words at the installer's spacing); a wait line with nothing after it fades out with the buttons
    async function phoneEnd(message: { type: "stopped" | "finished"; button: string; report?: boolean }) {
      window.clearTimeout(reveal);
      ended = true;
      const ok = message.type === "finished";
      const screen = screenOf();
      await fade([action, shows === "wait" ? screen : null], false);
      if (shows === "wait") stopWait(false);
      if (!ok) rowsTouch(false);
      term.write("\x1b[?25l");
      again.textContent = message.button; again.hidden = false; action.hidden = false; again.disabled = false;
      if (ok) { finished = true; closeButton.hidden = true; } else reporting.reset(!!message.report);
      await fade([screen, action], true);
      if (ok) shared.focusRing(again);
    }

    bridge.on(message => {
      if (phone) {
        if (message.type === "data") queued(() => phoneData(message.text));
        else if (message.type === "clear") queued(phoneClear);
        else if (message.type === "stopped" || message.type === "finished") queued(() => phoneEnd(message));
        return;
      }
      if (message.type === "data") { keep(message.text); wrap.write(message.text); }
      else if (message.type === "clear") { written = ""; ended = false; wrap.reset(); term.reset(); action.hidden = true; again.disabled = false; reporting.reset(false); term.focus(); }
      // the installer has stopped: its cursor is hidden (the clear before the next run shows it again)
      else if (message.type === "stopped") { ended = true; term.write("\x1b[?25l"); again.textContent = message.button; again.hidden = false; action.hidden = false; again.disabled = false; reporting.reset(!!message.report); }
      else if (message.type === "signin-open") { ended = true; signingIn(message); }
      else if (message.type === "signin-reset") nextSignIn(message);
      else if (message.type === "signin-data") { if (sign) sign.box.write(message.text); }
      else if (message.type === "signin-end") endSignIn(message);
      else if (message.type === "signin-close") closeSignIn();
      // the setup has ended well and the board starts: the page fades out over the startup globe under it, and the app puts it
      // away once the board's page has drawn (setup-view.js release)
      else if (message.type === "board-starts") { if (root && root.classList) root.classList.remove("in"); }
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
      s.box.box.told();
      s.box.focus();
      await bridge.signInStart({ cols: s.box.box.term.cols, rows: s.box.box.term.rows });
    }
    // the next agent, or the same one again, in the same box: cleared, titled, its program started by the app
    function nextSignIn(message: SignInBox & { type: "signin-reset" }) {
      if (!sign) return;
      draw(sign, message);
      sign.box.focus();
    }
    // the box emptied and titled, its words under the bar, the button as the app words it, and no question asked
    function draw(s: SignBox, message: SignInBox) {
      s.box.draw(message);
      s.ask.hidden = true;
    }
    // the program has ended and the app has read the sign-in: the done line, or the failure line with the button
    // that runs it again (focused, so Enter presses it), or, where the app asks it, the question whether to continue
    // without that agent in the button's place, with No focused, so Enter never goes on without it
    function endSignIn(message: { ok: boolean; line: string; button?: string; ask?: SignInAsk }) {
      if (!sign) return;
      const s = sign;
      s.box.end(message, !message.ask);
      if (message.ok) { s.ask.hidden = true; return; }
      if (message.ask) {
        s.question.textContent = message.ask.question;
        s.yes.textContent = message.ask.yes;
        s.no.textContent = message.ask.no;
        s.yes.disabled = false;
        s.no.disabled = false;
        s.box.acts.hidden = true;
        s.ask.hidden = false;
        shared.focusRing(s.no);
        return;
      }
      s.ask.hidden = true;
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
    // the screen fades in once its box has its size: the first-open setup's over the startup globe, the phone's over the board
    // with the wait line already in its box
    if (phone) startWait();
    if (root && root.classList) root.classList.add("in");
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
    again.hidden = false;
    action.hidden = false;
    if (root && root.classList) root.classList.add("in");
  });
})();
