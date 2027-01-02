// The to-do list of a project: what you write in it, and what Claude finds in your chats. On Home it is all projects together.
import { api, attempt, Button, html, Icon, useState } from "/ui.js";
import { colorOf, todosOf } from "/board.js";

const NAMES = { claude: "Claude", codex: "Codex" };

function Row({ app, item, home }) {
  const [text, setText] = useState(null);
  const change = async (part) => { await attempt(() => api("/api/todo", { id: item.id, ...part })); await app.load(); };
  const keep = () => {
    const words = text?.trim();
    setText(null);
    if (words && words !== item.text) change({ text: words });
  };
  const thread = item.from && app.allThreads.find((one) => one.id === item.from.id);
  const from = item.by !== "you" && `${NAMES[item.by]}${item.from ? `, ${item.from.title}` : ""}`;
  const group = home && app.settings.groups.find((one) => one.id === item.group);
  return html`<li data-done=${item.done} style=${group && { "--accent": colorOf(app.settings.groups, group) }}>
    <input type="checkbox" aria-label=${item.text} checked=${item.done} onChange=${(event) => change({ done: event.target.checked })} />
    <div>${text === null ? html`<button type="button" class="words" title="Change the words" onClick=${() => setText(item.text)}>${item.text}</button>`
      : html`<input class="edit" aria-label="Change this to-do" maxlength="200" value=${text} ref=${(box) => { if (box && !box.dataset.on) { box.dataset.on = "1"; box.focus(); } }} onInput=${(event) => setText(event.target.value)} onBlur=${keep}
          onKeyDown=${(event) => { if (event.key === "Enter" && !event.isComposing) event.target.blur(); if (event.key === "Escape") setText(null); }} />`}
      ${(group || from || item.ended) && html`<small>${group && html`<a href=${`#/section/${group.id}`}><i></i>${group.name}</a>`}
        ${from && (thread ? html`<a href=${`#/thread/${thread.host}/${thread.id}/${thread.provider}`} title="Open the chat it comes from">From ${from}</a>` : html`<span>From ${from}</span>`)}
        ${item.done && item.ended && html`<span>Checked off by Claude</span>`}</small>`}</div>
    <${Button} quiet icon="close" label="Remove" onClick=${() => change({ gone: true })} /></li>`;
}

export function Todos({ app }) {
  const { section, settings } = app;
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const { open, done } = todosOf(app.state.todos ?? [], section ? [section] : settings.groups);
  const into = section?.id ?? (settings.groups.some((group) => group.id === to) ? to : settings.groups[0]?.id);
  if (!into) return html`<p class="muted">Every project has its own list. Make a project first</p><div class="actions left"><${Button} icon="plus" onClick=${() => app.popup("section")}>New project<//></div>`;
  const add = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const made = await attempt(() => api("/api/todos", { group: into, text }));
    if (made) { setText(""); await app.load(); }
    setBusy(false);
  };
  const clear = () => attempt(async () => { for (const item of done) await api("/api/todo", { id: item.id, gone: true }); await app.load(); });
  const on = section && section.todos !== false;
  const ready = app.hosts.some((host) => host.online && host.tools?.claude.ready);
  return html`<div class="todos">
    <form class="ask-bar" onSubmit=${add}><${Icon} name="plus" /><input aria-label="Add a to-do" placeholder="Add a to-do" maxlength="200" value=${text} onInput=${(event) => setText(event.target.value)} />
      ${!section && html`<select aria-label="Project" value=${into} onChange=${(event) => setTo(event.target.value)}>${settings.groups.map((group) => html`<option key=${group.id} value=${group.id}>${group.name}</option>`)}</select>`}
      ${text.trim() && html`<button class="button primary"><span>Add</span></button>`}</form>
    ${open.length > 0 ? html`<ul>${open.map((item) => html`<${Row} key=${item.id} app=${app} item=${item} home=${!section} />`)}</ul>` : html`<p class="empty">${done.length ? "All done" : "Nothing to do yet"}</p>`}
    ${done.length > 0 && html`<details><summary>${done.length} finished</summary><ul>${done.slice(0, 50).map((item) => html`<${Row} key=${item.id} app=${app} item=${item} home=${!section} />`)}</ul>
      <div class="actions left"><${Button} quiet onClick=${clear}>Clear finished<//></div></details>`}
    ${section && html`<label class="toggle"><span>Let Claude add to-dos<small>${!on ? "Only you add to this list" : !ready ? "Sign in to Claude on your computer to use this"
        : app.state.todoProblem || (section.projects.length ? "From this project's chats on your computers. Uses a little of your Claude plan" : "Pick this project's folder first, so Claude knows which chats belong to it")}</small></span>
      <input type="checkbox" role="switch" checked=${on} onChange=${(event) => app.save({ groups: settings.groups.map((group) => (group.id === section.id ? { ...group, todos: event.target.checked ? undefined : false } : group)) })} /></label>`}
  </div>`;
}
