// The board's folder picker (folder-picker.js) without a page: its moves
// against a made-up server, its dates and counts, the view it keeps, the
// markup it draws for the panel (mocks A and B) and the drop (mock C), and
// the folder trust question, asked on a chosen folder the board
// does not trust yet. The sheet is read for the rules the mocks set: no
// purple, no accent, every class its own. No browser starts and no folder is
// read.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const root = path.resolve(__dirname, "..");
const FP: FolderPickerTestApi = require(path.join(root, "folder-picker.js"));
const SHEET = readFileSync(path.join(root, "folder-picker.css"), "utf8");
const CODE = readFileSync(path.join(root, "folder-picker.js"), "utf8");

// a made-up home: robin's folders, with the dates and counts the server gives
const HOME = "/Users/robin";
const TREE: Record<string, string[]> = {
  [HOME]: ["Desktop", "Documents", "Downloads", "notes", "projects"],
  [HOME + "/Desktop"]: [], [HOME + "/Documents"]: ["letters"], [HOME + "/Documents/letters"]: [],
  [HOME + "/Downloads"]: [], [HOME + "/notes"]: ["daily", "ideas"], [HOME + "/notes/daily"]: [], [HOME + "/notes/ideas"]: [],
  [HOME + "/projects"]: ["garden-planner", "website"], [HOME + "/projects/garden-planner"]: [],
  [HOME + "/projects/website"]: ["assets", "pages"], [HOME + "/projects/website/assets"]: [], [HOME + "/projects/website/pages"]: [],
};
const NOW = new Date(2026, 9, 18, 14, 32).getTime();
const AT = new Date(2026, 9, 18, 9, 41).getTime() / 1000;
function server(over: FolderPickerUnitOver = {}){
  const tree: Record<string, string[]> = JSON.parse(JSON.stringify(TREE));
  const asked: string[] = [], trusted: string[] = [];
  const listing: (p: string) => Partial<PickerListing> = p => {
    const rel = p === HOME ? [] : p.slice(HOME.length + 1).split("/");
    const trail = [{ name: "robin", path: HOME }];
    rel.forEach((n, i) => trail.push({ name: n, path: HOME + "/" + rel.slice(0, i + 1).join("/") }));
    return { machine: "this", path: p, name: p === HOME ? "robin" : rel.at(-1), short: p === HOME ? "~" : "~/" + rel.join("/"),
      top: HOME, parent: p === HOME ? null : p.slice(0, p.lastIndexOf("/")), trail, more: 0,
      unreadable: (over.unreadable || []).includes(p),
      dirs: (over.unreadable || []).includes(p) ? [] : tree[p].slice().sort().map(n => ({ name: n, path: p + "/" + n, modified: AT, items: tree[p + "/" + n].length })) };
  };
  async function ask(url: string, init?: RequestInit){
    asked.push((init && init.method === "POST" ? "POST " : "") + url);
    const u = new URL(url, "http://board");
    if (u.pathname === "/machines")
      return over.machines || { ok: true, status: 200, json: { machines: [{ id: "this", name: "This Mac", kind: "computer", online: true, top: HOME, home: HOME, sep: "/",
        places: [{ id: "home", name: "robin", path: HOME }, { id: "desktop", name: "Desktop", path: HOME + "/Desktop" },
                 { id: "documents", name: "Documents", path: HOME + "/Documents" }, { id: "downloads", name: "Downloads", path: HOME + "/Downloads" }] }] } };
    if (u.pathname === "/dirs"){
      let p = u.searchParams.get("path") || HOME;
      if (p.startsWith("~")) p = HOME + p.slice(1);
      else if (!p.startsWith("/")) p = (u.searchParams.get("from") || HOME) + "/" + p;
      p = p.replace(/\/+$/, "") || "/";
      if (!(p === HOME || p.startsWith(HOME + "/"))) return { ok: false, status: 400, json: { error: "outside the home folder" } };
      if (!(p in tree)) return { ok: false, status: 400, json: { error: "no folder there" } };
      return { ok: true, status: 200, json: listing(p) };
    }
    if (u.pathname === "/mkdir"){
      const p = u.searchParams.get("path")!, n = u.searchParams.get("name")!;
      if (n.includes("/")) return { ok: false, status: 400, json: { error: "a folder name cannot hold a slash" } };
      if (tree[p].includes(n)) return { ok: false, status: 400, json: { error: "a folder by that name is already here" } };
      tree[p].push(n); tree[p + "/" + n] = [];
      return { ok: true, status: 200, json: { ok: true, name: n, path: p + "/" + n } };
    }
    // every folder is trusted but those the test names, until a yes is posted for one
    if (u.pathname === "/trust"){
      if (init && init.method === "POST"){
        if (over.trustRefused) return { ok: false, status: 400, json: { error: "body must be a folder under home" } };
        trusted.push(String(init.body));
        return { ok: true, status: 200, json: { ok: true, path: String(init.body) } };
      }
      if (over.trustDown) return { ok: false, status: 0, json: null };
      if (over.trustBad) return { ok: false, status: 400, json: { error: "body must be a folder under home" } };
      const p = u.searchParams.get("path")!;
      return { ok: true, status: 200, json: { path: p, trusted: trusted.includes(p) || !(over.untrusted || []).includes(p) } };
    }
    throw new Error("unexpected " + url);
  }
  return { ask, asked, tree, trusted };
}
const store = (seed: Record<string, string> = {}): FolderPickerUnitStore => { const m = new Map(Object.entries(seed)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
async function picker(opts: FolderPickerOptions = {}, over: FolderPickerUnitOver = {}){
  const s = server(over);
  const p = new FP.Picker(opts, { ask: s.ask, store: over.store || store(), now: () => NOW });
  await p.start();
  return { p, s };
}
const names: (p: FolderPickerTestPicker) => string[] = p => p.rows().map(r => r.name);
const strip: (html: string) => string = html => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
// the column view's path bar alone, its two layers whole
const pathbarOf: (html: string) => string = html => (html.match(/<div class="fp-pathbar"><div class="fp-crumbs">[\s\S]*?<\/div><\/div>/) || [""])[0];

test("dates and counts read as the mocks write them", () => {
  assert.equal(FP.when(AT, NOW), "Today, 09:41");
  assert.equal(FP.when(new Date(2026, 9, 17, 18, 20).getTime() / 1000, NOW), "Yesterday, 18:20");
  assert.equal(FP.when(new Date(2026, 9, 16, 8, 0).getTime() / 1000, NOW), "16 Oct 2026");
  assert.equal(FP.whenShort(AT, NOW), "Today");
  assert.equal(FP.whenShort(new Date(2026, 8, 27).getTime() / 1000, NOW), "27 Sep");
  assert.equal(FP.whenShort(new Date(2025, 8, 27).getTime() / 1000, NOW), "27 Sep 2025");
  assert.equal(FP.when(undefined, NOW), "");
  assert.equal(FP.itemsText({ items: 18 }), "18 items");
  assert.equal(FP.itemsText({ items: 1 }), "1 item");
  assert.equal(FP.itemsText({ items: 9999, itemsCut: true }), "9999+ items");
  assert.equal(FP.itemsText({ items: null }), "");
});

test("it opens at home on this machine, with home's folders", async () => {
  const { p, s } = await picker();
  assert.deepEqual(s.asked, ["/machines", "/dirs?path=%2FUsers%2Frobin"]);
  assert.equal(p.at!.path, HOME);
  assert.equal(p.place, "home");
  assert.deepEqual(names(p), ["Desktop", "Documents", "Downloads", "notes", "projects"]);
  assert.equal(p.off, false);
});

test("it opens on the folder a page asks for, and on home when that cannot be listed", async () => {
  const { p, s } = await picker({ start: "~/projects/website" });
  assert.deepEqual(s.asked, ["/machines", "/dirs?path=%7E%2Fprojects%2Fwebsite"]);
  assert.equal(p.at!.path, HOME + "/projects/website");
  assert.equal(p.place, "home");
  const lost = await picker({ start: "~/missing/folder" });
  assert.deepEqual(lost.s.asked, ["/machines", "/dirs?path=%7E%2Fmissing%2Ffolder", "/dirs?path=%2FUsers%2Frobin"]);
  assert.equal(lost.p.at!.path, HOME);
  assert.equal(lost.p.note, "", "the refusal of the first folder is not left on show");
  assert.equal(lost.p.off, false);
  const plain = await picker({ start: "" });
  assert.deepEqual(plain.s.asked, ["/machines", "/dirs?path=%2FUsers%2Frobin"]);
});

test("a picker told to ask no trust question chooses the folder at once, and one not told asks", async () => {
  const { p, s } = await picker({ skipTrust: true }, { untrusted: [HOME + "/projects"] });
  await p.go(HOME + "/projects");
  const chosen = await p.choose();
  assert.equal(chosen!.path, HOME + "/projects");
  assert.equal(p.trust, null);
  assert.deepEqual(s.asked.filter(url => url.startsWith("/trust")), [], "the board was asked nothing about trust");
  const asking = await picker({}, { untrusted: [HOME + "/projects"] });
  await asking.p.go(HOME + "/projects");
  assert.equal(await asking.p.choose(), null);
  assert.ok(asking.p.trust, "an ordinary picker still asks");
});

test("into a folder, Back up one, Forward down again, and any other move clears Forward", async () => {
  const { p } = await picker();
  await p.go(HOME + "/projects");
  await p.go(HOME + "/projects/website");
  assert.equal(p.at!.short, "~/projects/website");
  await p.up();
  assert.equal(p.at!.path, HOME + "/projects");
  await p.up();
  assert.equal(p.at!.path, HOME);
  assert.equal(p.up(), null, "home is the top: no Back");
  assert.deepEqual(p.fwd, [HOME + "/projects/website", HOME + "/projects"]);
  await p.forward();
  assert.equal(p.at!.path, HOME + "/projects");
  await p.go(HOME + "/notes");
  assert.deepEqual(p.fwd, []);
  assert.equal(await p.forward(), false);
});

test("a place stays on while the folder is inside it; outside it the machine is on", async () => {
  const { p } = await picker();
  await p.choosePlace("documents");
  assert.equal(p.place, "documents");
  await p.go(HOME + "/Documents/letters");
  assert.equal(p.place, "documents");
  await p.up(); await p.up();
  assert.equal(p.at!.path, HOME);
  assert.equal(p.place, "this");
  await p.choosePlace("this");
  assert.equal(p.at!.path, HOME);
  await p.go(HOME + "/notes");
  assert.equal(p.place, "this", "a machine's row stays on wherever it leads");
});

test("a typed path: ~, relative to the folder on show, and refusals in plain words", async () => {
  const { p } = await picker();
  await p.goTyped("~/projects");
  assert.equal(p.at!.path, HOME + "/projects");
  await p.goTyped("website");
  assert.equal(p.at!.path, HOME + "/projects/website");
  assert.equal(await p.goTyped("~/nope"), false);
  assert.equal(p.note, "No folder at ~/nope on This Mac");
  assert.equal(p.typed, "~/nope");
  assert.equal(p.at!.path, HOME + "/projects/website", "a refusal leaves the folder on show");
  assert.match(p.drawPanel(), /class="fp-fld fp-bad" data-f="path" value="~\/nope"/);
  await p.goTyped("/etc");
  assert.equal(p.note, "/etc is outside your home folder");
  await p.go(HOME);
  assert.equal(p.note, ""); assert.equal(p.typed, null);
});

test("columns run from the first column to the folder on show, and a typed path starts them two above", async () => {
  const { p } = await picker({}, { store: store({ folderview: "columns" }) });
  assert.equal(p.view, "columns");
  assert.deepEqual(p.columns().map(c => c.path), [HOME]);
  await p.go(HOME + "/projects");
  await p.go(HOME + "/projects/website");
  assert.deepEqual(p.columns().map(c => [c.path, c.pick, !!c.listing]),
    [[HOME, HOME + "/projects", true], [HOME + "/projects", HOME + "/projects/website", true], [HOME + "/projects/website", null, true]]);
  await p.up();
  assert.deepEqual(p.columns().map(c => c.path), [HOME, HOME + "/projects"]);
  await p.choosePlace("documents");
  assert.deepEqual(p.columns().map(c => c.path), [HOME + "/Documents"]);
  await p.goTyped("~/projects/website/assets");
  assert.deepEqual(p.columns().map(c => c.path), [HOME + "/projects", HOME + "/projects/website", HOME + "/projects/website/assets"]);
  const html = p.drawPanel();
  assert.equal((html.match(/class="fp-col[ "]/g) || []).length, 3);
  assert.match(html, /class="fp-fr fp-cur"[^>]*>.*?website/);
  assert.match(html, /class="fp-pathbar"/);
  assert.equal(strip(pathbarOf(html)), "robin › projects › website › assets");
});

test("the view switch shows the chosen view, keeps the choice as the board's setting, and the list has its columns", async () => {
  const kept = store();
  const { p } = await picker({}, { store: kept });
  let html = p.drawPanel();
  assert.match(html, /<div class="fp-view" role="group" aria-label="View" data-on="list">/);
  assert.match(html, /class="fp-vs fp-on" data-a="view" data-v="list"/);
  assert.match(html, /class="fp-lh"><span class="fp-c-n">Name<\/span><span class="fp-c-d">Modified<\/span><span class="fp-c-c">Items<\/span>/);
  assert.match(strip(html), /notes Today, 09:41 2 items/);
  await p.setView("columns");
  assert.equal(kept.m.get(FP.VIEW_KEY), "columns");
  html = p.drawPanel();
  assert.match(html, /data-on="columns"/);
  assert.doesNotMatch(html, /fp-lh/);
  const again = await picker({}, { store: kept });
  assert.equal(again.p.view, "columns", "the last choice is remembered");
  assert.equal(FP.VIEW_KEY, "folderview");
});

test("the panel holds what mocks A and B hold, the cross is last in its bar's markup, and the noise is gone", async () => {
  const { p } = await picker();
  const html = p.drawPanel();
  const bar = html.slice(0, html.indexOf('<div class="fp-bd">'));
  // the cross first in the markup, where the card's own cross stands, so the keyboard reaches it first too
  assert.ok(bar.startsWith('<div class="fp-tb"><button type="button" class="fp-x"'), "the cross is not first on the bar");
  const order = ['class="fp-x"', 'data-a="up"', 'data-a="fwd"', 'class="fp-view"', 'data-a="menu"', 'data-a="new"'].map(s => bar.indexOf(s));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "the bar's order: " + order);
  assert.ok(bar.trimEnd().endsWith("</svg></button></div>") && !/New folder<\/span>/.test(bar), "New folder is an icon, last, with no words");
  assert.match(strip(html), /Places robin Desktop Documents Downloads Machines This Mac Name/);
  assert.doesNotMatch(html, /kestrel|lab-box|vega|offline/, "no made-up servers");
  assert.match(html, /<label for="fp-goto">Go to<\/label><input id="fp-goto" class="fp-fld" data-f="path" value="~"/);
  // one button at the foot: Open, and the house at the home folder (no Cancel beside the cross, no Choose)
  assert.match(html, /<button type="button" class="fp-btn fp-go" data-a="choose"><span>Open<\/span><svg class="fp-i fp-hm"[^>]*>.*?<\/svg><\/button><\/div>$/);
  assert.doesNotMatch(html, /Cancel|Choose/);
  // the plus stands alone in the bar: its words are only its label and its hover name
  assert.match(bar, /<button type="button" class="fp-ib" data-a="new" aria-label="New folder" data-tip="New Folder">/);
  assert.doesNotMatch(strip(bar), /New folder/);
  // no green dot, no "offline" tag, no sign of whether a machine answers beside a name
  assert.doesNotMatch(html, /fp-dot|fp-tag/);
  p.menu = "loc";
  await p.go(HOME + "/projects/website");
  p.menu = "loc";
  const menu = p.drawPanel().match(/<div class="fp-menu qn-glass" role="menu">([\s\S]*?)<\/div>/)![1];
  assert.deepEqual(strip(menu).split(" "), ["website", "projects", "robin"]);
});

test("the location pop-up and the path bar name home and the folders down to the one on show, never the machine", async () => {
  const { p } = await picker({}, { store: store({ folderview: "columns" }) });
  const bar = () => { const html = p.drawPanel(); return html.slice(0, html.indexOf('<div class="fp-bd">')); };
  const menu = () => (bar().match(/<div class="fp-menu qn-glass" role="menu">([\s\S]*?)<\/div>/) || [])[1];
  const pathbar = () => pathbarOf(p.drawPanel());
  // at home: the button and its menu name home alone, with the house
  p.menu = "loc";
  assert.match(bar(), /data-a="menu"[^>]*><svg[^>]*><path d="M3 10\.5[^"]*"\/>.*?<span class="fp-nm">robin<\/span>/);
  assert.equal(strip(menu()), "robin");
  assert.equal((menu().match(/class="fp-mr/g) || []).length, 1);
  assert.equal(strip(pathbar()), "robin");
  // deeper down: the folder on show first, home last, and nothing past home
  await p.go(HOME + "/projects/website/assets");
  p.menu = "loc";
  assert.deepEqual([...menu().matchAll(/<span class="fp-nm">([^<]*)<\/span>/g)].map(m => m[1]), ["assets", "website", "projects", "robin"]);
  assert.deepEqual([...menu().matchAll(/data-t="(\d+)"/g)].map(m => p.targets[+m[1]]),
    [HOME + "/projects/website/assets", HOME + "/projects/website", HOME + "/projects", HOME]);
  assert.equal(strip(pathbar()), "robin › projects › website › assets");
  assert.equal((pathbar().match(/class="fp-crumb[ "]/g) || []).length, 4);
  for (const html of [bar(), pathbar()]){
    assert.doesNotMatch(html, /This Mac/);
    assert.doesNotMatch(html, /M20 16V7/, "the machine's mark");
  }
  // the sidebar keeps its Machines section
  assert.match(strip(p.drawPanel()), /Machines This Mac/);
  // before the first listing answers, the button names home, not the machine
  let answer!: (value: PickerAnswer) => void;
  const s = server();
  const waiting = new FP.Picker({}, { ask: url => url === "/machines" ? s.ask(url) : new Promise(r => { answer = r; }), store: store(), now: () => NOW });
  const started = waiting.start();
  await new Promise(r => setImmediate(r));
  const early = waiting.drawPanel();
  const button = early.slice(early.indexOf('data-a="menu"'), early.indexOf("</button>", early.indexOf('data-a="menu"')));
  assert.match(button, /<span class="fp-nm">robin<\/span>/);
  assert.doesNotMatch(button, /This Mac|M20 16V7/);
  answer(await s.ask("/dirs?path=" + encodeURIComponent(HOME)));
  await started;
});

test("the drop holds what the file picker mock holds, and nothing it left out", async () => {
  const { p } = await picker({ kind: "drop" });
  await p.go(HOME + "/projects");
  const html = p.drawDrop();
  // the bar: the cross, the machines as a switch, the plus; no title
  assert.match(html, /^<div class="fp-top"><button type="button" class="fp-x" data-a="cancel" aria-label="Close the folder picker" data-tip="Close \(Escape\)">/);
  assert.match(html, /<div class="fp-seg" role="group" aria-label="Machine" data-n="1" data-on="0"><span class="fp-thumb"><\/span><button type="button" class="fp-sg fp-on" data-a="place" data-p="this" aria-pressed="true"><span class="fp-ml">This Mac<\/span><\/button><\/div>/);
  assert.match(html, /<div class="fp-tr"><button type="button" class="fp-ib" data-a="new" aria-label="New folder" data-tip="New Folder">/);
  // the trail: Up, the house, the folders, the pencil
  assert.match(html, /<div class="fp-pth"><button type="button" class="fp-ib" data-a="up" aria-label="Up one folder" data-tip="Parent Folder">/);
  assert.match(strip(html.slice(html.indexOf("fp-crumbs"))), /^[^]*?\/ projects/);
  assert.match(html, /data-a="edit" aria-label="Type a path" data-tip="Type Path"/);
  // the picker's icons name themselves in the Mac pages' hover labels, never a browser tooltip
  assert.doesNotMatch(html, / title="/);
  // the folders: a row each, with its name (cut in the middle by the page, whole in data-full), its date and a chevron; no count
  assert.match(html, /<button type="button" class="fp-row" data-a="goto" data-t="\d+">.*?<span class="fp-nm" data-full="website">website<\/span><span class="fp-dt">Today<\/span><svg class="fp-i fp-cv"/);
  // one button at the foot: Open and the folder on show
  assert.match(html, /<div class="fp-ft"><button type="button" class="fp-go fp-open" data-a="choose"><span>Open<\/span><span class="fp-gn" data-full="projects">projects<\/span><\/button><\/div>$/);
  // what the first drop had and this one does not: its title, the places row, the "Opens" line, Cancel, the plus's words, the counts
  assert.doesNotMatch(html, /Open a new folder|fp-sc|fp-psug|Opens|Cancel|Choose|fp-trow|fp-tage|fp-tmeta|fp-dot|New folder<\/span>/);
  assert.doesNotMatch(strip(html), /Home Desktop Documents Downloads/);
  p.edit = true;
  assert.match(p.drawDrop(), /<input class="fp-fld" data-f="path" value="~\/projects"/);
  // the home folder: the house stands for it at the foot, and the trail is the house alone
  await p.go(HOME);
  assert.match(p.drawDrop(), /<span>Open<\/span><svg class="fp-i fp-hm"/);
  assert.equal(p.crumbs().match(/<button/g)!.length, 1);
});

test("New folder: a named row first, made only after the server checks the name, Escape makes nothing", async () => {
  const { p, s } = await picker();
  await p.go(HOME + "/projects");
  assert.equal(p.newFolder(), true);
  assert.deepEqual(names(p), ["garden-planner", "untitled folder", "website"]);
  assert.match(p.drawPanel(), /<div class="fp-fr fp-sel">.*?<input class="fp-rn" data-f="name" value="untitled folder"/);
  p.cancelName();
  assert.deepEqual(names(p), ["garden-planner", "website"]);
  assert.ok(!s.asked.some(a => a.startsWith("POST")), "nothing made");
  p.newFolder();
  assert.equal(await p.nameFolder("a/b"), false);
  assert.equal(p.note, "A folder name cannot hold a slash");
  assert.ok(p.naming, "the row stays to be named again");
  assert.equal(await p.nameFolder("website"), false);
  assert.equal(p.note, "A folder by that name is already here");
  assert.equal(await p.nameFolder("  sound-lab "), true);
  assert.ok(s.asked.includes("POST /mkdir?path=%2FUsers%2Frobin%2Fprojects&name=sound-lab"));
  assert.deepEqual(names(p), ["garden-planner", "sound-lab", "website"]);
  assert.equal(p.rows()[p.hot].name, "sound-lab", "the new folder is the one reached");
  assert.equal<PickerNaming | null>(p.naming, null);
  // a second untitled folder takes the next free name
  s.tree[HOME + "/projects"].push("untitled folder"); s.tree[HOME + "/projects/untitled folder"] = [];
  await p.go(HOME + "/projects");
  p.newFolder();
  assert.equal(p.naming.name, "untitled folder 2");
});

test("the arrows move over the folders and stop at the ends, and Choose answers the folder on show", async () => {
  const { p } = await picker();
  p.moveHot(1); assert.equal(p.hot, 0);
  p.moveHot(-1); assert.equal(p.hot, 0);
  for (let i = 0; i < 9; i++) p.moveHot(1);
  assert.equal(p.hot, 4);
  await p.openRow(p.hot);
  assert.equal(p.at!.path, HOME + "/projects");
  assert.equal(p.hot, -1);
  p.moveHot(-1); assert.equal(p.hot, 1, "Up from none reaches the last");
  assert.deepEqual(await p.choose(), { machine: "this", path: HOME + "/projects", name: "projects", short: "~/projects" });
});

test("a page's choose can answer words, which show with the picker kept open", async () => {
  const seen: string[] = [];
  const { p } = await picker({ kind: "drop", choose: async f => { seen.push(f.path); return seen.length === 1 ? "that folder is already open as notes" : null; } });
  await p.go(HOME + "/notes");
  assert.equal(await p.choose(), null);
  assert.equal(p.note, "That folder is already open as notes");
  assert.match(p.drawDrop(), /<div class="fp-err" role="alert">That folder is already open as notes<\/div>/);
  assert.equal((await p.choose())!.path, HOME + "/notes");
  assert.deepEqual(seen, [HOME + "/notes", HOME + "/notes"]);
});

test("a folder the board may not read shows a short message, and a board that does not answer says so", async () => {
  const { p } = await picker({}, { unreadable: [HOME + "/Desktop"] });
  await p.choosePlace("desktop");
  assert.equal(p.at!.unreadable, true);
  assert.match(strip(p.drawPanel()), /Desktop cannot be read The board may not look inside this folder\./);
  assert.equal(p.newFolder(), false);
  const old = await picker({}, { machines: { ok: false, status: 404, json: { error: "not found" } } });
  assert.equal(old.p.failed, "The folder picker needs the board's server restarted.");
  assert.equal(old.p.off, true);
  assert.match(old.p.drawPanel(), /needs the board&#39;s server restarted/);
});

test("both drawings stand before anything has answered, and say a slow listing is on its way", async () => {
  let answer!: (value: PickerAnswer) => void;
  const ask: (url: string) => Promise<PickerAnswer> = url => url === "/machines" ? server().ask(url) : new Promise(r => { answer = r; });
  for (const kind of ["panel", "drop"] satisfies FolderPickerOptions["kind"][]) {
    const p = new FP.Picker({ kind }, { ask, store: store(), now: () => NOW });
    const draw = () => kind === "drop" ? p.drawDrop() : p.drawPanel();
    assert.doesNotThrow(draw, "drawn before the machines answer");
    const started = p.start();
    await new Promise(r => setImmediate(r));
    assert.doesNotThrow(draw, "drawn while the first listing is out");
    assert.equal(p.off, true);
    await new Promise(r => setTimeout(r, 200));
    assert.match(draw(), kind === "drop" ? /<div class="fp-ld"><span class="fp-spin">\|<\/span><\/div>/ : /<div class="fp-ld"><span class="fp-spin">\|<\/span>Reading folders on This Mac<\/div>/);
    answer({ ok: true, status: 200, json: { machine: "this", path: HOME, name: "robin", short: "~", top: HOME, parent: null,
      trail: [{ name: "robin", path: HOME }], dirs: [], more: 0, unreadable: false } });
    await started;
    assert.match(draw(), /No folders inside robin/);
  }
});

test("names and paths are written as text, never as markup", async () => {
  const { p, s } = await picker();
  s.tree[HOME].push('<img src=x onerror="alert(1)">'); s.tree[HOME + '/<img src=x onerror="alert(1)">'] = [];
  await p.go(HOME);
  assert.doesNotMatch(p.drawPanel(), /<img/);
  assert.doesNotMatch(p.drawDrop(), /<img/);
  // the count of folders left out is drawn only as a number
  p.at = { ...p.at!, more: '<img src=x onerror="alert(1)">' as unknown as number };
  assert.doesNotMatch(p.drawPanel() + p.drawDrop(), /<img|more folders/);
});

test("a listing the server stopped short says not every folder is listed", async () => {
  const { p } = await picker({ kind: "drop" });
  p.at = { ...p.at!, more: 18000 };
  assert.match(p.drawDrop(), /<div class="fp-empty">18000 more folders here are not listed<\/div>/);
  assert.match(strip(p.drawPanel()), /18000 more folders here are not listed/);
  p.at = { ...p.at!, more: 0, cut: true };
  assert.match(p.drawDrop(), /<div class="fp-empty">Not every folder here is listed<\/div>/);
  assert.match(p.drawPanel(), /<div class="fp-note">Not every folder here is listed<\/div>/);
  p.at = { ...p.at!, cut: false };
  assert.doesNotMatch(p.drawPanel() + p.drawDrop(), /folders here are not listed|Not every folder/);
});

// the folder trust question: the title, the folder, one line naming the
// Facilitator, and the two options, the cancel first
const ABLE = "Facilitator will be able to read, edit and run files here.";
const words: (html: string) => string = html => strip(html).replace(/&#39;/g, "'").replace(/&amp;/g, "&");

test("a folder the board does not trust is asked about first, in the Facilitator's words, on the panel and the drop", async () => {
  for (const kind of ["panel", "drop"] satisfies FolderPickerOptions["kind"][]) {
    const seen: string[] = [];
    const { p, s } = await picker({ kind, choose: async f => { seen.push(f.path); return null; } }, { untrusted: [HOME + "/projects"] });
    await p.go(HOME + "/projects");
    assert.equal(await p.choose(), null);
    assert.ok(s.asked.includes("/trust?path=%2FUsers%2Frobin%2Fprojects"), "the board was not asked");
    assert.deepEqual(seen, [], "the page's own step ran before the question was answered");
    assert.deepEqual(p.trust, { folder: { machine: "this", path: HOME + "/projects", name: "projects", short: "~/projects" },
      path: HOME + "/projects", sending: false, focused: false });
    const html = kind === "drop" ? p.drawDrop() : p.drawPanel();
    assert.equal(words(html), ["Accessing workspace:", HOME + "/projects", ABLE, "No, exit", "Yes, I trust this folder"].join(" "));
    assert.match(html, /^<div class="fp-titlebar"><button type="button" class="fp-x" data-a="cancel"[^>]*>[\s\S]*?<\/button><span class="fp-title">Accessing workspace:<\/span><\/div>/);
    assert.match(html, /<div class="fp-tpath">\/Users\/robin\/projects<\/div>/);
    assert.match(html, /<div class="fp-tpath">[^<]*<\/div><p class="fp-tp">Facilitator will be able to read, edit and run files here\.<\/p><\/div>/, "the line is not after the folder's box, outside it");
    assert.doesNotMatch(html, /fp-tlink|<a |Quick safety check|Security guide/, "no safety paragraph and no guide link");
    assert.ok(html.endsWith('<div class="fp-ft"><span class="fp-sp"></span><button type="button" class="fp-btn" data-a="untrust">No, exit</button>' +
      '<button type="button" class="fp-btn fp-go" data-a="trust">Yes, I trust this folder</button></div>'), "the two options, the cancel first");
    assert.doesNotMatch(html, /data-a="choose"|data-f="path"|fp-sb|fp-trow/, "the folders are not drawn under the question");
  }
});

test("Yes records the folder with the board, and it goes on as Choose takes it; asked again, it is trusted", async () => {
  const seen: string[] = [];
  const { p, s } = await picker({ choose: async f => { seen.push(f.path); return null; } }, { untrusted: [HOME + "/projects"] });
  await p.go(HOME + "/projects");
  await p.choose();
  const going = p.acceptTrust();
  assert.equal(p.trust!.sending, true);
  assert.match(p.drawPanel(), /data-a="trust" disabled>/, "the yes could be pressed again while on its way");
  assert.match(p.drawPanel(), /data-a="untrust">No, exit/, "No, exit was taken away");
  assert.equal(await p.acceptTrust(), null, "a second yes went out");
  assert.deepEqual(await going, { machine: "this", path: HOME + "/projects", name: "projects", short: "~/projects" });
  assert.deepEqual(s.trusted, [HOME + "/projects"]);
  assert.ok(s.asked.includes("POST /trust"), "posted without a machine for this Mac");
  assert.deepEqual(seen, [HOME + "/projects"], "the page's own step ran once, after the yes");
  // the same folder chosen again is trusted now: no question
  p.trust = null;
  assert.equal((await p.choose())!.path, HOME + "/projects");
  assert.equal(p.trust, null);
  // with no page step, the yes answers the folder for the page to make a project of
  const panel = await picker({}, { untrusted: [HOME + "/notes"] });
  await panel.p.go(HOME + "/notes");
  assert.equal(await panel.p.choose(), null);
  assert.equal((await panel.p.acceptTrust())!.path, HOME + "/notes");
});

test("declining adds nothing: No, exit, the cross and Escape close the picker with no folder", async () => {
  const seen: string[] = [];
  const { p, s } = await picker({ kind: "drop", choose: async f => { seen.push(f.path); return null; } }, { untrusted: [HOME] });
  assert.equal(await p.choose(), null);
  assert.ok(p.trust);
  assert.deepEqual([seen, s.trusted], [[], []]);
  // the page's wiring: No, exit is the cancel, the cross the picker's own, Escape on the question closes
  assert.match(CODE, /case "cancel": case "untrust": close\(null\); break;/);
  assert.match(p.drawDrop(), /class="fp-x" data-a="cancel"/);
  assert.match(CODE, /if \(p\.trust\)\{\n\s+if \(e\.key === "Escape"\)\{ e\.preventDefault\(\); close\(null\); \}/);
  // and the question opens on No, exit, as Claude Code's does
  assert.match(CODE, /const no = panel\.querySelector\("\[data-a=untrust\]"\);\n\s+if \(no\)\{ no\.focus/);
  // opened by a project whose folder is not trusted (ask) too: the frame takes the focus only when render gave it none
  assert.match(CODE, /render\(L\);\n(\s+\/\/[^\n]*\n)?\s+if \(!panel\.contains\(doc\.activeElement\)\) panel\.focus\(\{ preventScroll: true \}\);\n\s+if \(!asking\) picker\.start\(\);/);
});

// the frame fits the question: only the question gets a frame sized by its words,
// the picker's own sizes (the panel's share of the board, the drop's height) stay
test("the question's frame fits its words: compact on the panel and the drop, the picker's own sizes untouched", () => {
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const ask = [...rules.matchAll(/([^{}]*\.fp-ask[^{}]*)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2].replace(/\s+/g, " ").trim()]);
  assert.ok(ask.length >= 4, "the question's rules were not found");
  for (const [sel] of ask) assert.match(sel, /^\.fp-(a|c)\.fp-ask\b/, "a rule for the question that is not scoped to one frame: " + sel);
  const on = (sel: string) => (ask.find(([s]) => s === sel) || ["", ""])[1];
  // the panel: centred over the page, no wider than its words and 560px, as tall as them, never past the window
  assert.match(on(".fp-a.fp-ask"), /top:0;/);
  assert.match(on(".fp-a.fp-ask"), /width:fit-content;/);
  assert.match(on(".fp-a.fp-ask"), /max-width:min\(560px, calc\(100vw - 32px\)\)/);
  assert.match(on(".fp-a.fp-ask"), /height:fit-content;/);
  assert.match(on(".fp-a.fp-ask"), /max-height:calc\(100vh - 32px\)/);
  // the drop: centred like the folders' frame, as tall as its words, never past the room the safe areas leave
  assert.match(on(".fp-c.fp-ask"), /height:fit-content;/);
  assert.match(on(".fp-c.fp-ask"), /max-height:calc\(100% - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\) - 24px\)/);
  // the class is the question's alone: set while it is shown and taken off when it goes
  assert.match(CODE, /panel\.classList\.toggle\("fp-ask", asking\);/);
  assert.match(CODE, /panel\.classList\.toggle\("fp-ask", !!p\.trust\);/);
  // the picker's own sizes: nothing but the question's selectors touch them
  assert.match(rules, /\.fp-a\{left:0; right:0; top:0; bottom:0; margin:auto;\s+width:clamp\(600px, 55vw/);
  assert.doesNotMatch(rules.replace(/[^{}]*\.fp-ask[^{}]*\{[^}]*\}/g, ""), /fit-content/, "a size that fits its content outside the question");
});

// the box is the folder's alone: the line of words stands under it, on the
// frame itself, so it does not read as part of the code
test("the folder alone stands in the bordered box, and the line stands under it on the frame", () => {
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const on = (sel: string) => [...rules.matchAll(/([^{}]*)\{([^}]*)\}/g)]
    .filter(m => m[1].split(",").some(x => x.trim() === sel)).map(m => m[2]).join(";");
  const boxed = /background|border(?!-radius:\s*0)|box-shadow/;
  // the panel's white well and the drop's field are the folder's
  assert.match(on(".fp-a .fp-tpath"), /background:#FFFFFF/);
  assert.match(on(".fp-a .fp-tpath"), /box-shadow:inset/);
  assert.match(on(".fp-c .fp-tpath"), /background:var\(--card\)/);
  assert.match(on(".fp-c .fp-tpath"), /border:var\(--edge\) solid var\(--line\)/);
  // nothing else of the question is boxed: not the area around the folder and the line, not the line
  for (const sel of [".fp-tw", ".fp-a .fp-tw", ".fp-c .fp-tw", ".fp-a.fp-ask .fp-tw", ".fp-c.fp-ask .fp-tw", ".fp-tp", ".fp-a .fp-tp", ".fp-c .fp-tp"])
    assert.doesNotMatch(on(sel), boxed, sel + " is boxed, with the line inside");
  // the line keeps its own body type
  assert.match(on(".fp-tp"), /font:calc\(14px \* var\(--ts, 1\)\)\/1\.5 var\(--sans\)/);
  assert.doesNotMatch(on(".fp-tp"), /mono/);
});

test("a refused yes is said under the question, and a page's words after a yes over the folders", async () => {
  for (const kind of ["panel", "drop"] satisfies FolderPickerOptions["kind"][]) {
    const refused = await picker({ kind }, { untrusted: [HOME + "/notes"], trustRefused: true });
    await refused.p.go(HOME + "/notes");
    await refused.p.choose();
    assert.equal(await refused.p.acceptTrust(), null);
    assert.equal(refused.p.note, "Body must be a folder under home");
    assert.ok(refused.p.trust, "the question went away");
    assert.match(kind === "drop" ? refused.p.drawDrop() : refused.p.drawPanel(), kind === "drop"
      ? /<div class="fp-err" role="alert">Body must be a folder under home<\/div><\/div><div class="fp-ft">/
      : /<div class="fp-note fp-bad" role="alert">Body must be a folder under home<\/div><\/div><div class="fp-ft">/);
  }
  // on the drop a line over the folders stands over their top edge; under the question it stands in the flow, so it
  // never covers the folder's path (the phone refuses a folder whose settings run commands at this step)
  assert.match(SHEET, /\.fp-c \.fp-trust > \.fp-err\{position:static;/);
  const { p } = await picker({ kind: "drop", choose: async () => "that folder is already open as notes" }, { untrusted: [HOME + "/notes"] });
  await p.go(HOME + "/notes");
  await p.choose();
  assert.equal(await p.acceptTrust(), null);
  assert.equal(p.trust, null);
  assert.equal(p.note, "That folder is already open as notes");
  assert.match(p.drawDrop(), /^<div class="fp-top">/, "the folders' frame is back, with no title");
});

test("a board that does not answer the check says so, and a folder it refuses goes to the page's own step", async () => {
  const seen: string[] = [];
  const down = await picker({ choose: async f => { seen.push(f.path); return null; } }, { trustDown: true });
  assert.equal(await down.p.choose(), null);
  assert.equal(down.p.note, "The board did not answer. Try again in a moment.");
  assert.equal(down.p.trust, null);
  assert.equal(seen.length, 0, "the page's own step ran");
  const bad = await picker({ choose: async f => { seen.push(f.path); return "that folder is outside your home folder"; } }, { trustBad: true });
  assert.equal(await bad.p.choose(), null);
  assert.equal(bad.p.trust, null);
  assert.deepEqual(seen, [HOME]);
  assert.equal(bad.p.note, "That folder is outside your home folder");
});

test("the sheet and the code keep the house rules: no purple, no accent, no dashes, every class the picker's own", () => {
  for (const text of [SHEET, CODE]){
    assert.doesNotMatch(text, /--accent|#432BFF|purple|violet/i);
    assert.doesNotMatch(text, /[–—]/, "no en or em dash");
  }
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const classes = new Set([...rules.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
  for (const c of classes) assert.ok(c.startsWith("fp") || c === "qn-glass", "a class not the picker's own: " + c);
  // the literal start of every class the markup is written with, and every
  // class the script puts on its two layers
  const drawn = new Set([...CODE.matchAll(/class="([\w -]+)/g), ...CODE.matchAll(/className = "([\w -]+)/g)]
    .flatMap(m => m[1].split(/\s+/)).filter(Boolean));
  assert.ok(drawn.size > 40, "the scan found the drawing");
  for (const c of drawn) assert.ok(c === "fp" || c.startsWith("fp-") || c === "qn-glass", "drawn with a class not its own: " + c);
  // the panel's size as a share of the 1440 by 900 board, centred in the window
  assert.match(SHEET, /\.fp-a\{left:0; right:0; top:0; bottom:0; margin:auto;\n\s+width:clamp\(600px, 55vw, calc\(100vw - 32px\)\); height:clamp\(380px, 52vh, calc\(100vh - 82px\)\)\}/);
  assert.equal(Math.round(792 / 1440 * 100), 55); assert.equal(Math.round(468 / 900 * 100), 52);
});

test("the drop stands exactly centred: equal safe-area insets, auto margins, and no capsule placement left", () => {
  const rule = (sel: string) => (SHEET.match(new RegExp("(?:^|\\n)" + sel.replace(/[.]/g, "\\.") + "\\{([^}]*)\\}")) || [, ""])[1];
  const c = rule(".fp-c");
  assert.match(c, /left:0; right:0; margin:auto; width:86%; max-width:504px/);
  assert.match(c, /top:env\(safe-area-inset-top, 0px\); bottom:env\(safe-area-inset-bottom, 0px\)/, "the frame's top and bottom are the same distance in");
  assert.match(c, /height:calc\(\(100% - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\) \* \.75\)/);
  assert.doesNotMatch(c, /margin-top|translateY|top:\s*\d+(px|%)/, "nothing pushes it down");
  assert.doesNotMatch(CODE, /placeDrop|DROP_[A-Z]|opts\.anchor|opts\.span/, "the capsule placement is gone");
});

// the picker size mock's settings, as the person exported them: place mid, w 86, h 75, dy 0. the room is the viewport
// less the safe areas, and the frame stands in it by two insets and auto margins, so it is the same distance from the
// notch as from the home bar
test("the drop is 86 percent of the width and 75 percent of the room's height, in the middle of the room", () => {
  const rule = (sel: string) => (SHEET.match(new RegExp("(?:^|\\n)" + sel.replace(/[.]/g, "\\.") + "\\{([^}]*)\\}")) || [, ""])[1];
  const c = rule(".fp-c");
  const share = Number(/\bwidth:([\d.]+)%/.exec(c)![1]), tall = Number(/\* \.(\d+)\);/.exec(c)![1]);
  assert.equal(share, 86);
  assert.equal(tall, 75);
  // a 390 by 844 phone with a 47px notch and a 34px home bar: the frame's width, its height and the free room above and below
  const W = 390, notch = 47, bar = 34, room = 844 - notch - bar, cap = Number(/max-width:(\d+)px/.exec(c)![1]);
  assert.equal(Math.round(Math.min(W * share / 100, cap)), 335);
  assert.equal(Math.round(room * tall / 100), 572);
  assert.match(c, /top:env\(safe-area-inset-top, 0px\); bottom:env\(safe-area-inset-bottom, 0px\)/, "the same distance in at top and bottom");
  assert.match(c, /left:0; right:0; margin:auto;/, "centred by its insets and auto margins, whatever the page's height");
  assert.doesNotMatch(c, /margin-top|translateY/, "nothing moves it up or down");
});

// at the largest Text size the drop's two options for a chosen folder are wider than its 86 percent frame on a 390 wide
// phone: the foot lets the second go under the first, both to the right, as the picker size mock's foot does, and keeps
// the foot's own height while they fit, so the default size draws it as before
test("the drop's question foot puts its options on two lines when they no longer fit, at the foot's height when they do", () => {
  const rule = (sel: string) => (SHEET.match(new RegExp("(?:^|\\n)" + sel.replace(/[.]/g, "\\.") + "\\{([^}]*)\\}")) || [, ""])[1];
  const ft = rule(".fp-c.fp-ask .fp-ft");
  assert.match(ft, /flex-wrap:wrap; justify-content:flex-end; height:auto; min-height:var\(--fp-footh\); padding:8px 12px/);
  // at the foot's 69px the options, 34.5 tall, stand where they stood with no padding: (69 - 16 - 34.5) / 2 + 8 = (69 - 34.5) / 2
  assert.equal((69 - 16 - 34.5) / 2 + 8, (69 - 34.5) / 2);
  assert.match(rule(".fp-c .fp-ft"), /height:var\(--fp-footh\); display:flex; align-items:center; gap:8px; padding:0 12px/, "the folders' foot is as it was");
});

// today's words, as the sheet had them before the picker followed the Text size: the rule, the size of its words, their
// line height (a ratio or pixels) and the date and count columns' widths
const WORDS_TODAY: [string, string, string][] = [
  [".fp", "14px", "1.4"], [".fp-title", "13px", "1"], [".fp-ib", "13px", "15px"], [".fp-btn", "14px", "1.2"],
  [".fp-fld", "12.5px", "1.35"], [".fp-fr", "14px", "17px"], [".fp-fr .fp-dt", "12.5px", ""], [".fp-fr .fp-dt", "width", "118px"],
  [".fp-fr .fp-ct", "12.5px", ""], [".fp-fr .fp-ct", "width", "64px"], [".fp-sbh", "11px", ""], [".fp-sbi, .fp-mr", "14px", "17px"],
  [".fp-cardt", "13px", ""], [".fp-cardw", "12px", "1.5"], [".fp-ld", "11.5px", ""], [".fp-spin", "11px", "11px"],
  [".fp-empty", "12.5px", ""], [".fp-msg", "14.5px", "1.45"], [".fp-note", "10.5px", "1.35"], [".fp-tpath", "12.5px", "1.45"],
  [".fp-tp", "14px", "1.5"], [".fp-a .fp-loc", "14px", "17px"], [".fp-a .fp-lh", "12px", ""],
  [".fp-a .fp-lh .fp-c-d", "width", "118px"], [".fp-a .fp-lh .fp-c-c", "width", "64px"], [".fp-a .fp-pathbar", "11.5px", ""],
  [".fp-a .fp-ft label", "12px", ""], [".fp-c .fp-sg", "14.5px", "1"], [".fp-c .fp-crumbs", "15px", "1"],
  [".fp-c .fp-pth .fp-fld", "16px", "1"], [".fp-c .fp-row .fp-nm", "16px", "1.3"], [".fp-c .fp-row .fp-dt", "13px", "1"],
  [".fp-c .fp-rn", "16px", "1"], [".fp-c .fp-spin", "15px", "1"], [".fp-c .fp-err", "13px", "1.35"], [".fp-c .fp-open", "16px", "1"],
];
// the sheet's words as the browser would work them out with the Text size at ts: --ts is the number on the root, 1 when
// the page has none. the phone's drop writes --ts again on its frame (.fp-c), so a rule that is the drop's own, or, with
// drop set, any rule that reaches an element inside it, is worked out with that number and not the root's. with drop set
// the Mac panel's own rules (.fp-a) are left out. the wait sign's glyph is the one size the Text size does not move
const DROP_OWN = /^\.fp-c(?![\w-])/, PANEL_OWN = /^\.fp-a(?![\w-])/;
function sheetWords(ts: number, drop = false){
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const named = /\.fp-c\{[^}]*--fp-fs:([^;]+);/.exec(rules)![1];
  const pinned = Number(/\.fp-c\{[^}]*--ts:([\d.]+);/.exec(rules)![1]);
  const len = (v: string, k: number): string => {
    if (v === "var(--fp-fs)") return len(named, k);
    const t = /^calc\(([\d.]+)px \* var\(--ts, 1\)\)$/.exec(v);
    if (t) return round(Number(t[1]) * k) + "px";
    assert.match(v, /^[\d.]+(px)?$/, "a length the test cannot work out: " + v);
    return v;
  };
  const words: [string, string, string][] = [];
  for (const m of rules.matchAll(/([^{}]+)\{([^}]*)\}/g)){
    const sel = m[1].trim().replace(/\s+/g, " ");
    if (drop && PANEL_OWN.test(sel)) continue;
    const k = DROP_OWN.test(sel) || drop ? pinned : ts;
    for (const f of m[2].matchAll(/(?:^|[;{\s])font:\s*([^;]+)/g)){
      if (f[1].trim() === "inherit") continue;
      const r = /^(?:\d{3}\s+)?(calc\([^)]*\)\)?|[\d.]+px|var\(--fp-fs\))(?:\/(calc\([^)]*\)\)?|[\d.]+px|[\d.]+))?\s+var\(--(?:sans|inter|mono)\)$/.exec(f[1].trim());
      assert.ok(r, sel + ": a font the test cannot read: " + f[1]);
      words.push([sel, len(r[1], k), r[2] ? len(r[2], k) : ""]);
    }
    if (/\.fp-(dt|ct|c-d|c-c)$/.test(sel)){
      const w = /(?:^|[;{\s])width:(calc\([^)]*\)\)?|\d+px)/.exec(m[2]);
      if (w) words.push([sel, "width", len(w[1], k)]);
    }
  }
  return words;
}
// today's words grown by k, the wait sign's glyph left alone (it is a mark, no words)
const grown = (words: [string, string, string][], k: (sel: string) => number) => words.map(([sel, size, line]): [string, string, string] => {
  const grow = (v: string) => /px$/.test(v) ? Math.round(parseFloat(v) * k(sel) * 1000) / 1000 + "px" : v;
  return /spin$/.test(sel) ? [sel, size, line] : [sel, grow(size), grow(line)];
});

// the board's Text size (Settings, Appearance) is --ts on the root, 0.85 to 1.3 and 1 by default. every size of the
// picker's words is its pixels times it: at 1 the Mac panel is as it was, and at another size every word, its line and the
// columns that hold dates and counts grow by that much and nothing else does. the phone's drop is the exception, and the
// next test holds it
test("the picker's words follow the Text size: today's at the default, and in step with it at the smallest and the largest, but on the phone's drop", () => {
  const dropK = Number(/\.fp-c\{[^}]*--ts:([\d.]+);/.exec(SHEET.replace(/\/\*[\s\S]*?\*\//g, ""))![1]);
  for (const ts of [0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3]){
    const got = sheetWords(ts);
    const want = grown(WORDS_TODAY, sel => DROP_OWN.test(sel) ? dropK : ts);
    assert.deepEqual(got, want, "at " + ts + " every size of words but the drop's is today's times " + ts);
  }
  // nothing but words and the columns that hold them reads --ts: no height, padding, icon or bar
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const readers = [...rules.matchAll(/(?:^|[;{\s])([a-z-]+):\s*[^;}]*var\(--ts, 1\)/g)].map(m => m[1]);
  assert.equal(readers.length, 34, "the scan found every place the sheet reads the Text size");
  for (const prop of readers) assert.ok(["font", "width", "--fp-fs"].includes(prop), "a Text size read by " + prop);
  for (const m of rules.matchAll(/(?:^|[;{\s])width:([^;}]*var\(--ts, 1\)[^;}]*)/g))
    assert.match(m[1], /^calc\((118|64)px \* var\(--ts, 1\)\)$/, "a width that follows the Text size is a date or count column");
  // the script sets no size of words of its own, and a cut name is measured in the size it is drawn in
  assert.doesNotMatch(CODE, /style\.fontSize|style\.font\b|setProperty\("font/);
  assert.match(CODE, /s\.fontSize/);
});

// the phone's drop holds its words at the size the Text size's second stop gives, whatever the setting is: its frame
// writes --ts again, once, as that stop's scale, and the words in it, which read --ts, take it from there. the one
// frame of the Mac panel and the one of the drop are told apart by the script by the kind the page opens it with
test("the phone's drop holds every word at the Text size's second stop, whatever the Text size is; the Mac panel follows it", () => {
  const rules = SHEET.replace(/\/\*[\s\S]*?\*\//g, "");
  const logic = readFileSync(path.join(root, "card-logic.js"), "utf8");
  const stops: number[] = JSON.parse(/const TEXT_SIZE_STOPS = (\[[^\]]*\]);/.exec(logic)![1]);
  assert.deepEqual(stops.slice(0, 3), [0.85, 0.9, 0.95]);
  // --ts is written once in the sheet, on the drop's frame, as the second stop's scale, and not on the Mac panel's
  const writes = [...rules.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(m => [...(";" + m[2]).matchAll(/[;\s]--ts:\s*([^;}]+)/g)].map(w => [m[1].trim(), Number(w[1])]));
  assert.deepEqual(writes, [[".fp-c", stops[1]]], "the one place the sheet writes --ts");
  assert.doesNotMatch(rules.replace(/\.fp-c\{[^}]*\}/, ""), /--ts:/, "no other rule writes --ts");
  assert.match(CODE, /picker\.kind === "drop" \? "fp-c" : "qn-glass fp-a"/, "the frame's class follows the kind, the phone's drop alone is .fp-c");
  assert.equal((CODE.match(/"fp-c"/g) || []).length, 1, "nothing else puts the drop's class on an element");
  // so at each of the seven stops, every size of words the drop reaches is today's times the second stop's scale
  const dropToday = WORDS_TODAY.filter(([sel]) => !PANEL_OWN.test(sel));
  const held = grown(dropToday, () => stops[1]);
  for (const ts of stops) assert.deepEqual(sheetWords(ts, true), held, "at the Text size " + ts + " the drop's words are today's times " + stops[1]);
  // and the drop's frame, rows, bars and foot keep the sizes they had: the pin reads nowhere but in words
  assert.match(rules, /\.fp-c\{--ts:\.9; --fp-rad:16px; --fp-rowh:48px; --fp-fs:calc\(16px \* var\(--ts, 1\)\); --fp-pad:16px; --fp-toph:56px; --fp-footh:69px;/);
  // the Mac panel (.fp-a) is not the drop's: its words go on following the Text size at the largest
  assert.deepEqual(sheetWords(1.3).filter(([sel]) => PANEL_OWN.test(sel)).map(w => w[1]),
    grown(WORDS_TODAY.filter(([sel]) => PANEL_OWN.test(sel)), () => 1.3).map(w => w[1]));
});

test("the drop draws none of what the mock took out: no title, Cancel, Opens line, places row, dot or bare count", async () => {
  const { p } = await picker({ kind: "drop" });
  await p.go(HOME + "/projects");
  const html = p.drawDrop();
  assert.doesNotMatch(html, /Open a new folder|Cancel|Opens|fp-psug|fp-dot|fp-tag|fp-titlebar|>New folder</);
  assert.doesNotMatch(strip(html), /\b\d+ folders?\b|\bitems?\b/i);
});

test("a slow folder is named in the trail and on Open the moment it is tapped, and nothing changes when it lands", async () => {
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  const s = server();
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    if (url.startsWith("/dirs") && url.includes("projects")) await held;
    return s.ask(url, init);
  };
  const p = new FP.Picker({ kind: "drop" }, { ask, store: store(), now: () => NOW });
  await p.start();
  const going = p.go(HOME + "/projects");
  const trailOf = () => strip(p.drawDrop().slice(p.drawDrop().indexOf("fp-crumbs"), p.drawDrop().indexOf("fp-well")));
  assert.match(trailOf(), /\/ projects/, "the trail names the folder at the tap");
  assert.match(p.drawDrop(), /<span class="fp-gn" data-full="projects">projects<\/span>/, "Open names it too");
  assert.equal(await p.choose(), null, "Open does nothing while the folder is on its way");
  const before = [trailOf(), p.drawDrop().slice(p.drawDrop().indexOf('<div class="fp-ft">'))];
  release(); await going;
  assert.equal(p.heading, null);
  assert.deepEqual([trailOf(), p.drawDrop().slice(p.drawDrop().indexOf('<div class="fp-ft">'))], before, "the trail and Open do not move when the listing lands");
});

test("a folder not yet listed starts its slide at the tap on the drop, and the panel's old list gives way to the wait sign", async () => {
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  const s = server();
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    if (url.startsWith("/dirs") && url.includes("projects")) await held;
    return s.ask(url, init);
  };
  const drop = new FP.Picker({ kind: "drop" }, { ask, store: store(), now: () => NOW });
  await drop.start();
  const before = drop.paneKey();
  const goingDrop = drop.go(HOME + "/projects");
  assert.ok(drop.pending, "the empty pane is already on its way at the tap");
  assert.notEqual(drop.paneKey(), before, "the pane is not the old one");
  assert.equal(drop.pending!.dir, 1);
  const panel = new FP.Picker({ kind: "panel" }, { ask, store: store(), now: () => NOW });
  await panel.start();
  const goingPanel = panel.go(HOME + "/projects");
  assert.match(panel.drawPanel(), /class="fp-fr/, "the old list stands for the first moments");
  assert.match(panel.drawPanel(), /id="fp-goto" class="fp-fld" data-f="path" value="~\/projects"/, "the Go to field names the new path at the tap");
  await new Promise(r => setTimeout(r, 220));
  assert.doesNotMatch(panel.drawPanel(), /class="fp-fr/, "then the old list is gone");
  assert.match(panel.drawPanel(), /<div class="fp-ld"><span class="fp-spin">\|<\/span>Reading folders on This Mac<\/div>/);
  release(); await Promise.all([goingDrop, goingPanel]);
  assert.equal(drop.pending, null); assert.equal(panel.pending, null);
  assert.match(panel.drawPanel(), /garden-planner/);
});

test("a folder listed before, a crumb and Back are on show at the tap, and asked again behind it without anything moving", async () => {
  let slow = false, release!: () => void, held = Promise.resolve();
  const s = server();
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    if (slow && url.startsWith("/dirs")) await held;
    return s.ask(url, init);
  };
  for (const kind of ["drop", "panel"] satisfies FolderPickerOptions["kind"][]){
    slow = false;
    const p = new FP.Picker({ kind }, { ask, store: store(), now: () => NOW });
    await p.start();
    await p.go(HOME + "/projects"); await p.go(HOME + "/projects/website");
    slow = true; held = new Promise<void>(r => { release = r; });
    // a crumb, listed on the way down: on show at once, with its own folders
    const asked = s.asked.length;
    const crumb = p.go(HOME + "/projects");
    assert.equal(p.at!.path, HOME + "/projects", kind + ": the crumb's folder is on show at the tap");
    assert.deepEqual(names(p), ["garden-planner", "website"]);
    assert.equal(p.pending, null, "no waiting pane for a folder in hand");
    assert.equal(await crumb, true);
    // Back, and a folder opened again
    assert.equal(await p.up(), true);
    assert.equal(p.at!.path, HOME);
    const again = p.go(HOME + "/projects/website");
    assert.equal(p.at!.path, HOME + "/projects/website", kind + ": a folder opened before is on show at the tap");
    assert.equal(p.heading, null);
    await again;
    // a changed answer takes the place of the kept one where it stands
    if (!s.tree[HOME + "/projects/website"].includes("extra")) s.tree[HOME + "/projects/website"].push("extra"); s.tree[HOME + "/projects/website/extra"] = [];
    release();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(names(p), ["assets", "extra", "pages"]);
    assert.ok(s.asked.slice(asked).some(u => u.includes("projects%2Fwebsite")), "it was asked again behind the tap");
    slow = false;
  }
});

test("a fresh answer for the folder on show is a new listing object for the same folder, and the panel keeps its scroll for it", async () => {
  const s = server();
  const { p } = await picker({ kind: "panel" });
  await p.go(HOME + "/projects"); await p.go(HOME + "/projects/website"); await p.go(HOME + "/projects");
  const kept = p.at!;
  await p.go(HOME + "/projects/website");
  s.tree[HOME + "/projects"].push("extra"); s.tree[HOME + "/projects/extra"] = [];
  // the same folder: another object, the same machine and path
  const again = JSON.parse(JSON.stringify(kept)) as PickerListing;
  assert.notEqual(again, kept);
  assert.equal(again.path, kept.path); assert.equal(again.machine, kept.machine);
  // the page keeps the list's scroll whenever the folder is the same one, whatever object holds it
  assert.match(CODE, /sameFolder\(L\.shownAt, p\.at\) && L\.shownView === p\.view \? list\.scrollTop : 0/);
  assert.match(CODE, /a\.path === b\.path && a\.machine === b\.machine/);
});
