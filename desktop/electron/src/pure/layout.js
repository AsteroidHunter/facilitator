// View > Import board layout (root S15): the owner's one-line export from chrome's
// console, filtered to the layout keys and nothing else. spotify tokens and text in
// progress are never among them
const PREFIXES = ["pos.", "size.", "hide.", "show.", "pane.", "activepage.", "tikview.", "minibox."];
const EXACT = ["bgcolor", "tocw", "composer.right", "composeformat", "homeopen", "activeproj",
  "magicrename.1", "layoutsync.1", "hideseed.1", "layoutvisibility.1"];

function isLayoutKey(key) {
  return typeof key === "string" && (PREFIXES.some(p => key.startsWith(p)) || EXACT.includes(key));
}

// the kept keys of an export, or an error; an empty result is an error too
function filterLayout(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { error: "not-json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "not-an-object" };
  const keys = {};
  for (const [key, value] of Object.entries(parsed))
    if (isLayoutKey(key) && typeof value === "string") keys[key] = value;
  if (!Object.keys(keys).length) return { error: "no-layout" };
  return { keys };
}

// the one script run in the page: every key of those families goes, the kept keys
// are written, and the count comes back
function importScript(keys) {
  return `(() => {
    const prefixes = ${JSON.stringify(PREFIXES)};
    const exact = ${JSON.stringify(EXACT)};
    const layout = k => prefixes.some(p => k.startsWith(p)) || exact.includes(k);
    for (const k of Object.keys(localStorage)) if (layout(k)) localStorage.removeItem(k);
    const kept = ${JSON.stringify(keys)};
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
    return Object.keys(kept).length;
  })()`;
}

module.exports = { PREFIXES, EXACT, isLayoutKey, filterLayout, importScript };
