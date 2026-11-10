"""Which agent a name belongs to, in one place for the board (server.py, when a
reply is stored) and the daily usage counts (usage_counts.py, when they are
counted), so the two cannot drift apart. The models a person may pick for the
board's agents are here too (MODELS), for the board's Settings and the operator
(app/agent_operator/lanes.py), which reads this file, and so is the rule for
the auto-handoff threshold the person picks (handoff_percent)."""

from __future__ import annotations

import json
import re
from pathlib import Path

# words that count only as a whole word, so a name such as "console" or
# "terraform" is not taken for a model's
WHOLE = ("sol", "terra", "luna")

# claude is checked first, so a name matching both lists is claude
AGENTS = (("claude", ("claude", "opus", "sonnet", "haiku", "fable")),
          ("codex", ("codex", "gpt", "astra", "sol", "terra", "luna")))


def _says(said: str, word: str) -> bool:
    if word in WHOLE:
        return word in re.findall(r"[a-z]+", said)
    return word in said


def agent_kind(name) -> str:
    """claude, codex or other, from the name a lane's agent gave on /wait."""
    said = str(name or "").lower()
    for agent, words in AGENTS:
        if any(_says(said, word) for word in words):
            return agent
    return "other"


# the class a card's ticket names, first match wins. astra, sol, terra and luna
# are checked before codex and gpt so a name carrying both is the more specific one
CLASSES = (("opus", ("opus",)), ("sonnet", ("sonnet",)), ("astra", ("astra",)),
           ("haiku", ("haiku",)), ("fable", ("fable",)), ("sol", ("sol",)), ("terra", ("terra",)),
           ("luna", ("luna",)), ("codex", ("codex", "gpt")))


def agent_class(name) -> str:
    """The model's class name for an agent's stated name: opus, sonnet, astra,
    haiku, fable, sol, terra, luna or codex when the name says so
    ("claude-opus" is opus), otherwise the name as it was given ("claude-code"
    stays), lower-cased and trimmed. Empty when no name was given."""
    said = str(name or "").strip().lower()
    for agent, words in CLASSES:
        if any(_says(said, word) for word in words):
            return agent
    return said


# the models a person may pick for the agents the board starts (the agentmodel
# setting, Settings > Agents > Model), in the order the list shows them after
# Default: (the value saved, the agent, the name shown, the agent's own short id
# for it, the first version of the agent's program that knows it). The operator
# asks the agent for the model by that name or short id (or, for Codex, its id),
# as acp.model_named finds it in the agent's own list; for Claude Code it opens
# the session naming the model by the value saved, its id, which puts the model
# on that list though Claude Code's own leaves it out (agents.py, pick_env), and
# finds it there by its id when the list has no row of its own for it. Naming a
# model puts it on the list whatever the version, so the version that knows it
# is still what decides: only a Claude Code that knows the model runs it with
# its own efforts (xhigh among them). Default, no value saved,
# is Facilitator's own choice: Opus 5.5 when the person uses Claude Code (both
# included), gpt-6-astra when they use Codex alone, each at xhigh (agents.py,
# KNOWN).
#
# Which models each pinned version knows is said here and nowhere else: a model
# is offered only when the version of its agent's program that the pin installs
# (pinned) is its first version or later, None being every version pinned so far.
# The version is that of the PROGRAMS package in the agent's pinned lockfile,
# whose numbers the first versions are in (@anthropic-ai/claude-agent-sdk 0.3.N
# carries Claude Code 2.1.N). So a model appears by itself once the pin moves to
# a version that knows it, and a model the pin does not know is not offered: a
# saved value naming one is Default (picked), on the board and the operator.
# Fable 5.2 came in Claude Code 2.1.321 (its CHANGELOG), which SDK 0.3.321 carries
# and claude-agent-acp 0.102.0 is the first adapter on, the version pinned now
MODELS = (
    ("claude-fable-5-2", "claude", "Fable 5.2", "fable", "0.3.321"),
    ("claude-opus-5-5", "claude", "Opus 5.5", "opus", None),
    ("claude-sonnet-5-5", "claude", "Sonnet 5.5", "sonnet", None),
    ("claude-haiku-5-5", "claude", "Haiku 5.5", "haiku", None),
    ("gpt-6-astra", "codex", "GPT-6 Astra", None, None),
    ("gpt-6.1-sol", "codex", "GPT-6.1 Sol", None, None),
    ("gpt-6.1-terra", "codex", "GPT-6.1 Terra", None, None),
    ("gpt-6-luna", "codex", "GPT-6 Luna", None, None),
)
DEFAULT_NAME = "Default"
PROGRAMS = {"claude": "@anthropic-ai/claude-agent-sdk", "codex": "@openai/codex"}
LOCKFILE = "package-lock.json"
# where the pinned lockfiles are: under agent_operator/ beside this file on the
# Mac, and beside it on a paired server, where pairing puts this file flat in
# the operator's folder
PINS = (Path(__file__).resolve().parent / "agent_operator" / "agents", Path(__file__).resolve().parent / "agents")


def _version(text):
    """A version's numbers, (0, 3, 318) for "0.3.318", or None."""
    found = re.match(r"(\d+(?:\.\d+)*)", text) if isinstance(text, str) else None
    return tuple(int(n) for n in found.group(1).split(".")) if found else None


def pinned(agent):
    """The version of agent's program (PROGRAMS) its pinned lockfile installs,
    as _version gives it, or None when there is no lockfile or it names none."""
    package = PROGRAMS.get(agent)
    for folder in PINS:
        path = folder / agent / LOCKFILE
        if package is None or not path.is_file():
            continue
        try:
            lock = json.loads(path.read_text(encoding="utf-8"))
            return _version(lock["packages"]["node_modules/" + package]["version"])
        except (OSError, ValueError, KeyError, TypeError):
            return None
    return None


def offered(model, pins=None) -> bool:
    """Whether a MODELS entry is offered: its agent's pinned program knows it.
    pins, for a test, is {agent: version} in place of the pinned lockfiles."""
    if model[4] is None:
        return True
    have = _version(pins.get(model[1])) if pins is not None else pinned(model[1])
    return have is not None and have >= _version(model[4])


def picked(value, pins=None):
    """The MODELS entry a saved agentmodel value names, or None for Default: no
    value, one that is not in the list, or one the pin does not know (offered)."""
    found = next((m for m in MODELS if isinstance(value, str) and m[0] == value), None)
    return found if found is not None and offered(found, pins) else None


def model_choices(agents, pins=None) -> list:
    """The list Settings shows, [{value, name}], Default first ("" its value),
    then the models offered of the agents in agents (claude, codex) in MODELS order."""
    return [{"value": "", "name": DEFAULT_NAME}] + [{"value": m[0], "name": m[2]} for m in MODELS
                                                    if m[1] in agents and offered(m, pins)]


# the auto-handoff threshold (the autohandoff setting, Settings > Agents >
# Auto-handoff): the percent of a conversation's context window, as its agent
# reports it (used of size), at or above which the operator hands the
# conversation off to a new one (lanes.py). The choices are the ones Settings
# shows (HANDOFF_PERCENTS in card-logic.js, the same list), every fifth percent
# from 30 to 90 with the default among them; the value saved is a choice's
# digits, and none saved is the default
HANDOFF_DEFAULT = 67
HANDOFF_CHOICES = (30, 35, 40, 45, 50, 55, 60, 65, 67, 70, 75, 80, 85, 90)


def handoff_percent(value) -> int:
    """The threshold a value names: a HANDOFF_CHOICES percent, given as its
    digits (a saved autohandoff value) or as a whole number (the operator's
    poll answer); anything else, none included, is HANDOFF_DEFAULT."""
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,3}", value):
        value = int(value)
    if isinstance(value, int) and not isinstance(value, bool) and value in HANDOFF_CHOICES:
        return value
    return HANDOFF_DEFAULT
