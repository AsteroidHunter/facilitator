#!/usr/bin/env bash
# Install this checkout and expose the facilitator command.
set -euo pipefail
# the checkout this script is in; the program is in app/ inside it, and what
# the board writes goes into data/ beside that
CLONE="$(cd "$(dirname "$0")" && pwd)"
REPO="$CLONE/app"

# uv's own installer, locked to one release and run only when what comes back
# has exactly this fingerprint; keep both in step with UV_PIN and
# UV_INSTALL_SHA256 in app/facilitator.
UV_PIN='0.13.8'
UV_INSTALL_URL="https://astral.sh/uv/$UV_PIN/install.sh"
UV_INSTALL_SHA256='4d8fa56e00f16b66feecacbd943773c61d61ab768b13856de350d86fd8740e2f'
MIN_PYTHON='3.9'      # runs the setup and the command; keep in step with MIN_PYTHON in app/facilitator
MANAGED_PYTHON='3.14.10' # the Python data/.venv is built on, and the oldest 3.14 it may stay on; keep in step with APP_PYTHON in app/facilitator
UV_MIN='0.13.6'       # the first uv that installs Python 3.14.10; keep in step with UV_MIN in app/facilitator
HELD_LINES=10         # how many of a failed step's own last lines are shown; keep in step with app/facilitator

DEV_FLAG=''
if [ "$#" -eq 1 ] && { [ "$1" = "--help" ] || [ "$1" = "-h" ]; }; then
  printf 'usage: ./install.sh [--dev]\n\n'
  printf 'Installs Facilitator on this Mac.\n\n'
  printf '  --dev   also install what the test suite needs (downloads the Node the app is pinned to)\n'
  exit 0
elif [ "$#" -eq 1 ] && [ "$1" = "--dev" ]; then
  DEV_FLAG=1
elif [ "$#" -gt 0 ]; then
  printf '\n⚠ Unknown option or argument: %s.\n  usage: ./install.sh [--dev]\n' "$*" >&2
  exit 2
fi

# The colours, banner, section titles, questions and the "Mobile app" step are
# shared with `facilitator bridge setup`, so they live in one file.
. "$REPO/installer-lib.sh"

# The Facilitator app runs this script in its own window with
# FACILITATOR_INSTALL_FROM_APP=1 (internal, not in --help). The app carries the
# board's Python, so there is no banner, no uv and no Python to fetch, and the
# last lines are the app's. Exit status 3 means no to both plan questions, which
# the window answers with its Check again button. Exit status 4 means every other
# step is done and a yes whose agent is not signed in is left: the window signs the
# person in itself, in a second box beside this one, and then starts the board. A
# person who already has a board, in an older cloned Facilitator, gets the steps
# that move that board into the app in place of the setup's own steps (move_steps
# below).
APP_MODE=0
[ "${FACILITATOR_INSTALL_FROM_APP:-}" = 1 ] && APP_MODE=1
if [ "$APP_MODE" -eq 1 ]; then banner() { :; }; fi

# stop <headline> [next step ...]: the problem, then each next step indented.
stop() {
  local headline="$1" line
  shift
  if [ "$FRESH" -eq 0 ]; then printf '\n' >&2; fi
  printf '⚠ %s\n' "$headline" >&2
  for line in "$@"; do
    printf '  %s\n' "$line" >&2
  done
  exit 1
}

# stop_plain <headline> [line ...]: like stop, but each line is flush left and
# an empty one is a blank line, which splits the lines into groups. It exits
# with STOP_STATUS (1 unless the caller set another).
stop_plain() {
  local headline="$1" line
  shift
  if [ "$FRESH" -eq 0 ]; then printf '\n' >&2; fi
  printf '⚠ %s\n' "$headline" >&2
  for line in "$@"; do
    printf '%s\n' "$line" >&2
  done
  exit "${STOP_STATUS:-1}"
}

# code_block <line>: a step's raw line as the app's box shows it, in a code block: on
# the paper colour with a space at each end when standard error is a terminal, else plain.
code_block() {
  if [ -t 2 ]; then printf '\033[48;2;245;244;241m %s \033[0m' "$1"; else printf '%s' "$1"; fi
}

# The plan pages shown to a person who has neither a Claude plan nor a ChatGPT plan, in
# Terminal as whole addresses and in the app as links;
# keep in step with LINKS in desktop/electron/ts/pure/setup.ts, the only addresses
# the app's box opens.
CLAUDE_PLANS_URL='https://claude.com/pricing'
CHATGPT_PLANS_URL='https://chatgpt.com/pricing'

# Whether setup asks the third question, about Gemini. It stays 0 until Gemini is turned on,
# together with "gemini" in agents.CHOICE (app/agent_operator/agents.py): a test fails if the
# two disagree.
OFFER_GEMINI=0

# web_link <address>: the address shown without its https://, so each fits one line of the
# app's box, as a link (OSC 8) to the whole address, which the box opens in the default
# browser when it is clicked, when standard error is a terminal; else plain.
web_link() {
  if [ -t 2 ]; then printf '\033]8;;%s\007%s\033]8;;\007' "$1" "${1#https://}"; else printf '%s' "${1#https://}"; fi
}

# held <who> <output>: the output a failed step held back, cut to its last
# HELD_LINES lines with colour codes, progress redraws and blank lines taken
# out, put in HELD as lines for stop to show under the headline: one naming
# whose they are, then each one indented. HELD is empty when it printed nothing.
held() {
  local line
  HELD=()
  while IFS= read -r line; do
    HELD+=("  $line")
  done < <(printf '%s\n' "$2" \
    | LC_ALL=C sed -e $'s/\x1b\\[[0-9;?]*[A-Za-z]//g' -e $'s/\r$//' -e $'s/.*\r//' -e '/^[[:space:]]*$/d' \
    | tail -n "$HELD_LINES")
  if [ "${#HELD[@]}" -gt 0 ]; then
    HELD=("Last lines from $1:" "${HELD[@]}")
  fi
}

# python3 on PATH that is new enough to run the setup, which the Python Apple
# ships is. The board itself and its app password run on the Python
# $MANAGED_PYTHON in .venv, which uv provides. The stub macOS keeps in
# /usr/bin opens a dialog asking to install developer tools when it is run
# without them, so it is not run in that case.
usable_python3() {
  local found
  found="$(command -v python3)" || return 1
  if [ "$found" = /usr/bin/python3 ] && [ "$(uname -s)" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; then
    return 1
  fi
  "$found" -c "import sys; sys.exit(0 if sys.version_info >= (${MIN_PYTHON/./, }) else 1)" >/dev/null 2>&1
}

# find_uv: the uv on PATH, then the two places uv's own installer puts it.
# When there are several, the first new enough to install Python
# $MANAGED_PYTHON, so the one installed here wins over a too old one on PATH
# (Homebrew's, which cannot update itself); with none new enough, the first.
find_uv() {
  local candidate found=()
  candidate="$(command -v uv 2>/dev/null)" && found+=("$candidate")
  for candidate in "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv"; do
    if [ -x "$candidate" ] && [ "$candidate" != "${found[0]:-}" ]; then
      found+=("$candidate")
    fi
  done
  [ "${#found[@]}" -gt 0 ] || return 1
  if [ "${#found[@]}" -gt 1 ]; then
    for candidate in "${found[@]}"; do
      if uv_new_enough "$candidate"; then
        printf '%s\n' "$candidate"
        return 0
      fi
    done
  fi
  printf '%s\n' "${found[0]}"
}

# sha256_of <file>: the file's SHA-256 as lowercase hex, from shasum (macOS)
# or sha256sum; fails when neither is here.
sha256_of() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    return 1
  fi
}

# Install uv with uv's own installer from astral.sh, the only way this setup
# installs it, for exactly UV_PIN and told not to touch any shell profile.
# That installer runs only when the file that came back has UV_INSTALL_SHA256.
# It checks what it downloads against the fingerprints it carries only when a
# sha256sum command exists, and macOS has shasum instead, so one is put first
# on PATH for it. Under Rosetta it asks the Mac, not uname, and installs the
# uv built for Apple silicon. $1, when given, names a uv already here that is
# too old, which is left as it is.
install_uv() {
  local dir file got out status=0
  command -v curl >/dev/null 2>&1 || stop 'curl is needed to fetch the uv installer.' 'Install uv yourself, then run ./install.sh again.'
  if ! command -v shasum >/dev/null 2>&1 && ! command -v sha256sum >/dev/null 2>&1; then
    stop 'Cannot check what the uv installer downloads: neither sha256sum nor shasum is here.' 'Nothing was run. Install uv yourself, then run ./install.sh again.'
  fi
  if [ -n "${1:-}" ]; then
    say "$1 is too old to install Python $MANAGED_PYTHON."
    say "Installing uv $UV_PIN with the astral.sh installer into your home."
  else
    say 'uv is not installed. Installing it with the astral.sh installer'
    say 'into your home.'
  fi
  dir="$(mktemp -d 2>/dev/null)" || stop 'Could not make a folder for the uv installer.' 'Install uv yourself, then run ./install.sh again.'
  file="$dir/install.sh"
  # curl's own error is held back and shown only if it fails
  if ! out="$(curl --proto '=https' --tlsv1.2 -LsSf "$UV_INSTALL_URL" -o "$file" 2>&1)" || [ ! -s "$file" ]; then
    rm -rf "$dir"
    held curl "$out"
    stop 'Could not download the uv installer.' ${HELD[@]+"${HELD[@]}"} 'Check the internet connection, then run ./install.sh again.'
  fi
  got="$(sha256_of "$file")" || got=''
  if [ "$got" != "$UV_INSTALL_SHA256" ]; then
    rm -rf "$dir"
    stop 'The uv installer from astral.sh is not the one this checkout expects.' 'Nothing was run. Install uv yourself, then run ./install.sh again.'
  fi
  mkdir "$dir/bin"
  if ! command -v sha256sum >/dev/null 2>&1; then
    printf '#!/bin/sh\nexec %q -a 256 "$@"\n' "$(command -v shasum)" > "$dir/bin/sha256sum"
    chmod +x "$dir/bin/sha256sum"
  fi
  # its own progress lines are held back and shown only if it fails
  out="$(PATH="$dir/bin:$PATH" UV_NO_MODIFY_PATH=1 sh "$file" 2>&1)" || status=$?
  rm -rf "$dir"
  if [ "$status" -ne 0 ]; then
    held 'the uv installer' "$out"
    stop 'The uv installer did not finish.' ${HELD[@]+"${HELD[@]}"} 'Install uv yourself, then run ./install.sh again.'
  fi
}

# uv_new_enough <uv>: whether that uv is UV_MIN or newer, which it has to be to
# install Python $MANAGED_PYTHON. UV_VERSION ends up naming what it said.
uv_new_enough() {
  local have want i
  read -r _ UV_VERSION _ <<< "$("$1" --version 2>/dev/null)" || UV_VERSION=''
  IFS=. read -r -a have <<< "$UV_VERSION"
  IFS=. read -r -a want <<< "$UV_MIN"
  for i in 0 1 2; do
    have[i]="${have[i]:-}"
    have[i]="${have[i]%%[!0-9]*}"
    [ -n "${have[i]}" ] || return 1
    if (( 10#${have[i]} > 10#${want[i]} )); then return 0; fi
    if (( 10#${have[i]} < 10#${want[i]} )); then return 1; fi
  done
  return 0
}

# No python3 that is new enough: get uv, then a Python of uv's own. PY ends up
# naming it. Nothing goes into the user's Python.
bootstrap_python() {
  local uv out found=1
  say "No Python this setup can use was found (it needs $MIN_PYTHON or newer)."
  say 'uv will provide one for the private environment.'
  if ! uv="$(find_uv)"; then
    found=0
    install_uv
    uv="$(find_uv)" || stop 'uv is installed but still not found.' 'Open a new shell so it is on PATH, then run ./install.sh again.'
  elif ! uv_new_enough "$uv"; then
    # a uv too old to install the Python, such as Homebrew's, which cannot
    # update itself: uv's own installer puts the pinned one in the home folder
    local old="uv $UV_VERSION"
    [ -n "$UV_VERSION" ] || old="The uv at $uv, whose version could not be read,"
    found=0
    install_uv "$old"
    uv="$(find_uv)" || stop 'uv is installed but still not found.' 'Open a new shell so it is on PATH, then run ./install.sh again.'
  fi
  if ! uv_new_enough "$uv"; then
    local which="uv $UV_VERSION"
    [ -n "$UV_VERSION" ] || which="The uv at $uv, whose version could not be read,"
    stop "$which is too old to install Python $MANAGED_PYTHON: upgrade it to $UV_MIN or newer (uv self update), then run ./install.sh again."
  fi
  if [ "$found" -eq 0 ]; then
    ok 'uv installed.'
    export FACILITATOR_UV_REPORTED=1
  fi
  # uv's own progress lines are held back and shown only if it fails
  if ! out="$("$uv" python install --no-bin "$MANAGED_PYTHON" 2>&1)"; then
    held uv "$out"
    stop 'uv could not install Python.' ${HELD[@]+"${HELD[@]}"} 'See the output above, then run ./install.sh again.'
  fi
  PY="$("$uv" python find --managed-python "$MANAGED_PYTHON" 2>/dev/null)" || PY=''
  [ -n "$PY" ] && [ -x "$PY" ] || stop 'uv installed Python but it was not found.' 'Run ./install.sh again.'
}

# Fails, and says so, before anything is changed, when the command or a skill
# location is already taken by something else.
preflight() {
  local out
  if ! out="$("$PY" "$REPO/shell_integration.py" preflight 2>&1)"; then
    printf '\n%s\n' "$out" >&2
    exit 1
  fi
}

# In the app: the steps that move a board set up earlier, in the older cloned
# folder $1, into the app, in place of the setup's own steps. Step 1 is the
# board found; the move's own command shows steps 2 to 4 as each one runs
# (app_move.py: stopping the old board, copying its data/ with every file
# checked, pointing the command and skill links at the app) and ends on the
# moved line. The move writes the setup's marker, and the run ends with the
# board starting, as the setup's does. A step that cannot finish stops the run
# with its reason, status 1, which the window answers with Try again: that runs
# this script again, so the look and the move run again too.
move_steps() {
  local old="$1"
  section '1. Finding your board'
  say 'You already have a Facilitator board on this Mac. Setup moves it into the app.'
  printf '\n'
  ok "Found your board in $old."
  FACILITATOR_INTERNAL_INSTALL=1 "$PY" "$REPO/facilitator" _move-from "$old" --steps || exit 1
  printf '\nStarting the board\n'
  exit 0
}

banner
about

# the board runs on a Mac. A server where agents run needs nothing from
# this setup: pairing puts the skill there
if [ "$(uname -s)" != Darwin ]; then
  stop_plain 'This setup is for the Mac the board runs on.' \
    '' \
    'On a server where your agents run, nothing needs installing here.' \
    'On your Mac, run: facilitator remote pair --name NAME' \
    'then run the line it prints here, on this server.' \
    '' \
    'Nothing was changed.'
fi

# app mode: data/.venv is missing, so it is made again from the copy of the app's
# Python beside the board folder (FACILITATOR_APP_PYTHON, set by the app), as the
# app makes it at every start, and checked to use that Python. Nothing is printed
# unless it fails.
remake_app_venv() {
  local app_py="${FACILITATOR_APP_PYTHON:-}" venv="$CLONE/data/.venv" out='' home='' var raw='' status=0 why=''
  # the app's Python is not there: the detail goes in a code block under the line
  local missing="The app did not say where its Python is."
  if [ -n "$app_py" ]; then missing="$app_py is not there."; fi
  if [ -n "$app_py" ] && [ -x "$app_py" ]; then
    rm -rf "$venv"
    missing=''
    # the copy of the app's Python alone: none of the person's Python settings
    out="$(cd "$CLONE" && env -u PYTHONHOME -u PYTHONPATH -u PYTHONSTARTUP -u VIRTUAL_ENV -u __PYVENV_LAUNCHER__ \
        PYTHONDONTWRITEBYTECODE=1 PYTHONNOUSERSITE=1 \
        "$app_py" -m venv --without-pip --system-site-packages "$venv" 2>&1)" || status=$?
    if [ "$status" -ne 0 ]; then
      why="$(printf '%s\n' "$out" | sed -e '/^[[:space:]]*$/d' | tail -n 1)"
      # it said nothing: a plain reason, and the command and its exit code in a code block under it
      if [ -z "$why" ]; then raw="python3 -m venv ended with $status."; fi
    else
      home="$(sed -n 's/^home[[:space:]]*=[[:space:]]*//p' "$venv/pyvenv.cfg" 2>/dev/null | head -n 1)"
      if [ -z "$home" ] || [ ! "$(cd -P "$home" 2>/dev/null && pwd -P)" = "$(cd -P "$(dirname "$app_py")" && pwd -P)" ] \
         || [ ! "$venv/bin/python3" -ef "$app_py" ]; then
        why="The environment it made does not use the app's Python."
      fi
    fi
  fi
  if [ -n "$raw" ]; then stop "Could not set up the board's Python." "$(code_block "$raw")"; fi
  if [ -n "$missing" ]; then stop "Facilitator could not set up the board's Python." "$(code_block "$missing")"; fi
  if [ -n "$why" ]; then stop "Facilitator could not set up the board's Python." "$why"; fi
}

PY=''
if [ "$APP_MODE" -eq 1 ]; then
  # the environment the app made from the copy of its Python beside the board folder
  PY="$CLONE/data/.venv/bin/python3"
  if [ ! -x "$PY" ]; then remake_app_venv; fi
  # a board set up earlier, in an older cloned Facilitator this Mac's command
  # and skill links lead to (a developer install and a folder with no cards are
  # passed over), is moved in with its own steps; with none, the setup goes on
  # when the look fails, its own last line goes in a code block under the stop line
  said="$(mktemp 2>/dev/null)" || said=''
  if ! old="$("$PY" "$REPO/facilitator" _old-board 2>"${said:-/dev/null}")"; then
    line=''
    if [ -n "$said" ]; then line="$(sed -e '/^[[:space:]]*$/d' "$said" | tail -n 1)"; rm -f "$said"; fi
    stop 'Facilitator could not look for a board you set up before.' ${line:+"$(code_block "$line")"}
  fi
  if [ -n "$said" ]; then rm -f "$said"; fi
  if [ -n "$old" ]; then move_steps "$old"; fi
fi

section '1. Your plan'
say 'Facilitator works with a paid Claude plan or a ChatGPT plan.'
printf '\n'
# one key each, y or n; the input ending before a key stops the run here, before
# anything is changed. a Claude plan runs Claude Code and a ChatGPT plan runs Codex;
# Facilitator downloads and signs in to its own copy of each, so the person
# installs no program
USE_CLAUDE=''
USE_CODEX=''
USE_GEMINI=n
GEMINI_ASKED=''
ask_key yn 'Do you have a paid Claude plan? (y / n) ' && USE_CLAUDE="$REPLY" || stop_plain 'No answer was read. Nothing was changed.'
ask_key yn 'Do you have a ChatGPT plan? (y / n) ' && USE_CODEX="$REPLY" || stop_plain 'No answer was read. Nothing was changed.'
if [ "$OFFER_GEMINI" -eq 1 ]; then
  # a DRAFT of the question, awaiting approval
  ask_key yn 'Do you have a Google AI plan? (y / n) ' && USE_GEMINI="$REPLY" || stop_plain 'No answer was read. Nothing was changed.'
  GEMINI_ASKED=1
fi
if [ "$USE_CLAUDE" = n ] && [ "$USE_CODEX" = n ]; then
  # in the app, status 3, which the window answers with its Check again button; the
  # plan pages are under the line, and the window opens them in the browser
  if [ "$APP_MODE" -eq 1 ]; then
    STOP_STATUS=3
    stop_plain 'Facilitator needs a paid Claude plan or a ChatGPT plan. Press Check again once you have one.' \
      '' \
      "Claude plans: $(web_link "$CLAUDE_PLANS_URL")" \
      "ChatGPT plans: $(web_link "$CHATGPT_PLANS_URL")" \
      ''
  fi
  stop_plain 'Facilitator needs a paid Claude plan or a ChatGPT plan. Run setup again once you have one.' \
    '' \
    "Claude plans: $CLAUDE_PLANS_URL" \
    "ChatGPT plans: $CHATGPT_PLANS_URL"
fi

if [ "$APP_MODE" -eq 1 ]; then
  preflight
elif usable_python3; then
  PY=python3
  preflight
fi

section '2. Python'
say 'Setup installs what Facilitator needs when it is missing.'
printf '\n'
FRESH=1
if [ "$APP_MODE" -eq 1 ]; then
  ok 'Python 3.14 is inside the app.'
  FACILITATOR_INTERNAL_INSTALL=1 "$PY" "$REPO/facilitator" _install --from-app
else
  if [ -z "$PY" ]; then
    bootstrap_python
    preflight
  fi
  FACILITATOR_INTERNAL_INSTALL=1 "$PY" "$REPO/facilitator" _install ${DEV_FLAG:+--dev}
fi
# Facilitator's own copy of each agent answered y, downloaded now, not at the
# agent's first start, and then each one's sign-in checked; it says why and stops
# when a copy cannot be downloaded. A yes whose agent is not signed in is status 3
# there: in the app the run goes on, and ends at the sign-in step below with
# status 4, for the window to sign the person in; in Terminal it is a stop
SIGN_IN=0
agents_status=0
FACILITATOR_INTERNAL_INSTALL=1 "$PY" "$REPO/facilitator" _agents --claude "$USE_CLAUDE" --codex "$USE_CODEX" \
  ${GEMINI_ASKED:+--gemini "$USE_GEMINI"} || agents_status=$?
if [ "$agents_status" -ne 0 ]; then
  if [ "$APP_MODE" -eq 1 ] && [ "$agents_status" -eq 3 ]; then SIGN_IN=1; else exit 1; fi
fi

mobile_app

printf '\n'
if out="$("$PY" "$REPO/shell_integration.py" install --quiet 2>&1)"; then
  ok 'facilitator command and agent skill installed'
  if [ -n "$out" ]; then printf '%s\n' "$out"; fi
else
  printf '%s\n' "$out" >&2
  exit 1
fi

# the last step in the app when an agent is left to sign in to: the window takes over from
# here, with the sign-in box, and writes the ready lines itself once every agent is signed in
if [ "$SIGN_IN" -eq 1 ]; then
  section '4. Signing in'
  say 'Sign in so Facilitator can start your agents.'
  exit 4
fi

printf '\n%s✦%s Facilitator is ready!\n\n' "$GREEN" "$RESET"
if [ "$APP_MODE" -eq 1 ]; then
  printf 'Starting the board\n'
  exit 0
fi
printf '%sNext steps:%s\n\n' "$BOLD" "$RESET"
# with a Facilitator app installed for this folder, the board is opened through
# the app; its record names a bundle that is there. A developer's folder (--dev)
# builds no app of its own: facilitator app install does nothing there, and the
# app a developer runs is Facilitator Uno, set up from this folder
if "$PY" -c 'import json, os, sys
try:
    bundle = json.load(open(sys.argv[1])).get("bundle")
except Exception:
    bundle = None
sys.exit(0 if isinstance(bundle, str) and os.path.isdir(bundle) else 1)' "$CLONE/data/desktop-app.json" 2>/dev/null; then
  printf '%s1.%s Open the Facilitator app, or run: facilitator run\n' "$BOLD" "$RESET"
  printf '%s2.%s Complete the quick onboarding to start using the Facilitator!\n\n' "$BOLD" "$RESET"
elif [ -n "$DEV_FLAG" ]; then
  printf '%s1.%s Open a new terminal window\n' "$BOLD" "$RESET"
  printf '%s2.%s Start the board for your phone and agents: facilitator run\n' "$BOLD" "$RESET"
  printf '%s3.%s To see it on your Mac, set up Facilitator Uno from this folder, as desktop/electron/README.md says\n\n' "$BOLD" "$RESET"
else
  printf '%s1.%s Open a new terminal window\n' "$BOLD" "$RESET"
  printf '%s2.%s Install the Mac app: facilitator app install\n' "$BOLD" "$RESET"
  printf '%s3.%s Open the Facilitator app, or run: facilitator run\n' "$BOLD" "$RESET"
  printf '%s4.%s Complete the quick onboarding to start using the Facilitator!\n\n' "$BOLD" "$RESET"
fi
