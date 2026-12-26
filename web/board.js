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

/** The same calendar arrives from every computer, so events are kept once. */
export function mergeEvents(hosts) {
  const events = new Map();
  for (const host of hosts) for (const event of host.calendar?.events ?? []) events.set(event.id, event);
  return [...events.values()];
}

// ---- Sections and tabs
// tabs = { section, at, list: [{ id, hash, section, title, url }], last: { [section]: tab id } }
// A section of "" is Home. `at` is null on the first tab, which is Home or the section's own page.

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
  if (["home", "section"].includes(readHash(hash).name)) return at(tabs.list, null);
  const same = tabs.list.filter((tab) => tab.hash === hash && tabSection(tab, groups, threads) === section);
  const found = same.find((tab) => tab.id === tabs.at) ?? same[0];
  if (found) return at(tabs.list, found.id);
  const tab = { id, hash, section, title: "", url: "" };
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

// ---- Home

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const word = (n) => WORDS[n] ?? String(n);
const big = (text) => text[0].toUpperCase() + text.slice(1);

/** The day in up to three short sentences, only from what is known. The first is what matters most. */
export function brief(threads, events, now, clock) {
  const waits = threads.filter((thread) => thread.state === "needs" || thread.state === "failed");
  const busy = threads.filter((thread) => thread.state === "working");
  const next = events.find((event) => !event.allDay && new Date(event.end) > now);
  const lines = [
    waits.length > 1 ? `${big(word(waits.length))} threads need you.`
    : waits.length ? `${waits[0].title} ${waits[0].state === "needs" ? "is waiting for your answer" : "stopped before it finished"}.`
    : "Nothing is waiting for you.",
  ];
  if (busy.length) {
    const who = [...new Set(busy.map((thread) => thread.provider))].sort().map(big);
    lines.push(`${who.join(" and ")} ${who.length > 1 ? "are" : "is"} working on ${word(busy.length)} ${busy.length > 1 ? "threads" : "thread"}.`);
  }
  if (next) lines.push(`${next.title} ${new Date(next.start) <= now ? "is on now" : `is at ${clock(next.start)}`}.`);
  else if (!busy.length && threads.length) lines.push(`You were last on ${threads[0].title}.`);
  return lines;
}
