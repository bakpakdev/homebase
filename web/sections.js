// The tabs along the top, and the sections you make in the sidebar.
import { attempt, Button, count, desktop, html, Icon, Popup, State, useEffect, useRef, useState } from "/ui.js";
import { closeTab, moveTab, openTab, readHash, tabSection } from "/board.js";
import { go } from "/app.js";
import { Composer, ThreadRow } from "/thread.js";

const KEY = "tabs";
const EMPTY = { section: "", at: null, list: [], last: {} };
function saved() {
  try {
    const old = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(old?.list) ? { ...EMPTY, ...old } : EMPTY;
  } catch { return EMPTY; }
}
const newId = () => Math.random().toString(36).slice(2, 10);
const rootHash = (section) => (section ? `#/section/${section}` : "#/home");

/** Which tabs are open on this device, kept between restarts. `board` is null until the threads have loaded. */
export function useTabs(board) {
  const [tabs, setTabs] = useState(saved);
  const latest = useRef();
  latest.current = { tabs, board };
  const ready = !!board;
  useEffect(() => {
    if (!ready) return;
    const visit = () => {
      const hash = location.hash || "#/home";
      setTabs((old) => openTab(old, hash, { ...latest.current.board, id: newId() }));
    };
    // After a restart, carry on with the tab that was open.
    if (!location.hash) {
      const { list, at, section } = latest.current.tabs;
      location.replace(list.find((tab) => tab.id === at)?.hash ?? rootHash(section));
    }
    visit();
    addEventListener("hashchange", visit);
    return () => removeEventListener("hashchange", visit);
  }, [ready]);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(tabs));
    desktop?.keep(tabs.list.map((tab) => tab.id));
  }, [tabs]);

  const section = board?.groups.some((group) => group.id === tabs.section) ? tabs.section : "";
  const here = board ? tabs.list.filter((tab) => tabSection(tab, board.groups, board.threads) === section) : [];
  const show = (tab) => {
    const hash = tab?.hash ?? rootHash(section);
    setTabs((old) => ({ ...old, at: tab?.id ?? null }));
    location.hash = hash;
  };
  const close = (id) => {
    const { tabs: rest, next } = closeTab(latest.current.tabs, id, latest.current.board);
    setTabs(rest);
    if (next !== undefined) location.hash = next?.hash ?? rootHash(section);
  };
  const act = useRef();
  act.current = (key) => {
    const all = [null, ...here];
    const at = Math.max(0, all.findIndex((tab) => tab?.id === tabs.at));
    if (key === "new") go("new");
    else if (key === "close") { if (tabs.at) close(tabs.at); }
    else if (key === "next") show(all[(at + 1) % all.length]);
    else if (key === "back") show(all[(at - 1 + all.length) % all.length]);
    else if (key === "9") show(all.at(-1));
    else if (all[key - 1] !== undefined) show(all[key - 1]);
  };
  useEffect(() => {
    desktop?.onKey((key) => { if (!document.querySelector("dialog[open]")) act.current(key); });
    desktop?.onPage(({ id, title, url }) => setTabs((old) => ({
      ...old, list: old.list.map((tab) => (tab.id === id ? { ...tab, title: title ?? tab.title, url: url ?? tab.url } : tab)),
    })));
  }, []);
  return {
    section, here, show, close,
    active: here.find((tab) => tab.id === tabs.at) ?? null,
    move: (id, before) => setTabs((old) => moveTab(old, id, before)),
    enter: (id) => {
      const last = tabs.list.find((tab) => tab.id === tabs.last[id] && tabSection(tab, board.groups, board.threads) === id);
      if (last && id !== section) { setTabs((old) => ({ ...old, section: id, at: last.id })); location.hash = last.hash; }
      else location.hash = rootHash(id);
    },
  };
}

const NAMES = { threads: "Threads", calendar: "Calendar", files: "Files", claude: "Claude", codex: "Codex", both: "Side by side" };
const ICONS = { threads: "chat", thread: "chat", calendar: "calendar", files: "file", project: "folder", new: "plus", both: "columns" };

function describe(tab, app) {
  const { name, args } = readHash(tab.hash);
  const thread = name === "thread" ? app.allThreads.find((item) => item.id === args[1]) : null;
  const label =
    name === "thread" ? (thread?.title ?? "New thread")
    : name === "project" ? (app.allProjects.find((item) => item.key === args[0])?.name ?? "Project")
    : name === "new" ? (args[0] === "app" ? "Change this app" : "New thread")
    : name === "claude" || name === "codex" ? (app.settings.pins.find((pin) => pin.url === args[0])?.name ?? (tab.title || NAMES[name]))
    : (NAMES[name] ?? name);
  return { label, thread, icon: ICONS[name] ?? "arrow" };
}

export function TabStrip({ app, tabs }) {
  const [held, setHeld] = useState(null);
  const strip = useRef(null);
  const at = tabs.active?.id;
  useEffect(() => { strip.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [at, tabs.here.length]);
  const group = app.section;
  return html`
    <div class="tabs" role="navigation" aria-label="Open tabs">
      <div class="tab-list" ref=${strip} onWheel=${(event) => { if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY; }}>
        <div class="tab first" aria-current=${at ? null : "page"}>
          <button onClick=${() => tabs.show(null)}><${Icon} name=${group ? "layers" : "home"} /><span>${group?.name ?? "Home"}</span></button></div>
        ${tabs.here.map((tab) => {
          const { label, thread, icon } = describe(tab, app);
          return html`<div class="tab" key=${tab.id} aria-current=${tab.id === at ? "page" : null} title=${label} data-held=${held === tab.id}
            draggable onDragStart=${(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-homebase-tab", tab.id); setHeld(tab.id); }}
            onDragEnter=${() => held && tabs.move(held, tab.id)} onDragOver=${(event) => held && event.preventDefault()}
            onDrop=${(event) => event.preventDefault()} onDragEnd=${() => setHeld(null)}
            onMouseDown=${(event) => event.button === 1 && event.preventDefault()}
            onAuxClick=${(event) => event.button === 1 && tabs.close(tab.id)}>
            <button onClick=${() => tabs.show(tab)}><${Icon} name=${icon} /><span>${label}</span>
              ${thread?.state === "working" ? html`<i class="dot" title="Working"></i>` : thread && thread.state !== "idle" ? html`<${State} state=${thread.state} />` : null}</button>
            <button class="shut" aria-label=${`Close ${label}`} title="Close" onClick=${() => tabs.close(tab.id)}><${Icon} name="close" size=${12} /></button>
          </div>`;
        })}
      </div>
      <${Button} quiet icon="plus" label=${desktop ? `New tab (${navigator.platform.startsWith("Mac") ? "Cmd" : "Ctrl"}+T)` : "New tab"} onClick=${() => go("new")} />
    </div>`;
}

// ---- The sidebar

const Badge = ({ needs, working }) => (needs ? html`<b class="badge">${needs}</b>` : working ? html`<i class="dot"></i>` : null);
const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);

const ProjectLink = ({ project, place }) => html`
  <a class="nav" href=${`#/project/${encodeURIComponent(project.key)}`}
    draggable onDragStart=${(event) => event.dataTransfer.setData("application/x-homebase-project", project.key)}
    aria-current=${place.name === "project" && place.args[0] === project.key ? "page" : null}>
    <${Icon} name=${project.pinned ? "pin" : "folder"} /><span>${project.name}</span><${Badge} ...${project} /></a>`;

/** Puts one project in a section, or in none when `id` is empty. */
export const fileProject = (app, key, id) =>
  app.save({ groups: app.settings.groups.map((group) => {
    const projects = group.projects.filter((item) => item !== key);
    return { ...group, projects: group.id === id ? [...projects, key] : projects };
  }) });

export function SectionList({ app, tabs, place }) {
  const [shut, setShut] = useState(() => (localStorage.getItem("shut") ?? "").split(","));
  const [over, setOver] = useState(null);
  const { groups, pins } = app.settings;
  const toggle = (id) => {
    const next = shut.includes(id) ? shut.filter((item) => item !== id) : [...shut, id];
    localStorage.setItem("shut", next.join(","));
    setShut(next);
  };
  const drop = (id) => ({
    "data-over": over === id,
    onDragOver: (event) => { if (event.dataTransfer.types.includes("application/x-homebase-project")) { event.preventDefault(); setOver(id); } },
    onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(null); },
    onDrop: (event) => {
      const key = event.dataTransfer.getData("application/x-homebase-project");
      setOver(null);
      if (key) { event.preventDefault(); fileProject(app, key, id); }
    },
  });
  const filed = new Set(groups.flatMap((group) => group.projects));
  const loose = app.projects.filter((project) => !filed.has(project.key));
  return html`
    <div class="navs">
      <h3>Sections<button class="add" aria-label="New section" title="New section" onClick=${() => app.popup("section")}><${Icon} name="plus" size=${14} /></button></h3>
      ${!groups.length && html`<button class="nav" onClick=${() => app.popup("section")}><${Icon} name="layers" /><span>Make your first section</span></button>`}
      ${groups.map((group) => {
        const projects = app.projects.filter((project) => group.projects.includes(project.key));
        const open = !shut.includes(group.id);
        return html`<div class="section" key=${group.id} ...${drop(group.id)}>
          <div class="nav" aria-current=${tabs.section === group.id ? "true" : null}>
            <button class="turn" aria-expanded=${open} aria-label=${`${open ? "Fold" : "Unfold"} ${group.name}`} onClick=${() => toggle(group.id)}><${Icon} name="right" size=${12} /></button>
            <button class="into" onClick=${() => tabs.enter(group.id)}><span>${group.name}</span>
              <${Badge} needs=${total(projects, "needs")} working=${total(projects, "working")} /></button></div>
          ${open && html`<div class="inside">
            ${projects.map((project) => html`<${ProjectLink} key=${project.key} project=${project} place=${place} />`)}
            ${pins.filter((pin) => group.pins.includes(pin.url)).map((pin) => html`<button class="nav" key=${pin.url} onClick=${() => app.openPin(pin)}
              aria-current=${place.name === "claude" && place.args[0] === pin.url ? "page" : null}><${Icon} name="arrow" /><span>${pin.name}</span></button>`)}</div>`}
        </div>`;
      })}
    </div>
    <div class="navs grow" ...${drop("")}>
      <h3>${groups.length ? "Other projects" : "Projects"}</h3>
      ${loose.slice(0, 12).map((project) => html`<${ProjectLink} key=${project.key} project=${project} place=${place} />`)}
      ${groups.length > 0 && !loose.length && html`<p class="empty">All sorted into sections</p>`}
    </div>`;
}

// ---- A section's own page, and the popup that makes or changes one

export function SectionView({ app }) {
  const group = app.section;
  const projects = app.projects.filter((project) => group.projects.includes(project.key));
  const pins = app.settings.pins.filter((pin) => group.pins.includes(pin.url));
  const threads = app.threads.filter((thread) => group.projects.includes(thread.project.key));
  const waits = threads.filter((thread) => thread.state === "needs" || thread.state === "failed");
  const rows = (list) => html`<ul class="rows">${list.map((thread) => html`<li key=${thread.id}><${ThreadRow} thread=${thread} /></li>`)}</ul>`;
  const edit = () => app.popup({ section: group.id });
  return html`<main class="page">
    <header class="top"><h1>${group.name}</h1><${Button} quiet icon="sliders" onClick=${edit}>Edit section<//>
      <${Button} primary icon="plus" onClick=${() => go("new")}>New thread<//></header>
    <div class="grid">
      ${waits.length > 0 && html`<section class="card"><header><h2>Needs you</h2></header>${rows(waits)}</section>`}
      <section class="card" style=${{ "--width": 8 }}><header><h2>Threads</h2></header>
        ${projects.length > 0 && html`<${Composer} app=${app} fresh onSent=${(host, id, who) => go("thread", host, id, who)} />`}
        ${threads.length ? rows(threads.slice(0, 40)) : html`<p class="empty">Threads from this section's projects show here</p>`}</section>
      <section class="card" style=${{ "--width": 4 }}><header><h2>Projects</h2></header>
        <ul class="rows">
          ${projects.map((project) => html`<li key=${project.key}><a class="row" href=${`#/project/${encodeURIComponent(project.key)}`}>
            <${Icon} name="folder" /><span class="title">${project.name}</span><small>${project.working ? `${project.working} working` : count(project.threads, "thread")}</small></a></li>`)}
          ${pins.map((pin) => html`<li key=${pin.url}><button class="row" onClick=${() => app.openPin(pin)}><${Icon} name="arrow" /><span class="title">${pin.name}</span><small>claude.ai</small></button></li>`)}
        </ul>
        ${!projects.length && !pins.length && html`<p class="empty">Nothing here yet</p>`}
        <div class="actions"><${Button} onClick=${edit}>Add projects<//></div></section>
    </div>
  </main>`;
}

export function SectionPopup({ app, id, onClose }) {
  const { groups, pins } = app.settings;
  const old = groups.find((group) => group.id === id);
  const [name, setName] = useState(old?.name ?? "");
  const [projects, setProjects] = useState(old?.projects ?? []);
  const [links, setLinks] = useState(old?.pins ?? []);
  const flip = (list, item) => (list.includes(item) ? list.filter((other) => other !== item) : [...list, item]);
  const others = groups.filter((group) => group.id !== id);
  const save = async (event) => {
    event.preventDefault();
    const next = { id: old?.id ?? newId(), name: name.trim(), projects, pins: links };
    if (!next.name) return;
    // Picking something here takes it out of the section it was in.
    const rest = groups.map((group) => group.id === id ? next : {
      ...group, projects: group.projects.filter((key) => !projects.includes(key)), pins: group.pins.filter((url) => !links.includes(url)),
    });
    await app.save({ groups: old ? rest : [...rest, next] });
    onClose();
    go("section", next.id);
  };
  const remove = async () => {
    if (!confirm(`Delete the section ${old.name}? Its projects and threads stay`)) return;
    onClose();
    go("home");
    await app.save({ groups: others });
  };
  const choice = (key, label, icon, list, setList, field) => {
    const from = others.find((group) => group[field].includes(key));
    return html`<label class="row" key=${key}><input type="checkbox" checked=${list.includes(key)} onChange=${() => setList(flip(list, key))} />
      <${Icon} name=${icon} /><span class="title">${label}</span>${from && html`<small>in ${from.name}</small>`}</label>`;
  };
  return html`<${Popup} title=${old ? "Edit section" : "New section"} onClose=${onClose}>
    <form class="fields wide-fields" onSubmit=${save}>
      <label>Name<input required maxlength="60" autofocus value=${name} onInput=${(event) => setName(event.target.value)} /></label>
      <fieldset><legend>Projects</legend><div class="rows picks">
        ${app.projects.map((project) => choice(project.key, project.name, "folder", projects, setProjects, "projects"))}
        ${!app.projects.length && html`<p class="empty">Folders you use with Claude or Codex show here</p>`}</div></fieldset>
      ${pins.length > 0 && html`<fieldset><legend>claude.ai projects</legend><div class="rows picks">
        ${pins.map((pin) => choice(pin.url, pin.name, "arrow", links, setLinks, "pins"))}</div></fieldset>`}
      <div class="actions">${old && html`<${Button} quiet onClick=${() => attempt(remove)}>Delete section<//><span class="space"></span>`}
        <button class="button primary"><span>${old ? "Save" : "Make section"}</span></button></div>
    </form>
  <//>`;
}
