"""The orchestrators this operator runs, one per project, and its record of them.

The board asks the operator, on its poll, to start or to stop the orchestrator
of a project (the ops "start" and "stop", asked only of this Mac's operator, and
only for a request that came from the board's own window or the signed-in
phone). Starting one:

  - looks the agent's name up in the agents table (agents.py), which nothing the
    board sends can add to; a name that is not in it, a Node that is missing or
    too old, and a program that is not installed are each refused in a plain
    sentence;
  - fences the project's folder as the folder picker does (folders.py): its real
    path inside the home folder, no hidden folder, no link out of it;
  - starts the agent's program (acp.py), opens a session in the folder, picks the
    model, writes the record, and sends the agent a first message saying what it
    is (INTRO);
  - then listens for the project's cards on its lane, one listen call for the
    project, and hands each card to the agent as it comes (cards.py): the next
    card is handed over as soon as the board gives it, even while the agent's
    last turn is still open, since the Claude agent queues a prompt and ends a
    turn that is only held open for a worker.

A refusal comes back to the board as the plain reason; nothing is recorded for
one. A start that got as far as the program and then failed (the login, the
model) is recorded as failed, with the reason.

The record is agents.json in the operator's folder, for this account alone,
written whole each time: per agent its name (the person's), which agent, the ACP
conversation id, the lane and folder, the cards it has been handed (ids only),
when it started, the model, the last token use, and its state (running, stopped,
failed with the reason). It holds no key and no message text.

Stopping one ends its program's whole process group, cuts its listen call and
records it stopped. When the operator itself ends, the programs are ended the
same way and the record is left as it is, which says the agent was running; the
next phase reads that to bring the agent back.

Runs on python3 3.7 and newer, standard library only."""

import json
import os
import re
import threading
import time
from pathlib import Path

import acp
import agents
import cards
import folders
from board import BACKOFF, KEY_FILE

RECORD_FILE = "agents.json"
OPS = ("start", "stop")         # what the board may ask of this
LANE = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
NAME_MAX = 24                   # characters in the person's name for an agent (the board keeps 24)
MODEL_MAX = 64
PROJECT_MAX = 80
WAIT_SECONDS = 120              # one listen call
INTRO_SECONDS = 180             # the first message may load the agent's tools and settings
CARDS_KEPT = 100                # cards a record names, the newest
STOP_JOIN = 6.0                 # seconds a stop waits for the listen to end

INTRO = """You are the Facilitator orchestrator for the project "{project}" (board lane "{lane}"). Facilitator's operator started you and listens to the board for you, so the cards of this project reach you as messages.

- A message that starts with "Card" and then a card's id and title is one card, with the person's words under it. A message that starts with "More came on card" holds further words on the card you are answering.
- You never listen to the board. Do not run the wait command or open a listen call.
- Your last message in a turn is your reply to the card. The operator posts it for you after it checks for new words, so write it as the reply should show on the card: complete, and understood without the question.
- Post a reply yourself only before your turn ends, such as a note that work went to a worker, or for a card that is not this turn's. A card you answered yourself is not answered again.
- A message marked "typed in the small card" gets a reply of at most 100 words.
- The rules for a reply, and the two calls that post one yourself, are in the section "Agents the operator starts" of the Facilitator runbook, app/RUNBOOK.md in the Facilitator folder. The facilitator skill's scripts/onboard.py inspect names the board and its key file.

Answer this first message with the single word: ready."""


class Refusal(Exception):
    """The request is turned down; the message is the plain reason."""


def private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


# ---- the record -----------------------------------------------------------------------

class Record:
    """agents.json: one entry per project lane."""

    def __init__(self, folder):
        self.path = Path(folder) / RECORD_FILE
        self._lock = threading.Lock()
        self.entries = self._load()

    def _load(self):
        try:
            data = json.loads(self.path.read_text())
        except (OSError, ValueError):
            return []
        items = data.get("agents") if isinstance(data, dict) else None
        return [e for e in items or [] if isinstance(e, dict) and isinstance(e.get("lane"), str)]

    def _save(self):
        try:
            private_write(self.path, json.dumps({"version": 1, "agents": self.entries}, indent=1) + "\n")
        except OSError:
            pass    # a record that could not be written is tried again at the next change

    def get(self, lane):
        with self._lock:
            return next((dict(e) for e in self.entries if e["lane"] == lane), None)

    def put(self, entry):
        with self._lock:
            self.entries = [e for e in self.entries if e["lane"] != entry["lane"]] + [dict(entry)]
            self._save()

    def update(self, lane, **fields):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry.update(fields)
                    self._save()
                    return

    def add_card(self, lane, card):
        with self._lock:
            for entry in self.entries:
                if entry["lane"] == lane:
                    entry["cards"] = (list(entry.get("cards") or []) + [card])[-CARDS_KEPT:]
                    self._save()
                    return


# ---- one orchestrator -----------------------------------------------------------------

class Orchestrator:
    def __init__(self, owner, lane, agent, name, model, folder, project):
        self.owner = owner              # the Lanes that holds it
        self.lane, self.agent, self.name, self.model = lane, agent, name, model
        self.folder, self.project = folder, project
        self.client = None
        self.api = cards.Board(owner.base, owner.key_file, owner.seal_file)
        self.stopping = threading.Event()
        self.failed = None
        self._threads = []
        self._last_use = None
        self._handed = {}               # card -> the number of its newest hand-over whose turn is not finished
        self._handings = 0
        self._handed_lock = threading.Lock()

    # -- starting
    def start(self, table):
        """Start the program, open the session, pick the model, record it and
        send the first message. Raises Refusal, with the program ended, when
        it did not get as far as listening."""
        argv, env = self._launch(table)
        self.client = acp.Client(argv, self.folder, env, on_update=self._update, on_refused=self._refused)
        reason, recorded = None, False
        try:
            self.client.start()
            self.client.initialize()
            self.client.new_session(self.folder, meta=self.owner.session_meta)
            self.client.set_model(self.model)
            model = self.client.model()
            self.owner.record.put({
                "name": self.name, "agent": self.agent, "session": self.client.session_id, "lane": self.lane,
                "folder": self.folder, "cards": [], "started": int(time.time()),
                "model": model[1] if model else self.model, "usage": None, "state": "running", "reason": None})
            recorded = True
            intro = self.client.prompt(INTRO.format(project=self.project, lane=self.lane), timeout=INTRO_SECONDS)
            if intro.stop_reason != "end_turn":
                raise acp.AcpError("its first message ended with %r, not at its end" % (intro.stop_reason,))
        except acp.AcpError as problem:
            reason = _short(str(problem))
        if reason is not None:
            self.client.close()
            if recorded:
                self.owner.record.update(self.lane, state="failed", reason=reason)
            raise Refusal("%s did not start: %s" % (self._label(table), reason))
        thread = threading.Thread(target=self._listen, daemon=True)
        thread.start()
        self._threads.append(thread)

    def _label(self, table):
        entry = table.get(self.agent)
        return (entry or {}).get("label") or self.agent

    def _launch(self, table):
        try:
            return agents.launch(self.agent, table, environ=self.owner.environ)
        except agents.AgentUnavailable as refused:
            raise Refusal(str(refused))

    # -- the lane
    def _listen(self):
        fails = 0
        while not self.stopping.is_set():
            try:
                claim = cards.take_card(self.api, self.lane, self.name, WAIT_SECONDS)
                fails = 0
            except cards.BoardError as problem:
                if self.stopping.is_set():
                    return
                if fails == 0:
                    self.owner.note("an agent could not listen to the board (%s); trying again" % problem)
                self.stopping.wait(BACKOFF[min(fails, len(BACKOFF) - 1)])
                fails += 1
                continue
            if claim is None or self.stopping.is_set():
                continue
            self._hand_over(claim)

    def _hand_over(self, claim):
        """Send the card to the agent now, whatever the agent is still doing, and
        have a thread of its own wait for the turn's end and post the answer.
        The card is marked as handed over anew before the prompt goes, so an
        earlier turn on the same card that this prompt ends posts nothing."""
        card = claim["box"]
        with self._handed_lock:
            self._handings += 1
            mine = self._handed[card] = self._handings
        self.owner.record.add_card(self.lane, card)
        try:
            first = self.client.start_prompt(cards.prompt_text(claim))
        except acp.AcpError as problem:
            self._fail(str(problem))
            return
        thread = threading.Thread(target=self._finish, args=(claim, first, mine), daemon=True)
        thread.start()
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]

    def _finish(self, claim, first, mine):
        card = claim["box"]

        def ask(text):
            return self.client.prompt(text, timeout=None)

        def newest():
            with self._handed_lock:
                return self._handed.get(card) == mine

        try:
            done = cards.finish_card(self.api, self.lane, claim, first.wait, ask, newest)
        except acp.AcpError as problem:
            if not self.stopping.is_set():
                self._fail(str(problem))
            return
        except cards.BoardError as problem:
            if not self.stopping.is_set():
                self.owner.note("an agent could not finish a card (%s)" % problem)
            return
        finally:
            with self._handed_lock:
                if self._handed.get(card) == mine:
                    del self._handed[card]
        if done["why"] and not self.stopping.is_set():
            self.owner.note("an agent's card was left unposted: %s" % done["why"])

    # -- what the agent reports: every usage report is seen here as it arrives, in order,
    # between turns as well, so the last one kept is the agent's latest
    def _update(self, params):
        update = params.get("update") if isinstance(params, dict) else None
        if isinstance(update, dict) and update.get("sessionUpdate") == "usage_update":
            self._usage(update)

    def _usage(self, update):
        """The agent's token use, kept in the record when it changed."""
        if not isinstance(update, dict) or not isinstance(update.get("used"), int) \
                or not isinstance(update.get("size"), int):
            return
        use = {"used": update["used"], "size": update["size"]}
        if use != self._last_use:
            self._last_use = use
            self.owner.record.update(self.lane, usage=use)

    def _refused(self, title, in_turn):
        if not in_turn:
            self.owner.note("an agent asked for an OK with no card to put it on; it was refused")

    # -- the end
    def _fail(self, reason):
        """The agent's program ended or broke on its own: recorded as failed,
        with the reason, and the listening stops."""
        if self.stopping.is_set():
            return
        self.failed = _short(reason)
        self.stopping.set()
        self.owner.record.update(self.lane, state="failed", reason=self.failed)
        self.owner.note("an agent failed: %s" % self.failed)
        self.api.abort()
        self.client.close()

    def end(self, state=None):
        """End the program's whole process group and cut the listen call; record
        the state given, if any. Safe to call twice."""
        self.stopping.set()
        if self.client is not None:
            self.client.close()
        self.api.abort()
        if state is not None and self.failed is None:
            self.owner.record.update(self.lane, state=state, reason=None)
        ends = time.monotonic() + STOP_JOIN
        for thread in list(self._threads):
            thread.join(max(0.1, ends - time.monotonic()))


def _short(words):
    return " ".join(str(words).split())[:200]


# ---- all of them ----------------------------------------------------------------------

class Lanes:
    """The orchestrators of this operator.

        lanes = Lanes(folder, base, key_file)
        lanes.submit(ask)       # a board question (op start or stop), answered in the background
        lanes.drain()           # the answers that are ready, for the next poll
        lanes.close_all()       # the operator ends: every program ended

    base and key_file are the board's address and the file holding its key, each
    one or a function returning the current one; every answer to the calls made
    for an agent must carry the board's seal made with the key the operator
    shares with it, in seal_file (operator.key in folder by default). table is
    the agents table (agents.KNOWN by default; a test passes its own), home the
    folder every project folder must be inside (the account's home by default),
    session_meta what each session is opened with (nothing by default; the live
    test asks for no user settings), environ what Node is looked for in, and note
    a function that writes a line to the operator's log."""

    def __init__(self, folder, base, key_file, table=None, home=None, session_meta=None, environ=None, note=None,
                 seal_file=None):
        self.record = Record(folder)
        self.base, self.key_file = base, key_file
        self.seal_file = seal_file if seal_file is not None else Path(folder) / KEY_FILE
        self.table = agents.KNOWN if table is None else table
        self.home = home
        self.session_meta = session_meta
        self.environ = environ
        self._note = note
        self._lock = threading.Lock()
        self._running = {}              # lane -> Orchestrator
        self._starting = set()
        self._out = []
        self._busy = 0

    def note(self, words):
        if self._note is not None:
            try:
                self._note(words)
            except Exception:
                pass

    # -- the board's questions
    def submit(self, ask):
        """Take a question and answer it in the background; its answer is in
        drain() when it is ready. A start can take many seconds."""
        with self._lock:
            self._busy += 1
        threading.Thread(target=self._work, args=(ask,), daemon=True).start()

    def working(self):
        """Whether a question is still being answered."""
        with self._lock:
            return self._busy > 0

    def drain(self):
        with self._lock:
            out, self._out = self._out, []
        return out

    def _work(self, ask):
        qid = ask.get("id")
        try:
            out = self.handle(ask.get("op"), ask.get("args"))
            answered = {"id": qid, "answer": out}
        except Refusal as why:
            answered = {"id": qid, "error": str(why)}
        except Exception as problem:
            self.note("a request to %s an agent broke: %s" % (ask.get("op"), type(problem).__name__))
            answered = {"id": qid, "error": "the operator could not do that"}
        with self._lock:
            self._out.append(answered)
            self._busy -= 1

    def handle(self, op, args):
        """The answer to one question, or Refusal with the reason in plain words."""
        if not isinstance(args, list) or not all(isinstance(a, str) for a in args):
            raise Refusal("the operator does not answer that")
        if op == "start" and len(args) == 6:
            return self.start(*args)
        if op == "stop" and len(args) == 1:
            return self.stop(args[0])
        raise Refusal("the operator does not answer that")

    # -- start and stop
    def start(self, lane, agent, name, model, folder, project):
        name, model, project = name.strip(), model.strip(), project.strip()
        if not LANE.fullmatch(lane):
            raise Refusal("that is not a project")
        if agent not in self.table:
            raise Refusal("this operator does not know an agent called %s" % json.dumps(agent[:40]))
        if not name or len(name) > NAME_MAX or _control(name):
            raise Refusal("the agent's name must be 1 to %d characters" % NAME_MAX)
        if not model or len(model) > MODEL_MAX or _control(model):
            raise Refusal("the model must be named in 1 to %d characters" % MODEL_MAX)
        project = "".join(c for c in project if c.isprintable())[:PROJECT_MAX] or lane
        top = self.home if self.home is not None else folders.top()
        real, why = folders.named(folder, "", top)
        if real is None:
            raise Refusal("no agent is started in that project's folder: %s" % why)
        with self._lock:
            old = self._running.get(lane)
            if lane in self._starting or (old is not None and old.failed is None):
                raise Refusal("this project already has an agent. Stop it first.")
            self._running.pop(lane, None)
            self._starting.add(lane)
        if old is not None:
            old.end()       # one that failed on its own is cleared away
        mine = Orchestrator(self, lane, agent, name, model, real, project)
        try:
            mine.start(self.table)
        finally:
            with self._lock:
                self._starting.discard(lane)
        with self._lock:
            self._running[lane] = mine
        self.note("started an agent (%s)" % agent)
        return {"state": "running", "agent": agent, "name": name, "model": (self.record.get(lane) or {}).get("model")}

    def stop(self, lane):
        with self._lock:
            if lane in self._starting:
                raise Refusal("this project's agent is still starting. Try again in a moment.")
            mine = self._running.pop(lane, None)
        if mine is None:
            raise Refusal("no agent is running for this project")
        mine.end("stopped")
        self.note("stopped an agent (%s)" % mine.agent)
        return {"state": "stopped"}

    def close_all(self):
        """The operator is ending: every program ended, in parallel, and the
        record left as it is."""
        with self._lock:
            mine = list(self._running.values())
            self._running = {}
        ends = [threading.Thread(target=o.end) for o in mine]
        for t in ends:
            t.start()
        for t in ends:
            t.join()

    def running(self):
        with self._lock:
            return sorted(self._running)


def _control(text):
    return any(not c.isprintable() for c in text)
