// the rule for the 7 days after an old cloned folder's board was moved into the app: what
// to do at an app start, from the move's record (data/.moved-from.json) and the answer
// `facilitator _move-check` gave. no electron and no disk. the folder is acted on by
// board-folder.js

// the answer line the command printed, or null when it is not one
function parseAnswer(text: string | null): MoveAnswer | null {
  const lines = String(text || "").trim().split("\n").map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  try {
    const value = JSON.parse(lines[lines.length - 1]);
    return value && typeof value === "object" && typeof value.answer === "string" ? value : null;
  } catch (e) {
    return null;
  }
}

// what to do about the old folder:
//  - no record, or one whose check already failed (the countdown stopped for good): nothing
//  - "due": move the record's old folder to the Trash
//  - "fail": keep the folder and stop the countdown, with the reason
//  - "ok" and "none": nothing yet
//  - an answer that is missing or not one of those (the command could not run): nothing,
//    which never touches the folder and does not stop the countdown
function decideMoveAction(record: MoveRecord | null, answer: MoveAnswer | null): MoveAction {
  if (!record || typeof record.old !== "string" || !record.old) return { do: "nothing", why: "no record" };
  if (record.failed) return { do: "nothing", why: "an earlier check failed" };
  if (!answer) return { do: "nothing", why: "the check gave no answer" };
  if (answer.answer === "due") return { do: "trash", path: record.old };
  if (answer.answer === "fail") return { do: "stop", reason: typeof answer.reason === "string" && answer.reason ? answer.reason : "The check failed." };
  if (answer.answer === "ok" || answer.answer === "none") return { do: "nothing", why: String(answer.answer) };
  return { do: "nothing", why: "the check gave an answer this app does not know" };
}

module.exports = { parseAnswer, decideMoveAction } satisfies Api;
export type Api = { parseAnswer: typeof parseAnswer; decideMoveAction: typeof decideMoveAction };
