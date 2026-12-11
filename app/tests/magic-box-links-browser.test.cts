// A card's title in a magic box, in a real browser (the board's own pages, a copy of the board
// on a spare port, the test Chrome already running, a background tab of its own):
// - a page that names cards gets each title drawn as a link in the board's link colour, a title no
//   card has yet drawn fainter, the titles in code left as typed, and the title a page's own script
//   writes drawn too;
// - a click on a link, and Enter on a focused one, opens that card (its project too) and the box goes
//   back with its own card; the card's page comes back as it was;
// - a click with a key held and a title no card has yet open nothing;
// - a page that asks to open by itself (a timer), or asks for a title it never named, opens nothing;
// - a markdown box draws its titles as a reply's, and a click on one opens the card;
// - the phone's page does the same in its drawer, with a tap.
// Set LINKS_STILLS to a folder to keep a small still of each.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const F: import("./box-typing-fixture.cts").Api = require("./box-typing-fixture.cts");
const { settle, until } = F;

const SEED = { title: "box links fixture", items: [
  { id: "a1", bucket: "now", title: "Alpha card", project: "facilitator" },
  { id: "b1", bucket: "now", title: "Beta card", project: "facilitator" },
  { id: "t1", bucket: "now", title: "Timer card", project: "facilitator" },
  { id: "m1", bucket: "now", title: "Markdown card", project: "facilitator" },
  { id: "n1", bucket: "now", title: "Nudge card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Gamma card", project: "pastureland", context: "Invented lane" },
] };
// the page on Alpha: three titles in its words, one waiting, one in code, one its script writes
const PAGE = `<!doctype html><meta charset=utf-8><body style="font:16px sans-serif;padding:16px">
<p id=words>Read [[Beta card]], then [[Gamma card|the other one]] and new:: [[Delta card]] later.</p>
<pre><code id=code>[[Beta card]]</code></pre><ul id=list></ul>
<p>Plain words that stay.</p>
<script>document.getElementById("list").innerHTML = ["[[Beta card]]"].map(t => "<li>" + t + "</li>").join("");</script>`;
// a page that asks by itself: for the title it names once at the start (before any click of the
// person's), and every 300 ms for two it never named
const TIMER = `<!doctype html><meta charset=utf-8><p id=out>none</p><button id=ok>Press</button><p>[[Beta card]]</p><script>
  const heard = [];
  addEventListener("message", e => { if (e.data && e.data.error) heard.push(e.data.error.code); document.getElementById("out").textContent = heard.join(","); });
  let n = 0;
  const ask = t => parent.postMessage({ jsonrpc: "2.0", id: "timer" + (++n) + "abcdefgh", method: "page/open", params: { title: t } }, "*");
  setTimeout(() => ask("Beta card"), 700);
  setInterval(() => { for (const t of ["Gamma card", "not a card"]) ask(t); }, 300);
</script>`;
// a timer page that asks every 250 ms for a title it names, which is the one a click in the page may open
const NUDGE = `<!doctype html><meta charset=utf-8><button id=ok>Press</button><p>[[Beta card]]</p><script>
  let n = 0;
  setInterval(() => parent.postMessage({ jsonrpc: "2.0", id: "nudge" + (++n) + "abcdefgh", method: "page/open", params: { title: "Beta card" } }, "*"), 250);
</script>`;
const MARKDOWN = "Read [[Beta card]], [[Gamma card|the other one]] and new:: [[Delta card]].\n\n`[[Beta card]]` stays as typed.";

let fx: BoxTypingFixture, mac: import("puppeteer-core").Page, phone: import("puppeteer-core").Page;
const problems: string[] = [];
const frames = process.env.LINKS_STILLS || "";

async function still(page: import("puppeteer-core").Page, name: string) {
  if (!frames) return;
  fs.mkdirSync(frames, { recursive: true });
  await page.screenshot({ path: path.join(frames, name + ".png"), type: "png" });
}
// the page the box shows, in its holder (MagicBox.holderDoc), never the hidden copy
async function shown(page: import("puppeteer-core").Page, marker: string) {
  for (let i = 0; i < 100; i++) {
    for (const el of await page.$$("iframe.mbframe")) {
      const holder = await el.contentFrame();
      for (const frame of holder ? [holder, ...holder.childFrames()] : []) {
        if (await frame.$(marker).catch(() => null) && await el.isVisible().catch(() => false)) return frame;
      }
    }
    await settle(100);
  }
  const info = await page.evaluate(() => JSON.stringify({ id: MB.id, on: document.getElementById("magicbox")!.classList.contains("on"), cls: document.getElementById("magicbox")!.className, frames: [...document.querySelectorAll("iframe.mbframe")].map(f => [f.getAttribute("style"), f.className, (f as HTMLElement).hidden]) }));
  throw new Error("the box shows no page with " + marker + " " + info);
}
const agent = async (route: string, body: string) => fx.api(route, body);

before(async () => {
  fx = await F.start({ seed: SEED, quiet: true });
  assert.equal((await agent("/magic?box=a1&kind=html&agent=tester", PAGE)).status, 200);
  assert.equal((await agent("/magic?box=t1&kind=html&agent=tester", TIMER)).status, 200);
  assert.equal((await agent("/magic?box=n1&kind=html&agent=tester", NUDGE)).status, 200);
  assert.equal((await agent("/magic?box=m1&kind=markdown&agent=tester", MARKDOWN)).status, 200);
  ({ page: mac } = await fx.open("/", { width: 1512, height: 982 }));
  await until(mac, () => typeof els !== "undefined" && !!els.a1 && !!els.b1, "the cards", 20000);
});
after(async () => { if (fx) await fx.stop(); });

async function pick(page: import("puppeteer-core").Page, id: string) {
  await page.evaluate(card => { const b = lastState!.boxes.find(x => x.id === card)!; if (activeProject !== b.project) setTab(b.project); select(card); }, id);
  await until(page, card => selectedId === card && MB.id === card, "card " + id + " picked", 15000, id);
}

test("a page's titles are drawn as links in the board's colour, a waiting one fainter, code as typed", async () => {
  await pick(mac, "a1");
  const frame = await shown(mac, "#words");
  await frame.waitForSelector("[data-box-card]", { timeout: 10000 });
  await settle(1500);
  const read = await frame.evaluate(() => ({
    links: [...document.querySelectorAll("[data-box-card]")].map(e => [e.getAttribute("data-box-card"), e.textContent, e.getAttribute("title"), e.getAttribute("role"), getComputedStyle(e).color]),
    wait: [...document.querySelectorAll("[data-box-wait]")].map(e => [e.textContent, getComputedStyle(e).color]),
    words: document.getElementById("words")!.textContent,
    code: document.getElementById("code")!.textContent,
    codeLinks: document.querySelectorAll("#code [data-box-card]").length,
    list: document.getElementById("list")!.textContent,
  }));
  assert.deepEqual(read.links.map(l => l.slice(0, 4)), [
    ["Beta card", "Beta card", null, "link"], ["Gamma card", "the other one", "Gamma card", "link"], ["Beta card", "Beta card", null, "link"]]);
  assert.ok(read.links.every(l => l[4] === "rgb(85, 53, 204)"), "the board's link colour: " + JSON.stringify(read.links.map(l => l[4])));
  assert.deepEqual(read.wait.map(w => w[0]), ["Delta card"]);
  assert.notEqual(read.wait[0][1], "rgb(85, 53, 204)");
  assert.match(read.wait[0][1], /^(?:rgba\(85, 53, 204, 0\.55\)|color\(srgb 0\.333\d* 0\.207\d* 0\.8 \/ 0\.55\))$/, "the faint title at 55 percent, as the board's faint links: " + read.wait[0][1]);
  assert.equal(read.words, "Read Beta card, then the other one and Delta card later.", "new:: is dropped");
  assert.equal(read.code, "[[Beta card]]");
  assert.equal(read.codeLinks, 0);
  assert.equal(read.list, "Beta card", "the title its own script wrote is a link too");
  assert.equal(await frame.evaluate(() => document.documentElement.outerHTML.includes("a1\"") || /"(?:b1|1\.1)"/.test(document.documentElement.outerHTML)), false, "no card id in the page");
  await still(mac, "mac-links");
});

test("a click on a title opens its card, the box goes, and the card's page comes back as it was", async () => {
  await pick(mac, "a1");
  const frame = await shown(mac, "#words");
  await frame.waitForSelector("[data-box-card]");
  await frame.evaluate(() => { (window as unknown as { still: boolean }).still = true; });
  await frame.click("#words [data-box-card]");
  await until(mac, () => selectedId === "b1", "Beta opened", 10000);
  assert.equal(await mac.evaluate(() => document.getElementById("magicbox")!.classList.contains("on")), false, "the box went back with its card");
  await still(mac, "mac-opened-beta");
  await mac.evaluate(() => cardTrailBack());
  await until(mac, () => selectedId === "a1" && MB.id === "a1", "Alpha back", 10000);
  const again = await shown(mac, "#words");
  assert.equal(await again.evaluate(() => (window as unknown as { still?: boolean }).still), true, "the page was not loaded again");
});

test("a click on the short words opens the card in the other project", async () => {
  await pick(mac, "a1");
  const frame = await shown(mac, "#words");
  await frame.waitForSelector("[data-box-card]");
  await settle(700);   // the board takes no second open inside half a second
  await frame.click("#words [data-box-card=\"Gamma card\"]");
  await settle(1500);
  const where = await mac.evaluate(() => JSON.stringify({ selectedId, activeProject, valid: [...validActiveProjectIds], boxes: lastState!.boxes.map(b => [b.id, b.project]), projects: (lastState!.projects || []).map(p => p.id) }));
  assert.ok(where.includes('"selectedId":"1.1"') && where.includes('"activeProject":"pastureland"'), "Gamma opened: " + where);
});

test("Enter on a focused title opens the card, a click with a key held and a waiting title do not", async () => {
  await pick(mac, "a1");
  const frame = await shown(mac, "#words");
  await frame.waitForSelector("[data-box-card]");
  await frame.click("#words");
  await frame.focus("#words [data-box-card]");
  await mac.keyboard.down("Shift");
  await frame.click("#words [data-box-card]");
  await mac.keyboard.up("Shift");
  await settle(400);
  assert.equal(await mac.evaluate(() => selectedId), "a1", "a click with Shift held opens nothing");
  await frame.click("#words [data-box-wait]");
  await settle(700);
  assert.equal(await mac.evaluate(() => selectedId), "a1", "a waiting title opens nothing");
  await frame.focus("#words [data-box-card]");
  await mac.keyboard.press("Enter");
  await until(mac, () => selectedId === "b1", "Beta opened by Enter", 10000);
});

test("a page that asks by itself, or for a title it never named, opens nothing", async () => {
  // the person's last click or key counts for a few seconds and for the document it was made in: a
  // fresh load has none, so the page's own asking is all there is
  await fx.reload(mac);
  await pick(mac, "t1");
  const frame = await shown(mac, "#out");
  await settle(2500);
  assert.equal(await mac.evaluate(() => selectedId), "t1");
  const said = await frame.$eval("#out", e => e.textContent);
  assert.ok(/-32001/.test(said!) || said === "none", "the board refused or heard nothing: " + said);
  // a real click in the page gives the activation; the titles it never named are still refused
  await frame.click("#ok");
  await settle(1500);
  const after = await frame.$eval("#out", e => e.textContent!.split(","));
  const codes = [...new Set(after)].sort();
  assert.ok(codes.includes("-32602"), "a title it never named is refused: " + codes.join(","));
  assert.ok(!after.includes("opened"), "and none opened");
  assert.equal(await mac.evaluate(() => selectedId), "t1", "no card opened");
});

test("a timer page's ask after a click on the box's own expand button opens nothing, and one right after a click in the page opens the card", async () => {
  // the harness's own evaluate counts as a click for every frame it reaches (its evaluate is run as a
  // gesture), so what is read here is read with no gesture, and the activation of the steps before is let lapse
  const cdp = await mac.target().createCDPSession();
  const selected = async () => (await cdp.send("Runtime.evaluate", { expression: "selectedId", returnByValue: true, userGesture: false })).result.value;
  await fx.reload(mac);
  await pick(mac, "n1");
  const frame = await shown(mac, "#ok");
  await settle(6000);
  assert.equal(await selected(), "n1", "idle, the timer opens nothing");
  // a real click on the green button: the board's window has it, the page's holder does not
  await mac.click("#magicbox .mbgrow");
  await settle(2000);
  assert.equal(await selected(), "n1", "the timer's ask after a click on the expand button opens nothing");
  await still(mac, "mac-timer-after-expand");
  await mac.click("#magicbox .mbgrow");
  await settle(2000);
  assert.equal(await selected(), "n1", "nor after putting it back");
  // a real click in the page gives its frame the activation: the next ask opens Beta
  await frame.click("#ok");
  await until(mac, () => selectedId === "b1", "Beta opened after a click in the page", 10000);
});

test("a markdown box draws its titles as a reply's, and a click on one opens the card", async () => {
  await pick(mac, "m1");
  await until(mac, () => document.querySelectorAll("#magicbox .cardlink").length === 2, "its links", 15000);
  const read = await mac.evaluate(() => ({
    links: [...document.querySelectorAll("#magicbox .cardlink")].map(e => [(e as HTMLElement).dataset.card, e.textContent]),
    wait: [...document.querySelectorAll("#magicbox .cardwait")].map(e => e.textContent),
    text: document.querySelector("#magicbox .cardmd")!.textContent,
  }));
  assert.deepEqual(read.links, [["b1", "Beta card"], ["1.1", "the other one"]]);
  assert.deepEqual(read.wait, ["Delta card"]);
  assert.match(read.text!, /`?\[\[Beta card\]\]`? stays as typed|\[\[Beta card\]\] stays as typed/);
  await still(mac, "mac-markdown");
  await mac.click("#magicbox .cardlink");
  await until(mac, () => selectedId === "b1", "Beta opened from the markdown box", 10000);
});

test("the phone's page draws the same titles in its drawer, and a tap on one opens the card", async () => {
  ({ page: phone } = await fx.open("/m?box=a1", { ...F.PHONE, width: 375, height: 812 }, { fakeViewport: true }));
  await until(phone, () => typeof PB !== "undefined" && !!PB.drawn && PB.id === "a1", "the phone's box on Alpha", 20000);
  // the drawer out, as the person brings it
  await phone.evaluate("if (!(tickets.classList.contains('boxface') && drawerOpen())) drawerKey(null, true)");
  const frame = await shown(phone, "#words");
  await frame.waitForSelector("[data-box-card]", { timeout: 10000 });
  await settle(1200);
  await still(phone, "phone-links");
  const el = await frame.waitForSelector("#words [data-box-card]", { visible: true });
  await el!.tap();
  await until(phone, () => selectedId === "b1", "Beta opened on the phone", 10000);
  await still(phone, "phone-opened-beta");
  await fx.close(phone);
  assert.deepEqual(problems, []);
});
