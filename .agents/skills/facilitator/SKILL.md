---
name: facilitator
description: Name the Facilitator board, its lane and its key file for an agent Facilitator's operator started; say how a project's agent starts when asked to onboard, join the board or listen to its cards from Claude Code or Codex; or answer how to install, set up or use Facilitator.
---

# Facilitator

Facilitator's operator starts each project's agent by itself and listens to the board for it. When a card or a reminder waits on a project, the operator starts that project's agent in the project's folder, on this Mac or on the paired server the project lives on, and hands it the card as a message. No agent joins the board or listens to it any other way: the board takes a listen only from the operator.

**Asked to onboard, join the board or listen to its cards.** When this conversation was not started by the operator (its first message did not open with what it is, above a card), do not join, listen or poll, and do not start a listener of any kind. Answer that the project's agent starts by itself: writing a message on one of the project's cards on the board starts it.

**An agent the operator started.** Run `"$HOME/.agents/skills/facilitator/scripts/onboard" inspect` from the folder this session started in (set the tool's working directory to it if it has since changed); `--board NAME` picks a lane by ID or project name and `--path DIR` by project folder. Its JSON result:

- `ready`: names the lane (`project`), the board's `port` on the Mac, the absolute path of the runbook (`runbook`) and, when the profile holds one, the person's first name (`name`). With them come `curl`, which is `-K` and the board's key file, its path quoted for the shell, and goes in front of every curl the runbook gives (the runbook writes it `-K "$KEY"`), and `base`, the board's address. When it names no `curl` file, use the runbook's curl lines without `-K "$KEY"`. That file holds the board's key: never print it, copy it or put it, or the key, in a reply. Read the runbook's section "Agents the operator starts" for the rules and for the calls you make yourself.
- `down`: the local connection was refused at the reported port. Report it, with the `start` words when given; do not start or replace the server.
- `permission_denied`: the operating system or a sandbox blocked access to the board. Retry the same read-only `inspect` command through the host's approved permission mechanism (in Claude Code, Bash's `dangerouslyDisableSandbox: true` retry when the host permits it; in Codex, command network access or `sandbox_permissions="require_escalated"` with a justification that it reads the board), and keep using that permitted context for the runbook's board calls. If permission is denied or unavailable, report blocked access. Do not change persistent host settings or disable the sandbox globally.
- `connection_error`: a timeout or another failure left the board's state unknown. Report the connection failure, not a stopped board.
- `different_board`, `different_server` or `key_refused`: report the board condition. Do not start or replace the server.
- `ambiguous`, `project_unknown` or `path_missing`: run it again with `--board` naming your lane.
- `operator_only`: this conversation was not started by the operator; see above.

**On one of the person's servers.** When `inspect` answers `"remote": true`, this conversation runs on one of the person's own servers and the board is on the person's Mac, reached through its agent door over Tailscale. `inspect` names the key file the server's operator keeps for your lane, `~/.facilitator/operator/lanes/LANE.curl`, and calls nothing. The runbook's curl lines still apply with two changes: the file after `-K` is the one named in the `curl` field, on the `/unread` line too, and write the `base` field, `http://board`, where the runbook has `http://127.0.0.1:$PORT`. That file holds your lane's own key and the board's address: never print it, copy it or put it, the key or the address in a reply. Only your lane's own routes answer. The `facilitator` command is not on the server: for the magic box, run `python3 "$HOME/.facilitator/skill/.agents/skills/facilitator/scripts/magic.py"` in place of `facilitator magic`, with the same words after it (`... magic.py CARD KIND ...`, `--help` for them). When a call fails because the board cannot be reached, try it again a minute later; the card waits.

To show the person a picture, a mock, a page or a website beside a card, unasked only when it truly helps them understand something (never a report or long text unless they ask for it), run `facilitator magic CARD KIND ...` (`facilitator magic --help`), or on a server the `magic.py` named above with the same words; the runbook's "The magic box" section has the kinds and the rules.

When someone asks how to install, set up or use Facilitator, read `docs/README.md` in the Facilitator folder (this skill's folder is a link into it: resolve this file's real path and go up three folders), open the page it names, answer from that page and name it. Do not answer from memory.
