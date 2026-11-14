// the status view's words come from the query, put in as text and never as markup, and
// so does the raw line of a step that failed without saying why, in a code block under
// them; the button (Try again, or Start the board) shows only for an error
(() => {
  const q = new URLSearchParams(location.search);
  const state = q.get("state") || "starting";
  document.getElementById("words")!.textContent = q.get("text") || "Starting the board";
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
})();
