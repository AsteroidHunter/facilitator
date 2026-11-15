// caret: the J1 proxy (root Testing Strategy, J1). the caret is put, through the DOM,
// at 20 positions in the selected card's composer and 20 in the file navigator's
// editor (line starts, mid-line, after an emoji, inside and at the end of a wrapped
// line), and at each the board's block caret (#fatcaret, index.html:10911-10927) is
// compared with the engine's own caret rectangle for the same position: the
// horizontal gap in pixels, and whether the two sit on the same row. the composer's
// words are put back afterwards and the navigator's file is closed unchanged
(async () => { try {
  const began = Date.now();
  const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
  const frames: (n: number) => Promise<void> = n => new Promise<void>(done => {
    const step: (k: number) => void = k => (k ? requestAnimationFrame(() => step(k - 1)) : done());
    step(n);
  });
  const waitFor = async <T,>(check: () => T, ms: number): Promise<T | null> => {
    const end = Date.now() + ms;
    for (;;) {
      let v: T | null = null;
      try { v = check(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(50);
    }
  };
  const median: (xs: number[]) => number | null = xs => {
    if (!xs.length) return null;
    const s = xs.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const round: (x: number | null | undefined) => number | null = x => (x === null || x === undefined ? null : Math.round(x * 100) / 100);
  const COMPOSER_TEXT = "Caret check, the first line\n" +
    "A second line with an emoji \u{1F600} in the middle of it\n" +
    "A long line that has to wrap: " + "words that fill the composer across its whole width ".repeat(6) + "end\n" +
    "Last line";

  // twenty positions over a text: every line's start, middle and end, the spot
  // right after the first emoji, and four more inside the longest line
  function positionsFor(text: string) {
    const lines = [];
    let at = 0;
    for (const line of text.split("\n")) {
      lines.push({ from: at, to: at + line.length, text: line });
      at += line.length + 1;
    }
    const out: { pos: number; kind: string }[] = [];
    const add = (pos: number, kind: string) => {
      if (out.length < 20 && pos >= 0 && pos <= text.length && !out.some(p => p.pos === pos)) out.push({ pos, kind });
    };
    for (const l of lines) {
      if (!l.text.length) continue;
      add(l.from, "line-start");
      add(l.from + Math.floor(l.text.length / 2), "mid-line");
      add(l.to, "line-end");
    }
    const emoji = /\p{Extended_Pictographic}/u.exec(text);
    if (emoji) add(emoji.index + emoji[0].length, "after-emoji");
    const longest = lines.reduce((a, b) => (b.text.length > a.text.length ? b : a), lines[0]);
    for (const f of [0.2, 0.4, 0.6, 0.8, 0.3, 0.5, 0.7, 0.9, 0.1, 0.25, 0.75, 0.35, 0.65])
      add(longest.from + Math.floor(longest.text.length * f), "wrapped-line");
    return out;
  }

  function blockRect() {
    const bar = document.getElementById("fatcaret");
    if (!bar || !bar.classList.contains("on")) return null;
    const r = bar.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }

  function engineRect() {
    const sel = getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects();
    let r = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    return r && r.height > 0 ? r : null;
  }

  // put the caret at pos: through the DOM selection when an editor view maps its
  // positions to the DOM, through the field's own selection range otherwise
  async function placeAt(target: CaretTarget, pos: number) {
    if (target.view) {
      const at = target.view.domAtPos(pos);
      target.view.focus();
      getSelection()!.collapse(at.node, at.offset);
    } else {
      target.field!.focus();
      target.field!.setSelectionRange(pos, pos);
    }
    await frames(2);
    await sleep(40);
    await frames(1);
  }

  async function measure(target: CaretTarget, text: string) {
    const samples = [];
    for (const { pos, kind } of positionsFor(text)) {
      await placeAt(target, pos);
      const block = blockRect();
      const engine = target.view ? engineRect() : null;
      const head = target.view ? target.view.state.selection.main.head : null;
      const s: CaretSample = { pos, kind, block: !!block, engine: !!engine, cmHead: head };
      if (block && engine) {
        s.gapX = round(Math.abs(block.left - engine.left));
        const overlap = Math.min(block.bottom, engine.bottom) - Math.max(block.top, engine.top);
        s.sameRow = overlap > 0.5 * Math.min(block.height, engine.height);
      }
      samples.push(s);
    }
    const gaps = samples.filter(s => typeof s.gapX === "number").map(s => s.gapX!);
    return {
      positions: samples.length, measured: gaps.length,
      medianGapPx: round(median(gaps)), maxGapPx: gaps.length ? round(Math.max(...gaps)) : null,
      rowMismatches: samples.filter(s => s.sameRow === false).length,
      noBlock: samples.filter(s => !s.block).length, noEngineRect: samples.filter(s => !s.engine).length,
      formatted: !!target.view, samples,
    };
  }

  const result: { composer: CaretResult; navigator: CaretResult } = { composer: null, navigator: null };
  const backTab = typeof activeProject === "undefined" ? null : activeProject;

  // the selected card's composer, or the first card of the lane on screen
  try {
    let id = selectedId;
    if (!id || !els[id]) {
      const b = lastState!.boxes.find(x => x.project === activeProject && els[x.id]);
      if (b) { select(b.id); id = b.id; }
    }
    if (!id || !els[id]) throw new Error("no card to type in");
    const ta = els[id].ta;
    const saved = ta.value;
    ta.value = COMPOSER_TEXT;
    await frames(2);
    const field = window.ComposeFormat && window.ComposeFormat.fieldOf(ta);
    const view = field && field.view ? field.view : null;
    try {
      result.composer = await measure({ view, field: ta }, view ? view.state.doc.toString() : ta.value);
    } finally {
      ta.value = saved;
      ta.blur();
    }
  } catch (e) {
    result.composer = { error: String((e && e.message) || e) };
  }

  // the file navigator's editor, on the first lane it is mounted on
  try {
    const lanes = typeof FILENAV_MOUNTS === "object" && FILENAV_MOUNTS ? Object.keys(FILENAV_MOUNTS) : [];
    if (!lanes.length) {
      result.navigator = { skipped: "no navigator lane on this board" };
    } else {
      const lane = lanes[0];
      if (activeProject !== lane) setTab(lane);
      const row = await waitFor(() => {
        const host = fileNavHost();
        const rows = host && host._filenav ? Array.from(host._filenav.list.querySelectorAll<HTMLElement>(".fnavrow.file")) : [];
        return rows.find(r => /\.md\b/.test(r.title)) || rows[0] || null;
      }, 10000);
      if (!row) throw new Error("the navigator listed no file");
      row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const view = await waitFor(() => (fileNavView && fileNavOpen ? fileNavView : null), 10000);
      if (!view) throw new Error("the navigator's editor did not open");
      await frames(2);
      try {
        result.navigator = await measure({ view, field: null }, view.state.doc.toString());
      } finally {
        view.contentDOM.blur();
        fileNavClose();
      }
    }
  } catch (e) {
    result.navigator = { error: String((e && e.message) || e) };
  } finally {
    try { if (backTab && activeProject !== backTab) setTab(backTab); } catch (e) {}
  }

  const all = [result.composer, result.navigator]
    .flatMap(r => (r && r.samples ? r.samples : []))
    .filter(s => typeof s.gapX === "number").map(s => s.gapX!);
  return {
    composer: result.composer, navigator: result.navigator,
    all: { measured: all.length, medianGapPx: round(median(all)), maxGapPx: all.length ? round(Math.max(...all)) : null },
    elapsedMs: Date.now() - began,
  };
} catch (e) {
  return { error: String((e && e.message) || e) };
} })()
