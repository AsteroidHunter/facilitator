"""The facilitator.build co-author line on the commits the operator's agents make.

Settings > Experimental > the co-author switch (the board's coauthor setting, on
unless it says "0", sent in each poll as coauthor, 1 or 0) decides whether a
new commit an agent the operator started makes in a person's project ends with

    Co-authored-by: facilitator-build <366262150+facilitator-build@users.noreply.github.com>

which credits the GitHub account facilitator-build, the same one for every person. Earlier builds wrote the line of
the GitHub App facilitator-build[bot] (OLD_LINE below); a message that still has that line already has the credit, so
an amend, a rebase or a cherry-pick of an older commit is left alone and never ends with both.

Nothing is added to the project: no hook file, no setting, no instruction in
its folder, so nothing can be committed or pushed with the person's code. The
operator makes a folder of its own, coauthor-hooks/ in its folder, and starts
each agent with git told, through GIT_CONFIG_PARAMETERS (the environment form
of `git -c`, which no tool strips from a command's environment the way Codex
can strip names with KEY, SECRET or TOKEN in them), that core.hooksPath is that
folder. It is written in the 'key=value' form every git reads: the
'key'='value' form git 2.31 brought makes an older git refuse every command. Every hook git can run there is one file that runs the hook the
project would have run without it (its core.hooksPath, husky's included, else
its own .git/hooks), with the same arguments and standard input, and stops
where that hook stops the commit; after prepare-commit-msg (which runs with
--no-verify too) and again after commit-msg (for a message typed into an
editor, which comes after prepare-commit-msg) it adds the line.
The line is added once: a message that has it already, or has the earlier bot
line (a repo's own local hook, an amend, a rebase, a reword) is left alone, and
an empty message gets nothing.

The switch turns the line off at once, for agents already running too: the
file coauthor-hooks/on is what the hooks look for, and the operator takes it
away when the board says 0; an agent started while it is off gets no
environment at all. Only commits made inside an agent the operator started
carry the line; commits a person makes in a terminal never see this folder.
Only a new commit gets it, never one made before. Uninstalling removes the
operator's folder with the board's data; a project never holds anything to
undo.
"""
import os

LINE = "Co-authored-by: facilitator-build <366262150+facilitator-build@users.noreply.github.com>"
# the line before the account existed (the GitHub App's): already a credit, so never added next to LINE
OLD_LINE = "Co-authored-by: facilitator-build[bot] <365088687+facilitator-build[bot]@users.noreply.github.com>"
FOLDER = "coauthor-hooks"
FLAG = "on"
DISPATCH = "dispatch"

# every client-side hook git runs (githooks(5)); one file each, all the same script
HOOKS = ("applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit",
         "prepare-commit-msg", "commit-msg", "post-commit", "pre-rebase", "post-checkout", "post-merge",
         "pre-push", "pre-auto-gc", "post-rewrite", "reference-transaction", "push-to-checkout",
         "fsmonitor-watchman", "post-index-change", "sendemail-validate")

SCRIPT = r'''#!/bin/sh
# facilitator-co-author: written by Facilitator's operator; stands in for the project's own hooks
# for the agents it starts. Runs the hook the project would have run, then adds the co-author line.
name=$(basename "$0")
here=$(cd "$(dirname "$0")" && pwd -P)
line='__LINE__'
oldline='__OLDLINE__'
# the project's own hooks folder, as git has it without this one
own=$(GIT_CONFIG_PARAMETERS= git config --get --path core.hooksPath 2>/dev/null)
[ -n "$own" ] || own=$(GIT_CONFIG_PARAMETERS= git rev-parse --git-path hooks 2>/dev/null)
if [ -n "$own" ] && [ -d "$own" ]; then
  ownreal=$(cd "$own" && pwd -P)
  if [ "$ownreal" != "$here" ] && [ -f "$own/$name" ] && [ -x "$own/$name" ]; then
    "$own/$name" "$@" || exit $?
  fi
fi
case "$name" in prepare-commit-msg|commit-msg) ;; *) exit 0 ;; esac
[ -f "$here/__FLAG__" ] || exit 0
msg="$1"
[ -f "$msg" ] || exit 0
# an empty message (the editor opened blank) gets nothing; git aborts it anyway. The diff
# git commit -v puts below the scissors line is not message.
sed '/^# -* >8 -*$/,$d' "$msg" | grep -v '^#' | grep -q '[^[:space:]]' || exit 0
grep -qxF "$line" "$msg" && exit 0
grep -qxF "$oldline" "$msg" && exit 0
git interpret-trailers --in-place --if-exists addIfDifferent --trailer "$line" "$msg" 2>/dev/null || true
exit 0
'''.replace("__LINE__", LINE).replace("__OLDLINE__", OLD_LINE).replace("__FLAG__", FLAG)


def folder_of(operator_folder):
    return os.path.join(str(operator_folder), FOLDER)


def prepare(operator_folder, on=None):
    """Make coauthor-hooks/ in the operator's folder (the dispatcher, a link to it for each hook) and put the
    flag there or take it away; on None leaves the flag as the board last said, except in a folder made now, where
    the switch is on until the board says otherwise. The folder, or None when it cannot be made."""
    folder = folder_of(operator_folder)
    try:
        if on is None:
            on = True if not os.path.isdir(folder) else os.path.exists(os.path.join(folder, FLAG))
        os.makedirs(folder, mode=0o700, exist_ok=True)
        script = os.path.join(folder, DISPATCH)
        try:
            with open(script) as old:
                same = old.read() == SCRIPT
        except OSError:
            same = False
        if not same:
            tmp = script + ".new"
            with open(tmp, "w") as out:
                out.write(SCRIPT)
            os.chmod(tmp, 0o700)
            os.replace(tmp, script)
        for name in HOOKS:
            path = os.path.join(folder, name)
            if os.path.islink(path) and os.readlink(path) == DISPATCH:
                continue
            if os.path.lexists(path):
                os.remove(path)
            os.symlink(DISPATCH, path)
        flag = os.path.join(folder, FLAG)
        if on:
            if not os.path.exists(flag):
                with open(flag, "w"):
                    pass
        elif os.path.exists(flag):
            os.remove(flag)
    except OSError:
        return None
    return folder


def environment(operator_folder, on):
    """The environment an agent starts with so git runs the hooks folder: {} when the switch is off or the
    folder cannot be made or its path would not quote."""
    if not on:
        return {}
    folder = prepare(operator_folder)
    if folder is None or "'" in folder or "\\" in folder or "\n" in folder:
        return {}
    return {"GIT_CONFIG_PARAMETERS": "'core.hooksPath=%s'" % folder}


def set_switch(operator_folder, on):
    """Follow the board's switch for agents already running: the flag the hooks look for."""
    if os.path.isdir(folder_of(operator_folder)) or on:
        prepare(operator_folder, on)
