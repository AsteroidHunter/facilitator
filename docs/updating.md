# Updating Facilitator

The Facilitator app updates itself. You do not download anything or run anything. The app looks for a newer version, downloads it quietly and tells you when it is ready.

## How an update arrives

1. When the board starts, and then once a day, Facilitator looks for a newer version. It reads one small file on Facilitator's releases page on GitHub, the one for your kind of Mac, and compares the version number in it with yours. If that look fails, it tries again after an hour, then after two hours, and so on, never waiting longer than a day.
2. When there is a newer version, the app downloads it in the background. It asks nothing first. Before it uses the download, it checks that the update is signed the same way as the app you have.
3. When the download is ready, the board tells you with an "Update ready" box.

These looks happen only while "Check for updates automatically" in Settings, General, is on (see [The settings page](settings.md#the-settings-page)).

## The "Update ready" box

The box says which version is downloaded and has two buttons, Restart now and Later. It shows only in the app's window, and only at a quiet moment:

- No agent is working: none holds a card, and none has a turn, a helper agent, a command or a question for your OK going.
- You have not pressed a key, or used speech to text, for five seconds.
- No other pop-up is showing.

Until then the box waits. Once it is up, it stays until you answer it.

- **Restart now** closes Facilitator and opens it again on the new version. Your agents keep running through it, so it does not ask "Quit Facilitator?". An update that brings a new Python is the exception: it ends the agents for that moment, and each picks its conversation up again. The other quit questions still apply, such as a command still running in the app's terminal or a file with changes you have not saved. Cancel keeps everything as it was.
- **Later** puts the box away for 24 hours. It comes back at the next quiet moment after that.

Nothing restarts by itself, so an update never cuts an agent's work short. If you ignore the box, the new version is used the next time you quit and open Facilitator.

If the download fails, a box titled "The update failed" says that the version could not be downloaded and that Facilitator will try again tomorrow, with a Close button. Close puts the box away until the next day's look.

## Looking right now

To look at once, choose Check for Updates… in the Facilitator menu, under About Facilitator, or press Check Now in Settings, General, in the row called "Version", on the Mac or on the phone. All of them do the same thing: they ask the board to look at once, even when "Check for updates automatically" is off, and they show one line. The menu item shows it in a box with an OK button, and reads "Checking for Updates…" until the look is done. The button shows it in its row, under the version number, where "Checking for updates" stands while the look runs. The line says one of these:

- Facilitator is up to date, with your version;
- a newer version was found and is downloading now (the "Update ready" box comes up once it is downloaded);
- a newer version is downloaded and waits for you to restart Facilitator;
- a newer version was found, but the download has not started yet, or could not be downloaded, in which case Facilitator tries again tomorrow;
- Facilitator could not check for updates, and you can try again later. The line names no cause.

A check also takes back a Later you pressed on the "Update ready" box, so a downloaded update's box comes back at the next quiet moment. The button is in the Facilitator app's Settings and in the phone's drawer, and not in a browser tab on the Mac, since only the app downloads and restarts. The phone's button asks the board to make the same look, and the app starts downloading what it found within a minute, so for a moment the line can say that the download has not started yet. A board that is not the downloaded app, such as Facilitator Uno, looks at nothing when the phone's button is pressed and says "This copy of Facilitator is not the downloaded app, so it does not update itself.", the line the Facilitator Uno app shows for its own button.

In Terminal, `facilitator update` does the same look while Facilitator is open and prints one line, and it is how a copy of Facilitator installed from a Terminal (a folder with git in it) brings itself up to date. If Facilitator is not open, the command says so and changes nothing.

## Turning checks off

Turn off "Check for updates automatically" in Settings, General, to stop the daily look. With it off, the board never looks for a newer version and never shows the "Update ready" box. Check Now and the menu's Check for Updates still look when you ask, and the app downloads what it finds.

## What an update changes

An update replaces the app and the board's program. It does not replace your data folder, so your cards, history, attachments and settings stay as they are. The app puts the new board program in place the next time it starts.

When Facilitator has no copy of an agent you use at all, because it is the first setup or a download was cut short, the board downloads it before that agent starts. While that happens, the Mac board and the phone are covered by one line, "Setting up Facilitator", which names no agent, with one narrow box of squares for all of the copies, which fill one by one. When every copy is there, the line says "Facilitator is ready". If a download fails, a box titled "The download failed" says why, with Try again and Close. Try again downloads the copy again. Close, or Escape, puts the box away so you can use the board. An agent that needs the copy does not start until the copy is there. The next download covers the board again.

An update that brings a newer copy of an agent whose older copy is already on your Mac does not cover the board, shows nothing and blocks nothing. The newer copy downloads in the background, a piece whose connection drops is tried again up to three times, and agents start and come back on the older copy meanwhile; none of them waits for it. If the download still fails, for example because the internet went away, nothing is shown and the agents keep running on the older copy. Facilitator tries the download again by itself, 2 minutes after the failure, then after 5 minutes, then after 10 minutes, and after that every 15 minutes, without waiting for the next start, until the copy is there or a newer update replaces it. A download that was cut short is started again from the beginning, and what it left is never used. The older copy is kept, and is replaced only once the newer one is complete and has matched its fingerprint.

## What an update sends

What the look and the download ask of the internet, and what goes with those requests, is listed in [Privacy and what the board keeps](privacy.md#what-leaves-the-mac-exactly).
