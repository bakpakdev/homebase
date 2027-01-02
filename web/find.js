// The search box: jump to any thread, project, folder or page, or start a thread with what you typed.
import { ago, html, Icon, Disc, Popup, State, useEffect, useState } from "/ui.js";
import { earning } from "/board.js";
import { go } from "/app.js";
import { begin } from "/handoff.js";

const PAGES = [["Home", "home", "home"], ["Threads", "threads", "chat"], ["Terminal", "terminal", "prompt"], ["Calendar", "calendar", "calendar"], ["Files", "files", "file"], ["Simulator", "simulator", "phone"], ["Claude", "claude", "arrow"], ["Codex", "codex", "arrow"], ["Proceeds", "proceeds", "chart"]];
export const FIND_KEY = navigator.platform.startsWith("Mac") ? "⌘K" : "Ctrl K";

export function Finder({ app, onClose }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (value) => words.every((word) => value.toLowerCase().includes(word));
  const waits = (thread) => Number(thread.state === "needs" || thread.state === "failed");
  const near = (thread) => Number(!!app.section?.projects.includes(thread.project.key));
  const threads = app.threads.filter((thread) => fits(`${thread.title} ${thread.project.name}`)).toSorted((a, b) => near(b) - near(a) || waits(b) - waits(a)).slice(0, words.length ? 7 : 5)
    .map((thread) => ({ id: thread.id, name: thread.title, thread, note: `${thread.project.name}, ${ago(thread.lastActivityAt)}`, open: () => go("thread", thread.host, thread.id, thread.provider) }));
  const places = !words.length ? [] : [
    ...app.settings.groups.map((group) => ({ id: group.id, name: group.name, icon: "layers", note: "Project", open: () => go("section", group.id) })),
    ...app.projects.map((project) => ({ id: project.key, name: project.name, icon: "folder", note: "Folder", open: () => go("project", project.key) })),
    ...app.settings.pins.map((pin) => ({ id: pin.url, name: pin.name, icon: "arrow", note: "Claude project", open: () => app.openPin(pin) })),
    ...PAGES.filter(([, id]) => id !== "proceeds" || earning(app)).map(([name, id, icon]) => ({ id, name, icon, note: "Page", open: () => go(id) })),
  ].filter((item) => fits(item.name)).slice(0, 6);
  const start = { id: "start", name: words.length ? `${app.section ? "Ask Claude" : "Start a thread"}: ${text.trim()}` : app.section ? "Open Claude" : "Start a new thread", icon: "plus", note: "", open: () => { if (words.length) begin(app, text.trim()); else if (app.section) go(...["claude", app.section.pins[0]].filter(Boolean)); else go("new"); } };
  const list = [...places, ...threads, start];
  const chosen = Math.min(at, list.length - 1);
  const pick = (item) => { onClose(); item.open(); };
  useEffect(() => { document.querySelector(".found [aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [chosen]);
  return html`<${Popup} title="Find" bare onClose=${onClose}>
    <div class="finder">
      <label class="ask-bar"><${Icon} name="search" /><input autofocus aria-label="Find or start something" placeholder="Find a thread, or type a task" value=${text}
        onInput=${(event) => { setText(event.target.value); setAt(0); }}
        onKeyDown=${(event) => {
          if (event.isComposing) return;
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          if (step) { event.preventDefault(); setAt((chosen + step + list.length) % list.length); }
          else if (event.key === "Enter") { event.preventDefault(); pick(list[chosen]); }
        }} /></label>
      <ul class="found" role="listbox" aria-label="Results">${list.map((item, index) => html`
        <li key=${item.id} role="option" aria-selected=${index === chosen}><button class="row" tabindex="-1" onMouseMove=${() => index !== chosen && setAt(index)} onClick=${() => pick(item)}>
          ${item.thread ? html`<${Disc} provider=${item.thread.provider} size=${24} />` : html`<span class="glyph"><${Icon} name=${item.icon} /></span>`}
          <span class="title">${item.name}</span>${item.thread && html`<${State} state=${item.thread.state} />`}<small>${item.note}</small></button></li>`)}</ul>
    </div>
  <//>`;
}
