/* The board's own folder picker: what "Open a new folder" opens on the Mac
   board, the typed page and the phone page, in place of the system's folder
   window. The approved mocks are its spec: the panel is mocks A and B in one,
   with a list (Name, Modified, Items) or columns in its well and a switch
   between them, and the drop is the phone's picker from the file picker mock
   (approved): centred over the page, a bar with the cross, the machines as
   a switch and the plus for a new folder, the trail with its pencil, the
   folders of one machine in panes that slide, and one button at the foot that
   says Open and the folder on show. folder-picker.css is its sheet.

   It reads the board's folder routes (server.py): /machines for the machines
   and their places, /dirs for one folder, /mkdir to make one, and /trust,
   whether the board trusts agents it starts to work in a chosen folder. The
   server names every path; this file shows what it is given and never takes a
   path apart, so a Windows path reads as well as a Mac one. Only this machine
   is listed today; another machine is one more entry in /machines and needs
   nothing new here.

   It is fetched the first time a folder is asked for (folderPickerBundle,
   card-logic.js) and never on boot. While it is open every key is its own:
   the page's guard hands each one to FolderPicker.key before anything else
   on the page hears it, so the board's keys wait until it closes. It takes
   the focus when it opens and gives it back to where it was when it closes.

   A chosen folder the board does not trust yet is asked about first, in the
   picker's own frame, with a short question naming the Facilitator (TRUST):
   "Yes, I trust this folder" records it (POST /trust) and goes on
   as Choose does, and "No, exit", the cross or Escape closes the picker with
   no folder, so no project is made.

   The state and the moves are one class, Picker, which draws itself as
   markup and asks the server through a function it is handed, so the tests
   can run it with no page. The rest of the file puts one on the page. */
(function installFolderPicker(root, factory) {
  const api = factory(root as typeof window);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && root.document) root.FolderPicker = api;
})(typeof globalThis === "object" ? globalThis : this, function folderPickerFactory(root: typeof window): FolderPickerApi {
  "use strict";

  const VIEW_KEY = "folderview";   // the panel's view, a board setting (board-settings.js)
  const LAST_KEY = "folderlast";   // where the picker was left: {m: the machine, p: the folder}, kept by the window
  const SLOW_MS = 150;             // a listing out longer than this says it is on its way
  const SPIN_MS = 110;             // the working spinner's step, the card's own
  const SPIN = "|/-\\";
  const PUSH_MS = 280, EASE = "cubic-bezier(.22,.8,.26,1)";   // a folder's pane sliding in over the one above it, as the mock moves it
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // the question about a folder the board does not trust yet: its title, then
  // the folder, the one line saying what the Facilitator will be able to do
  // there, and the two options, the cancel first
  const TRUST = {
    title: "Accessing workspace:",
    able: "Facilitator will be able to read, edit and run files here.",
    no: "No, exit", yes: "Yes, I trust this folder"
  };

  // ---- marks: the board's own where it has one (the house, the folder, the
  // plus, MAGIC_CROSS in card-logic.js), Lucide outlines otherwise
  const MARKS: Record<string, string> = {
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/>',
    desktop: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
    documents: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    downloads: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
    computer: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
    server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
    plusfolder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/><path d="M12 10v6"/><path d="M9 13h6"/>',
    lock: '<rect width="8" height="5" x="14" y="17" rx="1"/><path d="M10 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v2.5"/><path d="M20 17v-2a2 2 0 1 0-4 0v2"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    enter: '<path d="M20 4v7a4 4 0 0 1-4 4H4"/><path d="m9 10-5 5 5 5"/>',
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
    list: '<path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/>',
    columns: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>'
  };
  const mark = (k: string, cls?: string) => '<svg class="fp-i' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + MARKS[k] + "</svg>";
  const CROSS = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3333" stroke-linecap="round" ' +
    'aria-hidden="true"><path d="M1.936 1.936L8.064 8.064M8.064 1.936L1.936 8.064"></path></svg>';
  const PLACE_MARK: Record<string, string> = { home: "home", desktop: "desktop", documents: "documents", downloads: "downloads" };
  const esc: (s: unknown) => string = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
  const capital: (s: string | null | undefined) => string = s => { s = String(s || ""); return s ? s[0].toUpperCase() + s.slice(1) : s; };
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

  // ---- dates and counts, the way the mocks write them --------------------------
  // Today, 09:41 / Yesterday, 18:20 / 16 Oct 2026, and in the drop the first
  // part alone, without this year: Today / Yesterday / 16 Oct
  const dayOf: (d: Date) => number = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  function when(sec: number | undefined, now = Date.now()){
    if (typeof sec !== "number" || !isFinite(sec)) return "";
    const d = new Date(sec * 1000), days = Math.round((dayOf(new Date(now)) - dayOf(d)) / 86400000);
    const hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (days === 0) return "Today, " + hm;
    if (days === 1) return "Yesterday, " + hm;
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function whenShort(sec: number | undefined, now = Date.now()){
    return when(sec, now).split(",")[0].replace(new RegExp(" " + new Date(now).getFullYear() + "$"), "");
  }
  // a count the server stopped reads with a plus; no count reads as nothing
  function count(row: { items?: number | null; itemsCut?: boolean }){
    if (!row || typeof row.items !== "number") return "";
    return row.items + (row.itemsCut ? "+" : "");
  }
  function itemsText(row: { items?: number | null; itemsCut?: boolean }){
    const n = count(row);
    return n && n + (row.items === 1 && !row.itemsCut ? " item" : " items");
  }

  // ---- the view the panel shows, kept as the board's setting -------------------
  function storeOf(){
    try { return root.boardSettings || root.localStorage || null; } catch (_) { return null; }
  }
  function readView(store: Storage | BoardSettingsStore | null | undefined){
    try { return store && store.getItem(VIEW_KEY) === "columns" ? "columns" : "list"; } catch (_) { return "list"; }
  }
  function writeView(store: Storage | BoardSettingsStore | null | undefined, view: string){
    try { if (store) store.setItem(VIEW_KEY, view); } catch (_) {}
  }

  async function askBoard(url: string, init?: RequestInit): Promise<PickerAnswer>{
    try {
      const r = await root.fetch(url, { cache: "no-store", credentials: "same-origin", ...(init || {}) });
      let json = null;
      try { json = await r.json(); } catch (_) {}
      return { ok: r.ok, status: r.status, json };
    } catch (_) {
      return { ok: false, status: 0, json: null };
    }
  }

  // ---- one picker: its state, its moves and its drawing ------------------------
  class Picker {
    declare kind: "panel" | "drop";
    declare chooseFn: PickerChoose | null;
    declare startAt: string;
    declare skipTrust: boolean;
    declare ask: (url: string, init?: RequestInit) => Promise<PickerAnswer>;
    declare store: Storage | BoardSettingsStore | null | undefined;
    declare now: () => number;
    declare view: string;
    declare machines: PickerMachine[];
    declare machineId: string;
    declare place: string;
    declare at: PickerListing | null;
    declare cache: Map<string, PickerListing>;
    declare fwd: string[];
    declare base: string | null;
    declare kept: Map<string, PickerKept>;
    declare warming: Map<string, Promise<void>>;
    declare hot: number;
    declare menu: string | null;
    declare typed: string | null;
    declare note: string;
    declare edit: boolean;
    declare naming: PickerNaming | null;
    declare trust: PickerTrust | null;
    declare waiting: number;
    declare loading: boolean;
    declare pending: { key: string; dir: number } | null;
    declare move: number;
    declare heading: { trail: { name: string; path: string }[]; name: string; short: string } | null;
    declare picked: { machine: string; path: string } | null;
    declare busy: boolean;
    declare failed: string;
    declare targets: string[];
    declare seq: number;
    declare onchange: () => void;
    // opts: kind ("panel" or "drop") and choose, which is handed the chosen
    // folder and may answer words to show instead of closing. deps: ask
    // (url, init) -> {ok, status, json}, store and now, for the tests
    constructor(opts: FolderPickerOptions = {}, deps: PickerDeps = {}){
      this.kind = opts.kind === "drop" ? "drop" : "panel";
      this.chooseFn = typeof opts.choose === "function" ? opts.choose : null;
      this.startAt = typeof opts.start === "string" ? opts.start : "";   // the folder it opens on, when it is not where it was left
      this.skipTrust = opts.skipTrust === true;     // a chosen folder is not asked about, as for a project's folder found again
      this.ask = deps.ask || askBoard;
      this.store = "store" in deps ? deps.store : storeOf();
      this.now = deps.now || (() => Date.now());
      this.view = readView(this.store);
      this.machines = [];
      this.machineId = "this";
      this.place = "home";      // the sidebar's row that is on: a place's id or a machine's
      this.at = null;           // the listing on show, as /dirs answered it; none while a machine has none yet
      this.cache = new Map();   // listings by path, for the columns behind the last one and for the way back up
      this.fwd = [];            // the folders Forward goes back down to
      this.base = null;         // the column view's first column
      this.kept = new Map();    // each machine left behind: where it stood (at, place, fwd, base, cache), until it is gone back to
      this.warming = new Map(); // the machines whose home folder is being listed in the background, by id
      this.hot = -1;            // the folder the arrow keys have reached
      this.menu = null;         // the open pop-up
      this.typed = null;        // the path field's words while they differ from the folder
      this.note = "";           // the line that says why something was refused
      this.edit = false;        // the drop's trail is a path field
      this.naming = null;       // a new folder being named: {name, at, value, sending}
      this.trust = null;        // a chosen folder the trust question is asked about: {folder, path, sending, focused}
      this.waiting = 0;         // listings out
      this.loading = false;     // a listing has been out long enough to say so
      this.pending = null;      // the drop's folder on its way, as a pane that waits for it: {key, dir}
      this.heading = null;      // the folder just asked for, named in the trail and on Open while its listing is on its way
      this.move = 0;            // which way the last folder came in: 1 into one, -1 back out, 0 in place
      this.picked = null;       // the place a chosen folder leaves the picker at: the machine and the folder that holds it
      this.busy = false;        // a choice is being acted on
      this.failed = "";         // the machines could not be read: nothing else works
      this.targets = [];        // the paths the drawings' rows and crumbs lead to
      this.seq = 0;
      this.onchange = () => {};
    }
    get M(){ return this.machines.find(m => m.id === this.machineId) || null; }
    // nothing can be done with the folder on show: none is on show, or the machines could not be read
    get unready(){ return !this.at || !!this.failed || (this.M !== null && this.M.online === false); }
    // moves are refused while a choice is being acted on. a listing out is no reason: the last move asked for wins
    get off(){ return this.unready || this.busy; }
    changed(){ this.onchange(); }
    // what the trail and the Open button name when it is not the folder on show: the folder just asked
    // for (its listing is on its way), or, on a machine that is offline, the place it was left at
    get ghost(): { trail: { name: string; path: string }[]; name: string; home: boolean } | null {
      const m = this.M;
      if (this.heading && this.at && !(m && m.online === false)) return { ...this.heading, home: this.heading.trail.length < 2 };
      if (!m || m.online !== false || this.at) return null;
      const place = this.remembered(m);
      const home = [{ name: m.places && m.places[0] ? m.places[0].name : "", path: m.top }];
      if (!place) return { trail: home, name: "", home: true };
      const sep = m.sep || "/", rel = place.startsWith(m.top + sep) ? place.slice(m.top.length + sep.length).split(sep).filter(Boolean) : [];
      const trail = home.concat(rel.map((n, i) => ({ name: n, path: m.top + sep + rel.slice(0, i + 1).join(sep) })));
      return { trail, name: trail[trail.length - 1].name, home: trail.length < 2 };
    }
    // where an offline machine was left: the folder it stood at here, else where the picker last closed on it
    remembered(x: PickerMachine): string {
      const k = this.kept.get(x.id);
      if (k && k.at) return k.at.path;
      try {
        const got = this.store && this.store.getItem(LAST_KEY), at = got ? JSON.parse(got) : null;
        return at && at.m === x.id && typeof at.p === "string" ? at.p : "";
      } catch (_) { return ""; }
    }

    async start(){
      const r = await this.ask("/machines");
      const list = r.json && Array.isArray(r.json.machines) ? r.json.machines : [];
      if (!r.ok || !list.length){
        this.failed = r.status === 404 ? "The folder picker needs the board's server restarted."
          : "The board did not answer. Try again in a moment.";
        this.changed();
        return false;
      }
      this.machines = list;
      this.machineId = list[0].id;
      this.place = "home";
      const first = list[0];
      // the folder asked for first; else where the picker was left, on its machine; and the home
      // folder when neither can be listed
      if (this.startAt && await this.go(this.startAt, { place: "home", base: first.top, dir: 0 })){ this.afterStart(); return true; }
      const last = this.startAt ? null : this.lastPlace(list);
      if (last){
        const x = list.find(m => m.id === last.m)!;
        this.machineId = x.id;
        this.place = x.id === first.id ? "home" : x.id;
        if (await this.go(last.p, { base: x.top, dir: 0 })){ this.afterStart(); return true; }
        this.machineId = first.id;
        this.place = "home";
        this.cache = new Map();
      }
      const ok = await this.go(first.home, { place: "home", base: first.top, dir: 0 });
      if (ok) this.afterStart();
      return ok;
    }
    // where the picker was left (the window's own record), when that machine is on the list and answering
    lastPlace(list: PickerMachine[]): { m: string; p: string } | null {
      try {
        const got = this.store && this.store.getItem(LAST_KEY);
        const at = got ? JSON.parse(got) : null;
        if (!at || typeof at.m !== "string" || typeof at.p !== "string" || !at.p) return null;
        const x = list.find(m => m.id === at.m);
        return x && x.online !== false ? { m: at.m, p: at.p } : null;
      } catch (_) { return null; }
    }
    // the place the picker closes at, for the next time: the folder that holds the one chosen, or the one on show
    remember(chosen: boolean){
      const at = chosen && this.picked ? { m: this.picked.machine, p: this.picked.path } : this.at ? { m: this.machineId, p: this.at.path } : null;
      if (!at) return;
      try { if (this.store) this.store.setItem(LAST_KEY, JSON.stringify(at)); } catch (_) {}
    }
    // the other machines' home folders are asked for in the background, so a switch to one finds its folders ready
    afterStart(){
      for (const x of this.machines)
        if (x.id !== this.machineId && x.online !== false && !this.kept.has(x.id)) this.warm(x);
    }
    warm(x: PickerMachine){
      const cache = new Map<string, PickerListing>();
      const out = this.listing(x.home, null, x.id, cache).then(got => {
        this.warming.delete(x.id);
        if (this.machineId !== x.id){
          if (got.listing && !this.kept.has(x.id)) this.kept.set(x.id, { at: got.listing, place: x.id, fwd: [], base: x.top, cache });
          return;
        }
        // switched to before it answered, and nothing else has asked: it is the answer
        if (this.at || this.waiting) return;
        this.loading = false;
        if (got.listing){
          Object.assign(this, { at: got.listing, place: x.id, fwd: [], base: x.top, cache });
          this.move = 0; this.note = "";
        } else this.note = capital(got.error);
        this.changed();
      });
      this.warming.set(x.id, out);
      return out;
    }

    async listing(path: string, from?: string | null, machine: string = this.machineId, cache: Map<string, PickerListing> = this.cache): Promise<{ listing?: PickerListing; error?: string }>{
      const q = new URLSearchParams({ path: path || "" });
      if (from) q.set("from", from);
      if (machine !== "this") q.set("machine", machine);
      const r = await this.ask("/dirs?" + q);
      if (r.ok && r.json && typeof r.json.path === "string" && Array.isArray(r.json.dirs)){
        cache.set(r.json.path, r.json as PickerListing);
        return { listing: r.json as PickerListing };
      }
      return { error: (r.json && r.json.error) || (r.status ? "the board refused that folder" : "the board did not answer") };
    }

    // the folder at path, opened. how: keepFwd (back and forward keep the
    // forward list), typed (the words a typed path came from), from (what a
    // relative path is taken from), place, base (the first column) or up (the
    // first column this many folders above), hotPath (the row to reach), dir
    // (which way it comes in: 1 into a folder, -1 back out, 0 in place; the
    // trails say when it is not given) and listing (one already in hand, for a
    // way back up that needs no asking)
    async go(path: string, how: PickerGo = {}){
      if (this.busy) return false;   // a choice is being acted on: the folder stays
      const seq = ++this.seq;
      if (this.menu){ this.menu = null; this.changed(); }
      this.waiting++;
      const here = this.at;
      // a folder listed before is on show at the tap, and asked for again behind it
      const cached = !how.listing && how.typed == null && !how.from && here && path !== here.path ? this.cache.get(path) : undefined;
      if (cached) how = { ...how, listing: cached };
      const dir = how.dir !== undefined ? how.dir : here && (here.trail || []).some(t => t.path === path && t.path !== here.path) ? -1 : 1;
      let tapped = false;
      if (here && !how.listing && how.typed == null && !how.from){
        const row = (here.dirs || []).find(d => d.path === path), up = (here.trail || []).findIndex(t => t.path === path);
        const sep = (this.M && this.M.sep) || "/", names = (t: { name: string }[]) => t.slice(1).map(x => x.name).join(sep);
        const next = row ? { trail: (here.trail || []).concat([{ name: row.name || "", path }]), name: row.name || "", short: (here.short === "~" ? "~" + sep : here.short + sep) + (row.name || "") }
          : up >= 0 ? { trail: here.trail.slice(0, up + 1), name: here.trail[up].name, short: up ? "~" + sep + names(here.trail.slice(0, up + 1)) : "~" } : null;
        if (next && path !== here.path){
          this.heading = next; tapped = true;
          // the drop's folder starts to slide at the tap, as an empty pane the listing fills in; the sign that it waits comes after SLOW_MS
          if (this.kind === "drop" && !this.cache.has(path)) this.pending = { key: "w" + seq, dir };
          this.changed();
        }
      }
      // a listing that takes a while says so: the folder's pane (the panel's list too) shows the wait
      const slow = setTimeout(() => {
        if (seq !== this.seq || !this.waiting) return;
        this.loading = true;
        if (!this.pending && (this.kind === "drop" || tapped || this.at)) this.pending = { key: "w" + seq, dir };
        this.changed();
      }, SLOW_MS);
      let got: { listing?: PickerListing; error?: string };
      try { got = how.listing ? { listing: how.listing } : await this.listing(path, how.from); }
      finally { this.waiting--; clearTimeout(slow); }
      if (seq !== this.seq) return false;
      this.heading = null;
      const waited = this.pending;
      this.loading = false; this.pending = null;
      if (this.busy){ if (waited) this.changed(); return false; }
      if (!got.listing){
        if (how.typed != null){ this.typed = how.typed; this.note = this.refusal(how.typed, got.error); }
        else this.note = capital(got.error);
        this.changed();
        return false;
      }
      const L = got.listing, trail = L.trail || [], old = this.at;
      this.move = how.dir !== undefined ? how.dir : !old || old.path === L.path ? 0
        : trail.some(t => t.path === old.path) ? 1 : (old.trail || []).some(t => t.path === L.path) ? -1
        : trail.length >= (old.trail || []).length ? 1 : -1;
      this.at = L;
      this.naming = null;
      if (!how.keepFwd) this.fwd = [];
      this.typed = null; this.note = ""; this.edit = false; this.hot = -1;
      if (how.base) this.base = how.base;
      else if (how.up) this.base = trail[Math.max(0, trail.length - 1 - how.up)].path;
      else if (!trail.some(t => t.path === this.base)) this.base = trail.length > 1 ? trail[trail.length - 2].path : L.path;
      this.place = how.place || this.placeFor(L);
      if (how.hotPath) this.hot = L.dirs.findIndex(d => d.path === how.hotPath);
      if (this.kind === "panel" && this.view === "columns") await this.fill();
      if (seq !== this.seq) return false;
      this.changed();
      if (cached) this.refresh(path, seq);
      return true;
    }
    // the answer to a listing shown from what was kept: it takes the place of it where it stands, if it differs
    async refresh(path: string, seq: number){
      const got = await this.listing(path);
      if (!got.listing || seq !== this.seq || this.busy || !this.at || this.at.path !== path) return;
      if (JSON.stringify(got.listing) === JSON.stringify(this.at)) return;
      this.at = got.listing; this.move = 0; this.changed();
    }
    // the sidebar row that stays on: a machine's stays wherever it leads, and a
    // place's while the folder is inside it; outside it the machine's is on
    placeFor(L: PickerListing){
      const m = this.M;
      if (!m || this.place === m.id) return m ? m.id : this.place;
      const place = (m.places || []).find(p => p.id === this.place);
      return place && (L.trail || []).some(t => t.path === place.path) ? place.id : m.id;
    }
    refusal(t: string, error: string | undefined){
      const machine = this.M ? this.M.name : "this machine";
      switch (error){
        case "no folder there": return "No folder at " + t + " on " + machine;
        case "outside the home folder": return t + " is outside your home folder";
        case "that folder is hidden": return t + " is a hidden folder";
        case "that is a file, not a folder": return t + " is a file, not a folder";
        default: return capital(error || "the board did not answer");
      }
    }

    // Back is up one folder and Forward back down the same way, as the mocks do.
    // the folder above was listed on the way down, so it comes at once
    up(){
      const L = this.at;
      if (this.off || !L!.parent) return null;
      this.fwd.push(L!.path);
      return this.go(L!.parent, { keepFwd: true, dir: -1, base: this.base === L!.path ? L!.parent : undefined, listing: this.cache.get(L!.parent) });
    }
    async forward(){
      if (this.off || !this.fwd.length) return false;
      const to = this.fwd.pop()!;
      const ok = await this.go(to, { keepFwd: true, dir: 1, listing: this.cache.get(to) });
      if (!ok) this.fwd = [];
      return ok;
    }
    choosePlace(id: string | undefined){
      const m = this.M;
      if (!m || this.busy) return null;
      if (id === m.id) return this.go(m.top, { place: id, base: m.top });
      const p = (m.places || []).find(x => x.id === id);
      if (p) return this.go(p.path, { place: id, base: p.path });
      const other = this.machines.find(x => x.id === id);
      return other ? this.switchMachine(other) : null;
    }
    // another machine, one of the person's servers: it takes the place of this
    // one at once, at the folder it was left at, or at its home when it has not
    // been looked at (listed when the picker opened, so it is usually there).
    // nothing of the machine left stays on show: a machine with no folders yet
    // shows none, and says why when it cannot give any. an offline machine is
    // not asked for its folders; the board is asked again which machines answer
    async switchMachine(x: PickerMachine){
      if (x.id === this.machineId) return true;
      this.keep();
      this.machineId = x.id;
      const k = this.kept.get(x.id);
      this.kept.delete(x.id);
      Object.assign(this, k || { at: null, place: x.id, fwd: [], base: x.top, cache: new Map() });
      this.seq++;   // a listing still on its way for the machine left is not this one's
      Object.assign(this, { loading: false, pending: null, heading: null, move: 0, menu: null, note: "", typed: null, edit: false, naming: null, hot: -1 });
      this.changed();
      if (x.online === false){ this.recheck(x); return false; }
      if (this.at) return true;
      // its home folder is already being listed: that answer is waited for, not asked for again
      const out = this.warming.get(x.id);
      if (out){
        setTimeout(() => { if (this.machineId === x.id && !this.at){ this.loading = true; this.changed(); } }, SLOW_MS);
        await out;
        return !!this.at;
      }
      return this.go(x.home, { place: x.id, base: x.top, dir: 0 });
    }
    // where a machine stood, for when it is gone back to
    keep(){
      this.kept.set(this.machineId, { at: this.at, place: this.place, fwd: this.fwd, base: this.base, cache: this.cache });
    }
    // a machine that was offline when the picker opened is asked about again when it is chosen:
    // it may answer now
    async recheck(x: PickerMachine){
      const r = await this.ask("/machines");
      const list = r.json && Array.isArray(r.json.machines) ? r.json.machines : [];
      const now = list.find(m => m.id === x.id);
      if (!r.ok || !now) return;
      this.machines = list;
      if (this.machineId !== x.id || now.online === false || this.at || this.waiting){ this.changed(); return; }
      await this.go(now.home, { place: now.id, base: now.top, dir: 0 });
    }
    goTyped(text: string | null | undefined){
      const t = String(text == null ? "" : text).trim();
      if (!t || this.busy || this.failed) return null;
      return this.go(t, { typed: t, from: this.at && this.at.path, up: 2 });
    }
    openRow(i: number){
      const r = this.rows().filter(x => !x.draft)[i];
      return r && !this.off ? this.go(r.path!, { dir: 1 }) : null;
    }

    // the folders of the folder on show, with a new one being named among them
    rows(){
      const L = this.at;
      if (!L || L.unreadable) return [];
      const out = L.dirs.slice(), n = this.naming;
      if (n && n.at === L.path){
        let i = out.findIndex(d => byName(d.name, n.name) > 0);
        if (i < 0) i = out.length;
        out.splice(i, 0, { name: n.name, draft: true });
      }
      return out;
    }
    moveHot(step: number){
      const n = this.rows().filter(r => !r.draft).length;
      if (!n || this.off) return;
      this.hot = this.hot < 0 ? (step > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, this.hot + step));
      this.changed();
    }

    // New folder: a row named "untitled folder", the name selected for typing
    // over. Enter, or leaving the row, makes it after the server has checked
    // the name; Escape drops it and nothing is made
    newFolder(){
      const L = this.at;
      if (this.off || L!.unreadable || this.naming) return false;
      const taken = new Set(L!.dirs.map(d => d.name.toLowerCase()));
      let name = "untitled folder", i = 2;
      while (taken.has(name)) name = "untitled folder " + i++;
      this.naming = { name, at: L!.path, value: name, sending: false, focused: false };
      this.menu = null; this.note = ""; this.hot = -1; this.edit = false; this.typed = null;
      this.changed();
      return true;
    }
    async nameFolder(value?: string | null){
      const n = this.naming;
      if (!n || n.sending) return false;
      const name = String(value == null ? n.value : value).trim();
      if (!name){ this.cancelName(); return false; }
      n.value = String(value == null ? n.value : value);
      n.sending = true;
      const q = new URLSearchParams({ path: n.at, name });
      if (this.machineId !== "this") q.set("machine", this.machineId);
      const r = await this.ask("/mkdir?" + q, { method: "POST" });
      n.sending = false;
      if (this.naming !== n) return false;
      if (!r.ok || !r.json || !r.json.path){
        this.note = capital((r.json && r.json.error) || "that folder could not be made");
        n.focused = false;
        this.changed();
        return false;
      }
      this.cache.delete(n.at);
      return this.go(n.at, { keepFwd: true, dir: 0, hotPath: r.json.path });
    }
    cancelName(){
      if (!this.naming) return;
      this.naming = null; this.note = "";
      this.changed();
    }

    // Choose: the folder on show. the board is asked first whether it trusts
    // the folder, and the trust question is shown when it does not; then a
    // page that gave choose is asked, and words from it are shown here with the
    // picker kept open
    async choose(){
      const L = this.at;
      if (this.off || this.heading || (this.naming && this.naming.sending)) return null;
      const folder = { machine: this.machineId, path: L!.path, name: L!.name, short: L!.short };
      this.picked = { machine: this.machineId, path: L!.parent || L!.path };
      this.busy = true; this.note = "";
      this.changed();
      const known = this.skipTrust ? null : await this.trusted(folder);
      this.busy = false;
      if (typeof known === "string"){ this.note = known; this.changed(); return null; }
      if (known && !known.trusted){
        this.trust = { folder, path: known.path, sending: false, focused: false };
        this.menu = null; this.hot = -1;
        this.changed();
        return null;
      }
      const said = await this.consult(folder);
      if (said){ this.note = capital(said); this.changed(); return null; }
      return folder;
    }
    // whether the board trusts agents it starts to work in the folder (GET
    // /trust): {trusted, path} with the folder's path as the board reads it,
    // words for a board that did not answer, or null for a folder it refused,
    // which the page's own step hears again in its own words
    async trusted(folder: ChosenFolder): Promise<{ trusted: boolean; path: string } | string | null>{
      const q = new URLSearchParams({ path: folder.path });
      if (folder.machine !== "this") q.set("machine", folder.machine);
      const r = await this.ask("/trust?" + q);
      const j = r.json;
      if (r.ok && j && typeof j.trusted === "boolean") return { trusted: j.trusted, path: typeof j.path === "string" ? j.path : folder.path };
      return r.status ? null : "The board did not answer. Try again in a moment.";
    }
    // the page's own step on a chosen folder (choose): its words, or "" to close
    async consult(folder: ChosenFolder){
      if (!this.chooseFn) return "";
      this.busy = true; this.note = "";
      this.changed();
      let said;
      try { said = await this.chooseFn(folder); }
      catch (_) { said = "that folder could not be opened"; }
      this.busy = false;
      return said || "";
    }
    // "Yes, I trust this folder": the board records it (POST /trust) and the
    // folder goes on as Choose takes it. a refusal is said under the question,
    // and the page's words over the folders, with the question gone
    async acceptTrust(){
      const t = this.trust;
      if (!t || t.sending || this.busy) return null;
      t.sending = true; this.note = "";
      this.changed();
      const q = t.folder.machine !== "this" ? "?" + new URLSearchParams({ machine: t.folder.machine }) : "";
      const r = await this.ask("/trust" + q, { method: "POST", body: t.folder.path });
      t.sending = false;
      if (this.trust !== t) return null;
      if (!r.ok){
        this.note = capital((r.json && r.json.error) || (r.status ? "the board refused that folder" : "the board did not answer"));
        this.changed();
        return null;
      }
      const said = await this.consult(t.folder);
      if (this.trust !== t) return null;
      if (said){ this.trust = null; this.note = capital(said); this.changed(); return null; }
      return t.folder;
    }

    async setView(view: string | undefined){
      if (this.kind !== "panel" || (view !== "list" && view !== "columns") || view === this.view) return;
      this.view = view;
      writeView(this.store, view);
      this.hot = -1; this.menu = null;
      this.changed();
      if (view === "columns" && this.at){ const seq = this.seq; await this.fill(); if (seq === this.seq) this.changed(); }
    }

    // the column view's columns, the first column to the folder on show:
    // each folder's listing and the row in it that leads on
    columns(){
      const L = this.at;
      if (!L) return [];
      const trail = L.trail || [{ name: L.name, path: L.path }];
      let i = trail.findIndex(t => t.path === this.base);
      if (i < 0) i = trail.length - 1;
      return trail.slice(i).map((t, k, all) => ({
        path: t.path, name: t.name, pick: all[k + 1] ? all[k + 1].path : null,
        listing: t.path === L.path ? L : this.cache.get(t.path) || null }));
    }
    async fill(){
      const want = this.columns().filter(c => !c.listing).map(c => c.path);
      await Promise.all(want.map(p => this.listing(p)));
    }

    // ---- drawing --------------------------------------------------------------
    // the paths the rows and crumbs lead to are numbered once for as long as the picker lives, so
    // a part of the drop drawn again keeps its numbers
    target(path: string){
      let i = this.targets.indexOf(path);
      if (i < 0) i = this.targets.push(path) - 1;
      return ' data-t="' + i + '"';
    }
    // tip is the button's hover label on the Mac pages (hover-labels.js): its
    // name and its key, written the way the labels write keys
    ib(a: string, label: string, tip: string, k: string, disabled: boolean, extra = ""){
      return '<button type="button" class="fp-ib" data-a="' + a + '" aria-label="' + label + '" data-tip="' + tip + '"' +
        (disabled ? " disabled" : "") + extra + ">" + mark(k) + "</button>";
    }
    cross(){
      return '<button type="button" class="fp-x" data-a="cancel" aria-label="Close the folder picker" data-tip="Close (Escape)">' + CROSS + "</button>";
    }
    waitLine(){
      const m = this.M;
      if (!this.loading) return "";
      return this.kind === "drop" ? '<div class="fp-ld"><span class="fp-spin">|</span></div>'
        : '<div class="fp-ld"><span class="fp-spin">|</span>Reading folders on ' + esc(m ? m.name : "this machine") + "</div>";
    }
    // what the well holds in place of folders, or null when there are folders
    // to show: the machines could not be read, the machine is offline, the
    // first listing is still on its way (said once it takes a while) or has been
    // refused, or the folder may not be read
    stopped(){
      if (this.failed) return '<div class="fp-card">' + mark("lock") + '<div class="fp-cardt">' + esc(this.failed) + "</div></div>";
      const m = this.M;
      if (m && m.online === false) return '<div class="fp-msg">' + esc(m.name + " is offline") + "</div>";
      if (this.pending) return this.waitLine();
      if (!this.at) return this.note ? '<div class="fp-msg">' + esc(this.note) + "</div>" : this.waitLine();
      if (this.at.unreadable) return '<div class="fp-card">' + mark("lock") + '<div class="fp-cardt">' + esc(this.at.name) +
        ' cannot be read</div><div class="fp-cardw">The board may not look inside this folder.</div></div>';
      return null;
    }
    nameField(){
      const n = this.naming;
      return '<input class="fp-rn" data-f="name" value="' + esc(n!.value) + '" aria-label="The new folder\'s name" spellcheck="false" autocomplete="off" autocapitalize="off" enterkeyhint="done">';
    }
    // a machine in the panel's sidebar: its name faded when it is offline, and no sign of whether it answers
    machineRow(m: PickerMachine, cls: string){
      const on = this.place === m.id ? " fp-on" : "", off = m.online === false ? " fp-off" : "";
      return '<button type="button" class="' + cls + on + off + '" data-a="place" data-p="' + esc(m.id) + '" title="' +
        esc(m.online === false ? m.name + " is offline" : m.name) + '">' + mark(m.kind === "server" ? "server" : "computer") +
        '<span class="fp-nm">' + esc(m.name) + "</span></button>";
    }

    // the question about a chosen folder, in the picker's own frame:
    // the drop's title bar with its title and the cross, the folder alone in
    // its box (the panel's white well, the drop's field) with the line under
    // it, outside the box, as plain words of the question, and its two
    // options where Cancel and Choose stand, the cancel first
    drawTrust(){
      const t = this.trust!, off = this.busy || t.sending;
      const note = this.note ? '<div class="' + (this.kind === "drop" ? "fp-err" : "fp-note fp-bad") + '" role="alert">' + esc(this.note) + "</div>" : "";
      return '<div class="fp-titlebar">' + this.cross() + '<span class="fp-title">' + esc(TRUST.title) + "</span></div>" +
        '<div class="fp-trust"><div class="fp-tw"><div class="fp-tpath">' + esc(t.path) + "</div>" +
        '<p class="fp-tp">' + esc(TRUST.able) + "</p></div>" +
        note + "</div>" +
        '<div class="fp-ft"><span class="fp-sp"></span><button type="button" class="fp-btn" data-a="untrust">' + esc(TRUST.no) + "</button>" +
        '<button type="button" class="fp-btn fp-go" data-a="trust"' + (off ? " disabled" : "") + ">" + esc(TRUST.yes) + "</button></div>";
    }

    // the button that chooses the folder on show: Open and the folder's name,
    // or the house at the home folder. the name is cut in the middle to fit
    openButton(cls: string){
      const L = this.at, m = this.M, g = this.ghost;
      const atTop = g ? g.home : !!(L && m && L.path === m.top), name = g ? g.name : L ? L.name : "";
      return '<button type="button" class="' + cls + '" data-a="choose"' + (this.unready ? " disabled" : "") + "><span>Open</span>" +
        (L || g ? atTop ? mark("home", "fp-hm") : '<span class="fp-gn" data-full="' + esc(name) + '">' + esc(name) + "</span>" : "") + "</button>";
    }

    // mocks A and B in one: the bar, places and machines down the left, the
    // well with the list or the columns, the path field and the buttons
    drawPanel(){
      if (this.trust) return this.drawTrust();
      this.targets = [];
      const L = this.at, m = this.M, off = this.unready;
      const atTop = L && m && L.path === m.top;
      const home = m && (m.places || []).find(p => p.id === "home");
      // the pop-up: the folder on show and the folders above it, up to home.
      // the machine is the sidebar's, and its top is home itself
      let menu = "";
      if (this.menu === "loc" && L && !off){
        const chain = (L.trail || []).slice().reverse();
        menu = '<div class="fp-menu qn-glass" role="menu">' + chain.map((t, i) =>
          '<button type="button" class="fp-mr' + (i === 0 ? " fp-on" : "") + '" role="menuitem" data-a="goto"' + this.target(t.path) + ">" +
            (m && t.path === m.home ? mark("home") : mark("folder", "fp-fi")) + '<span class="fp-nm">' + esc(t.name) + "</span></button>").join("") + "</div>";
      }
      const view = this.view;
      let h = '<div class="fp-tb">' + this.cross() +
        this.ib("up", "Back", "Back (Left)", "left", off || !L!.parent) + this.ib("fwd", "Forward", "Forward", "right", off || !this.fwd.length) +
        '<div class="fp-view" role="group" aria-label="View" data-on="' + view + '"><span class="fp-thumb"></span>' +
          '<button type="button" class="fp-vs' + (view === "list" ? " fp-on" : "") + '" data-a="view" data-v="list" aria-label="as a list" data-tip="List View" aria-pressed="' + (view === "list") + '">' + mark("list") + "</button>" +
          '<button type="button" class="fp-vs' + (view === "columns" ? " fp-on" : "") + '" data-a="view" data-v="columns" aria-label="as columns" data-tip="Column View" aria-pressed="' + (view === "columns") + '">' + mark("columns") + "</button></div>" +
        '<div class="fp-locw"><button type="button" class="fp-loc qn-glass" data-a="menu" data-m="loc" aria-haspopup="true" aria-expanded="' + (!!menu) + '"' + (off ? " disabled" : "") + ">" +
          ((this.ghost ? this.ghost.home : !L || atTop) ? mark("home") : mark("folder", "fp-fi")) + '<span class="fp-nm">' + esc(this.ghost ? this.ghost.name || (home ? home.name : "") : L ? L.name : home ? home.name : "") + "</span>" + mark("chev", "fp-cv") + "</button>" + menu + "</div>" +
        '<span class="fp-sp"></span>' +
        this.ib("new", "New folder", "New Folder", "plusfolder", off || !!(L && L.unreadable) || !!this.naming) + "</div>";
      h += '<div class="fp-bd"><div class="fp-sb"><div class="fp-sbh">Places</div>';
      for (const p of (m && m.places) || [])
        h += '<button type="button" class="fp-sbi' + (this.place === p.id ? " fp-on" : "") + '" data-a="place" data-p="' + esc(p.id) + '">' +
          mark(PLACE_MARK[p.id] || "folder") + '<span class="fp-nm">' + esc(p.name) + "</span></button>";
      h += '<div class="fp-sbh">Machines</div>' + this.machines.map(x => this.machineRow(x, "fp-sbi")).join("") + "</div>";
      h += '<div class="fp-well">' + (view === "columns" ? this.drawColumns() : this.drawList()) + "</div></div>";
      h += '<div class="fp-ft"><label for="fp-goto">Go to</label><input id="fp-goto" class="fp-fld' + (this.typed != null && this.note ? " fp-bad" : "") +
        '" data-f="path" value="' + esc(this.typed != null ? this.typed : this.heading ? this.heading.short : L ? L.short : "") + '" placeholder="Type or paste a path" spellcheck="false" autocomplete="off" autocapitalize="off"' +
        (this.failed ? " disabled" : "") + ">" + this.openButton("fp-btn fp-go") + "</div>";
      return h;
    }
    // what the listing left out: folders past the rows it names, or, when the
    // server stopped reading a huge folder or a slow disk, that there may be more
    unlisted(){
      const L = this.at, more = L && Number.isInteger(L.more) && L.more > 0 ? L.more : 0;
      if (L && L.cut) return "Not every folder here is listed";
      return more ? more + " more folders here are not listed" : "";
    }
    notes(){
      let h = "";
      const unlisted = this.unlisted();
      if (unlisted) h += '<div class="fp-note">' + esc(unlisted) + "</div>";
      if (this.note && this.at) h += '<div class="fp-note fp-bad" role="alert">' + esc(this.note) + "</div>";
      return h;
    }
    drawList(){
      const stop = this.stopped();
      if (stop !== null) return '<div class="fp-ls">' + stop + "</div>" + this.notes();
      const L = this.at, now = this.now();
      let h = '<div class="fp-lh"><span class="fp-c-n">Name</span><span class="fp-c-d">Modified</span><span class="fp-c-c">Items</span><span class="fp-c-x"></span></div>';
      h += '<div class="fp-ls">';
      const rows = this.rows();
      if (!rows.length) h += '<div class="fp-empty">No folders inside ' + esc(L!.name) + "</div>";
      let i = 0;
      for (const r of rows){
        if (r.draft){
          h += '<div class="fp-fr fp-sel">' + mark("folder", "fp-fi") + this.nameField() + '<span class="fp-dt"></span><span class="fp-ct"></span>' + mark("right", "fp-cx") + "</div>";
          continue;
        }
        h += '<button type="button" class="fp-fr' + (i === this.hot ? " fp-hot" : "") + '" data-a="goto"' + this.target(r.path!) + ">" + mark("folder", "fp-fi") +
          '<span class="fp-nm" data-full="' + esc(r.name) + '">' + esc(r.name) + '</span><span class="fp-dt">' + when(r.modified, now) + '</span><span class="fp-ct">' + itemsText(r) + "</span>" +
          mark("right", "fp-cx") + "</button>";
        i++;
      }
      return h + "</div>" + this.notes();
    }
    drawColumns(){
      const stop = this.stopped();
      if (stop !== null) return '<div class="fp-cols"><div class="fp-col fp-wide">' + stop + "</div></div>" + this.notes();
      const cols = this.columns(), m = this.M;
      let h = '<div class="fp-cols">';
      cols.forEach((c, k) => {
        const last = k === cols.length - 1;
        h += '<div class="fp-col">';
        if (!c.listing) h += this.waitLine();
        else if (c.listing.unreadable) h += '<div class="fp-empty">' + esc(c.name) + " cannot be read</div>";
        else {
          const rows = last ? this.rows() : c.listing.dirs;
          if (!rows.length) h += '<div class="fp-empty">No folders inside</div>';
          let i = 0;
          for (const r of rows){
            if (r.draft){ h += '<div class="fp-fr fp-sel">' + mark("folder", "fp-fi") + this.nameField() + "</div>"; continue; }
            const cls = r.path === c.pick ? (k === cols.length - 2 ? " fp-cur" : " fp-path") : last && i === this.hot ? " fp-hot" : "";
            h += '<button type="button" class="fp-fr' + cls + '" data-a="goto"' + this.target(r.path!) + ">" + mark("folder", "fp-fi") +
              '<span class="fp-nm" data-full="' + esc(r.name) + '">' + esc(r.name) + "</span>" + (r.items === 0 ? "" : mark("right", "fp-cx")) + "</button>";
            if (last) i++;
          }
        }
        h += "</div>";
      });
      h += "</div>";
      // the path bar along the well's foot: home, then the folders down to the
      // one on show, as the pop-up names them
      const trail = this.at!.trail || [];
      h += '<div class="fp-pathbar"><div class="fp-crumbs">' +
        trail.map((t, i) => (i ? '<span class="fp-csep">›</span>' : "") + '<button type="button" class="fp-crumb' + (i === trail.length - 1 ? " fp-last" : "") + '" data-a="goto"' +
          this.target(t.path) + ">" + (m && t.path === m.home ? mark("home") : "") + esc(t.name) + "</button>").join("") + "</div></div>";
      return h + this.notes();
    }

    // ---- the drop, the phone's picker (the file picker mock): it is drawn in parts,
    // so the page puts each part where it stands and draws again only the one that
    // changed: the bar with the cross, the machines' switch and the new folder's
    // plus; the trail; the well, a pane of folders at a time; the foot's button
    // the machines as a switch: a white seat under the one on show, which slides
    // to the next. a machine that is offline has its name faded and no mark; the
    // seat's width and place are set by the page from data-n and data-on
    seg(){
      const on = Math.max(0, this.machines.findIndex(x => x.id === this.machineId));
      return '<div class="fp-seg" role="group" aria-label="Machine" data-n="' + Math.max(1, this.machines.length) + '" data-on="' + on + '">' + (this.machines.length ? '<span class="fp-thumb"></span>' : "") +
        this.machines.map(x => '<button type="button" class="fp-sg' + (x.id === this.machineId ? " fp-on" : "") + (x.online === false ? " fp-off" : "") +
          '" data-a="place" data-p="' + esc(x.id) + '" aria-pressed="' + (x.id === this.machineId) + '"><span class="fp-ml">' + esc(x.name) + "</span></button>").join("") + "</div>";
    }
    // the new folder's plus, at the bar's end
    plus(){
      const L = this.at;
      return this.ib("new", "New folder", "New Folder", "plusfolder", this.unready || !!(L && L.unreadable) || !!this.naming);
    }
    // the trail: home as the house, then the folders down to the one on show. a trail too long for
    // its row loses its first folders to "…" (cut of them), which stands for the last it hides
    crumbs(cut = 0){
      const m = this.M, sep = (m && m.sep) || "/";
      const g = this.ghost, trail = g ? g.trail : this.at ? this.at.trail || [] : [];
      const all = trail.length ? trail : [{ name: "", path: "" }];
      let h = "";
      for (let i = 0; i < all.length; i++){
        if (i >= 1 && i <= cut){
          if (i === cut) h += '<span class="fp-csep">' + esc(sep) + '</span><button type="button" class="fp-crumb" data-a="goto"' + this.target(all[i].path) + ' aria-label="' + esc(all[i].name) + '">…</button>';
          continue;
        }
        if (i) h += '<span class="fp-csep">' + esc(sep) + "</span>";
        const last = i === all.length - 1, go = !last && all[i].path && !(g && !this.at) ? ' data-a="goto"' + this.target(all[i].path) : "";
        h += '<button type="button" class="fp-crumb' + (last ? " fp-last" : "") + (i ? "" : " fp-home") + '"' + go + (last && !all[i].path || (g && !this.at) ? " disabled" : "") +
          (last && i ? ' data-full="' + esc(all[i].name) + '"' : "") + (i ? "" : ' aria-label="Home"') + ">" + (i ? esc(all[i].name) : mark("home", "fp-hm")) + "</button>";
      }
      return h;
    }
    // the trail's row: Up, the trail and the pencil; or the path being typed and Go
    pathRow(cut = 0){
      const L = this.at;
      if (this.edit && L && !this.unready)
        return '<input class="fp-fld' + (this.typed != null && this.note ? " fp-bad" : "") + '" data-f="path" value="' +
          esc(this.typed != null ? this.typed : L.short) + '" placeholder="Type or paste a path" aria-label="A path to go to" spellcheck="false" autocomplete="off" autocapitalize="off" enterkeyhint="go">' +
          this.ib("go", "Go", "Go (Enter)", "enter", false);
      return this.ib("up", "Up one folder", "Parent Folder", "left", this.unready || !L!.parent) +
        '<div class="fp-crumbs">' + this.crumbs(cut) + "</div>" + this.ib("edit", "Type a path", "Type Path", "pencil", this.unready);
    }
    // which pane the well shows, by name: a folder's, a machine's own when it has no folder to show, or
    // the empty one that waits for a listing on its way
    paneKey(){
      if (this.failed) return "failed";
      const m = this.M;
      if (m && m.online === false) return m.id + ":off";
      if (this.pending) return this.pending.key;
      if (this.at) return this.machineId + ":" + this.at.path;
      return this.machineId + ":wait";
    }
    // the pane's folders, or what stands in their place
    dropPane(){
      const stop = this.stopped();
      if (stop !== null) return stop;
      const L = this.at!, now = this.now(), rows = this.rows();
      let h = "";
      if (!rows.length) h += '<div class="fp-msg">No folders inside ' + esc(L.name) + "</div>";
      let i = 0;
      for (const r of rows){
        if (r.draft){ h += '<div class="fp-row fp-draft">' + mark("folder", "fp-fi") + this.nameField() + "</div>"; continue; }
        h += '<button type="button" class="fp-row' + (i === this.hot ? " fp-hot" : "") + '" data-a="goto"' + this.target(r.path!) + ">" + mark("folder", "fp-fi") +
          '<span class="fp-nm" data-full="' + esc(r.name) + '">' + esc(r.name) + '</span><span class="fp-dt">' + whenShort(r.modified, now) + "</span>" +
          mark("right", "fp-cv") + "</button>";
        i++;
      }
      const unlisted = this.unlisted();
      if (unlisted) h += '<div class="fp-empty">' + esc(unlisted) + "</div>";
      return h;
    }
    // the line that says why something was refused, over the top of the folders
    dropErr(){
      return this.note && this.at ? '<div class="fp-err" role="alert">' + esc(this.note) + "</div>" : "";
    }
    drawDrop(){
      if (this.trust) return this.drawTrust();
      return '<div class="fp-top">' + this.cross() + this.seg() + '<div class="fp-tr">' + this.plus() + "</div></div>" +
        '<div class="fp-pth">' + this.pathRow(0) + "</div>" +
        '<div class="fp-well"><div class="fp-pane fp-cur" data-k="' + esc(this.paneKey()) + '">' + this.dropPane() + "</div>" + this.dropErr() + "</div>" +
        '<div class="fp-ft">' + this.openButton("fp-go fp-open") + "</div>";
    }
  }

  // ---- the picker on the page ---------------------------------------------------
  // one at a time. live holds the open one: its Picker, its two layers, what it
  // was opened with, where the focus was, and how its promise is answered
  let live: FolderPickerLive<Picker> | null = null;
  const doc = root && root.document;

  function shown(el: Element | null | undefined){
    if (!el || !el.isConnected || el === doc.body || el === doc.documentElement) return false;
    const view = el.ownerDocument.defaultView!;
    return el.getClientRects().length > 0 && view.getComputedStyle(el).visibility !== "hidden" && !el.closest("[inert]");
  }
  const still = () => !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // opts: kind ("panel", or "drop" for the phone page), choose (see Picker) and
  // back (where the focus goes if the element that had it is no longer
  // shown). answers the chosen folder {machine, path, name, short}, or null
  function open(opts: FolderPickerOptions = {}, asking?: PickerTrust){
    if (live) return live.promise;
    const picker = new Picker(opts);
    if (asking) picker.trust = asking;
    let resolve!: (folder: ChosenFolder | null) => void;
    const promise = new Promise<ChosenFolder | null>(r => { resolve = r; });
    const veil = doc.createElement("div");
    veil.className = "fp fp-veil" + (picker.kind === "drop" ? " fp-dim" : "");
    const panel = doc.createElement("div");
    panel.className = "fp fp-panel " + (picker.kind === "drop" ? "fp-c" : "qn-glass fp-a");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Open a new folder");
    panel.tabIndex = -1;
    const L: FolderPickerLive<Picker> = live = { picker, veil, panel, opts, resolve, promise, was: doc.activeElement, drawing: false, spin: 0, frame: 0, watch: null,
      built: false, html: {}, scroll: new Map(), anims: [], under: "", paneAt: "", paneMachine: "", shownAt: null, shownView: "", ro: null };
    doc.body.append(veil, panel);
    bind(L);
    picker.onchange = () => { if (live === L) render(L); };
    render(L);
    // the frame takes the focus, unless render gave it to the question's No, exit
    if (!panel.contains(doc.activeElement)) panel.focus({ preventScroll: true });
    if (!asking) picker.start();
    return promise;
  }

  // a board of a project opened whose folder the board does not trust yet: the
  // same question, in the same frame, with that project's folder and no
  // folders to choose from. answers true when the board may go on (the folder
  // is trusted, "Yes, I trust this folder" recorded it, or the board could not
  // be asked) and false for "No, exit", the cross or Escape
  // waits for a picker that is open to close
  async function shut(){
    for (let L = live as FolderPickerLive<Picker> | null; L; L = live as FolderPickerLive<Picker> | null) await L.promise;
  }
  async function ask(folder: ChosenFolder, opts: FolderPickerOptions = {}){
    await shut();
    const known = await new Picker(opts).trusted(folder);
    if (!known || typeof known === "string" || known.trusted) return true;
    await shut();
    return !!await open(opts, { folder, path: known.path, sending: false, focused: false });
  }

  function bind(L: FolderPickerLive<Picker>){
    const { picker: p, panel, veil } = L;
    panel.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
      const b = e.target.closest && e.target.closest<HTMLButtonElement>("[data-a]");
      if (!b || !panel.contains(b) || b.disabled) return;
      const d = b.dataset;
      switch (d.a){
        case "goto": p.go(p.targets[+d.t!]); break;
        case "up": p.up(); break;
        case "fwd": p.forward(); break;
        case "place": p.choosePlace(d.p); break;
        case "view": p.setView(d.v); break;
        case "menu": p.menu = p.menu === d.m ? null : d.m!; p.changed(); break;
        case "new": p.newFolder(); break;
        case "edit": p.edit = true; p.note = ""; p.typed = null; p.changed(); focusField(L, true); break;
        case "go": { const f = panel.querySelector<HTMLInputElement>("[data-f=path]"); if (f) p.goTyped(f.value); break; }
        case "choose": chooseNow(L); break;
        case "trust": trustNow(L); break;
        case "cancel": case "untrust": close(null); break;
      }
    });
    // a press outside an open pop-up only shuts it, as a Mac menu does; a press
    // on Cancel or the cross drops a folder being named before the field's
    // leaving would make it
    panel.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
      const t = e.target;
      if (p.naming && t.closest && t.closest("[data-a=cancel]")) p.naming = null;
      if (p.menu && !(t.closest && t.closest(".fp-menu, [data-a=menu]"))){
        e.preventDefault(); e.stopPropagation();
        p.menu = null; p.changed();
      }
    }, true);
    panel.addEventListener<"input", Targeted<InputEvent, HTMLInputElement>>("input", e => {
      const t = e.target;
      if (t.matches("[data-f=path]")) p.typed = t.value;
      else if (t.matches("[data-f=name]") && p.naming) p.naming.value = t.value;
    });
    panel.addEventListener<"focusout", Targeted<Crossing<FocusEvent>, Element & { value?: string }>>("focusout", e => {
      if (L.drawing || live !== L || !e.target.matches("[data-f=name]") || !p.naming || p.naming.sending) return;
      if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("[data-a=cancel]")) return;
      p.nameFolder(e.target.value);
    });
    panel.addEventListener<"scroll", Targeted<Event, MaybeElement>>("scroll", e => {
      if (e.target.classList && (e.target.classList.contains("fp-ls") || e.target.classList.contains("fp-col"))) bands(L);
    }, true);
    // a click on the shade closes it, as it shuts the project list
    veil.addEventListener("click", () => close(null));
    // nothing under the picker hears its presses: the phone's edge pulls and
    // swipes, and the board's drags, listen on the document
    for (const layer of [veil, panel])
      for (const type of ["touchstart", "touchmove", "touchend", "mousedown", "pointerdown", "wheel"])
        layer.addEventListener(type, e => e.stopPropagation(), { passive: true });
    // the names and the trail are cut to the room they have: again when the room changes, and
    // when the faces they are set in have come
    L.onResize = () => fit(L);
    root.addEventListener("resize", L.onResize);
    if (typeof root.ResizeObserver === "function"){
      L.ro = new root.ResizeObserver(() => { if (live === L) fit(L); });
      L.ro.observe(panel);
    }
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => { if (live === L) fit(L); });
    // the Mac's phone view takes the window over: a picker on the board
    // under it could not be reached, so it closes
    if (typeof root.MutationObserver === "function"){
      L.watch = new root.MutationObserver(() => { if (doc.body.classList.contains("phoneview-active")) close(null); });
      L.watch.observe(doc.body, { attributes: true, attributeFilter: ["class"] });
    }
    // a page that has no guard (card-logic.js) to hand the keys over hears them here
    if (!root.folderPickerKeys){
      L.keys = e => key(e);
      root.addEventListener("keydown", L.keys, true);
    }
  }

  // ---- names cut to fit ---------------------------------------------------------
  // a name too long for its row is cut in the middle, the front the longer part, so names that
  // differ only at their ends stay apart. the widths are measured on a canvas in the face the name
  // is set in, so a list of thousands costs no layout for each name
  let ruler: CanvasRenderingContext2D | null = null;
  // the same folder on the same machine, whichever listing object holds it: a fresh answer for it keeps the scroll
  function sameFolder(a: PickerListing | null, b: PickerListing | null){
    return a === b || (!!a && !!b && a.path === b.path && a.machine === b.machine);
  }
  function cutNames(top: ParentNode){
    const els = [...top.querySelectorAll<HTMLElement>("[data-full]")];
    if (!els.length) return;
    // all the writes, then all the reads
    for (const el of els) if (el.textContent !== el.dataset.full) el.textContent = el.dataset.full!;
    const over = els.filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 0.5);
    if (!over.length) return;
    if (!ruler) ruler = doc.createElement("canvas").getContext("2d");
    const faces = over.map(el => { const s = root.getComputedStyle(el); return { room: el.clientWidth, font: s.fontStyle + " " + s.fontWeight + " " + s.fontSize + " " + s.fontFamily }; });
    over.forEach((el, n) => {
      const full = el.dataset.full!, { room, font } = faces[n];
      const wide = (t: string) => { if (!ruler) return 0; ruler.font = font; return ruler.measureText(t).width; };
      const cutTo = (k: number) => { const a = Math.ceil(k * 0.55), b = k - a; return full.slice(0, a) + "…" + (b ? full.slice(full.length - b) : ""); };
      let lo = 1, hi = full.length - 1, best = "…";
      while (lo <= hi){
        const k = (lo + hi) >> 1;
        if (wide(cutTo(k)) <= room - 1){ best = cutTo(k); lo = k + 1; } else hi = k - 1;
      }
      el.textContent = best;
      // the canvas and the layout can differ by a hair: shorten until it fits
      for (let k = best.length - 2; el.scrollWidth > el.clientWidth + 0.5 && k > 1; k--) el.textContent = cutTo(k);
    });
  }
  // the drop's trail, fitted: the first folders go to "…" until it fits, then the last is cut in the middle
  function fitCrumbs(L: FolderPickerLive<Picker>){
    const c = L.panel.querySelector<HTMLElement>(".fp-crumbs");
    const g = L.picker.ghost;
    if (!c || !(L.picker.at || g)) return;
    const n = g ? g.trail.length : (L.picker.at!.trail || []).length;
    c.classList.add("fp-m");
    c.innerHTML = L.picker.crumbs(0);
    for (let cut = 1; c.clientWidth && c.scrollWidth > c.clientWidth + 0.5 && cut < n - 1; cut++) c.innerHTML = L.picker.crumbs(cut);
    c.classList.remove("fp-m");
    cutNames(c);
  }
  function fit(L: FolderPickerLive<Picker>){
    if (L.picker.trust) return;
    cutNames(L.panel);
    if (L.picker.kind === "drop") fitCrumbs(L);
  }

  // ---- drawing on the page -------------------------------------------------------
  // an element's markup replaced with the focus kept: a field keeps its place in its words, a
  // button its own, and the frame has the focus when what had it is gone
  function setHTML(L: FolderPickerLive<Picker>, el: Element, html: string){
    const active: Element & Partial<HTMLInputElement> | null = doc.activeElement;
    const inside = !!active && el.contains(active) && active !== el;
    const field = inside && active!.dataset && active!.dataset.f ? { f: active!.dataset.f, start: active!.selectionStart, end: active!.selectionEnd } : null;
    const button = inside && !field && active!.dataset && active!.dataset.a && active!.dataset.a !== "goto"
      ? '[data-a="' + active!.dataset.a + '"]' + (active!.dataset.v ? '[data-v="' + active!.dataset.v + '"]' : "") + (active!.dataset.p ? '[data-p="' + active!.dataset.p + '"]' : "") : null;
    L.drawing = true;
    el.innerHTML = html;
    L.drawing = false;
    if (!inside) return;
    const f = field && el.querySelector<HTMLInputElement>('[data-f="' + field.f + '"]');
    const b = button && el.querySelector<HTMLElement>(button + ":not(:disabled)");
    if (f && !f.disabled){
      f.focus({ preventScroll: true });
      try { f.setSelectionRange(field!.start!, field!.end!); } catch (_) {}
    } else if (b) b.focus({ preventScroll: true });
    else L.panel.focus({ preventScroll: true });
  }
  // a part of the drop drawn again only when its markup is not what is there
  function part(L: FolderPickerLive<Picker>, name: string, el: Element, html: string){
    if (L.html[name] === html) return false;
    L.html[name] = html;
    setHTML(L, el, html);
    return true;
  }
  function render(L: FolderPickerLive<Picker>){
    if (L.picker.kind === "drop") renderDrop(L); else renderPanel(L);
  }

  // the Mac's panel: drawn whole each time, the list's scroll and the focus kept
  function renderPanel(L: FolderPickerLive<Picker>){
    const p = L.picker, panel = L.panel;
    const active: Element & Partial<HTMLInputElement> | null = doc.activeElement, inside = active && panel.contains(active) && active !== panel;
    const keepField = inside && active.dataset && active.dataset.f ? { f: active.dataset.f, start: active.selectionStart, end: active.selectionEnd } : null;
    const keepButton = inside && !keepField && active.dataset && /^(up|fwd|view|new|edit|menu|go|trust|untrust)$/.test(active.dataset.a || "")
      ? '[data-a="' + active.dataset.a + '"]' + (active.dataset.v ? '[data-v="' + active.dataset.v + '"]' : "") : null;
    // a folder just come in starts at its top; the same one drawn again stays where it was scrolled
    const list = panel.querySelector(".fp-ls"), top = list && sameFolder(L.shownAt, p.at) && L.shownView === p.view ? list.scrollTop : 0;
    // the question on a folder has a frame that fits its words (.fp-ask)
    panel.classList.toggle("fp-ask", !!p.trust);
    L.drawing = true;
    panel.innerHTML = p.drawPanel();
    L.drawing = false;
    L.shownAt = p.at; L.shownView = p.view;
    const field = keepField && panel.querySelector<HTMLInputElement>('[data-f="' + keepField.f + '"]');
    const button = keepButton && panel.querySelector(keepButton + ":not(:disabled)");
    if (field && !field.disabled){
      field.focus({ preventScroll: true });
      try { field.setSelectionRange(keepField.start!, keepField.end!); } catch (_) {}
    } else if (button) button.focus({ preventScroll: true });
    else if (inside || active === panel || !active || active === doc.body) panel.focus({ preventScroll: true });
    afterDraw(L, top);
  }
  // what follows any drawing: the question's focus, a folder being named, the row reached, the scroll
  function afterDraw(L: FolderPickerLive<Picker>, top: number){
    const p = L.picker, panel = L.panel;
    // the trust question opens on its cancel, No, exit
    if (p.trust && !p.trust.focused){
      const no = panel.querySelector<HTMLButtonElement>("[data-a=untrust]");
      if (no){ no.focus({ preventScroll: true }); p.trust.focused = true; }
    }
    if (p.naming && !p.naming.focused){
      const name = panel.querySelector<HTMLInputElement>("[data-f=name]");
      if (name){ name.focus({ preventScroll: true }); name.select(); p.naming.focused = true; }
    }
    const newList = panel.querySelector(".fp-ls");
    if (newList && top) newList.scrollTop = top;
    const cols = panel.querySelector(".fp-cols");
    if (cols) cols.scrollLeft = cols.scrollWidth;
    const hot = panel.querySelector(".fp-hot, .fp-sel, .fp-draft");
    if (hot) hot.scrollIntoView({ block: "nearest" });
    if (p.kind === "panel") cutNames(panel);
    bands(L);
    spin(L);
  }

  // the phone's drop: built once, and each part drawn again only when it changed, so what is not
  // changing does not blink, and a folder or a machine comes in as a pane of its own
  function buildDrop(L: FolderPickerLive<Picker>){
    const panel = L.panel;
    L.drawing = true;
    panel.innerHTML = '<div class="fp-top">' + L.picker.cross() + '<div class="fp-segw"></div><div class="fp-tr"></div></div>' +
      '<div class="fp-pth"></div><div class="fp-well"></div><div class="fp-ft"></div>';
    L.drawing = false;
    L.built = true; L.html = {}; L.anims = []; L.under = ""; L.paneAt = ""; L.paneMachine = "";
  }
  function renderDrop(L: FolderPickerLive<Picker>){
    const p = L.picker, panel = L.panel;
    const asking = !!p.trust;
    panel.classList.toggle("fp-ask", asking);
    if (asking){
      L.built = false;
      setHTML(L, panel, p.drawTrust());
      L.shownAt = null;
      afterDraw(L, 0);
      return;
    }
    if (!L.built) buildDrop(L);
    const q = (sel: string) => panel.querySelector<HTMLElement>(sel)!;
    // the machines' switch: its seat slides from one to the next, so it is changed, not drawn again,
    // unless the machines themselves are not what it was made with
    const segKey = p.machines.map(x => x.id + "|" + x.name + "|" + (x.online === false)).join("\n");
    if (L.html.segKey !== segKey){
      L.html.segKey = segKey;
      setHTML(L, q(".fp-segw"), p.seg());
    }
    const seg = q(".fp-seg"), on = Math.max(0, p.machines.findIndex(x => x.id === p.machineId));
    seg.dataset.on = String(on);
    seg.style.setProperty("--n", String(Math.max(1, p.machines.length)));
    seg.style.setProperty("--i", String(on));
    seg.querySelectorAll<HTMLElement>(".fp-sg").forEach((b, i) => {
      b.classList.toggle("fp-on", i === on);
      b.setAttribute("aria-pressed", String(i === on));
    });
    part(L, "tr", q(".fp-tr"), p.plus());
    if (part(L, "pth", q(".fp-pth"), p.pathRow(0))) fitCrumbs(L);
    syncWell(L);
    if (part(L, "ft", q(".fp-ft"), p.openButton("fp-go fp-open"))) cutNames(q(".fp-ft"));
    L.shownAt = p.at;
    p.move = 0;
    afterDraw(L, 0);
  }

  // the well shows one pane. when what it should show is another pane, the new one comes in over the
  // old: a folder slides in from the right and back out to it, and a machine's comes at once, as
  // each is drawn in full before it moves. a folder that is slow comes as an empty pane that waits
  // for it, and fills in where it stands
  function syncWell(L: FolderPickerLive<Picker>){
    const p = L.picker, well = L.panel.querySelector<HTMLElement>(".fp-well")!;
    const k = p.paneKey(), html = p.dropPane();
    const cur = well.querySelector<HTMLElement>(".fp-pane.fp-cur");
    const err = p.dropErr();
    if (!cur){
      const first = paneOf(k, html);
      swap(L, first, "instant", 0);
      L.paneAt = k; L.paneMachine = p.machineId; L.html.pane = html; L.under = "";
      cutNames(first);
    } else if (cur.dataset.k === k){
      if (L.html.pane !== html){
        const top = cur.scrollTop;
        setHTML(L, cur, html);
        cur.scrollTop = top;
        L.html.pane = html;
        cutNames(cur);
      }
    } else {
      L.scroll.set(cur.dataset.k!, cur.scrollTop);
      if (L.paneMachine !== p.machineId){
        // another machine: its pane takes the place of this one at once
        const next = paneOf(k, html);
        swap(L, next, "instant", 0);
        L.under = "";
        cutNames(next);
      } else if (L.under && k === L.under){
        // the folder that was on its way was refused: the one it covered comes forward again
        const next = paneOf(k, html);
        swap(L, next, "push", -1);
        L.under = "";
        cutNames(next);
      } else if (L.under){
        // the pane that waits is the answer, or waits for another: it fills in where it stands
        cur.dataset.k = k;
        setHTML(L, cur, html);
        cur.scrollTop = L.scroll.get(k) || 0;
        if (!p.pending) L.under = "";
        cutNames(cur);
      } else {
        const next = paneOf(k, html);
        if (p.pending){ swap(L, next, "push", p.pending.dir); L.under = cur.dataset.k!; }
        else swap(L, next, p.move === 0 ? "instant" : "push", p.move);
        cutNames(next);
      }
      L.paneAt = k; L.paneMachine = p.machineId; L.html.pane = html;
    }
    // the line that says why something was refused stands over the folders, not among them
    const at = well.querySelector<HTMLElement>(".fp-err");
    if (err){ if (!at) well.insertAdjacentHTML("beforeend", err); else if (at.outerHTML !== err) at.outerHTML = err; }
    else if (at) at.remove();
  }
  function paneOf(key: string, html: string){
    const el = doc.createElement("div");
    el.className = "fp-pane";
    el.dataset.k = key;
    el.innerHTML = html;
    return el;
  }
  // next comes in over the pane on show, dir 1 from the right (a folder opened: the old one steps back a
  // third) and -1 from under it (a folder left: the old one slides away to the right)
  function swap(L: FolderPickerLive<Picker>, next: HTMLElement, how: "instant" | "push", dir: number){
    const well = L.panel.querySelector<HTMLElement>(".fp-well")!;
    L.anims.forEach(a => { try { a.finish(); } catch (_) {} });
    L.anims = [];
    L.drawing = true;
    well.querySelectorAll(".fp-pane:not(.fp-cur)").forEach(x => x.remove());
    const old = well.querySelector<HTMLElement>(".fp-pane.fp-cur");
    next.classList.add("fp-cur");
    const top = L.scroll.get(next.dataset.k!) || 0;
    if (!old || how === "instant" || still() || typeof next.animate !== "function"){
      if (old) old.remove();
      well.prepend(next);
      next.scrollTop = top;
      L.drawing = false;
      return;
    }
    old.classList.remove("fp-cur");
    const opt = { duration: PUSH_MS, easing: EASE, fill: "both" as FillMode };
    let a: Animation, b: Animation;
    if (dir > 0){
      well.insertBefore(next, well.querySelector(".fp-err"));
      next.scrollTop = top;
      next.classList.add("fp-over");
      a = next.animate([{ transform: "translateX(100%)" }, { transform: "none" }], opt);
      b = old.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(-30%)", opacity: 0.6 }], opt);
    } else {
      well.insertBefore(next, old);
      next.scrollTop = top;
      old.classList.add("fp-over");
      a = next.animate([{ transform: "translateX(-30%)", opacity: 0.6 }, { transform: "none", opacity: 1 }], opt);
      b = old.animate([{ transform: "none" }, { transform: "translateX(100%)" }], opt);
    }
    L.drawing = false;
    const mine = [a, b];
    L.anims = mine;
    a.onfinish = () => {
      L.drawing = true;
      old.remove();
      L.drawing = false;
      next.classList.remove("fp-over");
      mine.forEach(x => { try { x.cancel(); } catch (_) {} });
      if (L.anims === mine) L.anims = [];
    };
  }

  // how far each list has scrolled and still can, as far as the 22px ramp
  function bands(L: FolderPickerLive<Picker>){
    for (const ls of L.panel.querySelectorAll(".fp-ls, .fp-col")){
      const up = Math.min(22, ls.scrollTop), down = Math.min(22, Math.max(0, ls.scrollHeight - ls.clientHeight - ls.scrollTop));
      ls.style.setProperty("--fp-up", up + "px");
      ls.style.setProperty("--fp-down", down + "px");
    }
  }
  function spin(L: FolderPickerLive<Picker>){
    const any = L.panel.querySelector(".fp-spin");
    if (any && !L.spin) L.spin = setInterval(() => {
      L.frame = (L.frame + 1) % SPIN.length;
      for (const s of L.panel.querySelectorAll(".fp-spin")) s.textContent = SPIN[L.frame];
    }, SPIN_MS);
    else if (!any && L.spin){ clearInterval(L.spin); L.spin = 0; }
  }
  function focusField(L: FolderPickerLive<Picker>, select: boolean){
    const f = L.panel.querySelector<HTMLInputElement>("[data-f=path]");
    if (!f) return;
    f.focus({ preventScroll: true });
    if (select) f.select();
  }

  async function chooseNow(L: FolderPickerLive<Picker>){
    const folder = await L.picker.choose();
    if (folder && live === L) close(folder);
  }
  async function trustNow(L: FolderPickerLive<Picker>){
    const folder = await L.picker.acceptTrust();
    if (folder && live === L) close(folder);
  }

  // closes the open picker with what it answers. the focus goes back to where
  // it was, if that is still shown, else to the opener's own place for it, else
  // nowhere, and never stays in the picker. the place it was left at is kept,
  // for the next time it opens
  function close(result: ChosenFolder | null){
    const L = live;
    if (!L) return;
    live = null;
    L.picker.remember(!!result);
    L.picker.onchange = () => {};
    root.removeEventListener("resize", L.onResize!);
    if (L.keys) root.removeEventListener("keydown", L.keys, true);
    if (L.watch) L.watch.disconnect();
    if (L.ro) L.ro.disconnect();
    if (L.spin) clearInterval(L.spin);
    L.veil.classList.add("fp-going");
    L.panel.classList.add("fp-going");
    const back = shown(L.was) ? L.was : shown(L.opts.back) ? L.opts.back : null;
    if (back) back.focus({ preventScroll: true });
    else if (L.panel.contains(doc.activeElement)) doc.activeElement!.blur();
    setTimeout(() => { L.veil.remove(); L.panel.remove(); }, 280);
    L.resolve(result || null);
  }

  // the Chrome shortcuts the board blocks (chromeShortcutBlocked, index.html):
  // the picker's keys stop before the board's guard hears them, so it is asked
  // from here, on the board or from the phone view's own board
  function blocked(e: KeyboardEvent){
    let test: ((e: KeyboardEvent) => boolean) | null | undefined = root.chromeShortcutBlocked;
    if (typeof test !== "function"){
      try { test = root.parent && root.parent !== root ? root.parent.chromeShortcutBlocked : null; } catch (_) { test = null; }
    }
    try { return typeof test === "function" && test(e); } catch (_) { return false; }
  }

  // every key while the picker is open. Up and Down move over the folders on
  // show (the last column's in column view), Enter or Right goes into the one
  // reached and Enter with none reached chooses the folder on show, Left goes
  // up, Escape shuts a pop-up, leaves the drop's path field, drops a folder
  // being named, and otherwise closes. a button keeps its own Enter and Space,
  // a field its typing, and Tab stays inside. on the trust question the
  // arrows move between its two options, and Escape closes it
  function key(e: Targeted<KeyboardEvent, PickerKeyTarget>){
    const L = live;
    if (!L) return;
    e.stopImmediatePropagation();
    if ((e.metaKey || e.ctrlKey) && e.cancelable && !e.defaultPrevented && blocked(e)) e.preventDefault();
    if (e.isComposing || e.keyCode === 229) return;
    const p = L.picker, panel = L.panel;
    let t = e.target && e.target.nodeType === 1 ? e.target as PickerKeyTarget & Element : null;
    if (!t || !panel.contains(t)){
      // a key aimed at the page under the picker types nothing there
      if (!e.metaKey && !e.ctrlKey) e.preventDefault();
      panel.focus({ preventScroll: true });
      t = panel;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Tab"){ trap(L, e); return; }
    if (p.trust){
      if (e.key === "Escape"){ e.preventDefault(); close(null); }
      else if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)){
        e.preventDefault();
        const options = [...panel.querySelectorAll<HTMLButtonElement>("[data-a=untrust], [data-a=trust]")].filter(b => !b.disabled);
        const at = options.indexOf(doc.activeElement as HTMLButtonElement), step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
        const next = options[at < 0 ? 0 : Math.max(0, Math.min(options.length - 1, at + step))];
        if (next) next.focus({ preventScroll: true });
      }
      return;
    }
    if (t.matches("[data-f=name]")){
      if (e.key === "Enter"){ e.preventDefault(); p.nameFolder(t.value); }
      else if (e.key === "Escape"){ e.preventDefault(); p.cancelName(); panel.focus({ preventScroll: true }); }
      return;
    }
    if (t.matches("[data-f=path]")){
      if (e.key === "Enter"){ e.preventDefault(); p.goTyped(t.value); }
      else if (e.key === "Escape"){
        e.preventDefault();
        if (p.kind === "drop" && p.edit){ p.edit = false; p.typed = null; p.note = ""; p.changed(); panel.focus({ preventScroll: true }); }
        else close(null);
      }
      return;
    }
    if (p.menu){
      const items = [...panel.querySelectorAll(".fp-menu .fp-mr")];
      if (e.key === "Escape"){
        e.preventDefault();
        p.menu = null; p.changed();
        const loc = panel.querySelector("[data-a=menu]");
        if (loc) loc.focus({ preventScroll: true });
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp"){
        e.preventDefault();
        const at = items.indexOf(doc.activeElement!), step = e.key === "ArrowDown" ? 1 : -1;
        const next = items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length];
        if (next) next.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key === "Escape"){ e.preventDefault(); close(null); return; }
    if (t !== panel && t.closest("button") && (e.key === "Enter" || e.key === " ")) return;
    switch (e.key){
      case "ArrowDown": e.preventDefault(); p.moveHot(1); break;
      case "ArrowUp": e.preventDefault(); p.moveHot(-1); break;
      case "ArrowRight": if (p.kind === "panel" && p.hot >= 0){ e.preventDefault(); p.openRow(p.hot); } break;
      case "ArrowLeft": if (p.kind === "panel"){ e.preventDefault(); p.up(); } break;
      case "Enter": e.preventDefault(); if (p.hot >= 0) p.openRow(p.hot); else chooseNow(L); break;
    }
  }
  function trap(L: FolderPickerLive<Picker>, e: KeyboardEvent){
    const all = [...L.panel.querySelectorAll("button:not(:disabled), input:not(:disabled), a[href]")].filter(shown);
    if (!all.length) return;
    e.preventDefault();
    const at = all.indexOf(doc.activeElement!);
    all[at < 0 ? (e.shiftKey ? all.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus({ preventScroll: true });
  }

  return { open, ask, key, isOpen: () => !!live, close: () => close(null), Picker, when, whenShort, itemsText, readView, writeView, VIEW_KEY };
});
