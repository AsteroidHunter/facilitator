// The Bin's rows carry two icons, hidden until the pointer is on the row, that fade
// in together at the row's right end: Restore, and to its right a can that deletes
// the card for good. Browser-free: the page's CSS is read as text and the
// row-drawing code is run with stand-ins.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const rule: (sel: string) => string = sel => {
  const at = html.indexOf(sel + "{");
  assert.ok(at > 0, sel + " is not styled");
  return html.slice(at, html.indexOf("}", at));
};

test("the two icons fade in together over .2s on the row, in the list's grey", () => {
  const group = rule(".sp-mac .binrow .binacts");
  assert.match(group, /opacity:0/);
  assert.match(group, /transition:opacity \.2s/);
  assert.match(html, /\.sp-mac \.binrow:hover \.binacts[^{]*\.sp-mac \.binrow:focus-within \.binacts\{opacity:1\}/);
  const button = rule(".sp-mac .binrow .binacts button");
  assert.match(button, /color:var\(--sub\)/);
  assert.match(button, /width:30px; height:30px/);
  assert.doesNotMatch(button, /opacity/, "the fade is on the group alone, so both icons fade as one");
  const bin = html.split("\n").filter(line => /\.binrow|\.binacts/.test(line)).join("\n");
  assert.doesNotMatch(bin, /accent|#432BFF/i);
  assert.doesNotMatch(html, /binrow \.sp-btn/, "no white button is left");
});

test("both icons are drawn 17px with stroke 1.8, the restore arrow's weight", () => {
  assert.match(rule(".sp-mac .binrow .binacts svg"), /width:17px; height:17px; stroke-width:1\.8/);
  assert.match(rule(".sp-mac .binrow .binacts button:hover"), /background:color-mix\(in srgb, #000 var\(--press\)/);
  assert.match(rule(".sp-mac .binrow .binacts button:disabled"), /opacity:\.4/);
});

function drawRows() {
  const start = html.indexOf("  const binList");
  const end = html.indexOf("  const readBin", start);
  assert.ok(start > 0 && end > start);
  const el = (tag: string, cls?: string, text?: string): BinRestoreIconElement => ({ tag, cls, text, children: [], dataset: {}, attrs: {}, handlers: {},
    append(...k) { this.children.push(...k); }, appendChild(k) { this.children.push(k); },
    setAttribute(n, v) { this.attrs[n] = v; }, addEventListener(t, f) { this.handlers[t] = f; } });
  const list = el("div", "list");
  list.textContent = "";
  const fetched: [string, string | undefined][] = [];
  const ctx: any = { h: el, lastState: null, labelOf: (s: unknown, o: string) => o, Date, poll() {}, readBin() {},
    BIN_ICON: "<svg data-can></svg>", BIN_CAN_REST_MS: 400,
    document: { getElementById: () => list },
    fetch: (url: string, opt: RequestInit) => { fetched.push([url, opt && opt.method]); return Promise.resolve({}); } };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + "\nthis.showBin = showBin;", ctx);
  ctx.showBin([{ id: "m7", title: "A card", project: "x", ts: Date.now() / 1000 }]);
  return { list, fetched, ctx };
}

test("a row's second child is the group of Restore, then the can", () => {
  const { list } = drawRows();
  const row = list.children[0];
  assert.equal(row.children.length, 2, "the words, then one group at the right end");
  const group = row.children[1];
  assert.equal(group.cls, "binacts");
  assert.deepEqual(group.children.map(b => b.cls), ["binrestore", "bindelete"]);
});

test("a row has an icon button labelled Restore and no text button", () => {
  const { list } = drawRows();
  const btn = list.children[0].children[1].children[0];
  assert.equal(btn.cls, "binrestore");
  assert.equal(btn.title, undefined, "no browser tooltip");
  assert.equal(btn.dataset.tip, "Restore");
  assert.equal(btn.attrs["aria-label"], "Restore");
  assert.match(btn.innerHTML!, /<svg/);
  assert.equal(btn.text, undefined);
});

test("the can is labelled Delete for good, tipped Delete For Good, and is the ticket list's can", () => {
  const { list } = drawRows();
  const can = list.children[0].children[1].children[1];
  assert.equal(can.cls, "bindelete");
  assert.equal(can.title, undefined, "no browser tooltip");
  assert.equal(can.dataset.tip, "Delete For Good");
  assert.equal(can.attrs["aria-label"], "Delete for good");
  assert.equal(can.innerHTML, "<svg data-can></svg>", "BIN_ICON, drawn once for both lists");
  assert.equal(can.text, undefined);
});

const buttons = (list: BinRestoreIconElement) => list.children[0].children[1].children;

test("a click on the icon restores that card", async () => {
  const { list, fetched } = drawRows();
  await buttons(list)[0].handlers.click();
  assert.deepEqual(fetched, [["/bin/restore?box=m7", "POST"]]);
});

test("a click on the can deletes that card for good, once", async () => {
  const { list, fetched } = drawRows();
  await buttons(list)[1].handlers.click();
  assert.deepEqual(fetched, [["/bin/delete?box=m7", "POST"]]);
});

test("a click disables both icons, and a second click within the rest posts nothing", async () => {
  for (const [first, second] of [[1, 1], [1, 0], [0, 1], [0, 0]]) {
    const { list, fetched } = drawRows();
    const [restore, can] = buttons(list);
    await buttons(list)[first].handlers.click();
    assert.equal(restore.disabled, true);
    assert.equal(can.disabled, true);
    await buttons(list)[second].handlers.click();
    assert.equal(fetched.length, 1, "the rows are moving up: a double click acts on one card");
  }
});

test("a click after the rest has passed posts again", async () => {
  const { list, fetched, ctx } = drawRows();
  await buttons(list)[1].handlers.click();
  const later = Date.now() + 401;
  ctx.Date = { now: () => later };
  await buttons(list)[1].handlers.click();
  assert.deepEqual(fetched.map(f => f[0]), ["/bin/delete?box=m7", "/bin/delete?box=m7"]);
});
