# Installing Facilitator

Facilitator is a Mac app. You download one file for your kind of Mac, open it, and the setup screen does the rest. You do not install Python or Node first, because the app carries its own.

## What you need

- A Mac with macOS 13 (Ventura) or later. It can have an Apple silicon chip or an Intel processor.
- An account for Claude Code, Codex or both. Claude Code needs a paid Claude plan, Pro or higher. Codex needs a ChatGPT account. Setup asks which of the two plans you have and signs you in.
- An internet connection during setup. Setup downloads Facilitator's own copy of each agent you use.

## Choose your file

Open Facilitator's releases page on GitHub, `https://github.com/AsteroidHunter/facilitator/releases`. Each version has two disk image files:

- `Facilitator.dmg` is for Macs with Apple silicon.
- `Facilitator-intel.dmg` is for Macs with an Intel processor.

Each file is also listed with the version number in its name, such as `Facilitator-VERSION.dmg`; it is the same file. The README's download links always give the newest version of these two. To see which kind of Mac you have, choose Apple menu > About This Mac. A chip named Apple M1, M2 or similar means Apple silicon. A processor named Intel means Intel.

You only need one of these files. The release called `updates` holds files that the app reads to update itself, so you do not need anything from it (see [Updating Facilitator](updating.md)).

## Installing the app

1. Open the disk image you downloaded. Its window shows Facilitator on the left and a shortcut to your Applications folder on the right.
2. Drag Facilitator onto the Applications shortcut.
3. Open Facilitator from your Applications folder.

If you open the app from somewhere else, such as the disk image or your Downloads folder, it moves itself into your Applications folder and opens again from there.

## The setup screen

The first time Facilitator opens, it shows a setup screen: the Facilitator logo above a white box that prints each step as it runs. Its yes-or-no questions each take a single key, with no Enter. The steps are:

1. **Your plan.** Setup says that Facilitator works with a paid Claude plan or a ChatGPT plan, then asks "Do you have a paid Claude plan?" and "Do you have a ChatGPT plan?". Press y or n for each. Answer yes to at least one: a Claude plan uses Claude Code and a ChatGPT plan uses Codex, and Facilitator downloads and signs in to its own copy, so you install nothing in Terminal. If you answer no to both, the box shows the pages that list Claude's plans and ChatGPT's plans, and a Check again button that runs setup again once you have a plan.
2. **Python.** The box says that Python 3.14 is inside the app, so there is nothing to install. Setup then writes the board's settings files into your data folder if they are not there yet. For each agent you said yes to, it downloads Facilitator's own copy of that agent, shows a line saying the copy is ready, and checks that you are signed in with it. A copy that is already downloaded is not downloaded again.
3. **Mobile app.** Setup asks whether you want the phone client. If you say yes, it asks about Tailscale and for an app password, as described in [The phone page and the bridge](phone.md). If you say no, it moves on, and you can set the phone up later (see [The phone page and the bridge](phone.md)). Then it adds the `facilitator` command and links the agent skill (see [What setup puts on your Mac](#what-setup-puts-on-your-mac)).
4. **Signing in.** This step shows only when an agent you use is not signed in. A second box slides in beside the setup box and runs that agent's sign-in with Facilitator's own copy, Claude Code first and then Codex. Your browser opens the agent's own sign-in page: sign in there with your Claude account or your ChatGPT account, then come back to the box. When the last sign-in is done, the box slides away. If a sign-in does not work, the box says why and offers Try again. When you use another agent too, it first asks "Would you like to continue without" the agent that failed: Yes goes on without it, and No gives you Try again.

When every step is done, the box says "Facilitator is ready!" and "Starting the board", and the board opens with its first-time questions (see [The onboarding and the profile](settings.md#the-onboarding-and-the-profile)). Then the setup screen fades into the same turning globe the board shows when it opens, which stays until the board's home page has drawn and then gives way to it, so the window is never blank or still in between. Every later time Facilitator opens, the same globe shows while the board starts. If the board cannot start, the globe goes and the window shows why, with Try again.

If a step stops, the box says what stopped and shows a Try again button, which runs the whole setup again, questions included. Next to it, "Report to developer" shows you the report first and sends it only after three seconds that you can use to cancel (see [Privacy and what the board keeps](privacy.md#what-leaves-the-mac-exactly)).

## If you used Facilitator before

If you used an older Facilitator on this Mac, one that ran from a folder of its own, setup finds its board and moves it into the app in place of the questions above. It stops your old board, copies your cards and settings and checks every file it copied, and points the `facilitator` command and the agent skill at the app. It leaves the old folder as it was, except for one small marker file in its `data` folder. For seven days after the move, every time the app starts it checks that the old folder is still as it was left and that every card is in the app. After seven good days, the app moves the old folder to the Trash. If a check fails, the app keeps the old folder and stops checking.

## What setup puts on your Mac

- A folder called `Facilitator` in `~/Library/Application Support`. It holds the board's program (`board`), a copy of the Python the app carries (`python`) and the app's own settings. Your cards, history, attachments, settings, logs and Facilitator's copies of the agents are in `board/data`, which an update never replaces.
- A `facilitator` command, linked at `~/.local/share/facilitator/bin/facilitator`, and a short block in your shell's startup file (`.zshrc` for zsh) that adds that folder to your PATH. Open a new Terminal window to use the command.
- Two links to Facilitator's agent skill: `~/.claude/skills/facilitator` and `~/.agents/skills/facilitator`.
- An Open at Login item, added the first time the app opens (see [The Facilitator app for the Mac](app.md)).

## Updating

The app updates itself. See [Updating Facilitator](updating.md).

## Uninstalling

1. Quit Facilitator.
2. Drag Facilitator from your Applications folder to the Trash.
3. In a new Terminal window, run `facilitator cleanup`.

Dragging the app to the Trash leaves its folder and the command behind, and `facilitator cleanup` removes them. It does not run while Facilitator is open, or while a Facilitator app is still outside the Trash. If the phone link is on, it takes it off first. Then it removes the `facilitator` command and the lines it added to your shell's startup file, the two agent skill links, the board's program and Python copy, and any update the app had downloaded.

Before it removes anything, it asks whether to keep your board's data: your cards and their history, attachments, settings, profile, logs, the phone sign-in and backups. Enter keeps it all. A no is followed by a second question, "Are you sure?", and only a yes to that deletes the data, together with the app's stored settings, unless a Facilitator app is still installed, since it still uses them. Any other answer, or no terminal to ask on, keeps everything. `--keep-data` keeps it all without asking, and `--delete-data` answers the first question with no, so only "Are you sure?" is asked.

Cleanup ends by telling you to remove Facilitator from System Settings > General > Login Items if it is still listed there. If you download the app again after a cleanup that kept your data, setup runs again and makes the command and the links again.
