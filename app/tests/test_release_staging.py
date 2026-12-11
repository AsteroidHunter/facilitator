"""The staging draft the release workflow hands files through
(.github/scripts/staging.py), against a stand-in for gh that keeps releases in
memory. No network, no gh, no browser.

  made       only a draft named staging-..., and refused if GitHub answers with
             anything but a draft
  carried    uploaded files come back byte for byte
  guarded    upload, download and delete refuse a release that is published or
             not named staging-..., so a published release is never touched

    python3 -m unittest tests/test_release_staging.py
"""

import datetime
import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent.parent / ".github" / "scripts" / "staging.py"
spec = importlib.util.spec_from_file_location("staging_under_test", SCRIPT)
st = importlib.util.module_from_spec(spec)
spec.loader.exec_module(st)


class FakeGh:
    def __init__(self, makes_draft=True):
        self.releases = {7: {"id": 7, "draft": False, "name": "v1.0.0", "assets": [], "created_at": "2026-01-01T00:00:00Z"}}
        self.next = 100
        self.makes_draft = makes_draft
        self.calls = []

    def __call__(self, *args):
        self.calls.append(args)
        words = list(args)
        route = next(w for w in words if w.startswith(("repos/", "https://")))
        if "-X" in words and words[words.index("-X") + 1] == "POST" and route.endswith("/releases"):
            fields = {w.split("=", 1)[0]: w.split("=", 1)[1] for w in words if "=" in w and not w.startswith(("repos", "http"))}
            self.next += 1
            made = {"id": self.next, "draft": self.makes_draft, "name": fields["name"], "assets": []}
            self.releases[self.next] = made
            return json.dumps(made).encode()
        if "uploads.github.com" in route:
            rid = int(route.split("/releases/")[1].split("/")[0])
            name = route.split("name=")[1]
            given = words[words.index("--input") + 1]
            # a path, so gh sends the length; GitHub refuses a chunked upload
            assert given != "-", "an upload read from standard input goes chunked"
            self.next += 1
            self.releases[rid]["assets"].append({"id": self.next, "name": name, "data": Path(given).read_bytes()})
            return b"{}"
        if "-X" in words and words[words.index("-X") + 1] == "DELETE":
            del self.releases[int(route.rsplit("/", 1)[1])]
            return b""
        if "/releases/assets/" in route:
            aid = int(route.rsplit("/", 1)[1])
            return next(a["data"] for r in self.releases.values() for a in r["assets"] if a["id"] == aid)
        if route.endswith("releases?per_page=100"):
            return json.dumps(list(self.releases.values())).encode()
        rid = int(route.rsplit("/", 1)[1])
        shown = self.releases[rid]
        return json.dumps({**shown, "assets": [{"id": a["id"], "name": a["name"]} for a in shown["assets"]]}).encode()


class Staging(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="staging-test-"))
        self.addCleanup(shutil.rmtree, self.dir, True)

    def test_files_go_through_a_draft_and_back_unchanged_and_the_draft_is_deleted(self):
        gh = FakeGh()
        rid = st.create("o/r", "staging-42", gh=gh)
        self.assertTrue(gh.releases[rid]["draft"])
        (self.dir / "a.zip").write_bytes(b"\x00zip\xff" * 1000)
        (self.dir / "b.json").write_text("{}")
        st.upload("o/r", rid, [self.dir / "a.zip", self.dir / "b.json"], gh=gh)
        st.download("o/r", rid, self.dir / "back", gh=gh)
        self.assertEqual((self.dir / "back" / "a.zip").read_bytes(), (self.dir / "a.zip").read_bytes())
        self.assertEqual((self.dir / "back" / "b.json").read_text(), "{}")
        st.delete("o/r", rid, gh=gh)
        self.assertNotIn(rid, gh.releases)

    def test_download_by_name_fetches_only_those_files_and_stops_on_a_missing_one(self):
        gh = FakeGh()
        rid = st.create("o/r", "staging-42", gh=gh)
        for name in ("a.zip", "b.zip", "c.json"):
            (self.dir / name).write_bytes(name.encode())
        st.upload("o/r", rid, [self.dir / n for n in ("a.zip", "b.zip", "c.json")], gh=gh)
        st.download("o/r", rid, self.dir / "some", gh=gh, names=["b.zip"])
        self.assertEqual([p.name for p in (self.dir / "some").iterdir()], ["b.zip"])
        with self.assertRaises(st.Stop):
            st.download("o/r", rid, self.dir / "none", gh=gh, names=["missing.zip"])

    def test_no_commit_is_named_for_the_draft(self):
        gh = FakeGh()
        st.create("o/r", "staging-42", gh=gh)
        sent = " ".join(" ".join(call) for call in gh.calls)
        self.assertNotIn("target_commitish", sent)

    def test_a_name_that_is_not_staging_is_refused(self):
        with self.assertRaises(st.Stop):
            st.create("o/r", "v1.0.0", gh=FakeGh())

    def test_an_answer_that_is_not_a_draft_is_refused(self):
        with self.assertRaises(st.Stop):
            st.create("o/r", "staging-1", gh=FakeGh(makes_draft=False))

    def test_a_published_or_other_release_is_never_touched(self):
        gh = FakeGh()
        (self.dir / "a.zip").write_bytes(b"x")
        for act in (lambda: st.upload("o/r", 7, [self.dir / "a.zip"], gh=gh),
                    lambda: st.download("o/r", 7, self.dir / "d", gh=gh),
                    lambda: st.delete("o/r", 7, gh=gh)):
            with self.assertRaises(st.Stop):
                act()
        self.assertIn(7, gh.releases)
        self.assertEqual(gh.releases[7]["assets"], [])
        gh.releases[8] = {"id": 8, "draft": True, "name": "practice-1", "assets": []}   # a draft, but not a staging one
        with self.assertRaises(st.Stop):
            st.delete("o/r", 8, gh=gh)
        self.assertIn(8, gh.releases)

    def test_the_sweep_deletes_only_old_staging_drafts(self):
        gh = FakeGh()
        now = datetime.datetime(2026, 11, 30, tzinfo=datetime.timezone.utc)
        gh.releases.update({
            20: {"id": 20, "draft": True, "name": "staging-1", "assets": [], "created_at": "2026-11-01T00:00:00Z"},   # old
            21: {"id": 21, "draft": True, "name": "staging-2", "assets": [], "created_at": "2026-11-28T00:00:00Z"},   # recent
            22: {"id": 22, "draft": True, "name": "practice-1.0.0-run3", "assets": [], "created_at": "2026-01-01T00:00:00Z"},
            23: {"id": 23, "draft": False, "name": "staging-3", "assets": [], "created_at": "2026-01-01T00:00:00Z"},
            24: {"id": 24, "draft": True, "name": "staging-4", "assets": [], "created_at": "2026-01-01T00:00:00Z"},   # old but named
        })
        gone = st.sweep("o/r", 14, keep=24, gh=gh, now=now)
        self.assertEqual(gone, [20])
        self.assertEqual(sorted(gh.releases), [7, 21, 22, 23, 24])


if __name__ == "__main__":
    unittest.main()
