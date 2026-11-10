#!/usr/bin/env python3
"""A staging draft release, for handing files from one job of the release
workflow to another without a workflow artifact (any signed-in GitHub user can
download an artifact of a public repository; a draft release is seen only by
people with write access).

    staging.py create   --repo OWNER/NAME --sha COMMIT --name staging-<run>   prints its id
    staging.py upload   --repo OWNER/NAME --id ID FILE...
    staging.py download --repo OWNER/NAME --id ID --dir FOLDER
    staging.py delete   --repo OWNER/NAME --id ID

It only ever makes a draft whose name starts with "staging-" and only deletes
one: a release that is published, or not so named, is refused. The gh command
does the talking (GH names another one); the token is whatever gh finds in its
own environment and is never read or printed here.
"""

import argparse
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


def create(repo, sha, name, gh=gh_run):
    if not name.startswith(PREFIX):
        raise Stop(f"a staging draft is named {PREFIX}...")
    made = json.loads(gh("api", "-X", "POST", f"repos/{repo}/releases", "-f", f"tag_name={name}",
                         "-f", f"target_commitish={sha}", "-f", f"name={name}", "-f", "body=",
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


def download(repo, release_id, folder, gh=gh_run):
    found = draft_named_staging(repo, release_id, gh)
    Path(folder).mkdir(parents=True, exist_ok=True)
    for asset in found["assets"]:
        data = gh("api", "-H", "Accept: application/octet-stream", f"repos/{repo}/releases/assets/{asset['id']}")
        (Path(folder) / asset["name"]).write_bytes(data)


def delete(repo, release_id, gh=gh_run):
    draft_named_staging(repo, release_id, gh)
    gh("api", "-X", "DELETE", f"repos/{repo}/releases/{release_id}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("command", choices=["create", "upload", "download", "delete"])
    parser.add_argument("--repo", required=True)
    parser.add_argument("--sha")
    parser.add_argument("--name")
    parser.add_argument("--id")
    parser.add_argument("--dir")
    parser.add_argument("files", nargs="*")
    args = parser.parse_args(argv)
    try:
        if args.command == "create":
            print(create(args.repo, args.sha, args.name))
        elif args.command == "upload":
            upload(args.repo, args.id, args.files)
        elif args.command == "download":
            download(args.repo, args.id, args.dir)
        else:
            delete(args.repo, args.id)
    except Stop as stop:
        print(f"::error::{stop}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
