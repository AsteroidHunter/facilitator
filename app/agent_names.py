"""Which agent a name belongs to, in one place for the board (server.py, when a
reply is stored) and the daily usage counts (usage_counts.py, when they are
counted), so the two cannot drift apart. The models a person may pick for the
board's agents are here too (MODELS), for the board's Settings and the operator
(app/agent_operator/lanes.py), which reads this file."""

from __future__ import annotations

import re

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
# setting, Settings > Editor), in the order the list shows them after Default:
# (the value saved, the agent, the name shown, the agent's own short id for it).
# The operator asks the agent for the model by that name or short id (or, for
# Codex, its id), as acp.model_named finds it in the agent's own list. Default,
# no value saved, is Facilitator's own choice: Opus 5.5 when the person uses
# Claude Code (both included), gpt-6-astra when they use Codex alone, each at
# xhigh (agents.py, KNOWN). Fable 5.2 needs a Claude Code that knows it: the one
# pinned now (agents/claude) does not, and a pick of it leaves the agent on
# Default, with a line in the operator's log
MODELS = (
    ("claude-fable-5-2", "claude", "Fable 5.2", "fable"),
    ("claude-opus-5-5", "claude", "Opus 5.5", "opus"),
    ("claude-sonnet-5-5", "claude", "Sonnet 5.5", "sonnet"),
    ("claude-haiku-5-5", "claude", "Haiku 5.5", "haiku"),
    ("gpt-6-astra", "codex", "GPT-6 Astra", None),
    ("gpt-6.1-sol", "codex", "GPT-6.1 Sol", None),
    ("gpt-6.1-terra", "codex", "GPT-6.1 Terra", None),
    ("gpt-6-luna", "codex", "GPT-6 Luna", None),
)
DEFAULT_NAME = "Default"


def picked(value):
    """The MODELS entry a saved agentmodel value names, or None for Default: no
    value, or one that is not in the list."""
    return next((m for m in MODELS if isinstance(value, str) and m[0] == value), None)


def model_choices(agents) -> list:
    """The list Settings shows, [{value, name}], Default first ("" its value),
    then the models of the agents in agents (claude, codex) in MODELS order."""
    return [{"value": "", "name": DEFAULT_NAME}] + [{"value": m[0], "name": m[2]} for m in MODELS if m[1] in agents]
