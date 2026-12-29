// What your apps earned, from Superwall and Stripe: the number helpers for the square on Home, and the whole Proceeds page.
import { pickApps } from "/board.js";
import { PageHead, useCount } from "/motion.js";
import { ago, Button, clock, count, html, Icon, useState } from "/ui.js";

const PERIODS = { day: ["24 hours", "Last 24 hours"], week: ["7 days", "Last 7 days"], month: ["30 days", "Last 30 days"] };
export const dollars = (value, digits = 2) => value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });

const dayAt = (from, at) => { const date = new Date(`${from}T12:00:00`); date.setDate(date.getDate() + at); return date; };
const short = (date) => date.toLocaleDateString([], { month: "short", day: "numeric" });

/** A smooth line through the points that never goes past them. */
const curve = (points) => points.map(([x, y], at) => {
  if (!at) return `M${x},${y}`;
  const [px, py] = points[at - 1];
  const middle = (px + x) / 2;
  return `C${middle},${py} ${middle},${y} ${x},${y}`;
}).join("");

/** How each week up to a day did, without today because that is not over. A single good day would hide the direction. */
const weekly = (days) => days.slice(6, -1).map((_, at) => days.slice(at, at + 7).reduce((sum, value) => sum + Math.max(0, value), 0));

/** Home's square: the shape and color of how your apps are doing, with no amounts. Flat and faint without `days`. */
export function Trend({ days }) {
  const line = days ? weekly(days) : [];
  const top = Math.max(...line, 0);
  const spots = top ? line.map((value, at) => [(at / (line.length - 1)) * 100, 56 - (value / top) * 52]) : [[0, 50], [100, 50]];
  const [, end] = spots.at(-1);
  return html`<div class="trend" data-flat=${!top} aria-hidden="true"><svg viewBox="0 0 100 60" preserveAspectRatio="none">
      <defs><linearGradient id="trend" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.42" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></linearGradient></defs>
      ${top > 0 && html`<path class="area" d=${`${curve(spots)}L100,60L0,60Z`} fill="url(#trend)" />`}
      <path class="stroke" d=${curve(spots)} pathLength="1" /></svg>
    ${top > 0 && html`<i style=${{ top: `${(end / 60) * 100}%` }}></i>`}</div>`;
}

/** A round number at or above the highest day, so the lines sit on whole amounts. */
function ceiling(value) {
  const size = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((step) => step * size).find((step) => step >= value);
}

function Line({ days, from }) {
  const [at, setAt] = useState(null);
  const top = ceiling(Math.max(...days));
  const last = days.length - 1;
  const spots = days.map((value, i) => [(i / last) * 1000, 300 - (Math.max(0, value) / top) * 300]);
  const shown = at ?? last;
  const step = Math.ceil(days.length / 7);
  const move = (event) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(last, Math.round(((event.clientX - left) / width) * last))));
  };
  const done = curve(spots.slice(0, -1));
  const edge = shown / last > 0.8 ? "end" : shown / last < 0.2 ? "start" : null;
  return html`<div class="line-chart">
    <div class="amounts">${[1, 0.5, 0].map((part) => html`<span key=${part}>${dollars(top * part, 0)}</span>`)}</div>
    <div class="plot" onPointerMove=${move} onPointerLeave=${() => setAt(null)}>
      <svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label=${`Proceeds for each day, ${dollars(Math.max(...days))} at most`}>
        <defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.34" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></linearGradient></defs>
        <path class="area" d=${`${curve(spots)}L1000,300L0,300Z`} fill="url(#under)" />
        <path class="stroke" d=${done} pathLength="1" />
        <path class="today" d=${curve(spots.slice(-2))} />
        <path class="spark" d=${curve(spots)} pathLength="1" />
      </svg>
      <i class="at" style=${{ left: `${spots[shown][0] / 10}%` }}></i>
      <i class="spot" data-live=${at === null} style=${{ left: `${spots[shown][0] / 10}%`, top: `${spots[shown][1] / 3}%` }}></i>
      <span class="reading" data-edge=${edge} style=${{ left: `${spots[shown][0] / 10}%`, top: `${spots[shown][1] / 3}%` }}><b>${dollars(days[shown])}</b><small>${shown === last ? "Today so far" : short(dayAt(from, shown))}</small></span>
    </div>
    <div class="dates">${days.map((_, i) => (last - i) % step === 0 && html`<span key=${i} style=${{ left: `${(i / last) * 100}%` }}>${short(dayAt(from, i))}</span>`)}</div>
  </div>`;
}

const Spark = ({ days }) => {
  const top = Math.max(1, ...days);
  return days.length > 1 && html`<svg class="mini" viewBox="-2 -3 104 30" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d=${curve(days.map((value, i) => [(i / (days.length - 1)) * 100, 24 - (Math.max(0, value) / top) * 24]))} /></svg>`;
};

const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
const Change = ({ now, before }) => {
  const by = change(now, before);
  return by !== null && html`<span class="change" data-way=${by < 0 ? "down" : "up"}>${by > 0 ? "+" : ""}${by}%</span>`;
};

/** Sixty small lines around a circle. A full circle is as much as the period before. */
function Dial({ now, before, span }) {
  const part = before > 0 ? now / before : 0;
  const shown = useCount(Math.round(part * 100), true);
  return html`<div class="dial" role="img" aria-label=${`${Math.round(part * 100)}% of the ${span} before`}>
    <svg viewBox="-50 -50 100 100">${Array.from({ length: 60 }, (_, i) => html`<line key=${i} x1="0" y1="-47" x2="0" y2=${i % 15 ? -40 : -37} transform=${`rotate(${i * 6})`} data-on=${i < Math.min(60, part * 60)} style=${{ "--i": i }} />`)}</svg>
    <p><b>${Math.round(shown)}%</b><small>of the ${span} before</small></p></div>`;
}

const SALES = {
  non_renewing_purchase: ["One-time purchase", "check"], direct_sub_start: ["New subscription", "plus"], intro_offer_start: ["Started with an offer", "plus"],
  trial_start: ["Trial started", "clock"], trial_convert: ["Trial became paid", "check"], sub_renewal: ["Renewal", "repeat"], product_change: ["Changed plan", "repeat"], sub_uncancel: ["Came back", "repeat"],
  payment: ["Payment", "check"], refund: ["Refund", "back"], trial_cancel: ["Trial cancelled", "close"], trial_expire: ["Trial ended", "close"], sub_cancel: ["Subscription cancelled", "close"], sub_expire: ["Subscription ended", "close"],
};
const kindOf = ({ type, price }) => (type === "refund" || price < 0 ? "back" : price > 0 ? "paid" : /cancel|expire/.test(type) ? "gone" : "new");
const places = new Intl.DisplayNames([], { type: "region" });
const placeOf = (code) => { try { return places.of(code); } catch { return code; } };

const FILTERS = { all: "All", paid: "Paid", new: "Trials", gone: "Cancelled" };
function Activity({ sales, many }) {
  const [only, setOnly] = useState("all");
  const list = sales.filter((sale) => only === "all" || kindOf(sale) === only).slice(0, 12);
  return html`<section class="card" style=${{ "--width": 5 }}><header><h2>Latest</h2>
      <div class="switch" role="group" aria-label="Show">${Object.entries(FILTERS).map(([id, name]) => html`<button type="button" key=${id} aria-pressed=${only === id} onClick=${() => setOnly(id)}>${name}</button>`)}</div></header>
    ${list.length ? html`<ul class="sales" key=${only}>${list.map((sale, at) => {
      const [name, icon] = SALES[sale.type] ?? [sale.type.replaceAll("_", " "), "check"];
      const when = ago(sale.at);
      return html`<li key=${sale.id} style=${{ "--i": at }}><span class="kind" data-kind=${kindOf(sale)}><${Icon} name=${icon} /></span>
        <span class="title"><strong>${name}</strong><small>${[many && sale.appName, sale.product, sale.country && placeOf(sale.country)].filter(Boolean).join(", ")}</small></span>
        <span class="amount">${sale.price ? html`<b data-kind=${kindOf(sale)}>${sale.type === "refund" ? "-" : ""}${dollars(Math.abs(sale.price))}</b>` : null}<small>${when === "now" ? "just now" : `${when} ago`}</small></span></li>`;
    })}</ul>` : html`<p class="empty">Nothing like that in the last 3 days</p>`}</section>`;
}

const Stat = ({ name, now, before, show = (value) => Math.round(value).toLocaleString() }) => {
  const value = useCount(now, true);
  return html`<div class="stat"><small>${name}</small><strong>${show(value)}</strong><${Change} now=${now} before=${before} /></div>`;
};

export function ProceedsView({ app }) {
  const [period, setPeriod] = useState("month");
  const [only, setOnly] = useState(null);
  const { periods, message, choose, activity } = app.me.proceeds;
  if (!periods) return html`<main class="page"><${PageHead} app=${app} title="Proceeds" />
    <section class="card earned hollow"><${Icon} name="chart" size=${32} /><h2>${choose ? `Which apps belong to ${app.section.name}?` : (message ?? "See what your apps earn")}</h2>
      <p>${choose ? "Pick them once, and this page shows only those" : "Connect Superwall or Stripe once. Homebase only reads your numbers and never changes anything"}</p>
      <${Button} onClick=${() => app.popup(choose ? { section: app.section.id } : { setup: "proceeds", group: app.section?.id })}>${choose ? "Pick apps" : message ? "Try again" : "Connect Superwall or Stripe"}<//></section></main>`;
  const all = periods[period];
  const focus = all.apps.find((item) => item.id === only);
  const see = (item) => (focus ? pickApps(item, [focus.id]) : item);
  const now = see(all);
  // One day has no line of its own, so it shows the week it is in.
  const line = now.days.length > 1 ? now : see(periods.week);
  // Stripe does not say who is new.
  const counts = now.apps.some((item) => !item.id.startsWith("stripe:"));
  const [span, title] = PERIODS[period];
  const top = Math.max(1, ...all.apps.map((item) => item.total));
  return html`<main class="page">
    <${PageHead} app=${app} title=${focus?.name ?? "Proceeds"}>
      ${focus && html`<${Button} icon="back" onClick=${() => setOnly(null)}>All apps<//>`}
      <div class="switch" role="group" aria-label="Period">${Object.entries(PERIODS).map(([id, [name]]) => html`<button type="button" key=${id} aria-pressed=${period === id} onClick=${() => setPeriod(id)}>${name}</button>`)}</div>
      ${app.me.proceeds.superwall && html`<a class="button" href="https://superwall.com/dashboard" target="_blank" rel="noopener"><${Icon} name="arrow" /><span>Superwall</span></a>`}<//>
    ${message && html`<p class="problem">${message}. You are seeing the numbers from ${new Date(all.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}${message.startsWith("Could not reach") ? ", and Homebase keeps trying" : ""}</p>`}
    <div class="grid" key=${only}>
      <section class="card sum" style=${{ "--width": 5 }}>
        <div><small>${title}</small><strong class="big">${html`<${Total} value=${now.total} />`}</strong><small>${dollars(now.before)} in the ${span} before</small></div>
        <${Dial} now=${now.total} before=${now.before} span=${span} />
        <div class="stats">${counts && html`<${Stat} name="New users" now=${now.users} before=${now.usersBefore} />`}<${Stat} name=${counts ? "Conversions" : "Payments"} now=${now.sales} before=${now.salesBefore} />
          ${counts ? html`<${Stat} name="Per new user" now=${now.users ? now.total / now.users : 0} before=${now.usersBefore ? now.before / now.usersBefore : 0} show=${dollars} />`
            : html`<${Stat} name="Per payment" now=${now.sales ? now.total / now.sales : 0} before=${now.salesBefore ? now.before / now.salesBefore : 0} show=${dollars} />`}</div></section>
      <section class="card earned" style=${{ "--width": 7 }}><header><h2>Day by day</h2><span>${dollars(line.total / Math.max(1, line.days.length))} a day on average</span></header>
        ${line.days.length > 1 ? html`<${Line} key=${`${period}${only}`} days=${line.days} from=${line.from} />` : html`<p>No days to show yet</p>`}</section>
      <div class="stack"><section class="card"><header><h2>${count(all.apps.length, "app")}</h2></header>
        ${all.apps.length ? html`<ul class="earners">${all.apps.map((item, at) => html`<li key=${item.id} style=${{ "--i": at }}>
          <button aria-pressed=${only === item.id} onClick=${() => setOnly(only === item.id ? null : item.id)}><i class="app-tile">${[...item.name][0]?.toUpperCase()}</i>
            <span class="title"><strong>${item.name}</strong><small>${item.platforms.length ? item.platforms.map((part) => `${part.name} ${dollars(part.total, 0)}`).join(", ") : item.id.startsWith("stripe:") ? "Stripe" : `${item.users.toLocaleString()} new users`}</small></span>
            <${Spark} days=${item.days.length > 1 ? item.days : periods.week.apps.find((other) => other.id === item.id)?.days ?? []} />
            <${Change} now=${item.total} before=${item.before} /><b>${dollars(item.total)}</b>
            <span class="share"><i style=${{ width: `${(Math.max(0, item.total) / top) * 100}%` }}></i></span></button></li>`)}</ul>`
          : html`<p class="empty">This key does not show any apps</p>`}</section>
        <${Weekdays} month=${see(periods.month)} /></div>
      <${Activity} sales=${activity.filter((sale) => !focus || sale.app === focus.id)} many=${!focus && all.apps.length > 1} />
    </div>
    <small>After refunds and fees. The amounts under Latest are what people paid. Worked out at ${clock(now.at)}</small></main>`;
}
/** Which days of the week earn most, from the last 30 days. Today is left out because it is not over. */
function Weekdays({ month }) {
  const sums = Array.from({ length: 7 }, () => []);
  month.days.slice(0, -1).forEach((value, at) => sums[dayAt(month.from, at).getDay()].push(value));
  if (sums.some((list) => !list.length)) return null;
  const means = sums.map((list) => Math.max(0, list.reduce((all, one) => all + one, 0) / list.length));
  const top = Math.max(1, ...means);
  return html`<section class="card"><header><h2>Best days of the week</h2></header><ul class="weekdays">${means.map((value, day) => {
    const name = new Date(2023, 0, 1 + day);
    return html`<li key=${day} style=${{ "--i": day }} data-best=${value === top} data-tip=${`${dollars(value)}\nAverage ${name.toLocaleDateString([], { weekday: "long" })}`}><span><i style=${{ height: `${Math.max(4, (value / top) * 100)}%` }}></i></span>${name.toLocaleDateString([], { weekday: "short" })}</li>`;
  })}</ul></section>`;
}
const Total = ({ value }) => dollars(useCount(value, true));
