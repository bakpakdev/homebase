// Home: cards you can move, resize and hide. To add a card, write it here and list it in server/store.ts.
import { ago, api, attempt, Button, clock, count, eventsOn, html, Icon, Mark, State, useEffect, useRef, useState } from "/ui.js";
import { FileRows, takeDrop } from "/files.js";
import { go } from "/app.js";
import { Ask, Composer, ThreadRow } from "/thread.js";
import { Month } from "/calendar.js";

export const CARD_NAMES = {
  day: "Today", attention: "Needs you", threads: "Recent threads", calendar: "Calendar", start: "New thread",
  usage: "Usage", projects: "Projects", claude: "claude.ai projects", files: "Files", computers: "Computers",
};

/** Today on one line: your events above it, thread activity below it, and where you are now. */
function Day({ app }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  const events = eventsOn(app.events, now);
  const timed = events.filter((event) => !event.allDay);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const hour = (value) => (new Date(value) - midnight) / 3_600_000;
  const first = Math.floor(Math.max(0, Math.min(7, hour(now) - 1, ...timed.map((event) => hour(event.start)))));
  const at = (value) => `${Math.min(100, Math.max(0, ((hour(value) - first) / (24 - first)) * 100))}%`;
  const today = app.threads.filter((thread) => new Date(thread.lastActivityAt) >= midnight);
  // Events that overlap go on their own line. A short one still needs room for its name.
  const room = innerWidth < 760 ? innerWidth - 64 : innerWidth - 370;
  const least = (92 * (24 - first)) / room;
  const lanes = [];
  const placed = timed.map((event) => {
    const start = Math.max(first, hour(event.start));
    let lane = lanes.findIndex((end) => end <= start);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = Math.max(hour(event.end), start + least);
    return { event, lane };
  });
  const next = timed.find((event) => new Date(event.end) > now);
  const hours = [];
  for (let h = Math.ceil(first / 3) * 3; h < 24; h += 3) hours.push(h);
  return html`
    <div class="day">
      <div class="day-head">
        <strong>${now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</strong>
        <span class="muted">${next
          ? `${new Date(next.start) <= now ? "Now" : "Next"}: ${next.title}, ${clock(next.start)}`
          : app.settings.calendarUrl ? "Nothing more today" : "Add your calendar to see your events here"}</span>
        ${events.filter((event) => event.allDay).map((event) => html`<span class="all-day" key=${event.id}>${event.title}</span>`)}
      </div>
      <div class="line" style=${{ "--lanes": Math.max(1, lanes.length) }}>
        ${placed.map(({ event, lane }) => html`<div class="event" key=${event.id} data-past=${new Date(event.end) < now}
          title=${`${event.title}, ${clock(event.start)} to ${clock(event.end)}${event.location ? `, ${event.location}` : ""}`}
          style=${{ left: at(event.start), width: `calc(${at(event.end)} - ${at(event.start)} - 2px)`, top: `${lane * 28}px` }}>${event.title}</div>`)}
        <div class="axis">${hours.map((h) => html`<span key=${h} style=${{ left: `${((h - first) / (24 - first)) * 100}%` }}>
          ${new Date(2020, 0, 1, h).toLocaleTimeString([], { hour: "numeric" })}</span>`)}</div>
        ${today.map((thread) => html`<a class="tick" key=${thread.id} data-state=${thread.state} style=${{ left: at(thread.lastActivityAt) }}
          href=${threadLink(thread)} title=${`${thread.title}, ${thread.hostName}`} aria-label=${thread.title}></a>`)}
        <div class="now" style=${{ left: at(now) }}><span>${clock(now)}</span></div>
      </div>
    </div>`;
}
export const threadLink = (thread) => `#/thread/${thread.host}/${thread.id}/${thread.provider}`;

function Attention({ app }) {
  const list = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed");
  return html`<ul class="rows">${list.map((thread) => html`
    <li key=${thread.id} class="ask-row"><${ThreadRow} thread=${thread} />
      ${thread.request
        ? html`<${Ask} thread=${thread} request=${thread.request} />`
        : html`<div class="actions"><${Button} onClick=${() => attempt(() => api("/api/dismiss", { id: thread.id }, thread.host))}>Dismiss<//></div>`}</li>`)}</ul>`;
}

const Threads = ({ app }) => {
  const list = [...app.threads.filter((t) => t.pinned), ...app.threads.filter((t) => !t.pinned)].slice(0, 8);
  return list.length
    ? html`<ul class="rows">${list.map((thread) => html`<li key=${thread.id}><${ThreadRow} thread=${thread} /></li>`)}</ul>`
    : html`<p class="empty">Threads from Claude and Codex on your computers show here</p>`;
};

function Usage({ app }) {
  // Limits belong to the account, not the computer, so one computer's answer is enough.
  const meters = new Map();
  for (const host of app.hosts) for (const meter of host.usage ?? []) meters.set(`${meter.provider}${meter.label}`, meter);
  if (!meters.size) return html`<p class="empty">Shows after your next Claude or Codex turn here</p>`;
  return html`<ul class="meters">${[...meters.values()].map((meter) => html`
    <li key=${meter.provider + meter.label}>
      <div><${Mark} provider=${meter.provider} /><span class="muted">${meter.label}</span><b>${Math.round(meter.percent)}%</b></div>
      <div class="bar" role="meter" aria-valuenow=${Math.round(meter.percent)} aria-valuemin="0" aria-valuemax="100" aria-label=${`${meter.provider} ${meter.label}`}>
        <i style=${{ width: `${Math.min(100, meter.percent)}%` }} data-high=${meter.percent > 85}></i></div>
      ${meter.resetsAt && html`<small>Resets ${new Date(meter.resetsAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</small>`}
    </li>`)}</ul>`;
}

const Projects = ({ app }) => app.projects.length
  ? html`<ul class="rows">${app.projects.slice(0, 7).map((project) => html`
    <li key=${project.key}><a class="row" href=${`#/project/${encodeURIComponent(project.key)}`}>
      <${Icon} name=${project.pinned ? "pin" : "folder"} /><span class="title">${project.name}</span>
      <small>${project.working ? `${project.working} working` : count(project.threads, "thread")}</small>
      <small class="where">${project.places.map((place) => place.hostName).join(", ")}</small></a></li>`)}</ul>`
  : html`<p class="empty">Folders you use with Claude or Codex show here</p>`;

const ClaudeProjects = ({ app }) => html`
  ${app.settings.pins.length > 0 && html`<ul class="rows">${app.settings.pins.map((pin) => html`
    <li key=${pin.url}><button class="row" onClick=${() => app.openPin(pin)}><${Icon} name="arrow" /><span class="title">${pin.name}</span><small>claude.ai</small></button></li>`)}</ul>`}
  <div class="actions"><${Button} onClick=${() => app.popup("customize")}>${app.settings.pins.length ? "Edit" : "Add a project"}<//></div>`;

const Computers = ({ app }) => html`
  <ul class="rows">${app.hosts.map((host) => {
    const copies = app.me.copies?.[host.id];
    return html`<li key=${host.id} class="row tall"><${Icon} name="monitor" />
      <span class="title">${host.name}<small class="block">${
        host.id === app.me.id ? "This computer"
        : !host.online ? "Asleep or offline"
        : copies?.running ? "Copying threads and memory"
        : copies?.message ?? (copies?.at ? `Threads and memory matched ${ago(copies.at) === "now" ? "just now" : `${ago(copies.at)} ago`}` : "Connected")
      }${copies?.split?.length ? `. ${count(copies.split.length, "thread")} continued on both, kept apart` : ""}</small></span>
      <small>${host.online ? count(host.threads.length, "thread") : ""}</small></li>`;
  })}</ul>
  ${app.hosts.length < 2 && html`<div class="actions"><${Button} onClick=${() => app.popup("setup")}>Add your other computer<//></div>`}`;

const Start = ({ app }) => html`<${Composer} app=${app} onSent=${(host, id, provider) => go("thread", host, id, provider)} fresh />`;
const Files = ({ app }) => app.files.length
  ? html`<${FileRows} app=${app} limit=${6} />`
  : html`<p class="empty">Downloads from Claude and Codex land here</p>`;
const CARDS = {
  day: Day, attention: Attention, threads: Threads, calendar: ({ app }) => html`<${Month} app=${app} small />`,
  start: Start, usage: Usage, projects: Projects, claude: ClaudeProjects, files: Files, computers: Computers,
};
const MORE = { threads: "threads", calendar: "calendar", files: "files" };
const WIDTHS = [4, 6, 8, 12];
const WIDTH_NAMES = { 4: "Small", 6: "Half", 8: "Large", 12: "Full" };

export function Home({ app }) {
  const [arranging, setArranging] = useState(false);
  const [draft, setDraft] = useState(null);
  const [held, setHeld] = useState(null);
  const cards = draft ?? app.settings.sections;
  const nothingWaits = !app.threads.some((thread) => thread.state === "needs" || thread.state === "failed");
  const shown = cards.filter((card) => card.shown && (arranging || card.id !== "attention" || !nothingWaits));
  const hidden = cards.filter((card) => !card.shown);

  const change = (id, part) => setDraft(cards.map((card) => (card.id === id ? { ...card, ...part } : card)));
  const move = (id, before) => {
    if (id === before) return;
    const card = cards.find((item) => item.id === id);
    const rest = cards.filter((item) => item.id !== id);
    const from = cards.findIndex((item) => item.id === id);
    const to = cards.findIndex((item) => item.id === before);
    const at = rest.findIndex((item) => item.id === before) + (from < to ? 1 : 0);
    setDraft([...rest.slice(0, at), card, ...rest.slice(at)]);
  };
  const step = (id, by) => {
    const at = shown.findIndex((card) => card.id === id);
    if (shown[at + by]) move(id, shown[at + by].id);
  };
  const done = async () => {
    if (draft) await app.save({ sections: draft });
    setDraft(null);
    setArranging(false);
  };

  return html`
    <main class="page">
      <header class="top"><h1>Home</h1>
        ${arranging
          ? html`<${Button} onClick=${() => { setDraft(null); setArranging(false); }}>Cancel<//><${Button} primary onClick=${done}>Done<//>`
          : html`<${Button} quiet icon="grip" onClick=${() => setArranging(true)}>Arrange<//><${Button} primary icon="plus" onClick=${() => go("new")}>New thread<//>`}
      </header>
      ${arranging && html`<div class="tray"><span class="muted">Drag cards to move them</span>
        ${hidden.map((card) => html`<${Button} key=${card.id} icon="plus" onClick=${() => change(card.id, { shown: true })}>${CARD_NAMES[card.id]}<//>`)}</div>`}
      <div class="grid" data-arranging=${arranging}>
        ${shown.map((card) => html`
          <section key=${card.id} class="card" data-card=${card.id} data-held=${held === card.id} style=${{ "--width": card.width }}
            draggable=${arranging}
            onDragStart=${arranging ? (event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", card.id); setHeld(card.id); } : undefined}
            onDragEnter=${arranging && held ? () => move(held, card.id) : undefined}
            onDragOver=${arranging ? (event) => event.preventDefault() : undefined}
            onDrop=${arranging ? (event) => event.preventDefault() : undefined}
            onDragEnd=${() => setHeld(null)}>
            ${arranging
              ? html`<header><${Icon} name="grip" /><h2>${CARD_NAMES[card.id]}</h2>
                  <${Button} quiet icon="back" label="Move earlier" onClick=${() => step(card.id, -1)} />
                  <${Button} quiet icon="right" label="Move later" onClick=${() => step(card.id, 1)} />
                  <select aria-label=${`Width of ${CARD_NAMES[card.id]}`} value=${card.width} onChange=${(event) => change(card.id, { width: Number(event.target.value) })}>
                    ${WIDTHS.map((width) => html`<option key=${width} value=${width}>${WIDTH_NAMES[width]}</option>`)}</select>
                  <${Button} quiet icon="close" label=${`Hide ${CARD_NAMES[card.id]}`} onClick=${() => change(card.id, { shown: false })} /></header>`
              : card.id !== "day" && html`<header><h2>${CARD_NAMES[card.id]}</h2>${MORE[card.id] && html`<a class="more" href=${`#/${MORE[card.id]}`}>See all</a>`}</header>`}
            <div class="content" inert=${arranging}>${h2(CARDS[card.id], app)}</div>
          </section>`)}
      </div>
    </main>`;
}
const h2 = (Card, app) => html`<${Card} app=${app} />`;
