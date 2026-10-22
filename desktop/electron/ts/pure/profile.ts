// which folder holds the browser profile (root S15, S16), decided before anything
// reads a path: a test profile when a run asks for one, a refusal for a development
// launch without one, a throwaway profile for a test build started without its
// variables, and electron's own default only for the owner build
function chooseProfile({ envProfile, isPackaged, bakedCheckout }: { envProfile: string; isPackaged: boolean; bakedCheckout: string | null }): { kind: ProfileKind; dir?: string } {
  if (envProfile) return { kind: "test", dir: envProfile };
  if (!isPackaged) return { kind: "refuse" };
  if (bakedCheckout === null || bakedCheckout === undefined) return { kind: "scratch" };
  return { kind: "default" };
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

module.exports = { chooseProfile, bakedCheckoutOf } satisfies Api;
export type Api = { chooseProfile: typeof chooseProfile; bakedCheckoutOf: typeof bakedCheckoutOf };
