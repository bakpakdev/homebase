// Threads: the list, one conversation, the message box, and Allow or Deny.
import { ago, api, attempt, Button, desktop, Disc, html, Icon, Mark, Popup, State, toast, upload, useEffect, useRef, useState } from "/ui.js";
import { PageHead } from "/motion.js";
import { takeDrop } from "/files.js";
import { Choice, FolderPicker, ModelPicker } from "/picker.js";
import { deskHash, effortOf, modelChoices, seatOf } from "/board.js";
import { titleOf } from "/terminal.js";
import { go, useEvents } from "/app.js";
import { marked } from "/lib/marked";
import DOMPurify from "/lib/purify";

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
  // A picture address in an answer could carry information out, so pictures are not loaded.
  if (node.tagName === "IMG") node.removeAttribute("src");
});
const clean = (text) => DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }), { FORBID_TAGS: ["style", "form", "input"], FORBID_ATTR: ["style", "class", "id"] });
function Markdown({ text }) {
  return html`<div class="words" dangerouslySetInnerHTML=${{ __html: clean(text) }}></div>`;
}

export const ThreadRow = ({ thread, href = `#/thread/${thread.host}/${thread.id}/${thread.provider}` }) => html`
  <a class="row" href=${href}>
    <${Disc} provider=${thread.provider} size=${28} />
    <span class="title">${thread.pinned && html`<${Icon} name="pin" size=${12} /> `}${thread.title}</span>
    ${thread.subagents.active > 0 && html`<small class="subs">${thread.subagents.active} of ${thread.subagents.total} subagents</small>`}
    <${State} state=${thread.state} />
    <small class="where">${thread.project.name}</small><small class="where">${thread.places.join(", ")}</small>
    <small class="when">${ago(thread.lastActivityAt)}</small>
  </a>`;

/** Allow or Deny, or the choices of a question. */
export function Ask({ thread, request }) {
  const [picks, setPicks] = useState({});
  const [sent, setSent] = useState(false);
  useEffect(() => { setSent(false); setPicks({}); }, [request.id]);
  const answer = async (allow, answers) => {
    setSent(true);
    if (!(await attempt(() => api("/api/answer", { id: thread.id, requestId: request.id, allow, answers }, thread.host)))) setSent(false);
  };
  if (request.kind === "question") {
    const ready = request.questions.every((question) => picks[question.id]);
    const pick = (question, label) => {
      const old = picks[question.id]?.split(", ") ?? [];
      const next = question.many ? (old.includes(label) ? old.filter((item) => item !== label) : [...old.filter(Boolean), label]).join(", ") : label;
      setPicks({ ...picks, [question.id]: next });
    };
    return html`<div class="ask">
      ${request.questions.map((question) => html`<fieldset key=${question.id}><legend>${question.text}</legend>
        ${question.options.map((option) => html`<button type="button" key=${option.label} class="option"
          aria-pressed=${(picks[question.id]?.split(", ") ?? []).includes(option.label)} onClick=${() => pick(question, option.label)}>
          <b>${option.label}</b>${option.detail && html`<small>${option.detail}</small>`}</button>`)}
        <input placeholder="Or type your own answer" onInput=${(event) => setPicks({ ...picks, [question.id]: event.target.value })} />
      </fieldset>`)}
      <div class="actions"><${Button} disabled=${sent} onClick=${() => answer(false)}>Skip<//>
        <${Button} primary disabled=${sent || !ready} onClick=${() => answer(true, picks)}>Answer<//></div></div>`;
  }
  return html`<div class="ask"><strong>${request.title}</strong>${request.detail && html`<pre>${request.detail}</pre>`}
    <div class="actions"><${Button} disabled=${sent} onClick=${() => answer(false)}>Deny<//>
      <${Button} primary disabled=${sent} onClick=${() => answer(true)}>Allow<//></div></div>`;
}

const MODES = [
  { id: "ask", name: "Ask before changes", note: "You allow or deny each one" },
  { id: "edits", name: "Allow file edits", note: "Still asks before other things" },
  { id: "plan", name: "Plan only", note: "Thinks it through, changes nothing" },
];
const drafts = new Map();
/** Puts words in the box of a new thread, also when it is already open. */
export function draft(text, project = "") {
  drafts.set(`new:${project}`, text);
  dispatchEvent(new CustomEvent("draft", { detail: { key: `new:${project}`, text } }));
}
/** Puts something below what is already in the box of a thread that is open. You still send it yourself. */
export const addToMessage = (id, text) => dispatchEvent(new CustomEvent("draft", { detail: { key: id, text, add: true } }));

/** Claude or Codex, and with `terminal` also a command line. */
export const WhoPick = ({ value, onPick, terminal }) => html`<div class="switch who-pick" role="group" aria-label="Start with">${[["claude", "Claude", "claude"], ["codex", "Codex", "codex"], ...(terminal ? [["terminal", "Terminal", "prompt"]] : [])].map(([id, name, icon]) => html`
  <button type="button" key=${id} aria-pressed=${value === id} onClick=${() => onPick(id)}><${Icon} name=${icon} size=${14} />${name}</button>`)}</div>`;

/** Copies a shelf file to the other computer, for a thread that runs there. */
async function lend(name, host) {
  const file = await fetch(`/api/file?name=${encodeURIComponent(name)}`);
  if (!file.ok) throw new Error(`${name} is no longer on the shelf`);
  return upload(new File([await file.blob()], name), host);
}

/** The message box. With `fresh` it starts a new thread, so it also asks where and with whom. `last` is the model and effort a thread used last, which a reply carries on with. `at` is the folder it starts in, and `onTerminal` offers a terminal too. */
export function Composer({ app, thread, fresh, project, provider: wanted, first = "", onSent, running, last, at, onTerminal }) {
  const key = thread?.id ?? `new:${project ?? ""}`;
  const saved = localStorage;
  const [text, setText] = useState(drafts.get(key) ?? first);
  const [provider, setProvider] = useState(thread?.provider ?? wanted ?? saved.provider ?? "claude");
  const [mode, setMode] = useState(saved.mode ?? "ask");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [names, setNames] = useState([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  // Projects of the section you are in come first.
  const near = (item) => Number(!!app.section?.projects.includes(item.key));
  const places = app.projects
    .toSorted((a, b) => near(b) - near(a))
    .filter((item) => !project || item.key === project)
    .flatMap((item) => item.places.filter((place) => place.ready).map((place) => ({ ...place, name: item.name, near: near(item) })));
  const [where, setWhere] = useState(at ?? null);
  // In a section, its own project on the other computer comes before another project here.
  const ours = places.filter((place) => place.near);
  const chosen = where ?? (ours.length ? ours : places).find((place) => place.host === app.me.id) ?? ours[0] ?? places[0] ?? null;
  const host = thread?.host ?? chosen?.host ?? app.me.id;
  const models = app.hosts.find((item) => item.id === host)?.models?.[provider] ?? [];
  const { list: choices, own } = modelChoices(models, thread ? (last ?? {}) : null);
  const picked = choices.find((item) => item.id === model) ?? own;
  // Nothing is sent for what it does by itself, so your own settings keep counting.
  const asked = effortOf({ ...picked, effort: "" }, effort, last);
  const box = useRef(null);
  const picker = useRef(null);
  useEffect(() => {
    drafts.set(key, text);
    if (box.current) { box.current.style.height = "auto"; box.current.style.height = `${Math.min(box.current.scrollHeight, 280)}px`; }
  }, [text]);
  useEffect(() => {
    const take = ({ detail }) => {
      if (detail.key !== key) return;
      setText((old) => (detail.add && old.trim() ? `${old.trimEnd()}\n\n${detail.text}` : detail.text));
      if (detail.add) box.current?.focus();
    };
    addEventListener("draft", take);
    return () => removeEventListener("draft", take);
  }, [key]);
  const add = (list) => setNames((old) => [...new Set([...old, ...list])]);

  const send = async () => {
    if (busy || (!text.trim() && !names.length)) return;
    if (!thread && !chosen) return picker.current.click();
    setBusy(true);
    const files = host === app.me.id ? names : await attempt(() => Promise.all(names.map((name) => lend(name, host))));
    if (!files) return setBusy(false);
    const cwd = thread ? undefined : chosen.root;
    const result = await attempt(() => api("/api/send", { provider, id: thread?.id ?? null, cwd, text, files, mode, model: picked === own ? "" : picked.id, effort: asked }, host));
    setBusy(false);
    if (!result) return;
    setText("");
    drafts.delete(key);
    setNames([]);
    onSent?.(host, result.id, provider);
  };
  return html`
    <form class="composer" data-over=${over} onSubmit=${(event) => { event.preventDefault(); send(); }}
      onDragOver=${(event) => { event.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
      onDrop=${async (event) => { event.preventDefault(); setOver(false); add(await takeDrop(event, app.files)); }}>
      <textarea ref=${box} rows=${fresh ? 2 : 1} value=${text} aria-label="Message" enterkeyhint="send"
        placeholder=${thread ? `Reply to ${provider === "claude" ? "Claude" : "Codex"}` : "What should they work on"}
        onInput=${(event) => setText(event.target.value)}
        onKeyDown=${(event) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); } }}></textarea>
      ${names.length > 0 && html`<div class="chips">${names.map((name) => html`<button type="button" class="chip" key=${name} title="Remove" onClick=${() => setNames(names.filter((item) => item !== name))}>
        <${Icon} name="file" /><span>${name}</span><${Icon} name="close" size=${12} /></button>`)}</div>`}
      <div class="controls"><div class="options">
        <label class="button quiet square" title="Add files"><${Icon} name="clip" /><input type="file" multiple hidden aria-label="Add files" onChange=${async (event) => {
          for (const file of [...event.target.files]) { const name = await attempt(() => upload(file)); if (name) add([name]); } event.target.value = ""; }} /></label>
        ${fresh && html`
          <${WhoPick} value=${provider} terminal=${!!onTerminal} onPick=${(id) => { if (id === "terminal") return onTerminal(chosen); setProvider(id); setModel(""); saved.provider = id; }} />
          <${FolderPicker} places=${places} value=${chosen} onPick=${(place) => { setWhere(place); box.current?.focus(); }} many=${app.hosts.length > 1} me=${app.me.id} button=${picker} />`}
        <${Choice} name="What it may do" options=${MODES} value=${mode} onPick=${(id) => { setMode(id); saved.mode = id; }} />
        ${models.length > 0 && html`<${ModelPicker} models=${choices} value=${picked} onPick=${setModel} effort=${effortOf(picked, effort, last)} chosen=${!!effort && asked === effort} onEffort=${setEffort} />`}
        </div>
        ${running && html`<${Button} icon="stop" label="Stop" onClick=${() => attempt(() => api("/api/stop", { id: thread.id }, thread.host))} />`}
        <button class="button primary square" aria-label="Send" title="Send" disabled=${busy || (!text.trim() && !names.length)}><${Icon} name="send" /></button>
      </div>
    </form>`;
}

export function Row({ item }) {
  if (item.kind === "user") return html`<div class="said">${item.text}</div>`;
  if (item.kind === "text") return html`<${Markdown} text=${item.text} />`;
  if (item.kind === "note") return html`<p class="note">${item.text}</p>`;
  return html`<details class="tool" data-status=${item.status}><summary><i></i><span>${item.title}</span></summary>${item.text && html`<pre>${item.text}</pre>`}</details>`;
}

/** What was on screen before switching tabs, so coming back is instant. */
const seen = new Map();

/** One conversation, kept up to date while it runs. */
export function useConversation(app, { host, id, provider, thread }) {
  const [items, setItems] = useState(seen.get(id) ?? null);
  useEffect(() => {
    if (!items || !id) return;
    seen.delete(id);
    seen.set(id, items);
    if (seen.size > 20) seen.delete(seen.keys().next().value);
  }, [items]);
  const [live, setLive] = useState({ state: "idle", request: null });
  const [problem, setProblem] = useState("");
  const [last, setLast] = useState(null);
  const load = async () => {
    try {
      const data = await api(`/api/thread?provider=${provider}&id=${id}`, undefined, host === app.me.id ? undefined : host);
      setItems(data.items);
      setLast(data.last ?? null);
      setLive({ state: data.state, request: data.request });
      setProblem("");
    } catch (error) { setProblem(error.message); }
  };
  // Also runs when the desktop app adds to this thread.
  const changed = thread?.elsewhere || live.state === "idle" ? thread?.lastActivityAt : "";
  useEffect(() => { if (id) load(); else { setItems(null); setLive({ state: "idle", request: null }); setProblem(""); } }, [id, changed]);

  useEvents((event) => {
    if (event.id !== id || (event.host ?? app.me.id) !== host) return;
    if (event.type === "state") setLive({ state: event.state, request: event.request });
    if (event.type === "item")
      setItems((old) => {
        const list = old ?? [];
        const at = list.findIndex((item) => item.id === event.item.id);
        return at < 0 ? [...list, event.item] : list.map((item, index) => (index === at ? event.item : item));
      });
    if (event.type === "delta") setItems((old) => (old ?? []).map((item) => (item.id === event.itemId ? { ...item, text: item.text + event.text } : item)));
  });
  return { items, live, problem, last };
}

/** One conversation. `tools` are more buttons on top. */
export function ThreadView({ app, host, id, provider, thread, tools }) {
  const { items, live, problem, last } = useConversation(app, { host, id, provider, thread });
  const [memory, setMemory] = useState(null);
  const [limit, setLimit] = useState(150);
  const end = useRef(null);
  const page = useRef(null);
  const stick = useRef(true);
  const target = host === app.me.id ? undefined : host;
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: "end" }); }, [items, live]);

  const running = live.state === "working" || live.state === "needs";
  const pinned = app.settings.pinnedThreads.includes(id);
  const known = thread ?? { id, host, provider, title: "New thread", project: null, places: [] };
  const here = { ...known, host };
  return html`
    <main class="conversation" ref=${page} onScroll=${(event) => {
      const box = event.currentTarget;
      stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    }}>
      <header class="top">
        <div class="name"><h1>${known.title}</h1>
          <p class="muted"><${Mark} provider=${provider} /> ${known.project && html`<a href=${`#/project/${encodeURIComponent(known.project.key)}`}>${known.project.name}</a>`} <span>${known.places.join(", ")}</span></p></div>
        ${known.project && html`<${Button} quiet onClick=${async () => {
          const data = await attempt(() => api(`/api/memory?root=${encodeURIComponent(known.cwd)}`, undefined, target));
          if (data) setMemory(data.files);
        }}>Memory<//>`}
        <${Button} quiet icon="pin" label=${pinned ? "Unpin" : "Pin"} aria-pressed=${pinned} onClick=${() =>
          app.save({ pinnedThreads: pinned ? app.settings.pinnedThreads.filter((item) => item !== id) : [...app.settings.pinnedThreads, id] })} />
        ${tools}
      </header>
      <div class="log">
        ${problem && html`<p class="problem">${problem}</p>`}
        ${!items && !problem && html`<p class="muted">Opening</p>`}
        ${items?.length > limit && html`<${Button} onClick=${() => { stick.current = false; setLimit(limit + 300); }}>Show earlier messages<//>`}
        ${items?.slice(-limit).map((item) => html`<${Row} key=${item.id} item=${item} />`)}
        ${live.request && html`<${Ask} thread=${here} request=${live.request} />`}
        ${live.state === "working" && html`<p class="working"><i class="dot"></i>Working</p>`}
        ${!running && thread?.elsewhere && thread.state === "working" && html`<p class="note">Also active in another app</p>`}
        ${known.hasFolder === false && html`<p class="note">This thread is from your other computer. To carry it on here, put the project at ${known.cwd}</p>`}
      </div>
      <div class="foot"><${Composer} app=${app} thread=${here} running=${running} last=${last} onSent=${() => (stick.current = true)} /></div>
      <div ref=${end}></div>
      ${memory && html`<${Popup} title="Memory" wide onClose=${() => setMemory(null)}><${MemoryFiles} files=${memory} /><//>`}
    </main>`;
}

export const MemoryFiles = ({ files }) => files.length
  ? files.map((file) => html`<details class="memory" key=${file.path}><summary>${file.name}</summary><small>${file.path}</small><${Markdown} text=${file.text} /></details>`)
  : html`<p class="empty">Nothing saved for this project yet</p>`;

export const NewThread = ({ app, project, provider }) => {
  const own = project === "app";
  const recent = app.threads.filter((thread) => !app.section || app.section.projects.includes(thread.project.key)).slice(0, 6);
  return html`<main class="page narrow center"><${PageHead} app=${app} title=${own ? "Change this app" : "New thread"}>
      ${!own && html`<${Button} icon="chat" onClick=${() => go("threads", "all")}>View all threads<//>`}<//>
    ${own && html`<p class="muted">Say what you want different. Claude edits the app's own files, and this window updates by itself. Press Restart in Customize after bigger changes</p>`}
    <${Composer} app=${own ? withApp(app) : app} fresh project=${own ? "app" : project || undefined} provider=${provider}
      onSent=${(host, id, who) => go("thread", host, id, who)} />
    ${!project && html`
      <div class="actions left"><${Button} icon="arrow" onClick=${() => openPage("claude")}>Claude page<//><${Button} icon="arrow" onClick=${() => openPage("codex")}>Codex page<//></div>
      ${recent.length > 0 && html`<section class="card"><header><h2>Carry on with</h2></header>
        <ul class="rows">${recent.map((thread) => html`<li key=${thread.id}><${ThreadRow} thread=${thread} /></li>`)}</ul></section>`}`}</main>`;
};
/** Something new on the Threads page. */
export const NewChat = ({ app, at, onSent, onTerminal }) => html`<div class="page narrow new-chat"><h1>New chat</h1>
  <${Composer} app=${app} fresh at=${at} onSent=${onSent} onTerminal=${onTerminal} /></div>`;
/** Always a fresh page, so several can be open next to each other. */
const openPage = (which) => go(which, "", Math.random().toString(36).slice(2, 8));
/** The app's own folder, as a project to start a thread in. */
const withApp = (app) => ({
  ...app,
  projects: [{ key: "app", name: app.settings.appName, places: [{ host: app.me.id, hostName: app.me.name, root: app.me.app, ready: true }] }],
});

/** Every thread. On the Threads page (`desk`) it has your terminals too. */
export function ThreadList({ app, desk, terminals, onBack }) {
  const [find, setFind] = useState("");
  const [who, setWho] = useState("all");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const list = app.threads.filter((thread) =>
    (who === "all" || thread.provider === who) &&
    words.every((word) => `${thread.title} ${thread.project.name} ${thread.places.join(" ")}`.toLowerCase().includes(word)));
  const shells = who === "all" || who === "terminal" ? (terminals ?? []).filter((item) => words.every((word) => `${titleOf(item)} ${item.folder}`.toLowerCase().includes(word))).toReversed() : [];
  const groups = [["Pinned", list.filter((t) => t.pinned)]];
  const day = (iso) => new Date(iso).toDateString();
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  const rest = list.filter((t) => !t.pinned);
  groups.push(["Today", rest.filter((t) => day(t.lastActivityAt) === today)], ["Yesterday", rest.filter((t) => day(t.lastActivityAt) === yesterday)],
    ["Earlier", rest.filter((t) => ![today, yesterday].includes(day(t.lastActivityAt)))]);
  return html`<main class="page">
    <${PageHead} app=${app} title=${desk ? "All threads" : "Threads"}>${desk && html`<${Button} icon="back" onClick=${onBack}>Back<//>`}<${Button} primary icon="plus" onClick=${() => go("threads")}>${desk ? "New" : "New thread"}<//><//>
    <div class="filters"><input type="search" placeholder="Search" aria-label="Search threads" value=${find} onInput=${(event) => setFind(event.target.value)} />
      <div class="switch" role="group" aria-label="Show">${[["all", "All"], ["claude", "Claude"], ["codex", "Codex"], ...(terminals ? [["terminal", "Terminals"]] : [])].map(([id, label]) => html`
        <button type="button" key=${id} aria-pressed=${who === id} onClick=${() => setWho(id)}>${label}</button>`)}</div></div>
    ${shells.length > 0 && html`<section class="card"><header><h2>Terminals</h2></header><ul class="rows">${shells.map((item) => html`<li key=${item.id}><a class="row" href=${deskHash(`terminal/${item.id}`)}>
      <span class="disc plain"><${Icon} name="prompt" /></span><span class="title">${titleOf(item)}</span>${!item.open && html`<small>Ended</small>`}<small class="where">${item.folder}</small><small class="when">${ago(item.at)}</small></a></li>`)}</ul></section>`}
    ${groups.filter(([, threads]) => threads.length).map(([name, threads]) => html`<section class="card" key=${name}><header><h2>${name}</h2></header>
      <ul class="rows">${threads.map((thread) => html`<li key=${thread.id}><${ThreadRow} thread=${thread} href=${desk && deskHash(seatOf(thread)) || undefined} /></li>`)}</ul></section>`)}
    ${!list.length && !shells.length && html`<p class="empty">No threads match</p>`}
  </main>`;
}
