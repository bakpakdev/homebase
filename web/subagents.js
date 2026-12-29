// Subagents: what each helper of Claude and Codex was asked, is doing and answered, and how they work.
import { ago, api, Button, count, html, Icon, Popup, State, useEffect, useMemo, useNow, useState } from "/ui.js";
import { crewOf, jobOf, mergeSubagents, narrow } from "/board.js";
import { Office, SAY } from "/office.js";
import { Figure, JOBS } from "/figures.js";
import { PageHead } from "/motion.js";
import { Row } from "/thread.js";
import { begin } from "/handoff.js";
import { go, useEvents } from "/app.js";

const BUILT_IN = ["general-purpose", "default", "worker", "explorer", "Explore", "Plan", "web-fetch"];
/** One you made keeps its own name. */
const nameOf = (item) => (BUILT_IN.includes(item.kind) ? JOBS[jobOf(item)].name : item.kind.replace(/^.*:/, "").replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase()));
const threadLink = ({ parent }) => `#/thread/${parent.host}/${parent.id}/${parent.provider}`;

function took({ startedAt, lastAt, state }, now) {
  const seconds = Math.max(1, Math.round(((state === "working" ? +now : Date.parse(lastAt)) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

/** Several widgets ask for the same thing at the same moment, so they share one answer. */
const asked = new Map();
const askFor = (app, host) => {
  if (!asked.has(host)) {
    asked.set(host, api("/api/subagents", undefined, host === app.me.id ? undefined : host).then((data) => ({ host, ...data }), () => null));
    setTimeout(() => asked.delete(host), 250);
  }
  return asked.get(host);
};

/** Only the subagents of projects: ones that work everywhere have no place of their own. Every computer reads its own. `null` until the first answer. What `crewOf` makes of it, with `all` that had a job. */
export function useSubagents(app) {
  const [lists, setLists] = useState(null);
  const online = app.hosts.filter((host) => host.online).map((host) => host.id);
  const load = async () => {
    const next = (await Promise.all(online.map((host) => askFor(app, host)))).map((list) => list && { ...list, made: list.made?.filter((one) => one.project !== null) });
    // A computer that did not answer this time keeps what it said last.
    setLists((old) => online.map((host, at) => next[at] ?? old?.find((item) => item.host === host)).filter(Boolean));
  };
  useEffect(() => { load(); }, [online.join()]);
  useEvents((event) => { if (event.type === "board") load(); });
  if (!lists) return null;
  const all = mergeSubagents(lists, app.allThreads, app.projects);
  return { all, problem: lists.map((list) => list.online?.problem).find(Boolean), ...crewOf(lists, all, app.projects) };
}

const NEW_ONE = "Make me a new subagent for this project. First ask me what it should be good at.";
const ASKS = [
  ["Check a whole project", "Use subagents to check this project: one for bugs, one for security and one for slow parts. Then give me one short list of what to fix first."],
  ["Look something up", "Use subagents to look this up from different sides at the same time, then tell me the answer in a few sentences: "],
  ["Build in parts", "Split this into parts that do not get in each other's way, give each part to a subagent, and check their work at the end: "],
];

const Guide = ({ app }) => html`
  <section class="card guide" style=${{ "--width": 4 }}><header><h2>How subagents work</h2></header>
    <p class="muted">A subagent is a helper that Claude or Codex sends off to do one part of a job</p>
    <ol>
      <li><b>You ask for something big</b><span>Your thread splits it up and writes a job for each helper</span></li>
      <li><b>The helpers work at the same time</b><span>Each one usually starts fresh. It knows its own job, not your whole chat</span></li>
      <li><b>Only the answers come back</b><span>All the reading and searching stays with the helper, so your thread stays short and clear</span></li>
    </ol>
    <p class="muted">Claude can decide to send helpers by itself. Codex does it when you ask. Each helper uses your plan too, so they are worth it for big jobs and not for small ones</p>
    <h3>Who is who</h3>
    <p class="muted">Orange ones are from Claude, blue ones from Codex. Each is dressed for its job</p>
    <ul class="jobs">${Object.entries(JOBS).filter(([job]) => job !== "boss").map(([job, { name, about }], at) => html`<li key=${job}><${Figure} provider=${at % 2 ? "codex" : "claude"} job=${job} size=${44} /><span><b>${name}</b><small>${about}</small></span></li>`)}</ul>
    <div class="actions left"><${Button} icon="plus" onClick=${() => begin(app, NEW_ONE)}>Make your own<//></div>
  </section>`;

const Crew = ({ list, onOpen }) => html`<ul class="crew">${list.map((item, at) => html`<li key=${item.id} style=${{ "--i": Math.min(at, 12) }}>
  <button type="button" class="tile" data-state=${item.state} onClick=${() => onOpen(item)}>
    <${Figure} provider=${item.provider} job=${jobOf(item)} state=${item.state} />
    <strong>${nameOf(item)}</strong><span class="task">${item.task}</span><small class="does">${SAY[item.state]}</small></button></li>`)}</ul>`;

const PRETEND = [["claude", "Explore", "Find the slow pages"], ["codex", "worker", "Build the new button"], ["claude", "general-purpose", "Test it on a phone"], ["codex", "default", "Write down what changed"]];
const STORY = ["You ask your thread for something big", "It gives each helper one job", "They all work at the same time", "Each one brings back its answer", "Your thread puts it together for you"];

/** A made-up round, so you can see how it goes while nobody is working. */
function usePractice() {
  const [tick, setTick] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 8 : 0));
  useEffect(() => {
    if (tick === 8 && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setTick((old) => old + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    const at = tick % 20;
    const items = PRETEND.map(([provider, kind, task], index) => {
      const ends = 11 + index * 1.5;
      const item = { id: `practice-${index}`, boss: "practice", provider, kind, task, state: at < 2 ? "ready" : at < ends ? "working" : "done", lastAt: String(at < ends && (at + index) % 3 === 0 ? at : at < ends ? at - ((at + index) % 3) : "end") };
      return { ...item, name: nameOf(item) };
    });
    return { items, step: at < 2 ? 0 : at < 5 ? 1 : at < 11 ? 2 : at < 17 ? 3 : 4 };
  }, [tick]);
}

function Practice() {
  const { items, step } = usePractice();
  return html`<${Office} bosses=${[{ id: "practice", provider: "claude", name: "Your thread", text: "Make my app faster" }]} people=${items} />
    <p class="story" role="img" aria-label=${STORY.join(". ")}>${STORY.map((text, at) => html`<span key=${text} data-on=${at === step}>${text}</span>`)}</p>`;
}

/** Everyone in one office: the threads with helpers at work, their helpers, and the latest ones that are on a break. */
function Everyone({ app, crew, onOpen }) {
  const working = crew.working.slice(0, 18);
  const parents = [...new Map(working.map((item) => [item.thread, item.parent])).values()];
  // The ones you made come first, so a new one is always seen.
  const resting = [...crew.ready.slice(0, 16), ...crew.resting].slice(0, Math.max(innerWidth < 760 ? 4 : 8, Math.min(16, crew.ready.length)));
  const people = [...working, ...resting].map((item) => ({ ...item, id: item.seat, name: nameOf(item), boss: item.thread }));
  return html`<${Office} people=${people} onOpen=${(item) => onOpen(item.open)} bosses=${parents.map((parent) => ({
    id: parent.id, provider: parent.provider, name: parent.provider === "claude" ? "Claude" : "Codex", text: parent.title, open: () => (parent.online ? app.pins[0] && app.openPin(app.pins[0]) : go("thread", parent.host, parent.id, parent.provider)),
  }))} />`;
}

/** The projects here whose online helpers can report, and whether they do. */
function reports(app) {
  const keys = app.projects.filter((project) => project.key.startsWith("git:github.com/")).map((project) => project.key);
  return { keys, on: keys.length > 0 && keys.every((key) => app.settings.online.includes(key)) };
}

function OfficeCard({ app, crew, onOpen }) {
  const [wanted, setWanted] = useState(false);
  const busy = crew.working.length;
  const some = busy + crew.ready.length + crew.resting.length > 0;
  const practice = !busy && (wanted || !some);
  return html`<section class="card game"><header><h2>${practice ? "Practice run" : "The office"}</h2>
      <small>${busy ? `${busy} working` : practice ? "Made up, to show how it goes" : app.pins.length && !reports(app).on ? "Nobody is working on your computers" : "Everyone is on a break"}</small>
      ${!busy && some && html`<${Button} onClick=${() => setWanted(!wanted)}>${practice ? "Back to your helpers" : "Watch a practice run"}<//>`}</header>
    ${practice ? html`<${Practice} />` : html`<${Everyone} app=${app} crew=${crew} onOpen=${onOpen} />`}
    ${!busy && !practice && app.pins.length > 0 && !reports(app).on && html`<p class="muted elsewhere"><b>Working in your claude.ai project?</b> Helpers there run online and don't show here. To see them at their desks, pick "Work in a local folder" when you start the job, or start it here in Homebase</p>`}
    ${!busy && html`<div class="actions left"><span class="muted">Give them something to do</span>${ASKS.map(([name, text]) => html`<${Button} key=${name} icon="branch" onClick=${() => begin(app, text)}>${name}<//>`)}</div>`}
  </section>`;
}

/** The ones you made. They show here as soon as their file is there, also before their first job. */
export const MadeCrew = ({ list, onOpen }) => html`<ul class="crew">${list.map((item, at) => html`<li key=${item.id} style=${{ "--i": Math.min(at, 12) }}>
  <button type="button" class="tile" data-state=${item.state} onClick=${() => onOpen(item)}>
    <${Figure} provider=${item.provider} job=${jobOf(item)} state="working" />
    <strong>${nameOf(item)}</strong><span class="task">${item.about || "No description yet"}</span><small class="does">${SAY[item.state]}, ${item.project?.name ?? "all projects"}</small></button></li>`)}</ul>`;

const PinRows = ({ app }) => app.pins.length > 0 && html`<ul class="rows">${app.pins.map((pin) => html`<li key=${pin.url}><button class="row" onClick=${() => app.openPin(pin)}><${Icon} name="arrow" /><span class="title">${pin.name}</span><small>Open</small></button></li>`)}</ul>`;

/** A claude.ai project keeps its threads and helpers online, and there is no way to read them from here. */
const Online = ({ app, problem }) => {
  const { keys, on } = reports(app);
  const others = app.settings.online.filter((key) => !keys.includes(key));
  if (on) return html`<section class="card"><header><h2>In your claude.ai projects</h2></header>
  <p class="muted">Helpers that work online walk to their desks here too, within half a minute. They only say who they are and when they start and finish. What they write stays in the claude.ai project</p>
  ${problem && html`<p class="problem">${problem}</p>`}
  <${PinRows} app=${app} />
  <div class="actions left"><${Button} onClick=${() => app.save({ online: others })}>Stop showing online helpers<//></div></section>`;
  return html`<section class="card"><header><h2>In your claude.ai projects</h2></header>
  <p class="muted">Helpers inside a claude.ai project run online, so they can't walk around in this office. You see them on the project's own page. To see them here, pick "Work in a local folder" when you start the job there, then ${app.projects.length && app.section ? `the ${app.projects[0].name} folder` : "the project's folder"}</p>
  <${PinRows} app=${app} />
  <div class="actions left"><${Button} icon="plus" onClick=${() => app.popup(app.section && app.settings.pins.length ? { section: app.section.id } : "customize")}>Add a claude.ai project<//>${app.section && keys.length > 0 && html`<${Button} icon="branch" onClick=${() => app.save({ online: [...others, ...keys] })}>Show online helpers<//>`}</div></section>`;
};

/** A section that has no projects would stay empty without a word. */
const NoProjects = ({ app }) => html`<section class="card"><header><h2>${app.section.name} has no folder yet</h2></header>
  <p class="muted">Pick the folders that belong to it. Their helpers then show here by themselves, also every new one you make</p>
  <div class="actions left"><${Button} primary icon="folder" onClick=${() => app.popup({ section: app.section.id })}>Pick folders<//></div></section>`;

function Resting({ list, onOpen }) {
  const [limit, setLimit] = useState(12);
  return html`<section class="card"><header><h2>Not working</h2></header>
    ${list.length ? html`<${Crew} list=${list.slice(0, limit)} onOpen=${onOpen} />` : html`<p class="empty">Helpers rest here when their job is over. Click one to see what it found</p>`}
    ${list.length > limit && html`<div class="actions"><${Button} onClick=${() => setLimit(limit + 24)}>Show more<//></div>`}
  </section>`;
}

/** One helper from start to end. */
function Details({ app, item, now, onClose }) {
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (item.online) return setItems([]);
    api(`/api/subagent?id=${encodeURIComponent(item.id)}`, undefined, item.host === app.me.id ? undefined : item.host)
      .then((data) => { setItems(data.items); setProblem(""); }, (error) => setProblem(error.message));
  }, [item.id, item.lastAt, item.state]);
  const asked = items?.find((row) => row.kind === "user");
  const last = items?.at(-1);
  const answer = item.state !== "working" && last?.kind === "text" ? last : null;
  const steps = items?.filter((row) => row !== asked && row !== answer) ?? [];
  return html`<${Popup} title=${`${nameOf(item)} from ${item.provider === "claude" ? "Claude" : "Codex"}`} wide onClose=${onClose}>
    <div class="helper">
      <div class="who"><${Figure} provider=${item.provider} job=${jobOf(item)} state=${item.state} size=${64} /><span><strong>${item.task}</strong><small>${took(item, now)}${item.state === "working" ? " so far" : `, ${ago(item.lastAt, now) === "now" ? "just now" : `${ago(item.lastAt, now)} ago`}`}</small></span><${State} state=${item.state} /></div>
      ${item.online && html`<p class="muted">It works in an online thread, so what it was asked and what it found are in your claude.ai project</p>`}
      ${problem && html`<p class="problem">${problem}</p>`}
      ${!items && !problem && html`<p class="muted">Opening</p>`}
      ${asked && html`<section><h3>What it was asked</h3><p class="asked">${asked.text}</p></section>`}
      ${answer && html`<section><h3>What it answered</h3><${Row} item=${answer} /></section>`}
      ${items && item.state === "failed" && html`<p class="muted">It stopped before it was finished</p>`}
      ${steps.length > 0 && html`<details open=${item.state === "working"}><summary>What it did, ${count(steps.length, "step")}</summary>
        <div class="log">${steps.slice(-150).map((row) => html`<${Row} key=${row.id} item=${row} />`)}</div></details>`}
    </div>
    <footer>${!item.online ? html`<a class="button primary" href=${threadLink(item)} onClick=${onClose}><span>Open its thread</span></a>` : app.pins.length > 0 && html`<${Button} primary onClick=${() => { onClose(); app.openPin(app.pins[0]); }}>Open the project<//>`}</footer>
  <//>`;
}

/** One you made: what it is for, and the jobs it had. */
export function MadeDetails({ app, item, now, onOpen, onClose }) {
  const ask = () => { onClose(); begin(app, `Use the ${item.kind} subagent to `, item.provider, item.project?.key); };
  return html`<${Popup} title=${`${nameOf(item)} for ${item.provider === "claude" ? "Claude" : "Codex"}`} wide onClose=${onClose}>
    <div class="helper">
      <div class="who"><${Figure} provider=${item.provider} job=${jobOf(item)} state="working" size=${64} /><span><strong>${item.about || "No description yet"}</strong><small>Works in ${item.project?.name ?? "all your projects"}</small></span></div>
      <section><h3>Its latest jobs</h3>${item.jobs.length ? html`<ul class="rows">${item.jobs.slice(0, 12).map((job) => html`<li key=${job.id}><button type="button" class="row" onClick=${() => onOpen(job)}><span class="title">${job.task}</span><small>${SAY[job.state]}</small><small>${ago(job.lastAt, now)}</small></button></li>`)}</ul>`
        : html`<p class="muted">Nothing yet. ${item.provider === "claude" ? "Claude gives it work when a job fits, or when you ask" : "Codex gives it work when you ask"}</p>`}</section>
    </div>
    <footer><${Button} primary icon="plus" onClick=${ask}>Give it a job<//></footer>
  <//>`;
}

/** Whichever popup fits the one you clicked. */
export function CrewPopup({ app, crew, open, setOpen }) {
  const now = useNow();
  if (!open) return null;
  if (open.made) return html`<${MadeDetails} app=${app} item=${crew?.made.find((item) => item.id === open.id) ?? { jobs: [], ...open }} now=${now} onOpen=${setOpen} onClose=${() => setOpen(null)} />`;
  return html`<${Details} key=${open.id} app=${app} item=${crew?.all.find((item) => item.id === open.id) ?? open} now=${now} onClose=${() => setOpen(null)} />`;
}

export function SubagentsView({ app }) {
  const crew = useSubagents(app);
  const [open, setOpen] = useState(null);
  const empty = app.section && !app.section.projects.length;
  return html`<main class="page"><${PageHead} app=${app} title="Subagents"><${Button} primary icon="plus" onClick=${() => begin(app, "Use subagents to ")}>Send helpers<//><//>
    ${empty && html`<${NoProjects} app=${app} />`}
    ${crew && html`<${OfficeCard} app=${app} crew=${crew} onOpen=${setOpen} />`}
    <div class="grid"><div class="stack helpers">
      <${Online} app=${app} problem=${crew?.problem} />
      ${crew?.made.length > 0 && html`<section class="card"><header><h2>Made by you</h2></header><${MadeCrew} list=${crew.made} onOpen=${setOpen} /></section>`}
      ${crew && html`<${Resting} list=${crew.all.filter((item) => item.state !== "working")} onOpen=${setOpen} />`}
      </div>
      <${Guide} app=${app} /></div>
    <${CrewPopup} app=${app} crew=${crew} open=${open} setOpen=${setOpen} />
  </main>`;
}

/** The widget of one project: who is there, and who is working. */
export function CrewCard({ app, group }) {
  const mine = useMemo(() => ({ ...narrow(app, group), section: group }), [app, group]);
  const crew = useSubagents(mine);
  const [open, setOpen] = useState(null);
  const people = crew ? [...crew.working, ...crew.ready, ...crew.resting] : [];
  const page = `#/subagents/${group.id}`;
  return html`<p class="under">${!crew ? "Looking" : crew.working.length ? `${crew.working.length} working now` : people.length ? "Everyone is on a break" : "Nobody here yet"}</p>
    ${people.length > 0 ? html`<ul class="crew-row">${people.slice(0, 6).map((item) => html`<li key=${item.seat}><button type="button" data-state=${item.state} onClick=${() => setOpen(item.open)}>
        <${Figure} provider=${item.provider} job=${jobOf(item)} state=${item.state === "ready" ? "working" : item.state} size=${44} />
        <span><strong>${nameOf(item)}</strong><small>${item.task || "No description yet"}</small></span><small class="does">${SAY[item.state]}</small></button></li>`)}</ul>
      <a class="on" href=${page}><span>${people.length > 6 ? `See all ${people.length}` : "Open the office"}</span><${Icon} name="right" size=${14} /></a>`
      : crew && html`<p class="muted">${group.projects.length ? "Subagents are helpers that do parts of a job at the same time. The ones you make for this project show here, and so do the ones Claude sends out" : "Pick the folder of this project, and its subagents show here"}</p>
        <div class="actions left"><${Button} onClick=${() => (group.projects.length ? go("subagents", group.id) : app.popup({ section: group.id }))}>${group.projects.length ? "How they work" : "Pick a folder"}<//></div>`}
    <${CrewPopup} app=${mine} crew=${crew} open=${open} setOpen=${setOpen} />`;
}
