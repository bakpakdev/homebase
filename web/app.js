// The frame around every screen: sign-in, the sidebar, and which screen is open.
import { api, attempt, Button, count, desktop, html, Icon, render, Toasts, useEffect, useRef, useState } from "/ui.js";
import { colorOf, groupProjects, mergeEvents, mergeMail, mergeThreads, narrow, readHash, withProjects } from "/board.js";
import { Home } from "/home.js";
import { Opening, Tips } from "/motion.js";
import { ProceedsView } from "/proceeds.js";
import { UpdatesPopup } from "/updates.js";
import { WaterPopup } from "/water.js";
import { NewThread, ThreadList, ThreadView } from "/thread.js";
import { CalendarView } from "/calendar.js";
import { ProjectView } from "/project.js";
import { SubagentsView } from "/subagents.js";
import { FilesView, Shelf } from "/files.js";
import { SectionList, SectionPopup, Chooser, describe, TabStrip, useTabs } from "/sections.js";
import { Finder } from "/find.js";
import { Setup, setupSteps } from "/setup.js";
import { Customize } from "/customize.js";
import { EventPopup } from "/event.js";

const FONTS = { Geist: "Geist Variable", Figtree: "Figtree Variable", "Source Serif 4": "Source Serif 4 Variable", System: "system-ui" };
export function wear(look) {
  const root = document.documentElement;
  root.dataset.theme = look.theme;
  root.dataset.compact = look.compact ? "yes" : "no";
  root.style.setProperty("--accent", look.accent);
  root.style.setProperty("--font", `"${FONTS[look.font] ?? look.font}"`);
  root.style.setProperty("--size", `${look.size}px`);
  desktop?.theme(look.theme);
}

function SignIn({ hello, onDone }) {
  const first = !hello.account;
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (first && !hello.local)
    return html`<main class="gate"><h1>${hello.appName}</h1><p>Make your account on ${hello.name} first, then sign in here</p></main>`;
  const submit = async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    if (first && !join && form.password !== form.again) return setError("The two passwords are not the same");
    setBusy(true);
    setError("");
    try {
      await api(first ? (join ? "/api/join" : "/api/signup") : "/api/signin", form);
      onDone();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };
  return html`
    <main class="gate">
      <form onSubmit=${submit} key=${String(join)}>
        <img src="/icon.svg" width="48" height="48" alt="" />
        <h1>${first ? (join ? "Join your other computer" : "Make your account") : `Sign in to ${hello.appName}`}</h1>
        <p class="muted">${first
          ? join
            ? "Use the username and password you made there. Homebase must be open on it, with other devices turned on"
            : "One account for this app on all your devices. It is kept on your own computers only"
          : `This is your own app, running on ${hello.name}`}</p>
        ${join && html`<label>Tailscale address of the other computer<input name="url" required placeholder="100.x.y.z" autocapitalize="none" /></label>`}
        <label>Username<input name="username" required autocomplete="username" autocapitalize="none" autofocus /></label>
        <label>Password<input name="password" type="password" required minlength=${first && !join ? 10 : 1}
          autocomplete=${first && !join ? "new-password" : "current-password"} />
          ${first && !join && html`<small>At least 10 characters. It protects everything Claude and Codex can do on your computers</small>`}</label>
        ${first && !join && html`<label>Password again<input name="again" type="password" required autocomplete="new-password" /></label>`}
        ${error && html`<p class="problem" role="alert">${error}</p>`}
        <button class="button primary" disabled=${busy}><span>${busy ? "One moment" : first ? (join ? "Join" : "Make account") : "Sign in"}</span></button>
        ${first && html`<${Button} quiet onClick=${() => { setJoin(!join); setError(""); }}>
          ${join ? "Make a new account instead" : "I already have an account on my other computer"}<//>`}
      </form>
    </main>`;
}

const readPlace = () => readHash(location.hash);
/** With several screens open, the one you are using takes the pages you open. */
let into = null;
for (const name of ["pointerdown", "focusin"]) addEventListener(name, () => (into = null), true);
export const go = (...parts) => {
  const hash = `#/${parts.map(encodeURIComponent).join("/")}`;
  if (into) into(hash);
  else location.hash = hash;
};

/** Live events from the server, handed to whichever screens asked. */
const followers = new Set();
export function useEvents(handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const follow = (event) => latest.current(event);
    followers.add(follow);
    return () => followers.delete(follow);
  }, []);
}

function Shell({ onSignOut }) {
  const [state, setState] = useState(null);
  const [files, setFiles] = useState([]);
  const [address, setAddress] = useState(readPlace);
  const [popup, setPopup] = useState(null);
  const [menu, setMenu] = useState(false);
  const [offline, setOffline] = useState(false);

  const load = async () => {
    try {
      const next = await api("/api/state");
      document.title = next.settings.appName;
      setState(next);
    } catch (error) {
      if (error.status === 401) onSignOut();
    }
  };
  const loadFiles = () => api("/api/files").then((data) => setFiles(data.files), () => {});

  useEffect(() => {
    const onHash = () => { setAddress(readPlace()); setMenu(false); };
    addEventListener("hashchange", onHash);
    let timer = null;
    const soon = () => (timer ??= setTimeout(() => { timer = null; load(); }, 150));
    const source = new EventSource("/events");
    source.onopen = () => { setOffline(false); load(); loadFiles(); };
    source.onerror = () => {
      setOffline(true);
      if (source.readyState === EventSource.CLOSED) load();
    };
    source.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.type === "reload") return location.reload();
      if (event.type === "files") loadFiles();
      if (["board", "settings", "state"].includes(event.type)) soon();
      for (const follow of followers) follow(event);
    };
    return () => { removeEventListener("hashchange", onHash); source.close(); };
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setPopup("find");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const seen = state?.settings.setupSeen;
  useEffect(() => {
    if (seen !== false) return;
    setPopup("setup");
    attempt(() => api("/api/settings", { setupSeen: true }));
  }, [seen]);

  const hosts = state?.hosts;
  const threads = state ? mergeThreads(hosts, state.settings.pinnedThreads) : [];
  const all = state ? groupProjects(threads, state.settings.projects) : [];
  const settings = state && { ...state.settings, groups: withProjects(state.settings.groups, all, state.settings.pins) };
  const tabs = useTabs(state && { groups: settings.groups, threads });
  const place = tabs.active ? readHash(tabs.active.hash) : address;
  const section = settings?.groups.find((group) => group.id === tabs.section) ?? null;
  const web = (tabs.active?.panes ?? [{ hash: tabs.active?.hash }]).some((pane) => isWeb(readHash(pane.hash).name));
  const look = settings && { ...settings, accent: section ? colorOf(settings.groups, section) : settings.accent };
  useEffect(() => { if (look) wear(look); }, look ? [look.theme, look.compact, look.accent, look.font, look.size] : []);
  if (!state) return html`<main class="gate"><p class="muted">Opening</p></main>`;

  const visible = new Set(all.filter((project) => !project.hidden).map((project) => project.key));
  const mine = hosts[0];
  const app = {
    state, settings, hosts, me: mine, files, load,
    threads: threads.filter((thread) => visible.has(thread.project.key)),
    projects: all.filter((project) => !project.hidden),
    allProjects: all,
    allThreads: threads,
    section,
    pins: settings.pins,
    events: mergeEvents(hosts),
    mail: mergeMail(hosts),
    popup: setPopup,
    save: async (change) => {
      setState((old) => ({ ...old, settings: { ...old.settings, ...change } }));
      return attempt(() => api("/api/settings", change).then(load));
    },
    openPin: (pin) => (desktop ? go("claude", pin.url) : window.open(pin.url, "_blank", "noopener")),
  };
  // In a section, every page below shows only what belongs to it.
  const view = narrow(app, section);
  const left = setupSteps(app).filter((step) => !step.done).length;
  const waiting = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed").length;

  // Claude's and Codex's own pages are drawn over this one, so there the names must come from the system.
  const tip = (label) => (web && desktop ? { title: label } : { "data-tip": label, "data-tip-side": "right" });
  const link = (name, icon, label, extra) => html`
    <a href=${`#/${name}`} class="nav" aria-label=${label} ...${tip(label)} aria-current=${place.name === name ? "page" : null}>
      <${Icon} name=${icon} size=${18} /><span>${label}</span>${extra}</a>`;

  return html`
    <${Opening} skip=${web || place.name === "thread"} />
    <div class="shell" data-menu=${menu}>
      <button class="scrim" aria-label="Close menu" onClick=${() => setMenu(false)}></button>
      <nav aria-label="Main">
        <a class="brand" href="#/home" aria-label=${settings.appName}><img src="/icon.svg" width="40" height="40" alt="" /><span>${settings.appName}</span></a>
        <div class="navs">
          ${link("home", "home", "Home", waiting ? html`<b class="badge">${waiting}</b>` : null)}
          ${link("threads", "chat", "Threads")}
          ${link("subagents", "branch", "Subagents", app.threads.some((thread) => thread.subagents.active) && html`<i class="dot"></i>`)}
          ${link("calendar", "calendar", "Calendar")}
          ${link("proceeds", "chart", "Proceeds")}
          ${link("files", "file", "Files")}
          <button class="nav" aria-label="Customize" ...${tip("Customize")} onClick=${() => setPopup("customize")}><${Icon} name="sliders" size=${18} /><span>Customize</span></button>
        </div>
        <${SectionList} app=${app} tabs=${tabs} tip=${tip} />
        <div class="navs last">
          ${left > 0 && html`<button class="nav" aria-label="Finish setting up" ...${tip(`Finish setting up, ${count(left, "step")} left`)} onClick=${() => setPopup("setup")}><${Icon} name="steps" size=${18} /><span>Finish setting up</span><b class="badge quiet">${left}</b></button>`}
          <button class="nav" aria-label="Your account" ...${tip(`Signed in as ${state.username}`)} onClick=${() => setPopup({ customize: "account" })}><i class="face">${[...(state.username ?? "?")][0].toUpperCase()}</i><span>${state.username}</span></button>
        </div>
      </nav>
      <div class="stage">
        <div class="phone-bar"><${Button} quiet icon="menu" label="Menu" onClick=${() => setMenu(true)} /><span>${settings.appName}</span></div>
        ${section && html`<${TabStrip} app=${app} tabs=${tabs} />`}
        ${offline && html`<p class="banner" role="status">Homebase is not answering. Trying again</p>`}
        ${tabs.active?.panes ? html`<${Screens} key=${tabs.active.id} app=${app} view=${view} tabs=${tabs} />`
          : isWeb(place.name) ? tabs.active && html`<main class="web" key=${tabs.active.id}><${WebPane} id=${tabs.active.id} which=${place.name} url=${tabs.active.url || place.args[0]} bar /><${Shelf} app=${app} /></main>`
          : html`<${Screen} app=${app} view=${view} place=${place} />`}
      </div>
      ${(popup === "setup" || popup?.setup) && html`<${Setup} app=${app} start=${popup.setup} onClose=${() => setPopup(null)} />`}
      ${(popup === "section" || popup?.section) && html`<${SectionPopup} app=${app} id=${popup.section} onClose=${() => setPopup(null)} />`}
      ${popup === "updates" && html`<${UpdatesPopup} app=${app} onClose=${() => setPopup(null)} />`}
      ${popup === "water" && html`<${WaterPopup} onClose=${() => setPopup(null)} />`}
      ${popup === "find" && html`<${Finder} app=${app} onClose=${() => setPopup(null)} />`}
      ${(popup === "customize" || popup?.customize) && html`<${Customize} app=${app} at=${popup.customize} onClose=${() => setPopup(null)} onSignOut=${onSignOut} />`}
      ${popup?.event && html`<${EventPopup} event=${popup.event} onClose=${() => setPopup(null)} />`}
      <${Tips} />
    </div>`;
}

const PAGES = { claude: "https://claude.ai/", codex: "https://chatgpt.com/codex" };

const isWeb = (name) => name === "claude" || name === "codex";

/** One page of Homebase itself. */
function Screen({ app, view, place: { name, args } }) {
  if (name === "thread") return html`<${ThreadView} key=${args[1]} app=${app} host=${args[0]} id=${args[1]} provider=${args[2]} thread=${app.allThreads.find((item) => item.id === args[1]) ?? null} />`;
  if (name === "new") return html`<${NewThread} key=${args.join()} app=${app} project=${args[0]} provider=${args[1]} />`;
  if (name === "threads") return html`<${ThreadList} app=${view} />`;
  if (name === "subagents") return html`<${SubagentsView} app=${view} />`;
  if (name === "calendar") return html`<${CalendarView} app=${view} />`;
  if (name === "proceeds") return html`<${ProceedsView} app=${view} />`;
  if (name === "project") return html`<${ProjectView} key=${args[0]} app=${app} id=${args[0]} />`;
  if (name === "files") return html`<${FilesView} app=${app} />`;
  return html`<${Home} key=${app.section?.id ?? ""} app=${view} />`;
}

/** Two or more screens next to each other in one tab. */
function Screens({ app, view, tabs }) {
  const { panes } = tabs.active;
  useEffect(() => () => { into = null; }, []);
  const across = panes.length < 4 ? panes.length : Math.ceil(panes.length / 2);
  return html`<main class="web">
    <div class="panes" style=${{ "--across": across }}>${panes.map((pane, at) => {
      const place = readHash(pane.hash);
      const { label, icon } = describe(pane, app);
      const open = (hash) => tabs.setPane(pane.id, { hash, title: "", url: "" });
      const take = () => { into = open; };
      return html`<section class="screen" key=${pane.id} aria-label=${label} style=${{ "--i": at }} onPointerDownCapture=${take} onFocusInCapture=${take}
        onClickCapture=${(event) => {
          const link = event.target.closest('a[href^="#/"]');
          if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          open(link.getAttribute("href"));
        }}>
        <header><${Icon} name=${icon} /><strong>${label}</strong>
          ${isWeb(place.name) && html`<${WebTools} id=${pane.id} which=${place.name} />`}
          ${pane.hash && html`<${Button} quiet onClick=${() => open("")}>Change<//>`}
          <${Button} quiet icon="close" label=${`Close ${label}`} onClick=${() => tabs.closePane(pane.id)} /></header>
        ${!pane.hash ? html`<${Chooser} app=${view} onPick=${open} />`
          : isWeb(place.name) ? html`<${WebPane} key=${pane.hash} id=${pane.id} which=${place.name} url=${pane.url || place.args[0]} />`
          : html`<${Screen} key=${pane.hash} app=${app} view=${view} place=${place} />`}</section>`;
    })}</div>
    ${panes.some((pane) => isWeb(readHash(pane.hash).name)) && html`<${Shelf} app=${app} />`}
  </main>`;
}

const WebTools = ({ id, which }) => desktop && html`<${Button} quiet icon="back" label="Back" onClick=${() => desktop.back(id, which)} />
  <${Button} quiet onClick=${() => desktop.go(id, which, PAGES[which])}>Start page<//>`;

/** Where the real pages go right now. The desktop window draws them over the empty boxes here, so it gets the whole list at once. */
const spots = new Map();
let telling = null;
const tell = () => (telling ??= setTimeout(() => {
  telling = null;
  desktop.show([...spots.values()].map(({ box, ...spot }) => {
    const { x, y, width, height } = box.getBoundingClientRect();
    return { ...spot, x, y, width, height };
  }));
}));

function WebPane({ id, which, url, bar }) {
  const box = useRef(null);
  useEffect(() => {
    if (!desktop) return;
    const spot = {};
    spots.set(spot, { box: box.current, tab: id, id: which, url });
    const watcher = new ResizeObserver(tell);
    watcher.observe(box.current);
    tell();
    return () => { watcher.disconnect(); spots.delete(spot); tell(); };
  }, []);
  // Closing or adding a screen moves the others.
  useEffect(() => { if (desktop) tell(); });
  if (!desktop)
    return html`<div class="page narrow"><h1>${which === "codex" ? "Codex" : "Claude"}</h1>
      <p class="muted">The full pages open inside the desktop window. Here they open in a new tab</p>
      <a class="button primary" href=${PAGES[which]} target="_blank" rel="noopener"><span>Open ${which === "codex" ? "Codex" : "Claude"}</span></a></div>`;
  return html`${bar && html`<header class="web-bar"><strong>${which === "codex" ? "Codex" : "Claude"}</strong><${WebTools} id=${id} which=${which} /></header>`}
    <div class="pane" ref=${box}></div>`;
}

function Root() {
  const [hello, setHello] = useState(null);
  const load = () => api("/api/hello").then((data) => { wear(data.look); setHello(data); }, () => setTimeout(load, 1000));
  useEffect(() => { load(); }, []);
  return html`${!hello
    ? null
    : hello.signedIn
      ? html`<${Shell} onSignOut=${load} />`
      : html`<${SignIn} hello=${hello} onDone=${load} />`}<${Toasts} />`;
}

render(html`<${Root} />`, document.getElementById("app"));
