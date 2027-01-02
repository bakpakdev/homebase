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

/**
 * Subagents that work for these projects, newest first. A copied thread brings copies of its subagents, which count once.
 * A thread can start in another folder, so a subagent belongs to the project it was made in, or else where its files are.
 */
export function mergeSubagents(lists, threads, projects) {
  const byThread = new Map(threads.map((thread) => [thread.id, thread]));
  const byId = new Map();
  for (const { host, items } of lists)
    for (const item of items) {
      const parent = byThread.get(item.thread);
      const old = byId.get(item.id);
      if (parent && (!old || item.lastAt > old.lastAt)) byId.set(item.id, { ...item, host, parent });
    }
  // One in an online thread reported itself. Its thread is not here, so it gets a stand-in.
  for (const { host, online } of lists)
    for (const item of online?.items ?? []) {
      const project = projects.find(({ key }) => key === item.project);
      const old = byId.get(item.id);
      if (project && (!old || item.lastAt > old.lastAt))
        byId.set(item.id, { ...item, host, online: true, task: "In your Claude project", thread: `online ${project.key}`, parent: { id: `online ${project.key}`, provider: "claude", title: "Your online thread", project, online: true } });
    }
  const all = [...byId.values()];
  const homes = new Map();
  for (const { made } of lists) for (const one of made ?? []) if (one.project) {
    const id = `${one.provider} ${one.name}`;
    homes.set(id, (homes.get(id) ?? new Set()).add(one.project));
  }
  const known = new Set([...threads.map((thread) => thread.project.key), ...all.filter((item) => item.online).map((item) => item.project)]);
  const madeIn = (item) => {
    const keys = homes.get(`${item.provider} ${item.kind}`);
    return keys?.has(item.parent.project.key) ? item.parent.project.key : keys?.size === 1 ? [...keys][0] : undefined;
  };
  // The others of the same thread go along when nothing says where they belong.
  const together = new Map();
  for (const item of all) { const key = madeIn(item); if (key) together.set(item.thread, key); }
  const home = (item) => [madeIn(item), item.project, together.get(item.thread)].find((key) => known.has(key)) ?? item.parent.project.key;
  return all.map((item) => ({ ...item, project: projects.find((project) => project.key === home(item)) }))
    .filter((item) => item.project)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/**
 * Everyone who can be in the office: the subagents you made, and what is known of the ones that had a job.
 * One you made is always there, and while it works it is shown as that job.
 */
export function crewOf(lists, items, projects) {
  const made = new Map();
  for (const { host, made: mine } of lists)
    for (const one of mine ?? []) {
      const project = projects.find((item) => item.key === one.project);
      const id = `made ${one.provider} ${one.project} ${one.name}`;
      if ((project || one.project === null) && !made.has(id)) made.set(id, { id, host, provider: one.provider, kind: one.name, task: one.about, about: one.about, project, state: "ready", made: true });
    }
  const all = [...made.values()];
  const free = new Set(all);
  /** The one from the project itself comes before one that works everywhere. */
  const whose = (item) => {
    const same = all.filter((one) => one.provider === item.provider && one.kind === item.kind && (!one.project || one.project.key === item.project.key));
    return same.find((one) => one.project) ?? same[0];
  };
  const jobs = items.map((item) => ({ item, own: whose(item) }));
  const working = jobs.filter(({ item }) => item.state === "working").map(({ item, own }) => {
    // It keeps its own place, so the same figure gets up and walks to a desk. A second one at the same time is a new figure.
    const seat = own && free.delete(own) ? own.id : item.id;
    return { ...item, seat, open: item };
  });
  return {
    working,
    ready: [...free].map((one) => ({ ...one, seat: one.id, open: one })),
    resting: jobs.filter(({ item, own }) => item.state !== "working" && !own).map(({ item }) => ({ ...item, seat: item.id, open: item })),
    made: all.map((one) => ({ ...one, state: free.has(one) ? "ready" : "working", jobs: jobs.filter(({ own }) => own === one).map(({ item }) => item) })),
  };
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
  if (name === "home" || (name === "threads" && ["at", "terminal"].includes(args[0]))) return "";
  if (name === "section" || (name === "subagents" && args[0])) return groups.some((group) => group.id === args[0]) ? args[0] : "";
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
  // A new tab goes away when what you pick in it was already open.
  if (found) return at(tabs.list.filter((tab) => tab === found || tab.id !== tabs.at || tab.hash !== "#/open"), found.id);
  if (name === "side") return at(tabs.list, null);
  const tab = { id, hash, section, title: "", url: "" };
  if (!section) {
    const old = tabs.list.filter((item) => tabSection(item, groups, threads) === "");
    const kept = old.filter((item) => ["claude", "codex", "ai"].includes(readHash(item.hash).name)).slice(-3);
    return at([...tabs.list.filter((item) => !old.includes(item) || kept.includes(item)), tab], id);
  }
  // An empty new tab turns into whatever is opened from it.
  const empty = tabs.list.findIndex((item) => item.id === tabs.at && ["#/new", "#/threads", "#/open"].includes(item.hash));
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

/** The pages every project has, in order: address, name and icon. The other tabs are the ones you open with the plus. */
export const ownTabs = (group, earns = false, phone = false) => [
  [`#/section/${group.id}`, "Overview", "layers"],
  [`#/subagents/${group.id}`, "Subagents", "branch"],
  ["#/calendar", "Calendar", "calendar"],
  ...(earns ? [["#/proceeds", "Proceeds", "chart"]] : []),
  ["#/files", "Files", "file"],
  ...(phone ? [["#/simulator", "Simulator", "phone"]] : []),
];
/** The apps to pick from, this project's first. Of an app that is on the Mac more than once, only the main one, which comes first. */
export function appsFor(apps, projects) {
  const main = apps.filter((app, at) => apps.findIndex((one) => one.name === app.name && one.key === app.key) === at);
  return projects ? [...main.filter((app) => projects.includes(app.key)), ...main.filter((app) => !projects.includes(app.key))] : main;
}
/** The computer that runs the iPhone simulator: this one, or else a Mac you linked. */
export const phoneHost = (hosts, me) => { const macs = hosts.filter((host) => host.simulator || host.platform === "darwin"); return macs.find((host) => host.id === me) ?? macs.find((host) => host.online) ?? macs[0]; };

/** The same address once more, for a second tab with the same AI. A number at the end tells them apart. */
export function another(list, hash) {
  const { name, args } = readHash(hash);
  const place = name === "ai" || name === "terminal" ? (name === "ai" ? 2 : 1) : 1;
  let next = hash;
  for (let n = 2; list.some((tab) => tab.hash === next); n++) next = `#/${[name, ...Array.from({ length: place }, (_, at) => args[at] ?? ""), String(n)].map(encodeURIComponent).join("/")}`;
  return next;
}

/** Links a page on Claude or Codex to a project. A page belongs to one project only. */
export function withPage({ groups, pins }, id, which, url) {
  const name = groups.find((group) => group.id === id)?.name ?? "";
  if (which === "codex") return { pins, groups: groups.map((group) => (group.id === id ? { ...group, codex: url } : group)) };
  return {
    pins: pins.some((pin) => pin.url === url) ? pins : [...pins, { name, url }],
    groups: groups.map((group) => { const rest = group.pins.filter((pin) => pin !== url); return { ...group, pins: group.id === id ? [url, ...rest] : rest }; }),
  };
}
/** Whether an address is a project's page, and not a chat or a start page. */
export const isProjectPage = (which, url = "") => (which === "claude" ? /^https:\/\/claude\.ai\/(code\/)?projects?\/[\w-]{8,}/ : /^https:\/\/chatgpt\.com\/g\/g-p-[\w-]+\/project/).test(url);

// ---- To-dos

/** The lists of these projects as one: what is open, the newest first, and what is finished. */
export function todosOf(todos, groups) {
  const mine = todos.filter((item) => groups.some((group) => group.id === item.group));
  return { open: mine.filter((item) => !item.done).toSorted((a, b) => b.at - a.at), done: mine.filter((item) => item.done).toSorted((a, b) => b.changed - a.changed) };
}

// ---- The Threads page
// Everything on it has an address of its own, so opening a chat keeps the list in sight. A `seat` is that address
// without its front: "" for something new, "all", "at/<computer>/<thread>/<who>" or "terminal/<id>".

export const seatOf = (thread) => ["at", thread.host, thread.id, thread.provider].map(encodeURIComponent).join("/");
export const deskHash = (seat) => (seat ? `#/threads/${seat}` : "#/threads");
export const isDesk = ({ name, args }) => name === "threads" || name === "thread" || (["new", "terminal"].includes(name) && !args.length);

export function readDesk({ name, args }) {
  if (name === "thread") return readDesk({ name: "threads", args: ["at", ...args] });
  const [what, ...rest] = name === "threads" ? args : [];
  if (what === "all") return { kind: "all", seat: "all" };
  if (what === "terminal" && rest[0]) return { kind: "terminal", id: rest[0], seat: `terminal/${rest[0]}` };
  if (what === "at" && rest[1]) return { kind: "thread", host: rest[0], id: rest[1], provider: rest[2], seat: seatOf({ host: rest[0], id: rest[1], provider: rest[2] }) };
  return { kind: "new", seat: "" };
}

/** What stands next to `seat`. A terminal that is closed is not there any more. */
export function besideOf(beside, seat, terminals) {
  const next = beside[seat] ?? "";
  return next.startsWith("terminal/") && !terminals?.some((item) => `terminal/${item.id}` === next) ? "" : next;
}

/** The seats in the list on the left: what is open now, what you pinned and the newest of the rest. The one you are in is always there. */
export function listDesk(threads, terminals, seat, most = 12) {
  const busy = (thread) => thread.state !== "idle" && thread.state !== "done";
  const waits = (thread) => Number(thread.state === "needs" || thread.state === "failed");
  const now = threads.filter(busy).toSorted((a, b) => waits(b) - waits(a)).map(seatOf);
  const rest = threads.filter((thread) => !busy(thread));
  const pinned = rest.filter((thread) => thread.pinned).map(seatOf);
  const recent = rest.filter((thread) => !thread.pinned).map(seatOf);
  const shown = recent.slice(0, most);
  if (recent.includes(seat) && !shown.includes(seat)) shown.unshift(seat);
  return { now: [...now, ...terminals.toReversed().map((item) => `terminal/${item.id}`)], pinned, recent: shown };
}

/** The project a folder on this computer is in: the closest one around it. */
export function folderOf(projects, cwd, host) {
  const inside = (root) => cwd === root || cwd.startsWith(root.endsWith("/") || root.endsWith("\\") ? root : `${root}${root.includes("\\") ? "\\" : "/"}`);
  let best = null, length = 0;
  for (const project of projects) for (const place of project.places)
    if (place.host === host && place.root.length > length && inside(place.root)) { best = project; length = place.root.length; }
  return best;
}

// ---- Picking a model and a folder

/** The models to pick from, and which one is `own`: what you get without picking. That is your usual one, or in a thread the one it used `last`. */
export function modelChoices(models, last) {
  const own = last ? models.find((item) => last.model && [item.id, item.full].includes(last.model)) : models.find((item) => item.usual);
  if (own) return { list: models, own };
  // A model that is not in the list, or a computer with an older Homebase that does not say.
  const other = { id: "", name: last ? last.model || "Same model" : "Usual model" };
  return { list: [other, ...models], own: other };
}

const EFFORTS = { xhigh: "Extra high" };
export const effortName = (id) => EFFORTS[id] ?? id[0].toUpperCase() + id.slice(1);
/** How hard a model thinks: what you picked, else what the thread did last, else what the model does by itself. Only what this model can do. */
export const effortOf = (model, picked, last) => [picked, last?.effort, model.effort].find((id) => id && model.efforts?.includes(id)) ?? "";

/** The home folder as ~, so what is different about a path stays in sight. */
export const shortPath = (root) => root.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[a-z]:\\Users\\[^\\]+)(?=[\\/]|$)/i, "~");

/** The folders that fit what was typed, the first few only, and the path when a full one was typed. */
export function findFolders(places, text, most = 6) {
  const typed = text.trim().replace(/^(["'])(.*)\1$/, "$2");
  const path = /^(\/|[a-z]:[\\/]|\\\\)./i.test(typed) ? typed.replace(/(?<=[^:\\/])[\\/]+$/, "") : "";
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const named = (place) => words.every((word) => place.name.toLowerCase().includes(word));
  const fits = places.filter((place) => (path ? place.root.toLowerCase().startsWith(path.toLowerCase()) : words.every((word) => `${place.name} ${shortPath(place.root)}`.toLowerCase().includes(word))))
    .toSorted((a, b) => Number(named(b)) - Number(named(a)));
  return { path: fits.some((place) => place.root === path) ? "" : path, found: fits.slice(0, most), more: Math.max(0, fits.length - most) };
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

/** Whether anything is connected that knows what your apps earn. */
export const earning = ({ me, settings }) => !!(me.proceeds.superwall || me.proceeds.periods || settings.stripe?.length);

/** The app as one section sees it: its own threads, projects, events and earnings. Without a section, everything. */
const SMALL_WORDS = ["the", "and", "for", "app", "apps", "my", "a", "of"];
/** A section without projects gets the ones that share its name, so it is not empty before you pick any. The same goes for its claude.ai projects. */
export function withProjects(groups, projects, pins = []) {
  const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word && !SMALL_WORDS.includes(word));
  const same = (one, two) => {
    const [a, b] = [wordsOf(one), wordsOf(two)];
    const holds = (few, many) => few.length > 0 && few.every((word) => many.includes(word));
    // "trailnotes" is also "notes-for-the-trail".
    const glued = (joined, parts) => joined.length === 1 && parts.length > 1 && parts.every((word) => joined[0].includes(word)) && parts.join("").length === joined[0].length;
    return holds(a, b) || holds(b, a) || glued(a, b) || glued(b, a);
  };
  const fill = (groups, field, choices) => {
    const taken = new Set(groups.flatMap((group) => group[field]));
    return groups.map((group) => {
      if (group[field].length) return group;
      const found = choices.filter(({ id, name }) => !taken.has(id) && same(group.name, name)).map(({ id }) => id);
      found.forEach((id) => taken.add(id));
      return found.length ? { ...group, [field]: found } : group;
    });
  };
  const own = projects.filter((project) => !project.hidden).map(({ key, name }) => ({ id: key, name }));
  return fill(fill(groups, "projects", own), "pins", pins.map(({ url, name }) => ({ id: url, name })));
}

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
/** The Superwall apps and Stripe accounts of a section. Until you pick them, the ones that share its name. */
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
