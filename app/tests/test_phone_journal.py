"""The board's journal of what it sent the phones (server.py PhoneJournal), played
against a model board and the page's own rebuild (mergeReading, ported line for
line below). A phone holding any reading this run made, however long ago, is
sent only the cards whose fingerprint moved since, and what its rebuild gives
must be exactly what a whole reading gives: the same cards, the same fields, the
same order.

  adds        new cards, one or several, anywhere in the order
  edits       a card's fingerprint moves, including a card that reads two ways
              at one revision with no save between (the clock alone)
  deletes     a card leaves, and is never sent
  bin         a card leaves and comes back, in its own place or not
  moves       cards change places (no route does it today; the journal says so)
  forgotten   removals past PHONE_REMOVED_KEPT raise the floor, and a phone
              older than it is answered whole
  doubt       a revision never read at, or from another run, or a board holding
              one id twice, is answered whole

    python3 -m unittest tests/test_phone_journal.py
"""

import hashlib
import importlib.util
import os
import random
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="phone-journal-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_phone_journal", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()


def fingerprint(text: str) -> bytes:
    return hashlib.blake2b(text.encode(), digest_size=16).digest()


class Board:
    """A model board: cards in an order, each with a content that edits move, a
    Bin, and a revision every change but the clock moves."""

    def __init__(self, count: int, rng: random.Random):
        self.rng = rng
        self.rev = 100
        self.next = 0
        self.order: list[str] = []
        self.content: dict[str, int] = {}
        self.bin: list[tuple[str, int, int]] = []   # (id, content, the index it left from)
        self.clocked = 0   # how many times the clock alone has moved a card
        for _ in range(count):
            self.add(len(self.order))
        self.rev = 100

    def add(self, at: int) -> str:
        i = f"m{self.next}"
        self.next += 1
        self.order.insert(at, i)
        self.content[i] = 0
        self.rev += 1
        return i

    def edit(self, i: str) -> None:
        self.content[i] += 1
        self.rev += 1

    def clock(self, i: str) -> None:
        self.content[i] += 1   # reads another way and moves no revision
        self.clocked += 1

    def remove(self, i: str, binned: bool) -> None:
        at = self.order.index(i)
        self.order.remove(i)
        content = self.content.pop(i)
        if binned:
            self.bin.append((i, content, at))
        self.rev += 1

    def restore(self) -> None:
        i, content, at = self.bin.pop(self.rng.randrange(len(self.bin)))
        self.order.insert(min(at, len(self.order)), i)
        self.content[i] = content + 1   # coming back is a change to the card
        self.rev += 1

    def move(self, i: str, to: int) -> None:
        self.order.remove(i)
        self.order.insert(to, i)
        self.rev += 1

    def texts(self) -> dict[str, str]:
        return {i: f"{i}:{self.content[i]}" for i in self.order}


class Server:
    """What _phone_state does around the journal, without the rest of the board:
    one reading is a note of what is sent and, for a phone naming a reading, the
    journal's answer."""

    def __init__(self, board: Board):
        self.board = board
        self.journal = S.PhoneJournal()

    def read(self, since=None, held=None, epoch_ok=True) -> dict:
        board = self.board
        ids = list(board.order)
        texts = board.texts()
        marks = {i: fingerprint(texts[i]) for i in ids}
        self.journal.note(board.rev, ids, marks)
        out: dict = {"rev": board.rev, "changed": since is None or since != board.rev}
        if not out["changed"]:
            return out
        base = (since if since is not None else held) if epoch_ok else None
        if self.journal.builds_on(base):
            fields, send = self.journal.since(base)
            out.update(fields)
            wanted = set(send)
            out["boxes"] = [(i, texts[i]) for i in ids if i in wanted]
        else:
            out["boxes"] = [(i, texts[i]) for i in ids]
        return out


def merge(held, data):
    """The page's mergeReading (6-phone.ts), line for line. held is None or
    {rev, order, cards}; answers the same shape, or None when the reading does
    not fit."""
    boxes = data.get("boxes", [])
    if data.get("delta") is None:
        cards = dict(boxes)
        order = [i for i, _ in boxes]
        return {"rev": data["rev"], "order": order, "cards": cards, "dupes": len(cards) != len(order)}
    if held is None or data["delta"] != held["rev"]:
        return None
    gone = set(data.get("gone", []))
    after = data.get("after") or {}
    cards = dict(held["cards"])
    for i in gone:
        cards.pop(i, None)
    order = [i for i in held["order"] if i not in gone]
    for i, text in boxes:
        cards[i] = text
        if data.get("ids") is not None or i not in after:
            continue
        if i in order:
            order.remove(i)
        before = after[i]
        at = 0 if before == "" else (order.index(before) + 1 if before in order else 0)
        if at == 0 and before != "":
            return None
        order.insert(at, i)
    if data.get("ids") is not None:
        order = list(data["ids"])
    count = data["count"]
    if len(order) != count or len(cards) != count or len(set(order)) != count or any(i not in cards for i in order):
        return None
    if "orderMark" in data and S._order_mark(order) != data["orderMark"]:
        return None
    return {"rev": data["rev"], "order": order, "cards": cards, "dupes": False}


def same_as_whole(test: unittest.TestCase, held, board: Board, label: str) -> None:
    test.assertIsNotNone(held, f"{label}: the reading did not fit")
    test.assertEqual(held["rev"], board.rev, label)
    test.assertEqual(held["order"], board.order, f"{label}: not the board's order")
    test.assertEqual(held["cards"], board.texts(), f"{label}: not the board's cards")


class Journal(unittest.TestCase):
    def setUp(self):
        self.rng = random.Random(20261119)

    def phone(self, server: Server, since=None, held=None):
        return merge(held, server.read(since=since, held=held["rev"] if held and since is None else None))

    def test_each_change_alone_reaches_a_phone_holding_the_reading_before_it(self):
        for label, change in [
            ("a card added in the middle", lambda b: b.add(len(b.order) // 2)),
            ("a card added first", lambda b: b.add(0)),
            ("a card added last", lambda b: b.add(len(b.order))),
            ("a card edited", lambda b: b.edit(b.order[7])),
            ("a card deleted", lambda b: b.remove(b.order[7], False)),
            ("a card to the Bin and back", lambda b: (b.remove(b.order[7], True), b.restore())),
            ("cards moved", lambda b: b.move(b.order[3], 20)),
        ]:
            board = Board(40, self.rng)
            server = Server(board)
            held = merge(None, server.read())
            change(board)
            got = self.phone(server, since=held["rev"], held=held)
            same_as_whole(self, got, board, label)

    def test_a_lean_answer_brings_only_what_moved(self):
        board = Board(60, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.edit(board.order[10])
        board.add(5)
        board.remove(board.order[30], False)
        data = server.read(since=held["rev"], held=None)
        self.assertEqual(data["delta"], held["rev"])
        self.assertEqual(len(data["boxes"]), 2)
        self.assertEqual(len(data["gone"]), 1)
        self.assertNotIn("ids", data)
        self.assertEqual(len(data["after"]), 1)
        self.assertEqual(data["count"], 60)

    def test_a_card_that_came_back_from_the_bin_sends_the_whole_order(self):
        board = Board(50, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        gone = board.order[20]
        board.remove(gone, True)
        mid = merge(held, server.read(since=held["rev"]))
        same_as_whole(self, mid, board, "while in the Bin")
        board.add(3)
        board.restore()
        data = server.read(since=mid["rev"])
        self.assertIn("ids", data, "a card back from the Bin was put by a rebuild that cannot know its place")
        same_as_whole(self, merge(mid, data), board, "after the restore")
        # a phone that held the board before the Bin, and one that held it while the card was in it
        same_as_whole(self, merge(held, server.read(since=held["rev"])), board, "from before the Bin")

    def test_a_card_deleted_and_made_again_between_two_readings_is_not_a_move(self):
        board = Board(30, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        i = board.order[12]
        board.remove(i, True)
        board.restore()
        got = merge(held, server.read(since=held["rev"]))
        same_as_whole(self, got, board, "removed and restored with no reading between")

    def test_cards_that_changed_places_send_the_whole_order(self):
        board = Board(30, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.move(board.order[2], 25)
        data = server.read(since=held["rev"])
        self.assertIn("ids", data)
        same_as_whole(self, merge(held, data), board, "after a move")
        # and a phone that took it is no longer sent the order
        board.edit(board.order[0])
        again = server.read(since=data["rev"])
        self.assertNotIn("ids", again)

    def test_a_card_that_read_two_ways_at_one_revision_reaches_every_phone_holding_it(self):
        board = Board(20, self.rng)
        server = Server(board)
        first = merge(None, server.read())          # one phone reads at the revision
        board.clock(board.order[4])                 # the clock moves a card, no save
        second = merge(None, server.read())         # another phone reads the other way, same revision
        self.assertEqual(first["rev"], second["rev"])
        self.assertNotEqual(first["cards"], second["cards"])
        board.clock(board.order[4])                 # and it moves again
        board.edit(board.order[9])
        for name, held in [("the first phone", first), ("the second phone", second)]:
            same_as_whole(self, merge(held, server.read(since=held["rev"])), board, name)

    def test_a_phone_a_long_time_behind_is_sent_only_what_moved_since(self):
        board = Board(200, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        for _ in range(300):
            board.edit(self.rng.choice(board.order))
            if self.rng.random() < 0.3:
                server.read()   # other phones read now and then
        data = server.read(since=held["rev"])
        self.assertEqual(data["delta"], held["rev"])
        self.assertLess(len(data["boxes"]), 200)
        same_as_whole(self, merge(held, data), board, "after 300 changes")

    def test_the_answer_for_a_fresh_open_names_held_and_matches_a_whole_reading(self):
        board = Board(80, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        for _ in range(25):
            action = self.rng.random()
            if action < 0.5:
                board.edit(self.rng.choice(board.order))
            elif action < 0.75:
                board.add(self.rng.randrange(len(board.order) + 1))
            else:
                board.remove(self.rng.choice(board.order), self.rng.random() < 0.5)
        data = server.read(since=None, held=held["rev"])
        self.assertTrue(data["changed"])
        self.assertEqual(data["delta"], held["rev"])
        same_as_whole(self, merge(held, data), board, "a fresh open")
        # nothing changed since: a changed reading with no cards
        again = server.read(since=None, held=data["rev"])
        self.assertTrue(again["changed"])
        self.assertEqual(again["boxes"], [])
        same_as_whole(self, merge(merge(held, data), again), board, "a fresh open of the same board")

    def test_a_revision_the_journal_cannot_build_on_is_answered_whole(self):
        board = Board(30, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.edit(board.order[1])
        for name, kwargs in [("another run", {"epoch_ok": False}), ("a revision never read at, ahead", {"since": held["rev"] + 500}),
                             ("one before the run", {"since": 5}), ("no revision", {})]:
            data = server.read(**kwargs)
            self.assertIsNone(data.get("delta"), name)
            self.assertEqual(len(data["boxes"]), 30, name)
        # a fresh open with a held revision of the same kinds
        for name, held_rev in [("ahead", held["rev"] + 500), ("before the run", 5)]:
            data = server.read(since=None, held=held_rev)
            self.assertIsNone(data.get("delta"), name)
            self.assertEqual(len(data["boxes"]), 30, name)

    def test_removals_past_the_cap_raise_the_floor_and_older_phones_are_answered_whole(self):
        keep = S.PHONE_REMOVED_KEPT
        S.PHONE_REMOVED_KEPT = 4
        try:
            board = Board(60, self.rng)
            server = Server(board)
            old = merge(None, server.read())
            middle = None
            for n in range(6):
                board.remove(board.order[5], False)
                got = merge(None, server.read())      # a phone reads after each removal
                if n == 4:
                    middle = got
            # the oldest removals are forgotten: a phone from before them cannot be told what left
            data = server.read(since=old["rev"])
            self.assertIsNone(data.get("delta"))
            same_as_whole(self, merge(old, data), board, "an older phone, whole")
            # a phone that read after them still knows them all
            data = server.read(since=middle["rev"])
            self.assertEqual(data["delta"], middle["rev"])
            same_as_whole(self, merge(middle, data), board, "a newer phone, lean")
        finally:
            S.PHONE_REMOVED_KEPT = keep

    def test_a_board_holding_an_id_twice_is_never_built_on(self):
        board = Board(10, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.order.append(board.order[0])
        board.content[board.order[0]] += 1
        board.rev += 1
        data = server.read(since=held["rev"])
        self.assertIsNone(data.get("delta"))
        board.order.pop()
        board.rev += 1
        data = server.read(since=held["rev"])
        self.assertIsNone(data.get("delta"), "a reading made while the board held an id twice was built on after")

    def test_the_revision_going_backwards_trusts_nothing_held(self):
        board = Board(10, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.edit(board.order[0])
        server.read()
        board.rev -= 5
        board.edit(board.order[1])   # the revision is behind the journal's now
        data = server.read(since=held["rev"])
        self.assertIsNone(data.get("delta"))

    def test_the_revision_going_backwards_trusts_nothing_held_even_once_it_climbs_past_again(self):
        board = Board(10, self.rng)
        server = Server(board)
        first = merge(None, server.read())
        board.edit(board.order[0])
        last = merge(first, server.read(since=first["rev"]))
        board.rev -= 5
        board.edit(board.order[1])   # behind the journal now, and a card moved there
        server.read()
        for _ in range(8):
            board.edit(board.order[2])   # and on past every revision handed out before
            server.read()
        self.assertGreater(board.rev, last["rev"])
        for name, old in [("the first reading", first), ("the last before it went back", last)]:
            self.assertIsNone(server.read(since=old["rev"]).get("delta"), name)
            data = server.read(since=None, held=old["rev"])
            self.assertIsNone(data.get("delta"), name)
            same_as_whole(self, merge(old, data), board, name)
        # a reading made after it went back is built on as any other
        now = merge(None, server.read())
        board.edit(board.order[3])
        data = server.read(since=now["rev"])
        self.assertEqual(data.get("delta"), now["rev"])
        same_as_whole(self, merge(now, data), board, "a reading made after")

    def test_the_order_mark_is_ascii_only_and_names_the_order(self):
        self.assertEqual(S._order_mark([]), "811c9dc5")
        self.assertNotEqual(S._order_mark(["a", "b"]), S._order_mark(["b", "a"]))
        self.assertIsNone(S._order_mark(["mé"]))
        # FNV-1a, 32 bits: the published test values for "a" and for "foobar", which the page's own
        # arithmetic (6-phone.ts orderMark) is held to in phone-lean-reads.test.cts
        self.assertEqual(S._order_mark(["a"]), "e40c292c")
        self.assertEqual(S._order_mark(["foobar"]), "bf9cf968")
        self.assertEqual(S._order_mark(["foo", "bar"]), S._order_mark(["foo\nbar"]))

    def test_a_wrong_order_is_caught_by_the_rebuild(self):
        board = Board(30, self.rng)
        server = Server(board)
        held = merge(None, server.read())
        board.edit(board.order[3])
        data = server.read(since=held["rev"])
        wrong = dict(held, order=[held["order"][1], held["order"][0], *held["order"][2:]])
        self.assertIsNone(merge(wrong, data), "a rebuild from the wrong order was taken")
        self.assertIsNone(merge(dict(held, cards={k: v for k, v in list(held["cards"].items())[1:]}), data))

    def test_random_boards_and_phones_always_rebuild_what_a_whole_reading_gives(self):
        for seed in range(25):
            rng = random.Random(seed)
            board = Board(rng.randrange(1, 80), rng)
            server = Server(board)
            phones = []
            for step in range(120):
                action = rng.random()
                if action < 0.30 and board.order:
                    board.edit(rng.choice(board.order))
                elif action < 0.42 and board.order:
                    board.clock(rng.choice(board.order))
                elif action < 0.58:
                    board.add(rng.randrange(len(board.order) + 1))
                elif action < 0.68 and board.order:
                    board.remove(rng.choice(board.order), False)
                elif action < 0.76 and board.order:
                    board.remove(rng.choice(board.order), True)
                elif action < 0.84 and board.bin:
                    board.restore()
                elif action < 0.87 and len(board.order) > 2:
                    board.move(rng.choice(board.order), rng.randrange(len(board.order)))
                else:
                    # a phone reads: a new one whole, or one that holds a reading naming it (since), or
                    # one opening with kept cards (held)
                    kind = rng.random()
                    if not phones or kind < 0.2:
                        phones.append(dict(merge(None, server.read()), clocked=board.clocked))
                        continue
                    n = rng.randrange(len(phones))
                    held = phones[n]
                    label = f"seed {seed} step {step}"
                    if kind < 0.65:
                        data = server.read(since=held["rev"])
                        if not data["changed"]:
                            # nothing saved since: the clock alone moves a card with no revision, and
                            # that reaches a phone with the next one, as it always did
                            self.assertEqual(held["order"], board.order, label + " unchanged")
                            if held["clocked"] == board.clocked:
                                same_as_whole(self, held, board, label + " unchanged")
                            continue
                    else:
                        data = server.read(since=None, held=held["rev"])
                    got = merge(held, data)
                    same_as_whole(self, got, board, label)
                    phones[n] = dict(got, clocked=board.clocked)
            for n, held in enumerate(phones):
                # every phone that ever read, at the end, from wherever it stood
                # a phone with a kept copy of any reading opens: the changed reading it is asked for
                data = server.read(since=None, held=held["rev"])
                got = merge(held, data)
                same_as_whole(self, got, board, f"seed {seed} phone {n} at the end")


if __name__ == "__main__":
    unittest.main()
