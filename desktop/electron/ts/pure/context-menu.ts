// the right-click menu (root S8), built from electron's context-menu params, since
// electron shows none of its own: in a field, up to five spelling suggestions for a
// misspelled word, then Cut, Copy, Paste, Paste and Match Style and Select All; on
// a selection outside a field, Copy; on a web link, Copy Link. never Learn
// Spelling, which would write the Mac's own dictionary
function isWeb(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch (e) {
    return false;
  }
}

function contextMenuItems(params: ContextParams, actions: ContextActions): MenuItem[] {
  const items: MenuItem[] = [];
  const flags: ContextEditFlags = params.editFlags || {};
  if (params.isEditable) {
    if (params.misspelledWord) {
      const guesses = (params.dictionarySuggestions || []).slice(0, 5);
      if (guesses.length) {
        for (const word of guesses) items.push({ label: word, click: () => actions.replaceMisspelling(word) });
      } else {
        items.push({ label: "No Guesses Found", enabled: false });
      }
      items.push({ type: "separator" });
    }
    items.push(
      { role: "cut", enabled: !!flags.canCut },
      { role: "copy", enabled: !!flags.canCopy },
      { role: "paste", enabled: !!flags.canPaste },
      { role: "pasteAndMatchStyle", enabled: !!flags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: !!flags.canSelectAll },
    );
    return items;
  }
  if (params.selectionText && params.selectionText.trim()) items.push({ role: "copy", enabled: flags.canCopy !== false });
  if (params.linkURL && isWeb(params.linkURL))
    items.push({ label: "Copy Link", click: () => actions.copyLink(params.linkURL!) });
  return items;
}

module.exports = { contextMenuItems } satisfies Api;
export type Api = { contextMenuItems: typeof contextMenuItems };
