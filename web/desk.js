// The Threads page: your chats and terminals on the left, the one you opened, and what you put next to it.
import { ago, api, attempt, Button, html, Icon, useEffect, useRef, useState } from "/ui.js";
import { besideOf, deskHash, folderOf, isWork, listDesk, readDesk } from "/board.js";
import { addToMessage, Composer, NewChat, ThreadList, ThreadView, WhoPick } from "/thread.js";
import { begin, homeOf, readTerminals, Shell, titleOf } from "/terminal.js";
import { FolderPicker } from "/picker.js";
import { useEvents } from "/app.js";

const open = (seat) => { location.hash = deskHash(seat); };
const remembered = () => { try { return JSON.parse(localStorage.beside) ?? {}; } catch { return {}; } };

export function Desk({ app, place }) {
  const { kind, seat } = readDesk(place);
  // Not known yet is undefined. On a phone or another computer it stays null, because terminals only work here.
  const [terminals, setTerminals] = useState();
  const [beside, setBeside] = useState(remembered);
  const [split, setSplit] = useState(() => Math.min(75, Math.max(25, Number(localStorage.split) || 55)));
  /** What you are putting next to the open one: "pick" while you choose, "chat" for a new chat. */
  const [adding, setAdding] = useState({});
  const [shell, setShell] = useState(place.name === "terminal");
  const [spot, setSpot] = useState(null);
  const made = useRef("");
  const back = useRef("");
  const load = () => readTerminals().then(setTerminals, () => setTerminals(null));
  useEffect(() => { load(); }, [seat]);
  useEvents((event) => { if (event.type === "terminals") load(); });
  useEffect(() => { setShell(place.name === "terminal"); setAdding({}); if (kind !== "all") back.current = seat; }, [seat, place.name]);
  useEffect(() => { localStorage.split = split; }, [split]);

  const list = terminals ?? [];
  const find = (which) => {
    const item = readDesk({ name: "threads", args: which.split("/").map(decodeURIComponent) });
    if (item.kind === "terminal") { const terminal = list.find((one) => one.id === item.id); return terminal && { ...item, terminal, title: titleOf(terminal), where: folderOf(app.allProjects, terminal.cwd, app.me.id) }; }
    const thread = app.allThreads.find((one) => one.id === item.id) ?? null;
    return { ...item, thread, title: thread?.title ?? "New chat", where: thread && app.allProjects.find((project) => project.key === thread.project.key) };
  };
  const put = (next) => {
    setAdding({});
    const { [seat]: _, ...rest } = beside;
    const all = next ? { ...rest, [seat]: next } : rest;
    // The oldest go first, so this does not grow forever.
    const kept = Object.fromEntries(Object.entries(all).slice(-100));
    setBeside(kept);
    localStorage.beside = JSON.stringify(kept);
  };
  const start = async (cwd, command) => {
    const result = await attempt(() => begin("shell", cwd, command));
    if (result) { made.current = result.id; await load(); }
    return result && `terminal/${result.id}`;
  };
  const end = async (which) => {
    await attempt(() => api("/api/terminal/close", { id: which.id }));
    await load();
    if (which.seat === seat) open(""); else put(null);
  };

  if (kind === "all") return html`<${ThreadList} app=${app} desk terminals=${terminals} onBack=${() => open(back.current)} />`;

  const main = kind === "new" ? null : find(seat);
  const nextSeat = main ? besideOf(beside, seat, terminals) : "";
  const next = nextSeat && adding.seat !== seat ? find(nextSeat) : null;
  const doing = main && adding.seat === seat ? adding.what : "";
  // Where something new next to it starts: a chat where the thread is, a terminal only in a folder on this computer.
  const chatAt = main?.thread ? { host: main.thread.host, hostName: main.thread.hostName, root: main.thread.cwd, name: main.thread.project.name }
    : main?.terminal ? { host: app.me.id, hostName: app.me.name, root: main.terminal.cwd, name: main.where?.name ?? main.terminal.folder } : null;
  const shellAt = chatAt?.host === app.me.id ? chatAt.root : main?.where?.places.find((item) => item.host === app.me.id && item.ready)?.root;

  const side = (item, other, tools) => {
    if (item.terminal) return html`<${Shell} key=${item.id} item=${item.terminal} tools=${tools} focus=${item.seat === seat || made.current === item.id} onClose=${() => end(item)}
      give=${other?.thread && { name: other.provider === "claude" ? "Send to Claude" : "Send to Codex", take: (text) => addToMessage(other.id, `Output of ${titleOf(item.terminal)}\n\n\`\`\`\n${text}\n\`\`\``) }} />`;
    return html`<${ThreadView} key=${item.id} app=${app} host=${item.host} id=${item.id} provider=${item.provider} thread=${item.thread} tools=${tools} />`;
  };
  const shut = html`<${Button} quiet icon="close" label="Close this side" onClick=${() => put(null)} />`;
  const two = next || doing;

  return html`<main class="desk" data-new=${!main}>
    <${List} app=${app} seat=${seat} terminals=${list} beside=${beside} find=${find} onNew=${() => { setShell(false); open(""); }} />
    <div class="desk-sides">
      <section class="screen" key=${seat || "new"} style=${{ flexGrow: two ? split : 1 }}>
        ${!main ? (kind === "new"
            ? shell && terminals !== null
              ? html`<${NewTerminal} app=${app} spot=${spot} setSpot=${setSpot} onWho=${() => setShell(false)} onStart=${async (cwd, command) => { const at = await start(cwd, command); if (at) open(at); }} />`
              : html`<${NewChat} app=${app} at=${spot} onSent=${(host, id, who) => open(`at/${host}/${id}/${who}`)} onTerminal=${terminals && ((at) => { if (at) setSpot(at); setShell(true); })} />`
            : terminals === undefined ? null : html`<div class="page"><p class="empty">${terminals ? "That terminal is closed" : "Terminals only work on the computer itself"}</p></div>`)
          : side(main, next, !two && html`<${Button} icon="columns" onClick=${() => setAdding({ seat, what: "pick" })}>Side by side<//>`)}
      </section>
      ${two && html`<${Grip} split=${split} setSplit=${setSplit} />
        <section class="screen" key=${doing || nextSeat} style=${{ flexGrow: 100 - split }}>
          ${doing === "pick" ? html`<${Beside} app=${app} main=${main} terminals=${terminals} find=${find} at=${chatAt} onPick=${put} onClose=${() => setAdding({})}
              onChat=${() => setAdding({ seat, what: "chat" })} onTerminal=${async () => { const at = await start(shellAt ?? ""); if (at) put(at); }} />`
          : doing === "chat" ? html`<header><strong>New chat</strong><${Button} quiet icon="close" label="Cancel" onClick=${() => setAdding({})} /></header>
              <div class="page"><${Composer} app=${app} fresh at=${chatAt} onSent=${(host, id, who) => put(`at/${host}/${id}/${who}`)} /></div>`
          : side(next, main, html`<${Button} quiet icon="down" label="Show something else here" onClick=${() => setAdding({ seat, what: "pick" })} />${shut}`)}
        </section>`}
    </div>
  </main>`;
}

const DOTS = { working: "Working", needs: "Needs you", failed: "Stopped" };
/** One chat or terminal in a list. As a link it opens, with `onPick` it does that. */
function Line({ item, now, note, onPick }) {
  const { thread, terminal } = item;
  const where = thread?.project.name ?? item.where?.name ?? terminal?.folder;
  const state = thread && DOTS[thread.state];
  const about = note ?? (terminal && !terminal.open ? `${where}, ended` : state ? `${state}, ${where}` : [where, thread ? ago(thread.lastActivityAt) : ago(terminal.at)].join(", "));
  const inside = html`<${Icon} name=${terminal ? "prompt" : thread.provider} size=${18} /><span class="title"><span>${item.title}</span><small>${about}</small></span>${state && html`<i class="dot" data-state=${thread.state} title=${state}></i>`}`;
  const who = thread?.provider ?? "shell";
  return html`<li>${onPick ? html`<button type="button" class="row" data-who=${who} onClick=${() => onPick(item.seat)}>${inside}</button>`
    : html`<a class="row" data-who=${who} href=${deskHash(item.seat)} aria-current=${now ? "page" : null}>${inside}</a>`}</li>`;
}

function List({ app, seat, terminals, beside, find, onNew }) {
  const { now, pinned, recent } = listDesk(app.threads.filter(isWork), terminals, seat);
  const group = (name, seats) => seats.length > 0 && html`<h3>${name}</h3><ul>${seats.map((which) => {
    const item = find(which);
    const next = besideOf(beside, which, terminals);
    const partner = next && find(next);
    const where = item.thread?.project.name ?? item.where?.name ?? item.terminal?.folder;
    return html`<${Line} key=${which} item=${item} now=${which === seat} note=${partner && !DOTS[item.thread?.state] ? `${where}, with ${partner.title}` : undefined} />`;
  })}</ul>`;
  return html`<aside class="desk-list" aria-label="Threads">
    <header><h1>Threads</h1><${Button} quiet icon="search" label="Search all threads" onClick=${() => open("all")} /><${Button} quiet icon="plus" label="New" onClick=${onNew} /></header>
    <div class="desk-rows">${group("Open now", now)}${group("Pinned", pinned)}${group("Recent", recent)}
      ${!now.length && !pinned.length && !recent.length && html`<p class="empty">Your chats and terminals show here</p>`}</div>
    <${Button} onClick=${() => open("all")}>View all threads<//>
  </aside>`;
}

/** What to put next to the open one. */
function Beside({ app, main, terminals, find, at, onPick, onClose, onChat, onTerminal }) {
  const { now, pinned, recent } = listDesk(app.threads.filter(isWork), terminals ?? [], "", 30);
  const all = [...now, ...pinned, ...recent].filter((which) => which !== main.seat).map(find);
  const same = (item) => !!main.where && item.where?.key === main.where.key;
  const near = all.filter(same).slice(0, 8);
  const others = all.filter((item) => !same(item)).slice(0, 8);
  const start = (icon, name, run) => html`<li><button type="button" class="row" onClick=${run}><${Icon} name=${icon} size=${18} /><span class="title">${name}</span><${Icon} name="plus" /></button></li>`;
  const group = (name, items) => items.length > 0 && html`<h3>${name}</h3><ul>${items.map((item) => html`<${Line} key=${item.seat} item=${item} onPick=${onPick} />`)}</ul>`;
  return html`<header><strong>What do you want next to it?</strong><${Button} quiet icon="close" label="Cancel" onClick=${onClose} /></header>
    <div class="desk-rows"><ul>${terminals && start("prompt", `New terminal in ${at?.name ?? "your home folder"}`, onTerminal)}${at && start("chat", `New chat in ${at.name}`, onChat)}</ul>
      ${group("Also in this project", near)}${group(near.length ? "From other projects" : "Open next to it", others)}</div>`;
}

/** A terminal before its first command. It starts when you press Enter, so you can still pick the folder or change your mind. */
function NewTerminal({ app, spot, setSpot, onWho, onStart }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const folders = app.projects.flatMap((project) => project.places.filter((item) => item.host === app.me.id && item.ready).map((item) => ({ ...item, name: project.name })));
  // The same folder a new chat would start in.
  const folder = spot?.host === app.me.id ? spot : (folders[0] ?? homeOf(app));
  useEffect(() => { box.current?.focus(); }, []);
  return html`<div class="shell-box"><header><${WhoPick} value="terminal" terminal onPick=${(who) => { localStorage.provider = who; onWho(); }} />
      <${FolderPicker} places=${[homeOf(app), ...folders]} value=${folder} onPick=${(item) => { setSpot(item); box.current?.focus(); }} me=${app.me.id} /></header>
    <form class="first-line" onClick=${() => box.current.focus()} onSubmit=${async (event) => { event.preventDefault(); if (busy) return; setBusy(true); await onStart(folder.root, text.trim()); setBusy(false); }}>
      <span aria-hidden="true">$</span><input ref=${box} aria-label="Command" placeholder="Type a command, or press Enter for an empty one" autocomplete="off" autocapitalize="none" spellcheck=${false} value=${text} onInput=${(event) => setText(event.target.value)} /></form></div>`;
}

/** The line between two sides. Drag it, or use the arrow keys. */
function Grip({ split, setSplit }) {
  const move = (value) => setSplit(Math.round(Math.min(75, Math.max(25, value))));
  return html`<div class="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the two sides" aria-valuemin="25" aria-valuemax="75" aria-valuenow=${split}
    onPointerDown=${(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove=${(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const { left, width } = event.currentTarget.parentElement.getBoundingClientRect();
      move(((event.clientX - left) / width) * 100);
    }}
    onKeyDown=${(event) => { const step = { ArrowLeft: -5, ArrowRight: 5 }[event.key]; if (step) { event.preventDefault(); move(split + step); } }}></div>`;
}
