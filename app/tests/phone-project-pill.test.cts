// Source and handler checks for the phone project pill. No browser or server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const PHONE = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");

function between(start: string, end: string) {
  const at = PHONE.indexOf(start);
  assert.ok(at >= 0, `missing ${start}`);
  const to = PHONE.indexOf(end, at + start.length);
  assert.ok(to > at, `missing ${end}`);
  return PHONE.slice(at, to);
}

test("the project name uses the arrow's space and keeps centered ellipsis layout", () => {
  assert.equal(PHONE.includes("updown"), false, "the arrow's markup and CSS are gone");
  const pill = between("#dock #projbtn{", "}");
  assert.doesNotMatch(pill, /gap:/);
  assert.match(pill, /flex:1 1 auto; min-width:0/);
  assert.match(pill, /padding:0 calc\(var\(--dock-text\) \* 16 \/ 15\)/);
  const button = between("#dock .dockbtn{", "}");
  assert.match(button, /height:100%/);
  assert.match(button, /border-radius:calc\(var\(--dock-h\) \/ 2\)/);
  assert.match(button, /display:flex; align-items:center; justify-content:center/);
  assert.match(between("#projname{", "}"), /flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap/);
});

function picker() {
  const handlers: Record<string, (e: object) => void> = {}, attributes: Record<string, string> = {}, classes = new Set<string>();
  const context: PhoneProjectPillPickerContext = {
    projBtn: {
      addEventListener(type, fn) { handlers[type] = fn; },
      setAttribute(name, value) { attributes[name] = value; },
      getBoundingClientRect: () => ({ left: 100, width: 100 }),
    },
    document: {
      body: { classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        remove: name => classes.delete(name),
      } },
      documentElement: { clientWidth: 375 },
      getElementById: id => ({ getBoundingClientRect: () => (id === "tikbtn" ? { left: 16 } : { right: 359 }) }),
    },
    projMenu: { querySelector: () => null, style: {} },
    getComputedStyle: () => ({ width: "200px" }),
    lastState: null,
    dismissEditor() {},
  };
  vm.runInNewContext(
    between("function projOpen(){", "// a project chosen in the list") +
    between("// ---- the capsule: a tap opens the list", "function applySelection("), context);
  return {
    fire: (type: string, values: object = {}) => handlers[type]?.({ button: 0, pointerId: 1, clientX: 20, clientY: 20, ...values }),
    heard: () => Object.keys(handlers),
    open: () => classes.has("projopen"),
    attributes,
  };
}

test("tapping the name-only project pill still opens and closes its picker", () => {
  assert.match(between('<button id="projbtn"', '\n'), /aria-haspopup="true"[^>]*aria-expanded="false"[^>]*aria-controls="projmenu"><svg id="projico"[^>]*aria-hidden="true">[\s\S]*?<\/svg><span id="projname"><\/span><\/button>/);
  const p = picker();
  assert.equal(p.open(), false);
  p.fire("click", { detail: 1 });
  assert.equal(p.open(), true);
  assert.equal(p.attributes["aria-expanded"], "true");
  p.fire("click", { detail: 1 });
  assert.equal(p.open(), false);
  assert.equal(p.attributes["aria-expanded"], "false");
});

test("the capsule takes its tap from the click alone, a key's press included, and holds back no touch", () => {
  const p = picker();
  // a touch's press and lift open nothing by themselves: the click the phone
  // makes for the tap does, as on the ticket, the plus and the gear
  assert.deepEqual(p.heard(), ["click"]);
  p.fire("pointerdown");
  p.fire("pointerup");
  assert.equal(p.open(), false);
  // Enter or Space on the capsule is a click with no pointer
  p.fire("click", { detail: 0 });
  assert.equal(p.open(), true);
  p.fire("click", { detail: 0 });
  assert.equal(p.open(), false);
  // nothing on the capsule may cancel a touch, so the phone never waits on the page for one
  assert.doesNotMatch(between("// ---- the capsule: a tap opens the list", "function applySelection("), /passive\s*:\s*false|preventDefault/);
});

test("a project switch on the phone is instant: no copy of the card being left and no fade, and the list's rows still switch on the tap, never on a press a scroll may start", () => {
  assert.doesNotMatch(PHONE, /paneFade|paneGhost|paneghost|paneswap|panefade|stillCopy/, "the card's crossfade between projects is gone");
  const setTab = between("function setTab(project){", "// the board's tabs, without the ones the board has").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(setTab, /fade|ghost|copy/i, "setTab takes no copy and starts no fade");
  // a finger that starts a scroll of the list must not switch: the rows are chosen by the click a tap makes, never by touchstart or pointerdown
  const rows = between("// a project chosen in the list by a tap.", "// ---- \"Open a new folder\"");
  assert.match(rows, /projMenu\.addEventListener\("click"/);
  assert.doesNotMatch(rows, /touchstart|touchend|pointerdown|pointerup|mousedown/, "a row switches on the tap's click alone");
  assert.doesNotMatch(PHONE, /projMenu\.addEventListener\([^)]*(touchstart|pointerdown|mousedown)/);
  assert.doesNotMatch(PHONE, /projList\.addEventListener\([^)]*(touchstart|pointerdown|mousedown)/);
});

// ---- the markup and the sheet -----------------------------------------------------------
test("the row holds five glass buttons in the person's order, a name-only project pill, two inline icons and the settings logo", () => {
  const dock = /<nav id="dock"[^>]*>([\s\S]*?)<\/nav>/.exec(PHONE);
  assert.ok(dock, "the row of buttons is not in the page");
  const buttons = [...dock[1].matchAll(/<button id="(\w+)" class="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.deepEqual(buttons.map(b => b[1]), ["tikbtn", "projbtn", "srchbtn", "tikadd", "setbtn"]);
  for (const [, id, cls, inside] of buttons){
    assert.match(cls, /\bqn-glass\b/, `${id} does not wear the board's glass`);
    assert.match(cls, /\bdockbtn\b/);
    if (id === "projbtn"){
      assert.match(inside, /^<svg id="projico"[^>]*>[\s\S]*?<\/svg><span id="projname"><\/span>$/, "the capsule holds more than the Home house and its name");
      continue;
    }
    if (id === "setbtn"){
      assert.match(inside, /^<span class="squidmark" aria-hidden="true"><img src="data:image\/png;base64,[A-Za-z0-9+/=]+"[^>]*><\/span>$/, "setbtn is not the embedded logo PNG");
      assert.doesNotMatch(inside, /<svg|url\(/, "setbtn also carries a drawn mark");
      continue;
    }
    assert.match(inside, /<svg[^>]*aria-hidden="true"/, `${id} carries no inline mark`);
    assert.doesNotMatch(inside, /<img|url\(/, `${id} fetches its mark`);
  }
  // the capsule is only the name; the ticket
  // is one outline with its side notches and no tear line
  assert.deepEqual([...buttons[1][3].matchAll(/<(\w+)/g)].map(m => m[1]), ["svg", "path", "path", "span"], "the capsule carries more than the house and the name");
  assert.equal([...buttons[0][3].matchAll(/<path\b/g)].length, 1, "the ticket is more than one outline");
  // the two ends are circles
  assert.match(buttons[0][2], /\bround\b/);
  assert.match(buttons[4][2], /\bround\b/);
  // the search glass and the plus are circles too, and the glass is labelled for a screen reader
  assert.match(buttons[2][2], /\bround\b/);
  assert.match(buttons[3][2], /\bround\b/);
  assert.match(buttons[2][0], /aria-label="Search"/);
  // the row, the list and every rule written for them carry no purple
  const sheet = [...PHONE.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
  const ours = [...sheet.matchAll(/([^{}]*(?:#dock|\.dockbtn|#projbtn|#projmenu|#projshade|\.projrow|#projsep|#projlist|#tikadd)[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(ours.length >= 10, "the row's rules were not found");
  for (const [, sel, body] of ours)
    assert.doesNotMatch(body, /--accent|#432BFF|purple|violet/i, `${sel.trim()} uses a purple`);
  // nothing on the row or in the list can be long-pressed into a selection
  assert.match(sheet, /#dock\{[^}]*-webkit-user-select:none; user-select:none; -webkit-touch-callout:none/);
  assert.match(sheet, /#projmenu\{[^}]*-webkit-user-select:none; user-select:none; -webkit-touch-callout:none/);
});

test("while Home is up the capsule reads Home with the board's house before the word, sized to its text", () => {
  const house = /<button id="homeico"[^>]*>(<svg[\s\S]*?<\/svg>)/.exec(PHONE)![1];
  const capsule = /<button id="projbtn"[^>]*>(<svg id="projico"[\s\S]*?<\/svg>)<span id="projname">/.exec(PHONE)![1];
  assert.equal(capsule.replace(' id="projico"', ""), house, "not the Home row's house");
  assert.match(capsule, /stroke="currentColor"/);
  // drawn only on Home, as tall as the text, 6 of its 15 from the word, both at the capsule's
  // --dock-text like the button, no new colour
  const shown = between("#dock #projico{", "}");
  assert.match(shown, /display:none/);
  assert.match(shown, /width:var\(--dock-text\); height:var\(--dock-text\)/);
  assert.match(shown, /margin-right:calc\(var\(--dock-text\) \* 6 \/ 15\)/);
  assert.match(between("body.home #dock #projico{", "}"), /display:block/);
  assert.doesNotMatch(shown, /#[0-9a-f]{3,6}\b|rgb|--accent/i);
  // the capsule's text is 33.5% of the capsule's height (--dock-text, in the row's sizes)
  assert.match(between("#dock #projbtn{", "}"), /font:500 var\(--dock-text\)\/1\.2 var\(--sans\)/);
  assert.match(PHONE, /--dock-text:calc\(var\(--dock-h\) \* \.335\)/);
  // and the name it reads while Home is up is still Home
  assert.match(PHONE, /const name = homeOpen \? "Home" : labelOf\(st, activeProject\);/);
});

// ---- "Open a new folder" on the phone ------------------------------------------
test("the list ends with \"Open a new folder\", after its own line, with the monospace plus in the house's column", () => {
  const menu = between('<div id="projmenu"', "</div>\n\n");
  const order = ['id="homeico"', 'id="projsep"', 'id="projlist"', 'id="projnewsep"', 'id="projnew"'].map(s => menu.indexOf(s));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "the list's order: " + order);
  assert.match(menu, /<button id="projnew" class="projrow" type="button"><span class="pplus" aria-hidden="true">\+<\/span><span class="pname">Open a new folder<\/span><\/button>/);
  assert.match(between("#projnew .pplus{", "}"), /width:calc\(15 \* var\(--u\)\); text-align:center;\s+font:400 calc\(16\.7 \* var\(--u\)\)\/1 var\(--mono\); color:var\(--sub\)/);
  assert.match(PHONE, /#projsep, #projnewsep\{flex:none; height:var\(--edge\)/);
  // a project's own window on the Mac opens no folder
  assert.match(PHONE, /body\.oneproject :is\(#projnew, #projnewsep\)\{display:none\}/);
  assert.match(PHONE, /document\.body\.classList\.toggle\("oneproject", !!\(macHost && parent\.macPhoneProject\)\);/);
  assert.doesNotMatch(PHONE, /\/pickdir/);
});

function newFolder(over: PhoneProjectPillNewFolderOptions = {}) {
  const calls: string[] = [], fetches: { url: string; method: string; body?: string }[] = [], opened: any[] = [], listeners: Record<string, ((e: object) => void)[]> = {};
  const el: (id: string) => PhoneProjectPillElement = id => ({ id, addEventListener(type, fn) { (listeners[id + ":" + type] ||= []).push(fn); }, focus() {} });
  const ids: Record<string, PhoneProjectPillElement> = { projshade: el("projshade"), tikbtn: el("tikbtn"), setbtn: el("setbtn") };
  const state: PhoneProjectPillState = over.state || {
    boxes: [{ id: "a1", project: "orchard" }, { id: "l1", project: "ledger" }],
    projects: [], pwds: { orchard: "/home/robin/orchard", ledger: "/home/robin/ledger" },
    tabs: { order: ["orchard", "ledger"], closed: ["ledger"] },
  };
  const context: PhoneProjectPillNewFolderContext = {
    Date, JSON, Promise, Math, setTimeout, clearTimeout, encodeURIComponent,
    console, lastState: state, homeOpen: true, activeProject: "orchard",
    house: el("homeico"), projBtn: el("projbtn"),
    projMenu: el("projmenu"),
    document: { getElementById: id => ids[id], addEventListener() {} },
    closeProjects: () => calls.push("close"), chooseRow: () => calls.push("row"),
    folderPickerBundle: async () => over.bundle !== false,
    toastNote: words => calls.push("toast " + words),
    FolderPicker: { open: async opts => { opened.push(opts); return null; } },
    poll: async () => { calls.push("poll"); if (over.made) { state.pwds[over.made] = "/home/robin/" + over.made; state.tabs.order.push(over.made); } },
    setHome: on => { context.homeOpen = on; calls.push("home " + on); },
    setTab: lane => calls.push("tab " + lane),
    // where the folder question would stand (landOnProject's trustHold): the
    // folder was chosen in the picker, which asked it already
    trustPlace: () => ({}),
    fetch: async (url, init) => {
      fetches.push({ url, method: init?.method || "GET", body: init?.body });
      if (url === "/tabs") return { json: async () => ({ tabs: JSON.parse(init!.body!) }) };
      if (url.startsWith("/project?")) return over.refused
        ? { ok: false, json: async () => ({ error: over.refused }) }
        : { ok: true, json: async () => ({ ok: true, id: over.made }) };
      throw new Error("unexpected " + url);
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8"), context);
  // the page's own folder picker loader stands in for card-logic.js's
  context.folderPickerBundle = async () => over.bundle !== false;
  vm.runInContext(between("// the list's own taps.", "// ---- the press on the row's glass"), context);
  const row = { id: "projnew", closest: () => row };
  return { context, calls, fetches, opened, tap: () => listeners["projmenu:click"][0]({ target: row }) };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };

test("the row shuts the list and opens the picker's drop, centred, with the focus going back to the capsule", async () => {
  const f = newFolder();
  f.tap();
  await settle();
  assert.deepEqual(f.calls, ["close"]);
  assert.equal(f.opened.length, 1);
  const o = f.opened[0];
  assert.equal(o.kind, "drop");
  assert.equal(o.anchor, undefined, "the drop is centred, it is not tied to the capsule");
  assert.equal(o.span, undefined);
  assert.equal(o.back, f.context.projBtn, "the focus goes back to the capsule");
  assert.equal(typeof o.choose, "function");
});

test("Choose in the drop makes a new folder a project and lands on it, leaving home", async () => {
  const f = newFolder({ made: "garden" });
  f.tap(); await settle();
  const said = await f.opened[0].choose({ machine: "this", path: "/home/robin/garden", name: "garden" });
  assert.equal(said, null);
  assert.deepEqual(f.fetches.map(x => [x.url, x.method, x.body]), [["/project?name=garden", "POST", "/home/robin/garden"]]);
  assert.deepEqual(f.calls.slice(1), ["poll", "home false", "tab garden"]);
});

test("an open project's folder is named in the drop, a closed one is reopened, a refusal is said", async () => {
  let f = newFolder();
  f.tap(); await settle();
  assert.equal(await f.opened[0].choose({ path: "/home/robin/orchard", name: "orchard" }), "that folder is already open as orchard");
  assert.deepEqual<typeof f.fetches>(f.fetches, [], "nothing made");
  assert.equal(await f.opened[0].choose({ path: "/home/robin/ledger", name: "ledger" }), null);
  assert.deepEqual(f.fetches.map(x => x.url), ["/tabs"]);
  assert.deepEqual(JSON.parse(f.fetches[0].body!), { order: ["orchard", "ledger"], closed: [] });
  assert.deepEqual(f.calls.slice(-2), ["home false", "tab ledger"]);
  f = newFolder({ refused: "body must be a folder under home" });
  f.tap(); await settle();
  assert.equal(await f.opened[0].choose({ path: "/elsewhere/x", name: "x" }), "that folder is outside your home folder");
  assert.ok(!f.calls.some(c => c.startsWith("tab")));
});

test("a server from before the picker's routes says it needs a restart", async () => {
  const f = newFolder({ bundle: false });
  f.tap(); await settle();
  assert.deepEqual(f.opened, []);
  assert.deepEqual(f.calls, ["close", "toast The folder picker needs the server restart."]);
});
