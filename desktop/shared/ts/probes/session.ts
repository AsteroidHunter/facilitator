// session: the scripted ten-minute session of the judging list (root Testing Strategy,
// "The judging board"), the same steps in both builds: open each lane; select twenty
// cards in turn, scrolling each long reply to its end and back; put 500 characters
// into a composer through the DOM and clear it; open and close the home page and the
// file navigator; switch tabs thirty times; then sit still. the quick note step of the
// first build is gone: the board keeps that feature switched off. one promise with
// page timers and DOM calls; it never throws, and resolves with a summary per step
// and the time it took
(async () => { try {
  const t0 = Date.now();
  const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
  const steps: SessionStep[] = [];
  const step = async (name: string, run: () => Promise<unknown>) => {
    const began = Date.now();
    const entry: SessionStep = { step: name, startMs: began - t0, ms: 0, ok: true };
    try {
      entry.detail = await run();
    } catch (e) {
      entry.ok = false;
      entry.error = String((e && e.message) || e);
    }
    entry.ms = Date.now() - began;
    steps.push(entry);
  };
  const waitFor = async <T,>(check: () => T, ms: number): Promise<T | null> => {
    const end = Date.now() + ms;
    for (;;) {
      let v: T | null = null;
      try { v = check(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(100);
    }
  };
  const lanes = () => (lastState && typeof rowsOf === "function" ? rowsOf(lastState) : []);
  const typed: (el: HTMLElement) => boolean = el => el.dispatchEvent(new Event("input", { bubbles: true }));

  await step("open-lanes", async () => {
    const list = lanes();
    for (const lane of list) { setTab(lane); await sleep(5000); }
    return { lanes: list.length };
  });

  await step("cards", async () => {
    // twenty cards with replies, taken from the lanes in turn
    const byLane = new Map();
    for (const b of lastState!.boxes) {
      if (!els[b.id] || !(b.replies > 0)) continue;
      if (!byLane.has(b.project)) byLane.set(b.project, []);
      byLane.get(b.project).push(b);
    }
    const picks = [];
    for (let i = 0; picks.length < 20 && [...byLane.values()].some(list => i < list.length); i++)
      for (const list of byLane.values()) if (i < list.length && picks.length < 20) picks.push(list[i]);
    let scrolled = 0, tallest = 0;
    for (const b of picks) {
      if (activeProject !== b.project) { setTab(b.project); await sleep(1000); }
      select(b.id);
      await sleep(3000);
      const view = els[b.id] && els[b.id].replyview;
      if (!view) continue;
      const end = Math.max(0, view.scrollHeight - view.clientHeight);
      tallest = Math.max(tallest, view.scrollHeight);
      for (let y = 0; y < end; y += 300) { view.scrollTop = y; await sleep(100); }
      view.scrollTop = end;
      await sleep(1500);
      for (let y = end; y > 0; y -= 300) { view.scrollTop = y; await sleep(100); }
      view.scrollTop = 0;
      await sleep(3000);
      if (end > 0) scrolled += 1;
    }
    return { selected: picks.length, scrolled, tallestPx: tallest };
  });

  await step("composer", async () => {
    const id = selectedId;
    if (!id || !els[id]) throw new Error("no selected card");
    const ta = els[id].ta;
    const saved = ta.value;
    const text = "the quick session types five hundred characters into this composer, ".repeat(10).slice(0, 500);
    ta.focus();
    for (let n = 10; n <= 500; n += 10) {
      ta.value = text.slice(0, n);
      typed(ta);
      await sleep(100);
    }
    await sleep(2000);
    ta.value = saved;
    typed(ta);
    ta.blur();
    await sleep(1000);
    return { chars: 500 };
  });

  await step("home", async () => {
    setHome(true);
    await sleep(8000);
    setHome(false);
    await sleep(2000);
    return { opened: true };
  });

  await step("file-navigator", async () => {
    const list = typeof FILENAV_MOUNTS === "object" && FILENAV_MOUNTS ? Object.keys(FILENAV_MOUNTS) : [];
    if (!list.length) return { skipped: "no navigator lane" };
    const back = activeProject;
    setTab(list[0]);
    const row = await waitFor(() => {
      const host = fileNavHost();
      const rows = host && host._filenav ? Array.from(host._filenav.list.querySelectorAll<HTMLElement>(".fnavrow.file")) : [];
      return rows.find(r => /\.md\b/.test(r.title)) || rows[0] || null;
    }, 10000);
    if (!row) throw new Error("the navigator listed no file");
    row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const opened = await waitFor(() => fileNavView && fileNavOpen, 10000);
    await sleep(5000);
    fileNavClose();
    await sleep(2000);
    setTab(back);
    await sleep(1000);
    return { opened: !!opened };
  });

  await step("tab-switches", async () => {
    const list = lanes();
    if (!list.length) throw new Error("no lanes");
    for (let i = 0; i < 30; i++) { setTab(list[i % list.length]); await sleep(6000); }
    return { switches: 30 };
  });

  await step("settle", async () => {
    await sleep(60000);
    return {};
  });

  return { elapsedMs: Date.now() - t0, steps };
} catch (e) {
  return { error: String((e && e.message) || e) };
} })()
