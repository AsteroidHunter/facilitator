# desktop/electron: Facilitator

The board in a Mac app of its own, drawn by Electron (Chromium), named Facilitator
(`local.facilitator.app` for the test build; the release build people download is
`com.theonetrueakash.facilitator`; Facilitator Uno, the build of the maintainer's own
Mac, is `com.theonetrueakash.facilitator.uno`). The app owns the board, as an app that needs a background
server owns it: it starts the board's server through the board guard
(`../shared/board_guard.py`, with `--own-board`) using the board folder's own
`data/.venv/bin/python3`, or takes over a board already running, shows "Starting the
board" until the board is usable, then the board's own pages from the board's own
server at `http://127.0.0.1:<port>/`. What both apps share, the board folder, the
port, the guard, the fixtures and the probes, is in `../shared/README.md`.

## Building

    npm --prefix desktop/electron ci --ignore-scripts
    npm --prefix desktop/electron run fetch-electron     # the pinned Electron, into .cache/electron
    npm --prefix desktop/electron run build:test         # out/test/Facilitator.app
    npm --prefix desktop/electron run build:release [-- --arch arm64|x64]
                                                         # out/release-<arch>/Facilitator.app
    npm --prefix desktop/electron run release [-- --arch arm64|x64] [--app <Facilitator.app>]
                                                         # out/dist-<arch>/: disk image, zip, update file
    npm --prefix desktop/electron run build:uno [-- --install <folder>]
                                                         # out/uno/Facilitator Uno.app
    node desktop/electron/scripts/build.mjs stage|switch <folder> [--kind uno]
                                                         # the two halves of --install
    node desktop/electron/scripts/source.mjs             # this checkout's fingerprints

The worktree needs its own `data/.venv` first (`../shared/README.md`, Fixtures). The
app's version is the board's label when the app was last built: the label on its
home page (`app/index.html`, `npversion`), which the build stamps into the packaged
app's `package.json`, so the version in `desktop/electron/package.json` and its
lockfile does not have to follow it. An update that changes only the label does not
rebuild the app, so the installed app keeps the label of its last build (in About,
Get Info, the launch log line and `TERM_PROGRAM_VERSION`). The test build bakes
`{"checkout": null}` into `Contents/Resources/facilitator-app.json`, and a test run
names its board folder with `FACILITATOR_APP_CHECKOUT` beside a test profile. No build
bakes a folder into the app: a cloned folder builds no app of its own, and the only
build that is installed on a person's Mac besides the downloaded app is Facilitator Uno
(below). Every build bakes into `facilitator-app.json` the
fingerprints of what it was built from (`scripts/source.mjs`): `source`, one sha256
over the archive's `package.json` and `src/`, the build scripts, the guard, the
terminal's page, the usable probe, the icon scripts, the board's two images the
icon and the menu bar item are made from, and the board's Python requirements; and `packages`, the lockfile's. The board's
version label is left out, and so is the version in `package.json` and the lockfile,
so a board that only changed brings no rebuild. No build bakes a port:
the app reads the board's `data/run.config.json` at every launch, as `facilitator run`
leaves it. Each kind of build (test, release, uno) takes its name, app ID, signing
and inspect fuse from one table, `scripts/kinds.mjs`. The test and Uno builds are signed ad hoc, or, when `FACILITATOR_SIGN_IDENTITY` names a
code signing certificate (a self-signed "Facilitator Local" in the login keychain,
made once in Keychain Access), with that identity, so macOS keeps its answers (the
folders, the login item) across rebuilds; nothing depends on it. Each build is
checked: the signature (ad hoc, or by that identity), no hardened runtime (the release build requires it instead, below), no quarantine, the fuses, the
plist (with the texts macOS shows for Apple Events from the terminal's programs and
for the Desktop, Documents and Downloads folders), the version Electron reports
(the archive's `package.json`) against the board's, the icon (made again from
`app/assets/m-icon-mac-1024.png` when that is newer), the menu bar item's two template
images beside the archive (`trayTemplate.png` and `@2x`, made by
`../shared/icon/make_tray.py` from `app/assets/m-splash-squid.png` when that is
newer), the archive holding only `package.json` and `src/`, the status page beside it,
the terminal's page (`Resources/terminal/`, byte for byte `../shared/terminal`) and
node-pty's runtime files (`Resources/node-pty/`: `lib/`, the darwin-arm64 prebuild,
its license) beside it with `spawn-helper` executable, and no file the board writes
anywhere in the bundle. node-pty 1.1.0 is published with `spawn-helper` lacking its
execute bit; `node scripts/pty.mjs` sets it in `node_modules` (the unit tests run it
first), and the build sets it in the bundle.

### The release build

`build:release` makes the app people download, for one chip at a time (`--arch arm64`,
the default, or `--arch x64`; `fetch-electron -- --arch x64` fetches the Intel Electron
into the same cache without unpacking it). It is packaged like the test build, under
the app ID `com.theonetrueakash.facilitator` (the helpers' IDs follow it), with the
inspect fuse off as in the Uno build, and carries two folders beside the archive,
copied in with `ditto` after packaging (the packager's own copy of extra resources
turns relative links into absolute ones, and Python's `bin/` is made of links):

- `Resources/python/`: python-build-standalone 3.14 `install_only_stripped` for the chip,
  pinned by file name and SHA-256 in `scripts/python.mjs` (the sums are the ones in that
  release's own `SHA256SUMS`; the download lands in `.cache/python/` and is refused when
  the hash differs). The board's libraries from `app/requirements.txt` are installed into
  it with `uv pip install --require-hashes` for the chip's platform (uv comes from PATH,
  else `~/.local/bin` or `~/.cargo/bin`; its cache is `.cache/uv/`), and every `.py` is
  compiled with `unchecked-hash` pycs, so Python never writes into the signed bundle. The
  Intel copy uses `scripts/requirements-x64.txt` instead: cryptography 49 and later have
  no macOS Intel wheel, so it carries 48.0.1 (universal2 wheel, thinned to the Intel half);
  a unit test fails when any other line of the two files differs. A chip other than this
  Mac's is compiled by this Mac's own copy of the same pinned build
  (`out/staging/python-tool-<chip>/`).
- `Resources/board/`: the board's program from `git ls-files` (the launchers,
  `install.sh`, `uninstall.sh`, the two notice files, `app/` without `tests/` and `ts/`,
  and `.agents/`), with `program.json`: `{"layout": "app", "version", "files":
  {path: sha256}}`.
- `Resources/python.json`: the Python's fingerprint list, `{"version", "files": {path:
  sha256}, "links": {path: target}}`, by path inside `python/` (`pythonList` in
  `scripts/python.mjs`). The signing step writes it from the signed files, since
  signing rewrites every Mach-O file in `python/`; a link that leaves `python/` stops
  the build.

At each start a release build lays out its board folder, `~/Library/Application
Support/Facilitator/board` (`ts/board-folder.ts`): the program is copied in when the
folder's `program.json` differs from the bundle's, and the Python is copied beside it,
into `~/Library/Application Support/Facilitator/python`, when that copy's `python.json`
differs from the bundle's (staged in `.python-new`, every file checked against the list
before and after it is written, modes and links kept, swapped in whole, the list written
last, so a copy cut off half way is made again). A board that answers is stopped first
with the folder's own command, once for either change. The board's `data/.venv` is made
from the copy (`--system-site-packages`), and made again whenever the copy is replaced,
since its `pyvenv.cfg` names the same folder before and after. The command, the board
and its operator all run on that venv, so they keep working after the app is dragged to
the Trash, and `facilitator cleanup` runs on it to take the rest away (`docs/install.md`,
Uninstalling). The copy is a stopgap, meant to be simplified later. Only the lists are
compared at start, not the files, as for the program.

`facilitator-app.json` holds `{"layout": "app", source, packages}` and no checkout. The
build is signed inside out with the hardened runtime by `@electron/osx-sign` (pinned in
`package.json`), ad hoc unless `FACILITATOR_SIGN_IDENTITY` names an identity
(`FACILITATOR_SIGN_KEYCHAIN` names its keychain when it is not on the search list):
every Mach-O file on its own, from the deepest out, never with `--deep`. The Python's
Mach-O files are signed first, with the same `codesign` arguments osx-sign gives each
file (`signPython` in `scripts/release.mjs`), then `Resources/python.json` is written,
then osx-sign signs everything else and leaves `python/` alone, so the app's own seal,
made last, holds the list. Files that are
not Mach-O code (the archive, pictures, Python's bytecode) are left to the bundle's
seal, so no signature is written into their extended attributes. The app and its
helpers carry `scripts/entitlements.plist`: `com.apple.security.cs.allow-jit` (V8) and
`com.apple.security.automation.apple-events` (the folder picker's `osascript`, and
programs in the terminal). Every other Mach-O file carries none, and
`com.apple.security.get-task-allow`, which Apple's notary service refuses, is never set.
A secure timestamp goes with a Developer ID signature only.

A signature with no Team ID (ad hoc, or a local or throwaway certificate) cannot load
compiled code under the hardened runtime's library validation, which accepts only
code "signed by Apple or signed with the same Team ID as the main executable" (Apple,
Disable Library Validation Entitlement): the bundled Python starts, but refuses every
compiled module it opens later ("mapping process and mapped file (non-platform) have
different Team IDs"), and the app's own process and helpers would refuse node-pty's
module and Chromium's graphics libraries the same way. Such a stand-in build therefore
also carries `com.apple.security.cs.disable-library-validation` on the app, its helpers
and `python3.14`, for testing only. Any identity not named `Developer ID Application:
...` in full is treated as a stand-in. A build whose signature has a Team ID must not
carry the exception, and its check fails if it does.

The release build's checks add: the hardened runtime and the release ID on the
bundle; every helper's ID following it; every Mach-O file verifying on its own with the
hardened runtime; the entitlements above on each file; the Electron binary and every
Mach-O file in `python/` for the asked chip alone (`lipo -archs`); the bundled Python
importing the board's libraries and signing with the push key's curve (the Intel copy
under Rosetta, or the line says the run was skipped); after that run, the bundle's file
inventory unchanged; `python/` the staged one (its Mach-O files by name, since signing
rewrites them, the rest byte for byte); `python.json` listing `python/` exactly as it
is after signing (also checked by `release.mjs`'s verify step); and `board/` holding exactly the tracked
program files, with the manifest's hashes and git's modes. A release build is never
opened by the build; `out/release-<arch>/checked.json` records the checks.

### The Uno build

`build:uno` makes `out/uno/Facilitator Uno.app` for this Mac's chip (it takes no
`--arch`): the release build's packaging under the `uno` row's name and app ID, the
board's Python in `Resources/python`, no `Resources/board`, `{"layout": "uno", source,
packages}` baked with no checkout, and the inspect fuse off. It is signed with one
signature over the whole bundle (ad hoc, or with the identity `FACILITATOR_SIGN_IDENTITY`
names) and checked as the test build is, plus the release build's Python checks.

`--install <folder>` (`/Applications` on the maintainer's Mac; `facilitator app install`
on a Uno board passes it) installs the checked copy there, and refuses while Facilitator
Uno runs from that folder. The install is two steps: `stage` copies the checked copy whole
with `ditto` beside the installed one (`.Facilitator Uno.app.new`, which is no bundle)
and compares it file by file with the checked one; `switch`, once nothing runs from the
installed copy, renames that aside, renames the staged one into its place and removes the
old. `node desktop/electron/scripts/build.mjs stage|switch <folder>` runs the two halves
apart, as `facilitator restart` does with the running copy closed between them; the kind
is Uno's, and `--kind uno` says so.

### Setting up Facilitator Uno

Facilitator Uno is the app a developer runs on their own Mac: it is laid out as a
downloaded copy is, under its own name, app ID and folder
(`~/Library/Application Support/Facilitator Uno`), and its board's program is copied in
from a cloned folder after each merge. An account has one Uno board. A cloned folder
set up with `./install.sh --dev` builds no app of its own: there `facilitator app
install` does nothing, and `facilitator run` says to set up Uno. To set it up once, from
the cloned folder, after quitting any Facilitator app that shows its board:

1. With the packages and Electron in place (the first two lines under Building),
   `npm --prefix desktop/electron run build:uno -- --install /Applications` builds Uno and
   puts it in `/Applications`. Do not open it yet: until its board is set up it shows
   "Facilitator Uno isn't set up yet." and starts no board.
2. `./facilitator _uno-program --first` lays out Uno's board folder,
   `~/Library/Application Support/Facilitator Uno/board`, writes its `uno.json` (which
   names this folder) and copies the program in.
3. `"$HOME/Library/Application Support/Facilitator Uno/board/facilitator-command" _move-from "$PWD"`
   stops this folder's board, copies its cards and settings into Uno's board and checks
   every file, and points the `facilitator` command and the agent skill links at Uno's
   board. This folder's `data/` stays where it is as a second copy, with a marker that
   says the board moved; nothing writes to it again.
4. So that each merge, commit and checkout copies the program in, add `post-merge`,
   `post-commit` and `post-checkout` hooks to this folder's `.git/hooks` (they are not
   tracked, so they stay on this Mac) that run `"$top/facilitator" _uno-program` when
   `git rev-parse --show-toplevel` is this folder, and do nothing in a worktree. The
   command does nothing anywhere but the folder `uno.json` names.
5. Open `/Applications/Facilitator Uno.app`.

From then on `facilitator restart` and `facilitator app restart` on Uno's board build
Uno again from this folder when its code changed, and `facilitator update` there says it
has nothing to update.

The earlier "owner" build, which baked a cloned folder into the app and installed it in
the person's own Applications folder, no longer exists. In a cloned folder that is a developer's install,
`facilitator app install` prints nothing, builds nothing and changes nothing; in any
other cloned folder it downloads the release app and moves the board in. An app that
build left behind keeps running its own code until it is removed, and `facilitator
uninstall` in that cloned folder still removes it, with the build files it made there
(`node_modules`, `.cache`, `out`).

### Releasing

`npm --prefix desktop/electron run release -- --arch arm64|x64` (`scripts/release.mjs`)
makes every file of a release for one chip, from the release build in
`out/release-<arch>/`, or from the app `--app` names (an unsigned build from another
machine, for example). It refuses an app that is not a release build for that chip,
copies it into `out/dist-<arch>/`, and runs these steps in Apple's order, each printing
one JSON line:

1. sign the copy as above, and verify it (`codesign --verify --deep --strict`, the
   checks of a hardened signature);
2. the disk image: dmgbuild 1.6.7 with ds-store and mac-alias (`scripts/requirements-dmg.txt`,
   wheels pinned by SHA-256), installed with uv into an environment made from the pinned
   Python of this Mac's chip, writes the window's layout into the image itself and
   attaches the image only where Finder does not show it (`hdiutil -nobrowse`), so
   nothing opens on screen. Volume "Facilitator", the app on the left, a link to
   `/Applications` on the right, the app's icon as the volume's, and a background the
   script draws (a pale ground, so the black names Finder writes under icons on a
   background picture read in Light and Dark Mode, and one grey arrow). Then
   `hdiutil verify`, and the image attached read only to check it holds the very app
   just signed, the link, its background and its layout;
3. sign the disk image (with an identity only);
4. notarize: `xcrun notarytool submit <dmg> --key --key-id --issuer --wait`, when
   `FACILITATOR_NOTARY_KEY` (an App Store Connect API key file), `FACILITATOR_NOTARY_KEY_ID`
   and `FACILITATOR_NOTARY_ISSUER` are all set and an identity is given; a rejection
   prints the service's log;
5. `xcrun stapler staple` the disk image and the app (the service makes a ticket for the
   image and for each file in it);
6. zip the stapled app with `ditto -c -k --keepParent` (a zip cannot be stapled), and
   unpack the zip again with `ditto` to check it holds the signed app alone;
7. Gatekeeper's checks: `spctl` on the disk image and the app, and
   `xcrun stapler validate` on both (only after notarization: Gatekeeper refuses any
   build Apple has not notarized);
8. the update file, in Squirrel.Mac's static JSON form: `{"currentRelease": V,
   "releases": [{"version": V, "updateTo": {"version", "url", "name": "vV", "notes": "",
   "pub_date"}}]}`, the URL being the chip's zip on the release tagged `updates`.

A missing credential skips its steps with a line saying why; no credential is ever
printed. The files, for version V:

| File | For |
| --- | --- |
| `Facilitator.dmg` (Apple silicon), `Facilitator-intel.dmg` (Intel) | people downloading the app, from the version's own release (tag `vV`); the README links to `releases/latest/download/<name>`, which GitHub serves only for a fixed name |
| `Facilitator-V.dmg`, `Facilitator-V-intel.dmg` | the same two files under versioned names, in the same release; the board's own app download (`app/app_download.py`) finds the image by them |
| `Facilitator-darwin-arm64.zip`, `Facilitator-darwin-x64.zip` | the app's updater, from the release tagged `updates` |
| `Facilitator-darwin-arm64.json`, `Facilitator-darwin-x64.json` | the update file the updater reads, from the release tagged `updates` |

The zips and the update files keep their names from one version to the next: the
release tagged `updates` is a pre-release apart from the releases people download
from, and each release replaces the four files on it, zips first and update files
last. The names, the repository (`AsteroidHunter/facilitator`), the version's tag
(`vV`), the tag `updates` and the address the updater's files are fetched from
(`.../releases/download/updates/<file>`) are in `app/release-feed.json`, with
`{version}`, `{arch}`, `{suffix}` (empty for Apple silicon, `-intel` for Intel),
`{repository}`, `{update_tag}` and `{file}` to fill in. It sits in `app/` so the
board, which travels in the app's program copy, reads the same file.

### Releasing on GitHub

`.github/workflows/release.yml` makes a release on GitHub's macOS runners. Nothing in it
has run yet. It starts two ways.

A real release: push a tag `vMAJOR.MINOR.PATCH` on a commit a release key signed. Two
approvals in the `release` environment.

1. `check` runs `facilitator _release-check <commit> --tag <tag>`: the signature is judged
   as `facilitator update` judges one (`newest_signed`), against the signers list in the
   previous `v*` tag's commit (the first release: the commit's first parent), and the tag
   must equal the version label in `app/index.html`.
2. `sign` waits for the first approval. It then makes the icon and the menu bar images
   once (`build:images`), builds both chips with no identity side by side (each chip has
   staging, setup, board, packager and output folders of its own; every log line carries
   its chip), puts the certificate in a temporary keychain, runs `release` for both chips
   side by side in the one step (sign, disk image, notarize, staple, zip, Gatekeeper's
   checks, update file; log lines tagged with the chip, the step failing when either chip
   fails), and removes the keychain. It uploads the four update files to a staging draft release
   (`staging-<run id>`) and makes a draft release for the tag with the two disk images (each under a fixed name and a
   versioned name) and empty notes. The hashes of the four update files leave the job as a job output.
3. `intel-check` downloads only the signed Intel zip from the staging draft, checks it
   against its hash from those hashes, unpacks it on an Intel runner and runs `spctl`, the
   bundled Python's import check and the start check. The deep `codesign` verify and
   `stapler validate` are not repeated there: `sign` has run both on the app this zip was made from.
4. `feed` (tag pushes only) waits for the second approval, the one that makes installed
   apps update, and runs `.github/scripts/replace_updates.py`: the two zips together, each
   uploaded as `<name>.new.zip`, downloaded from its public address and compared with the
   build's SHA-256, the old zip deleted and the new one renamed into its name at once (the
   rename is retried; if it still fails the new file is uploaded under the name directly,
   and if that fails the previous file is put back), then compared again; only then the
   same for the two update files, together. No public address is asked before a file's
   swap: GitHub's API digest tells which files are in place already, and the old copy kept
   to put back is downloaded by its asset id. It makes the pre-release tagged `updates` the first time.
   GitHub gives a download address's last answer again for a while, whatever happens to
   the file (a 404 for about a minute, a file's link for about two), so each comparison
   asks the public address again for up to five minutes, 15 seconds apart. A
   failure before the first zip is swapped leaves all four files as they were; a failure
   after it can leave an update file naming a zip newer than its version, until "Re-run
   failed jobs" runs `feed` again from the same files, skipping each file whose address
   already holds the build's SHA-256 (by GitHub's digest) and serves it.
5. `cleanup` deletes the staging draft when `feed` succeeded or did not run (a practice
   run, or a run that stopped before it); a failed or cancelled `feed` keeps it for a
   re-run. A later run's `sign` deletes `staging-` drafts older than 14 days. Publishing
   the draft release is a separate, manual step.

A practice run: "Run workflow" on a branch. The same `check`, `sign` (the first approval)
and `intel-check`, but the disk images go to a draft release named
`practice-<version>-run<number>` (seen only by people with write access; its tag is made
only if a draft is published, which a practice draft should never be), and the run's
summary says so. `feed` does not run, and the script refuses any event but a tag push, so
the `updates` release is never read or changed. A failed signature check is a warning in a
practice run. Delete the practice draft afterwards.

No build output is a workflow artifact: anyone signed in to GitHub can download the
artifacts of a public repository. The files pass between jobs through the staging draft,
which only people with write access see. The token that can change releases is passed
only to the steps that write a release; no checkout keeps credentials.

GitHub adds its own two "Source code" links (zip and tar of the tagged commit) to every
release page; they cannot be removed, so a release page shows those two beside the
disk images.

Set up by hand, once, on GitHub (never on the board; set the secrets from a terminal with
`gh secret set --env release`):

- an environment named `release` with the maintainer as required reviewer (both approvals
  use it); if it limits deployment branches and tags, allow `v*` tags and the branch a
  practice run starts from;
- the environment's six secrets: `FACILITATOR_CERT_P12_BASE64` (the Developer ID
  Application certificate and key as a `.p12`, base64), `FACILITATOR_CERT_PASSWORD` (its
  password), `FACILITATOR_KEYCHAIN_PASSWORD` (a new random password for the temporary
  keychain), `FACILITATOR_NOTARY_KEY` (the text of the App Store Connect API key,
  `AuthKey_<id>.p8`), `FACILITATOR_NOTARY_KEY_ID` and `FACILITATOR_NOTARY_ISSUER`.

The maintainer's signing key is already listed in `app/update-signers`; no key line is
needed.

Not provable before the first run: that GitHub's runner trusts the certificate's chain
with only this keychain added; Apple's notarization from a runner; that the Intel
runner's `spctl` accepts the unpacked zip; that a draft release accepts uploads and
downloads through the API as `staging.py` makes them; `gh release
create --draft --target` with a tag that does not exist; the release asset rename keeping
the file's content type; the repository's name in `app/release-feed.json` matching
`GITHUB_REPOSITORY` in case; and the hardened runtime running the app (phase 2's deferred
app run). `actionlint`, with `shellcheck`, finds nothing in the workflow but the
intended word splitting of the keychain list.

### A stand-in identity for tests

Some proofs need a signature by a certificate rather than ad hoc (an update is accepted
only when it is signed like the running app, which an ad hoc signature cannot show).
Make a throwaway identity in a keychain of its own, use it, and delete it; never a
personal keychain or identity. codesign does not use an untrusted self-signed identity
unless its keychain is on the search list, so the keychain goes on the list only for
the run, and the list is put back as it was (trusting the certificate instead would
change the account's trust settings, and macOS asks for the password on screen):

    dir=$(mktemp -d "$PWD/desktop/electron/out/stand-in.XXXXXX")     # mode 700
    cd "$dir"
    /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=Facilitator Stand-in" \
      -keyout key.pem -out cert.pem -config <(printf '[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n')
    /usr/bin/openssl rand -hex 24 > pass
    /usr/bin/openssl pkcs12 -export -inkey key.pem -in cert.pem -name "Facilitator Stand-in" -out id.p12 -passout file:pass
    saved=$(security list-keychains -d user | xargs)                  # the search list as it is
    security create-keychain -p "$(cat pass)" "$dir/stand-in.keychain-db"
    security list-keychains -d user -s $saved                         # in case creating it added it
    security set-keychain-settings "$dir/stand-in.keychain-db"
    security unlock-keychain -p "$(cat pass)" "$dir/stand-in.keychain-db"
    security import id.p12 -k "$dir/stand-in.keychain-db" -P "$(cat pass)" -T /usr/bin/codesign
    security set-key-partition-list -S apple-tool:,apple: -s -k "$(cat pass)" "$dir/stand-in.keychain-db"
    hash=$(security find-identity -p codesigning "$dir/stand-in.keychain-db" | awk '/Facilitator Stand-in/ {print $2; exit}')
    cd - >/dev/null
    trap 'security list-keychains -d user -s $saved' EXIT
    security list-keychains -d user -s $saved "$dir/stand-in.keychain-db"
    FACILITATOR_SIGN_IDENTITY=$hash FACILITATOR_SIGN_KEYCHAIN="$dir/stand-in.keychain-db" \
      npm --prefix desktop/electron run release -- --arch arm64
    security list-keychains -d user -s $saved; trap - EXIT
    security delete-keychain "$dir/stand-in.keychain-db"; rm -rf "$dir"

The identity is named by its hash; it has no Team ID, so the build carries the
stand-in exception above, and notarization is skipped.

## Editing the code

The app's code is written in TypeScript in `ts/`, the same tree as `src/`
(`ts/main.ts` for `src/main.js`), with `ts/scripts/*.mts` for `scripts/*.mjs` and
`ts/measure/hook.mts` for `measure/hook.mjs`. Each JavaScript file is its source with
the types deleted, committed beside it, so a build, a launch and `facilitator restart`
need no TypeScript, and the archive leaves `ts/` out. Edit the source, then
`./facilitator node tools/typescript/build.mts` writes the JavaScript and
`./facilitator node tools/typescript/check.mts` checks it (`tools/typescript/README.md`). The unit
tests are TypeScript too (`tests/unit/*.test.cts`), which Node runs as they are, and so
are the driver tests and their helpers (`tests/*.test.cts`, `tests/helpers/*.cts`).

## Owning the board

- Opening the app brings the board up: the guard starts it, or adopts the one already
  running from this folder (`facilitator run`, a Terminal start, or an
  earlier launch that crashed) as it is, with no restart, no claim dropped and no
  message sent twice. When the board's pair is held by another program or another
  folder's board, the board moves to the next free pair and `run.config.json` says
  so, as `facilitator run` does, and the window follows it; a board of this folder's
  running on another pair is adopted there. A run that names its port
  (`FACILITATOR_APP_PORT`, agent runs) is refused instead, as before.
- Closing the window (Command+W, the red button) hides it and keeps the page; the
  board, the phone link, the agent door and listening agents are untouched.
- Quit (the app menu, the Dock, the menu bar item, or a logout, restart or shutdown)
  stops the board, adopted or started, with one SIGTERM, and frees both ports. Before
  that it may ask, in this order: the terminal's "terminate running processes?";
  "Quit Facilitator?" when an agent listens on a project or holds a card ("Quitting
  also stops the agents this app started, and the board. Agents listening on N projects
  lose the board, and your phone can't reach it until you open Facilitator again.", Quit or Cancel, with "Don't ask again", which
  the profile keeps); and the page's "Leave site?". `facilitator stop` asks the first
  and the last, never the agents one; a logout, restart or shutdown never asks the
  agents one; a SIGTERM or SIGINT asks none. Any Cancel keeps everything running.
  The phone link is left as it is.
- The app dying (a crash, Force Quit, SIGKILL) leaves the board running, so the
  phone and the agents keep it; the next launch adopts it.
- `facilitator restart` while the app runs asks the app's guard to restart the board,
  which comes back as the app's own. Before that, on a Facilitator Uno board, when the
  app's own code in the cloned folder the board's `uno.json` names (the fingerprinted
  files) differs from what the installed copy was built from, it builds Facilitator Uno
  again (`npm ci` and the Electron download first only when the lockfile changed), stages
  it beside the installed one, asks the
  running copy to close and leave the board running (SIGINFO to its guard; the app
  asks what a quit asks, a job in its terminal or unsaved file work, never the agents
  question, then detaches the guard, which leaves the board as a crash does), puts
  the new copy in place and opens it in the background (`open -g`), where it takes
  the running board over. The new copy starts as the old window was, shown or
  closed, without making itself the active app (the old copy notes it in the
  profile's `replaced.json`); a window that was in full screen comes back out of it.
  The board, the phone link and listening agents keep running through it; the app is
  gone for a second or two. Nothing is rebuilt or relaunched when the app did not
  change. A change only to the terminal's page goes the same way: the page is sealed
  in the app's signature, so changing it in place would make macOS see a damaged
  app, and a reload would clear the terminal's screens and their scrollback. If the
  new copy does not open, the board keeps running and the command says how to open
  the app. `facilitator app restart` does the same by hand, and opens the app again
  even when nothing changed; both refuse in the app's own terminal, which closing
  the app would end. In a cloned folder, which builds no app, `facilitator restart`
  leaves the app as it is and `facilitator app restart` only closes the recorded copy
  and opens it again. The board's own update question ("Update Facilitator?", Yes)
  runs `facilitator update` from the board's server, and its restart is this one:
  through the app's guard, so no Chrome window is opened or asked about, and the
  board's page in the window reloads itself onto the new version once the new server
  answers. `facilitator stop` asks the app to quit
  (`facilitator stop` in the app's own terminal refuses, since it would end that
  shell). A board an older `facilitator stop` stopped shows "The board was stopped."
  with Start the board.
- Open at Login, in the app menu and the menu bar item: the person's own copy turns
  it on once, at its first launch, and starts without a window when macOS opened it
  at login; a Dock click, `open -a` or the menu bar item's Open Facilitator shows it.
  While macOS waits for approval the item reads "Allow Facilitator in System
  Settings" and opens the Login Items pane. Test and scratch runs never register.
- The Dock icon stays, and a menu bar item, the board's squid, shows the board's
  state ("Board running on port N", "Starting the board", "The board was stopped",
  "The board could not start") with Open Facilitator, Open at Login and Quit
  Facilitator.
- The guard writes `data/desktop-app.json`, which `facilitator run`, `restart`,
  `stop` and `status` and the agents' skill helper read to find the app.

## What the app does beyond showing the board

- View > Show Terminal (Command+J, which the board leaves alone): a terminal panel
  sliding up from under the bottom of the window, over the board, with a real shell per project:
  the account's login shell (`-l`) in a pseudo terminal (node-pty), opened in the
  folder of the project the board shows, drawn by xterm.js
  (`../shared/terminal`). Showing a project for the first time with the panel up
  starts its shell; switching projects on the board switches the panel to that
  project's tabs. In the terminal: Command+T new tab, Command+W close tab, Command+K
  clear to start, Shift+Command+] and [ or Control+Tab step tabs, Command+1 to 9 pick
  one, Command+= - 0 text size, Command+J hide; copy, paste and select as in any
  page; drag the panel's top edge to resize it (kept in the profile). The Shell menu
  shows the same items.
- The panel is the board's glass. It is 95 in a hundred of the window's width, in its
  middle, at the conversation card's 7-point corner, and its foot runs on 14 points
  below the window's, out of view, so only its top corners show. Opening, it slides
  up from under the window's foot; closing, it slides back down and is put away, each
  on the magic box's zoom (300 ms on `cubic-bezier(0.25, 1, 0.5, 1)`, turned round in
  the time it had spent), and with Reduce motion it fades in or out where it stands
  over 160 ms instead, as the box does. While it is up the board behind it is dimmed
  as the expanded magic box dims it (`#mbshade`: the board's ink at 24 percent, by its
  strength), coming up as the panel slides up and going as it slides down, set at
  every frame from the same point of the curve (a plain fade with Reduce motion). The
  shade is a clear view of its own between the board's page and the panel's, so the
  board never hears a press on it, and a click on it closes the panel and leaves its
  shells running, as a click on the box's shade puts the box back. Its view is clear: the page draws the glass's
  white face, grain, lighting and rims, and the board's own page blurs what lies under
  the panel with the glass's blur, saturation and outer shadow, through the board
  window's preload (`src/board/board-preload.js`, one element of its own name outside
  the page's body, which takes no pointer). There is no bar: the tabs are the
  board's glass pills, the plus one of its glass circles. The magic box's red cross
  at the top right hides the panel; its green button at the top left expands it to
  nine tenths of the window's height at the same width, its foot still out of view,
  and puts it back, on the same zoom (with no travel under Reduce motion), the shells
  resized once as it lands. Hiding it puts it back to its own height. The shells'
  screens stop 14 points above the panel's foot, so no line runs under the window's.
  The shells' text is Berkeley Mono where the Mac has it
  installed (under its family name, `Berkeley Mono` or `TX-02`), else IBM Plex Mono,
  the board's mono. No copy of Berkeley Mono is in the app: its maker's licences let
  the person use an installed copy in their terminals and let no app carry it. A shell that exits cleanly closes its tab, and the last tab
  closing hides the panel. Closing a tab whose shell runs a job, or quitting while
  any does, asks first as Terminal.app does ("Do you want to terminate running
  processes...", Terminate or Cancel); quitting ends every shell (SIGHUP, then
  SIGKILL after 2 s), and a SIGTERM or SIGINT sent to the app quits it without
  asking, as a Mac app sent one does. The shells live in the main process and speak to the page
  only over Electron's IPC from that one view: no port, no route, nothing on the
  board's server; the folders come from the board's own `GET /state` `pwds`. A
  project made on one of your servers keeps a folder on that server, so its shells
  run in this Mac's home folder, under a line saying where the project's folder is;
  the app never logs in to the server.
- The page's own question before it is left with unsaved work in the file
  navigator's editor: a reload, View > Board, and Quit ask "Leave
  site? Changes you made may not be saved." with Leave and Cancel, as Chrome asks.
  Cancel keeps the page and its words, and at Quit keeps everything running (the
  shells, the board). The question is a sheet that holds the app until it is
  answered. Closing the window (Command+W) only hides it and keeps the page, so it
  asks nothing; a SIGTERM or SIGINT leaves without asking.
- The app has no Find of its own: the Edit menu has no Find item and no key is registered
  for Command+F (Electron draws no find bar by itself), so the key reaches the board
  page. The page takes it for the board's own card search, the one the search bar in
  the top bar opens, with the cursor in its field; with the search already open it
  keeps it open and picks its words. Where the search bar cannot be pressed (the
  settings page, the folder picker, a picture shown large, the expanded box, the
  narrow phone view) the page leaves Command+F alone and it does nothing, as before.
  Command+J (the terminal) is left to the app by the search panel and by the folder
  picker. Control+F is not the search's key (it moves the cursor one letter on in a
  text box) and Control+Command+F stays View > Enter Full Screen.
- A download the board makes itself (the token chart's picture, a `blob:` address)
  is saved into the Downloads folder under the name the board gives it, with Chrome's
  " (1)" added when that name is taken; a web download goes to the default browser.
  macOS may ask once before an app writes there.
- Share in the chart picture's pop-up opens the Mac's share menu with the picture, as
  Chrome on the Mac does. Electron leaves `navigator.share` out, so the board window's
  one preload (`src/board/board-preload.js`, its own page only, not the frames in it)
  gives the page `navigator.share` and `navigator.canShare` for pictures; the app
  writes the picture into the profile's `shared/` folder, kept until the next share
  or launch since the service picked may still be reading it, and pops the menu up at
  the pointer. A test run never pops it up: it notes the share instead.
- The board's folder picker ("Open a new folder") is the board's own, drawn in the
  page and fed by the board's server, which the app starts: the first time it opens
  Desktop, Documents or Downloads, macOS may ask once, in Facilitator's name, whether
  it may read that folder. With the ad hoc signature macOS forgets the answer at
  every rebuild; a board started from Terminal asks in Terminal's name instead.
- View > Actual Size, Zoom In and Zoom Out are the menu's own items with no keys: the
  board cancels Command+0, = and -, and Command+0 opens its home page.
- A first launch, with no saved place, opens in full screen when the board's
  `run.config.json` says `app_fullscreen: true`, as `facilitator run` does.
- Log lines name a URL's scheme and why, never its host.

## Tests

    npm --prefix desktop/electron run test:unit
    node desktop/electron/scripts/run-tests.mjs tests/<name>.test.cts [--out <tap file>]

The unit tests need nothing running. The driver tests run the packaged test build
(or `--dev`, Electron from `node_modules`) on fixtures, one file at a time:
`smoke`, `startup`, `lifecycle` (L1 to L8, L11, L12 and L14, with the app owning
the board: a board already running is adopted and Quit stops it, a SIGKILL leaves it
running for the next launch to adopt, `facilitator restart` through the app and as an
older CLI does it, a foreign listener moving the board when launched on its config,
and `facilitator stop` quitting the app, while an older CLI's stop leaves "The board
was stopped." with Start the board), `ownership` (a board started the old way
adopted and the record read by the CLI; the board, an agent's `/wait` and the phone
port answering with the window closed; a login start with no window; a board on
another pair adopted and the config brought to it; "Quit Facilitator?" while an agent
listens, with Cancel, Quit and Don't ask again, and none for a SIGTERM or
`facilitator stop`; the menu bar item's menu), `swap` (on a Facilitator Uno board
whose uno.json names a fixture checkout carrying the app's source: Uno built from that
checkout and installed under `out/uno/swap/`, then `facilitator restart` and
`facilitator app restart` bringing in a rebuilt copy with the board answering
throughout and keeping its pid, an agent's `/wait` held through the swap, nothing done
when the app did not change, and a new copy that fails to open; every copy starts
windowless, as at login. It builds Uno four times, so it needs uv and this folder's
`.cache`),
`lifecycle-front` (L9 and L10),
`lifecycle-l13` (about an hour), `roundtrip`, `floor-fit`, `zoom` (with a trackpad
pinch on a picture in the magic box its green button expanded, and on an open
picture in a card),
`keys` (with the board's newer keys: Control+Shift+W and S, the typing row's Tab,
Option+Up and Down and Command+Delete, Command+F taken by the search panel and left to
the app by the folder picker, J left to the app by both, and Command+A keeping
to the answer's words, read by a recorder put in before the page's own scripts),
`routing`, `uploads`, `clipboard`, `tour` (with card search, the
bubble keys, the response piped out beside a long reply and the board's own folder
picker), `today` (what the board learned
since the first build: the chart's picture under the board's own names, its pop-up
and the pop-up's Share handed to the share menu, the magic box's frames, the port
from the board's config, half-moved boards, the first full screen, the
onboarding in the window's own frame with its two chords kept from anything else,
the chime, the settings kept at Quit, and a card's unsent words after
Quit, a reload and a force quit, whose board the next launch adopts), `phone`, `electron-only`,
`onscreen`, `visibility`, `terminal` (the shells per project, tabs, resizes, a
shell's exit, the questions before a job is ended, quit, no port and no route, the
channel taking only the terminal's page, its keys, copy and paste, its place and
look, the glass under it, its green button and red cross clicked, its slide down
and back up, and the board dimmed behind it, with a click there closing it), `unsaved` (the
page's "Leave site?" for unsaved file work at a reload, View > Board and Quit, each
kept and let go, and a SIGTERM leaving without asking) and, last, `errors-log`. The terminal's shells in tests run in the fixture's fake home with
harmless commands only.

Every test run is a background run: the window shows without making the app the
active one (`showInactive`), the page and the window never take the keyboard focus,
the hook reopens with `open -g -a`, and native full screen, which moves the Mac to a
space of its own, is never entered, so its cases are skipped. A test run never puts
Electron's error box up for an uncaught error in the main process: it writes it to
standard error and ends (exit 70). A fixture's `CFFIXED_USER_HOME` points macOS's own
home lookups (the profile Electron would fall back to, caches, saved window state)
into the fixture's fake home.
`FACILITATOR_APP_FOREGROUND=1` asks for the front instead, for a run at a Mac nobody
else is using. The app counts whether it ever became active, and `closeApp` writes
the counts to `runs/focus-ledger.jsonl` in the evidence folder. No test reads or
writes the Mac's clipboard: the copy button is checked with a stand-in for the page's
own clipboard call.

The driver, once attached, emulates a focused page, which Chromium keeps counted as
shown whatever the window does, so a test that reads the page's visibility starts the
app through the hook and reads it through the test channel (`tests/helpers/hooked.cts`).
Electron tells a Mac page it is seen from the window's occlusion, so a shown window
that another app's window covers reads hidden.

| Variable | What it does |
| --- | --- |
| `FACILITATOR_APP_DEBUG_PORTS` | `inspect,devtools`: the driver's two debugging ports, instead of any free one |
| `FACILITATOR_APP_FOREGROUND` | `1`: show the window as a person's launch does, activating the app |
| `FACILITATOR_EVIDENCE_DIR` | where runs, captures and the ledgers go (default `../facilitator-internal/desktop-electron-evidence`) |
| `FACILITATOR_FIXTURE_PORTS` | `first-last`: the range fixtures pick their pair from (`../shared/README.md`) |
| `FACILITATOR_APP_AS_LOGIN` | `1`, read only in a test run: start as macOS starts the app at login, with no window |
| `FACILITATOR_APP_REDUCE_MOTION` | `1`, read only in a test run: the terminal panel moves as under the Mac's Reduce motion, which a test cannot set |
| `FACILITATOR_APP_TRAY` | `1`: a test run makes the menu bar item, which test runs otherwise never do; `menu`: only its menu, with no item on the menu bar, for the `tray` verb |
| `FACILITATOR_SIGN_IDENTITY` | a build signs with this code signing identity instead of ad hoc |

## The test channel

Alive only while `FACILITATOR_APP_PROFILE` is set: command files in
`<profile>/commands/`, answered in `<profile>/commands/results/`, driven by
`measure/hook.mjs` (`hook.json`). Besides the shared verbs (`../shared/README.md`,
The engine hook) it answers `full-screen` (refused in a background run), `window` (the window's id,
bounds, least size, frames' addresses and focus counts, after an optional `op` of
`minimize`, `restore`, `hide`, `show` or `size` with a content `width` and `height`),
`terminal` (an `op` of `open`, `hide`, `command` with a key's `name`, `type` with
`text` for the shown tab, `lines` of a tab's screen, `height` for the panel, `expand`
with `on` as its green button does, `hold` with `ms` (0 to 300) to hold the panel
where its opening slide has it that far into its time, for a picture, `jobs`,
`answer` with `terminate` or `cancel` for the next question before a job is ended,
which a test run never shows, or `state`; each answers the panel, its shells and the
page's tabs), `leave` (an `answer` of `leave` or `stay` queued for the page's next
"Leave site?", which a test run never shows and answers `stay` when nothing is
queued; it answers the questions asked so far), `quit-question` (an `answer` of
`quit` or `cancel`, with `dontAsk`, queued for the next "Quit Facilitator?", which a
test run never shows and answers `cancel` when nothing is queued; it answers the one
asked last and whether the profile still asks), `tray` (the menu bar item's menu read
back, after an optional `click` of `tray-open`, `tray-login` or `tray-quit` through
the menu object; the menu is never popped up), `login` (the Open at Login item as the
menu shows it, what macOS says, and whether this launch started without a window)
and `capture` with `view: "terminal"` or `"setup"` for that page alone, or
`"window"` for the board's page with the terminal's shade and the terminal laid over
it by their own alpha, as the window shows its clear views. A covered window's
views can have no frame to give, so a run with no driver may not get the terminal's
picture; the board's own page always gives one.
