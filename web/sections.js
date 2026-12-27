// The tabs along the top, and the sections you make in the sidebar.
import { attempt, Button, desktop, Disc, html, Icon, Popup, State, useEffect, useRef, useState } from "/ui.js";
import { addPane, closePane, closeTab, colorOf, COLORS, earnersOf, MOST, moveTab, openTab, readHash, setPane, tabSection } from "/board.js";
import { go } from "/app.js";

const KEY = "tabs";
const EMPTY = { section: "", at: null, list: [], last: {} };
function saved() {
  try {
    const old = JSON.parse(localStorage.getItem(KEY));
    if (!Array.isArray(old?.list)) return EMPTY;
    // Claude next to Codex used to be a page of its own.
    const list = old.list.map((tab) => (tab.hash !== "#/both" ? tab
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
    if (key === "new") location.hash = "#/new";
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
    section, here, show, close,
    addPane: () => follow(addPane({ ...tabs, section }, rootHash(section), newId())),
    setPane: (id, part) => setTabs((old) => setPane(old, id, part)),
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

const NAMES = { threads: "Threads", subagents: "Subagents", calendar: "Calendar", files: "Files", claude: "Claude", codex: "Codex", proceeds: "Proceeds", home: "Home" };
const ICONS = { threads: "chat", subagents: "branch", thread: "chat", calendar: "calendar", files: "file", project: "folder", new: "plus", home: "home", section: "layers", proceeds: "chart" };

export function describe(tab, app) {
  if (tab.panes) return { label: tab.panes.map((pane) => describe(pane, app).label).join(", "), icon: "columns" };
  if (!tab.hash) return { label: "Pick a screen", icon: "plus" };
  const { name, args } = readHash(tab.hash);
  const thread = name === "thread" ? app.allThreads.find((item) => item.id === args[1]) : null;
  const label =
    name === "section" ? (app.settings.groups.find((group) => group.id === args[0])?.name ?? "Section")
    : name === "thread" ? (thread?.title ?? "New thread")
    : name === "project" ? (app.allProjects.find((item) => item.key === args[0])?.name ?? "Project")
    : name === "new" ? (args[0] === "app" ? "Change this app" : "New thread")
    : name === "claude" || name === "codex" ? (app.settings.pins.find((pin) => pin.url === args[0])?.name ?? (tab.title || NAMES[name]))
    : (NAMES[name] ?? name);
  return { label, thread, icon: ICONS[name] ?? "arrow" };
}

/** Only inside a section. */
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
      <${Button} quiet icon="columns" label=${`Add a screen next to this one${tabs.active?.panes?.length >= MOST ? `, ${MOST} at most` : ""}`} disabled=${tabs.active?.panes?.length >= MOST} onClick=${tabs.addPane}>
        ${tabs.active?.panes ? "Add screen" : "Split"}<//>
    </div>`;
}

/** What an empty screen can show. */
export function Chooser({ app, onPick }) {
  const root = app.section ? `#/section/${app.section.id}` : "#/home";
  const big = [
    ["#/claude", "Claude", "claude"], ["#/codex", "Codex", "codex"], ["#/new", "New thread", "home", "plus"],
    [root, app.section?.name ?? "Home", "home", app.section ? "layers" : "home"], ["#/calendar", "Calendar", "home", "calendar"], ["#/proceeds", "Proceeds", "home", "chart"],
    ["#/threads", "Threads", "home", "chat"], ["#/subagents", "Subagents", "home", "branch"], ["#/files", "Files", "home", "file"],
  ];
  return html`<div class="page chooser"><h2>Pick what goes here</h2>
    <div class="choices">${big.map(([hash, name, provider, icon], at) => html`<button class="tile" key=${hash} style=${{ "--i": at }} onClick=${() => onPick(hash)}>
      <${Disc} provider=${provider} icon=${icon} size=${36} /><span>${name}</span></button>`)}</div>
    ${app.pins.length > 0 && html`<h3>Claude projects</h3><ul class="rows">${app.pins.map((pin) => html`<li key=${pin.url}><button class="row" onClick=${() => onPick(`#/claude/${encodeURIComponent(pin.url)}`)}><${Icon} name="arrow" /><span class="title">${pin.name}</span></button></li>`)}</ul>`}
    ${app.threads.length > 0 && html`<h3>Threads</h3><ul class="rows">${app.threads.slice(0, 8).map((thread) => html`<li key=${thread.id}><button class="row" onClick=${() => onPick(`#/thread/${thread.host}/${thread.id}/${thread.provider}`)}>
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

/** Your sections in the sidebar. Drop a project from Home on one to put it there. */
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
    <button class="nav add" aria-label="New section" ...${tip("New section")} onClick=${() => app.popup("section")}><${Icon} name="plus" size=${16} /><span>New section</span></button>
  </div>`;
}

// ---- The popup that makes or changes a section. Its page is Home, narrowed down in board.js

export function SectionPopup({ app, id, onClose }) {
  const { groups, pins } = app.settings;
  const old = groups.find((group) => group.id === id);
  const [name, setName] = useState(old?.name ?? "");
  const [projects, setProjects] = useState(old?.projects ?? []);
  const [links, setLinks] = useState(old?.pins ?? []);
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
    const next = { ...old, id: old?.id ?? newId(), name: name.trim(), projects, pins: links, color, words, mail, ...(earning.length && { apps: picked }) };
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
      <div class="line-field"><span>Color</span><div class="colors">${COLORS.map((item) => html`<button type="button" key=${item} aria-label=${item} aria-pressed=${color === item} style=${{ background: item }} onClick=${() => setColor(item)}></button>`)}
        <input type="color" aria-label="Your own color" value=${color} onInput=${(event) => setColor(event.target.value)} /></div></div>
      <fieldset><legend>Projects</legend><div class="rows picks">
        ${app.projects.map((project) => choice(project.key, project.name, "folder", projects, setProjects, "projects"))}
        ${!app.projects.length && html`<p class="empty">Folders you use with Claude or Codex show here</p>`}</div></fieldset>
      ${pins.length > 0 && html`<fieldset><legend>Claude projects</legend><div class="rows picks">
        ${pins.map((pin) => choice(pin.url, pin.name, "arrow", links, setLinks, "pins"))}</div></fieldset>`}
      ${earning.length > 0 && html`<fieldset><legend>Apps whose proceeds show here</legend><div class="rows picks">
        ${earning.map((item) => html`<label class="row" key=${item.id}><input type="checkbox" checked=${picked.includes(item.id)} onChange=${() => setEarners(flip(picked, item.id))} />
          <${Icon} name="phone" /><span class="title">${item.name}</span></label>`)}</div></fieldset>`}
      <label>Calendar words<input maxlength="200" placeholder="All events" value=${words} onInput=${(event) => setWords(event.target.value)} />
        <small>Show only events with one of these words in their name, with commas between</small></label>
      <label class="toggle"><span>Show important emails<small>Claude looks through the Gmail you connected to your Claude account every half hour, and only reads. This uses a little of your plan</small></span>
        <input type="checkbox" role="switch" checked=${mail !== undefined} onChange=${(event) => setMail(event.target.checked ? "" : undefined)} /></label>
      ${mail !== undefined && html`<label>What to look for<input maxlength="300" placeholder=${`Emails about ${name || "this section"}`} value=${mail} onInput=${(event) => setMail(event.target.value)} />
        <small>Names, companies or subjects that matter here</small></label>`}
      <div class="actions">${old && html`<${Button} quiet onClick=${() => attempt(remove)}>Delete section<//><span class="space"></span>`}
        <button class="button primary"><span>${old ? "Save" : "Make section"}</span></button></div>
    </form>
  <//>`;
}
