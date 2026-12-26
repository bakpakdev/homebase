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
