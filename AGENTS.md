# Homebase

A personal dashboard for Claude and Codex. The owner changes it by asking you, so keep it small and easy to change.

- `web/` is the page: plain JavaScript with Preact and `htm`, no build step. Saving a file here reloads the window.
  - `home.js` holds the widgets on Home, `todos.js` the to-do lists, `thread.js` the conversations, `desk.js` the Threads page (the list on the left, what is open, and a chat or terminal next to it; its addresses and lists are in `board.js`), `sections.js` the projects in the sidebar, the bar on top of one with its tabs and the new tab page (their rules are in `board.js`), `engines.js` the AI sites a tab can open (the desktop window reads it too), `handoff.js` sends words to a project's own page on Claude or Codex, `terminal.js` the terminal, `simulator.js` the iPhone simulator, `find.js` the search box, `picker.js` the small lists that open from a button (folder, model, what it may do), `calendar.js` the calendar, `event.js` one event, `updates.js` what is new (the rows on top of Home and the "See more" list), `assistant.js` the chat box on Home, `subagents.js` the helpers of your threads and the guide to them (`office.js` is the room they walk around in, with the desks and the hopping lights, `figures.js` the little figures, and `jobOf` in `board.js` picks what they wear), `proceeds.js` the Superwall page, `water.js` the glass that fills up and the fire that burns tokens (`server/water.ts` counts), `motion.js` how things move and the hover notes (`data-tip`), `style.css` the look. Colors and sizes are variables at the top of `style.css`.
  - What the page calls a project is a `group` in the settings and a section in the code. What it calls a folder is a `project` in the code.
  - A project shows the same pages as Home, cut down to its folders, apps and calendar words by `narrow` in `board.js`. New pages take that `app` object, so they follow the project by themselves.
  - Home shows no tabs, only one page at a time. Tabs and Split are for projects. The Threads page has its own Side by side, which belongs to the thread it was opened on. Subagents too: Home only has a widget per project (`crew:<id>`).
  - A tab can hold up to six screens (`panes`). A page can be as narrow as one of them, so size things with `@container screen`, not the window.
  - Every page starts with `PageHead` and is made of `.card`s, so the whole app looks the same.
  - `custom.css` is the owner's own styling and loads last.
- `server/` runs on the computer: TypeScript that Node runs directly, so only syntax that can be stripped (no enums, no parameter properties).
  - `claude.ts` and `codex.ts` run turns, `todos.ts` keeps the to-dos of each project and lets Claude add them from new words in its chats (one computer reads each thread; the newest change wins), `sync.ts` copies threads and memory between computers, `subagents.ts` finds the helpers that threads sent and works out if they are done (read only), `online.ts` reads what helpers in online threads report about themselves (the plugin in `online/` writes it to the branch `homebase-helpers`, only for projects in `settings.online`), `team.ts` reads the subagents you made (`.claude/agents`, `.codex/agents`), so they show before their first job (`crewOf` in `board.js` puts both together). A thread can start in another folder, so `mergeSubagents` decides which project a helper belongs to: where it was made, else where its files are (`workedIn`), else its thread's, `store.ts` holds settings and the account, the assistant on Home is a Claude thread in its own folder (`/api/ask` in `main.ts`), and `justReads` in `claude.ts` is all it may do without asking; `mail.ts` asks Claude for the important emails of a section (only the Gmail read tools are allowed, keep it that way), `superwall.ts` reads what the apps earned, `superwall-account.ts` signs in through Superwall's own tool. That sign-in can change things in Superwall, so never write with it, and never send it or the key to the page.
  - `stripe.ts` and `superwall.ts` read earnings, and `together` adds them up. `terminal.ts` runs terminals, only for the computer itself. `simulator.ts` runs the iPhone simulator on a Mac (`serve-sim` shows its screen) and passes that page on through a port of its own (4778), so it can never act as Homebase. Keep serve-sim's `--allow-exec` off, and only turn off phones that Homebase turned on. `HOMEBASE_SIMULATOR` names a stand-in to try it without a Mac.
  - Settings from someone else never belong in the code: no names, projects or addresses of a real person, also not in tests.
  - A new widget needs its name in `store.ts` (`CARDS`) and its code in `web/home.js` (`CARDS`, `CARD_NAMES`, `ABOUT`, `ICONS`). Raise `HOME` in `store.ts` only when saved arrangements must start over.
- `desktop/` is the window, which draws the real claude.ai and Codex pages. After changing `server/` or `desktop/`, the owner presses Restart in Customize.

Check your work with `npm run typecheck` and `npm test`.

Rules that must hold:

- Never write to Claude's or Codex's own files outside `sync.ts`, and never delete a thread.
- Private things live in `~/.homebase`, never in this folder: the repository is public.
- The server listens on this computer and on Tailscale only, and every request needs a sign-in.
- Words on screen are plain and short, in sentence case, with no emoji.
