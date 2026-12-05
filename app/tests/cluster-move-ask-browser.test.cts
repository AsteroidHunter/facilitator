// The question before a card is moved with the cards under it, and the move itself, in a real browser on the
// Mac board at 1512 by 982 and on the phone at 390 by 844 (mobile, touch). A top card with two nested cards:
//
//   mac     the cross opens the box in the middle with the words; Escape moves nothing. Control+Shift+]
//           opens it for Docked; ten repeated key presses of the chord leave one box; Enter moves the
//           cluster, and Docked lists it nested, top card first. The sun brings it back nested to Doing
//           with no box. The moon, then a click on the dim area, moves nothing. Done, then Yes: Done
//           lists the cluster nested. A card moved on its own stays put when its top card goes
//   phone   a tap on the cross opens the box, centred and whole; a tap on Yes moves the cluster and the
//           list's Done shows it nested. A tap on the moon of a lone card shows no box
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already running (CHROME_CDP_URL,
// http://127.0.0.1:9223 for the shared test Chrome), every tab made in the background and silenced, its own
// copy of the board with the startup sound and PostHog off. Nothing here launches, activates or brings a
// browser forward. CLUSTER_MOVE_PORT puts the copy board on that port and the next one.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const MAC = { width: 1512, height: 982 };
let ids: Record<string, string> = {};

before(async () => {
  if (process.env.CLUSTER_MOVE_PORT) {
    const port = Number(process.env.CLUSTER_MOVE_PORT);
    require("./fixture-auth.cts").freePortPair = async () => port;
  }
  await fixture.start();
  const made = async (title: string, about = "") => {
    const id = (await fixture.api("/create?project=facilitator", title)).body.id as string;
    const text = (about ? `asks for:: [[${about}]]\n` : "") + (about ? "Which one?" : "A reply to show.");
    const r = await fixture.api(`/reply?box=${id}&agent=opus`, text);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return id;
  };
  ids.top = await made("Cluster top");
  ids.one = await made("Cluster question one", "Cluster top");
  ids.two = await made("Cluster question two", "Cluster top");
  ids.lone = await made("Cluster lone card");
});
after(async () => { await fixture.stop(); });

type Tab = Awaited<ReturnType<typeof fixture.open>>;
// where the cluster's three cards are (the lone card is read by whereIs)
async function sections() {
  const state = await (await fetch(fixture.origin() + "/state")).json();
  const out: Record<string, string[]> = { doing: [], docked: [], deferred: [], done: [] };
  for (const b of state.boxes) {
    if (b.project !== "facilitator" || !ALL().includes(b.id)) continue;
    out[b.done ? "done" : b.parked ? "deferred" : b.docked ? "docked" : "doing"].push(b.id);
  }
  for (const list of Object.values(out)) list.sort();
  return out;
}
async function whereIs(id: string) {
  const b = (await (await fetch(fixture.origin() + "/state")).json()).boxes.find((x: { id: string }) => x.id === id);
  return b.done ? "done" : b.parked ? "deferred" : b.docked ? "docked" : "doing";
}
const ALL = () => [ids.top, ids.one, ids.two].sort();
const popup = (tab: Tab) => tab.page.evaluate(() => {
  const veils = [...document.querySelectorAll(".cm-veil")];
  const open = veils.filter(v => v.classList.contains("open")) as HTMLElement[];
  const box = open[0]?.querySelector(".up-box")?.getBoundingClientRect();
  return { veils: veils.length, open: open.length, title: open[0]?.querySelector(".up-title")?.textContent || "",
    question: open[0]?.querySelector(".pa-question")?.textContent || "",
    buttons: open[0] ? [...open[0].querySelectorAll("button")].map(b => b.textContent) : [],
    box: box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null,
    view: { width: innerWidth, height: innerHeight }, scrollWidth: document.documentElement.scrollWidth };
});
async function pick(tab: Tab, id: string) {
  await tab.page.evaluate(card => select(card), id);
  await fixture.until(tab.page, card => !!document.querySelector(`#box-${card}.sel`), "the card to be the picked one", 10000, id);
  await fixture.settle(400);
}
async function view(tab: Tab, name: string) {
  // the tab of a section, turning the header's pair over first when it is not showing
  await tab.page.evaluate(section => {
    const tabEl = document.getElementById("tv-" + section) as HTMLElement;
    if (tabEl.hasAttribute("inert") || tabEl.getAttribute("aria-hidden") === "true") {
      const a = document.getElementById("tik-page") as HTMLElement, back = document.getElementById("tik-page-back") as HTMLElement;
      (a.getAttribute("aria-disabled") === "true" ? back : a).click();
    }
  }, name);
  await fixture.settle(500);
  await tab.page.evaluate(section => (document.getElementById("tv-" + section) as HTMLElement).click(), name);
  await fixture.settle(600);
}
const listed = (tab: Tab, name: string) => tab.page.evaluate(section => {
  const pane = document.querySelector(`.tikpane[data-view="${section}"]`)!;
  // a row and the wrapper it stands in carry the card's id both: one entry per card, in the list's order
  const seen = new Map<string, boolean>();
  for (const row of pane.querySelectorAll("[data-id]")) seen.set(row.getAttribute("data-id")!, !!row.closest(".qkid") || seen.get(row.getAttribute("data-id")!) === true);
  return [...seen].map(([id, kid]) => ({ id, kid }));
}, name);
async function chord(tab: Tab, code: string, repeats = 1) {
  const k = tab.page.keyboard;
  await k.down("Control"); await k.down("Shift");
  for (let i = 0; i < repeats; i++) await k.down(code as never);   // the second and later are repeats
  await k.up(code as never);
  await k.up("Shift"); await k.up("Control");
  await fixture.settle(500);
}

test("Mac 1512 by 982: the cross asks in the middle, Escape moves nothing, the chord opens it once and Enter moves the cluster", async () => {
  const tab = await fixture.open("/", MAC, { quiet: true });
  try {
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .xbtn`);
    await fixture.settle(700);
    const first = await popup(tab);
    assert.equal(first.open, 1);
    assert.equal(first.title, "Cluster top and 2 nested cards will be moved to Done.");
    assert.equal(first.question, "Are you sure?");
    assert.deepEqual(first.buttons, ["No", "Yes"]);
    const centre = { x: (first.box!.left + first.box!.right) / 2, y: (first.box!.top + first.box!.bottom) / 2 };
    assert.ok(Math.abs(centre.x - first.view.width / 2) < 4, "the box is not in the middle across");
    assert.ok(Math.abs(centre.y - first.view.height / 2) < 60, "the box is not in the middle down");
    assert.ok(first.box!.left >= 0 && first.box!.right <= first.view.width && first.box!.top >= 0 && first.box!.bottom <= first.view.height, "the box leaves the window");
    await fixture.shot(tab.page, "cluster-ask-mac");
    await tab.page.keyboard.press("Escape");
    await fixture.settle(500);
    assert.equal((await popup(tab)).open, 0);
    assert.deepEqual((await sections()).doing, ALL(), "Escape moved something");
    // the chord, ten key presses held down: one box, and nothing moved yet
    await chord(tab, "BracketRight", 10);
    const held = await popup(tab);
    assert.equal(held.open, 1);
    assert.equal(held.veils, 1, "a second box was built");
    assert.equal(held.title, "Cluster top and 2 nested cards will be moved to Docked.");
    assert.deepEqual((await sections()).doing, ALL());
    await tab.page.keyboard.press("Enter");
    await fixture.settle(1000);
    assert.equal((await popup(tab)).open, 0);
    assert.deepEqual((await sections()).docked, ALL(), "Enter did not move the cluster");
    await view(tab, "docked");
    const docked = await listed(tab, "docked");
    const rows = docked.filter(r => ALL().includes(r.id));
    assert.equal(rows[0].id, ids.top, "the top card is not first");
    assert.deepEqual(rows.slice(1).map(r => r.id + (r.kid ? ":kid" : "")).sort(), [ids.one + ":kid", ids.two + ":kid"].sort(),
      "Docked does not list the cluster nested under its top card");
    // the sun brings it back, with no box
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .sunbtn`);
    await fixture.settle(1000);
    assert.equal((await popup(tab)).open, 0, "the way back asked");
    assert.deepEqual((await sections()).doing, ALL());
    await view(tab, "todo");
    assert.deepEqual((await listed(tab, "todo")).filter(r => r.kid).map(r => r.id).sort(), [ids.one, ids.two].sort());
    // the moon, then a click on the dim area: nothing moves
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .arcbtn`);
    await fixture.settle(600);
    assert.equal((await popup(tab)).open, 1);
    await tab.page.mouse.click(40, 940);
    await fixture.settle(600);
    assert.equal((await popup(tab)).open, 0);
    assert.deepEqual((await sections()).doing, ALL(), "a click outside the box moved something");
    // Done, then Yes: Done lists the cluster nested
    await tab.page.click(`#box-${ids.top} .xbtn`);
    await fixture.settle(600);
    await tab.page.click(".cm-veil.open button.up-yes");
    await fixture.settle(1000);
    assert.deepEqual((await sections()).done, ALL());
    await view(tab, "done");
    const done = await listed(tab, "done");
    assert.equal(done.find(r => r.id === ids.top)!.kid, false);
    assert.deepEqual(done.filter(r => r.kid).map(r => r.id).sort(), [ids.one, ids.two].sort());
    // and the sun brings it back from Done whole
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .sunbtn`);
    await fixture.settle(1000);
    assert.deepEqual((await sections()).doing, ALL());
    assert.deepEqual(tab.problems.filter(p => !/Failed to load resource/.test(p)), []);
  } finally { await tab.page.close(); }
});

test("Mac: a nested card moved on its own asks nothing and stays where it was put when its top card moves and comes back", async () => {
  const tab = await fixture.open("/", MAC, { quiet: true });
  try {
    await pick(tab, ids.one);
    await tab.page.click(`#box-${ids.one} .dockbtn`);
    await fixture.settle(900);
    assert.equal((await popup(tab)).open, 0, "a card with nothing under it asked");
    assert.deepEqual((await sections()).docked, [ids.one]);
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .dockbtn`);
    await fixture.settle(600);
    assert.equal((await popup(tab)).title, "Cluster top and 1 nested card will be moved to Docked.");
    await tab.page.click(".cm-veil.open button.up-yes");
    await fixture.settle(1000);
    assert.deepEqual((await sections()).docked, ALL());
    await view(tab, "docked");
    const docked = await listed(tab, "docked");
    assert.equal(docked.find(r => r.id === ids.one)!.kid, false, "the card moved on its own is nested under its top card");
    assert.equal(docked.find(r => r.id === ids.two)!.kid, true);
    await pick(tab, ids.top);
    await tab.page.click(`#box-${ids.top} .sunbtn`);
    await fixture.settle(1000);
    const now = await sections();
    assert.deepEqual(now.doing, [ids.top, ids.two].sort());
    assert.deepEqual(now.docked, [ids.one], "the card moved on its own came back with the cluster");
    // put it back in Doing on its own, so the next check starts whole
    await view(tab, "docked");
    await pick(tab, ids.one);
    await tab.page.click(`#box-${ids.one} .sunbtn`);
    await fixture.settle(1000);
    assert.deepEqual((await sections()).doing, ALL());
  } finally { await tab.page.close(); }
});

test("phone 390 by 844: a tap on the cross opens the box, centred and whole; Yes moves the cluster; the moon of a lone card shows none", async () => {
  const tab = await fixture.open("/m", fixture.PHONE, { quiet: true });
  try {
    await pick(tab, ids.top);
    const tap = async (selector: string) => {
      const el = (await tab.page.waitForSelector(selector, { visible: true, timeout: 8000 }))!;
      const r = (await el.boundingBox())!;
      await tab.page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      await fixture.settle(700);
    };
    await tap(`#box-${ids.top} .xbtn`);
    const up = await popup(tab);
    assert.equal(up.open, 1);
    assert.equal(up.title, "Cluster top and 2 nested cards will be moved to Done.");
    assert.ok(up.box!.left >= 0 && up.box!.right <= up.view.width && up.box!.top >= 0 && up.box!.bottom <= up.view.height, "the box leaves the screen");
    assert.ok(Math.abs((up.box!.left + up.box!.right) / 2 - up.view.width / 2) < 4, "the box is not centred");
    assert.equal(up.scrollWidth, up.view.width, "the page scrolls sideways");
    await fixture.shot(tab.page, "cluster-ask-phone");
    await tap(".cm-veil.open button.up-yes");
    assert.deepEqual((await sections()).done, ALL());
    await tab.page.evaluate(() => (document.getElementById("tikbtn") as HTMLElement).click());
    await fixture.settle(700);
    await view(tab, "done");
    const done = await listed(tab, "done");
    assert.deepEqual(done.filter(r => r.kid).map(r => r.id).sort(), [ids.one, ids.two].sort());
    await tab.page.evaluate(() => (document.getElementById("tikbtn") as HTMLElement).click());
    await fixture.settle(500);
    await pick(tab, ids.lone);
    await tap(`#box-${ids.lone} .arcbtn`);
    assert.equal((await popup(tab)).open, 0, "a lone card asked");
    assert.equal(await whereIs(ids.lone), "deferred");
  } finally { await tab.page.close(); }
});
