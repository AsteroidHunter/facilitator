// the status view's words come from the query, put in as text and never as markup, and
// so does the raw line of a step that failed without saying why, in a code block under
// them; the button (Try again, or Start the board) shows only for an error. an error the
// app can report (report=1) shows "Report to developer" beside it: a press shows the
// report as the app will send it, with REPORT_WAIT seconds to cancel, then the app sends
// it itself and the page says whether it went, and why not
(() => {
  const q = new URLSearchParams(location.search);
  const state = q.get("state") || "starting";
  // the starting line has no motion beside it, so it ends with " ..." (a space and three periods; the space
  // is a no-break one, so the dots never wrap away from the words), and
  // it is set in the board's mono; a refusal's words are plain and read as they come
  const words = document.getElementById("words")!;
  const text = q.get("text") || "Starting the board";
  words.textContent = state === "starting" ? text + "\u00a0..." : text;
  if (state === "starting") words.classList.add("starting");
  const code = document.getElementById("code")!;
  code.textContent = q.get("code") || "";
  code.hidden = !code.textContent;
  const retry = document.getElementById("retry") as HTMLButtonElement;
  retry.textContent = q.get("button") || "Try again";
  retry.hidden = state !== "error";
  retry.addEventListener("click", () => {
    retry.disabled = true;
    window.facilitatorStatus.retry();
  });

  const REPORT_WAIT = 3;
  const WORDS = {
    title: "This report goes to the developer",
    counting: (n: number) => `Sending in ${n} second${n === 1 ? "" : "s"}`,
    cancel: "Cancel",
    sending: "Sending…",
    close: "Close",
    sent: "Report sent.",
    failed: (why: string) => `Report not sent: ${why}.`,
    none: "the app could not put the report together",
  };
  const LABELS: Record<string, string> = {
    step: "Where it failed", reason: "What you saw", error: "Error", lines: "Last lines",
    facilitator_version: "Facilitator version", macos_version: "macOS version",
  };
  if (state !== "error" || q.get("report") !== "1") return;
  const report = document.getElementById("report") as HTMLButtonElement;
  const sheet = document.getElementById("reportsheet")!;
  const body = document.getElementById("reportbody")!;
  const line = document.getElementById("reportline")!;
  const cancel = document.getElementById("reportcancel") as HTMLButtonElement;
  const done = document.getElementById("reportdone")!;
  document.getElementById("reporttitle")!.textContent = WORDS.title;
  report.hidden = false;
  let left = 0, timer = 0, phase = "idle";
  const show = (props: ReportPreview) =>
    Object.entries(props).map(([key, value]) => (key === "lines" ? `${LABELS[key] || key}:\n${value}` : `${LABELS[key] || key}: ${value}`)).join("\n");
  const close = () => {
    clearInterval(timer);
    phase = "idle";
    sheet.hidden = true;
    report.disabled = false;
  };
  const finish = (outcome: ReportOutcome | null) => {
    phase = "done";
    const ok = !!outcome && outcome.ok;
    line.textContent = ok ? WORDS.sent : WORDS.failed((outcome && outcome.error) || WORDS.none);
    done.textContent = line.textContent;
    cancel.textContent = WORDS.close;
    cancel.disabled = false;
    if (ok) report.hidden = true;
  };
  const tick = () => {
    left -= 1;
    if (left > 0) { line.textContent = WORDS.counting(left); return; }
    clearInterval(timer);
    phase = "sending";
    line.textContent = WORDS.sending;
    cancel.disabled = true;
    window.facilitatorStatus.reportSend().then(finish, () => finish(null));
  };
  report.addEventListener("click", async () => {
    if (phase !== "idle") return;
    report.disabled = true;
    done.textContent = "";
    const props = await window.facilitatorStatus.reportPreview().catch(() => null);
    if (!props) { done.textContent = WORDS.failed(WORDS.none); report.disabled = false; return; }
    body.textContent = show(props);
    left = REPORT_WAIT;
    phase = "counting";
    line.textContent = WORDS.counting(left);
    cancel.textContent = WORDS.cancel;
    cancel.disabled = false;
    sheet.hidden = false;
    timer = window.setInterval(tick, 1000);
  });
  cancel.addEventListener("click", () => { if (phase === "counting" || phase === "done") close(); });
})();
