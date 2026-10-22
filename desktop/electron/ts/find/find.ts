// the find field (Edit > Find): typing looks for the words on the board,
// Return steps to the next match and Shift+Return to the previous one (the board
// keeps Command+G for itself), Escape or the cross closes it. the count comes back
// from the board window's own find
(() => {
  const finder = window.facilitatorFind;
  const text = document.getElementById("text") as HTMLInputElement;
  const count = document.getElementById("count")!;
  const ask: (forward: boolean) => void = forward => finder.find(text.value, forward);
  text.addEventListener("input", () => {
    if (!text.value) count.textContent = "";
    ask(true);
  });
  document.getElementById("bar")!.addEventListener("submit", event => event.preventDefault());
  text.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      ask(!event.shiftKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finder.close();
    }
  });
  document.getElementById("next")!.addEventListener("click", () => ask(true));
  document.getElementById("previous")!.addEventListener("click", () => ask(false));
  document.getElementById("close")!.addEventListener("click", () => finder.close());
  finder.onResult(result => {
    if (!text.value) count.textContent = "";
    else if (!result.matches) count.textContent = "No matches";
    else count.textContent = `${result.active} of ${result.matches}`;
  });
  // opened again, the field holds the last words, selected, as chrome's does
  finder.onOpen(opened => {
    if (opened && typeof opened.text === "string" && opened.text && !text.value) text.value = opened.text;
    text.focus();
    text.select();
  });
})();
