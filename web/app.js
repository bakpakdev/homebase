// The frame around every screen: sign-in, the sidebar, and which screen is open.
import { api, attempt, Button, desktop, html, Icon, render, Toasts, useEffect, useRef, useState } from "/ui.js";
import { groupProjects, mergeEvents, mergeThreads, readHash } from "/board.js";
import { Home } from "/home.js";
import { NewThread, ThreadList, ThreadView } from "/thread.js";
import { CalendarView } from "/calendar.js";
import { ProjectView } from "/project.js";
import { FilesView, Shelf } from "/files.js";
import { SectionList, SectionPopup, SectionView, TabStrip, useTabs } from "/sections.js";
import { Finder } from "/find.js";
import { Setup, setupSteps } from "/setup.js";
import { Customize } from "/customize.js";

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
export const go = (...parts) => (location.hash = `/${parts.map(encodeURIComponent).join("/")}`);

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
      wear(next.settings);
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

  const settings = state?.settings;
  const hosts = state?.hosts;
  const threads = state ? mergeThreads(hosts, settings.pinnedThreads) : [];
  const tabs = useTabs(state && { groups: settings.groups, threads });
  const place = tabs.active ? readHash(tabs.active.hash) : address;
  const web = ["claude", "codex", "both"].includes(place.name);
  useEffect(() => { if (!web) desktop?.show([]); }, [web]);
  if (!state) return html`<main class="gate"><p class="muted">Opening</p></main>`;

  const all = groupProjects(threads, settings.projects);
  const visible = new Set(all.filter((project) => !project.hidden).map((project) => project.key));
  const mine = hosts[0];
  const app = {
    state, settings, hosts, me: mine, files, load,
    threads: threads.filter((thread) => visible.has(thread.project.key)),
    projects: all.filter((project) => !project.hidden),
    allProjects: all,
    allThreads: threads,
    section: settings.groups.find((group) => group.id === tabs.section) ?? null,
    events: mergeEvents(hosts),
    popup: setPopup,
    save: async (change) => {
      setState((old) => ({ ...old, settings: { ...old.settings, ...change } }));
      if ("theme" in change || "accent" in change || "font" in change || "size" in change || "compact" in change)
        wear({ ...settings, ...change });
      return attempt(() => api("/api/settings", change).then(load));
    },
    openPin: (pin) => (desktop ? go("claude", pin.url) : window.open(pin.url, "_blank", "noopener")),
  };
  const left = setupSteps(app).filter((step) => !step.done).length;
  const waiting = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed").length;

  const link = (name, icon, label, extra) => html`
    <a href=${`#/${name}`} class="nav" aria-current=${place.name === name ? "page" : null}>
      <${Icon} name=${icon} /><span>${label}</span>${extra}</a>`;

  const { args } = place;
  let screen;
  if (place.name === "thread") {
    const thread = threads.find((item) => item.id === args[1]) ?? null;
    screen = html`<${ThreadView} key=${args[1]} app=${app} host=${args[0]} id=${args[1]} provider=${args[2]} thread=${thread} />`;
  } else if (place.name === "new") screen = html`<${NewThread} key=${args.join()} app=${app} project=${args[0]} provider=${args[1]} />`;
  else if (place.name === "threads") screen = html`<${ThreadList} app=${app} />`;
  else if (place.name === "calendar") screen = html`<${CalendarView} app=${app} />`;
  else if (place.name === "project") screen = html`<${ProjectView} key=${args[0]} app=${app} id=${args[0]} />`;
  else if (place.name === "files") screen = html`<${FilesView} app=${app} />`;
  else if (place.name === "section" && app.section) screen = html`<${SectionView} key=${app.section.id} app=${app} />`;
  else if (web) screen = tabs.active && html`<${WebPages} key=${tabs.active.id} app=${app} which=${place.name} tab=${tabs.active} url=${tabs.active.url || args[0]} />`;
  else screen = html`<${Home} app=${app} />`;

  return html`
    <div class="shell" data-menu=${menu}>
      <button class="scrim" aria-label="Close menu" onClick=${() => setMenu(false)}></button>
      <nav aria-label="Main">
        <a class="brand" href="#/home"><img src="/icon.svg" width="24" height="24" alt="" /><span>${settings.appName}</span></a>
        <div class="navs">
          ${link("home", "home", "Home", waiting ? html`<b class="badge">${waiting}</b>` : null)}
          ${link("threads", "chat", "Threads")}
          ${link("calendar", "calendar", "Calendar")}
          ${link("files", "file", "Files", files.length ? html`<small>${files.length}</small>` : null)}
        </div>
        <div class="navs">
          <h3>Your accounts</h3>
          ${link("claude", "arrow", "Claude")}
          ${link("codex", "arrow", "Codex")}
          ${desktop && link("both", "columns", "Side by side")}
        </div>
        <${SectionList} app=${app} tabs=${tabs} place=${place} />
        <div class="navs">
          ${left > 0 && html`<button class="nav" onClick=${() => setPopup("setup")}><${Icon} name="steps" /><span>Finish setting up</span><small>${left}</small></button>`}
          <button class="nav" onClick=${() => setPopup("customize")}><${Icon} name="sliders" /><span>Customize</span></button>
        </div>
      </nav>
      <div class="stage">
        <div class="phone-bar"><${Button} quiet icon="menu" label="Menu" onClick=${() => setMenu(true)} /><span>${settings.appName}</span></div>
        <${TabStrip} app=${app} tabs=${tabs} />
        ${offline && html`<p class="banner" role="status">Homebase is not answering. Trying again</p>`}
        ${screen}
      </div>
      ${popup === "setup" && html`<${Setup} app=${app} onClose=${() => setPopup(null)} />`}
      ${(popup === "section" || popup?.section) && html`<${SectionPopup} app=${app} id=${popup.section} onClose=${() => setPopup(null)} />`}
      ${popup === "find" && html`<${Finder} app=${app} onClose=${() => setPopup(null)} />`}
      ${popup === "customize" && html`<${Customize} app=${app} onClose=${() => setPopup(null)} onSignOut=${onSignOut} />`}
    </div>`;
}

const PAGES = { claude: "https://claude.ai/", codex: "https://chatgpt.com/codex" };

/** The real Claude and Codex pages. The desktop window draws them over the empty boxes here. */
function WebPages({ app, which, url, tab }) {
  const boxes = useRef({});
  const ids = which === "both" ? ["claude", "codex"] : [which];
  useEffect(() => {
    if (!desktop) return;
    const place = () =>
      desktop.show(ids.map((id) => {
        const { x, y, width, height } = boxes.current[id].getBoundingClientRect();
        return { tab: tab.id, id, x, y, width, height, url: which === "both" ? null : url };
      }));
    place();
    const watcher = new ResizeObserver(place);
    for (const id of ids) watcher.observe(boxes.current[id]);
    return () => watcher.disconnect();
  }, []);

  if (!desktop)
    return html`<main class="page narrow"><h1>${which === "codex" ? "Codex" : "Claude"}</h1>
      <p class="muted">The full pages open inside the desktop window. Here they open in a new tab</p>
      <a class="button primary" href=${PAGES[which] ?? PAGES.claude} target="_blank" rel="noopener"><span>Open ${which === "codex" ? "Codex" : "Claude"}</span></a></main>`;
  return html`
    <main class="web">
      <div class="panes">
        ${ids.map((id) => html`<section key=${id}>
          <header>
            <${Button} quiet icon="back" label="Back" onClick=${() => desktop.back(tab.id, id)} />
            <strong>${id === "claude" ? "Claude" : "Codex"}</strong>
            <${Button} quiet onClick=${() => desktop.go(tab.id, id, PAGES[id])}>Start page<//>
          </header>
          <div class="pane" ref=${(node) => { if (node) boxes.current[id] = node; }}></div>
        </section>`)}
      </div>
      <${Shelf} app=${app} />
    </main>`;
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
