// Subagents: what each helper of Claude and Codex was asked, is doing and answered, and how they work.
import { ago, api, Button, count, html, Popup, State, useEffect, useMemo, useNow, useState } from "/ui.js";
import { jobOf, mergeSubagents } from "/board.js";
import { Office, SAY } from "/office.js";
import { Figure, JOBS } from "/figures.js";
import { PageHead } from "/motion.js";
import { draft, Row } from "/thread.js";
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

/** Every computer reads its own. `null` until the first answer. */
function useSubagents(app) {
  const [lists, setLists] = useState(null);
  const online = app.hosts.filter((host) => host.online).map((host) => host.id);
  const load = async () => {
    const next = await Promise.all(online.map((host) =>
      api("/api/subagents", undefined, host === app.me.id ? undefined : host).then(({ items }) => ({ host, items }), () => null)));
    // A computer that did not answer this time keeps what it said last.
    setLists((old) => online.map((host, at) => next[at] ?? old?.find((item) => item.host === host)).filter(Boolean));
  };
  useEffect(() => { load(); }, [online.join()]);
  useEvents((event) => { if (event.type === "board") load(); });
  return lists && mergeSubagents(lists, app.threads);
}

const ASKS = [
  ["Check a whole project", "Use subagents to check this project: one for bugs, one for security and one for slow parts. Then give me one short list of what to fix first."],
  ["Look something up", "Use subagents to look this up from different sides at the same time, then tell me the answer in a few sentences: "],
  ["Build in parts", "Split this into parts that do not get in each other's way, give each part to a subagent, and check their work at the end: "],
];
const start = (text) => { draft(text); go("new"); };

const Guide = () => html`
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
    <div class="actions left"><${Button} icon="plus" onClick=${() => start("Make me a new Claude subagent that works in all my projects. First ask me what it should be good at.")}>Make your own<//></div>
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
function Everyone({ all, onOpen }) {
  const working = all.filter((item) => item.state === "working").slice(0, 18);
  const parents = [...new Map(working.map((item) => [item.thread, item.parent])).values()];
  const resting = all.filter((item) => item.state !== "working").slice(0, innerWidth < 760 ? 4 : 8);
  const people = useMemo(() => [...working, ...resting].map((item) => ({ ...item, name: nameOf(item), boss: item.thread })), [all]);
  return html`<${Office} people=${people} onOpen=${onOpen} bosses=${parents.map((parent) => ({
    id: parent.id, provider: parent.provider, name: parent.provider === "claude" ? "Claude" : "Codex", text: parent.title, open: () => go("thread", parent.host, parent.id, parent.provider),
  }))} />`;
}

function OfficeCard({ all, onOpen }) {
  const [wanted, setWanted] = useState(false);
  const busy = all.filter((item) => item.state === "working").length;
  const practice = !busy && (wanted || !all.length);
  return html`<section class="card game"><header><h2>${practice ? "Practice run" : "The office"}</h2>
      <small>${busy ? `${busy} working` : practice ? "Made up, to show how it goes" : "Everyone is on a break"}</small>
      ${!busy && all.length > 0 && html`<${Button} onClick=${() => setWanted(!wanted)}>${practice ? "Back to your helpers" : "Watch a practice run"}<//>`}</header>
    ${practice ? html`<${Practice} />` : html`<${Everyone} all=${all} onOpen=${onOpen} />`}
    ${!busy && html`<div class="actions left"><span class="muted">Give them something to do</span>${ASKS.map(([name, text]) => html`<${Button} key=${name} icon="branch" onClick=${() => start(text)}>${name}<//>`)}</div>`}
  </section>`;
}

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
      ${problem && html`<p class="problem">${problem}</p>`}
      ${!items && !problem && html`<p class="muted">Opening</p>`}
      ${asked && html`<section><h3>What it was asked</h3><p class="asked">${asked.text}</p></section>`}
      ${answer && html`<section><h3>What it answered</h3><${Row} item=${answer} /></section>`}
      ${items && item.state === "failed" && html`<p class="muted">It stopped before it was finished</p>`}
      ${steps.length > 0 && html`<details open=${item.state === "working"}><summary>What it did, ${count(steps.length, "step")}</summary>
        <div class="log">${steps.slice(-150).map((row) => html`<${Row} key=${row.id} item=${row} />`)}</div></details>`}
    </div>
    <footer><a class="button primary" href=${threadLink(item)} onClick=${onClose}><span>Open its thread</span></a></footer>
  <//>`;
}

export function SubagentsView({ app }) {
  const all = useSubagents(app);
  const now = useNow();
  const [open, setOpen] = useState(null);
  const shown = open && (all?.find((item) => item.id === open.id) ?? open);
  return html`<main class="page"><${PageHead} app=${app} title="Subagents"><${Button} primary icon="plus" onClick=${() => start("Use subagents to ")}>Send helpers<//><//>
    ${all && html`<${OfficeCard} all=${all} onOpen=${setOpen} />`}
    <div class="grid"><div class="stack helpers">
      ${all && html`<${Resting} list=${all.filter((item) => item.state !== "working")} onOpen=${setOpen} />`}</div>
      <${Guide} /></div>
    ${shown && html`<${Details} app=${app} item=${shown} now=${now} onClose=${() => setOpen(null)} />`}
  </main>`;
}
