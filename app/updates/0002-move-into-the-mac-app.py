"""Ask for the move of this board into the Facilitator Mac app.

The board, once it runs the new code, starts the download of the app by itself when
data/app-move.json says wanted (app_download.py), and the page covers the board while it
works. This step only writes that word, once, for a folder that may move: a Mac, not the
app's own board folder, not a Facilitator Uno board, not a developer's checkout and not a
folder already moved. A run that failed is asked for again, keeping its number; one that is
running, opened or moved is left as it is. It prints nothing, and it exits 1 only when it
cannot write the file, which stops the update and runs this step again next time."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app_download  # noqa: E402

clone = Path(__file__).resolve().parent.parent.parent
if app_download.may_move(clone):
    state = app_download.read_state(clone)
    if state is None or state.get("state") == "failed":
        try:
            if state is None:
                app_download.write_state(clone, run=0, state="wanted")
            else:
                app_download.write_state(clone, state="wanted", stage=None, why=None, detail="")
        except OSError:
            sys.exit(1)
