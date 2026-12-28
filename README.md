# Homebase

One place for Claude and Codex on all your computers. Your threads, projects, files and calendar on one screen, and it is yours to change.

![Home](docs/home.png)

## What it does

- **Tabs and sections**: every thread, project and page opens in a tab. Make sections in the sidebar for the things you work on. Pressing one changes the whole dashboard: its own color, cards, threads, projects, events, earnings and tabs. Home itself has no tabs.
- **Threads**: shows the Claude and Codex threads saved on your computers and carries them on, with the same history the desktop apps use. Allow or deny what they want to do.
- **Subagents**: a page with every helper your threads sent, what each one was asked, is doing now and answered, and a short guide to how they work. They are little figures in an office, dressed for their job. They wander around on a break, go to a computer when there is work, and lights hop between them when they send something. Subagents you make in a project show up by themselves within a few seconds, before their first job. The ones inside a claude.ai project run online and cannot be read from here, but they can report themselves, see [Online helpers](#online-helpers).
- **Claude and Codex**: the real pages of both, inside the same window.
- **Split**: in a section, up to six screens next to each other, each with any page or thread.
- **Calendar**: your Google Calendar by week or month, read only. Press an event for its meeting link, guests, place, files and notes.
- **Files**: anything you download from either page lands on a shelf. Drag it into the other one, or into a thread.
- **Two computers**: threads and memory copy across by themselves when both computers use the same Claude or Codex account. A thread is only ever added or extended. Nothing is deleted.
- **Your assistant**: ask it anything on Home and the answer shows right there. It knows your meetings, emails, apps and threads, and can look in your Gmail, Calendar and Drive or search the web. It asks before it sends or changes anything.
- **See more**: everything new for all your sections and apps in one list.
- **Important emails**: turn it on for a section, and its top card says who wrote back and what they want, next to your next meetings. Claude looks through the Gmail connected to your Claude account every half hour. It can only read.
- **Proceeds**: how your apps are doing at a glance, and what they earned, from [Superwall](https://superwall.com), on a page with a chart, each app and the latest sales. Sign in with Superwall in your browser, or use a key. Homebase only reads.
- **Home**: cards you can drag, resize, rename and hide. One has a glass of water that fills up and a fire that burns as you use Claude and Codex, with a rough estimate of what your threads used today and how many tokens they burned. Change the name, colors, font and text size.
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

- Your account, password and settings stay in `.homebase` in your home folder, on your computers only. Passwords are stored scrambled. A calendar address and your Superwall sign-in or key are kept there too, and only ever sent to Google or Superwall and your own linked computers.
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
2. In Homebase, open the section, go to **Subagents** and click **Show online helpers**.

The hook writes to a branch called `homebase-helpers` in the GitHub repository the thread works in: the helper's name, whether it works or is done, and the time. Never what it was asked or what it found. Everyone who can see the repository can see that branch. Homebase reads it with the sign-in that Git already has on your computer. A helper that works reports again every 3 minutes, and one that went quiet counts as done after 12.
