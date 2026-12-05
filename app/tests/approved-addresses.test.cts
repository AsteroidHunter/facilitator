// The Approved addresses row in Settings, Experimental, on the Mac's settings page and the phone's: the
// https addresses the magic box's website kind may show though they are on a tailnet or a home
// network (the approvedaddresses setting; server.py keeps and checks it, test_approved_addresses.py).
// approvedOrigin, approvedList and approvedAddressesField are card-logic.js's own, run in a vm over
// small fake elements. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { isSetting }: BoardSettingsModule = require("../board-settings.js");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const settle = async () => { for (let n = 0; n < 10; n++) await new Promise(resolve => setImmediate(resolve)); };

type Fake = { tag: string; children: Fake[]; className: string; textContent: string; hidden: boolean; value: string;
              attrs: Record<string, string>; events: Record<string, (e?: unknown) => void>;
              addEventListener(type: string, fn: (e?: unknown) => void): void; setAttribute(k: string, v: string): void;
              appendChild(c: Fake): void; append(...c: Fake[]): void; type?: string };
function fake(tag = "div"): Fake {
  let text = "";
  const el: Fake = {
    tag, children: [], className: "", hidden: false, value: "", attrs: {}, events: {},
    addEventListener(type: string, fn: (e?: unknown) => void) { this.events[type] = fn; },
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    appendChild(c: Fake) { this.children.push(c); },
    append(...c: Fake[]) { this.children.push(...c); },
    get textContent() { return text; },
    set textContent(v: string) { text = v; if (v === "") this.children = []; },
  };
  return el;
}

function load() {
  const sandbox: Record<string, unknown> = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval, URL,
    document: { createElement: (tag: string) => fake(tag), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: unknown) => String(text || "") },
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: { boxes: [] }, selectedId: null, activeProject: "lane", lastSel: {},
    select() {}, deselect() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  return sandbox;
}

test("an address is kept as the origin it names, and only https is taken", () => {
  const { approvedOrigin } = load() as { approvedOrigin: (text: string) => string | null };
  assert.equal(approvedOrigin("https://bob.tail1234.ts.net"), "https://bob.tail1234.ts.net");
  assert.equal(approvedOrigin("  https://Bob.Tail1234.ts.net/chat?x=1#top "), "https://bob.tail1234.ts.net");
  assert.equal(approvedOrigin("https://bob.tail1234.ts.net:443/"), "https://bob.tail1234.ts.net");
  assert.equal(approvedOrigin("bob.tail1234.ts.net:8443"), "https://bob.tail1234.ts.net:8443");
  assert.equal(approvedOrigin("https://100.101.102.103:9443"), "https://100.101.102.103:9443");
  for (const bad of ["", "   ", "http://bob.ts.net", "ftp://bob.ts.net", "https://u:p@bob.ts.net", "https://", "https://bob ts.net",
                     "javascript:alert(1)", "https://bob.ts.net\\x", "https://" + "a".repeat(300)]) {
    assert.equal(approvedOrigin(bad), null, bad);
  }
});

test("the list read from the board keeps good origins once and drops the rest", () => {
  const { approvedList } = load() as { approvedList: (v: string | null | undefined) => string[] };
  assert.deepEqual(plain(approvedList(null)), []);
  assert.deepEqual(plain(approvedList("not json")), []);
  assert.deepEqual(plain(approvedList('{"a":1}')), []);
  assert.deepEqual(plain(approvedList('["https://a.ts.net","https://a.ts.net/","http://b.ts.net",7]')), ["https://a.ts.net"]);
});

function row(save: (list: string[]) => boolean | Promise<boolean>) {
  const sandbox = load();
  const els = { list: fake("ul"), input: fake("input"), add: fake("button"), note: fake("small") };
  const api = (sandbox.approvedAddressesField as (e: unknown, o: unknown) => { show(v: string | null): void })(els, { save });
  const names = () => els.list.children.map(li => li.children[0].textContent);
  const type = (text: string) => { els.input.value = text; els.input.events.input(); };
  const press = () => els.add.events.click();
  return { els, api, names, type, press };
}

test("Add puts an address in the list and saves the whole list; Remove takes one out", async () => {
  const saved: string[][] = [];
  const page = row(list => { saved.push(list); return true; });
  assert.equal(page.els.list.hidden, true);
  page.type("https://bob.tail1234.ts.net/chat");
  page.press();
  await settle();
  assert.deepEqual(plain(page.names()), ["https://bob.tail1234.ts.net"]);
  assert.equal(page.els.input.value, "");
  assert.equal(page.els.list.hidden, false);
  page.type("100.101.102.103:8443");
  page.els.input.events.keydown({ key: "Enter", preventDefault() {}, stopPropagation() {}, isComposing: false, keyCode: 13 });
  await settle();
  assert.deepEqual(plain(saved.at(-1)), ["https://bob.tail1234.ts.net", "https://100.101.102.103:8443"]);
  const remove = page.els.list.children[0].children[1];
  assert.equal(remove.textContent, "Remove");
  assert.equal(remove.attrs["aria-label"], "Remove https://bob.tail1234.ts.net");
  remove.events.click();
  await settle();
  assert.deepEqual(plain(saved.at(-1)), ["https://100.101.102.103:8443"]);
  page.els.list.children[0].children[1].events.click();
  await settle();
  assert.deepEqual(plain(saved.at(-1)), []);
  assert.equal(page.els.list.hidden, true);
});

test("an address that is not https, or is already there, is not added and says why", async () => {
  const saved: string[][] = [];
  const page = row(list => { saved.push(list); return true; });
  page.type("http://bob.ts.net");
  page.press();
  assert.equal(page.els.note.textContent, "Only https addresses can be approved, such as https://bob.tail1234.ts.net.");
  assert.deepEqual(saved, []);
  assert.equal(page.els.input.value, "http://bob.ts.net");
  page.type("https://a.ts.net");
  page.press();
  await settle();
  page.type("https://a.ts.net/other");
  page.press();
  assert.equal(page.els.note.textContent, "That address is already approved.");
  assert.equal(saved.length, 1);
  page.type("");
  page.press();
  assert.equal(saved.length, 1);
});

test("a list the board did not take goes back with a word, and show draws what the board keeps", async () => {
  const page = row(() => Promise.reject(new Error("refused")));
  page.api.show('["https://a.ts.net"]');
  assert.deepEqual(plain(page.names()), ["https://a.ts.net"]);
  page.type("https://b.ts.net");
  page.press();
  await settle();
  assert.deepEqual(plain(page.names()), ["https://a.ts.net"]);
  assert.equal(page.els.note.textContent, "Could not save. Try again.");
  page.api.show(null);
  assert.deepEqual(plain(page.names()), []);
});

test("the row leads its own Experimental section, above Bin on the Mac and after Improvements on the phone", () => {
  assert.equal(isSetting("approvedaddresses"), true);
  const sections = (page: string) => [...page.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)]
    .map((m, i, all) => ({ id: m[1], label: m[2], html: page.slice(m.index, i + 1 < all.length ? all[i + 1].index : undefined) }));
  for (const [name, page, after, before] of [["Mac", MAC, "improvements", "bin"], ["phone", PHONE, "improvements", "diagnostics"]] as const) {
    const found = sections(page.slice(page.indexOf('<div id="setsrc"'), page.indexOf(name === "Mac" ? '<div id="appframe"' : '<div id="setfoot">')));
    const at = found.findIndex(s => s.id === "experimental");
    assert.ok(at > 0, name + " has no Experimental section");
    assert.equal(found[at].label, "Experimental", name);
    assert.deepEqual([found[at - 1].id, found[at + 1].id], [after, before], name);
    const experimental = found[at].html;
    // its rows: this one, then "Credit Facilitator on commits" (coauthor-switch.test.cts)
    const rows = [...experimental.matchAll(/<div class="setrow[^"]*"/g)];
    assert.equal(rows.length, 2, name + ": Experimental holds more than its two rows");
    assert.match(rows[0][0], /setapproved/, name + ": Approved addresses is not the first row");
    assert.match(experimental, /<span>Approved addresses<\/span>/, name);
    assert.match(experimental, /<small class="sethelp">Private https sites the box may show, like ones on your tailnet\.<\/small>/, name);
    assert.match(experimental, /placeholder="https:\/\/bob\.ts\.net"/, name);
    assert.match(experimental, /<button type="button" id="setapprovedadd" class="sp-btn">Add<\/button>/, name);
    for (const id of ["setapprovedlist", "setapprovedin", "setapprovedadd", "setapprovednote"]) {
      assert.match(experimental, new RegExp(`id="${id}"`), name);
      assert.equal(page.split(`id="${id}"`).length, 2, name + ": " + id + " is on the page more than once");
    }
    assert.doesNotMatch(found.find(s => s.id === "general")!.html, /setapproved|Approved addresses/, name + ": General still has the row");
    assert.doesNotMatch(experimental, /#432BFF|—/, name);
  }
  // the section's mark beside its name, in the Mac's list and the phone's drawer: a flask, drawn like the others
  assert.match(LOGIC, /const SETTINGS_ICONS[^]*?\n  experimental: '<path d="M8\.5 3h7"\/>/);
  // the phone reads the list again when Experimental is opened, as its other sections read theirs
  assert.match(PHONE, /\.sp-item\[data-section="experimental"\]'\)\?\.addEventListener\("click", read\);\n  read\(\);\n\}/);
  // the phone's field takes 16px, or iOS zooms the whole page in when it is tapped and leaves it zoomed
  assert.match(PHONE, /#setapprovedin\{font-size:16px\}/);
  const server = readFileSync(path.join(ROOT, "server.py"), "utf8");
  assert.match(server, /\|approvedaddresses\|/);
  assert.match(server, /if q\.agent:\n\s+return 403, \{"error": "only the person approves an address/);
});
