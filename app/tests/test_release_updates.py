"""The release job's replacement of the update files (.github/scripts/replace_updates.py).

A stand-in for GitHub keeps a release's files in memory and behaves as GitHub
does where it matters: an upload under a name that is taken is refused unless it
replaces it (and then the old file is deleted before the new one lands), a name
that is not there answers 404, and every call is written down in order. No
network, no gh, no browser.

  order      each zip is uploaded under a temporary name, checked there, the old
             one deleted and the new one renamed in at once, then checked again;
             the two zips go together, then the two feeds together, and every
             feed comes after every zip
  quiet      no public address is asked before a file's swap (the old copy kept
             to put back is downloaded by its asset id, a file already in place
             is known by GitHub's digest); one that GitHub already holds whole is
             only looked at on its address
  never      an address that serves a zip is never left without one for longer
             than the delete and rename pair; a bad upload never replaces a good
             zip; a failure on a zip leaves the feeds as they were
  refused    a file that differs from the build's list, a feed pointing
             anywhere but at its own zip, a release that is a draft or not a
             pre-release, and any event but a push
  first      the release is made once, as a pre-release that is not the latest
  kept       GitHub gives a download address's last answer again for a while (a
             404 about a minute, a file's link about two); a check waits that
             out on the address installed apps read, and still stops, naming
             the status, when the file never comes

    python3 -m unittest tests/test_release_updates.py
"""

import contextlib
import hashlib
import io
import importlib.util
import json
import shutil
import tempfile
import threading
import unittest
import urllib.error
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent.parent / ".github" / "scripts" / "replace_updates.py"
spec = importlib.util.spec_from_file_location("replace_updates_under_test", SCRIPT)
ru = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ru)

REPO = "someone/facilitator"
ZIPS = ["Facilitator-darwin-arm64.zip", "Facilitator-darwin-x64.zip"]
FEEDS = ["Facilitator-darwin-arm64.json", "Facilitator-darwin-x64.json"]


def feed_for(zipname, version):
    return json.dumps({"currentRelease": version, "releases": [{"version": version, "updateTo": {
        "version": version, "url": ru.address(REPO, zipname), "name": "v" + version, "notes": ""}}]})


class FakeGitHub:
    def __init__(self, exists=True, prerelease=True, draft=False):
        self.assets = {}      # id -> [name, bytes]
        self.next = 1
        self.log = []
        self.exists = exists
        self.flags = {"prerelease": prerelease, "draft": draft}
        self.created = None
        self.digests = {}     # name -> the digest the API gives instead of the bytes' own
        self.corrupt = set()  # names whose bytes arrive changed
        self.served_missing = []   # (name) fetches that met a 404
        self.lock = threading.RLock()   # the script puts the two zips (and the two feeds) in place together

    def by_name(self, name):
        return next((i for i, a in self.assets.items() if a[0] == name), None)

    def seed(self, name, data):
        with self.lock:
            self.assets[self.next] = [name, data]
            self.next += 1

    def release(self):
        self.log.append("release")
        if not self.exists:
            return None
        with self.lock:
            return {**self.flags, "assets": [{"id": i, "name": a[0], "digest": self.digests.get(a[0], "sha256:" + hashlib.sha256(a[1]).hexdigest())}
                                             for i, a in self.assets.items()]}

    def create(self):
        self.log.append("create")
        self.created = True
        self.exists = True

    def upload(self, path):
        name = Path(path).name
        with self.lock:
            self.log.append(f"upload {name}")
            old = self.by_name(name)
            if old is not None:          # --clobber: the old file goes first
                self.log.append(f"clobber-delete {name}")
                del self.assets[old]
            data = Path(path).read_bytes()
            if name in self.corrupt:
                data = data + b"x"
            self.seed(name, data)

    def delete(self, asset_id):
        with self.lock:
            self.log.append(f"delete {self.assets[asset_id][0]}")
            del self.assets[asset_id]

    def rename(self, asset_id, name):
        with self.lock:
            self.log.append(f"rename {self.assets[asset_id][0]} -> {name}")
            if self.by_name(name) is not None:
                raise ru.Stop("422: name taken")
            self.assets[asset_id][0] = name

    def download(self, asset_id):
        """The API's copy of a file by its asset id: no public address is asked."""
        with self.lock:
            self.log.append(f"download {self.assets[asset_id][0]}")
            return self.assets[asset_id][1]

    def fetch(self, url):
        name = url.rsplit("/", 1)[1]
        self.log.append(f"fetch {name}")
        found = self.by_name(name)
        if found is None:
            raise OSError("404")
        return self.assets[found][1]


class CachingGitHub(FakeGitHub):
    """GitHub as the release job met it: the answer a download address gives,
    a 404 too, is given again to every ask for a while (its Date header stays
    put; a 404 about a minute, a file's link about two, here both a little
    longer), whatever happens to the file meanwhile. A fake clock moves only by
    the script's own waits, so a kept answer lasts as long as it can."""
    KEPT = 130

    def __init__(self, **flags):
        super().__init__(**flags)
        self.now = 0
        self.kept = {}      # name -> (when first asked, bytes, or None for a 404)

    def sleep(self, seconds):
        self.now += seconds

    def fetch(self, url):
        name = url.rsplit("/", 1)[1]
        self.log.append(f"fetch {name}")
        answer = self.kept.get(name)
        if answer is None or self.now - answer[0] >= self.KEPT:
            found = self.by_name(name)
            answer = self.kept[name] = (self.now, None if found is None else self.assets[found][1])
        if answer[1] is None:
            missing = urllib.error.HTTPError(url, 404, "Not Found", {}, None)
            missing.close()     # its body is never read
            raise missing
        return answer[1]


class Replace(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="replace-updates-"))
        self.addCleanup(shutil.rmtree, self.dir, True)

    def build(self, version, feeds=None):
        """Files for a version in a folder, with the build's list of hashes."""
        folder = Path(tempfile.mkdtemp(prefix=f"build-{version}-", dir=self.dir))
        sums = []
        for zipname in ZIPS:
            (folder / zipname).write_bytes(f"zip {zipname} {version}".encode())
        for zipname, feed in zip(ZIPS, FEEDS):
            (folder / feed).write_text(feeds[feed] if feeds and feed in feeds else feed_for(zipname, version))
        for name in ZIPS + FEEDS:
            sums.append(f"{hashlib.sha256((folder / name).read_bytes()).hexdigest()}  {name}")
        (folder / "SHA256SUMS").write_text("\n".join(sums) + "\n")
        return folder

    def go(self, hub, folder, event="push", sleep=lambda seconds: None):
        with contextlib.redirect_stdout(io.StringIO()):
            ru.run(REPO, str(folder), str(folder / "SHA256SUMS"), ZIPS, FEEDS, hub=hub, event=event,
                   sleep=sleep)

    def installed(self, hub, version):
        """A release holding the four files of a version already."""
        folder = self.build(version)
        for name in ZIPS + FEEDS:
            hub.seed(name, (folder / name).read_bytes())
        return folder

    def test_replaces_all_four_in_the_order_that_keeps_every_address_answering(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        self.go(hub, new)
        for name in ZIPS + FEEDS:
            self.assertEqual(hub.assets[hub.by_name(name)][1], (new / name).read_bytes(), name)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))
        log = hub.log
        for zipname in ZIPS:
            tmp = ru.temporary(zipname)
            own = [line for line in log if line.endswith((zipname, tmp)) or f"{tmp} ->" in line]   # this zip's own calls
            self.assertLess(own.index(f"upload {tmp}"), own.index(f"fetch {tmp}"))
            at = own.index(f"delete {zipname}")
            self.assertLess(own.index(f"fetch {tmp}"), at)
            self.assertEqual(own[at + 1], f"rename {tmp} -> {zipname}")      # nothing between
            self.assertIn(f"fetch {zipname}", own[at + 2:])
        last_zip_check = max(i for i, line in enumerate(log) if line in [f"fetch {z}" for z in ZIPS])
        first_feed = min(i for i, line in enumerate(log) if line.startswith("upload") and line.endswith(".json"))
        self.assertLess(last_zip_check, first_feed)
        self.assertLess(log.index(f"rename {ru.temporary(ZIPS[0])} -> {ZIPS[0]}"), first_feed)

    def test_no_commit_is_named_when_the_pre_release_is_made(self):
        sent = []

        class Recording(ru.Hub):
            def _run(self, *args, check=True):
                sent.append(args)

        Recording(REPO).create()
        self.assertEqual(len(sent), 1)
        self.assertNotIn("target_commitish", " ".join(sent[0]))
        self.assertIn("tag_name=updates", sent[0])

    def test_first_release_makes_the_pre_release_once(self):
        hub = FakeGitHub(exists=False)
        # the stand-in's release exists once created
        self.go(hub, self.build("1.0.0"))
        self.assertTrue(hub.created)
        self.assertEqual(hub.log.count("create"), 1)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_a_zip_that_arrives_wrong_never_replaces_the_good_one(self):
        hub = FakeGitHub()
        old = self.installed(hub, "1.0.0")
        hub.corrupt.add(ru.temporary(ZIPS[0]))
        with self.assertRaises(ru.Stop):
            self.go(hub, self.build("1.1.0"))
        for name in [ZIPS[0]] + FEEDS:      # the other zip goes on at the same time and may be done
            self.assertEqual(hub.assets[hub.by_name(name)][1], (old / name).read_bytes(), name)
        self.assertIsNone(hub.by_name(ru.temporary(ZIPS[0])))      # the bad upload is taken away
        self.assertNotIn(f"delete {ZIPS[0]}", hub.log)

    def test_a_failure_on_the_second_zip_leaves_the_feeds_as_they_were(self):
        hub = FakeGitHub()
        old = self.installed(hub, "1.0.0")
        hub.corrupt.add(ru.temporary(ZIPS[1]))
        with self.assertRaises(ru.Stop):
            self.go(hub, self.build("1.1.0"))
        for feed in FEEDS:
            self.assertEqual(hub.assets[hub.by_name(feed)][1], (old / feed).read_bytes())
        self.assertFalse([line for line in hub.log if line.startswith("upload") and line.endswith(".json")])

    def test_a_zip_wrong_after_the_rename_stops_before_any_feed(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        real = hub.rename

        def spoil(asset_id, name):
            real(asset_id, name)
            if name == ZIPS[0]:
                hub.assets[asset_id][1] = b"other"
        hub.rename = spoil
        with self.assertRaises(ru.Stop):
            self.go(hub, new)
        self.assertFalse([line for line in hub.log if line.startswith("upload") and line.endswith(".json")])

    def rename_fails(self, hub, times, upload_fails=0):
        real, left = hub.rename, [times]
        up, uleft = hub.upload, [upload_fails]

        def flaky(asset_id, name):
            if name == ZIPS[0] and left[0] > 0:
                left[0] -= 1
                raise ru.Stop("500")
            real(asset_id, name)

        def upload(path):
            if Path(path).name == ZIPS[0] and uleft[0] > 0:
                uleft[0] -= 1
                raise ru.Stop("500")
            up(path)
        hub.rename, hub.upload = flaky, upload

    def test_a_rename_that_fails_twice_is_retried(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        self.rename_fails(hub, 2)
        new = self.build("1.1.0")
        self.go(hub, new)
        self.assertEqual(hub.assets[hub.by_name(ZIPS[0])][1], (new / ZIPS[0]).read_bytes())

    def test_a_rename_that_never_works_leaves_the_new_zip_under_its_name(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        self.rename_fails(hub, 99)
        new = self.build("1.1.0")
        self.go(hub, new)     # the new file was put under the name directly and the run went on
        for name in ZIPS + FEEDS:
            self.assertEqual(hub.assets[hub.by_name(name)][1], (new / name).read_bytes(), name)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_when_nothing_can_be_put_back_but_the_old_file_it_is_the_old_file(self):
        hub = FakeGitHub()
        old = self.installed(hub, "1.0.0")
        self.rename_fails(hub, 99, upload_fails=1)     # the new upload under the name fails, the old one works
        with self.assertRaises(ru.Stop):
            self.go(hub, self.build("1.1.0"))
        for name in [ZIPS[0]] + FEEDS:       # every address answers, with the old zip and the old feeds
            self.assertEqual(hub.assets[hub.by_name(name)][1], (old / name).read_bytes(), name)
        self.assertIsNone(hub.by_name(ru.temporary(ZIPS[0])))

    def test_a_kept_copy_that_does_not_match_the_listings_digest_is_never_put_back(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        real = hub.download
        hub.download = lambda asset_id: real(asset_id) + b"x"      # what came down is not what GitHub holds
        self.rename_fails(hub, 99, upload_fails=1)                  # the new upload under the name fails, so only the old copy is left to put back
        with self.assertRaises(ru.Stop) as stop:
            self.go(hub, self.build("1.1.0"))
        self.assertIn("nothing could be put back", str(stop.exception))
        self.assertIsNone(hub.by_name(ZIPS[0]))        # the damaged copy was not uploaded in its place

    def test_a_kept_copy_whose_digest_the_listing_does_not_give_is_never_put_back(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        hub.digests[ZIPS[0]] = ""
        self.rename_fails(hub, 99, upload_fails=1)
        with self.assertRaises(ru.Stop):
            self.go(hub, self.build("1.1.0"))
        self.assertIsNone(hub.by_name(ZIPS[0]))

    def test_when_nothing_at_all_can_be_put_back_the_run_fails_loudly(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        self.rename_fails(hub, 99, upload_fails=99)
        with self.assertRaises(ru.Stop):
            self.go(hub, self.build("1.1.0"))
        self.assertFalse([line for line in hub.log if line.startswith("upload") and line.endswith(".json")])

    def uploads(self, hub):
        return [line for line in hub.log if line.startswith("upload")]

    def test_a_run_again_after_a_stop_finishes_the_swap_and_skips_what_is_done(self):
        hub = FakeGitHub()
        old = self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        hub.corrupt.add(ru.temporary(ZIPS[1]))      # the second zip arrives wrong: the first run stops there
        with self.assertRaises(ru.Stop):
            self.go(hub, new)
        self.assertEqual(hub.assets[hub.by_name(ZIPS[0])][1], (new / ZIPS[0]).read_bytes())   # done
        self.assertEqual(hub.assets[hub.by_name(FEEDS[0])][1], (old / FEEDS[0]).read_bytes())  # feeds untouched
        hub.corrupt.clear()
        hub.log.clear()
        self.go(hub, new)                            # "Re-run failed jobs": the same files
        self.assertNotIn(f"upload {ru.temporary(ZIPS[0])}", hub.log)     # the first zip was not sent again
        for name in ZIPS + FEEDS:
            self.assertEqual(hub.assets[hub.by_name(name)][1], (new / name).read_bytes(), name)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_a_run_again_after_everything_is_done_changes_nothing(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        self.go(hub, new)
        hub.log.clear()
        self.go(hub, new)
        self.assertEqual([l for l in hub.log if l.split()[0] in ("upload", "delete", "rename", "create")], [])

    def test_a_run_again_after_a_stop_between_the_delete_and_the_rename(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        self.rename_fails(hub, 99, upload_fails=99)     # nothing can be put back: the zip's name is gone
        with self.assertRaises(ru.Stop):
            self.go(hub, new)
        self.assertIsNone(hub.by_name(ZIPS[0]))
        hub.rename, hub.upload = type(hub).rename.__get__(hub), type(hub).upload.__get__(hub)
        self.go(hub, new)
        for name in ZIPS + FEEDS:
            self.assertEqual(hub.assets[hub.by_name(name)][1], (new / name).read_bytes(), name)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_a_late_address_is_waited_for(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        real, misses = hub.fetch, [0]

        def slow(url):
            if url.endswith(ZIPS[0]) and misses[0] < 3:
                misses[0] += 1
                raise OSError("404")
            return real(url)
        hub.fetch = slow
        self.go(hub, self.build("1.1.0"))
        self.assertEqual(misses[0], 3)

    def assert_holds(self, hub, folder):
        for name in ZIPS + FEEDS:
            self.assertEqual(hub.assets[hub.by_name(name)][1], (folder / name).read_bytes(), name)
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_a_404_kept_from_an_earlier_ask_is_waited_out(self):
        # the addresses answered 404 to somebody a moment ago (nothing here asks one before the swap)
        hub = CachingGitHub(exists=False)
        for name in ZIPS + FEEDS:
            hub.kept[name] = (0, None)
        new = self.build("1.0.0")
        self.go(hub, new, sleep=hub.sleep)
        self.assert_holds(hub, new)
        self.assertGreaterEqual(hub.now, hub.KEPT)     # it waited the kept 404 out

    def test_the_first_run_asks_no_address_before_its_file_is_there(self):
        hub = CachingGitHub(exists=False)
        new = self.build("1.0.0")
        self.go(hub, new, sleep=hub.sleep)
        self.assert_holds(hub, new)
        self.assertEqual(hub.now, 0)       # no kept 404 to wait out
        for name in ZIPS + FEEDS:
            self.assertGreater(hub.log.index(f"rename {ru.temporary(name)} -> {name}"), hub.log.index(f"upload {ru.temporary(name)}"))
            self.assertNotIn(f"fetch {name}", hub.log[:hub.log.index(f"rename {ru.temporary(name)} -> {name}")], name)

    def test_the_old_copy_is_downloaded_by_its_asset_id_not_its_address(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        self.go(hub, self.build("1.1.0"))
        for name in ZIPS + FEEDS:
            before_swap = hub.log[:hub.log.index(f"delete {name}")]
            self.assertIn(f"download {name}", before_swap)
            self.assertNotIn(f"fetch {name}", before_swap)

    def test_the_two_zips_are_put_in_place_together_and_so_are_the_two_feeds(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        gate = threading.Barrier(2, timeout=5)
        real = hub.upload

        def meet(path):         # a zip's upload waits for the other zip's: one after the other would never meet
            real(path)
            if Path(path).name in [ru.temporary(z) for z in ZIPS]:
                gate.wait()
        hub.upload = meet
        new = self.build("1.1.0")
        self.go(hub, new)
        self.assert_holds(hub, new)

    def test_a_zip_already_held_with_the_builds_digest_and_served_is_left_alone(self):
        hub = FakeGitHub()
        new = self.build("1.1.0")
        for name in ZIPS + FEEDS:
            hub.seed(name, (new / name).read_bytes())
        self.go(hub, new)
        self.assertEqual([l for l in hub.log if l.split()[0] in ("upload", "delete", "rename", "download")], [])

    def test_a_zip_held_with_the_builds_digest_but_not_served_is_swapped_again(self):
        hub = CachingGitHub()
        new = self.build("1.1.0")
        for name in ZIPS + FEEDS:
            hub.seed(name, (new / name).read_bytes())
        hub.kept[ZIPS[0]] = (0, b"the old file's link")      # the address still gives something else
        self.go(hub, new, sleep=hub.sleep)
        self.assertIn(f"upload {ru.temporary(ZIPS[0])}", hub.log)
        self.assertNotIn(f"upload {ru.temporary(ZIPS[1])}", hub.log)
        self.assert_holds(hub, new)

    def test_a_zip_with_another_digest_is_swapped_without_asking_its_address(self):
        hub = FakeGitHub()
        new = self.build("1.1.0")
        for name in ZIPS + FEEDS:
            hub.seed(name, (new / name).read_bytes())
        hub.digests[ZIPS[1]] = "sha256:" + "0" * 64        # what GitHub holds is not the build's, by its digest
        self.go(hub, new)
        self.assertIn(f"upload {ru.temporary(ZIPS[1])}", hub.log)
        self.assertNotIn(f"fetch {ZIPS[1]}", hub.log[:hub.log.index(f"delete {ZIPS[1]}")])

    def test_an_address_still_giving_the_replaced_file_is_waited_out(self):
        hub = CachingGitHub()
        self.installed(hub, "1.0.0")
        new = self.build("1.1.0")
        self.go(hub, new, sleep=hub.sleep)
        self.assert_holds(hub, new)

    def test_a_release_holding_only_a_first_zip_is_finished_by_the_next_version(self):
        # a first run stopped after its first zip: that zip alone, no other zip and no feed
        hub = CachingGitHub()
        stopped = self.build("1.0.0")
        hub.seed(ZIPS[0], (stopped / ZIPS[0]).read_bytes())
        new = self.build("1.1.0")
        self.go(hub, new, sleep=hub.sleep)
        self.assert_holds(hub, new)

    def test_the_same_files_again_after_such_a_stop_finish_the_swap(self):
        hub = CachingGitHub()
        new = self.build("1.0.0")
        hub.seed(ZIPS[0], (new / ZIPS[0]).read_bytes())
        self.go(hub, new, sleep=hub.sleep)
        self.assert_holds(hub, new)
        self.assertNotIn(f"upload {ru.temporary(ZIPS[0])}", hub.log)     # the zip in place is not sent again

    def test_an_address_that_never_gives_the_file_stops_the_run_and_names_the_status(self):
        hub = CachingGitHub(exists=False)
        hub.KEPT = 10 ** 6       # the 404 never goes
        for name in ZIPS:
            hub.kept[name] = (0, None)      # asked a moment ago by somebody else
        with self.assertRaises(ru.Stop) as stopped:
            self.go(hub, self.build("1.0.0"), sleep=hub.sleep)
        self.assertIn(f"{ZIPS[0]} on the release is not what the build made", str(stopped.exception))
        self.assertIn("(HTTPError 404)", str(stopped.exception))
        self.assertGreaterEqual(hub.now, 5 * 60)        # after five minutes of asking
        self.assertFalse([line for line in hub.log if line.startswith("upload") and line.endswith(".json")])

    def test_a_leftover_temporary_file_from_a_stopped_run_is_cleared(self):
        hub = FakeGitHub()
        self.installed(hub, "1.0.0")
        hub.seed(ru.temporary(ZIPS[0]), b"left behind")
        self.go(hub, self.build("1.1.0"))
        self.assertEqual(sorted(a[0] for a in hub.assets.values()), sorted(ZIPS + FEEDS))

    def test_refused_before_anything_is_uploaded(self):
        for label, folder_of in {
            "a file that is not the build's": lambda: self.tamper(self.build("1.1.0")),
            "a feed that points at another address": lambda: self.build("1.1.0", {FEEDS[0]: feed_for("Facilitator-other.zip", "1.1.0")}),
            "a feed that is not JSON": lambda: self.build("1.1.0", {FEEDS[1]: "not json"}),
        }.items():
            hub = FakeGitHub()
            self.installed(hub, "1.0.0")
            with self.assertRaises(ru.Stop, msg=label):
                self.go(hub, folder_of())
            self.assertFalse([line for line in hub.log if line.startswith(("upload", "delete", "rename", "create"))], label)

    def tamper(self, folder):
        (folder / ZIPS[1]).write_bytes(b"changed after the build")
        return folder

    def test_a_draft_or_a_full_release_is_refused(self):
        for flags in ({"draft": True}, {"prerelease": False}):
            hub = FakeGitHub(**flags)
            self.installed(hub, "1.0.0")
            with self.assertRaises(ru.Stop):
                self.go(hub, self.build("1.1.0"))
            self.assertFalse([line for line in hub.log if line.startswith(("upload", "delete", "rename"))])

    def test_nothing_but_a_push_touches_the_release(self):
        for event in ("workflow_dispatch", "pull_request", ""):
            hub = FakeGitHub()
            self.installed(hub, "1.0.0")
            with self.assertRaises(ru.Stop):
                self.go(hub, self.build("1.1.0"), event=event)
            self.assertEqual(hub.log, [], event)

    def test_temporary_names_keep_their_extension(self):
        self.assertEqual(ru.temporary("Facilitator-darwin-arm64.json"), "Facilitator-darwin-arm64.new.json")
        self.assertEqual(ru.temporary("Facilitator-darwin-arm64.zip"), "Facilitator-darwin-arm64.new.zip")


if __name__ == "__main__":
    unittest.main()
