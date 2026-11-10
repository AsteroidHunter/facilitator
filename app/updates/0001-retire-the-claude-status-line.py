"""Take out the Claude Code status line entry an older install added.

That entry ran app/claude-statusline.py (at the checkout's top before app/),
which wrote the plan limits for the home page. The limits now come from the
agents the operator starts, and the script is gone, so the entry is taken out
the way `facilitator uninstall` takes it out (shell_integration's
statusline_uninstall): only while it is still exactly what that install wrote,
giving back a status line it was wrapped around. An entry that runs the script
with no install record, as one added by hand, is taken out too, but only in
the plain form that script was run in (statusline_unrecorded). With no entry
there, it changes nothing. An entry it has to leave is left as it is; it says
nothing either way, and the update goes on."""
import contextlib
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import shell_integration  # noqa: E402

with contextlib.redirect_stdout(io.StringIO()):
    shell_integration.statusline_uninstall()
    shell_integration.statusline_unrecorded()
