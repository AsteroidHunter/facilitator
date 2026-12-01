/* The Mac's narrow view hosts the real phone document. No phone markup or
   styling belongs here. Handoffs are synchronous, after both live pages are
   ready, so input cannot arrive between taking a draft and handing it over.
   The phone page is loaded on the first narrow and kept while the window may
   narrow again; two minutes after the board is back on show it is let go (drop),
   with everything this host holds of it, and the next narrow loads it afresh. */
(function (root) {
  "use strict";
  function portrait(width: number, height: number, leftRight: number, wasPortrait?: boolean) {
    return height > width * (1.2 + (wasPortrait ? -.06 : .06)) ||
      width < leftRight * (.5 + (wasPortrait ? .04 : -.04));
  }
  function readDrafts(els: Record<string, PhoneViewParts>, shelf: Record<string, PhoneViewDraft> = {}) {
    const drafts: Record<string, PhoneViewDraft> = {};
    for (const [id, saved] of Object.entries<PhoneViewDraft>(shelf)) drafts[id] = { ...saved, replyTop: saved.top || 0 };
    for (const [id, el] of Object.entries<PhoneViewParts>(els)) {
      if (!el.ta) continue;
      const ta = el.ta;
      drafts[id] = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd,
        dir: ta.selectionDirection, raw: el.reply?.dataset.raw, focus: !!el.field?.focused(), replyTop: el.replyview?.scrollTop || 0 };
    }
    return drafts;
  }
  function writeDraft(el: PhoneViewParts | null | undefined, saved: PhoneViewDraft) {
    if (!el?.ta) return;
    el.ta.value = saved.value;
    el.ta.setSelectionRange(saved.start || 0, saved.end || 0, saved.dir || "none");
    el.tick?.();
    if (el.replyview) el.replyview.scrollTop = saved.replyTop || 0;
  }
  function createHost(options: PhoneViewHostOptions): PhoneViewHost {
    let child: PhoneViewAdapter | null = null, childWindow: Window | null = null, frame: HTMLIFrameElement | null = null, wanted = false, active = false;
    let transferring = false, timer: number | null = null, failed = false;
    let composing = false, lastPhone: PhoneViewState | null = null, recovering = false;
    // the view's page is reloading itself onto new code (lost): the view stays on
    // screen with no word of its own until the page that loads is on show
    let reloading = false;
    // the phone document hears the board's live line through the board's own
    // (options.line, board-line.js relay) and opens none of its own
    let relay: BoardLineClient | null = null;
    // the phone page is let go this long after the board is back on show. A kept
    // hidden page costs memory and a reading of the board on every change, and a
    // fresh load costs about half a second more on the next narrow: at the rate the
    // board changes in use, two minutes is where the page's upkeep adds up to that
    // load, and a drag back or a display change returns within seconds, well inside it
    const DROP_MS = options.dropMs ?? 120000, DROP_RETRY_MS = 5000;
    let dropTimer: number | null = null;
    const doc: PhoneViewDocument = options.window.document, win = options.window;
    const status = doc.createElement("div");
    status.id = "phoneviewstatus"; status.setAttribute("role", "status"); status.hidden = true;
    doc.body.append(status);
    doc.addEventListener("compositionstart", () => { composing = true; }, true);
    doc.addEventListener("compositionend", () => { composing = false; schedule(); }, true);
    function note(text: string) { status.textContent = text; status.hidden = !text; }
    function schedule() {
      if (timer) return;
      timer = win.setTimeout(() => { timer = null; tick(); }, 120);
    }
    function stopDrop() { if (dropTimer) win.clearTimeout(dropTimer); dropTimer = null; }
    // the board is on show with the phone page still held: the wait before it is let go begins
    function armDrop() { if (!wanted && frame && !dropTimer) dropTimer = win.setTimeout(drop, DROP_MS); }
    // lets the phone page go: only a page that is not on show, is not wanted, and has
    // handed everything over, and not while it holds typing, attachments or sends. What
    // this host holds of the page (its window, adapter, relay and last copy) goes before
    // the frame does, so the page's own pagehide (lost) finds nothing and says nothing,
    // and the document can be collected
    function drop() {
      stopDrop();
      if (!frame || wanted || active || transferring || recovering || reloading) return false;
      if (child && (composing || child.busy())) { dropTimer = win.setTimeout(drop, DROP_RETRY_MS); return false; }
      if (relay) { relay.stop(); relay = null; }
      const gone = frame;
      frame = null; child = null; childWindow = null; lastPhone = null; failed = false;
      gone.remove();
      note("");
      return true;
    }
    function mount() {
      if (frame) return;
      stopDrop();
      const made = frame = doc.createElement("iframe"); frame.id = "phoneview";
      frame.title = "Facilitator phone view";
      frame.hidden = true;
      // the microphone for the phone page's speech to text, as on the phone
      frame.setAttribute("allow", "clipboard-read; clipboard-write; microphone");
      frame.src = "/m?mac=1";
      // a frame that was let go says nothing
      frame.addEventListener("load", () => {
        if (frame !== made) return;
        if (!child) {
          failed = true; note("Phone view could not load. Reload to try again.");
          // a page that reloaded itself (lost) and did not come back gives the Mac back
          if (!active && !made.hidden) show(false);
        }
        tick();
      });
      frame.addEventListener("error", () => { if (frame !== made) return; failed = true; tick(); });
      doc.body.appendChild(frame);
    }
    function show(on: boolean) {
      active = on; reloading = false;
      win.macPhoneInactive = on;
      if (childWindow) childWindow.macPhoneInactive = !on;
      // each page's clocks run only while it is the one on show (card-logic.js syncSpinner)
      if (typeof Event === "function") for (const w of [win, childWindow]) w?.dispatchEvent?.(new Event("macphoneview"));
      frame!.hidden = !on;
      doc.body.classList.toggle("phoneview-active", on);
      // Inert siblings preserve their layout boxes for the unchanged fit math.
      for (const el of doc.body.children) {
        if (el === frame || el === status || el.tagName === "SCRIPT") continue;
        if (on) {
          if (!el.hasAttribute("data-phone-inert")) el.dataset.phoneInert = el.inert ? "1" : "0";
          el.inert = true;
        } else if (el.hasAttribute("data-phone-inert")) {
          el.inert = el.dataset.phoneInert === "1"; delete el.dataset.phoneInert;
        }
      }
      if (on) childWindow!.focus();
      else win.focus();
    }
    function tick() {
      if (transferring) return;
      if (recovering) {
        if (!options.adapter.ready(lastPhone!)) { schedule(); return; }
        try { options.adapter.restore(lastPhone!); recovering = false; }
        catch (_) { schedule(); return; }
      }
      const target = wanted;
      if (target && !frame) mount();
      // the view turned off while its page reloaded itself: the Mac, which holds the words, comes back
      if (target === active) {
        if (reloading && !target) show(false);
        note("");
        armDrop();
        return;
      }
      if (!child) {
        note(failed ? "Phone view could not load. Reload to try again." : reloading ? "" : "Loading phone view\u00a0...");
        if (!failed) schedule();
        return;
      }
      const from = active ? child : options.adapter, into = target ? child : options.adapter;
      if (composing || from.busy()) {
        note("Keeping this view until typing, attachments or sends are finished. Retry or remove any failed item.");
        schedule(); return;
      }
      const snapshot = from.capture();
      if (!into.ready(snapshot)) { note(reloading ? "" : "Waiting for the board before switching views\u00a0..."); schedule(); return; }
      transferring = true;
      try {
        from.prepare?.();
        const state = from.capture(); // includes attachments prepared above
        into.restore(state);
        if (active) lastPhone = state;
        show(target);
        into.focus?.(state);
        note("");
        armDrop();
      } catch (_) {
        note("Keeping your draft here until the other view is ready.");
        schedule();
        return;
      } finally { transferring = false; }
      options.changed?.();
    }
    return {
      request(on) {
        wanted = !!on;
        if (wanted) stopDrop();
        tick();
      },
      drop,
      connect(source, adapter) {
        if (!frame || source !== frame.contentWindow) return false;
        try { if (source.location.origin !== win.location.origin) return false; }
        catch (_) { return false; }
        childWindow = source; child = adapter; failed = false;
        source.macPhoneInactive = !active;
        options.childConnected?.(source);
        tick(); return true;
      },
      accepts(source) { return !!frame && source === frame.contentWindow; },
      listen(source, page) {
        if (!options.line || source !== childWindow) return null;
        if (relay) relay.stop();
        relay = options.line.relay(page);
        return relay;
      },
      current() { return active && child ? child.capture() : null; },
      active() { return active; },
      refresh: tick,
      lost(source, reloadingItself) {
        if (source !== childWindow) return;
        if (relay) { relay.stop(); relay = null; }
        if (active) {
          // pagehide can follow a navigation or the whole app closing. Take
          // a final text copy even if preparing an attachment or repaint fails.
          try { if (!child!.busy()) child!.prepare?.(); } catch (_) {}
          lastPhone = child!.capture();
          try { options.adapter.restore(lastPhone); }
          catch (_) { recovering = true; schedule(); }
          // a page reloading itself onto new code keeps the view on screen, and
          // the page that loads is handed the words back as it connects (tick),
          // as any switch into the view is. one that does not load gives the
          // Mac back (the frame's load)
          if (reloadingItself) { active = false; reloading = true; }
          else show(false);
        }
        child = null; childWindow = null; failed = !reloadingItself;
        if (!reloadingItself) note("Phone view closed. Your words are kept on the Mac board. Reload to reconnect.");
      },
    };
  }
  root.MacPhoneView = { portrait, readDrafts, writeDraft, createHost };
})(globalThis);
