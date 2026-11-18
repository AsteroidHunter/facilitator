# The Facilitator app for the Mac

The Facilitator app shows the board in a Mac window of its own, with its own Dock icon, and owns the board the way an app with a background server owns it: opening the app brings the board up, closing the window keeps it running, and quitting the app stops it. It is the only way to see the board on your Mac. To get it, see [Installing Facilitator](install.md).

## What it does

- **The board in its own window.** The window shows the board with all of its features.
- **No sign-in needed.** The board only answers your own account's windows and agents. When the app opens, its helper gives the window a cookie the board accepts, so the board just opens, also after it moves to another port or restarts. If the board ever turns the window away, the app gets a new cookie once and loads the board again; if that fails too, the window says "The board page did not load." with Try again.
- **Kept running while closed.** Closing the window only hides it: the board, the phone link, agents listening on your projects and the agents on your servers keep working. Click the Dock icon, or the menu bar item's Open Facilitator, to bring the window back as you left it.
- **Agents are not the app's.** The board's operator starts the agents Facilitator runs for your projects, each as a program of its own, on a copy of Node the app puts in your board's folder (`data/operator/node`) every time it starts. The app never runs an agent itself, so a restart of the board, an update of the app and a crash of the app do not end one, or the workers it started. Quit does. So do two rarer things, after which each agent picks its conversation up again: an update of the app that brings a new Python, which the operator runs on, and a new version of the operator itself, which waits until none of its agents is at work. They work while the app is open, with its window closed too. After Quit none starts: their cards wait until you open the app again.
- **Stopped at Quit.** Quit (Command + Q, the Dock, the menu bar item, or logging out, restarting or shutting down the Mac) stops the board and ends every agent. Before that it may ask: whether to end commands still running in its terminal; "Quit Facilitator?" when an agent listens on a project or holds a card, since Quit cuts them off (tick "Don't ask again" to stop being asked); and "Leave site?" when a file open in the file navigator has unsaved changes. Cancel keeps everything running. The phone link is left on; the phone says "Your board isn't answering" until you open the app again. Workers an agent had running stop part-way too, and carry on when you open the app again: the agent is told which ones, and picks each one up from where it stopped with its saved conversation, or starts a new worker on the same job when Claude Code or Codex will not continue the old one. A worker you or the agent stopped on purpose stays stopped.
- **A crash keeps the board.** If the app crashes or is force quit, the board keeps running for your phone and agents, and the next time you open the app it takes the board over. The agents keep running too, since the operator that runs them is not the app's: one in the middle of a card goes on, and a card sent from your phone is answered while the app is closed. The next copy of the app finds the operator running.
- **Taking over a running board.** Opened while the board already runs, after the app crashed for example, the app takes it over as it is, with no restart. When another program holds the board's two ports, the app moves the board to the next free pair and writes the new port into `run.config.json` in the board's data folder.
- **Open at Login.** The app adds itself to the Mac's Login Items the first time you open it, so after a restart the board comes back by itself, with no window until you click the Dock icon. Turn it off in the app menu, the menu bar item, or System Settings > General > Login Items. When macOS asks for approval first, the item reads "Allow Facilitator in System Settings" and takes you there.
- **The menu bar item.** The squid in the menu bar shows the board's state ("Board running on port 8877", "Starting the board", "The board was stopped", "The board could not start"), with Open Facilitator, Open at Login and Quit Facilitator.
- **A terminal.** View > Show Terminal (Command + J) opens a terminal across the bottom of the window, with a real shell per project in that project's folder; a project whose folder is on one of your servers gets a shell on this Mac. Command + T opens a tab and Command + W closes it, as in Terminal.
- **Find.** Edit > Find (Command + F) finds words on the page. The board's own card search is its magnifier.

The first time the board's folder picker opens your Desktop, Documents or Downloads folder, macOS may ask once whether Facilitator may read it. Programs you run in its terminal may ask to control other apps. macOS remembers these answers for the app.

## Getting the app

Download the file for your kind of Mac, open it and drag Facilitator to your Applications folder. The first time it opens, a setup screen does the rest. See [Installing Facilitator](install.md). New versions arrive by themselves, with an "Update ready" box when one is downloaded, and Check for Updates… in the Facilitator menu looks for one at once (see [Updating Facilitator](updating.md)). To remove the app and what it leaves behind, see [Uninstalling](install.md#uninstalling).

On a new install, the app's first window opens full screen (`"app_fullscreen": true` in `run.config.json`); after that it opens where you left it.

## The facilitator command

Setup adds a `facilitator` command to your Mac, for Terminal (see [What setup puts on your Mac](install.md#what-setup-puts-on-your-mac)). `facilitator cleanup` removes what the app leaves behind after you drag it to the Trash (see [Uninstalling](install.md#uninstalling)). The `facilitator bridge` commands set up and switch the phone link (see [The phone page and the bridge](phone.md)), and `facilitator remote` pairs your own servers (see [Agents on your own servers](servers.md)).

## If it will not start

The app shows what stops the board in its window, with Try again (or Start the board, when someone stopped it). When the board's server stopped while starting, the app also tries again by itself, after 30 seconds and then less and less often, and the window says when; a Try again that ends the same way says when it was tried. If the app itself will not open, see the app's log, `desktop-electron-YYYYMMDD.log` in `data/logs`.
