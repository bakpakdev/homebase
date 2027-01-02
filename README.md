# Homebase

One place for Claude and Codex on all your computers. Your threads, projects, files and calendar on one screen, and it is yours to change.

![Home](docs/home.png)

![A project](docs/project.png)

## What it does

- **Projects**: one for each thing you work on, in the sidebar. A project has its own color, subagents, calendar, files and earnings, and a bar on top that shows where you are.
- **Threads**: shows the Claude and Codex threads saved on your computers and carries them on, with the same history the desktop apps use. Allow or deny what they want to do. Put a terminal or another chat next to one with Side by side.
- **To-dos**: every project has a list. Write them in yourself, or let Claude do it: every few minutes it reads what is new in the project's chats on your computers (Claude Code and Codex), adds what is left for you with a link to the chat, and checks off what got done. What you remove does not come back. It uses a little of your Claude plan, and a switch on the list turns it off. Chats that run online on claude.ai can't be read.
- **Subagents**: every project has an office with the helpers that work for it: what each one was asked, is doing now and answered, and a short guide to how they work. They are little figures, dressed for their job. They wander around on a break and go to a computer when there is work. Subagents you make in a project show up by themselves within a few seconds. The ones inside a claude.ai project run online and cannot be read from here, but they can report themselves, see [Online helpers](#online-helpers).
- **Any AI in a tab**: the plus in a project opens the real page of Claude, Codex, ChatGPT, Gemini, Grok or any other AI with a website, signed in as you. Link a project to its page on Claude or Codex, and what you type on its overview is sent there as a new thread.
- **Terminal**: Claude Code, the Codex CLI or a plain command line in the project's folder. It only works on the computer itself, not from your phone.
- **Split**: in a project, up to six screens next to each other, each with any page, AI or thread.
- **Calendar**: your Google Calendar by week or month, read only. Press an event for its meeting link, guests, place, files and notes.
- **Files**: anything you download from either page lands on a shelf. Drag it into the other one, or into a thread.
- **Two computers**: threads and memory copy across by themselves when both computers use the same Claude or Codex account. A thread is only ever added or extended. Nothing is deleted.
- **Your assistant**: ask it anything on Home and the answer shows right there. It knows your meetings, emails, apps and threads, and can look in your Gmail, Calendar and Drive or search the web. It asks before it sends or changes anything.
- **See more**: everything new for all your projects and apps in one list.
- **Important emails**: turn it on for a project, and its top widget says who wrote back and what they want, next to your next meetings. Claude looks through the Gmail connected to your Claude account every half hour. It can only read.
- **Proceeds**: how your apps are doing and what they earned, per project. It shows up once you connect [Superwall](https://superwall.com) (sign in with your browser, or use a key) or [Stripe](https://stripe.com) (a key that can only read your balance, US dollars only). Homebase only reads.
- **Simulator**: an iPhone inside Homebase. Click Simulator, and it turns on and shows up, ready to tap. Pick one of your Xcode projects and **Open app** builds it and opens it there. It needs a Mac with an Apple chip and Xcode, and shows on your other computers too while that Mac is awake. The screen comes through [serve-sim](https://github.com/EvanBacon/serve-sim).
- **Home**: widgets you add, drag, resize, rename and take away. It starts with your day in short, what needs you and your week. Add the subagents of any project, usage of your plans, earnings, a glass of water that fills up as you use AI, and more. Change the name, colors, font and text size.
- **Change this app**: tell Claude what you want different, and it edits the app's own code.

## Start it

You need [Node](https://nodejs.org) 22 or newer.

**Windows**: press Code, then Download ZIP, unpack it somewhere it can stay, and double-click `Start Homebase.cmd`.

**Mac**: open Terminal and paste this. macOS blocks downloaded files like this one when you double-click them, and this way avoids that.

```sh
git clone https://github.com/bakpakdev/homebase.git ~/homebase && ~/homebase/"Start Homebase.command"
```

The first start takes a few minutes and adds a Homebase icon: on the desktop and Start menu on Windows, in the Applications folder of your home folder on Mac. Setup steps open by themselves.

## A second computer

1. Turn on [Tailscale](https://tailscale.com) on both computers.
2. On the first one, open Customize and turn on **Let my other devices in**.
3. Start Homebase on the second one and choose **I already have an account on my other computer**. Your settings and calendar come along.

A phone with Tailscale can open the same address in its browser.

## Good to know

- Your account, password and settings stay in `.homebase` in your home folder, on your computers only. Passwords are stored scrambled. A calendar address and your Superwall and Stripe keys are kept there too, and only ever sent to Google, Superwall or Stripe and your own linked computers.
- Everyone has their own Homebase on their own computers, with their own account. Nothing in this repository comes from anyone else's.
- Homebase listens on your own computer, and on Tailscale only if you turn that on.
- Anyone who signs in can run Claude and Codex on your computers, so use a strong password.
- If you carry the same thread on from both computers at once, the two versions stay apart, one on each.
- Closing the window keeps Homebase running in the corner of the screen. Quit it from there.
- Homebase is not made by Anthropic or OpenAI.

## Working on it

`npm run typecheck` and `npm test` check it. `CLAUDE.md` explains how the code is laid out.

Apache-2.0. The calendar reader in `server/vendor` is [ical.js](https://github.com/kewisch/ical.js), under MPL-2.0.

## Online helpers

Helpers in the cloud threads of a claude.ai project can tell Homebase when they start and finish, so they walk to a desk too.

1. Write your repository in `online/repositories.txt`, as `owner/name`. Helpers in any other repository report nothing. Then zip the folder `online` and add the zip to your Claude account under [Customize, Plugins](https://claude.ai/customize/plugins), with **Upload plugin**. It is a hook that only runs in cloud threads. Threads that you start after that use it.
2. In Homebase, open the project, go to **Subagents** and click **Show online helpers**.

The hook writes to a branch called `homebase-helpers` in the GitHub repository the thread works in: the helper's name, whether it works or is done, and the time. Never what it was asked or what it found. Everyone who can see the repository can see that branch. Homebase reads it with the sign-in that Git already has on your computer. A helper that works reports again every 3 minutes, and one that went quiet counts as done after 12.
