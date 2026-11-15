# The Facilitator app for the Mac

The Facilitator app shows the board in a Mac window of its own, with its own Dock icon, and owns the board the way an app with a background server owns it: opening the app brings the board up, closing the window keeps it running, and quitting the app stops it. It is the only way to see the board on your Mac.

## What it does

- **The board in its own window.** The window shows the same board as Chrome's, with every feature.
- **No sign-in needed.** The board only answers your own account's windows and agents. When the app opens, its helper gives the window a cookie the board accepts, so the board just opens, also after it moves to another port or restarts. If the board ever turns the window away, the app gets a new cookie once and loads the board again; if that fails too, the window says "The board page did not load." with Try again.
- **Kept running while closed.** Closing the window only hides it: the board, the phone link, agents listening on your projects and the agents on your servers keep working. Click the Dock icon, or the menu bar item's Open Facilitator, to bring the window back as you left it.
- **Agents are not the app's.** The board's operator starts the agents Facilitator runs for your projects, each as a program of its own, on a copy of Node the app puts in your board's folder (`data/operator/node`) every time it starts. The app never runs an agent itself, so a restart of the board, an update of the app and a crash of the app do not end one, or the workers it started: only Quit does. They work while the app is open, with its window closed too. After Quit none starts: their cards wait until you open the app again.
- **Stopped at Quit.** Quit (Command + Q, the Dock, the menu bar item, or logging out, restarting or shutting down the Mac) stops the board and ends every agent. Before that it may ask: whether to end commands still running in its terminal; "Quit Facilitator?" when an agent listens on a project or holds a card, since Quit cuts them off (tick "Don't ask again" to stop being asked); and "Leave site?" when a file open in the file navigator has unsaved changes. Cancel keeps everything running. The phone link is left on; the phone says "Is the Facilitator server down?" until you open the app again.
- **A crash keeps the board.** If the app crashes or is force quit, the board keeps running for your phone and agents, and the next time you open the app it takes the board over. The agents keep running too, since the operator that runs them is not the app's: one in the middle of a card goes on, and a card sent from your phone is answered while the app is closed. The next copy of the app finds the operator running.
- **Taking over a running board.** Opened while the board already runs (started by `facilitator run`, say), the app takes it over as it is, with no restart. When another program holds the board's two ports, the app moves the board to the next free pair, as `facilitator run` does, and writes the new port into `run.config.json`.
- **Open at Login.** The app adds itself to the Mac's Login Items the first time you open it, so after a restart the board comes back by itself, with no window until you click the Dock icon. Turn it off in the app menu, the menu bar item, or System Settings > General > Login Items. When macOS asks for approval first, the item reads "Allow Facilitator in System Settings" and takes you there.
- **The menu bar item.** The squid in the menu bar shows the board's state ("Board running on port 8877", "Starting the board", "The board was stopped", "The board could not start"), with Open Facilitator, Open at Login and Quit Facilitator.
- **A terminal.** View > Show Terminal (Command + J) opens a terminal across the bottom of the window, with a real shell per project in that project's folder; a project whose folder is on one of your servers gets a shell on this Mac. Command + T opens a tab and Command + W closes it, as in Terminal.
- **Find.** Edit > Find (Command + F) finds words on the page, as Chrome's does. The board's own card search is its magnifier.

The first time the board's folder picker opens your Desktop, Documents or Downloads folder, macOS may ask once whether Facilitator may read it. Programs you run in its terminal may ask to control other apps. macOS remembers these answers for the app; it may ask again after the app is rebuilt, unless the app is signed with a certificate of your own (below).

## Installing it

Run `facilitator app install` in the folder you cloned. It needs Node.js (`node` and `npm`); it builds the app from the folder's `desktop/electron`, checks it, and puts it in your Applications folder (`~/Applications`) as Facilitator. Then open Facilitator once: it takes over the board that runs now, if any. On a new install, the app's first window opens full screen (`"app_fullscreen": true` in `run.config.json`); after that it opens where you left it. Close the board's Chrome window; the app shows the board from then on.

Drafts you typed in Chrome stay in Chrome: send them, or copy them over, before you switch.

To keep macOS's answers across rebuilds, make a code signing certificate once (Keychain Access > Certificate Assistant > Create a Certificate, named for example "Facilitator Local", type Code Signing) and set `FACILITATOR_SIGN_IDENTITY` to its name before `facilitator app install`. Nothing else depends on it.

## What changes for the commands

With the app installed:

- `facilitator run` opens the app instead of a Chrome window, and waits for the board, wherever the app put it.
- `facilitator restart` asks the app to restart the board, and says `Board restarted.` When the app's own code in your folder changed since your copy was built (after `facilitator update` brought a new version of it, say), it first builds the app again, closes the running copy with the board left running, puts the new copy in place and opens it in the background, where it takes the board over; the board, the phone link and the agents keep running through it, and the app is gone for a second or two. An agent in the middle of a card is not interrupted. The first time you update from a copy of the app older than this change, that copy's own quit ends the agents once, and each picks its conversation up again. Closing the app ends its own terminal, and a restart run there with it, so the command carries on in the background from just before it closes the app, with its lines also in a `restart-` file in the board's logs folder, and finishes either way. The new copy comes back as the window was, shown or closed; a window that was in full screen comes back out of it (Control + Command + F puts it back). When nothing in the app changed, nothing is rebuilt or reopened. If the new copy does not open, the board keeps running and the command says how to open the app. A change only to the terminal's page goes the same way: the page is sealed inside the app, so it cannot be swapped in place, and reloading it would clear the terminal's screens.
- `facilitator app restart` does the same by hand, and opens the app again even when nothing changed. Both ask first, in the app, when a program is running in its terminal or a file has unsaved changes, since closing the app ends its terminal; in the app's own terminal they say to run it from another one.
- Yes to the board's own "Update Facilitator?" runs `facilitator update`, whose restart is `facilitator restart`'s: through the app, which first rebuilds and reopens itself when the update brought new app code. No Chrome window opens, and the window reloads onto the new version once the board answers again.
- `facilitator stop` quits the app, which stops the board and ends the agents, then turns the phone link off. If the app is asking something, it says so; answer it in the app. In the app's own terminal it says to quit the app instead, since that would end the terminal too.
- `facilitator status` adds "run by the Facilitator app".
- `facilitator uninstall` asks you to quit the app first, then removes the app too when it was built from that folder. The files `facilitator app install` built it from, in `desktop/electron`, go on every uninstall. If you also delete your board's data, the app's stored settings go too, unless a Facilitator app is still installed.

Agents never start the board; when it is down, they tell you to open the app.

## If it will not start

The app shows what stops the board in its window, with Try again (or Start the board, when someone stopped it). When the board's server stopped while starting, the app also tries again by itself, after 30 seconds and then less and less often, and the window says when; a Try again that ends the same way says when it was tried. If the app itself will not open, see the app's log, `desktop-electron-YYYYMMDD.log` in `data/logs`.
