"""Approved addresses for the magic box's website kind (server.py:
_approved_origin, _approved_addresses, _magic_address, _post_settings,
_get_magic_addresses). The person approves an https address in Settings, and a
website box may then show it though the rule that keeps a box off the home
network, the tailnet and this computer would refuse it.

  taken       an approved https address on a tailnet (a .ts.net name, or a
              100.x number) is taken, with any path under it; the same address
              unapproved is refused as it always was; a different port or host
              is not the approved origin
  https       an address with http is refused though it is listed, and a list
              with one is not kept
  redirects   every hop is checked again: an approved address may send a box
              on to another approved address or a public one, and no further
  empty       no list, an empty list and a list of other places change nothing
  who         only the board's own window and the signed-in phone add or
              remove an entry; an agent's call, and one through a server's
              agent door, is refused and keeps nothing; anyone may read
  server      a server project's agent posts an approved address through its
              door, and the same address unapproved is refused
  pictures    a picture box keeps the old rule

The board's application is driven in-process, every file it writes moved into a
temporary folder; the web is made up (no name lookup, no connection).

    python3 -B -m unittest tests/test_approved_addresses.py
"""

import asyncio
import importlib.util
import io
import json
import os
import shutil
import socket
import sys
import tempfile
import types
import unittest
from http import client as http_client
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="approved-addresses-logs-"))
sys.path.insert(0, str(ROOT))
import bridge_auth  # noqa: E402
from bridge_gate import BridgeGate  # noqa: E402


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_approved", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
PASS = "Fixture-Bridge-7"
KEY = "k" * 43
WINDOW = "w" * 43
PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PHONE = ("127.0.0.1", S.BRIDGE_PORT)
DOOR = {"facilitator.remote": {"lane": "demo", "server": "lab", "operator": True}}

BOB = "https://bob.tail1234.ts.net"
TAILNET = {"bob.tail1234.ts.net": ["100.101.102.103"], "example.org": ["93.184.215.14"]}


def lookup(table):
    def resolve(host, port, type=0):
        if host not in table:
            raise socket.gaierror("no such name")
        return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))
                for ip in table[host]]
    return resolve


def headers(text):
    return http_client.parse_headers(io.BytesIO(text.encode("latin-1") + b"\r\n"))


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
                parsed, stream = headers_(head), io.BytesIO(body)
                return types.SimpleNamespace(status=status, headers=parsed, read=stream.read,
                                             getheader=lambda name, default=None: parsed.get(name, default))

            def close(self):
                pass

        return Conn()


headers_ = headers


async def ask(app, method, path, query="", body=b"", head=None, server=None, extra=None):
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    hdr = {"host": f"127.0.0.1:{S.PORT}", **(head or CURL)}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": server or ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in hdr.items()], **(extra or {})}
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Address(unittest.TestCase):
    def check(self, text, approved=(), table=TAILNET):
        return S._magic_address(text, lookup(table), approved)

    def refused(self, text, approved=(), table=TAILNET):
        with self.assertRaises(S._MagicRefused) as caught:
            self.check(text, approved, table)
        self.assertEqual(caught.exception.status, 400, text)
        return caught.exception.words

    def test_an_approved_tailnet_address_is_taken_with_any_path_under_it(self):
        for text, ips in ((BOB + "/", ["100.101.102.103"]), (BOB + "/chat/new?x=1#top", ["100.101.102.103"]),
                          (BOB, ["100.101.102.103"])):
            with self.subTest(text=text):
                got = self.check(text, (BOB,))
                self.assertEqual((got[1], got[2], got[3]), ("bob.tail1234.ts.net", 443, ips))
        self.assertEqual(self.check("https://100.101.102.103:8443/a", ("https://100.101.102.103:8443",))[3],
                         ["100.101.102.103"])
        self.assertEqual(self.check("https://printer.local/", ("https://printer.local",), {"printer.local": ["192.168.1.9"]})[3],
                         ["192.168.1.9"])

    def test_the_same_address_unapproved_is_refused_as_before(self):
        self.assertEqual(self.refused(BOB + "/"), S.MAGIC_NOT_PUBLIC)
        self.assertEqual(self.refused("https://100.101.102.103/"), S.MAGIC_NOT_PUBLIC)
        self.assertEqual(self.refused("https://192.168.1.1/"), S.MAGIC_NOT_PUBLIC)

    def test_only_the_approved_origin_is_taken(self):
        self.refused("https://other.tail1234.ts.net/", (BOB,), {"other.tail1234.ts.net": ["100.1.2.3"]})
        self.refused(BOB + ":8443/", (BOB,))
        self.refused("https://sub.bob.tail1234.ts.net/", (BOB,), {"sub.bob.tail1234.ts.net": ["100.1.2.3"]})
        self.refused("https://127.0.0.1/", (BOB,))
        self.refused("https://localhost/", (BOB,))

    def test_http_is_refused_even_when_listed(self):
        self.assertEqual(self.refused("http://bob.tail1234.ts.net/", (BOB, "http://bob.tail1234.ts.net")),
                         "only https addresses can be shown")
        self.assertEqual(S._approved_origin("http://bob.tail1234.ts.net"), None)

    def test_what_may_be_listed(self):
        for text, kept in ((BOB, BOB), (BOB + "/", BOB), ("  HTTPS://Bob.Tail1234.ts.net:443/  ", BOB),
                           ("https://bob.tail1234.ts.net:8443", "https://bob.tail1234.ts.net:8443"),
                           ("https://100.101.102.103", "https://100.101.102.103"),
                           ("https://[fd7a:115c:a1e0::1]:9443/", "https://[fd7a:115c:a1e0::1]:9443")):
            with self.subTest(text=text):
                self.assertEqual(S._approved_origin(text), kept)
        for text in ("", "bob", "http://bob.ts.net", "ftp://bob.ts.net", "https://", "https://u:p@bob.ts.net",
                     "https://bob.ts.net/chat", "https://bob.ts.net/?q=1", "https://bob.ts.net/#x", "https://bob.ts.net:99999",
                     "https://bob .ts.net", "https://bob.ts.net\\x", "javascript:alert(1)", 7, None,
                     "https://" + "a" * 300 + ".ts.net"):
            with self.subTest(bad=text):
                self.assertIsNone(S._approved_origin(text))


class Redirects(unittest.TestCase):
    def fetch(self, answers, approved):
        site = Site(answers)
        return S._magic_fetch(BOB + "/", 4096, resolve=lookup({**TAILNET, "next.tail1234.ts.net": ["100.7.7.7"]}),
                              connect=site.connect, approved=approved), site

    def test_an_approved_address_may_send_the_box_to_another_approved_address_or_a_public_one(self):
        both = (BOB, "https://next.tail1234.ts.net")
        got, site = self.fetch({BOB + "/": (302, "Location: https://next.tail1234.ts.net/x", b""),
                                "https://next.tail1234.ts.net/x": (302, "Location: https://example.org/y", b""),
                                "https://example.org/y": (200, "Content-Type: text/html", b"<p>hi")}, both)
        self.assertEqual(got[0], "https://example.org/y")
        self.assertEqual([ip for _url, ip in site.asked], ["100.101.102.103", "100.7.7.7", "93.184.215.14"])

    def test_no_further(self):
        with self.assertRaises(S._MagicRefused) as caught:
            self.fetch({BOB + "/": (302, "Location: https://next.tail1234.ts.net/x", b"")}, (BOB,))
        self.assertEqual(caught.exception.words, S.MAGIC_NOT_PUBLIC)
        with self.assertRaises(S._MagicRefused) as caught:
            self.fetch({BOB + "/": (302, "Location: https://192.168.1.1/", b"")}, (BOB,))
        self.assertEqual(caught.exception.words, S.MAGIC_NOT_PUBLIC)
        with self.assertRaises(S._MagicRefused) as caught:
            self.fetch({BOB + "/": (302, "Location: http://bob.tail1234.ts.net/", b"")}, (BOB,))
        self.assertEqual(caught.exception.words, "only https addresses can be shown")


class Board(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="approved-addresses-run-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, True)
        (self.dir / "seed.json").write_text(json.dumps({"title": "approved", "items": [
            {"id": "m1", "bucket": "meta", "title": "First card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Demo card", "project": "demo"},
        ]}))
        patches = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        patches.start()
        self.addCleanup(patches.stop)
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        S._save()
        with S._settings_lock:
            S._settings = None
        self.app = S.build_app()
        # the web is made up: the tailnet name resolves to a tailnet number and answers a page
        self.site = Site({BOB + "/": (200, "Content-Type: text/html", b"<title>Inkling</title>"),
                          BOB + "/chat": (200, "Content-Type: text/html", b"<title>Chat</title>")})
        self.addCleanup(setattr, S, "_PinnedHTTPS", S._PinnedHTTPS)
        S._PinnedHTTPS = self.site.connect
        look = mock.patch.object(S.socket, "getaddrinfo", lookup(TAILNET))
        look.start()
        self.addCleanup(look.stop)

    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b"", extra=None):
        return self.run_(ask(self.app, method, path, query, body, CURL, extra=extra))

    def approve(self, *origins):
        """The person's own Settings save, the way the window sends it."""
        stack = S._make_server(BridgeGate).config.app
        with mock.patch.object(S, "_board_lock", True), mock.patch.object(S, "_agent_key", KEY), \
                mock.patch.object(S, "_window_keys", [{"hash": S._key_digest(WINDOW), "made": 0}]):
            window = {**PAGE_WRITE, "cookie": f"{S.WINDOW_COOKIE}={WINDOW}"}
            body = json.dumps({"approvedaddresses": json.dumps(list(origins))}).encode()
            return self.run_(ask(stack, "POST", "/settings", "", body, window))

    def stored(self):
        return S._approved_addresses()

    def post_website(self, address, extra=None):
        return self.agent("POST", "/magic", "box=m1&kind=url&agent=claude", address.encode(), extra=extra)

    # -- empty
    def test_an_empty_list_changes_nothing(self):
        self.assertEqual(self.stored(), ())
        self.assertEqual(self.agent("GET", "/magic/addresses")[1], {"approved": []})
        status, said = self.post_website(BOB + "/")
        self.assertEqual((status, said["error"]), (400, S.MAGIC_NOT_PUBLIC))
        self.assertEqual(self.approve()[0], 200)
        self.assertEqual(self.stored(), ())
        self.assertEqual(self.post_website(BOB + "/")[0], 400)
        # a public address is taken as ever, and a list of other places does not open this one
        self.site.answers["https://example.org/"] = (200, "Content-Type: text/html", b"<title>Ex</title>")
        self.assertEqual(self.post_website("https://example.org/")[0], 200)
        self.assertEqual(self.approve("https://other.ts.net")[0], 200)
        self.assertEqual(self.post_website(BOB + "/")[0], 400)

    # -- taken
    def test_an_approved_address_is_shown_in_a_website_box(self):
        status, said = self.approve(BOB + "/")
        self.assertEqual(status, 200)
        self.assertEqual(self.stored(), (BOB,))
        status, said = self.post_website(BOB + "/chat")
        self.assertEqual((status, said["shown"], said["url"]), (200, "frame", BOB + "/chat"))
        # the connection went to the number it resolved to, once checked
        self.assertEqual(self.site.asked[-1], (BOB + "/chat", "100.101.102.103"))

    def test_a_page_that_will_not_be_framed_is_a_preview_as_before(self):
        self.approve(BOB)
        self.site.answers[BOB + "/"] = (200, "Content-Type: text/html\r\nX-Frame-Options: DENY", b"<title>Inkling</title>")
        status, said = self.post_website(BOB + "/")
        self.assertEqual((status, said["shown"]), (200, "preview"))

    def test_http_is_refused_and_a_list_with_http_in_it_is_not_kept(self):
        self.assertEqual(self.approve("http://bob.tail1234.ts.net")[0], 400)
        self.assertEqual(self.approve(BOB, "http://other.ts.net")[0], 400)
        self.assertEqual(self.stored(), ())
        self.approve(BOB)
        self.assertEqual(self.post_website("http://bob.tail1234.ts.net/")[0], 400)

    def test_a_picture_box_keeps_the_old_rule(self):
        self.approve(BOB)
        status, said = self.agent("POST", "/magic", "box=m1&kind=image&agent=claude", (BOB + "/p.png").encode())
        self.assertEqual((status, said["error"]), (400, S.MAGIC_NOT_PUBLIC))

    # -- who
    def test_an_agent_cannot_add_or_remove_an_entry(self):
        self.approve(BOB)
        for who, extra in (("an agent with the key", None), ("a server's agent", DOOR)):
            with self.subTest(who=who):
                for value in (json.dumps([BOB, "https://other.ts.net"]), json.dumps([]), None):
                    status, said = self.agent("POST", "/settings", "", json.dumps({"approvedaddresses": value}).encode(),
                                              extra=extra)
                    self.assertEqual(status, 403, (who, value))
                    self.assertIn("only the person", said["error"])
                self.assertEqual(self.stored(), (BOB,))
        # not by the one-time copy a browser sends either
        self.assertEqual(self.agent("POST", "/settings", "seed=1",
                                    json.dumps({"approvedaddresses": json.dumps([BOB])}).encode())[0], 403)

    def test_the_persons_own_pages_add_and_remove(self):
        stack = S._make_server(BridgeGate).config.app
        auth_file = self.dir / "bridge-auth.json"
        for target, name, value in ((bridge_auth, "AUTH_FILE", auth_file),
                                    (bridge_auth, "LOCK_FILE", auth_file.with_suffix(".lock")),
                                    (S, "_BRIDGE_AUTH", bridge_auth), (S, "_board_lock", True),
                                    (S, "_agent_key", KEY),
                                    (S, "_window_keys", [{"hash": S._key_digest(WINDOW), "made": 0}])):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        bridge_auth.set_password(PASS)
        _verdict, token = bridge_auth.login(PASS)
        window = {**PAGE_WRITE, "cookie": f"{S.WINDOW_COOKIE}={WINDOW}"}
        phone = {**PAGE_WRITE, "cookie": f"{bridge_auth.COOKIE}={token}"}

        def go(headers, value, server=None):
            body = json.dumps({"approvedaddresses": value}).encode()
            return self.run_(ask(stack, "POST", "/settings", "", body, headers, server))
        self.assertEqual(go(window, json.dumps([BOB]))[0], 200)
        self.assertEqual(self.stored(), (BOB,))
        self.assertEqual(go(phone, json.dumps([BOB, "https://100.1.2.3:8443/"]), PHONE)[0], 200)
        self.assertEqual(self.stored(), (BOB, "https://100.1.2.3:8443"))
        self.assertEqual(go(window, json.dumps([BOB, BOB + "/", "https://100.1.2.3:8443"]))[0], 200)
        self.assertEqual(self.stored(), (BOB, "https://100.1.2.3:8443"))     # kept once, as the origin
        self.assertEqual(go(phone, json.dumps([]), PHONE)[0], 200)
        self.assertEqual(self.stored(), ())
        self.assertNotIn("approvedaddresses", S._settings_file()["values"])
        # anyone may read it
        self.assertEqual(go(window, json.dumps([BOB]))[0], 200)
        keyed = {**CURL, "authorization": "Bearer " + KEY}
        self.assertEqual(self.run_(ask(stack, "GET", "/magic/addresses", "", b"", keyed))[1], {"approved": [BOB]})
        self.assertEqual(self.run_(ask(stack, "GET", "/settings", "", b"", keyed))[1]["values"]["approvedaddresses"],
                         json.dumps([BOB]))

    def test_a_list_that_is_not_a_list_of_origins_is_refused(self):
        stack_args = ("not json", json.dumps({"a": 1}), json.dumps(["https://bob.ts.net/chat"]), json.dumps([7]),
                      json.dumps(["https://x%d.ts.net" % n for n in range(S.APPROVED_MAX + 1)]))
        for value in stack_args:
            with self.subTest(by_window=value[:40]):
                self.assertEqual(self.approve_raw(value)[0], 400)
        self.assertEqual(self.stored(), ())

    def approve_raw(self, value):
        stack = S._make_server(BridgeGate).config.app
        with mock.patch.object(S, "_board_lock", True), mock.patch.object(S, "_agent_key", KEY), \
                mock.patch.object(S, "_window_keys", [{"hash": S._key_digest(WINDOW), "made": 0}]):
            window = {**PAGE_WRITE, "cookie": f"{S.WINDOW_COOKIE}={WINDOW}"}
            return self.run_(ask(stack, "POST", "/settings", "", json.dumps({"approvedaddresses": value}).encode(), window))

    # -- server
    def test_a_server_projects_agent_posts_an_approved_address_and_reads_the_list(self):
        self.assertIn(("GET", "/magic/addresses"), S.operator_link.AGENT_ROUTES)
        self.assertEqual(self.agent("GET", "/magic/addresses", extra=DOOR)[1], {"approved": []})
        status, said = self.post_website_demo(BOB + "/")
        self.assertEqual((status, said["error"]), (400, S.MAGIC_NOT_PUBLIC))
        self.approve(BOB)
        self.assertEqual(self.agent("GET", "/magic/addresses", extra=DOOR)[1], {"approved": [BOB]})
        status, said = self.post_website_demo(BOB + "/")
        self.assertEqual((status, said["shown"]), (200, "frame"))

    def post_website_demo(self, address):
        return self.agent("POST", "/magic", "box=m3&kind=url&agent=claude", address.encode(), extra=DOOR)


if __name__ == "__main__":
    unittest.main()
