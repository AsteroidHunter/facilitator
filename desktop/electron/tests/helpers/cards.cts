// cards the newer board's checks need, made through the fixture board's own routes
// the way an agent makes them (a message sent, claimed, acknowledged and answered),
// and the typing that takes a reply to its second step, where the response is piped
// out beside the card (app/index.html, pipeStep)
const h: import("./app.cts").Api = require("./app.cts");

// a message of n lines, long enough that its bubble folds to a preview
function lines(what?, n?) {
  return Array.from({ length: n }, (_, i) => `${what}, line ${i + 1}, long enough that the bubble folds.`).join("\n");
}

// a card in the given lane whose message was claimed and answered with reply. a send
// holds its card from agents for the board's typing hold (TYPING_HOLD, 7 s, in
// app/server.py), so the claim waits past it
async function answered(info?, project?, title?, message?, reply?) {
  const made = await h.api(info, "POST", `/create?project=${encodeURIComponent(project)}`, title);
  await h.api(info, "POST", "/send?box=" + encodeURIComponent(made.id), message);
  const claim = await h.api(info, "GET", `/wait?project=${encodeURIComponent(project)}&timeout=20&agent=test`, undefined, 30000);
  if (!claim || claim.box !== made.id) throw new Error("the claim was not for the new card: " + JSON.stringify(claim));
  await h.api(info, "POST", `/ack?project=${encodeURIComponent(project)}&token=${encodeURIComponent(claim.ack)}`);
  await h.api(info, "GET", `/fresh?project=${encodeURIComponent(project)}`);
  await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), reply);
  return made.id;
}

// a card with both message bubbles taller than their previews: on top the messages
// its reply answered, at its foot one still waiting. its lane keeps that message
// queued, so a card answered later is made in another lane
async function bubbleCard(info?, project = "alpha") {
  const id = await answered(info, project, "Bubbles card", lines("An answered message", 14), "A short reply.");
  await h.api(info, "POST", "/send?box=" + encodeURIComponent(id), lines("A waiting message", 14));
  return id;
}

// a card with a long answer, for the response piped out beside a long reply
async function longAnswerCard(info?, project = "facilitator") {
  const paragraphs = Array.from({ length: 30 }, (_, i) =>
    `Paragraph ${i + 1} of a long answer, with enough words in it to wrap across the card more than once.`);
  return answered(info, project, "Long answer card", "A question.", paragraphs.join("\n\n") + "\n");
}

// the card selected on the board, in its own lane, as a click on its ticket selects it
async function pick(board?, id?) {
  await h.waitFor(() => board.evaluate(cardId => typeof lastState !== "undefined" && !!lastState &&
    lastState.boxes.some(b => b.id === cardId), id), ok => ok, 15000);
  await board.evaluate(cardId => {
    const b = lastState.boxes.find(x => x.id === cardId);
    if (b.project !== activeProject || document.body.classList.contains("home")) setTab(b.project);
  }, id);
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel"), id), ok => ok, 10000);
}

// lines typed into the card's typing row (Shift+Enter between them; Enter would
// send) until the row reaches its second step and the response is piped out, or
// the lines run out. answers how many lines it took, or null
async function typeUntilPiped(board?, id?, most = 90) {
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

// a small picture for a card's reply: width x height, a gradient, as PNG bytes
function picture(width?, height?) {
  const zlib: typeof import("node:zlib") = require("node:zlib");
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows: any[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([x * 3 % 256, 120, y * 5 % 256], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr),
                        chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

module.exports = { lines, answered, bubbleCard, longAnswerCard, pick, typeUntilPiped, picture } satisfies Api;
export type Api = { lines: typeof lines; answered: typeof answered; bubbleCard: typeof bubbleCard; longAnswerCard: typeof longAnswerCard; pick: typeof pick; typeUntilPiped: typeof typeUntilPiped; picture: typeof picture };
