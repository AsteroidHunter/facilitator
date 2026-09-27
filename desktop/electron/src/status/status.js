// the status view's words come from the query, put in as text and never as markup;
// Try again shows only for an error
(() => {
  const q = new URLSearchParams(location.search);
  const state = q.get("state") || "starting";
  document.getElementById("words").textContent = q.get("text") || "Starting the board";
  const retry = document.getElementById("retry");
  retry.hidden = state !== "error";
  retry.addEventListener("click", () => {
    retry.disabled = true;
    window.facilitatorStatus.retry();
  });
})();
