// cards the newer board's checks need, made through the fixture board's own routes
// the way an agent makes them (a message sent, claimed, acknowledged and answered),
// and the typing that takes a reply to its second step, where the response is piped
// out beside the card (app/index.html, pipeStep)
const h = require("./app.cjs");

// a message of n lines, long enough that its bubble folds to a preview
function lines(what, n) {
  return Array.from({ length: n }, (_, i) => `${what}, line ${i + 1}, long enough that the bubble folds.`).join("\n");
}

// a card in owner's lane whose message was claimed and answered with reply
async function answered(info, owner, title, message, reply) {
  const made = await h.api(info, "POST", `/create?owner=${encodeURIComponent(owner)}`, title);
  await h.api(info, "POST", "/send?box=" + encodeURIComponent(made.id), message);
  const claim = await h.api(info, "GET", `/wait?owner=${encodeURIComponent(owner)}&timeout=5&agent=test`, undefined, 20000);
  if (!claim || claim.box !== made.id) throw new Error("the claim was not for the new card: " + JSON.stringify(claim));
  await h.api(info, "POST", `/ack?owner=${encodeURIComponent(owner)}&token=${encodeURIComponent(claim.ack)}`);
  await h.api(info, "GET", `/fresh?owner=${encodeURIComponent(owner)}`);
  await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), reply);
  return made.id;
}

// a card with both message bubbles taller than their previews: on top the messages
// its reply answered, at its foot one still waiting. its lane keeps that message
// queued, so a card answered later is made in another lane
async function bubbleCard(info, owner = "alpha") {
  const id = await answered(info, owner, "Bubbles card", lines("An answered message", 14), "A short reply.");
  await h.api(info, "POST", "/send?box=" + encodeURIComponent(id), lines("A waiting message", 14));
  return id;
}

// a card with a long answer, for the response piped out beside a long reply
async function longAnswerCard(info, owner = "facilitator") {
  const paragraphs = Array.from({ length: 30 }, (_, i) =>
    `Paragraph ${i + 1} of a long answer, with enough words in it to wrap across the card more than once.`);
  return answered(info, owner, "Long answer card", "A question.", paragraphs.join("\n\n") + "\n");
}

// the card selected on the board, in its own lane, as a click on its ticket selects it
async function pick(board, id) {
  await h.waitFor(() => board.evaluate(cardId => typeof lastState !== "undefined" && !!lastState &&
    lastState.boxes.some(b => b.id === cardId), id), ok => ok, 15000);
  await board.evaluate(cardId => {
    const b = lastState.boxes.find(x => x.id === cardId);
    if (b.owner !== activeOwner || document.body.classList.contains("home")) setTab(b.owner);
  }, id);
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel"), id), ok => ok, 10000);
}

// lines typed into the card's typing row (Shift+Enter between them; Enter would
// send) until the row reaches its second step and the response is piped out, or
// the lines run out. answers how many lines it took, or null
async function typeUntilPiped(board, id, most = 90) {
  await board.evaluate(cardId => els[cardId].ta.focus(), id);
  for (let i = 1; i <= most; i++) {
    await board.keyboard.type(`Reply line ${i}`);
    await board.keyboard.press("Shift+Enter");
    if (i % 3 === 0) {
      const out = await h.within(board.evaluate(cardId =>
        els[cardId].box.classList.contains("piped") && !!document.querySelector("#pipebox.on"), id), 5000, "a page read");
      if (out) return i;
    }
  }
  return null;
}

module.exports = { lines, answered, bubbleCard, longAnswerCard, pick, typeUntilPiped };
