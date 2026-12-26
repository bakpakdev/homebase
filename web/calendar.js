// The month and the day's events. Reads your calendar and never changes it.
import { Button, clock, eventsOn, html, useState } from "/ui.js";

export function Month({ app, small, onPick, picked }) {
  const [shift, setShift] = useState(0);
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + shift, 1);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const weeks = days[35].getMonth() === first.getMonth() ? days : days.slice(0, 35);
  const same = (a, b) => a && b && a.toDateString() === b.toDateString();
  return html`<div class=${`month ${small ? "small" : ""}`}>
    <div class="month-head"><strong>${first.toLocaleDateString([], { month: "long", year: "numeric" })}</strong>
      <${Button} quiet icon="back" label="Earlier" onClick=${() => setShift(shift - 1)} /><${Button} quiet icon="right" label="Later" onClick=${() => setShift(shift + 1)} /></div>
    <div class="weeks">
      ${days.slice(0, 7).map((day) => html`<span class="weekday" key=${day.getDay()}>${day.toLocaleDateString([], { weekday: small ? "narrow" : "short" })}</span>`)}
      ${weeks.map((day) => {
        const events = eventsOn(app.events, day);
        return html`<button type="button" key=${+day} class="date" data-out=${day.getMonth() !== first.getMonth()} data-today=${same(day, now)} aria-pressed=${same(day, picked)}
          title=${events.map((event) => event.title).join("\n")} onClick=${() => (onPick ? onPick(day) : (location.hash = "/calendar"))}>
          <b>${day.getDate()}</b>${small ? events.length > 0 && html`<i class="has"></i>` : html`${events.slice(0, 3).map((event) => html`<span key=${event.id}>${event.title}</span>`)}${events.length > 3 && html`<small>${events.length - 3} more</small>`}`}</button>`;
      })}
    </div></div>`;
}

export function CalendarView({ app }) {
  const [day, setDay] = useState(new Date());
  const events = eventsOn(app.events, day);
  const problem = app.me.calendar?.status === "error" ? app.me.calendar.message : null;
  return html`<main class="page"><header class="top"><h1>Calendar</h1></header>
    ${problem && html`<p class="problem">${problem}</p>`}
    ${!app.settings.calendarUrl && html`<div class="tray"><span class="muted">No calendar connected yet</span><${Button} primary onClick=${() => app.popup("setup")}>Add Google Calendar<//></div>`}
    <div class="grid"><section class="card" style=${{ "--width": 8 }}><${Month} app=${app} onPick=${setDay} picked=${day} /></section>
      <section class="card" style=${{ "--width": 4 }}><header><h2>${day.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</h2></header>
        ${events.length ? html`<ul class="agenda">${events.map((event) => html`<li key=${event.id}><small>${event.allDay ? "All day" : `${clock(event.start)} to ${clock(event.end)}`}</small><strong>${event.title}</strong>${event.location && html`<span class="muted">${event.location}</span>`}</li>`)}</ul>` : html`<p class="empty">Nothing planned</p>`}</section></div></main>`;
}
