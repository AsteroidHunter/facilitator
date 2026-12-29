# Contributing

Contributions are welcome. The software in this repository is released under the Facilitator License 1.0.0, and anything you contribute becomes part of the software under that license.

By submitting a contribution to this repository, you grant Akash Satpathy (the licensor) a perpetual, worldwide, non-exclusive, irrevocable, royalty-free right to use, copy, modify, distribute, sublicense and relicense your contribution as part of the software, under any terms. This is what lets the license on the software change later without tracking down every past contributor for permission.

You keep the copyright in your own contribution. You are granting a right to use it, not handing it over.

You confirm that the contribution is your own work and that you have the right to grant this.

## Releases

A release is built only from a commit signed by a key listed in `app/update-signers`, as that file stands at the previous release's tag: the release job on GitHub checks the signature before it builds, signs and notarizes the app, and once the release is approved, installed apps update to it by themselves (see [Updating Facilitator](docs/updating.md) and the release steps in `desktop/electron/README.md`). A release is a signed merge of premain, made on main and tagged `vMAJOR.MINOR.PATCH`:

```
git merge --no-ff -S premain
```

`--no-ff` makes sure there is a merge commit to sign, and `-S` signs it. Commits on main that are not signed, such as the README banner refresh and edits made on GitHub's website, ride along with the next signed merge, so look at what main has that premain does not (`git diff --stat premain...main`) before signing. `git -c gpg.ssh.allowedSignersFile=app/update-signers verify-commit HEAD` then checks the merge's signature against the list, as the release job will.

`app/update-signers` must hold the maintainer's public key before a release is tagged: with no key in it, the release job refuses the tag. A change to the file counts only when the commit that makes it is signed by a key already listed, on premain too: the release job refuses a release merge that brings in an unsigned change to the file, and every release after it, until a signed commit puts the file back as it was.

### Every version needs its disk images

A board installed from a cloned folder moves into the Mac app when it updates. It asks GitHub for the release tagged `v<its own version>` and downloads that release's disk image for its Mac's chip. So every push to main that carries a new version label in `app/index.html` needs its own release: tagged `v<that version>`, built by the release job and published, with a versioned disk image for each kind of Mac listed in `disk_image_chips` in `app/release-feed.json` (today `arm64`, Apple silicon, and `x64`, Intel). A push to main with no tag, no published release or no image for a listed kind leaves the boards that update to it with nothing to download. The release job only runs when the tag is pushed, and GitHub does not show a draft release to a board's lookup, so the release has to be published as well as drafted.

That list is the one place the kinds of Mac are named. `.github/scripts/release_images.py` reads it: it copies each listed kind's image out of the build under its versioned name (`Facilitator-<version>.dmg`, `Facilitator-<version>-intel.dmg`) and its fixed name (`Facilitator.dmg`, `Facilitator-intel.dmg`, which the README's latest-download links need), and it stops the run before any draft is made when a listed kind lacks either one. The names come from `image_name` and `fixed_image_name` in `app/app_download.py`, which is what a board's download looks for, so the job checks for exactly what a board will ask for.

To stop publishing a kind of Mac, such as Intel, take it out of that list. The job then neither requires, gathers nor uploads its disk images. The kind's build, its update files and the `intel-check` job are separate and stay until they are removed by hand, since installed apps of that kind keep updating through the `updates` release.
