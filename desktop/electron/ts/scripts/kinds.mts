// the kinds of build, one row each: the product name (the bundle's name and
// CFBundleName), the app ID (the helpers' IDs follow it, <id>.helper and
// <id>.helper.renderer and so on, as the packager names them), how the bundle is
// signed, the node inspect fuse, and what facilitator-app.json holds. test and owner
// are signed as they always were: one signature over the whole bundle, ad hoc or by
// the identity FACILITATOR_SIGN_IDENTITY names, with no hardened runtime. release is
// signed inside out with the hardened runtime and scripts/entitlements.plist
// (release.mjs), as Apple's notary service requires, under the app ID chosen for the
// app people download. apart from build.mjs, which runs a build as soon as it is
// loaded, so the unit tests can read the table
import path from "node:path";

export const KINDS: Record<BuildKindName, BuildKind> = {
  test: { kind: "test", name: "Facilitator", appId: "local.facilitator.app", signing: "plain", inspect: true,
          baked: "checkout" },
  owner: { kind: "owner", name: "Facilitator", appId: "local.facilitator.app", signing: "plain", inspect: false,
           baked: "checkout" },
  release: { kind: "release", name: "Facilitator", appId: "com.theonetrueakash.facilitator", signing: "hardened",
             inspect: false, baked: "layout" },
};

// facilitator-app.json for a build of a kind: a checkout (null for the test build) or,
// for a release, the layout of an installed app and no checkout at all; then the
// fingerprints of what it was built from (source.mjs)
export function bakedFor(kind: BuildKind, built: { source: string; packages: string | null }, checkout: string | null = null) {
  return kind.baked === "layout" ? { layout: "app", source: built.source, packages: built.packages }
                                 : { checkout, source: built.source, packages: built.packages };
}

// whether a build's facilitator-app.json is its kind's: no port, a source fingerprint,
// and the layout or a checkout (null, or an absolute path)
export function bakedMatches(kind: BuildKind, baked: Record<string, unknown>): boolean {
  if ("port" in baked || !/^[0-9a-f]{64}$/.test(typeof baked.source === "string" ? baked.source : "")) return false;
  if (kind.baked === "layout") return baked.layout === "app" && !("checkout" in baked);
  return baked.checkout === null || (typeof baked.checkout === "string" && path.isAbsolute(baked.checkout));
}
