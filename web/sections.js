// Your projects: the bar on top of each with its tabs, their places in the sidebar, and the popup that makes or changes one.
// The code calls a project a section, because "projects" in the settings are the folders in it.
import { attempt, toast, Button, desktop, Disc, html, Icon, Popup, State, useEffect, useRef, useState } from "/ui.js";
import { addPane, another, closePane, closeTab, colorOf, COLORS, earnersOf, isWork, MOST, moveTab, openTab, ownTabs, phoneHost, readHash, setPane, tabSection, withPage } from "/board.js";
import { PageHead } from "/motion.js";
import { ENGINES, engineAt, engineHash } from "/engines.js";
import { pageOf } from "/handoff.js";
import { RUNS } from "/terminal.js";
import { go } from "/app.js";

const KEY = "tabs";
const EMPTY = { section: "", at: null, list: [], last: {} };
function saved() {
  try {
    const old = JSON.parse(localStorage.getItem(KEY));
    if (!Array.isArray(old?.list)) return EMPTY;
    // Claude next to Codex used to be a page of its own.
    const list = old.list.map((tab) => (tab.hash === "#/subagents" && tab.section ? { ...tab, hash: `#/subagents/${tab.section}` } : tab)).map((tab) => (tab.hash !== "#/both" ? tab
      : { ...tab, hash: `#/side/${tab.id}`, panes: [["claude", "a"], ["codex", "b"]].map(([name, end]) => ({ id: tab.id + end, hash: `#/${name}`, title: "", url: "" })) }));
    return { ...EMPTY, ...old, list };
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
    desktop?.keep(tabs.list.flatMap((tab) => tab.panes?.map((pane) => pane.id) ?? tab.id));
  }, [tabs]);

  const section = board?.groups.some((group) => group.id === tabs.section) ? tabs.section : "";
  const here = board ? tabs.list.filter((tab) => tabSection(tab, board.groups, board.threads) === section) : [];
  // Its pages come first, in the order you see them.
  const group = board?.groups.find((item) => item.id === section);
  const order = group ? ownTabs(group, true).map(([hash]) => hash) : [];
  const rank = (tab) => (order.indexOf(tab.hash) + 1 || order.length + 1);
  here.sort((a, b) => rank(a) - rank(b));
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
    if (key === "new") location.hash = section ? "#/open" : "#/new";
    else if (!section) { if (key === "close") location.hash = "#/home"; }
    else if (key === "close") { if (tabs.at) close(tabs.at); }
    else if (key === "next") show(all[(at + 1) % all.length]);
    else if (key === "back") show(all[(at - 1 + all.length) % all.length]);
    else if (key === "9") show(all.at(-1));
    else if (all[key - 1] !== undefined) show(all[key - 1]);
  };
  useEffect(() => {
    desktop?.onKey((key) => { if (!document.querySelector("dialog[open]")) act.current(key); });
    desktop?.onPage(({ id, title, url }) => setTabs((old) => (old.list.some((tab) => tab.panes?.some((pane) => pane.id === id)) ? setPane(old, id, { ...(title && { title }), ...(url && { url }) }) : {
      ...old, list: old.list.map((tab) => (tab.id === id ? { ...tab, title: title ?? tab.title, url: url ?? tab.url } : tab)),
    })));
  }, []);
  // Screens change which tab there is, so the address follows.
  const follow = (next) => {
    const tab = next.list.find((item) => item.id === next.at);
    setTabs(next);
    if (tab?.id !== tabs.at || tab?.hash !== location.hash) location.hash = tab?.hash ?? rootHash(section);
  };
  return {
    section, here, show, close, list: tabs.list,
    addPane: () => follow(addPane({ ...tabs, section }, rootHash(section), newId())),
    setPane: (id, part) => setTabs((old) => setPane(old, id, part)),
    /** The same tab with another address, without opening its page again. */
    readdress: (id, hash) => {
      if (tabs.list.some((tab) => tab.hash === hash)) return;
      setTabs((old) => ({ ...old, list: old.list.map((tab) => (tab.id === id ? { ...tab, hash } : tab)) }));
      location.hash = hash;
    },
    closePane: (id) => follow(closePane(tabs, id)),
    active: here.find((tab) => tab.id === tabs.at) ?? null,
    move: (id, before) => setTabs((old) => moveTab(old, id, before)),
    enter: (id) => {
      const last = tabs.list.find((tab) => tab.id === tabs.last[id] && tabSection(tab, board.groups, board.threads) === id);
      if (last && id !== section) { setTabs((old) => ({ ...old, section: id, at: last.id })); location.hash = last.hash; }
      else location.hash = rootHash(id);
    },
  };
}

const NAMES = { threads: "Threads", subagents: "Subagents", calendar: "Calendar", files: "Files", claude: "Claude", codex: "Codex", proceeds: "Proceeds", terminal: "Terminal", simulator: "Simulator", open: "New tab", home: "Home" };
const ICONS = { threads: "chat", subagents: "branch", thread: "chat", calendar: "calendar", files: "file", project: "folder", new: "plus", home: "home", section: "layers", proceeds: "chart", terminal: "prompt", simulator: "phone", open: "plus", claude: "claude", codex: "codex", ai: "spark" };

export function describe(tab, app) {
  if (tab.panes) return { label: tab.panes.map((pane) => describe(pane, app).label).join(", "), icon: "columns" };
  if (!tab.hash) return { label: "Pick a screen", icon: "plus" };
  const { name, args } = readHash(tab.hash);
  const thread = name === "thread" ? app.allThreads.find((item) => item.id === args[1]) : null;
  const engine = engineAt({ name, args }, app.settings.engines);
  const label =
    name === "section" ? (app.settings.groups.find((group) => group.id === args[0])?.name ?? "Project")
    : name === "thread" ? (thread?.title ?? "New thread")
    : name === "project" ? (app.allProjects.find((item) => item.key === args[0])?.name ?? "Project")
    : name === "new" ? (args[0] === "app" ? "Change this app" : "New thread")
    : name === "terminal" && RUNS[args[0]] ? RUNS[args[0]][0]
    : engine ? (tab.title && tab.title !== engine.name ? `${engine.name}: ${tab.title}` : engine.name)
    : (NAMES[name] ?? name);
  return { label, thread, icon: (name === "thread" && ICONS[args[2]]) || (ICONS[name] ?? "arrow") };
}

/** On top of a project: which one you are in, the way back, and everything it has. */
export function ProjectBar({ app, tabs }) {
  const [held, setHeld] = useState(null);
  const strip = useRef(null);
  const at = tabs.active?.id;
  const group = app.section;
  const own = ownTabs(group, earnersOf(group, app.me.proceeds.periods?.month.apps ?? []).length > 0, !!phoneHost(app.hosts, app.me.id));
  const others = tabs.here.filter((tab) => !own.some(([hash]) => hash === tab.hash));
  const busy = app.threads.some((thread) => thread.subagents.active && group.projects.includes(thread.project.key));
  useEffect(() => { strip.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [at, tabs.here.length]);
  return html`
    <header class="project-bar" key=${group.id}>
      <div class="which">
        <a class="button home-link" href="#/home"><${Icon} name="back" /><span>Home</span></a>
        <i class="letter tile-letter">${[...group.name][0].toUpperCase()}</i>
        <p><small>Project</small><strong>${group.name}</strong></p>
        <span class="space"></span>
        <${Button} quiet icon="columns" label=${`Add a screen next to this one${tabs.active?.panes?.length >= MOST ? `, ${MOST} at most` : ""}`} disabled=${tabs.active?.panes?.length >= MOST} onClick=${tabs.addPane}>
          ${tabs.active?.panes ? "Add screen" : "Split"}<//>
        <${Button} quiet icon="sliders" onClick=${() => app.popup({ section: group.id })}>Project settings<//>
      </div>
      <div class="tab-list" role="navigation" ref=${strip} aria-label=${`Pages of ${group.name}`} onWheel=${(event) => { if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY; }}>
        ${own.map(([hash, name, icon], i) => html`<a class="tab own" key=${hash} href=${hash} aria-current=${(i ? tabs.active?.hash === hash : !at) ? "page" : null}
          onClick=${(event) => { if (event.ctrlKey || event.metaKey || event.shiftKey) return; event.preventDefault(); if (i) location.hash = hash; else tabs.show(null); }}>
          <${Icon} name=${icon} /><span>${name}</span>${busy && hash.startsWith("#/subagents") && html`<i class="dot" title="Working"></i>`}</a>`)}
        <span class="split-line"></span>
        ${others.map((tab) => {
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
        <a class="button quiet add-tab" href="#/open" title="New tab"><${Icon} name="plus" /><span>${others.length ? "" : "New tab"}</span></a>
      </div>
    </header>`;
}

/** Subagents belong to a project, so Home only asks which one. */
export const WhichProject = ({ app }) => html`<main class="page narrow"><${PageHead} app=${app} title="Subagents" /><section class="card"><header><h2>Pick a project</h2></header>
  <p class="muted">Every project has its own subagents</p><ul class="rows">${app.settings.groups.map((group) => html`<li key=${group.id}><a class="row" href=${`#/subagents/${group.id}`}><${Icon} name="layers" /><span class="title">${group.name}</span></a></li>`)}</ul>
  ${!app.settings.groups.length && html`<div class="actions left"><${Button} primary icon="plus" onClick=${() => app.popup("section")}>Make a project<//></div>`}</section></main>`;

/** The AI sites to choose from, and a way to add one that is missing. */
function Engines({ app, pick }) {
  const [adding, setAdding] = useState(false);
  const { section, settings } = app;
  const about = { claude: section?.pins[0] && `Your ${section.name} project`, codex: section?.codex && `Your ${section.name} project` };
  const own = settings.engines;
  const add = async (event) => {
    event.preventDefault();
    const { name, url } = Object.fromEntries(new FormData(event.target));
    const address = /^https:\/\//.test(url) ? url : `https://${url.replace(/^\w+:\/\//, "")}`;
    if (!URL.canParse(address) || !new URL(address).hostname.includes(".")) return toast("That address does not look right");
    const engine = { id: `own-${newId()}`, name: name.trim(), url: address };
    await app.save({ engines: [...own, engine] });
    pick(engineHash(engine.id));
  };
  return html`<h3>AI</h3><div class="choices">
      ${[...Object.entries(ENGINES), ...own.map((item) => [item.id, item])].map(([id, { name, url }], at) => html`<button type="button" class="tile" key=${id} style=${{ "--i": at }}
        onClick=${() => { const page = pageOf(section, id); pick(page ? `${engineHash(id)}/${encodeURIComponent(page)}` : engineHash(id)); }}>
        <${EngineDisc} id=${id} name=${name} /><span><strong>${name}</strong><small>${about[id] || new URL(url).hostname.replace(/^www\./, "")}</small></span></button>`)}
      <button type="button" class="tile plain" aria-expanded=${adding} onClick=${() => setAdding(!adding)}><span class="disc"><${Icon} name="plus" size=${18} /></span><span><strong>Add another</strong><small>Any AI with a website</small></span></button></div>
    ${adding && html`<form class="inline add-engine" onSubmit=${add}><input name="name" required maxlength="40" aria-label="Name" placeholder="Name" autofocus /><input name="url" required aria-label="Address" placeholder="Its address, like chat.example.com" /><button class="button primary"><span>Add</span></button></form>`}
    ${own.length > 0 && adding && html`<div class="chips">${own.map((item) => html`<span class="chip" key=${item.id}><span>${item.name}</span><${Button} quiet icon="close" label=${`Remove ${item.name}`} onClick=${() => app.save({ engines: own.filter((other) => other !== item) })} /></span>`)}</div>`}`;
}
const EngineDisc = ({ id, name }) => html`<span class="disc big" data-provider=${id === "claude" || id === "codex" ? id : "other"}>${id === "claude" || id === "codex" ? html`<${Icon} name=${id} size=${22} />` : html`<b>${[...name][0].toUpperCase()}</b>`}</span>`;

/** What a new tab or an empty screen can show. `beside` is a screen next to another one, which can also show a page of the project. */
export function Chooser({ app, tabs, onPick, beside }) {
  const { section } = app;
  const pick = (hash) => onPick(another(tabs.list, hash));
  const pages = [...(section ? ownTabs(section, earnersOf(section, app.me.proceeds.periods?.month.apps ?? []).length > 0, !!phoneHost(app.hosts, app.me.id)) : [["#/home", "Home", "home"], ["#/calendar", "Calendar", "calendar"], ["#/files", "Files", "file"], ...(phoneHost(app.hosts, app.me.id) ? [["#/simulator", "Simulator", "phone"]] : [])]), ["#/threads/all", "Threads", "chat"]].slice(beside ? 0 : -1);
  const tile = ([hash, name, icon, about], at) => html`<button type="button" class="tile" key=${hash} style=${{ "--i": at }} onClick=${() => onPick(hash)}>
      <span class="disc big" data-provider="home"><${Icon} name=${icon} size=${18} /></span><span><strong>${name}</strong>${about && html`<small>${about}</small>`}</span></button>`;
  const more = app.pins.filter((pin) => pin.url !== section?.pins[0]);
  return html`<div class="page chooser"><header class="hello"><div>${!beside && section && html`<p>${section.name}</p>`}<h1>${beside ? "Pick what goes here" : "New tab"}</h1></div></header>
    <${Engines} app=${app} pick=${pick} />
    <h3>Terminal</h3><div class="choices">${Object.entries(RUNS).map(([run, [name, icon, about]], at) => tile([another(tabs.list, `#/terminal/${run}`), name, icon, about], at))}</div>
    <h3>${beside ? "Pages" : "In Homebase"}</h3><div class="choices">${[...pages, ["#/new", "New thread", "plus", beside ? "" : "Works in a folder here"]].map((page, at) => tile(page[1] === "Threads" ? [...page, beside ? "" : "From this computer"] : page, at))}</div>
    ${more.length > 0 && html`<h3>${section ? "More Claude projects" : "Claude projects"}</h3><ul class="rows">${more.map((pin) => html`<li key=${pin.url}><button class="row" onClick=${() => pick(`#/claude/${encodeURIComponent(pin.url)}`)}><${Icon} name="arrow" /><span class="title">${pin.name}</span></button></li>`)}</ul>`}
    ${app.threads.length > 0 && html`<h3>Recent threads</h3><ul class="rows">${app.threads.slice(0, 6).map((thread) => html`<li key=${thread.id}><button class="row" onClick=${() => onPick(`#/thread/${thread.host}/${thread.id}/${thread.provider}`)}>
      <${Disc} provider=${thread.provider} size=${24} /><span class="title">${thread.title}</span><small>${thread.project.name}</small></button></li>`)}</ul>`}</div>`;
}

// ---- The sidebar

const Badge = ({ needs, working }) => (needs ? html`<b class="badge">${needs}</b>` : working ? html`<i class="dot"></i>` : null);
const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);

/** Puts one project in a section, or in none when `id` is empty. */
export const fileProject = (app, key, id) =>
  app.save({ groups: app.settings.groups.map((group) => {
    const projects = group.projects.filter((item) => item !== key);
    return { ...group, projects: group.id === id ? [...projects, key] : projects };
  }) });

/** Your projects in the sidebar. Drop a folder from Home on one to put it there. */
export function SectionList({ app, tabs, tip }) {
  const [over, setOver] = useState(null);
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
  return html`<div class="navs grow">
    ${app.settings.groups.map((group) => {
      const projects = app.projects.filter((project) => group.projects.includes(project.key));
      return html`<button class="nav section" key=${group.id} style=${{ "--accent": colorOf(app.settings.groups, group) }} aria-label=${group.name} ...${tip(group.name)} ...${drop(group.id)}
        aria-current=${tabs.section === group.id ? "true" : null} onClick=${() => tabs.enter(group.id)}>
        <i class="letter">${[...group.name][0].toUpperCase()}</i><span>${group.name}</span><${Badge} needs=${total(projects, "needs")} working=${total(projects, "working")} /></button>`;
    })}
    <button class="nav add" aria-label="New project" ...${tip("New project")} onClick=${() => app.popup("section")}><${Icon} name="plus" size=${16} /><span>New project</span></button>
  </div>`;
}

// ---- The popup that makes or changes a project. Its page is Home, narrowed down in board.js

export function SectionPopup({ app, id, onClose }) {
  const { groups, pins } = app.settings;
  const old = groups.find((group) => group.id === id);
  const [name, setName] = useState(old?.name ?? "");
  const [projects, setProjects] = useState(old?.projects ?? []);
  const [links, setLinks] = useState(old?.pins ?? []);
  const [claude, setClaude] = useState(old?.pins[0] ?? "");
  const [codex, setCodex] = useState(old?.codex ?? "");
  const [color, setColor] = useState(old ? colorOf(groups, old) : COLORS[(groups.length + 1) % COLORS.length]);
  const [earners, setEarners] = useState(old ? earnersOf(old, app.me.proceeds.periods?.month.apps ?? []) : null);
  const [words, setWords] = useState(old?.words ?? "");
  const [mail, setMail] = useState(old?.mail);
  const earning = app.me.proceeds.periods?.month.apps ?? [];
  // A new section starts with the app that has its name, until you choose.
  const picked = earners ?? earnersOf({ name }, earning);
  const flip = (list, item) => (list.includes(item) ? list.filter((other) => other !== item) : [...list, item]);
  const others = groups.filter((group) => group.id !== id);
  const save = async (event) => {
    event.preventDefault();
    const next = { ...old, id: old?.id ?? newId(), name: name.trim(), projects, pins: links, color, words, mail, codex: codex.trim(), ...(earning.length && { apps: picked }) };
    if (!next.name) return;
    const page = claude.trim();
    if (page && !page.startsWith("https://claude.ai/")) return toast("The Claude address starts with https://claude.ai/");
    if (next.codex && !next.codex.startsWith("https://chatgpt.com/")) return toast("The Codex address starts with https://chatgpt.com/");
    // The address on top takes the place of the one that was there.
    next.pins = links.filter((url) => url !== old?.pins[0] || url === page);
    // Picking something here takes it out of the section it was in.
    const rest = groups.map((group) => group.id === id ? next : {
      ...group, projects: group.projects.filter((key) => !projects.includes(key)), pins: group.pins.filter((url) => !links.includes(url)),
    });
    const all = { pins, groups: old ? rest : [...rest, next] };
    await app.save(page ? withPage(all, next.id, "claude", page) : all);
    onClose();
    go("section", next.id);
  };
  const remove = async () => {
    if (!confirm(`Delete the project ${old.name} from Homebase? Its folders, threads and Claude project stay`)) return;
    onClose();
    go("home");
    await app.save({ groups: others });
  };
  const choice = (key, label, icon, list, setList, field) => {
    const from = others.find((group) => group[field].includes(key));
    return html`<label class="row" key=${key}><input type="checkbox" checked=${list.includes(key)} onChange=${() => setList(flip(list, key))} />
      <${Icon} name=${icon} /><span class="title">${label}</span>${from && html`<small>in ${from.name}</small>`}</label>`;
  };
  return html`<${Popup} title=${old ? "Project settings" : "New project"} onClose=${onClose}>
    <form class="fields wide-fields" onSubmit=${save}>
      <label>Name<input required maxlength="60" autofocus value=${name} onInput=${(event) => setName(event.target.value)} /></label>
      <div class="line-field"><span>Color</span><div class="colors">${COLORS.map((item) => html`<button type="button" key=${item} aria-label=${item} aria-pressed=${color === item} style=${{ background: item }} onClick=${() => setColor(item)}></button>`)}
        <input type="color" aria-label="Your own color" value=${color} onInput=${(event) => setColor(event.target.value)} /></div></div>
      <label>Its project on Claude<input type="url" placeholder="https://claude.ai/project/" value=${claude} onInput=${(event) => setClaude(event.target.value)} />
        <small>Open the project on claude.ai and copy the address. Or leave this empty, open the project in a Claude tab and press Always open this page</small></label>
      <label>Its project on Codex<input type="url" placeholder="https://chatgpt.com/" value=${codex} onInput=${(event) => setCodex(event.target.value)} />
        <small>If you have one. Otherwise Codex opens on its start page</small></label>
      <fieldset><legend>Folders on your computers</legend><div class="rows picks">
        ${app.projects.filter((project) => isWork({ project })).map((project) => choice(project.key, project.name, "folder", projects, setProjects, "projects"))}
        ${!app.projects.length && html`<p class="empty">Folders you use with Claude or Codex show here</p>`}</div></fieldset>
      ${pins.length > 1 && html`<fieldset><legend>More Claude projects</legend><div class="rows picks">
        ${pins.filter((pin) => pin.url !== claude.trim()).map((pin) => choice(pin.url, pin.name, "arrow", links, setLinks, "pins"))}</div></fieldset>`}
      <fieldset><legend>Proceeds</legend>${earning.length > 0 && html`<div class="rows picks">
        ${earning.map((item) => html`<label class="row" key=${item.id}><input type="checkbox" checked=${picked.includes(item.id)} onChange=${() => setEarners(flip(picked, item.id))} />
          <${Icon} name="phone" /><span class="title">${item.name}</span></label>`)}</div>`}
        <div class="actions left">${!app.me.proceeds.superwall && html`<${Button} onClick=${() => app.popup({ setup: "proceeds" })}>Connect Superwall<//>`}
          ${old && html`<${Button} onClick=${() => app.popup({ setup: "proceeds", group: old.id })}>Connect Stripe<//>`}</div>
        <small>${earning.length ? "Pick what earns for this project" : "The Proceeds tab shows up here once Superwall or Stripe is connected"}</small></fieldset>
      <label>Calendar words<input maxlength="200" placeholder="All events" value=${words} onInput=${(event) => setWords(event.target.value)} />
        <small>Show only events with one of these words in their name, with commas between</small></label>
      <label class="toggle"><span>Show important emails<small>Claude looks through the Gmail you connected to your Claude account every half hour, and only reads. This uses a little of your plan</small></span>
        <input type="checkbox" role="switch" checked=${mail !== undefined} onChange=${(event) => setMail(event.target.checked ? "" : undefined)} /></label>
      ${mail !== undefined && html`<label>What to look for<input maxlength="300" placeholder=${`Emails about ${name || "this project"}`} value=${mail} onInput=${(event) => setMail(event.target.value)} />
        <small>Names, companies or subjects that matter here</small></label>`}
      <div class="actions">${old && html`<${Button} quiet onClick=${() => attempt(remove)}>Delete project<//><span class="space"></span>`}
        <button class="button primary"><span>${old ? "Save" : "Make project"}</span></button></div>
    </form>
  <//>`;
}
