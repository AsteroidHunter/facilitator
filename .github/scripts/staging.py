#!/usr/bin/env python3
"""A staging draft release, for handing files from one job of the release
workflow to another without a workflow artifact (any signed-in GitHub user can
download an artifact of a public repository; a draft release is seen only by
people with write access).

    staging.py create   --repo ACCOUNT/NAME --name staging-<run>   prints its id
    staging.py upload   --repo ACCOUNT/NAME --id ID FILE...
    staging.py download --repo ACCOUNT/NAME --id ID --dir FOLDER [NAME...]
    staging.py delete   --repo ACCOUNT/NAME --id ID
    staging.py sweep    --repo ACCOUNT/NAME --days N [--keep ID]

download fetches every file of the draft, or only the files it is given by name
(it stops when the draft holds none of that name).

It only ever makes a draft whose name starts with "staging-" and only deletes
one: a release that is published, or not so named, is refused. The gh command
does the talking (GH names another one); the token is whatever gh finds in its
own environment and is never read or printed here.
"""

import argparse
import datetime
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

PREFIX = "staging-"


class Stop(Exception):
    pass


def gh_run(*args):
    """One gh call; returns stdout as bytes."""
    gh = os.environ.get("GH") or shutil.which("gh") or "gh"
    done = subprocess.run([gh, *args], capture_output=True)
    if done.returncode != 0:
        raise Stop(f"gh {args[0]} failed: {done.stderr.decode(errors='replace').strip()[-300:]}")
    return done.stdout


def create(repo, name, gh=gh_run):
    if not name.startswith(PREFIX):
        raise Stop(f"a staging draft is named {PREFIX}...")
    # No target_commitish on purpose: GitHub refuses the job's own token a release whose named
    # commit changes workflow files against the default branch. With none named it checks the
    # default branch's head. The draft is never published, so its tag is never made anyway.
    made = json.loads(gh("api", "-X", "POST", f"repos/{repo}/releases", "-f", f"tag_name={name}",
                         "-f", f"name={name}", "-f", "body=",
                         "-F", "draft=true", "-F", "prerelease=true"))
    if made.get("draft") is not True:
        raise Stop("the staging release was made as something other than a draft")
    return made["id"]


def draft_named_staging(repo, release_id, gh):
    found = json.loads(gh("api", f"repos/{repo}/releases/{release_id}"))
    if found.get("draft") is not True or not str(found.get("name", "")).startswith(PREFIX):
        raise Stop(f"release {release_id} is not a staging draft")
    return found


def upload(repo, release_id, files, gh=gh_run):
    draft_named_staging(repo, release_id, gh)
    for file in files:
        path = Path(file)
        # the file by its path, so gh sends its Content-Length: from standard input gh
        # sends it chunked, which GitHub's upload server refuses ("Bad Content-Length")
        gh("api", "-X", "POST", f"https://uploads.github.com/repos/{repo}/releases/{release_id}/assets?name={path.name}",
           "-H", "Content-Type: application/octet-stream", "--input", str(path))


def download(repo, release_id, folder, gh=gh_run, names=()):
    found = draft_named_staging(repo, release_id, gh)
    assets = found["assets"]
    if names:
        missing = [name for name in names if name not in {asset["name"] for asset in assets}]
        if missing:
            raise Stop(f"the staging draft holds no {', '.join(missing)}")
        assets = [asset for asset in assets if asset["name"] in names]
    Path(folder).mkdir(parents=True, exist_ok=True)
    for asset in assets:
        data = gh("api", "-H", "Accept: application/octet-stream", f"repos/{repo}/releases/assets/{asset['id']}")
        (Path(folder) / asset["name"]).write_bytes(data)


def delete(repo, release_id, gh=gh_run):
    draft_named_staging(repo, release_id, gh)
    gh("api", "-X", "DELETE", f"repos/{repo}/releases/{release_id}")


def sweep(repo, days, keep=None, gh=gh_run, now=None):
    """Delete the staging drafts that a run left behind more than that many days
    ago (a run that failed in `feed` keeps its draft so it can be re-run, and
    GitHub offers a re-run for a limited time). Only drafts named staging-...;
    never the one named by keep. Returns the ids deleted."""
    now = now or datetime.datetime.now(datetime.timezone.utc)
    listed = json.loads(gh("api", f"repos/{repo}/releases?per_page=100"))
    gone = []
    for found in listed:
        if found.get("draft") is not True or not str(found.get("name", "")).startswith(PREFIX):
            continue
        if keep is not None and str(found["id"]) == str(keep):
            continue
        made = datetime.datetime.fromisoformat(found["created_at"].replace("Z", "+00:00"))
        if now - made > datetime.timedelta(days=days):
            delete(repo, found["id"], gh=gh)
            gone.append(found["id"])
    return gone


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("command", choices=["create", "upload", "download", "delete", "sweep"])
    parser.add_argument("--repo", required=True)
    parser.add_argument("--sha")  # still passed by the workflow; no commit is named for the draft
    parser.add_argument("--name")
    parser.add_argument("--id")
    parser.add_argument("--dir")
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--keep")
    parser.add_argument("files", nargs="*")
    args = parser.parse_args(argv)
    try:
        if args.command == "create":
            print(create(args.repo, args.name))
        elif args.command == "upload":
            upload(args.repo, args.id, args.files)
        elif args.command == "download":
            download(args.repo, args.id, args.dir, names=args.files)
        elif args.command == "sweep":
            for gone in sweep(args.repo, args.days, args.keep):
                print(f"deleted the abandoned staging draft {gone}")
        else:
            delete(args.repo, args.id)
    except Stop as stop:
        print(f"::error::{stop}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
