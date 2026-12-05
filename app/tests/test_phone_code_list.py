"""The phone page's list of its own files (server.py PHONE_CODE) against the files
the page loads. A merge changes files on disk with no restart, and the phone
reloads itself when the mark over that list moves (server.py _phone_code_mark),
and only then: a new version of the board does not reload it. So a script or a
sheet the page loads that the list leaves out is a change the phone would never
pick up. This test reads the page's text, with no board and no browser, and fails
when the page loads a file by path that the list does not name.

  scope      m.html, m-sw.js, and every script (.js) and sheet (.css) PHONE_CODE
             lists
  loads      src= and href= on a script, a link, an image or another tag that
             loads, and the same set as an assignment (el.src = "/x.js"); import(),
             a module's import and from, importScripts, fetch of a script or a
             sheet, new Worker and new SharedWorker, addModule, registering a
             service worker; a sheet's @import. Any other quoted path to a script,
             a sheet or a data file (.js, .css, .json and the like) counts as one
             too, so a list of them in a constant is read as the loads it will be
  names      a path a call takes through a name (addModule(WORKLET_URL)) is read
             from where the name is set in the same file. A call whose path
             cannot be read fails the test, to be named; a worker made from the
             page's own text (URL.createObjectURL) is no file
  leaves out only the files EXCLUDED names, each with its reason. A picture
             (the icons, the squid) is not code, and an address with a scheme,
             another site's or a place in the page (#land) is no file of this
             folder: none of those is a file the mark could miss
  scanner    each way of loading is shown caught on a sample, so a way the scanner
             stopped reading cannot pass as a page that loads nothing

    python3 -m unittest tests/test_phone_code_list.py
"""

import ast
import re
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent

# What PHONE_CODE leaves out on purpose, each with its reason (server.py's comment on PHONE_CODE
# gives them). A name ending in "/" is a folder: every file in it
EXCLUDED = {
    "cm-markdown.js": (
        "the vendored editor: it is prebuilt and does not change with a merge, and the worker keeps "
        "its own copy of it until a new cache name in m-sw.js, which is in the list"),
    "fonts/": (
        "the font files and the sheets that name them: they are prebuilt and do not change with a "
        "merge, and the worker keeps its own copy of the board's font sheet until a new cache name "
        "in m-sw.js, which is in the list"),
    "m-manifest.json": (
        "the manifest: data the browser reads for the installed app's name, icons and scope, not "
        "code the page runs"),
    "board-line-worker.js": (
        "the board line's shared worker: board-line.js names it, but the phone asks for a line of its "
        "own (own: true) and never starts it, so a mark over it would reload the phone for code it does "
        "not run (test_the_phone_never_starts_the_line_worker holds the phone to that)"),
}
# a picture is not code, whatever loads it
PICTURES = (".png", ".webp", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".avif")
# an address that is no file of this folder: a scheme, another site, a place in the page
NOT_HERE = re.compile(r"^(#|[a-z][a-z0-9+.-]*:|//)", re.I)
# a path built from parts at run time
BUILT = re.compile(r"""['"+]|\$\{|\{\{""")
# the ways a path is written where a file is meant: not a bare word, always a name with an extension
QUOTED_PATH = re.compile(
    r"""(["'`])((?:\.{0,2}/)?[A-Za-z0-9_@~.+-]+(?:/[A-Za-z0-9_@~.+-]+)*"""
    r"""\.(?:m?js|cjs|css|json|wasm|woff2?|ttf|otf|html?)(?:[?#][^"'`\s]*)?)\1""")
# tags whose src or href is a file the page loads (an anchor's href is a place to go to, not a load)
LOAD_TAG = re.compile(r"<(script|link|img|source|audio|video|iframe|embed|object|image|use)\b([^>]*)>", re.I | re.S)
ATTRIBUTE = re.compile(r"""\b(src|href|data|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.I)
ASSIGNED = re.compile(r"""\.(src|href)\s*=\s*(["'`])([^"'`]*)\2""")
CALL = re.compile(
    r"""(?<![\w$.])(import|importScripts|fetch)\s*\(\s*([^,)]*)"""
    r"""|\bnew\s+(?:[\w$]+\.)*(?:Shared)?Worker\s*\(\s*([^,)]*)"""
    r"""|\.(addModule|register)\s*\(\s*([^,)]*)""")
STATIC_IMPORT = re.compile(r"""(?:^|[;\n])\s*(?:import|export)\b[^;\n"']*?\bfrom\s*(["'])([^"']+)\1"""
                           r"""|(?:^|[;\n])\s*import\s*(["'])([^"']+)\3""")
CSS_IMPORT = re.compile(r"""@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1""")
LITERAL = re.compile(r"""^(["'`])(.*)\1$""", re.S)
CODE_FILE = re.compile(r"\.(m?js|cjs|css)$")
ALWAYS = (("script", "src"), ("link", "href"))   # a file whatever it is called, as a route is not here


def listed() -> tuple:
    """PHONE_CODE, as server.py states it."""
    tree = ast.parse((APP / "server.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "PHONE_CODE" for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError("server.py has no PHONE_CODE")


def kept_by_board() -> tuple:
    """PHONE_KEPT_FILES, as server.py states it: the URL paths the installed app keeps by mark."""
    tree = ast.parse((APP / "server.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "PHONE_KEPT_FILES" for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError("server.py has no PHONE_KEPT_FILES")


def kept_by_worker() -> list:
    """KEPT_FILES, as the phone's worker states it."""
    found = re.search(r"const KEPT_FILES = \[(.*?)\];", (APP / "m-sw.js").read_text(encoding="utf-8"), re.S)
    assert found, "m-sw.js has no KEPT_FILES"
    return re.findall(r"\"([^\"]+)\"", found.group(1))


def named(text: str, ident: str):
    """What a name is set to where the text sets it: its string, "blob" when it is made from the
    page's own text, or None when that cannot be read."""
    for found in re.finditer(r"(?:const|let|var)\s+" + re.escape(ident) + r"\s*=\s*([^;\n]*)", text):
        value = found.group(1).strip()
        if "URL.createObjectURL(" in value:
            return "blob"
        literal = LITERAL.match(value)
        if literal:
            return literal.group(2)
    if re.search(r"\b" + re.escape(ident) + r"\s*=\s*URL\.createObjectURL\(", text):
        return "blob"
    return None


def loads(text: str) -> list:
    """Every file the text asks for, as (how, path, always): path is None when a call's path cannot
    be read, and always is True where it is a file whatever it is called. A worker made from the
    page's own text is left out."""
    found = []
    for tag in LOAD_TAG.finditer(text):
        for attr in ATTRIBUTE.finditer(tag.group(2)):
            kind, name = tag.group(1).lower(), attr.group(1).lower()
            path = attr.group(2) if attr.group(2) is not None else attr.group(3)
            if BUILT.search(path):
                # a script or a sheet made up at run time is not read; any other tag's is no sheet or script
                if (kind, name) in ALWAYS:
                    found.append((f"<{kind} {name}=>", None, True))
                continue
            found.append((f"<{kind} {name}=>", path, (kind, name) in ALWAYS))
    for assigned in ASSIGNED.finditer(text):
        if not BUILT.search(assigned.group(3)):
            found.append((f".{assigned.group(1)} =", assigned.group(3), False))
    for call in CALL.finditer(text):
        if call.group(1):
            how, arg = call.group(1) + "()", call.group(2)
        elif call.group(3) is not None:
            how, arg = "new Worker()", call.group(3)
        else:
            how, arg = "." + call.group(4) + "()", call.group(5)
        arg = arg.strip()
        literal = LITERAL.match(arg)
        if literal:
            path = literal.group(2)
        elif re.fullmatch(r"[A-Za-z_$][\w$]*", arg):
            path = named(text, arg)
            if path == "blob":
                continue
        elif arg.startswith("URL.createObjectURL("):
            continue
        else:
            path = None
        # a fetch is of anything: only one of a script or a sheet is a file of the page
        if how == "fetch()" and (path is None or not CODE_FILE.search(path.split("?")[0].split("#")[0])):
            continue
        found.append((how, path, True))
    for static in STATIC_IMPORT.finditer(text):
        found.append(("import from", static.group(2) or static.group(4), True))
    for sheet in CSS_IMPORT.finditer(text):
        found.append(("@import", sheet.group(2), True))
    for quoted in QUOTED_PATH.finditer(text):
        found.append(("a quoted path", quoted.group(2), False))
    return found


def here(path: str) -> str:
    """A path as the board names its files: no query, no fragment, no leading slash."""
    path = path.split("?")[0].split("#")[0].lstrip("/")
    return path[2:] if path.startswith("./") else path


def covered(path: str, names: tuple) -> bool:
    """Whether a path is a file the list names, or one of the ones left out."""
    path = here(path)
    return path in names or any(path == out or (out.endswith("/") and path.startswith(out)) for out in EXCLUDED)


def missing(name: str, text: str, names: tuple) -> list:
    """What the text loads that the list does not cover, one line for each file."""
    by_path: dict = {}
    for how, path, always in loads(text):
        if path is None:
            by_path.setdefault(None, []).append(how)
            continue
        if not path or NOT_HERE.match(path) or here(path).lower().endswith(PICTURES):
            continue
        # a file is told by its extension; a script tag's or a link's is a file under any name
        if not always and not re.search(r"\.[A-Za-z0-9]+$", here(path)):
            continue
        if not covered(path, names):
            by_path.setdefault(here(path), []).append(how)
    problems = []
    for path, hows in by_path.items():
        if path is None:
            problems.append(f"{name}: {', '.join(sorted(set(hows)))} takes a path this test cannot read: "
                            "set it in a constant of its own")
        else:
            problems.append(f"{name}: loads {path} ({', '.join(sorted(set(hows)))}), which PHONE_CODE does not list")
    return problems


def scanned() -> list:
    """The files whose text is read: the page, its worker, and each script and sheet of the list."""
    files = ["m.html", "m-sw.js"]
    for name in listed():
        if name.endswith((".js", ".css")) and name not in files:
            files.append(name)
    return files


class PhoneCodeList(unittest.TestCase):
    def test_every_file_the_page_loads_is_in_the_list(self):
        names = listed()
        problems = []
        for name in scanned():
            problems += missing(name, (APP / name).read_text(encoding="utf-8"), names)
        self.assertEqual(problems, [], "\n" + "\n".join(problems) + (
            "\n\nAdd the file to PHONE_CODE in server.py (and to BOARD_CODE if the board's page loads it too), "
            "or, only if a merge never changes it, to EXCLUDED here with its reason."))

    def test_every_file_the_list_names_is_there(self):
        gone = [name for name in listed() if not (APP / name).is_file()]
        self.assertEqual(gone, [], "PHONE_CODE names files that are not in this folder: a mark over them never moves")

    def test_each_file_left_out_is_still_asked_for_and_is_not_listed(self):
        # a left-out file the page no longer asks for would stay on the list, hiding the next one
        text = "\n".join((APP / name).read_text(encoding="utf-8") for name in scanned())
        for out in EXCLUDED:
            self.assertIn(out, text, f"nothing the page is made of names {out} any more: take it off EXCLUDED")
            self.assertNotIn(out, listed(), f"{out} is left out for a reason ({EXCLUDED[out]}) but PHONE_CODE lists it")

    def test_server_py_says_why_each_is_left_out(self):
        source = (APP / "server.py").read_text()
        start = source.index("# The files the phone page loads, beside this one")
        comment = " ".join(re.sub(r"^#\s*", "", line) for line in source[start:source.index("PHONE_CODE = (", start)].splitlines())
        for word in ("vendored editor", "font files", "manifest", "board-line-worker.js"):
            self.assertIn(word, comment, f"server.py's comment on PHONE_CODE does not say why the {word} is left out")

    def test_the_phone_never_starts_the_line_worker(self):
        # board-line.js starts the shared worker unless the page asks for a line of its own (own), so
        # the worker stays off the list only while every line the phone page opens is its own
        page = (APP / "m.html").read_text(encoding="utf-8")
        calls = re.findall(r"BoardLine\.connect\(([^;]*)\)\s*;", page)
        self.assertTrue(calls, "m.html opens no board line: see whether board-line-worker.js still belongs on EXCLUDED")
        for call in calls:
            self.assertRegex(call, r"\bown:\s*true\b",
                             f"m.html opens a board line that is not its own ({call}): the phone would start "
                             "board-line-worker.js, so take it off EXCLUDED and put it in PHONE_CODE")
        self.assertRegex((APP / "board-line.js").read_text(encoding="utf-8"),
                         r"browserFeed\(hear,\s*page\.own\s*===\s*true\)",
                         "board-line.js no longer reads own as a line of the page's own")


class PhoneKeptFiles(unittest.TestCase):
    """The files the installed app keeps between starts (server.py PHONE_KEPT_FILES, the worker's
    KEPT_FILES): the board lists a mark for each with every open, and the worker answers a file from
    its kept copy only for a path it holds in its own list, so the two have to be the same list."""

    def test_the_workers_kept_list_is_the_boards(self):
        board, worker = kept_by_board(), kept_by_worker()
        self.assertEqual(len(worker), len(set(worker)), "the worker's KEPT_FILES names a path twice")
        self.assertEqual(sorted(worker), sorted(board),
                         "m-sw.js KEPT_FILES and server.py PHONE_KEPT_FILES are not the same list: a file in only "
                         "one is never kept by mark, or is kept and never listed")

    def test_the_boards_kept_list_is_the_phone_code_without_the_page_and_the_worker_plus_the_squid(self):
        board = kept_by_board()
        self.assertEqual(len(board), len(set(board)), "PHONE_KEPT_FILES names a path twice")
        expected = {"/" + name for name in listed() if name not in ("m.html", "m-sw.js")} | {"/m-splash-squid.png"}
        self.assertEqual(set(board), expected,
                         "PHONE_KEPT_FILES is PHONE_CODE less m.html (the open of /m answers for it) and m-sw.js "
                         "(the browser asks for its worker itself), and with the squid")

    def test_every_kept_path_is_a_file_the_board_serves(self):
        source = (APP / "server.py").read_text()
        for path in kept_by_board():
            self.assertTrue(f'"{path}"' in source or path[1:] in source, f"server.py has no route for {path}")
            self.assertTrue((APP / ("assets/" + path[1:] if path.endswith(".png") else path[1:])).is_file(), f"{path} is not there")


class ScannerSees(unittest.TestCase):
    """Each way a page loads a file, caught on a sample: the test above is only as good as this."""

    NAMES = ("m.html", "m-sw.js", "card-logic.js", "card-tokens.css")

    def caught(self, text: str) -> list:
        return missing("sample", text, self.NAMES)

    def test_each_way_of_loading_is_caught_when_the_list_leaves_the_file_out(self):
        samples = {
            "script tag": '<script src="/new.js"></script>',
            "script tag with no extension": '<script src="/new"></script>',
            "script tag on several lines": '<script\n  defer\n  src="/new.js"></script>',
            "script tag in single quotes": "<script src='/new.js'></script>",
            "sheet link": '<link rel="stylesheet" href="/new.css">',
            "preload link": '<link rel="preload" href="/new.js" as="script">',
            "other link": '<link rel="prefetch" href="/other.webmanifest">',
            "link made in script": 'const s = document.createElement("link"); s.href = "/new.css";',
            "script made in script": 'const s = document.createElement("script"); s.src = "/new.js";',
            "dynamic import": 'const m = await import("/new.js");',
            "worker scripts": 'importScripts("/new.js");',
            "worker scripts, several": 'importScripts("/card-logic.js", "/new.js");',
            "worker": 'const w = new Worker("/new.js");',
            "worker with options": 'const w = new Worker("/new.js", { type: "module" });',
            "shared worker": 'const w = new SharedWorker("/new.js");',
            "shared worker through a name": 'const w = new root.SharedWorker(WORKER_URL, "x");\nconst WORKER_URL = "/new.js";',
            "audio worklet": 'await ctx.audioWorklet.addModule("/new.js");',
            "service worker": 'navigator.serviceWorker.register("/new.js", { scope: "/m" });',
            "fetch of a script": 'const code = await fetch("/new.js");',
            "fetch of a sheet": 'const css = await fetch("/new.css?v=2");',
            "fetch of a script in a template string": "await fetch(`/new.js`);",
            "static import": 'import { a } from "/new.js";',
            "side-effect import": 'import "/new.js";',
            "sheet import": '@import "/new.css";',
            "sheet import by url": '@import url("/new.css");',
            "a list of scripts in a constant": 'const MORE = ["/card-logic.js", "/new.js"];',
            "a path named once, used later": 'const URL_OF = "/new.js";\nawait ctx.audioWorklet.addModule(URL_OF);',
            "a path in a folder": '<script src="/lib/new.js"></script>',
            "a relative path": '<script src="new.js"></script>',
            "a path with a query": '<script src="/new.js?v=3"></script>',
            "a fake script of the proof": '<script src="/fake-new-thing.js"></script>',
        }
        for label, text in samples.items():
            with self.subTest(label):
                found = self.caught(text)
                self.assertTrue(found, f"a page that loads this passed: {text}")
                self.assertTrue(all("PHONE_CODE" in line and ("new" in line or "other" in line) for line in found), found)

    def test_a_load_whose_path_cannot_be_read_is_not_passed_over(self):
        for text in ('new Worker(somewhere())', 'importScripts(a + b)', 'x.addModule(pick())', 'import(path + ".js")',
                     'const w = new Worker(address);', 'const s = \'<script src="\' + url + \'"></script>\';'):
            with self.subTest(text):
                found = self.caught(text)
                self.assertTrue(found, f"a load with no readable path passed: {text}")
                self.assertIn("cannot read", found[0])

    def test_what_is_covered_or_is_no_file_here_passes(self):
        fine = {
            "a listed script": '<script src="/card-logic.js"></script>',
            "a listed script with a query": '<script src="/card-logic.js?v=2"></script>',
            "a listed sheet": '<link rel="stylesheet" href="/card-tokens.css">',
            "the page's own worker": 'navigator.serviceWorker.register("/m-sw.js", { scope: "/m" });',
            "the vendored editor": 'const VENDORED = "/cm-markdown.js";',
            "a font sheet": 'const links = ["/fonts/board.css", "/fonts/inter.css"];',
            "a font file": 'const f = "/fonts/ibm-plex-sans-latin.woff2";',
            "the manifest": '<link rel="manifest" href="/m-manifest.json">',
            "an icon": '<link rel="apple-touch-icon" href="/m-icon-180.png">',
            "a picture made in script": 'img.src = "/assets/ticket-1.webp";',
            "a place in the page": '<use href="#land"></use>',
            "another site": '<link rel="stylesheet" href="https://example.com/new.css">',
            "a data address": 'img.src = "data:image/png;base64,AAAA";',
            "a worker made from the page's own text": 'address = URL.createObjectURL(new Blob(["x"]));\nconst w = new Worker(address);',
            "a worker made from a text, in the call": 'const w = new Worker(URL.createObjectURL(blob));',
            "a name set to a listed file": 'const WORKLET_URL = "/card-logic.js";\nawait c.audioWorklet.addModule(WORKLET_URL);',
            "a fetch of the board's state": 'await fetch("/m/state?since=3");',
            "an image built in text": "const t = '<img class=\"shot\" src=\"' + href + '\">';",
            "a link to another page": '<a href="/m?box=3">a card</a>',
            "a link to the license": '<a href="https://github.com/AsteroidHunter/facilitator/blob/main/LICENSE.md">license</a>',
            "words that only name a file": '// the file card-logic.js is loaded first',
        }
        for label, text in fine.items():
            with self.subTest(label):
                self.assertEqual(self.caught(text), [], f"covered, or no file here, but caught: {text}")


if __name__ == "__main__":
    unittest.main()
