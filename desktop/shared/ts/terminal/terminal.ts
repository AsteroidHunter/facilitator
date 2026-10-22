// the terminal panel's page, shared by both Mac apps: real shells in tabs, grouped by
// project, each drawn by xterm.js. it speaks only to window.facilitatorTerminal, the
// bridge its engine provides before this script runs (desktop/shared/README.md, The
// terminal); it starts nothing itself and reaches no server. the engine tells it
// which project is shown, and the page keeps that project's tabs on screen. a
// project whose folder is on one of the person's servers gets a line saying so: its
// shells run on this Mac
(() => {
  "use strict";
  const bridge = window.facilitatorTerminal;
  const keys = window.facilitatorTerminalKeys;
  // Berkeley Mono, by either of its family names (TX-02 since its second version),
  // where the person has it installed on this Mac: its maker's licence lets the
  // person use it in their terminals and lets no app carry it, so none is shipped
  // here. else the board's mono, IBM Plex Mono
  const BERKELEY = ["Berkeley Mono", "TX-02"];
  const MONO = '"Berkeley Mono", "TX-02", "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace';
  const SYSTEM_MONO = 'ui-monospace, "SF Mono", Menlo, monospace';
  const FONT_SIZE = 12;
  const FONT_RANGE = [8, 32];
  const FONT_WAIT_MS = 1500;
  const SCROLLBACK = 10000;
  // the magic box's two marks for its green button (MAGIC_GROW and MAGIC_SHRINK in
  // app/card-logic.js), and the card bar's cross (MAGIC_CROSS) for a tab's own
  const MARK: (d: string) => string = d => '<svg viewBox="0 0 10 10" fill="currentColor" stroke="currentColor" stroke-width=".6" ' +
    'stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"></path></svg>';
  const GROW = MARK("M1.8 1.8H6L1.8 6ZM8.2 8.2H4L8.2 4Z");
  const SHRINK = MARK("M4.2 4.2H0.8L4.2 0.8ZM5.8 5.8H9.2L5.8 9.2Z");
  const CROSS = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3333" ' +
    'stroke-linecap="round" aria-hidden="true"><path d="M1.936 1.936L8.064 8.064M8.064 1.936L1.936 8.064"></path></svg>';
  // the board's paper and ink, its green, must red and could ochre; ansi magenta is
  // a muted rose, so nothing on the panel is purple. the screen's own background is
  // the paper made clear, so the glass shows through it and xterm still keeps the
  // ink's contrast against the paper
  const THEME = {
    background: "#F5F4F100", foreground: "#211D17", cursor: "#211D17", cursorAccent: "#F5F4F1",
    selectionBackground: "#DCDCDC", selectionInactiveBackground: "#E6E4DF",
    black: "#211D17", red: "#A8442A", green: "#2F6B3C", yellow: "#8A6D1F",
    blue: "#3E5F8A", magenta: "#9A4E68", cyan: "#2E6E72", white: "#B9B2A6",
    brightBlack: "#75695A", brightRed: "#C2573A", brightGreen: "#3E8A4F", brightYellow: "#A88A2E",
    brightBlue: "#4F74A6", brightMagenta: "#B5647F", brightCyan: "#3E8C90", brightWhite: "#E6E2DA",
  };

  const tabsEl = document.getElementById("tabs")!;
  const screens = document.getElementById("screens")!;
  const where = document.getElementById("where")!;
  const grow = document.getElementById("grow")!;
  const panel = document.getElementById("panel")!;
  const groups: Map<string, TerminalGroup> = new Map();   // lane -> { lane, name, folder, server, tabs, active }
  const byId: Map<number, TerminalTab> = new Map();     // shell id -> tab
  const early: Map<number, string[]> = new Map();    // shell id -> output that came before its start was answered
  let shown: string | null = null;           // the lane on screen
  let fontSize = FONT_SIZE;
  let fontFamily = MONO;
  let face = "";
  let fontsReady: Promise<void> | null = null;
  let starting = 0;
  let big = false;      // the engine expanded the panel
  let moving = false;   // the engine is moving the panel, and the shells keep their size until it lands

  if (!bridge || !keys || typeof Terminal !== "function") {
    const note = document.createElement("div");
    note.className = "note";
    note.textContent = "The terminal runs inside the Facilitator app.";
    screens.appendChild(note);
    return;
  }

  const basename: (p: string) => string = p => String(p || "").replace(/\/+$/, "").split("/").pop() || "/";

  // whether this Mac has a family installed: a line set in it, with a system face
  // to fall back on, measures other than that system face alone. a font the page
  // does not load cannot be asked of document.fonts, which says yes to any name
  function installed(family: string) {
    const pen = document.createElement("canvas").getContext("2d")!;
    const width: (font: string) => number = font => { pen.font = font; return pen.measureText("mmmmmmmmmmlli10OQ@#").width; };
    return ["monospace", "serif"].some(base => width(`72px "${family}", ${base}`) !== width(`72px ${base}`));
  }

  // Berkeley Mono at once where it is installed; else the board's mono once its
  // sheet and face have come, or the system's when they take too long: xterm
  // measures its cells once, so the face must not change later
  function fonts(): Promise<void> {
    if (fontsReady) return fontsReady;
    face = BERKELEY.find(installed) || "";
    if (face) return (fontsReady = Promise.resolve());
    const cap = new Promise(done => setTimeout(done, FONT_WAIT_MS));
    const sheet = document.querySelector<HTMLLinkElement>('link[href*="fonts.googleapis.com/css2"]');
    const sheetLoaded = !sheet || sheet.sheet ? Promise.resolve() : new Promise(done => {
      sheet.addEventListener("load", done, { once: true });
      sheet.addEventListener("error", done, { once: true });
    });
    const plex = `${FONT_SIZE}px "IBM Plex Mono"`;
    fontsReady = Promise.race([sheetLoaded.then(() => document.fonts.load(plex)), cap])
      .catch((): null => null)
      .then(() => {
        const ready = [...document.fonts].some(f => f.family.replace(/"/g, "") === "IBM Plex Mono" && f.status === "loaded");
        fontFamily = ready ? MONO : SYSTEM_MONO;
        face = ready ? "IBM Plex Mono" : "system";
      });
    return fontsReady;
  }

  function groupFor(lane: string): TerminalGroup {
    let g = groups.get(lane);
    if (!g) {
      g = { lane, name: lane, folder: "", server: "", tabs: [], active: null };
      groups.set(lane, g);
    }
    return g;
  }

  // the shown project's line: where its folder is, when that is a server
  function whereLine(g: TerminalGroup | null | undefined) {
    return g && g.server ? `${g.name}'s folder is on ${g.server}. This shell runs on this Mac.` : "";
  }

  function activeTab() {
    const g = shown ? groups.get(shown) : null;
    return g ? g.active : null;
  }

  function label(tab: TerminalTab) {
    if (!tab.button) return;
    tab.button.querySelector(".name")!.textContent = tab.title || basename(tab.folder) || tab.lane;
    tab.button.querySelector(".what")!.textContent = tab.ended ? "ended" : tab.process;
    tab.button.classList.toggle("ended", tab.ended);
    tab.button.title = tab.folder || "";
  }

  // the press on the bar's glass (glassPress in app/index.html): a piece takes
  // .pressed while the pointer holds it, for at least GLASS_PRESS_MIN so a quick click
  // still shows it, and a pill grows across by the pixels a 32px circle grows by
  const GLASS_PRESS_MIN = 120;
  const GLASS_GROW = 32 * 0.06;
  function pressable(el: HTMLElement & NamedEventListeners) {
    let since = 0, timer = 0;
    el.addEventListener<PointerEvent & { target: Element }>("pointerdown", e => {
      if (e.button !== 0 || e.target.closest(".x")) return;
      clearTimeout(timer);
      since = performance.now();
      el.style.setProperty("--press-x", String(1 + GLASS_GROW / el.offsetWidth));
      el.classList.add("pressed");
    });
    const release = () => {
      if (!el.classList.contains("pressed")) return;
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove("pressed"), Math.max(0, since + GLASS_PRESS_MIN - performance.now()));
    };
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(type, release);
  }

  // a tab is one of the board's glass pills (terminal.css)
  function makeButton(tab: TerminalTab) {
    const b = document.createElement("div");
    b.className = "tab";
    b.setAttribute("role", "tab");
    const name = document.createElement("span");
    name.className = "name";
    const what = document.createElement("span");
    what.className = "what";
    const x = document.createElement("button");
    x.className = "x";
    x.type = "button";
    x.title = "Close Tab (⌘W)";
    x.setAttribute("aria-label", "Close tab");
    x.innerHTML = CROSS;
    b.append(name, what, x);
    b.addEventListener("mousedown", e => { if (e.target !== x) { e.preventDefault(); select(tab); } });
    x.addEventListener("click", e => { e.stopPropagation(); closeTab(tab); });
    pressable(b);
    tab.button = b;
    label(tab);
    return b;
  }

  function render() {
    const g = shown ? groups.get(shown) : null;
    const want = g ? g.tabs.map(t => t.button || makeButton(t)) : [];
    tabsEl.replaceChildren(...want);
    if (g) for (const t of g.tabs) t.button!.setAttribute("aria-selected", String(t === g.active));
    const line = whereLine(g);
    if (where.textContent !== line) where.textContent = line;
    if (where.hidden !== !line) {
      where.hidden = !line;
      refit(activeTab());
    }
  }

  // the cols and rows that fit, told to the shell when they change; while the panel
  // moves they wait for it to land, so the shell is resized once and not at every step
  function refit(tab: TerminalTab | null) {
    if (moving || !tab || !tab.opened || tab.lane !== shown || !tab.el.classList.contains("shown")) return;
    try { tab.fit!.fit(); } catch (e) { return; }
    if (tab.term!.cols !== tab.cols || tab.term!.rows !== tab.rows) {
      tab.cols = tab.term!.cols;
      tab.rows = tab.term!.rows;
      if (tab.id !== null && !tab.ended) bridge.resize(tab.id, tab.cols, tab.rows);
    }
  }

  // the panel's new size from the engine, for a page that nobody sees: such a page
  // is not told its size until it is drawn again, so the screen's box is taken to
  // grow by what the panel grew (the pills and the margins stay put), and the
  // cells are counted as the fit addon counts them. a page on screen fits itself
  function fitTo(tab: TerminalTab | null, width: number, height: number) {
    if (moving || !tab || !tab.opened || tab.lane !== shown || !tab.el.classList.contains("shown")) return;
    if (!(width > 0 && height > 0) || (width === innerWidth && height === innerHeight)) {
      refit(tab);
      return;
    }
    const cell = tab.term!._core._renderService.dimensions.css.cell;   // what the fit addon reads
    if (!cell.width || !cell.height) return;
    const box = getComputedStyle(tab.el);
    const ruler = tab.term!.options.scrollback === 0 ? 0 : (tab.term!.options.overviewRuler || {} as TerminalRulerOptions).width || 14;
    const cols = Math.max(2, Math.floor((parseInt(box.width) + width - innerWidth - ruler) / cell.width));
    const rows = Math.max(1, Math.floor((parseInt(box.height) + height - innerHeight) / cell.height));
    if (cols === tab.term!.cols && rows === tab.term!.rows) return;
    tab.term!.resize(cols, rows);
    tab.cols = cols;
    tab.rows = rows;
    if (tab.id !== null && !tab.ended) bridge.resize(tab.id, cols, rows);
  }

  function select(tab: TerminalTab) {
    const g = groups.get(tab.lane);
    if (!g || !g.tabs.includes(tab)) return;
    g.active = tab;
    if (tab.lane !== shown) return;
    for (const t of g.tabs) t.el.classList.toggle("shown", t === tab);
    render();
    refit(tab);
    if (tab.opened) tab.term!.focus();
  }

  function showLane(project: TerminalProject) {
    const g = groupFor(project.lane);
    g.name = project.name || project.lane;
    if (project.folder) g.folder = project.folder;
    g.server = typeof project.server === "string" ? project.server : "";
    shown = project.lane;
    for (const el of screens.querySelectorAll(".screen")) el.classList.remove("shown");
    if (g.active) {
      g.active.el.classList.add("shown");
      refit(g.active);
    }
    render();
  }

  // a new tab in the lane: its record at once, so no second one is started for the
  // same lane meanwhile, then its xterm once the face is known, then its shell
  function newTab(lane: string | null) {
    if (!lane) return null;
    const g = groupFor(lane);
    const el = document.createElement("div");
    el.className = "screen";
    screens.appendChild(el);
    const tab: TerminalTab = { id: null, lane, folder: g.folder, shell: "", process: "", title: "", term: null, fit: null, el,
                  button: null, opened: false, ended: false, closing: false, cols: 0, rows: 0 };
    g.tabs.push(tab);
    select(tab);
    starting += 1;
    fonts().then(() => openTab(tab)).finally(() => { starting -= 1; });
    return tab;
  }

  async function openTab(tab: TerminalTab) {
    const term = new Terminal({
      fontFamily, fontSize, scrollback: SCROLLBACK, theme: THEME, cursorBlink: false, cursorStyle: "block",
      macOptionIsMeta: false, rightClickSelectsWord: true, minimumContrastRatio: 4.5,
      drawBoldTextInBrightColors: false, allowProposedApi: false,
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    tab.term = term;
    tab.fit = fit;
    const g = groups.get(tab.lane);
    // xterm measures as it opens, so the screen is shown for that moment
    const wasShown = tab.el.classList.contains("shown");
    tab.el.classList.add("shown");
    term.open(tab.el);
    try { fit.fit(); } catch (e) { /* measured again when shown */ }
    if (!wasShown) tab.el.classList.remove("shown");
    tab.opened = true;
    tab.cols = term.cols;
    tab.rows = term.rows;
    term.onData(data => { if (tab.id !== null && !tab.ended) bridge.write(tab.id, data); });
    term.onTitleChange(title => { tab.title = title; label(tab); });
    term.onBell(() => { if (typeof bridge.bell === "function") bridge.bell(); });
    // the terminal's own keys are taken on the document, before xterm sees them
    term.attachCustomKeyEventHandler(e => !keys.commandFor(e));
    let started: TerminalStarted;
    try {
      started = await bridge.start({ lane: tab.lane, cols: term.cols, rows: term.rows });
    } catch (error) {
      tab.ended = true;
      term.write("\r\n" + String((error && error.message) || error || "The shell did not start.") + "\r\n");
      label(tab);
      return;
    }
    tab.id = started.id;
    tab.folder = started.folder || tab.folder;
    tab.shell = started.shell || "";
    tab.process = basename(tab.shell);
    byId.set(tab.id, tab);
    const waiting = early.get(tab.id);
    early.delete(tab.id);
    if (waiting) for (const data of waiting) term.write(data);
    label(tab);
    if (tab.closing) { tab.closing = false; closeTab(tab); return; }
    if (g && g.active === tab && tab.lane === shown) {
      refit(tab);
      term.focus();
    }
  }

  // asks the engine, which asks the person first when a job runs; the tab goes when
  // its shell's exit comes back
  async function closeTab(tab: TerminalTab | null) {
    if (!tab || tab.closing) return;
    if (tab.ended) { removeTab(tab); return; }
    tab.closing = true;
    if (tab.id === null) return;   // closed once its start is answered
    let ok = false;
    try { ok = await bridge.close(tab.id); } catch (e) { ok = false; }
    if (!ok) tab.closing = false;
  }

  // the last tab of the shown project closing hides the panel, as closing the last
  // tab closes a Terminal window
  function removeTab(tab: TerminalTab) {
    const g = groups.get(tab.lane);
    const at = g ? g.tabs.indexOf(tab) : -1;
    if (at < 0) return;
    g!.tabs.splice(at, 1);
    if (tab.id !== null) byId.delete(tab.id);
    if (tab.term) tab.term.dispose();
    tab.el.remove();
    if (tab.button) tab.button.remove();
    if (g!.active === tab) g!.active = g!.tabs[Math.min(at, g!.tabs.length - 1)] || null;
    if (tab.lane !== shown) return;
    if (g!.active) select(g!.active);
    else {
      render();
      bridge.hide();
    }
  }

  function exited(id: number, code: number, signal: number) {
    const tab = byId.get(id);
    if (!tab) return;
    tab.ended = true;
    if (tab.closing || (code === 0 && !signal)) {
      removeTab(tab);
      return;
    }
    tab.term!.write("\r\n[Process completed]\r\n");
    label(tab);
  }

  function step(by: number) {
    const g = shown ? groups.get(shown) : null;
    if (!g || !g.active || g.tabs.length < 2) return;
    const at = g.tabs.indexOf(g.active);
    select(g.tabs[(at + by + g.tabs.length) % g.tabs.length]);
  }

  function setFont(size: number) {
    fontSize = Math.max(FONT_RANGE[0], Math.min(FONT_RANGE[1], size));
    for (const g of groups.values())
      for (const t of g.tabs) if (t.term) t.term.options.fontSize = fontSize;
    refit(activeTab());
  }

  function fade(to: number, ms: number) {
    if (!(to >= 0 && to <= 1)) return;
    void panel.offsetWidth;   // the strength it has now is where a fade sets off from
    panel.style.transition = ms > 0 ? `opacity ${ms}ms ease` : "none";
    panel.style.opacity = String(to);
  }

  function showBig(on: boolean) {
    big = on;
    document.body.classList.toggle("big", on);
    const words = on ? "Reduce the terminal" : "Expand the terminal";
    grow.innerHTML = on ? SHRINK : GROW;
    grow.title = words;
    grow.setAttribute("aria-label", words);
  }

  function ensureTab() {
    if (!shown) return;
    const g = groupFor(shown);
    if (!g.tabs.length) newTab(shown);
    else if (g.active) select(g.active);
  }

  function run(name: string, message: TerminalRunOptions = {}) {
    const g = shown ? groups.get(shown) : null;
    const tab = g ? g.active : null;
    if (name === "new-tab") newTab(shown);
    else if (name === "close-tab") closeTab(tab);
    else if (name === "clear") { if (tab && tab.term) tab.term.clear(); }
    else if (name === "select-all") { if (tab && tab.term) tab.term.selectAll(); }
    else if (name === "next-tab") step(1);
    else if (name === "previous-tab") step(-1);
    else if (name === "font-bigger") setFont(fontSize + 1);
    else if (name === "font-smaller") setFont(fontSize - 1);
    else if (name === "font-reset") setFont(FONT_SIZE);
    else if (name === "toggle") bridge.hide();   // drawn only while shown, so here the key hides it
    else if (name === "shown") ensureTab();
    // the engine moved or sized the panel: a page nobody sees draws no frames, so its
    // resize observer waits, while the shell should have its new size at once
    else if (name === "fit") fitTo(activeTab(), message.width!, message.height!);
    // the engine expanded the panel or put it back (the green button's mark and
    // words follow it, as the magic box's do), and is moving it or has landed it
    else if (name === "big") showBig(message.on === true);
    else if (name === "moving") moving = message.on === true;
    // how far the panel's foot runs on below the window's, out of view: the screens
    // stop that far up, so no line of a shell is ever under the foot
    else if (name === "below") panel.style.setProperty("--below", Math.max(0, Number(message.points) || 0) + "px");
    // the panel's strength, at once or over ms on ease, as the magic box fades where
    // it stands with Reduce motion
    else if (name === "fade") fade(Number(message.to), Number(message.ms));
    else if (/^select-[1-9]$/.test(name) && g && g.tabs.length) {
      // Command+9 is the last tab, as in Safari and Terminal
      const n = Number(name.slice(7));
      select(n === 9 ? g.tabs[g.tabs.length - 1] : g.tabs[n - 1] || tab!);
    }
  }

  // the terminal's keys anywhere on the page: in the shell, on the tab bar, on a button
  document.addEventListener("keydown", e => {
    const name = keys.commandFor(e);
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    run(name);
  }, true);

  bridge.on(message => {
    if (!message || typeof message !== "object") return;
    if (message.type === "data") {
      const tab = byId.get(message.id);
      if (tab) tab.term!.write(message.data);
      else if (starting > 0) {
        if (!early.has(message.id)) early.set(message.id, []);
        early.get(message.id)!.push(message.data);
      }
    } else if (message.type === "exit") {
      exited(message.id, message.code, message.signal);
    } else if (message.type === "project") {
      showLane(message);
      // a project shown for the first time while the panel is up gets its shell
      if (message.visible) ensureTab();
    } else if (message.type === "title") {
      const tab = byId.get(message.id);
      if (tab && typeof message.process === "string") {
        tab.process = message.process;
        label(tab);
      }
    } else if (message.type === "command" && typeof message.name === "string") {
      run(message.name, message);
    }
  });

  new ResizeObserver(() => requestAnimationFrame(() => refit(activeTab()))).observe(screens);
  // a press on the panel's buttons leaves the keys in the shell, as a press on a tab does
  for (const id of ["grow", "add", "hide"])
    document.getElementById(id)!.addEventListener("mousedown", e => e.preventDefault());
  pressable(document.getElementById("add")!);
  document.getElementById("add")!.addEventListener("click", () => run("new-tab"));
  document.getElementById("hide")!.addEventListener("click", () => bridge.hide());
  // the green button asks the engine, which expands the panel or puts it back; an
  // engine that cannot leaves it out
  if (typeof bridge.expand === "function") grow.addEventListener("click", () => bridge.expand!());
  else grow.hidden = true;

  // the panel's top edge drags it taller or shorter, when the engine can do that
  const edge = document.getElementById("edge")!;
  if (typeof bridge.resizePanel !== "function") edge.classList.add("off");
  else {
    let last: number | null = null;
    edge.addEventListener("pointerdown", e => {
      last = e.screenY;
      edge.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    edge.addEventListener("pointermove", e => {
      if (last === null || e.screenY === last) return;
      const dy = e.screenY - last;
      last = e.screenY;
      bridge.resizePanel!(dy);
    });
    const end: (e: PointerEvent) => void = e => {
      last = null;
      try { edge.releasePointerCapture(e.pointerId); } catch (err) { /* not captured */ }
    };
    edge.addEventListener("pointerup", end);
    edge.addEventListener("pointercancel", end);
  }

  fonts();

  // what a test reads and does, the same things a person sees and types
  const linesOf = (tab: TerminalTab | null | undefined, count: number): string[] => {
    if (!tab || !tab.term) return [];
    const buffer = tab.term.buffer.active;
    const out: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      out.push(line ? line.translateToString(true) : "");
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return out.slice(-count);
  };
  window.facilitatorTerminalPage = {
    state: () => ({
      shown, fontSize, fontFamily, face, big, moving, viewport: [innerWidth, innerHeight], visibility: document.visibilityState,
      round: getComputedStyle(panel).borderTopLeftRadius, below: getComputedStyle(panel).getPropertyValue("--below").trim(),
      opacity: Number(getComputedStyle(panel).opacity),
      where: where.hidden ? "" : where.textContent,
      groups: [...groups.values()].map(g => ({
        lane: g.lane, name: g.name, folder: g.folder, server: g.server,
        tabs: g.tabs.map(t => ({ id: t.id, folder: t.folder, process: t.process, active: t === g.active,
                                 ended: t.ended, cols: t.term ? t.term.cols : 0, rows: t.term ? t.term.rows : 0 })),
      })),
    }),
    lines: ({ id = null, count = 40 } = {}) => linesOf(id === null ? activeTab() : byId.get(id), count),
    type: text => {
      const tab = activeTab();
      if (!tab || !tab.term) return false;
      tab.term.input(String(text), true);
      return true;
    },
    selection: () => {
      const tab = activeTab();
      return tab && tab.term ? tab.term.getSelection() : "";
    },
    run,
  };
})();
