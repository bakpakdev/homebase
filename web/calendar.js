// Your calendar as a week or a month. It reads your calendar and never changes it: adding an event opens Google Calendar.
import { layDay, tintOf } from "/board.js";
import { go } from "/app.js";
import { PageHead } from "/motion.js";
import { JoinButton } from "/event.js";
import { begin } from "/handoff.js";
import { Button, clock, eventsOn, html, Icon, toast, useEffect, useNow, useRef, useState } from "/ui.js";

/** How tall one hour is. */
const HOUR = 64;
const same = (a, b) => a.toDateString() === b.toDateString();
const plus = (day, days) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
const weekOf = (day) => Array.from({ length: 7 }, (_, i) => plus(day, i - day.getDay()));
const hourName = (hour) => new Date(2020, 0, 1, hour).toLocaleTimeString([], { hour: "numeric" });
const times = (event) => (event.allDay ? "All day" : `${clock(event.start)} to ${clock(event.end)}`);
/** Short enough for a narrow column: 6 to 7:30 PM. */
const span = (event) => {
  const [from, to] = [event.start, event.end].map((at) => clock(at).replace(":00", ""));
  return `${from.slice(-3) === to.slice(-3) ? from.replace(/ [AP]M$/, "") : from} to ${to}`;
};
const note = (event) => [event.title, times(event), event.location].filter(Boolean).join("\n");

function addEvent(day, hour) {
  const stamp = (at) => { const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), at); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}0000`; };
  window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&dates=${stamp(hour)}/${stamp(hour + 1)}`, "_blank", "noopener");
  toast("Save it in Google Calendar. It can take a while to show here");
}

/** A month. The small one is on Home and beside the week, with dots instead of names. */
export function Month({ app, small, onPick, picked }) {
  const now = new Date();
  const [first, setFirst] = useState(new Date(now.getFullYear(), now.getMonth(), 1));
  useEffect(() => { if (picked) setFirst(new Date(picked.getFullYear(), picked.getMonth(), 1)); }, [picked && +picked]);
  const move = (by) => setFirst(new Date(first.getFullYear(), first.getMonth() + by, 1));
  const days = Array.from({ length: 42 }, (_, i) => plus(first, i - first.getDay()));
  const weeks = days[35].getMonth() === first.getMonth() ? days : days.slice(0, 35);
  return html`<div class=${`month ${small ? "small" : ""}`}>
    ${small && html`<div class="month-head"><strong>${first.toLocaleDateString([], { month: "long", year: "numeric" })}</strong>
      <${Button} quiet icon="back" label="Earlier" onClick=${() => move(-1)} /><${Button} quiet icon="right" label="Later" onClick=${() => move(1)} /></div>`}
    <div class="weeks" key=${+first}>
      ${days.slice(0, 7).map((day) => html`<span class="weekday" key=${day.getDay()}>${day.toLocaleDateString([], { weekday: small ? "narrow" : "short" })}</span>`)}
      ${weeks.map((day) => {
        const events = eventsOn(app.events, day);
        return html`<button type="button" key=${+day} class="date" data-out=${day.getMonth() !== first.getMonth()} data-today=${same(day, now)} aria-pressed=${!!picked && same(day, picked)}
          aria-label=${`${day.toLocaleDateString([], { month: "long", day: "numeric" })}, ${events.length} events`} data-tip=${events.length ? events.slice(0, 6).map((event) => `${event.title}${event.allDay ? "" : `, ${clock(event.start)}`}`).join("\n") : null}
          onClick=${() => (onPick ? onPick(day) : go("calendar"))}>
          <b>${day.getDate()}</b>${small ? events.length > 0 && html`<i class="has"></i>` : html`${events.slice(0, 3).map((event) => html`<span class="hue" key=${event.id} data-hue=${tintOf(event.title)} onClick=${(click) => { click.stopPropagation(); app.popup({ event }); }}>${event.title}</span>`)}${events.length > 3 && html`<small>${events.length - 3} more</small>`}`}</button>`;
      })}
    </div></div>`;
}

/** Seven days next to each other, or one on a narrow screen. */
function Week({ app, day, narrow, onPick }) {
  const now = useNow();
  const box = useRef(null);
  const week = weekOf(day);
  const days = narrow ? [day] : week;
  const whole = days.map((date) => eventsOn(app.events, date).filter((event) => event.allDay));
  const placed = days.map((date) => layDay(eventsOn(app.events, date), date));
  const key = days.map((date) => +date).join();
  useEffect(() => {
    // Start in the morning, or later when that is what it takes to see where you are now.
    const fits = box.current.clientHeight / HOUR - 3.5;
    const first = Math.max(Math.min(8, ...placed.flat().map((item) => item.start)), days.some((date) => same(date, now)) ? now.getHours() - fits : 0);
    box.current.scrollTop = first * HOUR - 12;
  }, [key]);
  return html`<section class="card week" style=${{ "--days": days.length, "--hour": `${HOUR}px` }}>
    <div class="hours" ref=${box}>
      <div class="heads"><div class="day-names">${week.map((date) => html`<button type="button" class="day-name" key=${+date} data-today=${same(date, now)} aria-pressed=${same(date, day)} onClick=${() => onPick(date)}>
          <span>${date.toLocaleDateString([], { weekday: "short" })}</span> <b>${date.getDate()}</b></button>`)}</div>
        ${whole.some((list) => list.length) && html`<div class="all-days">${whole.map((list, i) => html`<div key=${i}>${list.map((event) => html`<button type="button" class="hue" key=${event.id} data-hue=${tintOf(event.title)} data-tip=${note(event)} onClick=${() => app.popup({ event })}>${event.title}</button>`)}</div>`)}</div>`}</div>
      <div class="day-columns" key=${key}>
        ${days.map((date, column) => html`<div class="day-column" key=${+date} data-off=${[0, 6].includes(date.getDay())}>
          ${Array.from({ length: 24 }, (_, hour) => html`<button type="button" class="slot" key=${hour} tabindex="-1" aria-label=${`Add an event at ${hourName(hour)}`} onClick=${() => addEvent(date, hour)}><${Icon} name="plus" /></button>`)}
          ${placed[column].map(({ event, start, end, lane, lanes }, i) => html`<button type="button" class="meet hue" key=${event.id} onClick=${() => app.popup({ event })} data-hue=${tintOf(event.title)} data-size=${end - start < 0.75 ? "short" : end - start < 1.25 ? "hour" : "long"} data-past=${new Date(event.end) < now} data-tip=${note(event)}
            style=${{ "--i": column + i, top: `${start * HOUR + 2}px`, height: `${(end - start) * HOUR - 4}px`, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}>
            <strong>${event.title}</strong><span>${span(event)}</span>${event.meeting ? html`<small class="online"><${Icon} name="video" size=${14} />Online</small>` : event.location && html`<small>${event.location}</small>`}</button>`)}
          ${same(date, now) && html`<i class="now-line" style=${{ top: `${(now.getHours() + now.getMinutes() / 60) * HOUR}px` }}></i>`}
        </div>`)}
        <div class="hour-names">${Array.from({ length: 23 }, (_, i) => !(days.some((date) => same(date, now)) && Math.abs(now.getHours() + now.getMinutes() / 60 - i - 1) < 0.35) && html`<span key=${i} style=${{ top: `${(i + 1) * HOUR}px` }}>${hourName(i + 1)}</span>`)}
          ${days.some((date) => same(date, now)) && html`<b class="now-name" style=${{ top: `${(now.getHours() + now.getMinutes() / 60) * HOUR}px` }}>${clock(now).replace(/ [AP]M$/, "")}</b>`}</div>
      </div>
    </div></section>`;
}

/** What comes next, whatever week is on screen. */
function Upcoming({ app }) {
  const now = useNow();
  const today = (event) => { const at = new Date(event.start); return same(at, now) ? "Today" : same(at, plus(now, 1)) ? "Tomorrow" : at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }); };
  const next = app.events.filter((event) => new Date(event.end) > now).toSorted((a, b) => a.start.localeCompare(b.start)).slice(0, 4);
  return html`<section class="card"><header><h2>Coming up</h2></header>
    ${next.length ? html`<ul class="coming">${next.map((event, at) => html`<li class="hue" key=${event.id} data-hue=${tintOf(event.title)} data-tip=${note(event)} style=${{ "--i": at }}><button type="button" onClick=${() => app.popup({ event })}><i><${Icon} name=${event.meeting ? "video" : "calendar"} /></i>
      <span><strong>${event.title}</strong><small>${today(event)}, ${event.allDay ? "all day" : clock(event.start)}</small></span></button>${event.meeting && html`<${JoinButton} event=${event} />`}</li>`)}</ul>` : html`<p class="empty">Nothing planned</p>`}</section>`;
}

/** Hands the days on screen to Claude or Codex, with your question on top. You still press send. */
function AskAbout({ app, days }) {
  const [text, setText] = useState("");
  const ask = (question) => {
    const lines = days.flatMap((day) => eventsOn(app.events, day).map((event) => `- ${day.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}, ${times(event)}: ${event.title}${event.location ? ` (${event.location})` : ""}`));
    begin(app, `${question}\n\nMy calendar:\n${lines.join("\n") || "- Nothing planned"}`);
  };
  return html`<section class="card"><header><h2>Ask about your week</h2></header>
    <div class="chips">${["Find me two free hours", "Help me prepare for tomorrow"].map((idea) => html`<button type="button" class="button" key=${idea} onClick=${() => ask(idea)}>${idea}</button>`)}</div>
    <form class="ask-bar" onSubmit=${(event) => { event.preventDefault(); if (text.trim()) ask(text.trim()); }}>
      <input aria-label="Ask about your week" placeholder="Ask Claude or Codex" value=${text} onInput=${(event) => setText(event.target.value)} /><${Button} primary type="submit" icon="send" label="Continue" /></form></section>`;
}

/** The week as a widget. */
export function WeekCard({ app }) {
  const [day, setDay] = useState(new Date());
  const [narrow, setNarrow] = useState(innerWidth < 760);
  const box = useRef(null);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 560));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);
  const [from, to] = [weekOf(day)[0], weekOf(day)[6]].map((date) => date.toLocaleDateString([], { month: "long", day: "numeric" }));
  return html`<div class="plan week-widget" ref=${box}><div class="week-tools"><small>${from} to ${to}</small><span class="space"></span>
      <${Button} quiet icon="back" label="Earlier" onClick=${() => setDay(plus(day, narrow ? -1 : -7))} /><${Button} quiet onClick=${() => setDay(new Date())}>Today<//><${Button} quiet icon="right" label="Later" onClick=${() => setDay(plus(day, narrow ? 1 : 7))} /></div>
    ${!app.settings.calendarUrl && html`<div class="tray"><span class="muted">Connect Google Calendar and your events show here</span><${Button} primary onClick=${() => app.popup({ setup: "calendar" })}>Connect calendar<//></div>`}
    <${Week} app=${app} day=${day} narrow=${narrow} onPick=${setDay} /></div>`;
}

export function CalendarView({ app }) {
  const [day, setDay] = useState(new Date());
  const [show, setShow] = useState("week");
  const [narrow, setNarrow] = useState(innerWidth < 760);
  const page = useRef(null);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 640));
    watcher.observe(page.current);
    return () => watcher.disconnect();
  }, []);
  const step = (by) => setDay(show === "month" ? new Date(day.getFullYear(), day.getMonth() + by, 1) : plus(day, by * (narrow ? 1 : 7)));
  const problem = app.me.calendar?.status === "error" ? app.me.calendar.message : null;
  const far = Math.abs(day - Date.now()) / 86_400_000;
  return html`<main class="page planner" ref=${page}>
    <${PageHead} app=${app} title=${day.toLocaleDateString([], { month: "long", year: "numeric" })}>
      <${Button} icon="back" label="Earlier" onClick=${() => step(-1)} /><${Button} onClick=${() => setDay(new Date())}>Today<//><${Button} icon="right" label="Later" onClick=${() => step(1)} />
      <div class="switch" role="group" aria-label="Show">${[["week", "Week"], ["month", "Month"]].map(([id, name]) => html`<button type="button" key=${id} aria-pressed=${show === id} onClick=${() => setShow(id)}>${name}</button>`)}</div>
      <${Button} primary icon="plus" onClick=${() => addEvent(day, Math.min(22, new Date().getHours() + 1))}>Add event<//><//>
    ${problem && html`<p class="problem">${problem}</p>`}
    ${!app.settings.calendarUrl && html`<div class="tray"><span class="muted">Connect Google Calendar and your events show here</span><${Button} primary onClick=${() => app.popup("setup")}>Add Google Calendar<//></div>`}
    ${far > (day < Date.now() ? 45 : 120) && html`<div class="tray"><span class="muted">Homebase reads six weeks back and four months ahead, so this may look emptier than it is</span></div>`}
    <div class="plan">
      ${show === "week" ? html`<${Week} app=${app} day=${day} narrow=${narrow} onPick=${setDay} />` : html`<section class="card whole"><${Month} app=${app} picked=${day} onPick=${(date) => { setDay(date); setShow("week"); }} /></section>`}
      <aside><section class="card"><${Month} app=${app} small picked=${day} onPick=${setDay} /></section><${Upcoming} app=${app} /><${AskAbout} app=${app} days=${weekOf(day)} /></aside>
    </div></main>`;
}
