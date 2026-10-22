// the error page's words for one of the guard's refusals (root S7): the guard's text,
// said once. when the same refusal comes back, after Try again or the guard's own
// calm try, a line says when that try was, so a press that changed nothing still
// shows it was made; and when the guard will try again by itself (again_in), a line
// says when. previous is the text of the refusal shown before, or null; clock turns
// a Date into the time of day as the Mac shows it
function refusalWords(event: GuardEvent, previous: string | null, now: Date, clock: (when: Date) => string): string {
  const text = (event && event.text) || "The board could not start.";
  const lines = [text];
  if (previous === text) lines.push(`Tried again at ${clock(now)}, with the same result.`);
  const again = event && Number(event.again_in);
  if (again > 0) lines.push(`The app tries again by itself at ${clock(new Date(now.getTime() + again * 1000))}.`);
  return lines.join("\n\n");
}

module.exports = { refusalWords } satisfies Api;
export type Api = { refusalWords: typeof refusalWords };
