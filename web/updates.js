// What is new: the rows under the sentence on Home and in a section, and the whole list behind "See more".
import { ago, clock, count, html, Icon, Popup, State, useNow } from "/ui.js";
import { colorOf, daysAhead, isWaiting, isWork, moodOf, updates } from "/board.js";
import { JoinButton } from "/event.js";
import { go } from "/app.js";

export const MOODS = { up: "Growing", steady: "Steady", down: "Dropping", quiet: "No sales yet" };

const MailRow = ({ item }) => html`<li><a class="row" href=${item.url} target="_blank" rel="noopener"><${Icon} name="mail" /><span class="title">${item.line}</span><small>${ago(item.at)}</small></a></li>`;
const ThreadLine = ({ thread }) => html`<li><a class="row" href=${`#/thread/${thread.host}/${thread.id}/${thread.provider}`}><${Icon} name=${thread.provider === "claude" ? "chat" : "terminal"} /><span class="title">${thread.title}</span>
  <${State} state=${thread.state} /><small>${ago(thread.lastActivityAt)}</small></a></li>`;
function MeetingRow({ app, event, now }) {
  const days = daysAhead(event, now);
  const day = days < 1 ? "Today" : days === 1 ? "Tomorrow" : new Date(event.start).toLocaleDateString([], { weekday: "short" });
  return html`<li><button type="button" class="row" onClick=${() => app.popup({ event })}><${Icon} name=${event.meeting ? "video" : "calendar"} /><span class="title">${event.title}</span><small>${day}, ${clock(event.start)}</small></button>
    ${event.meeting && html`<${JoinButton} event=${event} />`}</li>`;
}
const Hint = ({ icon, text, onClick }) => html`<li><button type="button" class="row" onClick=${onClick}><${Icon} name=${icon} /><span class="title muted">${text}</span></button></li>`;

/** Whether some computer has looked through the mail, or what went wrong. */
function mailNote({ hosts }) {
  const looks = hosts.map((host) => host.mail).filter((item) => item && item.status !== "off");
  if (looks.some((item) => item.status === "ok")) return "No important emails";
  return looks.find((item) => item.status === "error")?.message ?? "Looking through your email";
}

/** The few that matter most. A section shows its own, and Home those of every section. */
export function News({ app, mail, meetings, now }) {
  const { section, settings, me } = app;
  const groups = section ? [section] : settings.groups;
  const wants = groups.some((group) => group.mail !== undefined);
  const ids = groups.map((group) => group.id);
  const turnOn = () => app.save({ groups: settings.groups.map((group) => (ids.includes(group.id) ? { ...group, mail: group.mail ?? "" } : group)) });
  const waits = section ? [] : app.threads.filter((thread) => isWork(thread) && isWaiting(thread));
  return html`<ul class="news">
    ${waits.slice(0, 2).map((thread) => html`<${ThreadLine} key=${thread.id} thread=${thread} />`)}
    ${mail.slice(0, 3).map((item) => html`<${MailRow} key=${item.id} item=${item} />`)}
    ${meetings.slice(0, 2).map((event) => html`<${MeetingRow} key=${event.id} app=${app} event=${event} now=${now} />`)}
    ${!wants && groups.length > 0 && html`<${Hint} icon="mail" text="Show important emails here" onClick=${turnOn} />`}
    ${wants && !mail.length && html`<li class="row"><${Icon} name="mail" /><span class="title muted">${mailNote(app)}</span></li>`}
    ${me.calendar.status === "off" && html`<${Hint} icon="calendar" text="Add your calendar to see meetings here" onClick=${() => app.popup({ setup: "calendar" })} />`}
  </ul>`;
}

/** Everything new for every section and app. */
export function UpdatesPopup({ app, onClose }) {
  const now = useNow();
  const { meetings, parts } = updates(app, now);
  const { groups } = app.settings;
  const day = app.me.proceeds.periods?.day.apps ?? [];
  const leave = (event) => { if (event.target.closest('a[href^="#/"]')) onClose(); };
  return html`<${Popup} title="Everything new" wide onClose=${onClose}><div class="updates" onClick=${leave}>
    <section><h3>Meetings</h3><ul class="news">
      ${meetings.map((event) => html`<${MeetingRow} key=${event.id} app=${app} event=${event} now=${now} />`)}
      ${!meetings.length && html`<li class="row"><span class="title muted">${app.me.calendar.status === "off" ? "Your calendar is not connected yet" : "Nothing in the next 7 days"}</span></li>`}</ul></section>
    ${parts.map((part) => {
      const group = groups.find((item) => item.id === part.id);
      return html`<section key=${part.id} style=${group && { "--accent": colorOf(groups, group) }}>
        <h3>${group ? html`<a href=${`#/section/${part.id}`}><i class="spot-dot"></i>${part.name}</a>` : part.name}</h3><ul class="news">
        ${part.mail.map((item) => html`<${MailRow} key=${item.id} item=${item} />`)}
        ${part.apps.map((item) => { const mood = moodOf(item.days); const sales = day.find((other) => other.id === item.id)?.sales ?? 0;
          return html`<li key=${item.id}><button type="button" class="row" onClick=${() => { onClose(); go("proceeds"); }}><${Icon} name="chart" /><span class="title">${item.name}</span><small>${MOODS[mood]}, ${count(sales, "sale")} in 24 hours</small></button></li>`; })}
        ${part.threads.slice(0, 8).map((thread) => html`<${ThreadLine} key=${thread.id} thread=${thread} />`)}</ul></section>`;
    })}
  </div><//>`;
}
