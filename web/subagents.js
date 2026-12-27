// Subagents: what each helper of Claude and Codex was asked, is doing and answered, and how they work.
import { ago, api, Button, count, Disc, html, Icon, Popup, State, useEffect, useNow, useState } from "/ui.js";
import { mergeSubagents } from "/board.js";
import { PageHead } from "/motion.js";
import { draft, Row } from "/thread.js";
import { go, useEvents } from "/app.js";

const KINDS = { "general-purpose": "All-rounder", default: "All-rounder", explorer: "Explorer", Explore: "Explorer", Plan: "Planner", worker: "Worker" };
const kindOf = ({ kind }) => KINDS[kind] ?? kind.replace(/^.*:/, "").replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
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

/** You, the thread, and three helpers. The dots show what travels: the job goes down, only the answer comes back. */
const Picture = () => html`<svg class="tree" viewBox="0 0 320 190" role="img" aria-label="You ask one thread. It sends three helpers, and each one brings back an answer">
  <g class="wires"><path id="ask" d="M160 34V66" />${[56, 160, 264].map((x) => html`<path key=${x} d=${`M160 98C160 128 ${x} 116 ${x} 146`} />`)}</g>
  <g class="flow">${[56, 160, 264].map((x, at) => html`<path key=${x} style=${{ "--i": at }} d=${`M160 98C160 128 ${x} 116 ${x} 146`} />`)}</g>
  ${[["You", 160, 18, 56], ["Claude or Codex", 160, 82, 136], ["Helper", 56, 162, 80], ["Helper", 160, 162, 80], ["Helper", 264, 162, 80]].map(([name, x, y, width], at) => html`
    <g key=${at} class=${at === 1 ? "main" : ""}><rect x=${x - width / 2} y=${y - 16} width=${width} height="32" rx="16" /><text x=${x} y=${y + 4.5}>${name}</text></g>`)}
</svg>`;

const Guide = () => html`
  <section class="card guide" style=${{ "--width": 4 }}><header><h2>How subagents work</h2></header>
    <p class="muted">A subagent is a helper that Claude or Codex sends off to do one part of a job</p>
    <${Picture} />
    <ol>
      <li><b>You ask for something big</b><span>Your thread splits it up and writes a job for each helper</span></li>
      <li><b>The helpers work at the same time</b><span>Each one usually starts fresh. It knows its own job, not your whole chat</span></li>
      <li><b>Only the answers come back</b><span>All the reading and searching stays with the helper, so your thread stays short and clear</span></li>
    </ol>
    <h3>The kinds</h3>
    <dl>
      <dt>Explorer</dt><dd>Looks through files and finds things. It does not change them</dd>
      <dt>Planner</dt><dd>Works out the steps before anything is built. Claude only</dd>
      <dt>Worker</dt><dd>Builds and fixes one part. Codex only</dd>
      <dt>All-rounder</dt><dd>Any other job</dd>
      <dt>Your own</dt><dd>One you make once for a job you repeat, like checking your writing</dd>
    </dl>
    <h3>Good to know</h3>
    <p class="muted">Claude can decide to send helpers by itself. Codex does it when you ask. Each helper uses your plan too, so they are worth it for big jobs and not for small ones</p>
    <div class="actions left"><${Button} icon="plus" onClick=${() => start("Make me a new Claude subagent that works in all my projects. First ask me what it should be good at.")}>Make your own<//></div>
  </section>`;

function Working({ list, now, onOpen }) {
  return html`<section class="card"><header><h2>Working now</h2>${list.length > 0 && html`<small>${count(list.length, "helper")}</small>`}</header>
    ${list.length
      ? html`<div class="team">${list.map((item, at) => html`<button type="button" class="tile" key=${item.id} style=${{ "--i": at }} onClick=${() => onOpen(item)}>
          <span class="head"><${Disc} provider=${item.provider} icon="branch" /><${State} state="working" /></span>
          <span class="foot-line"><strong>${item.task}</strong><small>${item.doing || "Getting started"}</small><small>${kindOf(item)}, ${took(item, now)} so far</small></span></button>`)}</div>`
      : html`<p class="muted">No helpers are working. Pick one of these to send some, and you will see them here</p>`}
    <div class="actions left">${ASKS.map(([name, text]) => html`<${Button} key=${name} icon="branch" onClick=${() => start(text)}>${name}<//>`)}</div>
  </section>`;
}

function Finished({ list, now, onOpen }) {
  const [limit, setLimit] = useState(8);
  const groups = [...Map.groupBy(list, (item) => item.thread).values()];
  return html`<section class="card"><header><h2>Finished</h2></header>
    ${!list.length && html`<p class="empty">The helpers your threads send will be listed here, with what they found</p>`}
    ${groups.slice(0, limit).map((items) => { const { parent } = items[0]; return html`<div class="crew" key=${parent.id}>
      <a class="on" href=${threadLink(items[0])}><${Icon} name=${parent.provider === "claude" ? "chat" : "terminal"} /><span>${parent.title}</span><small>${parent.project.name}</small></a>
      <ul class="rows">${items.map((item) => html`<li key=${item.id}><button type="button" class="row tall" onClick=${() => onOpen(item)}>
        <${Disc} provider=${item.provider} icon="branch" size=${28} />
        <span class="title"><strong>${item.task}</strong>${item.answer && html`<small>${item.answer.replace(/[#*`>|_]+/g, "").replace(/\s+/g, " ").trim()}</small>`}</span>
        ${item.state === "failed" && html`<${State} state="failed" />`}
        <small class="where">${kindOf(item)}, ${took(item, now)}</small><small class="when">${ago(item.lastAt, now)}</small></button></li>`)}</ul></div>`; })}
    ${groups.length > limit && html`<div class="actions"><${Button} onClick=${() => setLimit(limit + 20)}>Show more<//></div>`}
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
  return html`<${Popup} title=${`${kindOf(item)} from ${item.provider === "claude" ? "Claude" : "Codex"}`} wide onClose=${onClose}>
    <div class="helper">
      <div class="who"><${Disc} provider=${item.provider} icon="branch" size=${40} /><span><strong>${item.task}</strong><small>${took(item, now)}${item.state === "working" ? " so far" : `, ${ago(item.lastAt, now) === "now" ? "just now" : `${ago(item.lastAt, now)} ago`}`}</small></span><${State} state=${item.state} /></div>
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
  const show = (item) => setOpen(item);
  return html`<main class="page"><${PageHead} app=${app} title="Subagents"><${Button} primary icon="plus" onClick=${() => start("Use subagents to ")}>Send helpers<//><//>
    <div class="grid"><div class="stack helpers">
      ${all && html`<${Working} list=${all.filter((item) => item.state === "working")} now=${now} onOpen=${show} />
        <${Finished} list=${all.filter((item) => item.state !== "working")} now=${now} onOpen=${show} />`}</div>
      <${Guide} /></div>
    ${shown && html`<${Details} app=${app} item=${shown} now=${now} onClose=${() => setOpen(null)} />`}
  </main>`;
}
