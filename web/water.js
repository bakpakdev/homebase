// The glass on Home: about how much water your threads with Claude and Codex used today.
import { api, Button, html, Popup, useEffect, useRef, useState } from "/ui.js";
import { useEvents } from "/app.js";
import { useCount } from "/motion.js";

/** One glass, in milliliters. */
const GLASS = 240;
const american = navigator.language === "en-US";
const round = (value) => (value > 0 && value < 0.1 ? "under 0.1" : value.toLocaleString([], { maximumFractionDigits: value < 10 ? 1 : 0 }));
function amount(ml) {
  const [small, large, name, big] = american ? [29.574, 3785.4, "oz", "gallons"] : [1, 1000, "ml", "liters"];
  return ml < large ? `${round(ml / small)} ${name}` : `${round(ml / large)} ${big}`;
}
const dayName = (day, weekday) => new Date(`${day}T12:00`).toLocaleDateString([], { weekday });

function useWater() {
  const [data, setData] = useState(null);
  const load = () => api("/api/water").then(setData, () => {});
  useEffect(() => { load(); }, []);
  // The board event comes every minute, which also starts a new day at midnight.
  useEvents((event) => { if (event.type === "water" || event.type === "board") load(); });
  return data;
}

const TUMBLER = "M12 6 H108 L98 134 Q97 144 87 144 H33 Q23 144 22 134 Z";
const WAVE = "M-120 0 Q-105 -5 -90 0 T-60 0 T-30 0 T0 0 T30 0 T60 0 T90 0 T120 0 T150 0 T180 0 T210 0 T240 0 V150 H-120 Z";

/** Fills up with the part of a glass that is used. A drop falls in whenever it is more than before. */
function Glass({ part, ml, busy }) {
  const [drops, setDrops] = useState([]);
  const before = useRef(ml);
  useEffect(() => {
    if (ml > before.current) setDrops((old) => [...old.slice(-2), ml]);
    before.current = ml;
  }, [ml]);
  const top = 138 - part * 120;
  return html`<svg class="glass" data-busy=${busy} viewBox="0 -24 120 172" aria-hidden="true">
    <defs><clipPath id="tumbler"><path d=${TUMBLER} /></clipPath></defs>
    <path class="back" d=${TUMBLER} />
    <g clip-path="url(#tumbler)"><g class="level" style=${{ transform: `translateY(${top}px)` }}>
      <path class="wave far" d=${WAVE} /><path class="wave" d=${WAVE} />
      ${drops.map((key) => html`<ellipse key=${key} class="ring" cx="60" cy="1" rx="26" ry="4" />`)}
      ${[[38, 0], [66, 1], [82, 2]].map(([x, at]) => html`<circle key=${x} class="bubble" cx=${x} cy="70" r=${2.2 - at * 0.4} style=${{ "--i": at }} />`)}</g></g>
    ${drops.map((key) => html`<path key=${key} class="drop" style=${{ "--to": `${top + 14}px` }} d="M60 -22 C64 -15 66 -12 66 -9 A6 6 0 0 1 54 -9 C54 -12 56 -15 60 -22 Z" />`)}
    <path class="rim" d=${TUMBLER} /><path class="shine" d="M24 20 L31 118" />
  </svg>`;
}

export function Water({ app }) {
  const data = useWater();
  const today = data?.week.at(-1).ml ?? 0;
  const shown = useCount(today);
  if (!data) return html`<p class="empty">Filling the glass</p>`;
  const full = Math.floor(today / GLASS);
  const most = Math.max(GLASS / 4, ...data.week.map((day) => day.ml));
  const busy = app.allThreads.some((thread) => thread.state === "working");
  return html`<div class="water">
    <${Glass} part=${today / GLASS - full} ml=${today} busy=${busy} />
    <div class="words"><strong>${amount(shown)}</strong>
      <p>${data.counting ? "Counting your earlier threads" : !today ? "The glass fills up when you use Claude or Codex" : full ? `${full === 1 ? "1 full glass" : `${full} full glasses`} today, and filling the next` : `${Math.max(1, Math.round((today / GLASS) * 100))}% of a glass today`}</p>
      <${Button} onClick=${() => app.popup("water")}>How it is counted<//></div>
    <ol class="week-water" aria-label="The last 7 days">${data.week.map(({ day, ml }, at) => html`
      <li key=${day} data-today=${at === 6} data-tip=${`${dayName(day, "long")}\n${amount(ml)}`}><span><i style=${{ height: `${(ml / most) * 100}%`, "--i": at }}></i></span><small>${dayName(day, "short")}</small></li>`)}</ol>
  </div>`;
}

export function WaterPopup({ onClose }) {
  const data = useWater();
  const row = (name, ml) => html`<li class="row"><span class="title">${name}</span><small>${amount(ml)}</small></li>`;
  const link = (url, text) => html`<a href=${url} target="_blank" rel="noopener">${text}</a>`;
  return html`<${Popup} title="Your water" onClose=${onClose}>
    ${data && html`<ul class="rows">
      ${row("Today", data.week.at(-1).ml)}${row("Last 7 days", data.week.reduce((sum, day) => sum + day.ml, 0))}
      ${row("Claude, all days", data.by.claude)}${row("Codex, all days", data.by.codex)}</ul>
      ${data.since && html`<p class="muted">Counted since ${new Date(`${data.since}T12:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</p>`}`}
    <div class="about-water">
      <p>This is a rough estimate, and the real number could be several times higher or lower. Claude and Codex do not say how much water they use.</p>
      <p>Homebase looks at how much text your threads sent and got back, on all your linked computers and with their subagents. It turns that into electricity with ${link("https://www.simonpcouch.com/blog/2026-01-20-cc-impact/", "an estimate for Claude Code")}, and into cooling water with ${link("https://arxiv.org/abs/2508.15734", "what Google measured")} in its data centers.</p>
      <p>Making the electricity takes water too, about four times as much again in the United States. That is not in the glass.</p>
      <p>Chats on claude.ai, ChatGPT, your phone and in online threads are not counted, because Homebase cannot see them.</p>
    </div><//>`;
}
