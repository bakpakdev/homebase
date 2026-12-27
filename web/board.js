// Puts the threads of every computer into one list and one set of projects. No screen code here.

/** One row per thread. A thread that was copied to both computers shows once, where it is newest. */
export function mergeThreads(hosts, pinned = []) {
  const byId = new Map();
  for (const host of hosts) {
    for (const thread of host.threads ?? []) {
      const mine = { ...thread, host: host.id, hostName: host.name, places: [host.name] };
      const old = byId.get(thread.id);
      if (!old) byId.set(thread.id, mine);
      else {
        const busy = (item) => item.state !== "idle";
        const better = busy(mine) !== busy(old) ? busy(mine) : mine.lastActivityAt > old.lastActivityAt;
        byId.set(thread.id, { ...(better ? mine : old), places: [...old.places, host.name] });
      }
    }
  }
  return [...byId.values()]
    .map((thread) => ({ ...thread, pinned: pinned.includes(thread.id) }))
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

export function groupProjects(threads, changes = {}) {
  const projects = new Map();
  for (const thread of threads) {
    const { key, name, root } = thread.project;
    const change = changes[key] ?? {};
    let project = projects.get(key);
    if (!project) {
      project = {
        key, name: change.name || name, pinned: !!change.pinned, hidden: !!change.hidden,
        places: [], threads: 0, working: 0, needs: 0, lastActivityAt: thread.lastActivityAt,
      };
      projects.set(key, project);
    }
    if (!project.places.some((place) => place.host === thread.host))
      project.places.push({ host: thread.host, hostName: thread.hostName, root, ready: thread.hasFolder });
    project.threads += 1;
    if (thread.state === "working") project.working += 1;
    if (thread.state === "needs" || thread.state === "failed") project.needs += 1;
    if (thread.lastActivityAt > project.lastActivityAt) project.lastActivityAt = thread.lastActivityAt;
  }
  return [...projects.values()].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActivityAt.localeCompare(a.lastActivityAt),
  );
}

/** Subagents of the threads on screen, newest first. A copied thread brings copies of its subagents, which count once. */
export function mergeSubagents(lists, threads) {
  const byThread = new Map(threads.map((thread) => [thread.id, thread]));
  const byId = new Map();
  for (const { host, items } of lists)
    for (const item of items) {
      const parent = byThread.get(item.thread);
      const old = byId.get(item.id);
      if (parent && (!old || item.lastAt > old.lastAt)) byId.set(item.id, { ...item, host, parent });
    }
  return [...byId.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

const JOB_WORDS = {
  guard: /secur|vulnerab|permission|secrets?\b|privacy/i,
  tester: /\btest|\bqa\b|verif|reproduc|\btry\b/i,
  reviewer: /review|audit|\bcheck|critique|proofread|\bjudge/i,
  builder: /\bfix|\bbuild|implement|\badd\b|create|refactor|\bupdate|migrat|repair|\bchange|remove|install|\bcode\b(?!.?review)|worker|\bmake\b|\bset up/i,
  designer: /design|\bui\b|\bux\b|\bstyl|\bcss\b|layout|\bicons?\b|\blogo|animat/i,
  writer: /\bwrit|\bdocs?\b|document|readme|\bdraft|translat|caption|\bcopy\b/i,
  analyst: /\bdata|\bsql\b|metric|analy[sz]|revenue|\bnumbers?\b|\bchart|statistic/i,
  surfer: /\bweb\b|web-|fetch|brows|online|website/i,
  planner: /\bplan|architect|roadmap|strateg|outline/i,
  scout: /\bfind|search|\blook|explor|research|\bread|inspect|investigat|compar|locate|\bmap\b|\bscan|gather|\bdebug/i,
};
/** What a subagent is for, from its kind, or else from the first word in its task that says so. */
export function jobOf({ kind, task }) {
  // A security check is that first of all, whatever else the words say.
  const first = (text) => JOB_WORDS.guard.test(text) ? "guard" : Object.entries(JOB_WORDS).map(([job, words]) => [job, text.search(words)]).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1])[0]?.[0];
  return (["general-purpose", "default", "worker"].includes(kind) ? null : first(kind)) ?? first(task) ?? (kind === "worker" ? "builder" : "helper");
}

/** The same calendar arrives from every computer, so events are kept once. */
export function mergeEvents(hosts) {
  const events = new Map();
  for (const host of hosts) for (const event of host.calendar?.events ?? []) events.set(event.id, event);
  return [...events.values()];
}

/** Important emails, newest first. With two computers linked, only one of them looks. */
export function mergeMail(hosts) {
  const items = new Map();
  for (const host of hosts) for (const item of host.mail?.items ?? []) items.set(`${item.section} ${item.id}`, item);
  return [...items.values()].sort((a, b) => b.at.localeCompare(a.at));
}

// ---- Sections and tabs
// tabs = { section, at, list: [{ id, hash, section, title, url }], last: { [section]: tab id } }
// A section of "" is Home. It shows no tabs: one page at a time, and Claude or Codex pages wait out of sight.
// `at` is null on the first tab, which is Home or the section's own page.

export const readHash = (hash) => {
  const [name, ...args] = (hash || "").replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  return { name: name || "home", args };
};

/** The section a page belongs to, or null when it can be open anywhere. */
export function sectionOf(hash, groups, threads) {
  const { name, args } = readHash(hash);
  const holds = (list, key) => groups.find((group) => group[list].includes(key))?.id ?? "";
  if (name === "home") return "";
  if (name === "section") return groups.some((group) => group.id === args[0]) ? args[0] : "";
  if (name === "project" || (name === "new" && args[0])) return holds("projects", args[0]);
  if (name === "thread") {
    const thread = threads.find((item) => item.id === args[1]);
    return thread ? holds("projects", thread.project.key) : null;
  }
  if (name === "claude" && args[0]) return holds("pins", args[0]) || null;
  return null;
}

/** Where a tab shows now. Moving a project to another section takes its tabs along. */
export const tabSection = (tab, groups, threads) =>
  sectionOf(tab.hash, groups, threads) ?? (groups.some((group) => group.id === tab.section) ? tab.section : "");

export function openTab(tabs, hash, { groups, threads, id }) {
  const section = sectionOf(hash, groups, threads) ?? (groups.some((group) => group.id === tabs.section) ? tabs.section : "");
  const at = (list, tab) => ({ list, section, at: tab, last: { ...tabs.last, [section]: tab } });
  const { name } = readHash(hash);
  if (["home", "section"].includes(name)) return at(tabs.list, null);
  const same = tabs.list.filter((tab) => tab.hash === hash && tabSection(tab, groups, threads) === section);
  const found = same.find((tab) => tab.id === tabs.at) ?? same[0];
  if (found) return at(tabs.list, found.id);
  if (name === "side") return at(tabs.list, null);
  const tab = { id, hash, section, title: "", url: "" };
  if (!section) {
    const old = tabs.list.filter((item) => tabSection(item, groups, threads) === "");
    const kept = old.filter((item) => ["claude", "codex"].includes(readHash(item.hash).name)).slice(-3);
    return at([...tabs.list.filter((item) => !old.includes(item) || kept.includes(item)), tab], id);
  }
  // An empty new tab turns into whatever is opened from it.
  const empty = tabs.list.findIndex((item) => item.id === tabs.at && item.hash === "#/new");
  return at(empty < 0 ? [...tabs.list, tab] : tabs.list.with(empty, tab), id);
}

/** Takes a tab away. `next` is the tab to go to when it was the open one; null means the first tab. */
export function closeTab(tabs, id, { groups, threads }) {
  const here = tabs.list.filter((tab) => tabSection(tab, groups, threads) === tabs.section);
  const at = here.findIndex((tab) => tab.id === id);
  const next = tabs.at === id ? (here[at + 1] ?? here[at - 1] ?? null) : undefined;
  return { next, tabs: { ...tabs, list: tabs.list.filter((tab) => tab.id !== id), ...(next === undefined ? {} : { at: next?.id ?? null }) } };
}

export function moveTab(tabs, id, before) {
  const from = tabs.list.findIndex((tab) => tab.id === id);
  const to = tabs.list.findIndex((tab) => tab.id === before);
  if (from < 0 || to < 0 || from === to) return tabs;
  const list = tabs.list.toSpliced(from, 1);
  return { ...tabs, list: list.toSpliced(to, 0, tabs.list[from]) };
}

// ---- Screens next to each other
// A tab with several screens has `panes`: [{ id, hash, title, url }]. An empty hash is a screen you still have to pick.

export const MOST = 6;

/** Puts another screen next to the open one. */
export function addPane(tabs, root, id) {
  const open = tabs.list.find((tab) => tab.id === tabs.at);
  const empty = { id, hash: "", title: "", url: "" };
  if (open?.panes) return open.panes.length >= MOST ? tabs : withPanes(tabs, open.id, [...open.panes, empty]);
  // The first screen keeps its id, so a Claude or Codex page in it stays as it is.
  const first = open ?? { id: `${id}a`, hash: root, title: "", url: "" };
  const tab = { id: first.id, hash: `#/side/${first.id}`, section: tabs.section, title: "", url: "", panes: [{ id: first.id, hash: first.hash, title: first.title, url: first.url }, empty] };
  const list = open ? tabs.list.map((item) => (item === open ? tab : item)) : [...tabs.list, tab];
  return { ...tabs, list, at: tab.id, last: { ...tabs.last, [tabs.section]: tab.id } };
}

const withPanes = (tabs, id, panes) => ({ ...tabs, list: tabs.list.map((tab) => (tab.id === id ? { ...tab, panes } : tab)) });

export const setPane = (tabs, id, part) => {
  const tab = tabs.list.find((item) => item.panes?.some((pane) => pane.id === id));
  return tab ? withPanes(tabs, tab.id, tab.panes.map((pane) => (pane.id === id ? { ...pane, ...part } : pane))) : tabs;
};

/** Takes one screen away. The last one left becomes an ordinary tab again. */
export function closePane(tabs, id) {
  const tab = tabs.list.find((item) => item.panes?.some((pane) => pane.id === id));
  if (!tab) return tabs;
  const panes = tab.panes.filter((pane) => pane.id !== id);
  if (panes.length > 1) return withPanes(tabs, tab.id, panes);
  const { hash, ...rest } = panes[0];
  const root = !hash || ["home", "section"].includes(readHash(hash).name);
  const left = root ? null : { ...rest, hash, section: tab.section };
  const list = tabs.list.flatMap((item) => (item === tab ? (left ? [left] : []) : [item]));
  return { ...tabs, list, at: tabs.at === tab.id ? (left?.id ?? null) : tabs.at };
}

export const COLORS = ["#3f7d5a", "#2f6f8f", "#4f63b8", "#a2563f", "#a07a1f", "#96456e", "#5c6470"];
/** A section's color. Until you pick one it goes by its place in the list, starting after Home's green. */
export const colorOf = (groups, group) => group.color ?? COLORS[(groups.indexOf(group) + 1) % COLORS.length];

/** How earnings are going: the last seven whole days next to the seven before. Today is left out, because it is not over. */
export function moodOf(days) {
  const week = (back) => days.slice(-8 - back, -1 - back).reduce((sum, value) => sum + Math.max(0, value), 0);
  const [now, before] = [week(0), week(7)];
  if (!now && !before) return "quiet";
  return now > before * 1.1 ? "up" : now < before * 0.9 ? "down" : "steady";
}

/** The app as one section sees it: its own threads, projects, events and earnings. Without a section, everything. */
export function narrow(app, group) {
  if (!group) return app;
  const words = (group.words ?? "").toLowerCase().split(",").map((word) => word.trim()).filter(Boolean);
  return {
    ...app,
    threads: app.threads.filter((thread) => group.projects.includes(thread.project.key)),
    projects: app.projects.filter((project) => group.projects.includes(project.key)),
    pins: app.pins.filter((pin) => group.pins.includes(pin.url)),
    mail: app.mail.filter((item) => item.section === group.id),
    events: words.length ? app.events.filter((event) => words.some((word) => event.title.toLowerCase().includes(word))) : app.events,
    me: { ...app.me, proceeds: narrowProceeds(app.me.proceeds, group) },
  };
}

const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The Superwall apps of a section. Until you pick them, the ones that share its name. */
export const earnersOf = (group, apps) => group.apps ?? apps.filter((app) => plain(app.name) === plain(group.name)).map((app) => app.id);

/** One period with only these apps in it, added up again. */
export function pickApps(period, ids) {
  const apps = period.apps.filter((app) => ids.includes(app.id));
  const all = (key) => apps.reduce((sum, app) => sum + app[key], 0);
  return { ...period, apps, ...Object.fromEntries(["total", "before", "users", "usersBefore", "sales", "salesBefore"].map((key) => [key, all(key)])),
    days: period.days.map((_, at) => apps.reduce((sum, app) => sum + (app.days[at] ?? 0), 0)) };
}

function narrowProceeds(proceeds, group) {
  if (!proceeds.periods) return proceeds;
  const ids = earnersOf(group, proceeds.periods.month.apps);
  if (!ids.length) return { periods: null, message: null, choose: true };
  return { ...proceeds, activity: proceeds.activity.filter((sale) => ids.includes(sale.app)),
    periods: Object.fromEntries(Object.entries(proceeds.periods).map(([name, period]) => [name, pickApps(period, ids)])) };
}

// ---- Calendar

/** Where each timed event goes in one day's column: hours from midnight, and side by side when they overlap. */
export function layDay(events, day) {
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  const hour = (date) => date.getHours() + date.getMinutes() / 60;
  const placed = events.filter((event) => !event.allDay).map((event) => {
    const from = new Date(event.start), to = new Date(event.end);
    const start = Math.min(23.5, from < midnight ? 0 : hour(from));
    // Even a short event needs room for its name.
    return { event, start, end: Math.max(start + 0.5, to >= next ? 24 : hour(to)) };
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  let lanes = [], together = [];
  const settle = () => { for (const item of together) item.lanes = lanes.length; lanes = []; together = []; };
  for (const item of placed) {
    if (lanes.every((end) => end <= item.start)) settle();
    const free = lanes.findIndex((end) => end <= item.start);
    item.lane = free < 0 ? lanes.length : free;
    lanes[item.lane] = item.end;
    together.push(item);
  }
  settle();
  return placed;
}

/** The same event has the same color every week. */
export const tintOf = (title) => [...title].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) >>> 0, 7) % 7;

// ---- Home

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const word = (n) => WORDS[n] ?? String(n);
const big = (text) => text[0].toUpperCase() + text.slice(1);

const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const daysAhead = (event, now) => Math.round((midnight(new Date(event.start)) - midnight(now)) / 86_400_000);
/** The next meetings, up to a week ahead. */
export const comingUp = (events, now) =>
  events.filter((event) => !event.allDay && new Date(event.end) > now && daysAhead(event, now) < 7).sort((a, b) => a.start.localeCompare(b.start));

/** Chats with the assistant on Home are not work to keep an eye on. */
export const isWork = (thread) => thread.project.key !== "name:homebase assistant";
export const isWaiting = (thread) => thread.state === "needs" || thread.state === "failed";

/** Everything new, by section: for "See more" on Home. Meetings are for all of them together. */
export function updates(app, now) {
  const threads = app.threads.filter((thread) => isWork(thread) && (thread.state !== "idle" || now - new Date(thread.lastActivityAt) < 2 * 86_400_000));
  const apps = app.me.proceeds.periods?.month.apps ?? [];
  const taken = { projects: new Set(), apps: new Set(), mail: new Set() };
  const part = (id, name, mine, own, letters) => ({
    id, name, apps: own, mail: letters,
    threads: mine.toSorted((a, b) => Number(isWaiting(b)) - Number(isWaiting(a))),
  });
  const parts = app.settings.groups.map((group) => {
    const ids = earnersOf(group, apps);
    const letters = app.mail.filter((item) => item.section === group.id);
    group.projects.forEach((key) => taken.projects.add(key));
    ids.forEach((id) => taken.apps.add(id));
    letters.forEach((item) => taken.mail.add(item.id));
    return part(group.id, group.name, threads.filter((thread) => group.projects.includes(thread.project.key)), apps.filter((item) => ids.includes(item.id)), letters);
  });
  parts.push(part("", "Everything else", threads.filter((thread) => !taken.projects.has(thread.project.key)), apps.filter((item) => !taken.apps.has(item.id)), app.mail.filter((item) => item.section === "home" && !taken.mail.has(item.id))));
  return { meetings: comingUp(app.events, now), parts: parts.filter((item) => item.apps.length + item.mail.length + item.threads.length) };
}

/** The day in a few short sentences, only from what is known. The first is what matters most. */
export function brief(all, events, now, clock, mail = []) {
  const threads = all.filter(isWork);
  const waits = threads.filter(isWaiting);
  const busy = threads.filter((thread) => thread.state === "working");
  const next = events.find((event) => !event.allDay && new Date(event.end) > now);
  const letters = mail.length > 1 ? `${big(word(mail.length))} important emails, the newest from ${mail[0].from}` : `${mail[0]?.from} sent you an important email`;
  const lines = [
    waits.length > 1 ? `${big(word(waits.length))} threads need you.`
    : waits.length ? `${waits[0].title} ${waits[0].state === "needs" ? "is waiting for your answer" : "stopped before it finished"}.`
    : mail.length ? `${letters}.`
    : "Nothing is waiting for you.",
  ];
  if (waits.length && mail.length) lines.push(`${letters}.`);
  if (busy.length) {
    const who = [...new Set(busy.map((thread) => thread.provider))].sort().map(big);
    lines.push(`${who.join(" and ")} ${who.length > 1 ? "are" : "is"} working on ${word(busy.length)} ${busy.length > 1 ? "threads" : "thread"}.`);
  }
  if (next) {
    const [start, days] = [new Date(next.start), daysAhead(next, now)];
    const day = days < 1 ? "" : days === 1 ? "tomorrow " : `on ${start.toLocaleDateString([], { weekday: "long" })} `;
    lines.push(`${next.title} ${start <= now ? "is on now" : `is ${day}at ${clock(next.start)}`}.`);
  }
  else if (!busy.length && !mail.length && threads.length) lines.push(`You were last on ${threads[0].title}.`);
  return lines;
}
