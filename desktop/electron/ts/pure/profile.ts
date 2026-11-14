// which folder holds the browser profile (root S15, S16), decided before anything
// reads a path: a test profile when a run asks for one, a refusal for a development
// launch without one, a throwaway profile for a test build started without its
// variables, and the person's own for the personal build, for a release build (baked
// layout "app", which names no checkout because it keeps its own board folder) and for
// Facilitator Uno (layout "uno", likewise; its own is the folder its start steps name,
// pure/uno.js)
function chooseProfile({ envProfile, isPackaged, bakedCheckout, layout }: { envProfile: string; isPackaged: boolean; bakedCheckout: string | null; layout?: Layout }): { kind: ProfileKind; dir?: string } {
  if (envProfile) return { kind: "test", dir: envProfile };
  if (!isPackaged) return { kind: "refuse" };
  if (layout === "app" || layout === "uno") return { kind: "default" };
  if (bakedCheckout === null || bakedCheckout === undefined) return { kind: "scratch" };
  return { kind: "default" };
}

// how the bundle keeps its board, from the text of facilitator-app.json: "app" for a
// release build (the board lives in the app's own folder), "uno" for Facilitator Uno
// (likewise, in Uno's own folder), "checkout" for a personal build (a cloned folder is
// baked in), null for a test build, a missing or unreadable file
function layoutOf(text: string | null): Layout {
  if (typeof text !== "string") return null;
  try {
    const baked = JSON.parse(text);
    if (!baked || typeof baked !== "object") return null;
    if (baked.layout === "app") return "app";
    if (baked.layout === "uno") return "uno";
    return typeof baked.checkout === "string" && baked.checkout ? "checkout" : null;
  } catch (e) {
    return null;
  }
}

// the checkout the bundle carries, from the text of facilitator-app.json; null when
// the file is missing, unreadable or names no folder (a test build)
function bakedCheckoutOf(text: string | null): string | null {
  if (typeof text !== "string") return null;
  try {
    const baked = JSON.parse(text);
    return baked && typeof baked.checkout === "string" && baked.checkout ? baked.checkout : null;
  } catch (e) {
    return null;
  }
}

module.exports = { chooseProfile, bakedCheckoutOf, layoutOf } satisfies Api;
export type Api = { chooseProfile: typeof chooseProfile; bakedCheckoutOf: typeof bakedCheckoutOf; layoutOf: typeof layoutOf };
