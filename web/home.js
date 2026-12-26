// Home: cards you can move, resize and hide. To add a card, write it here and list it in server/store.ts.
import { ago, api, attempt, Button, clock, count, Disc, eventsOn, html, Icon, State, useNow, useState } from "/ui.js";
import { brief, comingUp, daysAhead, moodOf } from "/board.js";
import { FIND_KEY } from "/find.js";
import { FileRows, takeDrop } from "/files.js";
import { go } from "/app.js";
import { JoinButton } from "/event.js";
import { Ask, Composer } from "/thread.js";
import { useCount, useEntrance, Words } from "/motion.js";
import { Trend } from "/proceeds.js";
import { Month } from "/calendar.js";

export const CARD_NAMES = {
  brief: "Your day in short", attention: "Needs you", usage: "Usage and proceeds", day: "Schedule", threads: "Recent threads", team: "Your team",
  calendar: "Calendar", start: "New thread", projects: "Projects", claude: "Claude projects", files: "Files", computers: "Computers",
};

const NAMES = { claude: "Claude", codex: "Codex" };
const threadLink = (thread) => `#/thread/${thread.host}/${thread.id}/${thread.provider}`;

/** What matters right now, in words. */
function Brief({ app }) {
  const now = useNow();
  const { section } = app;
  // A section looks a week ahead, and Home at today.
  const meetings = section ? comingUp(app.events, now) : eventsOn(app.events, now);
  const mail = section ? app.mail : [];
  const [first, ...rest] = brief(app.threads, meetings, now, clock, mail);
  const last = app.threads.find((thread) => thread.state === "idle");
  return html`<div class="brief">
    <header><span class="disc" data-provider="home"><${Icon} name=${app.section ? "layers" : now.getHours() >= 18 || now.getHours() < 6 ? "moon" : "home"} /></span>
      <span><strong>${app.section?.name ?? app.settings.appName}</strong><small>${app.section ? "This section" : "Your day"} in short, ${clock(now)}</small></span></header>
    <p><b><${Words} text=${first} from=${6} /></b> <${Words} text=${rest.join(" ")} from=${6 + first.split(" ").length} /></p>
    ${section && html`<${News} app=${app} mail=${mail} meetings=${meetings} now=${now} />`}
    <footer><${Button} icon="plus" onClick=${() => go("new")}>New thread<//><${Button} icon="chat" onClick=${() => go("claude")}>Claude<//><${Button} icon="terminal" onClick=${() => go("codex")}>Codex<//>
      ${last && html`<a class="on" href=${threadLink(last)}><span>Carry on with ${last.title}</span><${Icon} name="right" size=${14} /></a>`}</footer>
  </div>`;
}

/** A section's important emails and next meetings, under its sentence. */
function News({ app, mail, meetings, now }) {
  const { section, hosts, me } = app;
  const wants = section.mail !== undefined;
  const looking = hosts.map((host) => host.mail).filter((item) => item && item.status !== "off");
  const problem = !looking.some((item) => item.status === "ok") && looking.find((item) => item.status === "error")?.message;
  const turnOn = () => app.save({ groups: app.settings.groups.map((group) => (group.id === section.id ? { ...group, mail: "" } : group)) });
  const day = (event) => { const days = daysAhead(event, now); return days < 1 ? "Today" : days === 1 ? "Tomorrow" : new Date(event.start).toLocaleDateString([], { weekday: "short" }); };
  return html`<ul class="news">
    ${mail.map((item) => html`<li key=${item.id}><a class="row" href=${item.url} target="_blank" rel="noopener"><${Icon} name="mail" /><span class="title">${item.line}</span><small>${ago(item.at)}</small></a></li>`)}
    ${meetings.slice(0, 2).map((event) => html`<li key=${event.id}><button class="row" onClick=${() => app.popup({ event })}><${Icon} name=${event.meeting ? "video" : "calendar"} /><span class="title">${event.title}</span><small>${day(event)}, ${clock(event.start)}</small></button>
      ${event.meeting && html`<${JoinButton} event=${event} />`}</li>`)}
    ${!wants && html`<li><button class="row" onClick=${turnOn}><${Icon} name="mail" /><span class="title muted">Show important emails here</span></button></li>`}
    ${wants && !mail.length && html`<li class="row"><${Icon} name="mail" /><span class="title muted">${problem || (looking.length ? "No important emails" : "Looking through your email")}</span></li>`}
    ${me.calendar.status === "off" && html`<li><button class="row" onClick=${() => app.popup({ setup: "calendar" })}><${Icon} name="calendar" /><span class="title muted">Add your calendar to see meetings here</span></button></li>`}
  </ul>`;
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

const MOODS = { up: "Growing", steady: "Steady", down: "Dropping", quiet: "No sales yet" };
/** How your apps are doing, or the ones that belong to this section. The amounts are on the page behind it. */
function Money({ app }) {
  const { periods, message, choose, signIn } = app.me.proceeds;
  const empty = (text, label, open) => html`<section class="gauge money" data-mood="quiet"><header><b>Proceeds</b></header><p>${text}</p><${Button} onClick=${open}>${label}<//><${Trend} /></section>`;
  if (choose) return empty(`Pick the apps that belong to ${app.section.name}`, "Pick apps", () => app.popup({ section: app.section.id }));
  if (!periods) return empty(signIn ? "Approve the sign-in in your browser" : (message ?? "Shows how your apps are doing, from Superwall"), message ? "Try again" : "Connect Superwall", () => app.popup({ setup: "superwall" }));
  const { days, apps } = periods.month;
  const mood = moodOf(days);
  return html`<button class="gauge money" data-mood=${mood} onClick=${() => go("proceeds")}>
    <header><b>Proceeds</b><span class="go"><${Icon} name="arrow" /></span></header>
    <span class="mood"><strong>${MOODS[mood]}</strong><small>${message ?? (mood === "quiet" ? "In the last two weeks" : "Compared with last week")}</small></span>
    <${Trend} days=${days} />
    ${apps.length > 1 && html`<span class="moods">${apps.slice(0, 3).map((one) => { const own = moodOf(one.days); return html`<span key=${one.id} data-mood=${own}><${Icon} name="toward" size=${14} /><span>${one.name}</span><small>${MOODS[own]}</small></span>`; })}
      ${apps.length > 3 && html`<small>${apps.length - 3} more</small>`}</span>`}</button>`;
}
const Squares = ({ app }) => html`<div class="gauges"><${Usage} app=${app} /><${Money} app=${app} /></div>`;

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
          ${!app.settings.calendarUrl && html`<${Button} onClick=${() => app.popup("setup")}>Add calendar<//>`}</div>`}`;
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
  <div class="actions"><${Button} onClick=${() => app.popup(app.section && app.settings.pins.length ? { section: app.section.id } : "customize")}>${app.pins.length ? "Edit" : "Add a project"}<//></div>`;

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
  brief: Brief, day: Day, attention: Attention, threads: Threads, team: Team, calendar: ({ app }) => html`<${Month} app=${app} small />`,
  start: Start, usage: Squares, projects: Projects, claude: ClaudeProjects, files: Files, computers: Computers,
};
const MORE = { threads: ["threads", "See all"], day: ["calendar", "Open calendar"], calendar: ["calendar", "See all"], files: ["files", "See all"] };
/** These draw their own top line. */
const OWN_HEAD = ["brief", "usage"];
const WIDTH_NAMES = { 4: "Small", 5: "Medium", 6: "Half", 7: "Wide", 8: "Large", 12: "Full" };

/** A section starts as Home, plus its own threads and Claude projects at the top of what follows. */
const usual = ({ settings, pins }) => {
  const own = (card) => card.id === "threads" || (card.id === "claude" && pins.length > 0);
  const [mine, rest] = [settings.sections.filter(own), settings.sections.filter((card) => !own(card))];
  const at = rest.findIndex((card) => card.id === "team");
  return rest.toSpliced(at < 0 ? rest.length : at, 0, ...mine.map((card) => ({ ...card, shown: true, width: card.id === "threads" ? (mine.length > 1 ? 8 : 12) : 4 })));
};

/** The dashboard. A section has the same one, with only its own things on it. */
export function Home({ app }) {
  const { section } = app;
  const [arranging, setArranging] = useState(false);
  const [draft, setDraft] = useState(null);
  const [held, setHeld] = useState(null);
  const cards = draft ?? section?.cards ?? (section ? usual(app) : app.settings.sections);
  const now = useNow();
  const entrance = useEntrance();
  const greeting = now.getHours() < 5 ? "Good night" : now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
  const name = app.state.username ?? "";
  const waiting = app.threads.filter((thread) => thread.state === "needs" || thread.state === "failed").length;
  const shown = cards.filter((card) => card.shown);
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
  const keep = (cards) => app.save(section ? { groups: app.settings.groups.map((group) => (group.id === section.id ? { ...group, cards } : group)) } : { sections: cards });
  const done = async () => {
    if (draft) await keep(draft);
    setDraft(null);
    setArranging(false);
  };

  return html`
    <main class="page home" ...${entrance}>
      <header class="hello"><div><p>${now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</p><h1><${Words} text=${section?.name ?? `${greeting}${name && `, ${name[0].toUpperCase()}${name.slice(1)}`}`} /></h1></div>
        ${arranging
          ? html`<${Button} onClick=${() => { setDraft(null); setArranging(false); }}>Cancel<//><${Button} primary onClick=${done}>Done<//>`
          : html`<button class="ask-bar" onClick=${() => app.popup("find")}><${Icon} name="search" /><span>Find a thread, or type a task</span><kbd>${FIND_KEY}</kbd></button>
              ${section && html`<${Button} icon="sliders" label="Edit section" onClick=${() => app.popup({ section: section.id })} />`}
              <${Button} icon="grip" label="Arrange cards" onClick=${() => setArranging(true)} />`}
      </header>
      ${arranging && html`<div class="tray"><span class="muted">Drag cards to move them, and type in a title to rename it</span>
        ${hidden.map((card) => html`<${Button} key=${card.id} icon="plus" onClick=${() => change(card.id, { shown: true })}>${CARD_NAMES[card.id]}<//>`)}
        ${section?.cards && html`<${Button} quiet onClick=${() => { setDraft(null); setArranging(false); keep(undefined); }}>Use the usual cards<//>`}</div>`}
      ${section && !arranging && !section.projects.length && html`<div class="tray"><span class="muted">Add projects to ${section.name} and their threads show here</span>
        <${Button} primary onClick=${() => app.popup({ section: section.id })}>Add projects<//></div>`}
      <div class="grid" data-arranging=${arranging}>
        ${shown.map((card, at) => html`
          <section key=${card.id} class="card" data-card=${card.id} data-held=${held === card.id} style=${{ "--width": card.width, "--n": at }}
            draggable=${arranging}
            onDragStart=${arranging ? (event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", card.id); setHeld(card.id); } : undefined}
            onDragEnter=${arranging && held ? () => move(held, card.id) : undefined}
            onDragOver=${arranging ? (event) => event.preventDefault() : undefined}
            onDrop=${arranging ? (event) => event.preventDefault() : undefined}
            onDragEnd=${() => setHeld(null)}>
            ${arranging
              ? html`<header><${Icon} name="grip" />${OWN_HEAD.includes(card.id) ? html`<h2>${CARD_NAMES[card.id]}</h2>` : html`<input class="card-name" aria-label=${`Name of ${CARD_NAMES[card.id]}`} maxlength="40" placeholder=${CARD_NAMES[card.id]} value=${card.name ?? ""} onInput=${(event) => change(card.id, { name: event.target.value })} />`}
                  <${Button} quiet icon="back" label="Move earlier" onClick=${() => step(card.id, -1)} />
                  <${Button} quiet icon="right" label="Move later" onClick=${() => step(card.id, 1)} />
                  <select aria-label=${`Width of ${CARD_NAMES[card.id]}`} value=${card.width} onChange=${(event) => change(card.id, { width: Number(event.target.value) })}>
                    ${Object.entries(WIDTH_NAMES).map(([width, name]) => html`<option key=${width} value=${width}>${name}</option>`)}</select>
                  <${Button} quiet icon="close" label=${`Hide ${CARD_NAMES[card.id]}`} onClick=${() => change(card.id, { shown: false })} /></header>`
              : !OWN_HEAD.includes(card.id) && html`<header><h2>${card.name || CARD_NAMES[card.id]}${card.id === "attention" && waiting > 0 && html`<b class="many">${waiting}</b>`}</h2>
                  ${MORE[card.id] && html`<a class="button" href=${`#/${MORE[card.id][0]}`}><span>${MORE[card.id][1]}</span></a>`}</header>`}
            <div class="content" inert=${arranging}>${h2(CARDS[card.id], app)}</div>
          </section>`)}
      </div>
    </main>`;
}
const h2 = (Card, app) => html`<${Card} app=${app} />`;
