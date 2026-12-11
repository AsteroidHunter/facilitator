"""The magic box's checks on the web, exercised with made-up name lookups and
made-up connections, so nothing here reaches the network.

What is proved:

  address   only https; no name or password in it; this computer, the home
            network, the tailnet and every other address that is not global
            are refused, whether written as a name, a number, or an IPv4
            address inside an IPv6 one; a name that resolves to even one such
            address is refused; a public name passes with its addresses.
  pinning   the connection goes to the checked address, with the name kept
            for the certificate, and is never looked up again.
  redirects followed by hand, each hop checked again: a hop to the home
            network or to http is refused, and the sixth hop is refused.
  framing   the browsers' rule, on the header sets seen from real sites on
            2026-10-07 and on the edges of the rule.
  preview   title and description from a page's own and Open Graph tags, as
            plain capped text.
  picture   a web picture is kept whole or refused; a page is not a picture.
  check     the design width a page says it is wide on purpose; what a board
            page's verdict may carry; a page held as a candidate, taken by one
            page for a lease and answered once; no board page open, no wait;
            what a refusal tells an agent.
  store     what a page keeps of itself: its shape, its size, and whose it is.

    python3 -m unittest tests/test_magic_box.py

server.py is found by walking up from this file, or by FACILITATOR_SERVER
pointing straight at it.
"""

import hashlib
import http.client
import importlib.util
import io
import os
import re
import socket
import tempfile
import threading
import time
import types
import unittest
from pathlib import Path
from urllib.parse import quote


def _find_server():
    named = os.environ.get("FACILITATOR_SERVER")
    if named:
        return Path(named)
    for parent in Path(__file__).resolve().parents:
        if (parent / "server.py").is_file():
            return parent / "server.py"
    raise AssertionError("server.py was not found above this test")


def _load():
    os.environ.setdefault("FACILITATOR_LOG_DIR", tempfile.mkdtemp(prefix="facil-magiclog-"))
    spec = importlib.util.spec_from_file_location("facilitator_server_magic", _find_server())
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SERVER = _load()


def lookup(table):
    """A name lookup that answers from a table and never asks DNS."""
    def resolve(host, port, type=0):
        if host not in table:
            raise socket.gaierror("no such name")
        return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))
                for ip in table[host]]
    return resolve


def headers(text):
    return http.client.parse_headers(io.BytesIO(text.encode("latin-1") + b"\r\n"))


class Site:
    """Made-up answers by address: (status, header text, body)."""

    def __init__(self, answers):
        self.answers, self.asked = answers, []

    def connect(self, host, ip, port, timeout):
        site = self

        class Conn:
            def request(self, method, path, headers=None):
                self.url = f"https://{host}{'' if port == 443 else ':' + str(port)}{path}"
                site.asked.append((self.url, ip))

            def getresponse(self):
                status, head, body = site.answers[self.url]
                parsed, stream = headers(head), io.BytesIO(body)
                return types.SimpleNamespace(status=status, headers=parsed, read=stream.read,
                                             getheader=lambda name, default=None: parsed.get(name, default))

            def close(self):
                pass

        return Conn()


PUBLIC = {"example.org": ["93.184.215.14"], "en.m.wikipedia.org": ["185.15.59.224", "2a02:ec80:300:ed1a::1"],
          "upload.example.org": ["93.184.215.20"]}


class Address(unittest.TestCase):
    def refused(self, text, table=None, status=400):
        with self.assertRaises(SERVER._MagicRefused) as caught:
            SERVER._magic_address(text, lookup(table or {}))
        self.assertEqual(caught.exception.status, status, text)

    def test_only_https_without_credentials(self):
        for text in ["http://example.org/", "ftp://example.org/", "javascript:alert(1)", "//example.org",
                     "https://", "https://user:pw@example.org/", "https://user@example.org/",
                     "https://example.org/a b", "https://example.org/\\x", "https://example.org:99999/", ""]:
            self.refused(text, PUBLIC)

    def test_this_computer_and_the_home_network_are_refused(self):
        for text in ["https://localhost/", "https://printer.local/", "https://nas.home.arpa/", "https://box.lan/",
                     "https://mac.tail1234.ts.net/", "https://intranet/", "https://app.localhost/",
                     "https://127.0.0.1/", "https://10.0.0.2/", "https://172.16.4.4/", "https://192.168.1.1/",
                     "https://169.254.169.254/", "https://100.101.102.103/", "https://0.0.0.0/",
                     "https://[::1]/", "https://[fc00::1]/", "https://[fe80::1]/", "https://[::ffff:192.168.1.1]/",
                     "https://[2002:c0a8:101::1]/", "https://224.0.0.1/", "https://192.0.2.1/"]:
            self.refused(text, PUBLIC)

    def test_a_public_name_that_also_resolves_home_is_refused(self):
        self.refused("https://rebind.example/", {"rebind.example": ["93.184.215.14", "192.168.1.10"]})
        self.refused("https://inside.example/", {"inside.example": ["10.1.2.3"]})
        self.refused("https://missing.example/", {}, status=502)

    def test_a_public_name_passes_with_its_addresses(self):
        text, host, port, ips = SERVER._magic_address("https://en.m.wikipedia.org/wiki/Mars", lookup(PUBLIC))
        self.assertEqual((text, host, port), ("https://en.m.wikipedia.org/wiki/Mars", "en.m.wikipedia.org", 443))
        self.assertEqual(ips, PUBLIC["en.m.wikipedia.org"])
        self.assertEqual(SERVER._magic_address("https://93.184.215.14:8443/x", lookup({}))[3], ["93.184.215.14"])


class Pinning(unittest.TestCase):
    def test_the_connection_goes_to_the_checked_address_with_the_name_for_tls(self):
        made = {}

        class Wrapped:
            pass

        class Context:
            def wrap_socket(self, sock, server_hostname=None):
                made["sni"] = server_hostname
                return Wrapped()

        real = SERVER.socket.create_connection
        SERVER.socket.create_connection = lambda address, timeout=None: made.setdefault("to", address) and object()
        try:
            conn = SERVER._PinnedHTTPS("example.org", "93.184.215.14", 443, 5)
            conn._context = Context()
            conn.connect()
        finally:
            SERVER.socket.create_connection = real
        self.assertEqual(made["to"], ("93.184.215.14", 443))
        self.assertEqual(made["sni"], "example.org")
        self.assertTrue(SERVER._PinnedHTTPS("example.org", "93.184.215.14", 443, 5)._context.check_hostname)


class Redirects(unittest.TestCase):
    def fetch(self, answers, start, table=PUBLIC, limit=1024):
        site = Site(answers)
        return SERVER._magic_fetch(start, limit, resolve=lookup(table), connect=site.connect), site

    def test_redirects_are_followed_and_each_hop_checked(self):
        answers = {"https://example.org/a": (302, "Location: /b", b""),
                   "https://example.org/b": (301, "Location: https://en.m.wikipedia.org/wiki/Mars", b""),
                   "https://en.m.wikipedia.org/wiki/Mars": (200, "Content-Type: text/html", b"<title>Mars</title>")}
        (url, host, status, _h, body, whole), site = self.fetch(answers, "https://example.org/a")
        self.assertEqual((url, host, status, body, whole),
                         ("https://en.m.wikipedia.org/wiki/Mars", "en.m.wikipedia.org", 200, b"<title>Mars</title>", True))
        self.assertEqual([ip for _url, ip in site.asked], ["93.184.215.14", "93.184.215.14", "185.15.59.224"])

    def test_a_hop_home_or_to_http_is_refused(self):
        for where in ["https://192.168.1.1/admin", "http://example.org/", "https://router.local/"]:
            with self.assertRaises(SERVER._MagicRefused) as caught:
                self.fetch({"https://example.org/a": (302, f"Location: {where}", b"")}, "https://example.org/a")
            self.assertEqual(caught.exception.status, 400, where)

    def test_the_sixth_redirect_is_refused(self):
        answers = {f"https://example.org/{n}": (302, f"Location: /{n + 1}", b"") for n in range(7)}
        with self.assertRaises(SERVER._MagicRefused) as caught:
            self.fetch(answers, "https://example.org/0")
        self.assertIn("redirected more than 5", caught.exception.words)
        answers[f"https://example.org/5"] = (200, "Content-Type: text/html", b"ok")
        self.assertEqual(self.fetch(answers, "https://example.org/0")[0][4], b"ok")

    def test_a_body_is_cut_at_the_limit_and_says_so(self):
        answers = {"https://example.org/big": (200, "Content-Type: image/png", b"x" * 2000)}
        (_u, _h, _s, _hd, body, whole), _site = self.fetch(answers, "https://example.org/big", limit=1000)
        self.assertEqual((len(body), whole), (1000, False))

    def test_a_site_that_cannot_be_reached_is_a_502(self):
        def fail(*args):
            raise ConnectionRefusedError()
        with self.assertRaises(SERVER._MagicRefused) as caught:
            SERVER._magic_fetch("https://example.org/", 10, resolve=lookup(PUBLIC), connect=fail)
        self.assertEqual(caught.exception.status, 502)


class Framing(unittest.TestCase):
    def check(self, text):
        return SERVER._magic_frameable(headers(text))

    def test_header_sets_seen_on_real_sites(self):
        self.assertEqual(self.check("Content-Type: text/html"), (True, ""))                       # Wikipedia
        self.assertEqual(self.check("X-Frame-Options: SAMEORIGIN"), (False, "X-Frame-Options SAMEORIGIN"))  # Google
        self.assertEqual(self.check("X-Frame-Options: deny\r\nContent-Security-Policy: frame-ancestors 'none'"),
                         (False, "Content-Security-Policy frame-ancestors"))                     # GitHub
        self.assertEqual(self.check("X-Frame-Options: DENY"), (False, "X-Frame-Options DENY"))    # MDN

    def test_frame_ancestors_wins_over_x_frame_options(self):
        self.assertEqual(self.check("X-Frame-Options: DENY\r\nContent-Security-Policy: frame-ancestors *"), (True, ""))
        self.assertEqual(self.check("Content-Security-Policy: default-src 'self'; frame-ancestors http: https:"), (True, ""))
        for sources in ["'self'", "https:", "https://*.example.org", "'none'", ""]:
            self.assertFalse(self.check(f"Content-Security-Policy: frame-ancestors {sources}")[0], sources)
        self.assertFalse(self.check("Content-Security-Policy: frame-ancestors *\r\n"
                                    "Content-Security-Policy: frame-ancestors 'self'")[0])
        self.assertFalse(self.check("Content-Security-Policy: frame-ancestors *, frame-ancestors 'self'")[0])

    def test_what_browsers_ignore_is_ignored(self):
        self.assertTrue(self.check("Content-Security-Policy-Report-Only: frame-ancestors 'none'")[0])
        self.assertTrue(self.check("X-Frame-Options: ALLOW-FROM https://example.org")[0])
        self.assertTrue(self.check("X-Frame-Options: ALLOWALL")[0])
        self.assertTrue(self.check("Content-Security-Policy: default-src 'self'")[0])
        self.assertFalse(self.check("X-Frame-Options: SAMEORIGIN, DENY")[0])


class Preview(unittest.TestCase):
    def test_open_graph_first_then_the_page_own(self):
        page = (b"<html><head><title> Mars - Wikipedia </title>"
                b"<meta property='og:title' content='Mars &amp; moons'>"
                b"<meta name='description' content='The fourth\nplanet.'>"
                b"<meta property='og:site_name' content='Wikipedia'></head><body>x</body></html>")
        found = SERVER._magic_preview(page, headers("Content-Type: text/html; charset=utf-8"), "en.m.wikipedia.org")
        self.assertEqual(found, {"title": "Mars & moons", "description": "The fourth planet.", "site": "Wikipedia"})

    def test_missing_tags_fall_back_and_long_ones_are_cut(self):
        page = b"<title>" + b"t" * 400 + b"</title><script>var a='<title>no</title>'</script>"
        found = SERVER._magic_preview(page, headers("Content-Type: text/html"), "example.org")
        self.assertEqual(len(found["title"]), 200)
        self.assertTrue(found["title"].endswith("…"))
        self.assertEqual((found["description"], found["site"]), ("", "example.org"))

    def test_a_page_in_another_charset(self):
        page = '<meta charset="iso-8859-1"><title>Caf\xe9</title>'.encode("latin-1")
        self.assertEqual(SERVER._magic_preview(page, headers("Content-Type: text/html"), "x.org")["title"], "Café")


class Websites(unittest.TestCase):
    def website(self, head, status=200, body=b"<title>A page</title>"):
        site = Site({"https://example.org/": (status, head, body)})
        return SERVER._magic_website("https://example.org/", resolve=lookup(PUBLIC), connect=site.connect)[0]

    def test_frame_or_preview(self):
        self.assertEqual(self.website("Content-Type: text/html")["shown"], "frame")
        refused = self.website("Content-Type: text/html\r\nX-Frame-Options: SAMEORIGIN")
        self.assertEqual((refused["shown"], refused["reason"]), ("preview", "X-Frame-Options SAMEORIGIN"))
        self.assertEqual(refused["preview"]["title"], "A page")
        self.assertEqual(self.website("Content-Type: text/html", status=403)["reason"], "the site answered 403")
        self.assertEqual(self.website("Content-Type: application/pdf")["reason"], "not a web page")

    def test_a_web_picture_is_whole_or_refused(self):
        png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
        site = Site({"https://upload.example.org/p.png": (200, "Content-Type: image/png", png),
                     "https://upload.example.org/gone.png": (404, "Content-Type: text/html", b"no")})
        fetch = dict(resolve=lookup(PUBLIC), connect=site.connect)
        self.assertEqual(SERVER._magic_web_picture("https://upload.example.org/p.png", **fetch),
                         (png, "upload.example.org"))
        with self.assertRaises(SERVER._MagicRefused) as caught:
            SERVER._magic_web_picture("https://upload.example.org/gone.png", **fetch)
        self.assertEqual(caught.exception.status, 502)
        real = SERVER.MAGIC_IMAGE_MAX
        SERVER.MAGIC_IMAGE_MAX = 10
        try:
            with self.assertRaises(SERVER._MagicRefused) as caught:
                SERVER._magic_web_picture("https://upload.example.org/p.png", **fetch)
            self.assertEqual(caught.exception.status, 413)
        finally:
            SERVER.MAGIC_IMAGE_MAX = real
        self.assertIsNone(SERVER._magic_picture_ext(b"<html>not a picture</html>"))

    PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64

    def pictures(self, text, answers=None, **limits):
        """_magic_markdown_pictures on made-up sites; (new text, files, the addresses asked)."""
        site = Site(answers or {"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", self.PNG)})
        new, files = SERVER._magic_markdown_pictures(text, resolve=lookup(PUBLIC), connect=site.connect)
        return new, files, [url for url, _ip in site.asked]

    def test_a_markdown_boxs_web_pictures_are_downloaded_once_and_kept(self):
        png = self.PNG
        gone = (404, "Content-Type: text/html", b"no")
        text = ("![a goat](https://upload.example.org/Goat.png)\n"
                "![again](<https://upload.example.org/Goat.png> \"title\")\n"
                "![mine](/uploads/x.jpg) [a link](https://upload.example.org/gone.png)\n"
                "```\n![fenced](https://upload.example.org/gone.png)\n```\n")
        new, files, asked = self.pictures(text, {"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", png),
                                                 "https://upload.example.org/gone.png": gone})
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0][1], png)
        name = files[0][0]
        self.assertEqual(name, f"{int(hashlib.sha256(png).hexdigest()[:15], 16):019d}-Goat.png")
        self.assertEqual(new.count("![a goat](/uploads/" + name + ")"), 1)
        self.assertIn("![again](/uploads/" + name + ")", new)
        self.assertIn("![mine](/uploads/x.jpg) [a link](https://upload.example.org/gone.png)", new)
        self.assertIn("![fenced](https://upload.example.org/gone.png)", new)
        self.assertEqual(asked, ["https://upload.example.org/Goat.png"])
        with tempfile.TemporaryDirectory() as tmp:
            real = SERVER.UPLOADS
            SERVER.UPLOADS = Path(tmp) / "uploads"
            try:
                self.assertEqual(SERVER._magic_keep_pictures(files), [name])
                self.assertEqual((SERVER.UPLOADS / name).read_bytes(), png)
                self.assertEqual([p.name for p in SERVER.UPLOADS.iterdir()], [name])
            finally:
                SERVER.UPLOADS = real

    def test_a_markdown_box_with_a_bad_picture_is_refused_whole(self):
        site = Site({"https://upload.example.org/gone.png": (404, "Content-Type: text/html", b"no"),
                     "https://upload.example.org/page.png": (200, "Content-Type: text/html", b"<html>x</html>")})
        fetch = dict(resolve=lookup(PUBLIC), connect=site.connect)
        for text, status in [("![x](https://upload.example.org/gone.png)", 502),
                             ("![x](https://upload.example.org/page.png)", 415),
                             ("hi\n![x](https://192.168.1.1/p.png)", 400)]:
            with self.assertRaises(SERVER._MagicRefused, msg=text) as caught:
                SERVER._magic_markdown_pictures(text, **fetch)
            self.assertEqual(caught.exception.status, status, text)

    def test_finding_pictures_is_one_pass_over_the_text(self):
        # the old pattern took 2 s for 40 KB of "![" and 8 s for 80 KB; each of these
        # 1 MiB posts is now a fraction of a second, and another thread keeps running
        mib = 1 << 20
        odd = {"![": "![" * (mib // 2), "![a](": "![a](" * (mib // 5), "address": "![a](https://" + "a" * mib,
               "lines": "![[[\n" * (mib // 5), "ticks": "![`" * (mib // 3), "escapes": "\\![" * (mib // 3),
               "parens": "![a](" + "(" * mib, "closers": "![a" + "]" * mib}
        ran, stop = [0], threading.Event()

        def other():
            while not stop.is_set():
                ran[0] += 1
                time.sleep(0.001)
        thread = threading.Thread(target=other)
        thread.start()
        try:
            for name, text in odd.items():
                began = time.perf_counter()
                SERVER._magic_md_find(text)
                self.assertLess(time.perf_counter() - began, 1.5, name)
        finally:
            stop.set()
            thread.join()
        self.assertGreater(ran[0], 20, "another thread must keep running while the pictures are found")

    def test_pictures_in_code_are_left_alone_and_never_fetched(self):
        text = ("To show one write `![goat](https://upload.example.org/inline.png)` and ``![a](https://upload.example.org/two.png)``.\n"
                "\n"
                "    ![indented](https://upload.example.org/indent.png)\n"
                "\t![tabbed](https://upload.example.org/tab.png)\n"
                "\n"
                "> ```\n"
                "> ![quoted](https://upload.example.org/quote.png)\n"
                "> ```\n"
                "\n"
                "~~~\n![tilde](https://upload.example.org/tilde.png)\n~~~\n"
                "- item\n    ![in a list](https://upload.example.org/Goat.png)\n")
        new, files, asked = self.pictures(text)
        self.assertEqual(asked, ["https://upload.example.org/Goat.png"])
        for name in ("inline", "two", "indent", "tab", "quote", "tilde"):
            self.assertIn(f"https://upload.example.org/{name}.png", new)
        self.assertNotIn("https://upload.example.org/Goat.png", new)
        self.assertIn("![in a list](/uploads/", new)
        self.assertEqual(SERVER._magic_md_find("a ``` b\n![x](https://upload.example.org/Goat.png)")[0][2],
                         "https://upload.example.org/Goat.png", "three backticks in a line that is no fence are a code span")
        self.assertEqual(len(SERVER._magic_md_find("> a\n![x](https://upload.example.org/Goat.png)")), 1,
                         "the quote has ended")

    def test_a_title_after_the_address_is_dropped(self):
        for tail in (' "A title"', " 'A title'", " (A title)", "", "  \"x\" "):
            for wrapped in ("https://upload.example.org/Goat.png", "<https://upload.example.org/Goat.png>"):
                new, files, _asked = self.pictures(f"![a]({wrapped}{tail})")
                self.assertEqual(new, "![a](/uploads/" + files[0][0] + ")", (wrapped, tail))
        new, files, _asked = self.pictures("![a](https://upload.example.org/Goat.png) ok")
        self.assertEqual(new, "![a](/uploads/" + files[0][0] + ") ok")
        with self.assertRaises(SERVER._MagicRefused) as caught:
            SERVER._magic_md_find("![a](https://upload.example.org/Goat.png and more)")
        self.assertEqual(caught.exception.status, 400)

    def test_the_pictures_of_a_post_are_fetched_four_at_a_time(self):
        png, live, most, lock = self.PNG, [0], [0], threading.Lock()

        class Slow:
            def connect(self, host, ip, port, timeout):
                class Conn:
                    def request(self, method, path, headers=None):
                        with lock:
                            live[0] += 1
                            most[0] = max(most[0], live[0])
                        time.sleep(0.1)

                    def getresponse(self):
                        with lock:
                            live[0] -= 1
                        parsed, stream = headers("Content-Type: image/png"), io.BytesIO(png + os.urandom(8))
                        return types.SimpleNamespace(status=200, headers=parsed, read=stream.read,
                                                     getheader=lambda name, default=None: parsed.get(name, default))

                    def close(self):
                        pass
                return Conn()
        text = "\n".join(f"![p](https://upload.example.org/p{i}.png)" for i in range(12))
        began = time.monotonic()
        new, files = SERVER._magic_markdown_pictures(text, resolve=lookup(PUBLIC), connect=Slow().connect)
        self.assertEqual(len(files), 12)
        self.assertEqual(most[0], 4)
        self.assertLess(time.monotonic() - began, 1.1, "twelve at 0.1 s each, four at once, not one after another")

    def test_a_post_whose_pictures_are_too_large_or_too_slow_is_refused_in_words(self):
        pictures = {f"https://upload.example.org/p{i}.png": (200, "Content-Type: image/png", self.PNG + bytes([i]) * 100)
                    for i in range(3)}
        text = "\n".join(f"![p]({a})" for a in pictures)
        real = SERVER.MAGIC_POST_BYTES
        SERVER.MAGIC_POST_BYTES = 250
        try:
            with self.assertRaises(SERVER._MagicRefused) as caught:
                self.pictures(text, pictures)
        finally:
            SERVER.MAGIC_POST_BYTES = real
        self.assertEqual(caught.exception.status, 413)
        self.assertIn("together", caught.exception.words)
        site = Site(pictures)
        connect = site.connect

        def slow(*a, **k):
            time.sleep(0.5)
            return connect(*a, **k)
        real = SERVER.MAGIC_POST_SECONDS
        SERVER.MAGIC_POST_SECONDS = 0.2
        began = time.monotonic()
        try:
            with self.assertRaises(SERVER._MagicRefused) as caught:
                SERVER._magic_markdown_pictures(text, resolve=lookup(PUBLIC), connect=slow)
        finally:
            SERVER.MAGIC_POST_SECONDS = real
        self.assertEqual(caught.exception.status, 502)
        self.assertIn("seconds", caught.exception.words)
        self.assertLess(time.monotonic() - began, 0.45, "refused when the time is up, not when the pictures are")

    def test_the_same_picture_is_one_file(self):
        png = self.PNG
        answers = {"https://upload.example.org/a.png": (200, "Content-Type: image/png", png),
                   "https://upload.example.org/b.png": (200, "Content-Type: image/png", png)}
        new, files, asked = self.pictures("![a](https://upload.example.org/a.png) ![b](https://upload.example.org/b.png)", answers)
        self.assertEqual(len(files), 1, "two addresses of one picture are one file")
        self.assertEqual(new.count("/uploads/" + files[0][0]), 2)
        with tempfile.TemporaryDirectory() as tmp:
            real = SERVER.UPLOADS
            SERVER.UPLOADS = Path(tmp) / "uploads"
            try:
                self.assertEqual(SERVER._magic_keep_pictures(files), [files[0][0]])
                again, files2, _asked = self.pictures("![a](https://upload.example.org/a.png)", answers)
                self.assertEqual(again, "![a](/uploads/" + files[0][0] + ")")
                self.assertEqual(SERVER._magic_keep_pictures(files2), [], "posting it again stores nothing new")
                self.assertEqual(len(list(SERVER.UPLOADS.iterdir())), 1)
            finally:
                SERVER.UPLOADS = real

    def test_every_picture_the_renderer_would_print_as_text_is_fetched_or_refused_in_words(self):
        new, files, asked = self.pictures("![a](HTTPS://upload.example.org/Goat.png) ![b](Https://upload.example.org/Goat.png)")
        self.assertEqual(asked, ["https://upload.example.org/Goat.png"], "any case of https is one address, fetched once")
        self.assertEqual(new.count("/uploads/" + files[0][0]), 2)
        refused = {
            "![a](http://upload.example.org/Goat.png)": "only https addresses",
            "![a](HTTP://upload.example.org/Goat.png)": "only https addresses",
            "![a](<http://upload.example.org/Goat.png> \"t\")": "only https addresses",
            "![a](data:image/png;base64,iVBORw0KGgo=)": "as data",
            "![a](DATA:image/png;base64,iVBORw0KGgo=)": "as data",
            "![a][goat]\n\n[goat]: https://upload.example.org/Goat.png": "as a reference",
            "![goat][]\n[goat]: <https://upload.example.org/Goat.png>": "as a reference",
            "![Goat]\n[GOAT]: https://upload.example.org/Goat.png": "as a reference",
        }
        for text, words in refused.items():
            with self.assertRaises(SERVER._MagicRefused, msg=text) as caught:
                SERVER._magic_md_find(text)
            self.assertEqual(caught.exception.status, 400, text)
            self.assertIn(words, caught.exception.words, text)
            self.assertIn("inline as an https address", caught.exception.words, text)
        # left alone: not pictures, or no web picture
        for text in ("[goat]: https://upload.example.org/Goat.png\n[a link][goat]", "![mine](/uploads/x.png)",
                     "![a][nothing]", "[x](data:text/plain,hi)", "```\n![a](data:image/png;base64,AA==)\n```",
                     "`![a](http://example.org/a.png)`"):
            self.assertEqual(SERVER._magic_md_find(text), [], text)

    def test_an_escaped_picture_is_not_a_picture(self):
        text = "\\![a](https://upload.example.org/Goat.png)"
        new, files, asked = self.pictures(text)
        self.assertEqual((new, files, asked), (text, [], []))
        self.assertEqual(len(SERVER._magic_md_find("\\\\![a](https://upload.example.org/Goat.png)")), 1,
                         "a backslash that is itself escaped escapes nothing")

    def test_a_post_that_fails_leaves_no_file_in_uploads(self):
        with tempfile.TemporaryDirectory() as tmp:
            real = SERVER.UPLOADS
            SERVER.UPLOADS = Path(tmp) / "uploads"
            try:
                # a failed write of the second file takes the first away
                with self.assertRaises(OSError):
                    SERVER._magic_keep_pictures([("a" * 32 + ".png", self.PNG), ("b" * 300 + ".png", self.PNG)])
                self.assertEqual(list(SERVER.UPLOADS.iterdir()), [])
                # a file the post found already there stays when the post fails
                SERVER._magic_keep_pictures([("c" * 32 + ".png", self.PNG)])
                made = SERVER._magic_keep_pictures([("c" * 32 + ".png", self.PNG), ("d" * 32 + ".png", self.PNG)])
                self.assertEqual(made, ["d" * 32 + ".png"])
                SERVER._magic_drop_pictures(made)
                self.assertEqual([p.name for p in SERVER.UPLOADS.iterdir()], ["c" * 32 + ".png"])
            finally:
                SERVER.UPLOADS = real

    def test_a_post_the_card_refuses_after_its_pictures_were_kept_takes_them_away(self):
        site = Site({"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", self.PNG)})
        real = SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._run_state_request
        query = SERVER.Query(box=["0"], kind=["markdown"])
        with tempfile.TemporaryDirectory() as tmp:
            SERVER.UPLOADS = Path(tmp) / "uploads"
            SERVER._box = lambda bid: {}
            fetch = real[1]
            SERVER._magic_markdown_fetch = lambda text: fetch(text, resolve=lookup(PUBLIC), connect=site.connect)
            try:
                for answer in ((400, {"error": "bad box"}), (500, {"error": "the box could not be written"})):
                    SERVER._run_state_request = lambda *a, answer=answer: answer
                    self.assertEqual(SERVER._post_magic(query, b"![a](https://upload.example.org/Goat.png)"), answer)
                    self.assertEqual(list(SERVER.UPLOADS.iterdir()), [], answer)

                def broken(*a):
                    raise RuntimeError("the save failed")
                SERVER._run_state_request = broken
                with self.assertRaises(RuntimeError):
                    SERVER._post_magic(query, b"![a](https://upload.example.org/Goat.png)")
                self.assertEqual(list(SERVER.UPLOADS.iterdir()), [])
                SERVER._run_state_request = lambda *a: (200, {"ok": True})
                self.assertEqual(SERVER._post_magic(query, b"![a](https://upload.example.org/Goat.png)"), (200, {"ok": True}))
                self.assertEqual(len(list(SERVER.UPLOADS.iterdir())), 1)
            finally:
                SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._run_state_request = real

    def test_a_markdown_box_with_a_web_picture_and_a_bad_card_title_is_refused_and_keeps_no_picture(self):
        site = Site({"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", self.PNG)})
        real = (SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._unsure_titles,
                SERVER._card_refs_titles, SERVER._run_state_request)
        stored = []
        with tempfile.TemporaryDirectory() as tmp:
            SERVER.UPLOADS = Path(tmp) / "uploads"
            SERVER._box = lambda bid: {}
            fetch = real[1]
            fetched = []
            SERVER._magic_markdown_fetch = lambda text: fetched.append(text) or fetch(text, resolve=lookup(PUBLIC), connect=site.connect)
            SERVER._card_refs_titles = lambda box, titles, marked: {}
            SERVER._run_state_request = lambda *a: stored.append(a) or (200, {"ok": True})
            body = b"![a](https://upload.example.org/Goat.png)\n\nSee [[A card nobody has]]."
            try:
                for words, status in (("[[A card nobody has]] is close to another.", 409), ("", 200)):
                    SERVER._unsure_titles = lambda *a, **k: words
                    query = SERVER.Query(box=["0"], kind=["markdown"])
                    query.agent = True
                    answer = SERVER._post_magic(query, body)
                    self.assertEqual(answer[0], status, answer)
                    self.assertEqual(len(list(SERVER.UPLOADS.iterdir())) if SERVER.UPLOADS.exists() else 0, 1 if status == 200 else 0, answer)
                    self.assertEqual(len(stored), 1 if status == 200 else 0)
                    # a refused post asks the web for nothing
                    self.assertEqual(len(fetched), 1 if status == 200 else 0)
                    # the pictures lock was let go either way
                    self.assertTrue(SERVER._magic_pictures_lock.acquire(timeout=1))
                    SERVER._magic_pictures_lock.release()
                    if status == 200:
                        break
            finally:
                (SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._unsure_titles,
                 SERVER._card_refs_titles, SERVER._run_state_request) = real

    def test_a_title_check_that_raises_before_a_web_picture_leaves_no_file_no_fetch_and_no_lock(self):
        site = Site({"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", self.PNG)})
        real = (SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._unsure_titles,
                SERVER._card_refs_titles, SERVER._run_state_request)
        fetched = []
        with tempfile.TemporaryDirectory() as tmp:
            SERVER.UPLOADS = Path(tmp) / "uploads"
            SERVER._box = lambda bid: {}
            fetch = real[1]
            SERVER._magic_markdown_fetch = lambda text: fetched.append(text) or fetch(text, resolve=lookup(PUBLIC), connect=site.connect)
            SERVER._card_refs_titles = lambda box, titles, marked: {}
            SERVER._run_state_request = lambda *a: (200, {"ok": True})
            body = b"![a](https://upload.example.org/Goat.png)\n\nSee [[A card nobody has]]."
            query = SERVER.Query(box=["0"], kind=["markdown"])
            query.agent = True
            try:
                def broken(*a, **k):
                    raise RuntimeError("the check failed")
                SERVER._unsure_titles = broken
                with self.assertRaises(RuntimeError):
                    SERVER._post_magic(query, body)
                self.assertEqual(fetched, [])
                self.assertEqual(list(SERVER.UPLOADS.iterdir()) if SERVER.UPLOADS.exists() else [], [])
                self.assertFalse(SERVER._magic_pictures_lock.locked())
                # a later post with a new web picture goes through
                SERVER._unsure_titles = lambda *a, **k: ""
                self.assertEqual(SERVER._post_magic(query, body)[0], 200)
                self.assertEqual(len(list(SERVER.UPLOADS.iterdir())), 1)
            finally:
                (SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._unsure_titles,
                 SERVER._card_refs_titles, SERVER._run_state_request) = real
        self.assertFalse(SERVER._magic_pictures_lock.locked())

    def test_reference_labels_and_deep_quotes_are_found_in_one_pass(self):
        # with a reference definition in the post, a label was cut out and looked up for each "![";
        # 100 KB took 2 s and 1 MiB 57 s. A label longer than any name is no longer looked at.
        mib, d = 1 << 20, "[g]: https://a.org/x.png\n"
        odd = {"shared ]": d + "![" * (mib // 2 - 16) + "]x", "][ run": d + "![" * (mib // 4 - 16) + "][" + "a" * (mib // 2),
               "short labels": d + "![a][b]" * (mib // 7), "quotes": "> " * (mib // 2 - 1) + "x",
               "fenced quotes": "> ```\n" + "> " * (mib // 4) + "![a](https://upload.example.org/Goat.png)\n"}
        for name, text in odd.items():
            began = time.perf_counter()
            SERVER._magic_md_find(text)
            self.assertLess(time.perf_counter() - began, 1.0, name)
        with self.assertRaises(SERVER._MagicRefused):
            SERVER._magic_md_find(d + "![a][g] ![" + "x" * 2000 + "][g]")
        self.assertEqual(SERVER._magic_md_find(d + "![" + "x" * 1000 + "][g]"), [], "a label no definition can have")

    def test_a_failed_post_never_takes_a_file_another_post_reused(self):
        site = Site({"https://upload.example.org/Goat.png": (200, "Content-Type: image/png", self.PNG)})
        fetch = SERVER._magic_markdown_fetch
        stored, a_in_store, b_started = threading.Event(), threading.Event(), threading.Event()
        real = SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._run_state_request
        results = {}
        with tempfile.TemporaryDirectory() as tmp:
            SERVER.UPLOADS = Path(tmp) / "uploads"
            SERVER._box = lambda bid: {}
            SERVER._magic_markdown_fetch = lambda text: fetch(text, resolve=lookup(PUBLIC), connect=site.connect)

            def run(*args):
                if args[1] == "a":
                    a_in_store.set()
                    b_started.wait(2)
                    time.sleep(0.2)   # post B reaches its pictures while A is still storing
                    return 400, {"error": "bad box"}
                return 200, {"ok": True}
            SERVER._run_state_request = lambda fn, bid, *a: run(fn, bid, *a)
            try:
                def post(bid):
                    results[bid] = SERVER._post_magic(SERVER.Query(box=[bid], kind=["markdown"]),
                                                      b"![a](https://upload.example.org/Goat.png)")
                first = threading.Thread(target=post, args=("a",))
                first.start()
                a_in_store.wait(2)
                second = threading.Thread(target=post, args=("b",))
                second.start()
                b_started.set()
                first.join(5)
                second.join(5)
                self.assertEqual(results["a"][0], 400)
                self.assertEqual(results["b"], (200, {"ok": True}))
                self.assertEqual(len(list(SERVER.UPLOADS.iterdir())), 1, "the picture the stored post shows is there")
            finally:
                SERVER.UPLOADS, SERVER._magic_markdown_fetch, SERVER._box, SERVER._run_state_request = real
        self.assertFalse(SERVER._magic_pictures_lock.locked())

    def test_every_picture_target_the_renderer_would_not_draw_is_fetched_or_refused(self):
        new, files, asked = self.pictures("![a](//upload.example.org/Goat.png) ![b](<//upload.example.org/Goat.png> 'x')")
        self.assertEqual(asked, ["https://upload.example.org/Goat.png"], "protocol-relative is https")
        self.assertEqual(new.count("/uploads/" + files[0][0]), 2)
        for text in ("![a](Goat.png)", "![a](../pics/Goat.png)", "![a](ftp://upload.example.org/Goat.png)",
                     "![a](mailto:x@y.org)", "![a]()", "![a](#top)", "![a](/pics/Goat.png)"):
            with self.assertRaises(SERVER._MagicRefused, msg=text) as caught:
                SERVER._magic_md_find(text)
            self.assertEqual(caught.exception.status, 400, text)
            self.assertIn("https address", caught.exception.words, text)
        for text in ("[![a](https://upload.example.org/Goat.png)](https://example.org/page)",
                     "see [a ![a](https://upload.example.org/Goat.png)](https://example.org/page)"):
            with self.assertRaises(SERVER._MagicRefused, msg=text) as caught:
                SERVER._magic_md_find(text)
            self.assertIn("inside a link", caught.exception.words)
            self.assertIn("beside the picture", caught.exception.words)
        for text in ("![mine](/uploads/x.png)", "![mine](uploads/x.png)", "![mine](<../uploads/x.png>)",
                     "[1] ![a](/uploads/x.png)", "[a link](https://example.org) and `[` ![a](/uploads/x.png)",
                     "[a](https://example.org) ![a](/uploads/x.png)"):
            self.assertEqual(SERVER._magic_md_find(text), [], text)
        self.assertEqual(len(SERVER._magic_md_find("[1] ![a](https://upload.example.org/Goat.png)")), 1,
                         "a bracket already closed does not make a link")

    def test_a_fetched_picture_keeps_its_own_name_for_the_download_and_is_found_by_its_hash(self):
        png = self.PNG
        answers = {"https://upload.example.org/330px-Closeup_goat_portrait.jpg": (200, "Content-Type: image/png", png),
                   "https://upload.example.org/other%20name.png": (200, "Content-Type: image/png", png)}
        new, files, _asked = self.pictures("![a](https://upload.example.org/330px-Closeup_goat_portrait.jpg)", answers)
        name = files[0][0]
        self.assertRegex(name, r"^\d{19}-330px-Closeup_goat_portrait\.png$")
        # the pages cut a leading 13 to 19 digits and "-" off a name, as for an upload's stamp
        self.assertEqual(re.sub(r"^\d{13,19}-", "", name), "330px-Closeup_goat_portrait.png")
        with tempfile.TemporaryDirectory() as tmp:
            real = SERVER.UPLOADS
            SERVER.UPLOADS = Path(tmp) / "uploads"
            try:
                SERVER._magic_keep_pictures(files)
                again, files2, _asked = self.pictures("![b](https://upload.example.org/other%20name.png)", answers)
                self.assertEqual(again, "![b](/uploads/" + quote(name) + ")", "the same picture, under the name it has")
                self.assertEqual(SERVER._magic_keep_pictures(files2), [])
                self.assertEqual(len(list(SERVER.UPLOADS.iterdir())), 1)
            finally:
                SERVER.UPLOADS = real


class Check(unittest.TestCase):
    def setUp(self):
        # the ring that tells the pages is the board's own, which these tests do not start: the routes
        # test (magic-box-routes) runs it for real
        self.kept = SERVER._streams_open, SERVER.CHECK_WAIT, SERVER._ring_quiet
        SERVER._ring_quiet = lambda: None
        SERVER._checks.clear()

    def tearDown(self):
        SERVER._streams_open, SERVER.CHECK_WAIT, SERVER._ring_quiet = self.kept
        SERVER._checks.clear()

    def test_a_page_says_it_is_wide_on_purpose_with_a_box_mark(self):
        width = SERVER._design_width
        for html, want in [('<meta name="box" content="width=1440">', 1440), ("<meta content='width=360' name='box'>", 360),
                           ('<META NAME=box CONTENT="width = 2000">', 2000),
                           ('<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>', None),
                           ("<p>no mark</p>", None)]:
            self.assertEqual(width(html), (want, []), html)
        for html in ['<meta name="box" content="width=359">', '<meta name="box" content="width=2001">',
                     '<meta name="box" content="width=0">']:
            got, warnings = width(html)
            self.assertIsNone(got, html)
            self.assertEqual([w["code"] for w in warnings], ["mark"], html)
            self.assertIn("360 to 2000", warnings[0]["text"])
        got, warnings = width('<meta name="box" content="wide">')
        self.assertEqual((got, warnings[0]["code"]), (None, "mark"), "a mark that says no width is told so")

    def test_a_verdict_is_a_few_short_findings_and_nothing_else(self):
        good = SERVER._check_findings([{"code": "spill", "text": "x" * 900, "fix": "y" * 2000, "extra": 1}], True)
        self.assertEqual(len(good[0]["text"]), 500)
        self.assertEqual(len(good[0]["fix"]), 900)
        self.assertNotIn("extra", good[0])
        self.assertNotIn("fix", SERVER._check_findings([{"code": "c", "text": "t", "fix": "f"}], False)[0], "a warning has no fix")
        for bad in ["text", {"code": "a"}, [{"code": "a"}], [{"code": 1, "text": "t"}], [{"code": "a", "text": 1}], [{"code": "a", "text": "t"}] * 13, [5]]:
            self.assertIsNone(SERVER._check_findings(bad, True), bad)

    def test_a_refusal_names_each_fault_and_its_fix_and_how_to_post_anyway(self):
        words = SERVER._refusal_words({"refuse": [{"code": "spill", "text": "The page is too wide.", "fix": "Narrow it."},
                                                  {"code": "empty", "text": "It is empty."}],
                                       "warn": [{"code": "taps", "text": "Small taps."}]})
        self.assertIn("did not post it", words)
        self.assertIn("1. The page is too wide. Narrow it.", words)
        self.assertIn("2. It is empty.", words)
        self.assertIn("Small taps.", words)
        self.assertIn("--anyway", words)
        self.assertIn("anyway=REASON", words)
        self.assertNotIn("\u2014", words, "no em dash")

    def test_with_no_board_page_open_nobody_is_asked_and_the_page_goes_unchecked(self):
        SERVER._streams_open = 0
        began = time.monotonic()
        self.assertEqual(SERVER._check_page("0", "<p>x</p>", None, None), {"ran": False, "refuse": [], "warn": []})
        self.assertLess(time.monotonic() - began, 1.0, "no waiting for a page that is not there")
        self.assertEqual(SERVER._checks, {})

    def test_a_board_page_that_does_not_answer_is_waited_for_a_while_and_then_the_page_is_posted_unchecked(self):
        SERVER._streams_open = 1
        SERVER.CHECK_WAIT = 0.3
        began = time.monotonic()
        self.assertEqual(SERVER._check_page("0", "<p>x</p>", None, None)["ran"], False)
        self.assertGreaterEqual(time.monotonic() - began, 0.3)
        self.assertEqual(SERVER._checks, {}, "the candidate does not outlive the wait")

    def test_a_candidate_is_taken_by_one_page_and_answered_once(self):
        SERVER._streams_open = 1
        SERVER.CHECK_WAIT = 5
        out = {}
        worker = threading.Thread(target=lambda: out.update(SERVER._check_page("0", "<p>hi</p>", 1440, "name")))
        worker.start()
        for _ in range(100):
            if SERVER._checks:
                break
            time.sleep(0.01)
        (cid, cand), = SERVER._checks.items()
        self.assertEqual((cand["box"], cand["html"], cand["width"], cand["widget"]), ("0", "<p>hi</p>", 1440, "name"))
        with SERVER._lock:
            self.assertEqual(SERVER._check_reading(), [{"id": cid, "box": "0"}])
            cand["taken"] = time.monotonic()
            self.assertEqual(SERVER._check_reading(), [], "once taken, the other pages are not told of it")
            cand["taken"] = time.monotonic() - SERVER.CHECK_LEASE - 1
            self.assertEqual(SERVER._check_reading(), [{"id": cid, "box": "0"}], "a page that took it and went quiet loses it")
            cand["verdict"] = {"ran": True, "refuse": [], "warn": []}
        cand["done"].set()
        worker.join(5)
        self.assertEqual(out, {"ran": True, "refuse": [], "warn": []})
        self.assertEqual(SERVER._checks, {})


class Store(unittest.TestCase):
    def test_a_page_s_store_is_its_own_file_beside_the_widget_s_and_never_the_same_name(self):
        SERVER.MAGIC_DIR = Path(tempfile.mkdtemp(prefix="facil-store-"))
        self.assertEqual(SERVER._store_file("0", "name").name, "0@name.store.json")
        self.assertEqual(SERVER._store_file("0", SERVER.STORE_PAGE).name, "0@_page.store.json")
        self.assertIsNone(SERVER.WIDGET_NAME.fullmatch(SERVER.STORE_PAGE), "no widget can be named the page's")
        self.assertNotEqual(SERVER._store_file("0", "name"), SERVER._widget_file("0", "name"))
        self.assertEqual(SERVER._store_read("0", "name"), {"local": {}, "fields": {}}, "nothing kept reads empty")

    def test_what_is_read_back_is_only_what_is_a_store(self):
        SERVER.MAGIC_DIR = Path(tempfile.mkdtemp(prefix="facil-store-"))
        SERVER._magic_write(SERVER._store_file("0", "n"), b'{"local": {"a": "1", "b": 2, "c": null}, "fields": {"#x": true}, "extra": 1}')
        self.assertEqual(SERVER._store_read("0", "n"), {"local": {"a": "1"}, "fields": {"#x": True}})
        SERVER._magic_write(SERVER._store_file("0", "n"), b"not json")
        self.assertEqual(SERVER._store_read("0", "n"), {"local": {}, "fields": {}})
        SERVER._magic_write(SERVER._store_file("0", "n"), b"[1]")
        self.assertEqual(SERVER._store_read("0", "n"), {"local": {}, "fields": {}})


if __name__ == "__main__":
    unittest.main()
