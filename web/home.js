// Home: widgets you can add, move, resize and take away. To make a new one, write it here and list it in server/store.ts.
import { ago, api, attempt, Button, clock, count, Disc, eventsOn, html, Icon, State, useNow, useState } from "/ui.js";
import { brief, colorOf, comingUp, earnersOf, earning, isWork, moodOf } from "/board.js";
import { Assistant } from "/assistant.js";
import { MOODS, News } from "/updates.js";
import { FIND_KEY } from "/find.js";
import { FileRows, takeDrop } from "/files.js";
import { go } from "/app.js";
import { JoinButton } from "/event.js";
import { Ask, Composer } from "/thread.js";
import { useCount, useEntrance, Words } from "/motion.js";
import { Trend } from "/proceeds.js";
import { Month, WeekCard } from "/calendar.js";
import { CrewCard } from "/subagents.js";
import { ENGINES } from "/engines.js";
import { hand, pageOf } from "/handoff.js";
import { Water } from "/water.js";
import { Todos } from "/todos.js";

export const CARD_NAMES = {
  brief: "Your day in short", attention: "Needs you", week: "Your week", usage: "Claude and Codex usage", money: "Proceeds", day: "Schedule", water: "Water and tokens", threads: "Recent threads", team: "Your team",
  calendar: "Calendar", start: "New thread", todos: "To-dos", projects: "Folders", claude: "Claude projects", files: "Files", computers: "Computers",
};

/** One line each, for the list of widgets you can add. */
const ABOUT = {
  brief: "What matters right now, in a few sentences", attention: "Questions from Claude and Codex, ready to answer", week: "Your calendar, a week at a time", usage: "How much of each plan is left",
  money: "How your apps are doing, from Superwall or Stripe", day: "Today on one line", water: "Water and tokens used today", threads: "What you worked on last", team: "What each AI is doing on each computer", calendar: "A small month to look ahead",
  start: "A message box for a thread on your computer", todos: "What you have to do, from you and from your chats", projects: "The folders you use with Claude and Codex", claude: "Your projects on claude.ai", files: "What you downloaded from any AI", computers: "Which computers are linked and awake",
};
const ICONS = { brief: "home", attention: "check", week: "calendar", usage: "chart", money: "chart", day: "clock", water: "drop", threads: "chat", team: "branch", calendar: "calendar", start: "plus", todos: "steps", projects: "folder", claude: "arrow", files: "file", computers: "monitor" };

const NAMES = { claude: "Claude", codex: "Codex" };
const threadLink = (thread) => `#/thread/${thread.host}/${thread.id}/${thread.provider}`;

/** Your words go straight to this project's own page on Claude or Codex, so the thread is there and not here. */
function SendBox({ app }) {
  const { section } = app;
  const [text, setText] = useState("");
  const [which, setWhich] = useState(localStorage.getItem("sendTo") === "codex" ? "codex" : "claude");
  const linked = pageOf(section, which);
  const pick = (id) => { localStorage.setItem("sendTo", id); setWhich(id); };
  const send = (event) => { event.preventDefault(); if (text.trim()) { hand(section, which, text.trim(), true); setText(""); } };
  return html`<div class="assistant send-box"><form onSubmit=${send}>
      <div class="switch" role="group" aria-label="Send to">${["claude", "codex"].map((id) => html`<button type="button" key=${id} aria-pressed=${which === id} onClick=${() => pick(id)}>${ENGINES[id].name}</button>`)}</div>
      <input value=${text} aria-label=${`Send to ${section.name} on ${ENGINES[which].name}`} placeholder=${`What should ${ENGINES[which].name} do?`} maxlength="8000" onInput=${(event) => setText(event.target.value)} />
      <button class="button primary square" aria-label="Send" title="Send" disabled=${!text.trim()}><${Icon} name="send" /></button></form>
    <small>${linked ? `Starts a new thread in your ${section.name} project on ${which === "claude" ? "claude.ai" : "ChatGPT"}`
      : html`Opens ${ENGINES[which].name}'s start page. <button type="button" class="link" onClick=${() => app.popup({ section: section.id })}>Pick this project's page there</button>`}</small></div>`;
}

/** What matters right now, in words. On Home that is everything you have, with your assistant under it. */
function Brief({ app }) {
  const now = useNow();
  const { section } = app;
  // A section looks a week ahead, and Home at today.
  const meetings = section ? comingUp(app.events, now) : eventsOn(app.events, now).filter((event) => !event.allDay && new Date(event.end) > now);
  const mail = section ? app.mail : [...new Map(app.mail.map((item) => [item.id, item])).values()];
  const [first, ...rest] = brief(app.threads, meetings, now, clock, mail);
  return html`<div class="brief">
    <header><span class="disc" data-provider="home"><${Icon} name=${section ? "layers" : now.getHours() >= 18 || now.getHours() < 6 ? "moon" : "home"} /></span>
      <span><strong>${section?.name ?? app.settings.appName}</strong><small>${section ? "This project" : "Your day"} in short, ${clock(now)}</small></span>
      ${!section && html`<${Button} onClick=${() => app.popup("updates")}>See more<//>`}</header>
    <p><b><${Words} text=${first} from=${6} /></b> <${Words} text=${rest.join(" ")} from=${6 + first.split(" ").length} /></p>
    <${News} app=${app} mail=${mail} meetings=${meetings} now=${now} />
    ${section ? html`<${SendBox} app=${app} />`
      : html`<${Assistant} app=${app} />`}
  </div>`;
}

/** The first thing that waits, ready to answer here. */
function Attention({ app }) {
  const list = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed");
  if (!list.length) return html`<div class="clear"><${Icon} name="check" size=${20} /><strong>All clear</strong><p class="muted">Questions from Claude and Codex show here, and you can answer them right away</p></div>`;
  const [thread, ...more] = list.toSorted((a, b) => Number(!!b.request) - Number(!!a.request));
  return html`
    <div class="tile swap" key=${thread.id}><a class="who" href=${threadLink(thread)}><${Disc} provider=${thread.provider} size=${36} />
        <span><strong>${thread.title}</strong><small>${NAMES[thread.provider]} in ${thread.project.name}, ${ago(thread.lastActivityAt)}</small></span></a>
      ${thread.request
        ? html`<${Ask} thread=${thread} request=${thread.request} />`
        : html`<p class="muted">It stopped before it finished</p><div class="actions pair"><${Button} onClick=${() => attempt(() => api("/api/dismiss", { id: thread.id }, thread.host))}>Dismiss<//>
            <a class="button primary" href=${threadLink(thread)}><span>Open</span></a></div>`}</div>
    ${more.length > 0 && html`<a class="on" href=${threadLink(more[0])}><span>${more.length} more: ${more.slice(0, 2).map((item) => item.title).join(", ")}</span><${Icon} name="right" size=${14} /></a>`}`;
}

/** Numbers drawn from dots, five wide and seven high. */
const DOTS = {
  0: "01110100011000110001100011000101110", 1: "00100011000010000100001000010001110", 2: "01110100010000100010001000100011111", 3: "01110100010000100110000011000101110",
  4: "00010001100101010010111110001000010", 5: "11111100001111000001000011000101110", 6: "01110100001000011110100011000101110", 7: "11111000010001000100010000100001000",
  8: "01110100011000101110100011000101110", 9: "01110100011000101111000010000101110", "-": "00000000000000011111000000000000000",
  $: "00100011111010001110001011111000100", ".": "00000000000000000000000000110001100", K: "10001100101010011000101001001010001", M: "10001110111010110101100011000110001",
};
const DotNumber = ({ value, label = value }) => html`<svg class="dots" viewBox=${`0 0 ${value.length * 24 - 4} 28`} role="img" aria-label=${label} fill="currentColor">
  ${[...value].flatMap((digit, at) => [...(DOTS[digit] ?? "")].map((on, i) => on === "1" && html`<rect key=${`${at}${i}`} x=${at * 24 + (i % 5) * 4} y=${Math.floor(i / 5) * 4} width="3.4" height="3.4" rx="0.7" />`))}</svg>`;

/** How much of each plan is left. Limits belong to the account, so one computer's answer is enough. */
const Left = ({ value }) => {
  const now = useCount(value);
  return html`<${DotNumber} value=${String(Math.round(now)).padStart(String(value).length)} label=${`${value}`} />`;
};
function Usage({ app }) {
  const meters = new Map();
  for (const host of app.hosts) for (const meter of host.usage ?? []) meters.set(`${meter.provider}${meter.label}`, meter);
  return html`<section class="gauge both">${["claude", "codex"].map((provider) => {
    const mine = [...meters.values()].filter((meter) => meter.provider === provider);
    // The short window is the one that stops you first, unless a longer one is nearly used up.
    const main = mine.find((meter) => meter.percent >= 90) ?? mine[0];
    const other = mine.find((meter) => meter !== main);
    const left = (meter) => Math.max(0, Math.round(100 - meter.percent));
    const span = (meter) => meter.label.toLowerCase();
    return html`<a class="half" key=${provider} data-provider=${provider} href=${`#/${provider}`}>
      <header><b>${NAMES[provider]}</b>${main ? html`<${Left} value=${left(main)} />` : html`<${DotNumber} value="--" />`}</header>
      ${main ? html`<p>${left(main) > 25 ? "" : left(main) > 8 ? "Low, " : "Almost out, "}${left(main)}% left, ${span(main)}</p>
          <div class="ruler" role="meter" aria-valuenow=${left(main)} aria-valuemin="0" aria-valuemax="100" aria-label=${`${NAMES[provider]} left`}>
            ${Array.from({ length: 33 }, (_, i) => html`<i key=${i} style=${{ "--i": i }} data-on=${i === Math.round(left(main) * 0.32)} data-left=${i <= left(main) * 0.32}></i>`)}</div>
          <small>${other && html`<span>${left(other)}% left ${span(other)}</span>`}${main.resetsAt && html`<span>Resets ${new Date(main.resetsAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>`}</small>`
        : html`<p>Shows after your next ${NAMES[provider]} thread here</p>`}
    </a>`;
  })}</section>`;
}

/** How your apps are doing, or the ones that belong to this section. The amounts are on the page behind it. */
function Money({ app }) {
  const { periods, message, choose, signIn } = app.me.proceeds;
  const empty = (text, label, open) => html`<section class="gauge money" data-mood="quiet"><header><b>Proceeds</b></header><p>${text}</p><${Button} onClick=${open}>${label}<//><${Trend} /></section>`;
  if (choose) return empty(`Pick the apps that belong to ${app.section.name}`, "Pick apps", () => app.popup({ section: app.section.id }));
  if (!periods) return empty(signIn ? "Approve the sign-in in your browser" : (message ?? "Shows how your apps are doing"), message ? "Try again" : "Connect Superwall or Stripe", () => app.popup({ setup: "proceeds", group: app.section?.id }));
  const { days, apps } = periods.month;
  const mood = moodOf(days);
  return html`<button class="gauge money" data-mood=${mood} onClick=${() => go("proceeds")}>
    <header><b>Proceeds</b><span class="go"><${Icon} name="arrow" /></span></header>
    <span class="mood"><strong>${MOODS[mood]}</strong><small>${message ?? (mood === "quiet" ? "In the last two weeks" : "Compared with last week")}</small></span>
    <${Trend} days=${days} />
    ${apps.length > 1 && html`<span class="moods">${apps.slice(0, 3).map((one) => { const own = moodOf(one.days); return html`<span key=${one.id} data-mood=${own}><${Icon} name="toward" size=${14} /><span>${one.name}</span><small>${MOODS[own]}</small></span>`; })}
      ${apps.length > 3 && html`<small>${apps.length - 3} more</small>`}</span>`}</button>`;
}
const Squares = ({ app, alone }) => html`<div class="gauges"><${Usage} app=${app} />${!alone && earning(app) && html`<${Money} app=${app} />`}</div>`;

/** Your events on one line, where you are now, and below it when your threads moved. */
function Day({ app }) {
  const now = useNow();
  const events = eventsOn(app.events, now);
  const timed = events.filter((event) => !event.allDay);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const hour = (value) => (new Date(value) - midnight) / 3_600_000;
  const first = Math.floor(Math.max(0, Math.min(8, hour(now) - 1, ...timed.map((event) => hour(event.start)))));
  const last = Math.min(24, Math.ceil(Math.max(18, hour(now) + 1.5, ...timed.map((event) => hour(event.end)))));
  const at = (value) => Math.min(100, Math.max(0, ((hour(value) - first) / (last - first)) * 100));
  // Events that overlap go on their own line. A short one still needs room for its name.
  const least = ((last - first) * 112) / (innerWidth < 760 ? innerWidth - 72 : (innerWidth - 330) * 0.52);
  const lanes = [];
  const placed = timed.map((event, index) => {
    const start = Math.max(first, Math.min(hour(event.start), last - least));
    let lane = lanes.findIndex((end) => end <= start);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = Math.max(hour(event.end), start + least);
    return { event, lane, index, left: ((start - first) / (last - first)) * 100 };
  });
  const done = timed.filter((event) => new Date(event.end) <= now).length;
  const next = timed.find((event) => new Date(event.end) > now);
  const hours = [];
  for (let h = Math.ceil(first / 2) * 2; h <= last; h += last - first > 12 ? 4 : 2) hours.push(h);
  const wait = next && Math.round((new Date(next.start) - now) / 60_000);
  const spell = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);
  return html`
    <p class="under">${timed.length ? `Today, ${count(timed.length, "event")}${done ? `, ${done} done` : ""}` : "Today"}${events.filter((event) => event.allDay).map((event) => html`<button type="button" class="all-day" key=${event.id} onClick=${() => app.popup({ event })}>${event.title}</button>`)}</p>
    <div class="line" style=${{ "--lanes": Math.max(1, lanes.length) }}>
      ${placed.map(({ event, lane, index, left }) => html`<button type="button" class="event" key=${event.id} onClick=${() => app.popup({ event })} data-past=${new Date(event.end) < now} data-tint=${index % 3}
        data-tip=${[event.title, `${clock(event.start)} to ${clock(event.end)}`, event.location].filter(Boolean).join("\n")}
        style=${{ "--i": index, left: `${left}%`, width: `${at(event.end) - at(event.start)}%`, top: `${lane * 40}px` }}><span>${event.title}</span></button>`)}
      <div class="axis">${hours.map((h) => html`<span key=${h} data-edge=${h === first ? "start" : h === last ? "end" : null} style=${{ left: `${((h - first) / (last - first)) * 100}%` }}>${new Date(2020, 0, 1, h).toLocaleTimeString([], { hour: "numeric" })}</span>`)}</div>
      ${app.threads.filter((thread) => new Date(thread.lastActivityAt) >= midnight && hour(thread.lastActivityAt) >= first).map((thread) => html`<a class="tick" key=${thread.id} data-provider=${thread.provider} style=${{ left: `${at(thread.lastActivityAt)}%` }}
        href=${threadLink(thread)} data-tip=${`${thread.title}\n${NAMES[thread.provider]}, ${clock(thread.lastActivityAt)}`} aria-label=${thread.title}></a>`)}
      <div class="now" style=${{ left: `${at(now)}%` }}><span>Now ${clock(now).replace(/ [AP]M$/, "")}</span></div>
    </div>
    ${next
      ? html`<div class="tile next"><button type="button" onClick=${() => app.popup({ event: next })}><b class="time">${clock(next.start).replace(/ [AP]M$/, "")}</b><span><strong>${wait > 0 ? "Next" : "Now"}: ${next.title}</strong>
          <small>${wait > 0 ? `In ${spell(wait)}` : `Until ${clock(next.end)}`}${next.location ? `, ${next.location}` : ""}</small></span><${Icon} name="right" size=${14} /></button>${next.meeting && html`<${JoinButton} event=${next} />`}</div>`
      : html`<div class="tile next"><span class="muted">${app.settings.calendarUrl ? "Nothing more on your calendar today" : "Your Google Calendar events show here"}</span>
          ${!app.settings.calendarUrl && html`<${Button} onClick=${() => app.popup({ setup: "calendar" })}>Add calendar<//>`}</div>`}`;
}

const Threads = ({ app }) => {
  const rank = (thread) => (thread.state === "needs" || thread.state === "failed" ? 0 : thread.state === "working" ? 1 : thread.pinned ? 2 : 3);
  const list = app.threads.toSorted((a, b) => rank(a) - rank(b)).slice(0, 5);
  if (!list.length) return html`<p class="empty">Threads from Claude and Codex on your computers show here</p>`;
  return html`<ul class="picks-up">${list.map((thread, at) => html`<li key=${thread.id} style=${{ "--i": at }}><a href=${threadLink(thread)}>
    <${Disc} provider=${thread.provider} /><span class="title"><strong>${thread.title}</strong><small>${thread.project.name}, ${ago(thread.lastActivityAt) === "now" ? "just now" : `${ago(thread.lastActivityAt)} ago`}${app.hosts.length > 1 ? `, ${thread.places.join(" and ")}` : ""}</small></span>
    <${State} state=${thread.state} /><span class="button">Open</span></a></li>`)}</ul>`;
};

/** Claude and Codex on each computer, and what each one is doing. */
function Team({ app }) {
  const tiles = app.hosts.flatMap((host) => ["claude", "codex"].map((provider) => {
    const mine = app.threads.filter((thread) => thread.host === host.id && thread.provider === provider);
    const now = mine.find((thread) => thread.state === "needs") ?? mine.find((thread) => thread.state === "working");
    const state = !host.online ? "asleep" : host.tools?.[provider]?.ready === false ? "off" : (now?.state ?? "ready");
    return { host, provider, now, state, last: mine[0], busy: mine.filter((thread) => thread.state === "working").length };
  }));
  const SAY = { asleep: "Asleep", off: "Not set up", ready: "Ready", working: "Working", needs: "Needs you" };
  return html`<div class="team">${tiles.slice(0, 6).map(({ host, provider, now, state, last, busy }, at) => html`
    <a class="tile" key=${host.id + provider} style=${{ "--i": at }} ...${now && {
        "data-tip": [now.title, `${now.project.name}, ${state === "needs" ? "waiting for you" : "working"}`, now.subagents.total > 0 && `${now.subagents.total - now.subagents.active} of ${count(now.subagents.total, "subagent")} done`].filter(Boolean).join("\n"),
        "data-tip-part": now.subagents.total > 0 ? Math.max(0.02, 1 - now.subagents.active / now.subagents.total) : null }} href=${now ? threadLink(now) : last ? threadLink(last) : `#/${provider}`}>
      <span class="head"><${Disc} provider=${provider} /><span class=${`state ${state}`}>${SAY[state]}</span></span>
      ${now?.subagents.active > 0 && html`<span class="subs">${Array.from({ length: Math.min(12, now.subagents.total) }, (_, i) => html`<i key=${i} data-on=${i >= now.subagents.total - now.subagents.active}></i>`)}<small>${count(now.subagents.active, "subagent")} busy</small></span>`}
      <span class="foot-line"><strong>${NAMES[provider]}${app.hosts.length > 1 ? html`<small> on ${host.name}</small>` : ""}</strong>
        <small>${busy > 1 ? `${busy} threads at once` : now ? now.title : last ? `Last: ${last.title}` : "No threads yet"}</small></span></a>`)}</div>`;
}

const Projects = ({ app }) => app.projects.length
  ? html`<ul class="rows">${app.projects.slice(0, 7).map((project) => html`
    <li key=${project.key}><a class="row" draggable onDragStart=${(event) => event.dataTransfer.setData("application/x-homebase-project", project.key)} href=${`#/project/${encodeURIComponent(project.key)}`}>
      <${Icon} name=${project.pinned ? "pin" : "folder"} /><span class="title">${project.name}</span>
      <small>${project.working ? `${project.working} working` : count(project.threads, "thread")}</small>
      <small class="where">${project.places.map((place) => place.hostName).join(", ")}</small></a></li>`)}</ul>`
  : html`<p class="empty">Folders you use with Claude or Codex show here</p>`;

const ClaudeProjects = ({ app }) => html`
  ${app.pins.length > 0 && html`<ul class="rows">${app.pins.map((pin) => html`
    <li key=${pin.url}><button class="row" onClick=${() => app.openPin(pin)}><${Icon} name="arrow" /><span class="title">${pin.name}</span><small>claude.ai</small></button></li>`)}</ul>`}
  <div class="actions"><${Button} onClick=${() => app.popup(app.section ? { section: app.section.id } : "customize")}>${app.pins.length ? "Edit" : "Add a project"}<//></div>`;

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
  ${app.hosts.length < 2 && html`<div class="actions"><${Button} onClick=${() => app.popup({ setup: "computer" })}>Add another computer<//></div>`}`;

const Start = ({ app }) => html`<${Composer} app=${app} onSent=${(host, id, provider) => go("thread", host, id, provider)} fresh />`;
const Files = ({ app }) => app.files.length
  ? html`<${FileRows} app=${app} limit=${6} />`
  : html`<p class="empty">Downloads from Claude and Codex land here</p>`;
const CARDS = {
  brief: Brief, day: Day, attention: Attention, threads: Threads, team: Team, calendar: ({ app }) => html`<${Month} app=${app} small />`,
  start: Start, usage: Squares, money: ({ app }) => html`<div class="gauges"><${Money} app=${app} /></div>`, week: WeekCard, water: Water, todos: Todos, projects: Projects, claude: ClaudeProjects, files: Files, computers: Computers,
};
const MORE = { threads: ["threads/all", "See all"], day: ["calendar", "Open calendar"], calendar: ["calendar", "See all"], week: ["calendar", "Open calendar"], files: ["files", "See all"] };
/** These draw their own top line. */
const OWN_HEAD = ["brief", "usage", "money", "water"];
const WIDTH_NAMES = { 3: "Square", 4: "Small", 5: "Medium", 6: "Half", 7: "Wide", 8: "Large", 12: "Full" };

/** The widget with a project's subagents has the project's id in its name. */
const crewIn = (id) => (id.startsWith("crew:") ? id.slice(5) : null);
/** Widgets about everything you do, which a project does not have. */
const ONLY_HOME = ["water", "team", "computers", "projects", "claude"];

/** What a project shows until you change it. */
function usual({ section, me }) {
  const earns = earnersOf(section, me.proceeds.periods?.month.apps ?? []).length > 0;
  return [["brief", 8], ["attention", 4], [`crew:${section.id}`, earns ? 8 : 12], ...(earns ? [["money", 4]] : []), ["todos", 5], ["day", 7], ["threads", 12]].map(([id, width]) => ({ id, width, shown: true }));
}

/** Every widget of this page: the ones on it in their order, and then what you can still add. */
function widgetsOf({ section, settings }, cards) {
  const groups = section ? [section] : settings.groups;
  const all = [...Object.keys(CARD_NAMES).map((id) => [id, 6]), ...groups.map((group) => [`crew:${group.id}`, 6])]
    .filter(([id]) => !section || !ONLY_HOME.includes(id));
  const known = cards.filter((card) => all.some(([id]) => id === card.id));
  return [...known, ...all.filter(([id]) => !known.some((card) => card.id === id)).map(([id, width]) => ({ id, width: id === "money" || id === "water" ? 3 : width, shown: false }))];
}

/** The dashboard. A project has the same one, with only its own things on it. */
export function Home({ app }) {
  const { section, settings } = app;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [held, setHeld] = useState(null);
  const saved = section?.cards ?? (section ? usual(app) : settings.sections);
  const cards = widgetsOf(app, draft ?? saved);
  const now = useNow();
  const entrance = useEntrance();
  const greeting = now.getHours() < 5 ? "Good night" : now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
  const name = app.state.username ?? "";
  const waiting = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed").length;
  const shown = cards.filter((card) => card.shown);
  const hidden = cards.filter((card) => !card.shown);
  const [more, setMore] = useState(null);
  const groupOf = (id) => settings.groups.find((group) => group.id === crewIn(id));
  const nameOf = (id) => (crewIn(id) ? (section ? "Subagents" : `${groupOf(id).name} subagents`) : CARD_NAMES[id]);
  const aboutOf = (id) => (crewIn(id) ? "Who is working in this project right now" : id === "money" && !earning(app) ? "Connect Superwall or Stripe to use this" : ABOUT[id]);

  const keep = (cards) => app.save(section ? { groups: settings.groups.map((group) => (group.id === section.id ? { ...group, cards } : group)) } : { sections: cards });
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
  /** A new widget goes behind the others. While you are editing, it is kept with the rest of your changes. */
  const add = async (card) => {
    if (card.id === "money" && !earning(app)) return app.popup({ setup: "proceeds", group: section?.id });
    const next = [...shown, { ...card, shown: true }, ...hidden.filter((item) => item !== card)];
    setMore(true);
    if (editing) return setDraft(next);
    await keep(next);
    document.querySelector(`[data-card="${card.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const stop = () => { setDraft(null); setEditing(false); };
  const done = async () => { if (draft) await keep(draft); stop(); };

  return html`
    <main class="page home" ...${entrance}>
      <header class="hello"><div><p>${now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</p><h1><${Words} text=${section ? "Overview" : `${greeting}${name && `, ${name[0].toUpperCase()}${name.slice(1)}`}`} /></h1></div>
        ${editing
          ? html`<${Button} onClick=${stop}>Cancel<//><${Button} primary onClick=${done}>Done<//>`
          : html`<button class="ask-bar" onClick=${() => app.popup("find")}><${Icon} name="search" /><span>Find a thread, or type a task</span><kbd>${FIND_KEY}</kbd></button>
              <${Button} icon="grip" onClick=${() => setEditing(true)}>Edit widgets<//>`}
      </header>
      ${editing && html`<div class="tray"><span class="muted">Drag widgets to move them, type in a title to rename it, and press the cross to take one away</span>
        ${section?.cards && html`<${Button} quiet onClick=${() => { stop(); keep(undefined); }}>Use the usual ones<//>`}</div>`}
      ${section && !editing && !section.projects.length && html`<div class="tray"><span class="muted">Pick the folder of ${section.name} on your computer, and its threads and subagents show here</span>
        <${Button} primary onClick=${() => app.popup({ section: section.id })}>Pick a folder<//></div>`}
      <div class="grid" data-arranging=${editing}>
        ${shown.map((card, at) => html`
          <section key=${card.id} class="card" data-card=${card.id} data-kind=${crewIn(card.id) ? "crew" : null} data-held=${held === card.id} style=${{ "--width": card.width, "--n": at }}
            draggable=${editing}
            onDragStart=${editing ? (event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", card.id); setHeld(card.id); } : undefined}
            onDragEnter=${editing && held ? () => move(held, card.id) : undefined}
            onDragOver=${editing ? (event) => event.preventDefault() : undefined}
            onDrop=${editing ? (event) => event.preventDefault() : undefined}
            onDragEnd=${() => setHeld(null)}>
            ${editing
              ? html`<header><${Icon} name="grip" />${OWN_HEAD.includes(card.id) ? html`<h2>${nameOf(card.id)}</h2>` : html`<input class="card-name" aria-label=${`Name of ${nameOf(card.id)}`} maxlength="40" placeholder=${nameOf(card.id)} value=${card.name ?? ""} onInput=${(event) => change(card.id, { name: event.target.value })} />`}
                  <${Button} quiet icon="back" label="Move earlier" onClick=${() => step(card.id, -1)} />
                  <${Button} quiet icon="right" label="Move later" onClick=${() => step(card.id, 1)} />
                  <select aria-label=${`Width of ${nameOf(card.id)}`} value=${card.width} onChange=${(event) => change(card.id, { width: Number(event.target.value) })}>
                    ${Object.entries(WIDTH_NAMES).map(([width, name]) => html`<option key=${width} value=${width}>${name}</option>`)}</select>
                  <${Button} quiet icon="close" label=${`Take away ${nameOf(card.id)}`} onClick=${() => change(card.id, { shown: false })} /></header>`
              : !OWN_HEAD.includes(card.id) && html`<header><h2>${card.name || nameOf(card.id)}${card.id === "attention" && waiting > 0 && html`<b class="many">${waiting}</b>`}</h2>
                  ${MORE[card.id] && html`<a class="button" href=${`#/${MORE[card.id][0]}`}><span>${MORE[card.id][1]}</span></a>`}</header>`}
            <div class="content" inert=${editing}>${crewIn(card.id) ? html`<${CrewCard} app=${app} group=${groupOf(card.id)} />`
              : card.id === "usage" ? html`<${Squares} app=${app} alone=${!!section || shown.some((item) => item.id === "money")} />` : h2(CARDS[card.id], app)}</div>
          </section>`)}
      </div>
      ${hidden.length > 0 && html`<details class="more-widgets" open=${more ?? (editing || shown.length < 4)} onToggle=${(event) => setMore(event.currentTarget.open)}>
        <summary><${Icon} name="plus" /><span>Add widgets</span><small>${hidden.length} more</small></summary>
        <ul class="widgets">${hidden.map((card) => html`<li key=${card.id} style=${groupOf(card.id) && { "--accent": colorOf(settings.groups, groupOf(card.id)) }}><button type="button" onClick=${() => add(card)}>
          <span class="glyph"><${Icon} name=${crewIn(card.id) ? "branch" : ICONS[card.id]} size=${18} /></span><span><strong>${nameOf(card.id)}</strong><small>${aboutOf(card.id)}</small></span><${Icon} name="plus" /></button></li>`)}</ul></details>`}
    </main>`;
}
const h2 = (Card, app) => html`<${Card} app=${app} />`;
