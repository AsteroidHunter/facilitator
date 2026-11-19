#!/usr/bin/env bash
# What the Facilitator app's "Set up your phone" runs in its setup box (the round phone button on the
# board's bar, and the Phone app row in Settings, General): the two commands a person types in
# Terminal, `facilitator bridge setup` and then `facilitator bridge on`, which prints the QR code for
# the phone. They are run unchanged, through this folder's own command, so the box shows what Terminal
# shows. A phone that is already set up, one with an app password, goes straight to the second
# command and is not asked the questions again, which is how a second phone gets its code.
#
# The app runs this in its window with FACILITATOR_INSTALL_FROM_APP=1 (internal, not in any help), the
# switch install.sh has: the steps then leave out the banner the window's own logo stands for.
#
# Exit status: 0 when the code was shown; 3 when no phone was set up (the person said no to the
# phone client), so there is nothing to scan; any other number is a command's own stop, which the
# window answers with Try again.
set -uo pipefail
CLONE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$CLONE/app"
PY="$CLONE/data/.venv/bin/python3"

if [ ! -x "$PY" ]; then
  printf '\n⚠ Facilitator could not set up your phone.\n  Its Python is missing from %s. Open Facilitator again, then try again.\n' "$CLONE/data/.venv" >&2
  exit 1
fi

# whether the phone has its app password: the check `facilitator run` and `stop` make before they look
# after the phone link (bridge_set_up in app/facilitator)
phone_set_up() {
  "$PY" -c 'import sys; sys.path.insert(0, sys.argv[1]); import bridge_auth; sys.exit(0 if bridge_auth.configured() else 1)' "$REPO" 2>/dev/null
}

facilitator() { "$PY" "$REPO/facilitator" "$@"; }

if ! phone_set_up; then
  # the questions are shown as the box's one step: no intro about Facilitator, no step number (installer-lib.sh bridge_setup)
  FACILITATOR_PHONE_SETUP=1 facilitator bridge setup || exit $?
  if ! phone_set_up; then
    if [ -t 1 ]; then DIM=$'\033[2m' RESET=$'\033[0m'; else DIM='' RESET=''; fi
    printf '\n%s⊘%s No phone was set up, so there is no code to scan.\n' "$DIM" "$RESET"
    exit 3
  fi
fi
# the code is drawn on a clear box, from its top row, so that the whole of it is in view (the box shows
# about two dozen rows, and the code with its line under it is nearly that many)
if [ -t 1 ]; then printf '\033[2J\033[H'; fi
facilitator bridge on
