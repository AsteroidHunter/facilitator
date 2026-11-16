# Updating Facilitator

The Facilitator app updates itself. You do not download anything or run anything. The app looks for a newer version, downloads it quietly and tells you when it is ready.

## How an update arrives

1. When the board starts, and then once a day, Facilitator looks for a newer version. It reads one small file on Facilitator's releases page on GitHub, the one for your kind of Mac, and compares the version number in it with yours. If that look fails, it tries again after an hour, then after two hours, and so on, never waiting longer than a day.
2. When there is a newer version, the app downloads it in the background. It asks nothing first. Before it uses the download, it checks that the update is signed the same way as the app you have.
3. When the download is ready, the board tells you with an "Update ready" box.

These looks happen only while "Check for updates" in Settings, Improvements, is on (see [The settings page](settings.md#the-settings-page)).

## The "Update ready" box

The box says which version is downloaded and has two buttons, Restart now and Later. It shows only in the app's window, and only at a quiet moment:

- No agent is working: none holds a card, and none has a turn, a helper agent, a command or a question for your OK going.
- You have not pressed a key, or used speech to text, for five seconds.
- No other pop-up is showing.

Until then the box waits. Once it is up, it stays until you answer it.

- **Restart now** closes Facilitator and opens it again on the new version. Your agents keep running through it, so it does not ask "Quit Facilitator?". An update that brings a new Python is the exception: it ends the agents for that moment, and each picks its conversation up again. The other quit questions still apply, such as a command still running in the app's terminal or a file with changes you have not saved. Cancel keeps everything as it was.
- **Later** puts the box away for 24 hours. It comes back at the next quiet moment after that.

Nothing restarts by itself, so an update never cuts an agent's work short. If you ignore the box, the new version is used the next time you quit and open Facilitator.

If the download fails, a box titled "The update stopped" says that the version could not be downloaded and that Facilitator will try again tomorrow, with a Close button. Close puts the box away until the next day's look.

## Looking right now

Run `facilitator update` in Terminal while Facilitator is open. It asks the board to look at once, even when "Check for updates" is off, and prints one line:

- that Facilitator is up to date, with its version;
- that a newer version was found and the app will start downloading it within a minute;
- that the app is downloading it;
- that it is downloaded.

For the last three it adds that the new version is used the next time you quit and open Facilitator. If Facilitator is not open, the command says so and changes nothing. If GitHub cannot be reached, it says that too.

## Turning checks off

Turn off "Check for updates" in Settings, Improvements, to stop the daily look. With it off, the board never looks for a newer version and never shows the "Update ready" box. `facilitator update` still looks when you ask, and the app downloads what it finds.

## What an update changes

An update replaces the app and the board's program. It does not replace your data folder, so your cards, history, attachments and settings stay as they are. The app puts the new board program in place the next time it starts.

When a copy of an agent you use is missing, because an update brought a newer one or a download was cut short, the board downloads it before that agent starts again. While that happens, the Mac board and the phone are covered by one line that names the copy being downloaded, with one bar for all of the copies. If a download stops, a box titled "The download stopped" says why, with Try again and Close. Try again downloads the copy again. Close, or Escape, puts the box away so you can use the board. An agent that needs the copy does not start until the copy is there. The next download covers the board again.

## What an update sends

What the look and the download ask of the internet, and what goes with those requests, is listed in [Privacy and what the board keeps](privacy.md#what-leaves-the-mac-exactly).
