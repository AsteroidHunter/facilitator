// step 5.2: the agent round trip through the app. Command-T makes a card, its name is
// typed, words go into its composer through the page and are sent; a disposable agent
// client takes them with /wait, /ack and /fresh and answers with /reply
// (RUNBOOK.md:7-28); the answer shows in the window; the app quits through the Quit
// item's own action and is launched again on the same fixture and profile, and the
// card and its answer are still there
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("roundtrip"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const TITLE = "Round trip card";
const ASK = "Please answer this round trip message.";
const ANSWER = "The round trip answer arrived.";

async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  const board = await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  return { app, board };
}

test("a card made, sent, answered by an agent, and still there after Quit and relaunch", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    let board;
    ({ app, board } = await launch(info));
    const problems = h.watchProblems(board);

    const created = board.waitForResponse(r => new URL(r.url()).pathname === "/create", { timeout: 10000 });
    await board.keyboard.press("Meta+t");
    const id = (await (await created).json()).id;
    await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + " .title")?.isContentEditable, id),
                    ok => ok, 10000);
    await board.keyboard.type(TITLE);
    await board.keyboard.press("Enter");
    await h.waitFor(() => h.api(info, "GET", "/state"), s => s.boxes.some(b => b.id === id && b.title === TITLE), 10000);
    found.card = { id };

    // the words go in through the page, then the card's own send button
    await board.evaluate(([cardId, text]) => {
      const ta = els[cardId].ta;
      ta.value = text;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }, [id, ASK]);
    await h.waitFor(() => board.evaluate(cardId => els[cardId].send.classList.contains("show"), id), ok => ok, 5000);
    const sent = board.waitForResponse(r => new URL(r.url()).pathname === "/send", { timeout: 10000 });
    await board.locator("#box-" + id + " .sendbtn").click();
    found.sendStatus = (await sent).status();
    assert.equal(found.sendStatus, 200);

    // the disposable agent client
    const claim = await h.api(info, "GET", "/wait?project=facilitator&timeout=20&agent=roundtrip", undefined, 30000);
    assert.equal(claim.box, id, "the wait answered with another card");
    await h.api(info, "POST", "/ack?project=facilitator&token=" + encodeURIComponent(claim.ack));
    const fresh = await h.api(info, "GET", "/fresh?project=facilitator");
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(id), ANSWER + "\n");
    found.agent = { claimed: claim.box, fresh: !!fresh };
    const shown = await h.waitFor(() => board.evaluate(cardId => els[cardId] && els[cardId].reply.textContent, id),
                                  t => !!t && t.includes(ANSWER), 30000);
    found.answerShown = shown.includes(ANSWER);
    await h.capture(app, path.join(h.evidenceDir("roundtrip"), "answered.png"));

    // Quit through the Quit item's own action, then the same fixture and profile again
    const proc = app.process();
    const exited = h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), 20000);
    await h.within(app.evaluate(({ Menu }) => { Menu.sendActionToFirstResponder("terminate:"); }), 5000, "terminate:")
      .catch(() => {});
    found.quit = await exited;
    app = null;
    assert.ok(found.quit, "the app did not quit");

    ({ app, board } = await launch(info));
    await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
    await board.evaluate(cardId => select(cardId), id);
    const again = await h.waitFor(() => board.evaluate(cardId => ({
      title: els[cardId].box.querySelector(".title")?.textContent || "",
      reply: els[cardId].reply.textContent,
    }), id), v => v.reply.includes(ANSWER), 15000);
    const thread = await h.api(info, "GET", "/thread?box=" + encodeURIComponent(id));
    found.afterRelaunch = { title: again.title, answer: again.reply.includes(ANSWER),
                            asked: thread.messages.some(m => m.kind === "user" && m.text === ASK) };
    assert.equal(found.afterRelaunch.answer, true);
    assert.equal(found.afterRelaunch.asked, true);
    assert.ok(again.title.includes(TITLE));
    found.problems = problems;
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "roundtrip");
    removeFixture(info);
  }
});
