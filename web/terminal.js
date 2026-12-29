// The terminal: Claude, Codex or an ordinary command line, in the folder of the project you are in.
import { api, attempt, Button, html, Icon, useEffect, useRef, useState } from "/ui.js";
import { PageHead } from "/motion.js";
import { FolderPicker } from "/picker.js";
import { Terminal } from "/lib/xterm";
import { FitAddon } from "/lib/fit";

/** Name, icon and a few words for each thing a terminal can start with. */
export const RUNS = { claude: ["Claude Code", "claude", "In your folder"], codex: ["Codex CLI", "codex", "In your folder"], shell: ["Command line", "prompt", "For anything else"] };

/** One terminal on screen. It keeps running when you look at something else. */
function Screen({ id }) {
  const box = useRef(null);
  useEffect(() => {
    const size = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--size"), 10) || 14;
    const term = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Mono", "Cascadia Code", Menlo, Consolas, monospace', fontSize: Math.max(12, size - 1), cursorBlink: true, scrollback: 5000,
      theme: { background: "#15171b", foreground: "#e8eaee", cursor: "#e8eaee", cursorAccent: "#15171b", selectionBackground: "#4a5160" } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    // One after the other, so letters never change places.
    let line = Promise.resolve();
    const post = (path, body) => { line = line.then(() => api(path, { id, ...body })).catch(() => {}); };
    // What came before is drawn again on opening. The terminal's own answers to that must not be typed into it.
    let old = true;
    term.onData((text) => old || post("/api/terminal/write", { text }));
    term.onResize(({ cols, rows }) => post("/api/terminal/size", { cols, rows }));
    // Copy with the usual keys when something is selected. Without that, Ctrl+C still stops a program.
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !(event.ctrlKey || event.metaKey) || event.altKey) return true;
      const key = event.key.toLowerCase();
      if (key === "c" && term.hasSelection()) { navigator.clipboard.writeText(term.getSelection()); term.clearSelection(); event.preventDefault(); return false; }
      return key !== "v";
    });
    const source = new EventSource(`/api/terminal/follow?id=${id}`);
    source.onopen = () => { old = true; term.reset(); };
    source.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.text) term.write(event.text, () => { old = false; });
      if (event.done) { source.close(); term.write("\r\n\x1b[90mThis terminal has ended\x1b[0m\r\n"); }
    };
    const ready = setTimeout(() => { old = false; }, 500);
    const watcher = new ResizeObserver(() => fit.fit());
    watcher.observe(box.current);
    term.focus();
    return () => { clearTimeout(ready); source.close(); watcher.disconnect(); term.dispose(); };
  }, []);
  return html`<div class="term" ref=${box}></div>`;
}

const Box = ({ item, onClose }) => html`<section class="shell-box"><header><${Icon} name=${RUNS[item.run][1]} /><strong>${RUNS[item.run][0]}</strong><small>${item.cwd}</small>
  <${Button} quiet onClick=${onClose}>End<//></header><${Screen} key=${item.id} id=${item.id} /></section>`;

/** Folders of these projects that are on this computer. */
const foldersOf = (app) => app.projects.flatMap((project) => project.places.filter((place) => place.host === app.me.id && place.ready).map((place) => ({ ...place, name: project.name })));
/** Where a terminal starts when you pick nothing. The server fills in the path. */
const homeOf = (app) => ({ name: "Home folder", host: app.me.id, root: "" });
const begin = (run, cwd) => attempt(() => api("/api/terminal", { run, cwd }));
const read = (setProblem) => api("/api/terminal").then((data) => data.terminals, (error) => { setProblem(error.message); return null; });

/** Which terminal belongs to which tab, as long as Homebase is open. */
const mine = new Map(Object.entries(JSON.parse(sessionStorage.terminals ?? "{}")));

/** A tab of its own. It starts what you picked as soon as you open it. */
export function TerminalTab({ app, run, tab }) {
  const folders = foldersOf(app);
  const [item, setItem] = useState(null);
  const [ask, setAsk] = useState(false);
  const [problem, setProblem] = useState("");
  const keep = (next) => {
    if (next) mine.set(tab, next.id); else mine.delete(tab);
    sessionStorage.terminals = JSON.stringify(Object.fromEntries(mine));
    setItem(next);
  };
  const start = async (cwd) => {
    const made = await begin(run, cwd);
    if (!made) return setAsk(true);
    const list = await read(setProblem);
    keep(list?.find((one) => one.id === made.id) ?? null);
  };
  useEffect(() => {
    read(setProblem).then((list) => {
      if (!list) return;
      const old = list.find((one) => one.id === mine.get(tab));
      if (old) setItem(old);
      else if (folders.length > 1 || mine.has(tab)) setAsk(true);
      else start(folders[0]?.root ?? "");
    });
  }, []);
  const end = async () => { await attempt(() => api("/api/terminal/close", { id: item.id })); keep(null); setAsk(true); };
  if (item) return html`<main class="page terminal"><${Box} item=${item} onClose=${end} /></main>`;
  return html`<main class="page terminal">${problem ? html`<section class="card"><p>${problem}</p></section>`
    : ask && html`<section class="card"><header><h2>Start ${RUNS[run][0]} in</h2>
        <${FolderPicker} places=${[homeOf(app), ...folders]} onPick=${(place) => start(place.root)} me=${app.me.id} /></header><div class="choices">${(folders.length ? folders.slice(0, 6) : [homeOf(app)]).map((place, i) => html`
        <button type="button" class="tile" key=${place.root} style=${{ "--i": i }} onClick=${() => start(place.root)}><${Icon} name="folder" size=${20} /><span><strong>${place.name}</strong><small>${place.root}</small></span></button>`)}</div></section>`}</main>`;
}

/** Every terminal that is open, and a way to start one. */
export function TerminalView({ app }) {
  const folders = foldersOf(app);
  const [list, setList] = useState(null);
  const [at, setAt] = useState(null);
  const [folder, setFolder] = useState(() => homeOf(app));
  const [problem, setProblem] = useState("");
  const load = () => read(setProblem).then((next) => next && setList(next));
  useEffect(() => { load(); }, []);
  const open = list?.find((item) => item.id === at) ?? list?.at(-1);
  const start = async (run) => { const made = await begin(run, folder.root); if (made) { setAt(made.id); load(); } };
  const where = html`<${FolderPicker} places=${[homeOf(app), ...folders]} value=${folder} onPick=${setFolder} me=${app.me.id} />`;
  return html`<main class="page terminal">
    <${PageHead} app=${app} title="Terminal">${list?.length > 0 && html`${where}${Object.entries(RUNS).map(([run, [name, icon]]) => html`<${Button} key=${run} icon=${icon} onClick=${() => start(run)}>${name}<//>`)}`}<//>
    ${problem && html`<section class="card"><p>${problem}</p></section>`}
    ${list?.length === 0 && html`<section class="card"><header><h2>Open a terminal in</h2>${where}</header>
      <div class="choices">${Object.entries(RUNS).map(([run, [name, icon, about]], i) => html`<button type="button" class="tile" key=${run} style=${{ "--i": i }} onClick=${() => start(run)}><${Icon} name=${icon} size=${20} /><span><strong>${name}</strong><small>${about}</small></span></button>`)}</div></section>`}
    ${list?.length > 1 && html`<div class="switch" role="group" aria-label="Open terminals">${list.map((item) => html`<button type="button" key=${item.id} aria-pressed=${item.id === open.id} onClick=${() => setAt(item.id)}>${RUNS[item.run][0]} in ${item.folder}</button>`)}</div>`}
    ${open && html`<${Box} key=${open.id} item=${open} onClose=${async () => { await attempt(() => api("/api/terminal/close", { id: open.id })); load(); }} />`}
  </main>`;
}
