"""The agent programs the operator may start, and what each one needs.

The table below is the whole list. Nothing the board sends can add to it: a
request names an agent, and the operator looks the name up here. The code that
starts an agent takes the table as a parameter (KNOWN is only the default),
so a test can pass its own.

An entry says:

  label      what to call the agent in a message
  node       the oldest Node major version its program runs on; leave it out
             for a program that is started directly
  program    the file to start, absolute or relative to this folder
  args       arguments after the program (optional)
  env        variables the program is started with, besides the few every
             program gets (see acp.clean_environment)
  install    the line that installs it, said when the program is missing

A refusal (AgentUnavailable) is a plain sentence that names what is missing.

Runs on python3 3.7 and newer, standard library only."""

import os
import re
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent

KNOWN = {
    "claude": {
        "label": "Claude Code",
        "node": 22,
        "program": "agents/claude/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
        "env": {"CLAUDE_AGENT_ACP_PROTOCOL": "v1"},
        "install": "npm ci --prefix app/agent_operator/agents/claude",
    },
}


class AgentUnavailable(Exception):
    """The agent cannot be started here; the message says why, in plain words."""


def find_node(environ=None):
    """The path of the node to use: FACILITATOR_NODE when it is set, else the
    first node on PATH. None when there is none."""
    env = os.environ if environ is None else environ
    named = (env.get("FACILITATOR_NODE") or "").strip()
    if named:
        return named if os.access(named, os.X_OK) else None
    return shutil.which("node", path=env.get("PATH") or os.defpath)


def node_major(node):
    """The major version of this node, or None when it does not say."""
    try:
        done = subprocess.run([node, "--version"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.match(r"v(\d+)\.", done.stdout.decode("utf-8", "replace").strip())
    return int(found.group(1)) if found else None


def launch(name, table=None, environ=None, base=None):
    """What it takes to start the agent called name: (argv, extra environment).
    Raises AgentUnavailable, with the reason in plain words, when the name is
    not in the table, Node is missing or too old, or the program is not
    installed."""
    known = KNOWN if table is None else table
    entry = known.get(name) if isinstance(name, str) else None
    if not isinstance(entry, dict):
        raise AgentUnavailable("this operator does not know an agent called %r" % (name,))
    label = entry.get("label") or name
    install = entry.get("install")
    how = " Install it with: %s" % install if install else ""
    program = Path(entry["program"])
    if not program.is_absolute():
        program = Path(base or HERE) / program
    argv = []
    if entry.get("node"):
        node = find_node(environ)
        if node is None:
            raise AgentUnavailable("%s needs Node %s or newer, and there is no node on this machine "
                                   "(set FACILITATOR_NODE to its path if it is somewhere else)."
                                   % (label, entry["node"]))
        major = node_major(node)
        if major is None:
            raise AgentUnavailable("%s needs Node %s or newer, and the node at %s did not say its version."
                                   % (label, entry["node"], node))
        if major < entry["node"]:
            raise AgentUnavailable("%s needs Node %s or newer, and this machine has Node %s."
                                   % (label, entry["node"], major))
        argv.append(node)
    if not program.exists():
        raise AgentUnavailable("%s is not installed here: %s is missing.%s" % (label, program, how))
    argv.append(str(program))
    argv.extend(entry.get("args") or [])
    return argv, dict(entry.get("env") or {})
