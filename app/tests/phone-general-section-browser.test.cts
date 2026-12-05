// The phone page's General section, run in the phone page itself at an iPhone's size (390 x 844), in a browser
// that is already running (the harness is tests/compose-cdp-fixture.cts: a copy board of its own on a free port,
// every tab made in the background and silenced before the page loads, nothing launched, activated or closed).
// The markup, the Mac's words and the lines are in phone-general-section.test.cts.
//  - General is the first section of the drawer's list, and opens on its two rows, with no Open at login;
//  - the version line is the page's own version, in the Mac's words;
//  - the rows look like the phone's others: the switch is the size of the Appearance switch, and a row's
//    padding, label, help and the line between rows are the Appearance row's;
//  - the switch is the board's updatecheck setting both ways: a flip is kept by the board (absent for on, "0" for
//    off, as the Mac's switch keeps it), a change made elsewhere shows once the section is opened again, and a flip
//    the board refuses goes back;
//  - the button asks the board once (POST /update/check), turns off while it asks, says "Checking for updates",
//    then shows the Mac's line: on this copy board, which is not the downloaded app, the line a Facilitator Uno
//    board shows, and for the downloaded app's answers (which the copy board cannot give) the page's own lines;
//  - the section has no effect on the others: the drawer still opens on its list and the Editor's switches work.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { PHONE, settle, until, open, shot, origin } = fixture;

// the harness copies a fixed list of the page files, so a few the page asks for are
// answered 404, and the folder picker's question about the fixture's folder 400
const NOT_COPIED = /status of 404|status of 400/;
const NOT_THE_APP = "This copy of Facilitator is not the downloaded app, so it does not update itself.";

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

type Page = import("puppeteer-core").Page;

async function board(values: Record<string, string | null>) {
  const response = await fetch(origin() + "/settings", { method: "POST", body: JSON.stringify(values) });
  assert.equal(response.status, 200);
}
async function kept(key: string): Promise<string | undefined> {
  const answer = await (await fetch(origin() + "/settings")).json();
  return answer.values[key];
}

// the settings drawer out on its list, at rest
async function drawerOut(page: Page) {
  await page.evaluate(() => showMenu(settings));
  await until(page, () => document.body.classList.contains("setout") && settings.classList.contains("open"),
    "the settings to come out");
  await settle(500);
}
async function sectionOpen(page: Page, name: string) {
  await page.evaluate(section => document.querySelector<HTMLElement>(`#setpage .sp-item[data-section="${section}"]`)!.click(), name);
  await until(page, section => document.getElementById("settings-" + section)!.classList.contains("on"),
    "the section to open", 10000, name);
  await settle(300);
}
async function backToList(page: Page) {
  await page.evaluate(() => document.querySelector<HTMLElement>("#setpage .sp-back")!.click());
  await settle(400);
}
async function fresh(setting: Record<string, string | null> = {}) {
  await board({ updatecheck: null, chimemuted: "1", ...setting });
  const tab = await open("/m", PHONE, { quiet: true });
  await until(tab.page, () => /^v\d+\.\d+\.\d+$/.test(String(document.getElementById("homeversion")!.textContent)),
    "the page to show its version", 20000);
  return tab;
}
function problemsIn(problems: string[]) { return problems.filter(text => !NOT_COPIED.test(text)); }

// what a row of the section stands at, in the pane it is in
function readRow(id: string, firstOfSection = false) {
  const input = document.getElementById(id)!;
  const row = input.closest<HTMLElement>(".setrow")!;
  const pane = row.closest<HTMLElement>(".sp-pane")!.getBoundingClientRect();
  const box = row.getBoundingClientRect(), put = input.getBoundingClientRect();
  const style = getComputedStyle(row);
  const span = getComputedStyle(row.querySelector(".setlabel > span")!);
  const help = row.querySelector(".sethelp");
  const helpStyle = help ? getComputedStyle(help) : null;
  const line = row.closest(".sp-box") ? getComputedStyle(row) : style;
  return {
    left: box.left - pane.left, right: pane.right - box.right,
    padTop: style.paddingTop, padBottom: style.paddingBottom, padLeft: style.paddingLeft, padRight: style.paddingRight,
    border: [line.borderTopWidth, line.borderTopStyle, line.borderTopColor].join(" "),
    gap: put.left - box.left, rest: box.right - put.right,
    width: put.width, height: put.height,
    label: [span.fontSize, span.fontWeight, span.lineHeight, span.color].join(" "),
    help: helpStyle ? [helpStyle.fontSize, helpStyle.fontWeight, helpStyle.lineHeight, helpStyle.color].join(" ") : "",
    first: firstOfSection,
  };
}

test("General is the first section of the drawer's list, named General, and opens on the Mac's two rows with no Open at login", async () => {
  const { page, problems } = await fresh();
  try {
    await drawerOut(page);
    const list = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#setpage .sp-item")]
      .filter(item => item.offsetParent !== null).map(item => [item.dataset.section, item.textContent!.trim()]));
    assert.deepEqual(list[0], ["general", "General"], "General is not first in the list: " + JSON.stringify(list));
    await shot(page, "phone-settings-list");
    await sectionOpen(page, "general");
    const rows = await page.evaluate(() => {
      const pane = document.getElementById("settings-general")!;
      return {
        rows: [...pane.querySelectorAll<HTMLElement>(".setrow")].filter(row => row.offsetParent !== null)
          .map(row => (row.querySelector(".setlabel > span") as HTMLElement).textContent),
        login: !!document.getElementById("setlogin") || /Open at login/i.test(document.body.innerText || ""),
        button: document.getElementById("setcheck")!.textContent,
        switchOn: document.getElementById<HTMLInputElement>("setupdates")!.checked,
        help: document.querySelector("#settings-general .sethelp")!.textContent,
      };
    });
    assert.deepEqual(rows.rows, ["Check for updates automatically", "Version"]);
    assert.equal(rows.login, false, "Open at login is on the phone");
    assert.equal(rows.button, "Check Now");
    assert.equal(rows.switchOn, true, "the switch is off on a board that has not turned the check off");
    assert.equal(rows.help, "Once a day. Facilitator asks before it updates.");
    await shot(page, "phone-settings-general");
    assert.deepEqual(problemsIn(problems), [], "the page reported errors");
  } finally {
    await page.close();
  }
});

test("the version line is the phone's page's own version, as the Mac's is", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "general");
    const said = await page.evaluate(() => ({
      line: document.getElementById("setversion")!.textContent,
      heading: document.getElementById("homeversion")!.textContent,
      board: /id="npversion">(v[0-9.]+)</.exec(document.documentElement.outerHTML)?.[1] || null,
    }));
    assert.match(said.heading!, /^v\d+\.\d+\.\d+$/);
    assert.equal(said.line, said.heading);
    // a version the heading takes later, as the page's day-old copy is replaced, follows it
    await page.evaluate(() => { document.getElementById("homeversion")!.textContent = "v9.8.7"; });
    await settle(100);
    assert.equal(await page.evaluate(() => document.getElementById("setversion")!.textContent), "v9.8.7");
  } finally {
    await page.close();
  }
});

test("the rows look like the phone's others: the Appearance switch row's size, padding, words and line", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "appearance");
    const appearance = await page.evaluate(readRow, "setwait");
    const appearanceHeader = await page.evaluate(() => ({ title: getComputedStyle(document.querySelector("#settings-appearance")!).fontSize }));
    await backToList(page);
    await sectionOpen(page, "general");
    const general = await page.evaluate(readRow, "setupdates", true);
    // the Appearance row has no line under its name any more, so the help line is compared with the Editor's, below
    for (const key of ["left", "right", "padTop", "padBottom", "padLeft", "padRight", "gap", "rest", "width", "height", "label"] as const) {
      assert.equal(general[key], appearance[key], `the switch row's ${key}: General ${general[key]}, Appearance ${appearance[key]}`);
    }
    assert.ok(appearanceHeader.title);
    // the Version row: the same padding and words, and its button the size of the Editor's Add Key button
    const updates = await page.evaluate(() => {
      const row = document.getElementById("setcheckrow")!;
      const style = getComputedStyle(row);
      const button = getComputedStyle(document.getElementById("setcheck")!);
      const box = document.getElementById("setcheck")!.getBoundingClientRect(), rowBox = row.getBoundingClientRect();
      const label = getComputedStyle(row.querySelector(".setlabel > span")!);
      const help = getComputedStyle(row.querySelector(".sethelp")!);
      return {
        pad: [style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight].join(" "),
        button: [button.fontSize, button.fontWeight, button.borderTopWidth, button.borderRadius, button.paddingLeft, button.height].join(" "),
        rest: rowBox.right - box.right, label: [label.fontSize, label.fontWeight].join(" "), help: [help.fontSize, help.fontWeight].join(" "),
        wraps: box.height < 40, fits: box.right <= rowBox.right && box.left >= rowBox.left,
        // the words stand over the button in the drawer's width, not squeezed into a column beside it
        versionLines: Math.round(document.getElementById("setversion")!.getBoundingClientRect().height / parseFloat(help.lineHeight)),
        labelWidth: row.querySelector(".setlabel")!.getBoundingClientRect().width,
        buttonBelow: box.top >= row.querySelector(".setlabel")!.getBoundingClientRect().bottom,
      };
    });
    await backToList(page);
    await sectionOpen(page, "editor");
    const add = await page.evaluate(() => {
      const button = getComputedStyle(document.getElementById("setspeechadd")!);
      const row = getComputedStyle(document.querySelector("#settings-editor .setrow")!);
      return { button: [button.fontSize, button.fontWeight, button.borderTopWidth, button.borderRadius, button.paddingLeft, button.height].join(" "),
               pad: [row.paddingTop, row.paddingBottom, row.paddingLeft, row.paddingRight].join(" ") };
    });
    const editorRow = await page.evaluate(readRow, "setformat");
    assert.equal(general.help, editorRow.help, `the switch row's help line: General ${general.help}, Editor ${editorRow.help}`);
    assert.equal(updates.button, add.button, "the Check Now button is not the Add Key button's size");
    assert.equal(updates.pad, add.pad, "the Version row's padding is not an Editor row's");
    assert.equal(updates.label, general.label.split(" ").slice(0, 2).join(" "), "the Version label is not the Check for updates automatically label");
    assert.equal(updates.help, general.help.split(" ").slice(0, 2).join(" "));
    assert.equal(updates.versionLines, 1, "the version line wraps in the drawer's width");
    assert.ok(updates.labelWidth >= 150, `the Version words are squeezed into ${updates.labelWidth}px beside the button`);
    assert.equal(updates.buttonBelow, true, "the button does not drop under the words where there is no room beside them");
    assert.equal(updates.fits, true, "the button leaves its row");
    assert.equal(updates.wraps, true, "the button's words wrap");
  } finally {
    await page.close();
  }
});

test("the switch is the board's updatecheck setting both ways, as the Mac's is", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "general");
    const checked = () => page.evaluate(() => document.getElementById<HTMLInputElement>("setupdates")!.checked);
    const flip = async (want: boolean) => {
      await page.evaluate(() => document.getElementById("setupdates")!.click());
      await until(page, on => document.getElementById<HTMLInputElement>("setupdates")!.checked === on, "the switch", 5000, want);
      await settle(300);
    };
    assert.equal(await checked(), true);
    assert.equal(await kept("updatecheck"), undefined, "the board has a setting before any flip");
    await flip(false);
    assert.equal(await kept("updatecheck"), "0", "turning the check off is kept as the Mac keeps it");
    assert.equal(await checked(), false);
    await flip(true);
    assert.equal(await kept("updatecheck"), undefined, "turning it on takes the setting away, as the Mac does");
    assert.equal(await checked(), true);
    // a change made elsewhere (the Mac's switch) shows the next time the section is opened
    await board({ updatecheck: "0" });
    await backToList(page);
    await sectionOpen(page, "general");
    await until(page, () => !document.getElementById<HTMLInputElement>("setupdates")!.checked, "the Mac's change to show", 5000);
    await board({ updatecheck: null });
    await backToList(page);
    await sectionOpen(page, "general");
    await until(page, () => document.getElementById<HTMLInputElement>("setupdates")!.checked, "the Mac's change back to show", 5000);
    await shot(page, "phone-settings-general-on");
  } finally {
    await page.close();
  }
});

test("a flip the board refuses goes back", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "general");
    await page.evaluate(() => {
      const send = window.fetch;
      window.fetch = (input, init) => (String(input).endsWith("/settings") && init && init.method === "POST"
        ? Promise.resolve(new Response("{}", { status: 400 })) : send(input, init));
    });
    await page.evaluate(() => document.getElementById("setupdates")!.click());
    await until(page, () => document.getElementById<HTMLInputElement>("setupdates")!.checked, "the refused flip to go back", 5000);
    assert.equal(await kept("updatecheck"), undefined);
  } finally {
    await page.close();
  }
});

// the page's fetch, with one route's answer slowed and noted, and optionally another body in its place
function watchCheck(page: Page, answer: { body?: unknown; status?: number; delay?: number } = {}) {
  return page.evaluate(said => {
    const asked: Array<{ method: string; body: string }> = [];
    (window as unknown as { __asked: typeof asked }).__asked = asked;
    const send = window.fetch;
    window.fetch = (input, init) => {
      if (!String(input).endsWith("/update/check")) return send(input, init);
      asked.push({ method: String(init && init.method), body: String(init && init.body) });
      const reply = () => (said.body === undefined ? send(input, init)
        : Promise.resolve(new Response(JSON.stringify(said.body), { status: said.status || 200 })));
      return new Promise(done => { setTimeout(() => done(reply()), said.delay || 0); });
    };
  }, answer);
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __asked: Array<{ method: string; body: string }> }).__asked);

test("Check for Updates asks the board once, turns off meanwhile, and on a board that is not the downloaded app shows the Uno board's line", async () => {
  const { page, problems } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "general");
    await watchCheck(page, { delay: 600 });
    const note = () => page.evaluate(() => document.getElementById("setchecknote")!.textContent);
    const off = () => page.evaluate(() => document.getElementById<HTMLButtonElement>("setcheck")!.disabled);
    assert.equal(await note(), "", "a line stands before the first press");
    await page.evaluate(() => document.getElementById("setcheck")!.click());
    assert.equal(await note(), "Checking for updates", "no 'Checking for updates' without a full stop while it asks");
    assert.equal(await off(), true, "the button stays pressable while a check runs");
    await shot(page, "phone-settings-general-checking");
    await page.evaluate(() => document.getElementById("setcheck")!.click());   // a second press while one runs
    await until(page, line => document.getElementById("setchecknote")!.textContent === line, "the board's line", 10000, NOT_THE_APP);
    assert.equal(await off(), false);
    const lines = await page.evaluate(() => Math.round(document.getElementById("setchecknote")!.getBoundingClientRect().height / 18));
    assert.ok(lines <= 3, `the Uno board's line takes ${lines} lines in the drawer: squeezed beside the button`);
    assert.deepEqual(await asked(page), [{ method: "POST", body: "" }], "the board was not asked exactly once");
    await shot(page, "phone-settings-general-uno-line");
    // opening Settings again takes the last line away
    await backToList(page);
    await sectionOpen(page, "general");
    assert.equal(await note(), "");
    assert.deepEqual(problemsIn(problems), [], "the page reported errors");
  } finally {
    await page.close();
  }
});

test("the answers of the downloaded app's board come out as the Mac app's lines", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    await sectionOpen(page, "general");
    const LOOK = { ok: true, outcome: "ok", version: "v0.5.42", latest: null, app: true, download: null };
    const cases: Array<[string, { body?: unknown; status?: number }, string]> = [
      ["up to date", { body: LOOK }, "Facilitator is up to date. You have v0.5.42."],
      ["found", { body: { ...LOOK, latest: "v0.5.43" } }, "Facilitator v0.5.43 was found. The download has not started yet."],
      ["downloading", { body: { ...LOOK, latest: "v0.5.43", download: { state: "downloading", version: "v0.5.43" } } },
        "Facilitator v0.5.43 was found. It is downloading now, and Facilitator will tell you when it is ready."],
      ["downloaded", { body: { ...LOOK, latest: "v0.5.43", download: { state: "downloaded", version: "v0.5.43" } } },
        "Facilitator v0.5.43 is downloaded. Restart Facilitator to start using it."],
      ["look failed", { body: { ...LOOK, outcome: "failed" } }, "Facilitator could not check for updates. Try again later."],
      ["board refused", { body: { error: "no" }, status: 403 }, "Facilitator could not check for updates. Try again later."],
      ["board not answering", { body: "not json", status: 500 }, "Facilitator could not check for updates. Try again later."],
    ];
    for (const [name, answer, line] of cases) {
      await watchCheck(page, answer);
      await page.evaluate(() => { document.getElementById("setchecknote")!.textContent = ""; });
      await page.evaluate(() => document.getElementById("setcheck")!.click());
      await until(page, said => document.getElementById("setchecknote")!.textContent === said, name, 5000, line);
    }
    // a board that does not answer at all, a failed fetch
    await page.evaluate(() => { window.fetch = () => Promise.reject(new TypeError("offline")); });
    await page.evaluate(() => { document.getElementById("setchecknote")!.textContent = ""; });
    await page.evaluate(() => document.getElementById("setcheck")!.click());
    await until(page, said => document.getElementById("setchecknote")!.textContent === said, "an unreachable board", 5000,
      "Facilitator could not check for updates. Try again later.");
    assert.equal(await page.evaluate(() => document.getElementById<HTMLButtonElement>("setcheck")!.disabled), false);
  } finally {
    await page.close();
  }
});

test("the other sections still work, and the drawer still opens on its list", async () => {
  const { page } = await fresh();
  try {
    await drawerOut(page);
    assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>("#settings [data-view]")!.dataset.view), "list",
      "the drawer did not open on its list");
    await sectionOpen(page, "editor");
    await page.evaluate(() => document.getElementById("setcurses")!.click());
    await until(page, () => document.getElementById<HTMLInputElement>("setcurses")!.checked, "the Replace curse words switch", 5000);
    assert.equal(await kept("expletives"), "1");
    await board({ expletives: null });
  } finally {
    await page.close();
  }
});

// the number pad of Auto-handoff, which the drawer lifts above the keyboard (phone-settings-keyboard-browser.test.cts
// has the whole of it, in its own file): General, a section in front of the others, leaves it where it was. The
// keyboard is the harness's stand-in visual viewport, shrunk by an iPhone keyboard with its accessory bar
test("the number pad of Auto-handoff still stands above the keyboard and goes back with it", async () => {
  const KEYBOARD = 336;
  const { page } = await open("/m", PHONE, { fakeViewport: true, quiet: true });
  try {
    await drawerOut(page);
    await sectionOpen(page, "agents");
    const read = () => page.evaluate(() => {
      const field = document.getElementById("sethandoff")!;
      const pane = field.closest<HTMLElement>(".sp-panes")!;
      const vv = window.visualViewport!;
      return { bottom: field.getBoundingClientRect().bottom, seen: vv.offsetTop + vv.height, scroll: pane.scrollTop,
               room: settings.style.getPropertyValue("--set-room"), focused: document.activeElement === field };
    });
    const rest = await read();
    await page.evaluate(() => document.getElementById("sethandoff")!.focus());
    await page.evaluate(height => window.__keyboard!.set(height), PHONE.height - KEYBOARD);
    await settle(700);
    const up = await read();
    assert.equal(up.focused, true);
    assert.ok(up.bottom <= up.seen - 8, `Auto-handoff stands at ${up.bottom}, behind the keyboard (${up.seen})`);
    await page.evaluate(() => document.getElementById("sethandoff")!.blur());
    await page.evaluate(height => window.__keyboard!.set(height), PHONE.height);
    await settle(900);
    const down = await read();
    assert.equal(down.scroll, rest.scroll, "the drawer's scroller is not where it stood before the keyboard");
    assert.ok(down.room === "" || down.room === "0px", `--set-room is left at ${down.room}`);
  } finally {
    await page.close();
  }
});
