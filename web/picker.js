// The small lists that open from a button: which folder, what it may do, which model.
import { desktop, html, Icon, useEffect, useRef, useState } from "/ui.js";
import { effortName, findFolders, shortPath } from "/board.js";

/** A button and the list it opens. With `search` ({ text, setText, label, hint }) there is a box to type in on top. An item with `stay` opens another `page` of the list, and `back` leaves it. */
function Picker({ icon, label, extra, name, title, list, width, search, note, button: given, page = "", back, onClose }) {
  const own = useRef(null);
  const button = given ?? own;
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [spot, setSpot] = useState({});
  const [id] = useState(() => `list-${Math.random().toString(36).slice(2)}`);
  const chosen = Math.min(at, list.length - 1);
  const pick = (item) => {
    if (item.stay) box.current.querySelector("[autofocus]").focus(); // The row goes away, and the keys with it.
    else { box.current.hidePopover(); button.current?.focus(); }
    item.pick();
  };
  const first = () => Math.max(0, list.findIndex((item) => item.on));
  useEffect(() => { setAt(first()); }, [page]);

  const place = () => {
    const rect = button.current.getBoundingClientRect();
    const wide = Math.min(width, innerWidth - 24);
    const below = innerHeight - rect.bottom - 20;
    const up = below < 320 && rect.top > below;
    setSpot({
      width: `${wide}px`, left: `${Math.max(12, Math.min(rect.left, innerWidth - wide - 12))}px`, maxHeight: `${Math.min(400, up ? rect.top - 20 : below)}px`,
      ...(up ? { top: "auto", bottom: `${innerHeight - rect.top + 6}px` } : { top: `${rect.bottom + 6}px`, bottom: "auto" }),
    });
  };
  useEffect(() => {
    if (!open) return;
    // The Claude and Codex pages are drawn over this one, so they step aside.
    desktop?.cover(true);
    const away = (event) => { if (event.type === "resize" || !box.current.contains(event.target)) box.current.hidePopover(); };
    addEventListener("resize", away);
    addEventListener("scroll", away, true);
    return () => { desktop?.cover(false); removeEventListener("resize", away); removeEventListener("scroll", away, true); };
  }, [open]);
  useEffect(() => { if (open) box.current.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [chosen, open]);

  const keys = (event) => {
    if (event.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && list.length) { event.preventDefault(); setAt((chosen + step + list.length) % list.length); }
    else if (event.key === "ArrowRight" && list[chosen]?.stay && !list[chosen].back) { event.preventDefault(); pick(list[chosen]); }
    else if (event.key === "ArrowLeft" && back) { event.preventDefault(); back(); }
    else if (event.key === "Enter") { event.preventDefault(); if (list[chosen]) pick(list[chosen]); }
  };
  // What takes the keys is always there, so it has the cursor the moment the list opens.
  return html`
    <button type="button" class="button quiet pick" ref=${button} popovertarget=${id} aria-haspopup="listbox" aria-expanded=${open} aria-label=${name} title=${title}>
      ${icon && html`<${Icon} name=${icon} size=${14} />`}<span>${label}${extra && html` <small>${extra}</small>`}</span><${Icon} name="down" size=${10} /></button>
    <div class="picks finder" popover="auto" id=${id} ref=${box} style=${spot} onKeyDown=${keys}
      onBeforeToggle=${(event) => {
        const opening = event.newState === "open";
        if (opening) place(); else onClose?.();
        setAt(opening ? first() : 0);
        setOpen(opening);
      }}>
      ${search && html`<div class="ask-bar"><${Icon} name="search" size=${14} /><input autofocus aria-label=${search.label} placeholder=${search.hint} value=${search.text}
        onInput=${(event) => { search.setText(event.target.value); setAt(0); }} /></div>`}
      <ul class="found" role="listbox" aria-label=${name} tabindex=${search ? null : 0} autofocus=${!search}>${list.map((item, index) => html`
        <li key=${item.key} role="option" class=${item.apart ? "apart" : null} aria-selected=${index === chosen}><button type="button" class="row" tabindex="-1" title=${item.title} onMouseMove=${() => index !== chosen && setAt(index)} onClick=${() => pick(item)}>
          ${item.icon && html`<${Icon} name=${item.icon} size=${14} />`}<span class="title"><span>${item.name}</span>${item.note && html`<small class=${item.path ? "path" : null}><bdi dir="ltr">${item.note}</bdi></small>`}</span>${item.value && html`<small>${item.value}</small>`}${item.on && html`<${Icon} name="check" size=${14} />`}${item.stay && !item.back && html`<${Icon} name="right" size=${12} />`}</button></li>`)}</ul>
      ${note && html`<small class="hint">${note}</small>`}
    </div>`;
}

/** One of a few. `options` are { id, name, note }. */
export const Choice = ({ name, options, value, onPick }) => {
  const now = options.find((item) => item.id === value) ?? options[0];
  return html`<${Picker} name=${`${name}: ${now?.name}`} label=${now?.name} width=${250}
    list=${options.map((item) => ({ key: item.id, name: item.name, note: item.note, on: item === now, pick: () => onPick(item.id) }))} />`;
};

/** The few main models, with how hard it thinks and the other models each behind a row of their own. */
export function ModelPicker({ models, value, onPick, effort, chosen, onEffort }) {
  const [page, setPage] = useState("");
  const row = (item) => ({ key: item.id, name: item.name, note: item.note, on: item === value, pick: () => onPick(item.id) });
  const more = models.filter((item) => item.more);
  const top = (name) => ({ key: "back", icon: "back", name, stay: true, back: true, pick: () => setPage("") });
  const list = page === "effort" ? [top("Effort"), ...value.efforts.map((id) => ({ key: id, name: effortName(id), on: id === effort, pick: () => onEffort(id) }))]
    : page === "more" ? [top("More models"), ...more.map(row)]
    : [
      ...models.filter((item) => !item.more || item === value).map(row),
      ...(value.efforts?.length ? [{ key: "effort", name: "Effort", value: effort && effortName(effort), apart: true, stay: true, pick: () => setPage("effort") }] : []),
      ...(more.length ? [{ key: "more", name: "More models", apart: true, stay: true, pick: () => setPage("more") }] : []),
    ];
  return html`<${Picker} name=${`Model: ${value.name}${effort ? `, ${effortName(effort)} effort` : ""}`} label=${value.name} extra=${chosen && effortName(effort)} width=${272}
    list=${list} page=${page} back=${page && (() => setPage(""))} onClose=${() => setPage("")} />`;
}

const nameOf = (root) => root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;

/** Which folder a thread or terminal works in. `places` are the folders you know, `many` says on which computer each one is, and `button` is a ref for who wants to open it. */
export function FolderPicker({ places, value, onPick, many, me, button }) {
  const [text, setText] = useState("");
  const { path, found, more } = findFolders(places, text);
  const use = (root) => onPick({ host: me, root, name: nameOf(root) });
  const list = [
    ...(path ? [{ key: "path", icon: "folder", name: `Use ${nameOf(path)}`, note: path, path: true, pick: () => use(path) }] : []),
    ...found.map((place) => ({ key: `${place.host}|${place.root}`, icon: "folder", name: place.name, note: `${shortPath(place.root)}${many ? `, ${place.hostName}` : ""}`, path: true, title: place.root,
      on: place.host === value?.host && place.root === value?.root, pick: () => onPick(place) })),
    ...(desktop ? [{ key: "browse", icon: "search", name: "Browse this computer", pick: async () => {
      const root = await desktop.pickFolder();
      if (root) use(root);
    } }] : []),
  ];
  return html`<${Picker} icon="folder" list=${list} width=${300} button=${button} title=${value?.root} name=${value ? `Folder: ${value.name}` : "Choose a folder"}
    onClose=${() => setText("")}
    label=${value ? `${value.name}${many && value.hostName ? ` on ${value.hostName}` : ""}` : "Choose a folder"}
    search=${{ text, setText, label: "Find a folder", hint: "Find a folder, or paste its path" }}
    note=${more > 0 ? `${more} more. Type to find them` : !path && !found.length && (text.trim() ? "No folder matches. You can paste a full path" : "Folders you used before show here")} />`;
}
