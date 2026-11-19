"""Which agent a name belongs to, in one place for the board (server.py, when a
reply is stored) and the daily usage counts (usage_counts.py, when they are
counted), so the two cannot drift apart. The models a person may pick for the
board's agents are here too (MODELS), with the harnesses (HARNESSES) and the
efforts each model accepts (EFFORT_LEVELS), for the board's Settings and the
operator (app/agent_operator/lanes.py), which reads this file, and so is the
rule for the auto-handoff threshold the person picks (handoff_percent) and the
one for an agent's code name (code_name: its model's class, the date code of the
day and its number that day, opus-irm-15-1)."""

from __future__ import annotations

import json
import re
import time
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
# setting, Settings > Default orchestrator > Model), in the order the list shows them after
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
# and claude-agent-acp 0.102.0 is the first adapter on (0.109.0 is pinned now)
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
    then the models offered of the agents in agents (claude, codex) in MODELS order,
    each with the harness it runs on (harness)."""
    return [{"value": "", "name": DEFAULT_NAME}] + [{"value": m[0], "name": m[2], "harness": m[1]} for m in MODELS
                                                    if m[1] in agents and offered(m, pins)]


# the harnesses a person may pick (the agentharness setting, Settings > Default
# orchestrator > Harness): the agent the board's projects run on, in the order
# the list shows them after Default, which is agents.CHOICE's. Default, no value
# saved, is the first the person said yes to at setup (Claude Code when both).
# One is board-wide, as the model is: there is no harness of a project's own. A
# pick the person said no to at setup is Default, and a model of the other
# harness (picked) is Default when a harness is picked (setting_parts, and the
# operator's Lanes.wanted); with no harness saved a model's own harness is the
# one that runs, as it was before the setting existed
HARNESSES = (("claude", "Claude Code"), ("codex", "Codex"))
# the model each harness runs on when none is picked (agents.py, KNOWN)
DEFAULT_MODELS = {"claude": "claude-opus-5-5", "codex": "gpt-6-astra"}


def harness_choices(agents) -> list:
    """The list Settings shows for the harness, [{value, name}], Default first
    ("" its value), then the harnesses in agents (claude, codex) in HARNESSES order."""
    return [{"value": "", "name": DEFAULT_NAME}] + [{"value": v, "name": n} for v, n in HARNESSES if v in agents]


# the efforts a person may pick (the agenteffort setting, Settings > Default
# orchestrator > Effort), from the least thinking to the most, and the levels each
# model accepts (EFFORT_LEVELS), which is what the Effort list shows after Default.
# Default, no value saved, is Facilitator's own choice, xhigh (EFFORT_DEFAULT; agents.py,
# KNOWN, says the same). The levels are said here and nowhere else, from the harnesses'
# own documentation:
#   Claude Code, https://code.claude.com/docs/en/model-config ("Adjust effort level"):
#     Fable models, Opus 5.5, Sonnet 5.5 and Haiku 5.5 take low, medium, high, xhigh and max.
#   Codex, https://learn.chatgpt.com/docs/models (developers.openai.com/codex/models goes
#     there): the levels are Light (low in the CLI), Medium, High, Extra High and Max, and
#     Ultra, which is not a level of one agent but running subagents; "GPT-6 Luna supports
#     reasoning efforts up to Max, but not Ultra". The page names Max for no other of these
#     models, and says the CLI shows each model's Max or Ultra under "More reasoning", so
#     Max is left out for the others and Ultra for every model (the config reference,
#     https://learn.chatgpt.com/docs/config-file/config-reference, says "Available levels
#     depend on the model and client"). The page lists no model's lower levels apart, so
#     low to xhigh are those it gives the Codex models together
# An agent that does not offer a level the session is set to keeps its own default and says
# so in the operator's log (lanes.py), so this table is never what refuses a start
EFFORT_DEFAULT = "xhigh"
EFFORTS = (("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra high"), ("max", "Max"))
_UP_TO_XHIGH = ("low", "medium", "high", "xhigh")
_UP_TO_MAX = _UP_TO_XHIGH + ("max",)
EFFORT_LEVELS = {
    "claude-fable-5-2": _UP_TO_MAX,
    "claude-opus-5-5": _UP_TO_MAX,
    "claude-sonnet-5-5": _UP_TO_MAX,
    "claude-haiku-5-5": _UP_TO_MAX,
    "gpt-6-astra": _UP_TO_XHIGH,
    "gpt-6.1-sol": _UP_TO_XHIGH,
    "gpt-6.1-terra": _UP_TO_XHIGH,
    "gpt-6-luna": _UP_TO_MAX,
}


def effort_levels(agent, model=None) -> tuple:
    """The levels of EFFORTS the model accepts, from the least to the most: model is
    a MODELS value, or None or empty for the harness's own default model
    (DEFAULT_MODELS). Empty for a model or harness this file does not know."""
    return EFFORT_LEVELS.get(model or DEFAULT_MODELS.get(agent), ())


def effort_choices(agent, model=None) -> list:
    """The list Settings shows for the effort, [{value, name}], Default first
    ("" its value), then effort_levels of the model in EFFORTS order."""
    levels = effort_levels(agent, model)
    return [{"value": "", "name": DEFAULT_NAME}] + [{"value": v, "name": n} for v, n in EFFORTS if v in levels]


def effort_picked(value, agent, model=None):
    """The effort a saved agenteffort value asks for, or None for Default: no value,
    one that is not a level, or one the model does not accept (effort_levels)."""
    return value if isinstance(value, str) and value in effort_levels(agent, model) else None


def choices(agents, pins=None) -> dict:
    """What GET /agent-models answers, for the agents in agents (claude, codex):
    harnesses and models, Default first in each (harness_choices, model_choices),
    first, the harness Default is, and efforts, the Effort list for each harness's
    default model, by the harness's name, and for each model offered, by its value
    (effort_choices)."""
    models = model_choices(agents, pins)
    efforts = {v: effort_choices(v) for v, _ in HARNESSES if v in agents}
    efforts.update({m["value"]: effort_choices(m["harness"], m["value"]) for m in models[1:]})
    return {"harnesses": harness_choices(agents), "first": next((v for v, _ in HARNESSES if v in agents), ""),
            "models": models, "efforts": efforts}


# the three picks as one text, the agent model setting the operator keeps and a session
# is recorded as set up by (lanes.py: setting, follows): the model's value alone while
# no harness and no effort is picked, so a setting kept before the other two existed, and
# the record of a session set up by it, are the same text as before, and
# "model|harness|effort" (each of them empty for Default) otherwise
SETTING_JOIN = "|"


def _known(model, harness, effort) -> tuple:
    """(model, harness, effort), each "" when it is not one of picked, HARNESSES or EFFORTS."""
    return (model if picked(model) is not None else "",
            harness if any(harness == v for v, _ in HARNESSES) else "",
            effort if any(effort == v for v, _ in EFFORTS) else "")


def setting_text(model, harness="", effort="") -> str:
    """The text of the three picks, each Default ("") when it is not one of its kind
    (a model the pin does not know included)."""
    model, harness, effort = _known(model, harness, effort)
    return SETTING_JOIN.join((model, harness, effort)) if harness or effort else model


def setting_parts(text) -> tuple:
    """(model, harness, effort) of a text setting_text made, each "" for Default; a
    text that is none (None, a value that is not a string) is all Default, and a part
    that is not one of its kind is Default as setting_text takes it."""
    if not isinstance(text, str):
        return "", "", ""
    model, harness, effort = (text.split(SETTING_JOIN, 2) + ["", ""])[:3]
    return _known(model, harness, effort)


# the auto-handoff threshold (the autohandoff setting, Settings > Default orchestrator >
# Auto-handoff): the percent of a conversation's context window, as its agent
# reports it (used of size), at or above which the operator hands the
# conversation off to a new one (lanes.py). Settings takes a whole number from
# HANDOFF_LOWEST to HANDOFF_HIGHEST (handoffField in card-logic.js, the same
# range); the value saved is its digits, and none saved is the default
HANDOFF_DEFAULT = 67
HANDOFF_LOWEST = 10
HANDOFF_HIGHEST = 80


def handoff_percent(value) -> int:
    """The threshold a value names: a whole percent from HANDOFF_LOWEST to
    HANDOFF_HIGHEST, given as its digits (a saved autohandoff value) or as a
    whole number (the operator's poll answer); anything else, none included,
    is HANDOFF_DEFAULT."""
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,3}", value):
        value = int(value)
    if isinstance(value, int) and not isinstance(value, bool) and HANDOFF_LOWEST <= value <= HANDOFF_HIGHEST:
        return value
    return HANDOFF_DEFAULT


# -- code names
#
# An orchestrator the operator starts is named {model}-{month code}-{day}-{number},
# opus-irm-15-1, for as long as its conversation lasts (lanes.py makes and keeps
# the name; the board shows it on the cards the agent answers). The model is the
# class agent_class gives (opus, sonnet, haiku, fable, astra, sol, terra, luna,
# codex). The month code is the number of months since year 0 written in base 36:
# November 2026 is month 2026 * 12 + 10 = 24,322, which is 18 * 36^2 + 27 * 36 +
# 22, so "irm". The day is two digits, so Nov 5 is "irm-05" and names sorted as
# text come out in date order; the month code and the day together are the date
# code, "irm-15". The number counts from 1 every conversation of that model on
# that project on that day, whatever its form: the first orchestrator of a model
# on Nov 15 is opus-irm-15-1 and the second opus-irm-15-2. A subagent is its
# orchestrator's name, a slash, then its own model, the date code of the day it
# starts and its number among the workers that orchestrator started, counting from
# 1: opus-irm-15-1/sonnet-irm-15-3 (the operator does not make subagent names; the
# orchestrator gives them). Names use lower-case letters, digits and hyphens, and
# the slash only between an orchestrator and its subagents; in a file or folder
# name each slash is written as an underscore: opus-irm-15-1_sonnet-irm-15-3.
#
# The form names had before is still read, and accepted wherever a name is read:
# {model}-{month code}{day}, opus-irm15, for the first orchestrator of a model on a
# day and {model}-{month code}{day}.{number}, opus-irm15.2, for a later one, with
# a subagent's {model}-{month code}{day}.{number} after the slash, as in
# opus-irm15/sonnet-irm15.2. A name already given stays as it is; only a new name
# takes the new form.
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
_MODEL = re.compile(r"[a-z][a-z0-9]*")
_MONTH = r"[0-9a-z]{3,}"                             # the months since year 0 in base 36
_DAY = r"(?:0[1-9]|[12][0-9]|3[01])"                 # the day from 01 to 31
_NUMBER = r"[1-9][0-9]*"
# an orchestrator or a subagent, the form a name has now: the model, the month code, the day and the number
_NAME = re.compile(r"([a-z][a-z0-9]*)-(%s)-(%s)-(%s)" % (_MONTH, _DAY, _NUMBER))
# the form before: an orchestrator is the model and the date code (the month code, then the day), and for a later
# one of its day a dot and its count; a subagent is the model, the date code, a dot and its number
_OLD_ORCHESTRATOR = re.compile(r"([a-z][a-z0-9]*)-([0-9a-z]{3})(%s)(?:\.([0-9]+))?" % _DAY)
_OLD_SUBAGENT = re.compile(r"[a-z][a-z0-9]*-[0-9a-z]{3}%s\.[0-9]+" % _DAY)


def base36(number) -> str:
    """A whole number from 0 as lower-case base 36, with no leading zeros ("0" for 0)."""
    if not isinstance(number, int) or isinstance(number, bool) or number < 0:
        raise ValueError("base36 takes a whole number from 0")
    digits = ""
    while True:
        number, left = divmod(number, 36)
        digits = DIGITS[left] + digits
        if number == 0:
            return digits


def _ymd(at):
    """(year, month, day) of at: epoch seconds (the local date), a struct_time or a date."""
    if isinstance(at, (int, float)) and not isinstance(at, bool):
        at = time.localtime(at)
    if hasattr(at, "tm_year"):
        return at.tm_year, at.tm_mon, at.tm_mday
    return at.year, at.month, at.day


def _month_day(at):
    """(the month code, the day as two digits) of at, read once, so a clock that
    passes midnight between the two cannot split them."""
    year, month, day = _ymd(at)
    return base36(year * 12 + month - 1), "%02d" % day


def month_code(at) -> str:
    """The month code of the day at (epoch seconds read as local time, a
    time.struct_time, or a datetime.date): the months since year 0 in base 36,
    "irm" for November 2026."""
    return _month_day(at)[0]


def date_code(at) -> str:
    """The date code of the day at (see month_code): the month code, a hyphen,
    then the day as two digits, so "irm-15" for Nov 15, 2026. The day keeps its
    leading zero, so names sorted as text come out in date order."""
    return "%s-%s" % _month_day(at)


def _model_part(model) -> str:
    plain = re.sub(r"[^a-z0-9]+", "", str(model or "").lower()).lstrip("0123456789")
    return plain if _MODEL.fullmatch(plain) else "agent"


def _parts(name):
    """(model, month code, day, number) of an orchestrator's code name, in the
    form it has now or the one before (an old name with no count is number 1),
    or None for a name that is not an orchestrator's code name."""
    if not isinstance(name, str):
        return None
    found = _NAME.fullmatch(name)
    if found:
        return found.group(1), found.group(2), found.group(3), int(found.group(4))
    found = _OLD_ORCHESTRATOR.fullmatch(name)
    if found:
        return found.group(1), found.group(2), found.group(3), int(found.group(4) or 1)
    return None


def joined(model, code, number) -> str:
    """The name of the number-th orchestrator (or worker) of the model class
    model on the day whose date code is code (see date_code), number from 1:
    {model}-{date code}-{number}, opus-irm-15-2. This is the one place the form
    is said (is_code_name reads it too). It stays in lower-case letters, digits
    and hyphens, with no slash, which marks a subagent."""
    return "%s-%s-%d" % (model, code, number)


def _free(model, month, day, taken):
    """The name of the model's first conversation of that day, by number from 1,
    that the names in taken do not have: an old name of the same model and day
    has its number too (opus-irm15 is 1, opus-irm15.2 is 2), so no number of a
    day is ever given twice."""
    used = set()
    for each in taken or ():
        parts = _parts(each)
        if parts is not None and parts[:3] == (model, month, day):
            used.add(parts[3])
    number = 1
    while number in used:
        number += 1
    return joined(model, "%s-%s" % (month, day), number)


def code_name(model, at, taken=()) -> str:
    """The code name of a new conversation of the model class model (opus,
    sonnet, astra, ...) started at at (see date_code): {model}-{date code}-
    {number}, the number being the first from 1 that the names in taken, the
    names the project has had, do not have for that model and day. A model
    with no usable letters or digits is named agent."""
    return _free(_model_part(model), *_month_day(at), taken)


def is_code_name(name) -> bool:
    """Whether name is a code name as code_name makes one, or as it made one
    before: an orchestrator's (opus-irm-15-1, or the old opus-irm15 and
    opus-irm15.2), or a subagent's path, opus-irm-15-1/sonnet-irm-15-2 (with
    the old form of either part, opus-irm15/sonnet-irm15.2). The form a name
    had before that (facilitator-opus-20261106_221351Z) and any other name are
    not."""
    if not isinstance(name, str):
        return False
    first, *rest = name.split("/")
    return _parts(first) is not None and all(_NAME.fullmatch(each) or _OLD_SUBAGENT.fullmatch(each) for each in rest)


def date_of(name):
    """The date code in an orchestrator's code name, in the form date_code
    makes it (irm-15 of opus-irm-15-2, and of the old opus-irm15.2), or None."""
    parts = _parts(name)
    return "%s-%s" % parts[1:3] if parts else None


def model_of(name):
    """The model class in an orchestrator's code name (opus of opus-irm-15-1), or None."""
    parts = _parts(name)
    return parts[0] if parts else None


def number_of(name):
    """The number in an orchestrator's code name (2 of opus-irm-15-2 and of the
    old opus-irm15.2, 1 of the old opus-irm15), or None."""
    parts = _parts(name)
    return parts[3] if parts else None


def renamed(name, model, taken=()):
    """The code name name with its model part changed to model and its date
    kept (opus-irm-15-1 is fable-irm-15-1 when that is free): the number is the
    new model's own, the first free one of that model on that day, with taken
    as in code_name. A name in the form before gets the form now. name itself
    when it already names that model. None when name is not an orchestrator's
    code name."""
    parts, now = _parts(name), _model_part(model)
    if parts is None:
        return None
    if parts[0] == now:
        return name
    return _free(now, parts[1], parts[2], taken)
