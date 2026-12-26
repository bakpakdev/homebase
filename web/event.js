// One event from your calendar with everything in it: the meeting, guests, notes and files.
import { tintOf } from "/board.js";
import { api, Button, clock, copy, html, Icon, Popup, useEffect, useState } from "/ui.js";

const ANSWERS = { yes: "Going", no: "Not going", maybe: "Maybe", waiting: "No answer yet" };
const PLACES = [[/meet\.google/, "Google Meet"], [/zoom/, "Zoom"], [/teams\./, "Teams"], [/webex/, "Webex"], [/slack/, "Slack"], [/facetime/, "FaceTime"], [/discord/, "Discord"]];
export const meetingName = (url) => PLACES.find(([rule]) => rule.test(new URL(url).hostname))?.[1] ?? "the meeting";

const isLink = (text) => /^https?:\/\/\S+$/i.test(text);
/** Text with its addresses made clickable. */
const linked = (text) => text.split(/(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g).map((part, i) => (i % 2 ? html`<a href=${part} target="_blank" rel="noopener" key=${i}>${part}</a>` : part));

function when(event) {
  const [start, end] = [new Date(event.start), new Date(event.end)];
  const day = (date) => date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  // A whole day ends at midnight on the day after.
  const last = event.allDay ? new Date(end - 1) : end;
  const one = start.toDateString() === last.toDateString() || end <= start;
  if (event.allDay) return one ? `${day(start)}, all day` : `${day(start)} to ${day(last)}`;
  return one ? `${day(start)}, ${clock(start)} to ${clock(end)}` : `${day(start)}, ${clock(start)} to ${day(end)}, ${clock(end)}`;
}

export const JoinButton = ({ event }) => html`<a class="button primary" href=${event.meeting} target="_blank" rel="noopener" onClick=${(click) => click.stopPropagation()}><${Icon} name="video" /><span>Join</span></a>`;

export function EventPopup({ event, onClose }) {
  const [more, setMore] = useState(null);
  const [problem, setProblem] = useState(null);
  useEffect(() => { api(`/api/event?id=${encodeURIComponent(event.id)}`).then(setMore, (error) => setProblem(error.message)); }, [event.id]);
  const start = new Date(event.start);
  const row = (icon, body) => html`<li><${Icon} name=${icon} /><div>${body}</div></li>`;
  return html`<${Popup} title="Event" onClose=${onClose}>
    <div class="about hue" data-hue=${tintOf(event.title)}>
      <h3>${event.title}</h3><p>${when(event)}</p>
      ${event.meeting && html`<div class="actions"><a class="button primary" href=${event.meeting} target="_blank" rel="noopener"><${Icon} name="video" /><span>Join ${meetingName(event.meeting)}</span></a>
        <${Button} onClick=${() => copy(event.meeting)}>Copy link<//></div>`}
    </div>
    <ul class="facts">
      ${more?.repeats && row("repeat", more.repeats)}
      ${event.location && event.location !== event.meeting && row("place", isLink(event.location) ? linked(event.location)
        : html`${linked(event.location)} <a href=${`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`} target="_blank" rel="noopener">Map</a>`)}
      ${more?.link && more.link !== event.meeting && row("link", linked(more.link))}
      ${more?.guests.length > 0 && row("people", html`<ul class="guests">${more.guests.map((guest) => html`<li key=${guest.name} data-answer=${guest.answer}><b>${[...guest.name][0].toUpperCase()}</b><span>${guest.name}</span><small>${guest.host ? "Host" : ANSWERS[guest.answer]}</small></li>`)}</ul>`)}
      ${more?.files.map((file) => row("file", html`<a href=${file.url} target="_blank" rel="noopener">${file.name}</a>`))}
      ${more?.notes && row("note", html`<p class="notes">${linked(more.notes)}</p>`)}
    </ul>
    ${problem && html`<p class="problem">${problem}</p>`}
    <footer><a class="button" href=${`https://calendar.google.com/calendar/r/day/${start.getFullYear()}/${start.getMonth() + 1}/${start.getDate()}`} target="_blank" rel="noopener"><span>Open in Google Calendar</span><${Icon} name="arrow" /></a></footer>
  <//>`;
}
