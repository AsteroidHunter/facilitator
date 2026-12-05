// keys: installs once a capture-phase keydown recorder on the window, which sees a
// key before every listener of the board's (index.html:8959-8962, 9496-9503), and
// returns what it has recorded since: the key, its code and modifiers, whether it
// repeated and was trusted, where it landed, and defaultPrevented read after the
// dispatch has finished. nothing typed is kept beyond the page's own memory
(() => {
  try {
    const g = (window.__facilitatorProbes = window.__facilitatorProbes || {});
    if (!g.keys) {
      const rec: ProbeKeys = (g.keys = { installedAt: Date.now(), events: [] });
      const where: (el: Element | null) => string | null = el => {
        if (!el || !el.tagName) return null;
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
        return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
      };
      addEventListener("keydown", e => {
        const r: ProbeKey = {
          key: e.key, code: e.code, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey,
          repeat: e.repeat, trusted: e.isTrusted, t: Date.now(), target: where(e.target as Element | null),
          defaultPrevented: null,
        };
        rec.events.push(r);
        if (rec.events.length > 2000) rec.events.shift();
        setTimeout(() => { r.defaultPrevented = e.defaultPrevented; }, 0);
      }, true);
    }
    return { installedAt: g.keys.installedAt, count: g.keys.events.length, events: g.keys.events.slice() };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
})()
