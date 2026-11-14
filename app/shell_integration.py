"""Own the command, shell block and personal skill links installed by
./install.sh, and take out the Claude Code status line entry an older install
added."""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent          # app/, the program
CLONE = ROOT.parent                              # the checkout that was cloned
DATA = CLONE / "data"                            # what the board writes, records included
# The command link points at facilitator-command, a shell launcher at the
# checkout's top that picks the Python (see mac_tools.py) and runs
# app/facilitator. Installs before it pointed at the Python launcher named
# facilitator beside it, which is still this checkout's own link, and the next
# install points it at the new one. The skill links point into the checkout's
# top too, and never moved.
CLI = CLONE / "facilitator-command"
OLD_CLI = CLONE / "facilitator"
HOME = Path.home()
BIN = HOME / ".local" / "share" / "facilitator" / "bin" / "facilitator"
PROFILE_RECORD = BIN.parent.parent / "profiles.json"
SKILL = CLONE / ".agents" / "skills" / "facilitator"
SKILL_RECORD = DATA / ".facilitator-skills.json"
# An older install pointed Claude Code's status line at a script that wrote the
# plan limits for the home page, and kept a record of what it changed. The
# limits now come from the agents the operator starts, the script is gone, and
# what is left of the entry is taken out (statusline_uninstall): by uninstall,
# by the update step that retires it, and by the move into the app. The
# script's path is still the one such a record names: in app/, or at the
# checkout's top before app/. The update step and the move also take out an
# entry with no record that runs the script in the plain form it was run in,
# as one added by hand does (statusline_unrecorded).
STATUSLINE = ROOT / "claude-statusline.py"
OLD_STATUSLINE = CLONE / "claude-statusline.py"
STATUSLINE_RECORD = DATA / ".facilitator-statusline.json"
BEGIN = b"# >>> Facilitator installer >>>"
END = b"# <<< Facilitator installer <<<"
PATH_LINE = b'export PATH="$HOME/.local/share/facilitator/bin:$PATH"'


def style(code, text):
    """ANSI styling only on a terminal, so pipes and logs stay plain."""
    return f"\033[{code}m{text}\033[0m" if sys.stdout.isatty() else text


_printed = False
QUIET = False
done = 0


def ok(text, loud=False):
    """loud keeps the line when the installer runs quiet, for a change made
    outside the board's own files."""
    global _printed, done
    done += 1
    if QUIET and not loud:
        return
    _printed = True
    print(f"{style('38;2;0;114;0', '✓')} {text}")


def skipped(text):
    global _printed
    _printed = True
    print(f"{style('2', '⊘')} {text}")


def problem(headline, *next_steps):
    """The text for SystemExit: the problem, then each next step indented two
    spaces. A blank line comes first, unless nothing has been printed yet,
    because the step intro before it already ended with one."""
    lead = "\n" if _printed else ""
    return lead + "⚠ " + headline + "".join("\n  " + line for line in next_steps)


def plain_problem(headline, *paragraphs):
    """Like problem, but each paragraph is flush left after a blank line."""
    lead = "\n" if _printed else ""
    return lead + "⚠ " + headline + "".join("\n\n" + paragraph for paragraph in paragraphs)


def block(newline):
    return newline.join((BEGIN, PATH_LINE, END, b""))


def profiles():
    shell = Path(os.environ.get("SHELL", "")).name
    if shell == "bash":
        login = next((HOME / name for name in (".bash_profile", ".bash_login", ".profile")
                     if (HOME / name).exists()), HOME / ".bash_profile")
        return [HOME / ".bashrc", login]
    if shell == "zsh":
        # ZDOTDIR is often set in .zshenv without being exported, so a Bash
        # installer process cannot see it in its own environment. Ask Zsh to
        # read that startup file and report the directory it will actually use.
        try:
            check = subprocess.run(
                [os.environ.get("SHELL") or "zsh", "-c",
                 'printf "\\n__FACILITATOR_ZDOTDIR__%s\\n" "${ZDOTDIR:-$HOME}"'],
                capture_output=True, text=True, timeout=5,
            )
        except (OSError, subprocess.TimeoutExpired):
            raise SystemExit(problem("Could not determine Zsh's ZDOTDIR.", "No profile was changed."))
        marker = "__FACILITATOR_ZDOTDIR__"
        lines = [line[len(marker):] for line in check.stdout.splitlines() if line.startswith(marker)]
        if check.returncode or not lines:
            raise SystemExit(problem("Could not determine Zsh's ZDOTDIR.", "No profile was changed."))
        zdot = Path(lines[-1]).expanduser()
        if not zdot.is_dir():
            raise SystemExit(problem(f"ZDOTDIR {zdot} does not exist."))
        return [zdot / ".zshrc"]
    raise SystemExit(problem("SHELL is not bash or zsh.",
                             f"Set SHELL to bash or zsh, then {again()}."))


def recorded_profiles():
    if PROFILE_RECORD.is_symlink():
        raise SystemExit(problem(f"{PROFILE_RECORD} is a symlink.", "Leaving it untouched."))
    if not PROFILE_RECORD.exists():
        return {}
    try:
        entries = json.loads(PROFILE_RECORD.read_text())
        if not isinstance(entries, dict) or any(
            not isinstance(p, str) or not Path(p).is_absolute() or not isinstance(created, bool)
            for p, created in entries.items()
        ):
            raise ValueError("invalid profile record")
        return entries
    except (OSError, ValueError):
        raise SystemExit(problem(f"{PROFILE_RECORD} is invalid.", "Leaving your profiles untouched."))


def owned_link():
    return BIN.is_symlink() and os.readlink(BIN) in (str(CLI), str(OLD_CLI))


def in_app():
    """The Facilitator app's setup runs this (FACILITATOR_INSTALL_FROM_APP=1)."""
    return os.environ.get("FACILITATOR_INSTALL_FROM_APP") == "1"


def again():
    """How a stop's last line says to run the setup again: in the app's setup
    window that is its Try again button, not ./install.sh."""
    return "press Try again" if in_app() else "run ./install.sh again"


def facilitator_shaped(link):
    """A link on the command's name or a skill name that is shaped like some
    Facilitator folder's own and is not this folder's: the command link leading
    to a facilitator-command or facilitator, a skill link leading to an
    .agents/skills/facilitator. Whether that folder is still there is not
    asked."""
    if not link.is_symlink():
        return False
    target = Path(os.readlink(link))
    if link == BIN:
        return target.name in ("facilitator-command", "facilitator") and not owned_link()
    return target.parts[-3:] == (".agents", "skills", "facilitator") and not same_skill(link)


def app_takes(link):
    """In the app's setup, a link shaped like Facilitator's never stops the
    setup: it is kept when it leads to a developer's own copy that is still
    there (other_facilitator_link), and every other one, into a deleted clone or
    into a clone that is not a developer's, is pointed at this folder."""
    return in_app() and facilitator_shaped(link)


def other_facilitator_link(link):
    """In the app's setup, the folder of a link kept as it is, or None: one
    shaped like Facilitator's (facilitator_shaped) whose folder is still there
    and is a developer's own install (app_move.is_dev_install), which keeps
    running from its folder."""
    if not app_takes(link):
        return None
    # app_move (and data_folder through it) is loaded only here, in the app's
    # setup, where the program copy holds both beside this file
    import app_move
    folder = app_move._clone_of(link)
    if folder is None or not folder.is_dir() or not app_move.is_dev_install(folder):
        return None
    return folder


_told = set()


def keep_other_link(link, folder):
    """Say once for the command, and once for the two skill links, that a
    developer's own copy keeps them."""
    kind = "command" if link == BIN else "skill"
    if (kind, str(folder)) in _told:
        return
    _told.add((kind, str(folder)))
    if kind == "command":
        skipped(f"The facilitator command in your terminal still opens your other Facilitator copy in {folder}. "
                "This app left it as it was.")
    else:
        skipped(f"Your agents still use the Facilitator skill from your other copy in {folder}. "
                "This app left it as it was.")


def inspect_profile(rc):
    if rc.is_symlink():
        raise SystemExit(problem(f"{rc} is a symlink.", "Add the Facilitator bin to PATH by hand."))
    content = rc.read_bytes() if rc.exists() else b""
    newline = b"\r\n" if b"\r\n" in content else b"\n"
    owned = block(newline)
    if (BEGIN in content or END in content) and owned not in content:
        raise SystemExit(problem(f"The installer block in {rc} was edited.", "Leaving it untouched."))
    return content, newline, owned


def preflight():
    if (BIN.exists() or BIN.is_symlink()) and not owned_link() and not app_takes(BIN):
        raise SystemExit(plain_problem(f"The facilitator command could not be set up: a file already exists at {BIN}.",
                                       f"Move or remove that file, then {again()}. Nothing was changed."))
    for rc in set(profiles() + [Path(p) for p in recorded_profiles()]):
        inspect_profile(rc)
    skills_preflight()


def install():
    preflight()
    BIN.parent.mkdir(parents=True, exist_ok=True)
    kept = other_facilitator_link(BIN)
    if kept:
        keep_other_link(BIN, kept)
    elif app_takes(BIN):
        # in the app's setup, a link into a deleted clone or into one that is not
        # a developer's: pointed here in one step, and this folder's own from now on
        _swap_link(BIN, CLI)
        ok(f"Command linked at {BIN}.")
    elif BIN.is_symlink() and os.readlink(BIN) == str(CLI):
        ok("Command already linked.")
    elif owned_link():
        # this checkout's link from before the launcher: put the new one in its
        # place in one step, so the command is never missing
        swap = BIN.with_name(BIN.name + ".tmp")
        swap.unlink(missing_ok=True)
        swap.symlink_to(CLI)
        os.replace(swap, BIN)
        ok(f"Command linked at {BIN}.")
    else:
        BIN.symlink_to(CLI)
        ok(f"Command linked at {BIN}.")
    skills_install()
    # the block goes in even when the folder is on PATH already: that PATH is
    # this terminal's, and can come from a block an uninstall has since taken
    # out, which a new window would not read
    recorded = recorded_profiles()
    added = False
    for rc in profiles():
        created = not rc.exists()
        content, newline, owned = inspect_profile(rc)
        if owned in content:
            ok(f"Installer block already in {rc}.")
        else:
            with rc.open("ab") as out:
                out.write((newline if content else b"") + owned)
            ok(f"Added the installer block to {rc}.")
            added = True
        recorded.setdefault(str(rc), created)
    PROFILE_RECORD.write_text(json.dumps(recorded) + "\n")
    if added:
        print("Open a new terminal to use facilitator.")


def uninstall():
    statusline_uninstall()
    skills_uninstall()
    # Another checkout's command and profile block are not ours, even though
    # the block text is identical. Without the command link as evidence, leave
    # global shell settings alone.
    if not owned_link():
        if BIN.exists() or BIN.is_symlink():
            skipped(f"Kept command {BIN}, which has changed since install.")
        skipped("Kept the PATH block: the command is not owned by this checkout.")
        return
    recorded = recorded_profiles()
    BIN.unlink()
    ok(f"Removed command link {BIN}.")
    other_entries = BIN.parent.is_dir() and any(BIN.parent.iterdir())
    if other_entries:
        skipped(f"Kept the PATH block: other commands remain in {BIN.parent}.")
        return
    targets = list(dict.fromkeys([Path(p) for p in recorded] + [HOME / ".zshrc", HOME / ".bashrc", HOME / ".bash_profile", HOME / ".bash_login", HOME / ".profile"]))
    keep_record = False
    for rc in targets:
        if rc.is_symlink():
            keep_record = True
            continue
        if not rc.exists():
            continue
        content = rc.read_bytes()
        newline = b"\r\n" if b"\r\n" in content else b"\n"
        owned = block(newline)
        if owned not in content:
            if BEGIN in content or END in content:
                skipped(f"Kept the edited installer block in {rc}.")
                print("Remove it by hand if desired.")
                keep_record = True
            continue
        addition = (newline + owned) if newline + owned in content else owned
        rc.write_bytes(content.replace(addition, b"", 1))
        if recorded.get(str(rc)) and rc.stat().st_size == 0:
            rc.unlink()
        ok(f"Removed installer block from {rc}.")
    if PROFILE_RECORD.exists() and not keep_record:
        PROFILE_RECORD.unlink()


def claude_dir():
    root = os.environ.get("CLAUDE_CONFIG_DIR")
    claude = Path(root).expanduser() if root else HOME / ".claude"
    if not claude.is_absolute():
        raise SystemExit(problem("CLAUDE_CONFIG_DIR must be an absolute path."))
    return claude


def skill_destinations():
    """Personal skill locations in the two hosts, without editing their settings."""
    return (claude_dir() / "skills" / "facilitator", HOME / ".agents" / "skills" / "facilitator")


def skill_record():
    if SKILL_RECORD.is_symlink():
        raise SystemExit(problem(f"{SKILL_RECORD} is a symlink.", "Leaving it untouched."))
    if not SKILL_RECORD.exists():
        return {"version": 1, "links": {}, "dirs": {}}
    try:
        record = json.loads(SKILL_RECORD.read_text())
        if (not isinstance(record, dict) or record.get("version") != 1
                or not isinstance(record.get("links"), dict)
                or not isinstance(record.get("dirs"), dict)):
            raise ValueError("invalid skill record")
        for path, entry in record["links"].items():
            if (not Path(path).is_absolute() or Path(path).name != "facilitator"
                    or Path(path).parent.name != "skills" or not isinstance(entry, dict)
                    or entry.get("target") != str(SKILL)
                    or not isinstance(entry.get("dev"), int)
                    or not isinstance(entry.get("ino"), int)
                    or not isinstance(entry.get("ctime_ns"), int)
                    or not isinstance(entry.get("parent"), str)):
                raise ValueError("invalid skill link record")
        for path, entry in record["dirs"].items():
            if (not Path(path).is_absolute() or not isinstance(entry, dict)
                    or not isinstance(entry.get("dev"), int)
                    or not isinstance(entry.get("ino"), int)):
                raise ValueError("invalid skill directory record")
        return record
    except (OSError, ValueError):
        raise SystemExit(problem(f"{SKILL_RECORD} is invalid.", "Leaving your skills untouched."))


def save_skill_record(record):
    SKILL_RECORD.parent.mkdir(mode=0o700, exist_ok=True)
    temporary = SKILL_RECORD.with_suffix(".tmp")
    if temporary.exists() or temporary.is_symlink():
        raise SystemExit(problem(f"{temporary} already exists.", "Leaving it untouched."))
    temporary.write_text(json.dumps(record, indent=2) + "\n")
    temporary.replace(SKILL_RECORD)


def same_skill(link):
    if not link.is_symlink():
        return False
    try:
        return (link.parent / os.readlink(link)).resolve() == SKILL.resolve()
    except (OSError, RuntimeError):
        return False


def skills_preflight():
    skill_record()
    if not (SKILL / "SKILL.md").is_file():
        raise SystemExit(problem(f"The skill source is missing at {SKILL}."))
    for link in skill_destinations():
        if (link.exists() or link.is_symlink()) and not same_skill(link) and not app_takes(link):
            raise SystemExit(problem(f"{link} already exists.", "Leaving the existing skill untouched."))


def make_skill_parents(parent, record):
    missing = []
    cursor = parent
    while not cursor.exists() and not cursor.is_symlink():
        missing.append(cursor)
        cursor = cursor.parent
    if not cursor.is_dir():
        raise SystemExit(problem(f"{cursor} is not a directory.", "Leaving your skills untouched."))
    for directory in reversed(missing):
        directory.mkdir()
        stat = directory.lstat()
        record["dirs"][str(directory)] = {"dev": stat.st_dev, "ino": stat.st_ino}
        save_skill_record(record)


def skills_install():
    skills_preflight()
    record = skill_record()
    for link in skill_destinations():
        kept = other_facilitator_link(link)
        if kept:
            keep_other_link(link, kept)
            continue
        if app_takes(link):
            # in the app's setup, a link into a deleted clone or into one that is
            # not a developer's: pointed at this folder's skill in one step, and
            # recorded as this install's own, so uninstall and cleanup take it out
            _swap_link(link, SKILL)
        elif link.is_symlink():
            ok(f"Skill already linked at {link}.")
            continue
        else:
            make_skill_parents(link.parent, record)
            link.symlink_to(SKILL)
        stat = link.lstat()
        record["links"][str(link)] = {"target": str(SKILL), "dev": stat.st_dev,
                                      "ino": stat.st_ino, "ctime_ns": stat.st_ctime_ns,
                                      "parent": str(link.parent.resolve())}
        save_skill_record(record)
        ok(f"Skill linked at {link}.")


def _swap_link(link, target):
    """Point a link at target in one step, so it is never missing."""
    swap = link.with_name(link.name + ".tmp")
    swap.unlink(missing_ok=True)
    swap.symlink_to(target)
    os.replace(swap, link)


def repoint_from(old):
    """Treat the links into the old cloned folder as ours and point them here:
    the command link, and the two skill links, whose record in data/ is
    rewritten to match. A link that leads anywhere else is left alone. Never
    stops; answers a line for each thing it changed or kept."""
    old = Path(old)
    lines = []
    old_cli = (str(old / "facilitator-command"), str(old / "facilitator"))
    if BIN.is_symlink() and os.readlink(BIN) in old_cli:
        _swap_link(BIN, CLI)
        lines.append(f"Command linked at {BIN}.")
    elif BIN.is_symlink() or BIN.exists():
        lines.append(f"Kept {BIN}, which does not lead to the old folder.")
    old_skill = str(old / ".agents" / "skills" / "facilitator")
    try:
        record = json.loads(SKILL_RECORD.read_text())
        links = record["links"] if isinstance(record.get("links"), dict) else {}
        dirs = record["dirs"] if isinstance(record.get("dirs"), dict) else {}
    except (OSError, ValueError, AttributeError):
        links, dirs = {}, {}
    for link in list(map(Path, links)) + [d for d in skill_destinations() if str(d) not in links]:
        if not (link.is_symlink() and os.readlink(link) == old_skill):
            if str(link) in links:
                del links[str(link)]
            continue
        _swap_link(link, SKILL)
        stat = link.lstat()
        links[str(link)] = {"target": str(SKILL), "dev": stat.st_dev, "ino": stat.st_ino,
                            "ctime_ns": stat.st_ctime_ns, "parent": str(link.parent.resolve())}
        lines.append(f"Skill linked at {link}.")
    if links:
        save_skill_record({"version": 1, "links": links, "dirs": dirs})
    return lines


def skills_uninstall():
    record = skill_record()
    for raw, entry in record["links"].items():
        link = Path(raw)
        if (link.is_symlink() and os.readlink(link) == entry["target"]
                and str(link.parent.resolve()) == entry["parent"]
                and (link.lstat().st_dev, link.lstat().st_ino, link.lstat().st_ctime_ns)
                == (entry["dev"], entry["ino"], entry["ctime_ns"])):
            link.unlink()
            ok(f"Removed skill link {link}.")
        elif link.exists() or link.is_symlink():
            skipped(f"Kept skill {link}, which has changed since install.")
    for raw, entry in sorted(record["dirs"].items(), key=lambda item: len(Path(item[0]).parts), reverse=True):
        directory = Path(raw)
        if directory.is_dir() and not directory.is_symlink():
            stat = directory.lstat()
            if (stat.st_dev, stat.st_ino) == (entry["dev"], entry["ino"]):
                try:
                    directory.rmdir()
                except OSError:
                    pass  # other skills or settings now live here
    if SKILL_RECORD.exists():
        SKILL_RECORD.unlink()


WHITESPACE = " \t\r\n"
DECODER = json.JSONDecoder()


def skip_space(text, at):
    while at < len(text) and text[at] in WHITESPACE:
        at += 1
    return at


def members_of(text, at=0):
    """The object that starts at text[at], as (open, members, close). Each
    member is (key, key_start, key_end, value_start, value_end), so one can be
    added, replaced or taken out without rewriting the rest of the text."""
    i = skip_space(text, at)
    if text[i:i + 1] != "{":
        raise ValueError("not an object")
    opened = i
    i = skip_space(text, i + 1)
    found = []
    if text[i:i + 1] == "}":
        return opened, found, i
    while True:
        key, key_end = DECODER.raw_decode(text, i)
        colon = skip_space(text, key_end)
        if not isinstance(key, str) or text[colon:colon + 1] != ":":
            raise ValueError("bad member")
        start = skip_space(text, colon + 1)
        _, end = DECODER.raw_decode(text, start)
        found.append((key, i, key_end, start, end))
        i = skip_space(text, end)
        if text[i:i + 1] == ",":
            i = skip_space(text, i + 1)
        elif text[i:i + 1] == "}":
            return opened, found, i
        else:
            raise ValueError("bad object")


def last_member(found, key):
    return next((m for m in reversed(found) if m[0] == key), None)


def remove_member(text, key):
    """text without the last member named key, and nothing else changed."""
    opened, found, closed = members_of(text)
    at = next(i for i in reversed(range(len(found))) if found[i][0] == key)
    if len(found) == 1:
        return text[:opened] + "{}" + text[closed + 1:]
    if at == len(found) - 1:
        return text[:found[at - 1][4]] + text[found[at][4]:]
    return text[:found[at][1]] + text[found[at + 1][1]:]


def statusline_spans(text):
    """Where the statusLine value and its command value sit in text, each as
    (start, end), or None for a part that is not there."""
    _, found, _ = members_of(text)
    member = last_member(found, "statusLine")
    if member is None:
        return None, None
    command = None
    if text[member[3]] == "{":
        _, inner, _ = members_of(text, member[3])
        got = last_member(inner, "command")
        command = (got[3], got[4]) if got else None
    return (member[3], member[4]), command


def read_settings(path):
    """The settings file's text; None when there is no file; ValueError when
    it is not a JSON object."""
    if path.is_symlink() and not path.exists():
        raise ValueError("dangling link")
    if not path.exists():
        return None
    text = path.read_bytes().decode("utf-8")
    if not isinstance(json.loads(text), dict):
        raise ValueError("not an object")
    return text


def write_settings(path, text):
    """Replace the file whole and move it into place, through a link if the
    settings file is one."""
    real = Path(os.path.realpath(path))
    temporary = real.with_name(real.name + ".facilitator-tmp")
    try:
        temporary.write_bytes(text.encode("utf-8"))
        if real.exists():
            shutil.copymode(real, temporary)
        os.replace(temporary, real)
    except OSError:
        temporary.unlink(missing_ok=True)
        raise


def statusline_record(scripts=None):
    """The saved record; None when there is none; ValueError when it is not
    one this checkout wrote. A record from before app/ names the script at the
    checkout's top, and is this checkout's all the same. scripts: the script
    paths a record may name, for one an older folder wrote (the move into the
    app); this checkout's two by default."""
    scripts = [str(p) for p in (scripts or (STATUSLINE, OLD_STATUSLINE))]
    if STATUSLINE_RECORD.is_symlink():
        raise ValueError("link")
    if not STATUSLINE_RECORD.exists():
        return None
    record = json.loads(STATUSLINE_RECORD.read_text())
    if (not isinstance(record, dict) or record.get("version") != 1
            or not isinstance(record.get("settings"), str)
            or not Path(record["settings"]).is_absolute()
            or record.get("script") not in scripts
            or not isinstance(record.get("created"), bool)
            or not isinstance(record.get("entry"), dict)
            or not (record.get("original") is None
                    or (isinstance(record["original"], str) and isinstance(json.loads(record["original"]), str)))):
        raise ValueError("invalid status line record")
    return record


def statusline_uninstall(scripts=None):
    """Take out the entry an older install added, or give a wrapped command
    back, and only while the entry is still exactly what that install wrote.
    scripts as statusline_record takes them. False when an entry may be left
    that runs the script (the record or the settings file could not be read or
    written, or the entry changed since); True otherwise."""
    try:
        record = statusline_record(scripts)
    except (OSError, ValueError):
        skipped(f"Kept {STATUSLINE_RECORD}: it is not a record this installer wrote.")
        return False
    if record is None:
        return True
    settings = Path(record["settings"])
    try:
        text = read_settings(settings)
        whole, command = (None, None) if text is None else statusline_spans(text)
        current = None if whole is None else json.loads(text[whole[0]:whole[1]])
    except (OSError, ValueError):
        skipped(f"Kept the status line in {settings}: it could not be read as JSON.")
        return False
    if current != record["entry"]:
        STATUSLINE_RECORD.unlink()
        if current is not None:
            skipped(f"Kept the status line in {settings}, which has changed since install.")
        return current is None
    try:
        if record["original"] is not None:
            write_settings(settings, text[:command[0]] + record["original"] + text[command[1]:])
            ok(f"Restored your status line in {settings}.")
        else:
            updated = remove_member(text, "statusLine")
            if record["created"] and json.loads(updated) == {}:
                settings.unlink()
                ok(f"Removed {settings}, which setup made.")
            else:
                write_settings(settings, updated)
                ok(f"Removed the Claude limits status line from {settings}.")
    except OSError as error:
        skipped(f"Kept the status line in {settings}: could not write it ({error.strerror or 'error'}).")
        return False
    STATUSLINE_RECORD.unlink()
    return True


# One word of a command, written so the shell hands it on exactly as it reads:
# characters no shell reads as anything else, '...' quoting, and "..." quoting
# with no $, ` or \ inside, in any run. shlex.quote writes only these.
PLAIN_WORD = re.compile(r"""(?:[A-Za-z0-9_@%+=:,./-]+|'[^']*'|"[^"$`\\]*")+""")
QUOTED = re.compile(r"""'([^']*)'|"([^"]*)"|([^'"]+)""")
PYTHON_NAME = re.compile(r"python(3(\.[0-9]+)?)?")


def plain_words(command):
    """The words the shell would hand the program command starts, when it is
    nothing but PLAIN_WORDs between spaces or tabs; None for anything more (a
    pipe, a second command, a variable, a glob, a line break)."""
    words, at = [], 0
    while True:
        while at < len(command) and command[at] in " \t":
            at += 1
        if at == len(command):
            return words
        found = PLAIN_WORD.match(command, at)
        if not found or (found.end() < len(command) and command[found.end()] not in " \t"):
            return None
        words.append("".join(next(part for part in piece.groups() if part is not None)
                             for piece in QUOTED.finditer(found.group())))
        at = found.end()


def statusline_wrapped(command, scripts):
    """For a status line command that runs one of scripts with a Python, alone
    or wrapping an earlier command given as its one argument: "" for alone, or
    that earlier command. None for anything else, which is not ours to touch."""
    words = plain_words(command) if isinstance(command, str) else None
    if not words or len(words) not in (2, 3):
        return None
    python, script = words[0], words[1]
    if not PYTHON_NAME.fullmatch(os.path.basename(python)) or ("/" in python and not os.path.isabs(python)):
        return None
    if not os.path.isabs(script) or os.path.realpath(script) not in {os.path.realpath(s) for s in scripts}:
        return None
    if len(words) == 2:
        return ""
    return words[2] if words[2].strip() else None


def statusline_unrecorded(scripts=None):
    """Take out an entry in Claude Code's settings file that runs one of
    scripts (this checkout's two by default) though no record names it, as
    one added by hand does: only when its command is the script alone, which
    takes the entry out, or the script wrapping one earlier command, which is
    given back as the entry's command (statusline_wrapped). Any other status
    line is left alone, and a settings file that is not there, cannot be read
    or is not a JSON object is never made or written. Nothing but that one
    entry changes. Prints nothing."""
    scripts = [str(p) for p in (scripts or (STATUSLINE, OLD_STATUSLINE))]
    try:
        settings = claude_dir() / "settings.json"
    except SystemExit:
        return
    try:
        text = read_settings(settings)
        whole, command = (None, None) if text is None else statusline_spans(text)
        if whole is None or command is None:
            return
        value = json.loads(text[whole[0]:whole[1]])
        if not isinstance(value, dict) or value.get("type") != "command":
            return
        wrapped = statusline_wrapped(value.get("command"), scripts)
        if wrapped is None:
            return
        if wrapped:
            write_settings(settings, text[:command[0]] + json.dumps(wrapped, ensure_ascii=False) + text[command[1]:])
        else:
            write_settings(settings, remove_member(text, "statusLine"))
    except (OSError, ValueError):
        return


if __name__ == "__main__":
    operations = {"preflight": preflight, "install": install, "uninstall": uninstall}
    words = sys.argv[1:]
    QUIET = words[1:] == ["--quiet"] and words[0] == "install"
    if QUIET:
        words = words[:1]
    if len(words) != 1 or words[0] not in operations:
        raise SystemExit("usage: shell_integration.py preflight|install [--quiet]|uninstall")
    operations[words[0]]()
