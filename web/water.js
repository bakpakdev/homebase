// The glass on Home: about how much water your threads with Claude and Codex used today, and how many tokens.
import { api, html, Popup, useEffect, useRef, useState } from "/ui.js";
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
const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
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
  const tokens = useCount(data?.week.at(-1).tokens ?? 0);
  if (!data) return html`<p class="empty">Filling the glass</p>`;
  const full = Math.floor(today / GLASS);
  const busy = app.allThreads.some((thread) => thread.state === "working");
  const said = data.counting ? "Counting" : full ? full === 1 ? "1 full glass" : `${full} full glasses` : "of water";
  return html`<button type="button" class="water" aria-label=${`${amount(today)} of water and ${short.format(data.week.at(-1).tokens)} tokens today. See more`} onClick=${() => app.popup("water")}>
    <${Glass} part=${today / GLASS - full} ml=${today} busy=${busy} /><small class="used-today">Used today</small>
    <span class="pair-of"><span><strong>${amount(shown)}</strong><small>${said}</small></span><span><strong>${short.format(tokens)}</strong><small>tokens burned</small></span></span></button>`;
}

function Week({ week }) {
  const most = Math.max(GLASS / 4, ...week.map((day) => day.ml));
  return html`<ol class="week-water" aria-label="The last 7 days">${week.map(({ day, ml, tokens }, at) => html`
    <li key=${day} data-today=${at === 6} data-tip=${`${dayName(day, "long")}\n${amount(ml)}\n${short.format(tokens)} tokens`}><span><i style=${{ height: `${(ml / most) * 100}%` }}></i></span><small>${dayName(day, "short")}</small></li>`)}</ol>`;
}

export function WaterPopup({ onClose }) {
  const data = useWater();
  const row = (name, { ml, tokens }) => html`<li class="row"><span class="title">${name}</span><small>${amount(ml)}</small><small>${short.format(tokens)} tokens</small></li>`;
  const today = data?.week.at(-1);
  const add = (list) => list.reduce((sum, day) => ({ ml: sum.ml + day.ml, tokens: sum.tokens + day.tokens }), { ml: 0, tokens: 0 });
  const link = (url, text) => html`<a href=${url} target="_blank" rel="noopener">${text}</a>`;
  return html`<${Popup} title="Water and tokens" onClose=${onClose}>
    ${data && html`<${Week} week=${data.week} /><ul class="rows sums">
      ${row("Today", today)}${row("Last 7 days", add(data.week))}
      ${row("Claude, all days", data.by.claude)}${row("Codex, all days", data.by.codex)}</ul>
      ${data.since && html`<p class="muted">Counted since ${new Date(`${data.since}T12:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</p>`}`}
    <div class="about-water">
      <p>A token is a small piece of text, about three quarters of a word. ${today?.tokens > 0 && `Of today's ${short.format(today.tokens)}, ${short.format(today.again)} are your threads being read again for each step, which uses much less than new text. ${short.format(today.written)} were written for you.`} The tokens are counted exactly as Claude and Codex report them.</p>
      <p>The water is a rough estimate, and the real number could be several times higher or lower. Claude and Codex do not say how much water they use.</p>
      <p>Homebase looks at how much text your threads sent and got back, on all your linked computers and with their subagents. It turns that into electricity with ${link("https://www.simonpcouch.com/blog/2026-01-20-cc-impact/", "an estimate for Claude Code")}, and into cooling water with ${link("https://arxiv.org/abs/2508.15734", "what Google measured")} in its data centers.</p>
      <p>Making the electricity takes water too, about four times as much again in the United States. That is not in the glass.</p>
      <p>Chats on claude.ai, ChatGPT, your phone and in online threads are not counted, because Homebase cannot see them.</p>
    </div><//>`;
}
