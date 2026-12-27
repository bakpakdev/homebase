// One project: its threads on every computer, what Claude and Codex remember, and its place in the sidebar.
import { api, attempt, Button, html, Icon, useEffect, useState } from "/ui.js";
import { PageHead } from "/motion.js";
import { Composer, MemoryFiles, ThreadRow } from "/thread.js";
import { go } from "/app.js";
import { fileProject } from "/sections.js";
import { CrewPopup, MadeCrew, useSubagents } from "/subagents.js";

export function ProjectView({ app, id }) {
  const project = app.allProjects.find((item) => item.key === id);
  const [files, setFiles] = useState(null);
  const [name, setName] = useState(null);
  const crew = useSubagents(app);
  const [open, setOpen] = useState(null);
  const place = project?.places.find((item) => item.host === app.me.id) ?? project?.places[0];
  useEffect(() => {
    if (place) attempt(() => api(`/api/memory?root=${encodeURIComponent(place.root)}`, undefined, place.host)).then((data) => setFiles(data?.files ?? []));
  }, [place?.root]);
  if (!project) return html`<main class="page"><p class="empty">No threads in this project yet</p></main>`;
  const change = (part) => app.save({ projects: { ...app.settings.projects, [id]: { ...app.settings.projects[id], ...part } } });
  const threads = app.threads.filter((thread) => thread.project.key === id);
  const made = crew?.made.filter((item) => item.project?.key === id) ?? [];
  return html`<main class="page">
    <${PageHead} app=${app} title=${project.name}>
      ${name === null
        ? html`<${Button} onClick=${() => setName(project.name)}>Rename<//>`
        : html`<form class="rename" onSubmit=${(event) => { event.preventDefault(); change({ name: name.trim() }); setName(null); }}>
            <input aria-label="Project name" value=${name} onInput=${(event) => setName(event.target.value)} /><button class="button primary"><span>Save</span></button></form>`}
      ${app.settings.groups.length > 0 && html`<select aria-label="Section" value=${app.settings.groups.find((group) => group.projects.includes(id))?.id ?? ""}
        onChange=${(event) => fileProject(app, id, event.target.value)}><option value="">No section</option>
        ${app.settings.groups.map((group) => html`<option key=${group.id} value=${group.id}>${group.name}</option>`)}</select>`}
      <${Button} icon="pin" aria-pressed=${project.pinned} onClick=${() => change({ pinned: !project.pinned })}>${project.pinned ? "Unpin" : "Pin"}<//>
      <${Button} onClick=${() => { change({ hidden: !project.hidden }); if (!project.hidden) go("home"); }}>${project.hidden ? "Show in lists" : "Hide"}<//>
    <//>
    <ul class="places">${project.places.map((item) => html`<li key=${item.host}><${Icon} name="monitor" /><b>${item.hostName}</b><span class="muted">${item.root}</span></li>`)}</ul>
    <div class="grid">
      <section class="card" style=${{ "--width": 8 }}><header><h2>Threads</h2></header>
        <${Composer} app=${app} fresh project=${id} onSent=${(host, thread, who) => go("thread", host, thread, who)} />
        <ul class="rows">${threads.map((thread) => html`<li key=${thread.id}><${ThreadRow} thread=${thread} /></li>`)}</ul></section>
      <section class="card" style=${{ "--width": 4 }}><header><h2>Memory</h2></header>${files === null ? html`<p class="muted">Opening</p>` : html`<${MemoryFiles} files=${files} />`}</section>
      ${made.length > 0 && html`<section class="card" style=${{ "--width": 12 }}><header><h2>Subagents</h2></header><${MadeCrew} list=${made} onOpen=${setOpen} /></section>`}
    </div>
    <${CrewPopup} app=${app} crew=${crew} open=${open} setOpen=${setOpen} />
  </main>`;
}
