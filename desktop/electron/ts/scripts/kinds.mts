// the kinds of build, one row each: the product name (the bundle's name and
// CFBundleName), the app ID (the helpers' IDs follow it, <id>.helper and
// <id>.helper.renderer and so on, as the packager names them), how the bundle is
// signed, the node inspect fuse, and what facilitator-app.json holds. test and uno are
// signed as they always were: one signature over the whole bundle, ad hoc or by the
// identity FACILITATOR_SIGN_IDENTITY names, with no hardened runtime. release is
// signed inside out with the hardened runtime and scripts/entitlements.plist
// (release.mjs), as Apple's notary service requires, under the app ID chosen for the
// app people download. uno is Facilitator Uno, the maintainer's own build laid out as a
// downloaded copy is: its own name and app ID, the board's Python and no board program
// (the board folder gets its program from the maintainer's checkout), and no checkout
// path baked. there is no kind for a build that bakes a checkout path: the build that
// did (the owner build) is gone, and the test build bakes {"checkout": null}. apart from
// build.mjs, which runs a build as soon as it is loaded, so the unit tests can read the table
import path from "node:path";

export const KINDS: Record<BuildKindName, BuildKind> = {
  test: { kind: "test", name: "Facilitator", appId: "local.facilitator.app", signing: "plain", inspect: true,
          baked: "checkout" },
  release: { kind: "release", name: "Facilitator", appId: "com.theonetrueakash.facilitator", signing: "hardened",
             inspect: false, baked: "layout" },
  uno: { kind: "uno", name: "Facilitator Uno", appId: "com.theonetrueakash.facilitator.uno", signing: "plain",
         inspect: false, baked: "uno" },
};

// facilitator-app.json for a build of a kind: no folder (null) for the test build, whose
// runs name theirs with FACILITATOR_APP_CHECKOUT; for a release, the layout of an
// installed app and no checkout at all; for uno, the uno layout and no checkout either;
// then the fingerprints of what it was built from (source.mjs)
export function bakedFor(kind: BuildKind, built: { source: string; packages: string | null }) {
  if (kind.baked === "layout") return { layout: "app", source: built.source, packages: built.packages };
  if (kind.baked === "uno") return { layout: "uno", source: built.source, packages: built.packages };
  return { checkout: null, source: built.source, packages: built.packages };
}

// whether a build's facilitator-app.json is its kind's: no port, a source fingerprint,
// and the layout (with no checkout key) or, for the test build, a checkout of null
export function bakedMatches(kind: BuildKind, baked: Record<string, unknown>): boolean {
  if ("port" in baked || !/^[0-9a-f]{64}$/.test(typeof baked.source === "string" ? baked.source : "")) return false;
  if (kind.baked === "layout") return baked.layout === "app" && !("checkout" in baked);
  if (kind.baked === "uno") return baked.layout === "uno" && !("checkout" in baked);
  return baked.checkout === null;
}

// the folders a build of a kind carries beside the archive, copied in after packaging:
// a release carries the board's Python and the board's program, uno the Python alone,
// test neither; every kind carries Node, whose licence and pin are in
// Resources/node and whose program is in Contents/Helpers (node.mjs), since every kind
// runs agents
export function carried(kind: BuildKind): CarriedFolder[] {
  if (kind.baked === "layout") return ["python", "board", "node"];
  if (kind.baked === "uno") return ["python", "node"];
  return ["node"];
}

// where an install puts a kind's app in a folder, and the copy staged beside it first
// (.<name>.app.new, which is no bundle)
export const installedIn: (folder: string, kind: BuildKind) => string = (folder, kind) => path.join(folder, `${kind.name}.app`);
export const stagedIn: (folder: string, kind: BuildKind) => string = (folder, kind) => path.join(folder, `.${kind.name}.app.new`);

// the kind the standalone stage and switch install: Uno, the only one that is installed,
// whether or not --kind uno says so
export function installKindFrom(argv: string[]): BuildKind {
  const at = argv.indexOf("--kind");
  if (at < 0 || argv[at + 1] === "uno") return KINDS.uno;
  throw new Error("--kind must be uno");
}
