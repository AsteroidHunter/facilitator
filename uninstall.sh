#!/usr/bin/env bash
# Remove this checkout's installed files and owned shell integration. The
# board's data goes only after a no and then a yes to "Are you sure?".
# It runs on python3 from PATH, unless that is the /usr/bin/python3 macOS keeps
# without Apple's developer tools (running it opens a window asking to install
# them), and then on this checkout's own data/.venv/bin/python3.
set -euo pipefail
REPO="$(cd "$(dirname "$0")" && pwd)"
python="$(command -v python3 2>/dev/null)" || python=''
if [ "$python" = "${FACILITATOR_MAC_STUB_DIR:-/usr/bin}/python3" ] \
    && { [ -n "${FACILITATOR_MAC_STUB_DIR:-}" ] || [ "$(uname -s)" = Darwin ]; } \
    && ! xcode-select -p >/dev/null 2>&1; then
  python=''
fi
if [ -z "$python" ]; then
  python="$REPO/data/.venv/bin/python3"
  if [ ! -x "$python" ]; then
    echo "uninstall: no Python was found to run it on. Run ./install.sh in $REPO, then try again." >&2
    exit 1
  fi
fi
exec "$python" "$REPO/facilitator" uninstall "$@"
