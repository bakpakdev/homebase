// The files shelf. Every download lands here, and from here it can be dragged into either AI.
import { ago, api, attempt, Button, desktop, html, Icon, sizeOf, toast, upload, useState } from "/ui.js";
import { PageHead } from "/motion.js";

/** In the desktop window this is a real file drag, so any page or app accepts it. */
const drag = (file) => ({
  draggable: true,
  onDragStart: (event) => {
    if (desktop) {
      event.preventDefault();
      desktop.dragFile(file.name);
    } else event.dataTransfer.setData("application/x-homebase-file", file.name);
  },
});

/** Files dropped on the page: ones already on the shelf keep their name, others are added to it. */
export async function takeDrop(event, shelf) {
  const named = event.dataTransfer.getData("application/x-homebase-file");
  if (named) return [named];
  const names = [];
  for (const file of event.dataTransfer.files) {
    const known = shelf.find((item) => item.path === desktop?.pathOf(file));
    const name = known?.name ?? (await attempt(() => upload(file)));
    if (name) names.push(name);
  }
  return names;
}

export const Chip = ({ file }) => html`
  <div class="chip" ...${drag(file)} title=${`${file.name}, ${sizeOf(file.size)}`}><${Icon} name="file" /><span>${file.name}</span></div>`;

/** The strip under the Claude and Codex pages. */
export function Shelf({ app }) {
  return html`
    <footer class="shelf" onDragOver=${(event) => event.preventDefault()}
      onDrop=${(event) => { event.preventDefault(); takeDrop(event, app.files); }}>
      <strong>Files</strong>
      ${app.files.length
        ? app.files.slice(0, 20).map((file) => html`<${Chip} key=${file.name} file=${file} />`)
        : html`<span class="muted">Anything you download from Claude or Codex lands here. Drag it into the other one</span>`}
    </footer>`;
}

export function FileRows({ app, limit = 100 }) {
  const act = (file) => html`
    <a class="button quiet square" href=${`/api/file?name=${encodeURIComponent(file.name)}`} download=${file.name} aria-label=${`Save ${file.name}`} title="Save a copy"><${Icon} name="arrow" /></a>
    <${Button} quiet icon="trash" label=${`Delete ${file.name}`} onClick=${() =>
      confirm(`Delete ${file.name}? This cannot be undone`) && attempt(() => api("/api/file/remove", { name: file.name }))} />`;
  return html`<ul class="rows">${app.files.slice(0, limit).map((file) => html`
    <li key=${file.name} class="row" ...${drag(file)}>
      <${Icon} name="file" /><span class="title">${file.name}</span><small>${sizeOf(file.size)}</small><small>${ago(file.at)}</small>
      ${limit === 100 && act(file)}
    </li>`)}</ul>`;
}

export function FilesView({ app }) {
  const [over, setOver] = useState(false);
  const add = async (list) => { for (const file of list) if (await attempt(() => upload(file))) toast("Added to the shelf"); };
  return html`
    <main class="page narrow" data-over=${over}
      onDragOver=${(event) => { event.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
      onDrop=${(event) => { event.preventDefault(); setOver(false); takeDrop(event, app.files); }}>
      <${PageHead} app=${app} title="Files">
        <label class="button"><${Icon} name="plus" /><span>Add files</span><input type="file" multiple hidden onChange=${(event) => add([...event.target.files])} /></label><//>
      <p class="muted">Downloads from Claude and Codex land here. Drag one into a thread or into the other AI. They live in Downloads, Homebase</p>
      ${app.files.length ? html`<section class="card"><${FileRows} app=${app} /></section>` : html`<p class="empty">No files yet. Drop some here</p>`}
    </main>`;
}
