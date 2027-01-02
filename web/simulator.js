// The iPhone simulator. It runs on a Mac, and its page from there is shown here, on every computer. server/simulator.ts does the work.
import { api, attempt, Button, html, Icon, useEffect, useRef, useState } from "/ui.js";
import { PageHead } from "/motion.js";
import { phoneHost } from "/board.js";

const NEEDS = {
  xcode: ["Xcode is missing", "Install Xcode from the App Store on your Mac. Apple's simulator is part of it"],
  open: ["Xcode is not ready yet", "Open Xcode once on your Mac, agree to its terms and let it finish"],
  phone: ["There is no iPhone in Xcode yet", "On your Mac, open Xcode, go to Settings, Components, and get iOS"],
};
const appKey = (app) => `simulator:${app.section?.id ?? ""}`;

export function SimulatorView({ app }) {
  const host = phoneHost(app.hosts, app.me.id);
  const at = host?.id === app.me.id ? undefined : host?.id;
  const [state, setState] = useState(null);
  const [failed, setFailed] = useState("");
  const [app_, setApp] = useState(() => localStorage.getItem(appKey(app)) ?? "");
  const [tries, setTries] = useState(0);
  const asked = useRef(false);
  const load = () => api("/api/simulator", undefined, at).then((next) => { setState(next); setFailed(""); return next; }, (error) => setFailed(error.message));
  const post = async (path, body = {}) => { const done = await attempt(() => api(path, body, at)); await load(); return done; };
  const start = (id) => { setTries((n) => n + 1); return post("/api/simulator", { id }); };
  const ready = !!host?.simulator && host.online !== false;

  useEffect(() => {
    if (!ready) return;
    let timer, over = false;
    const round = async () => {
      const next = await load();
      // Opening this page is enough to turn it on, once.
      if (next?.can && !next.need && !next.phone && !next.starting && !asked.current) { asked.current = true; start(next.usual); }
      if (next?.phone) asked.current = true;
      if (!over) timer = setTimeout(round, 2500);
    };
    round();
    return () => { over = true; clearTimeout(timer); };
  }, [at, ready]);

  const tell = (title, text, extra) => html`<main class="page narrow"><${PageHead} app=${app} title="Simulator" /><section class="card lone"><h2>${title}</h2><p class="muted">${text}</p>${extra}</section></main>`;
  if (!host) return tell("This needs a Mac", "Apple's iPhone simulator only runs on a Mac. Link yours in Customize, and it shows here too");
  if (host.online === false) return tell(`${host.name} is not answering`, "The simulator runs there. Wake it up and open Homebase on it");
  if (!host.simulator) return tell(`${host.name} has an older Homebase`, "Update Homebase on it to use the simulator");
  if (!state) return tell("Looking for your iPhones", failed || "One moment");
  if (state.need) return tell(...NEEDS[state.need]);

  const mine = state.apps.filter((one) => !app.section || app.section.projects.includes(one.key));
  const list = [...mine, ...state.apps.filter((one) => !mine.includes(one))];
  const chosen = list.find((one) => one.id === app_) ?? list[0];
  const phone = state.phones.find((one) => one.id === state.phone);
  const { job } = state;
  const busy = job && ["building", "opening"].includes(job.step);
  const twins = (name) => list.filter((one) => one.name === name).length > 1;
  return html`<main class="web sim">
    <header>
      <select aria-label="iPhone" value=${state.phone ?? state.usual} disabled=${state.starting || busy} onChange=${(event) => start(event.target.value)}>
        ${state.phones.map((one) => html`<option key=${one.id} value=${one.id}>${one.name}, iOS ${one.os}</option>`)}</select>
      ${chosen ? html`<select aria-label="App" value=${chosen.id} disabled=${busy} onChange=${(event) => { setApp(event.target.value); localStorage.setItem(appKey(app), event.target.value); }}>
          ${list.map((one) => html`<option key=${one.id} value=${one.id}>${one.name}${twins(one.name) ? ` (${one.folder})` : ""}</option>`)}</select>
        ${busy ? html`<${Button} onClick=${() => post("/api/simulator/stop", { build: true })}>Stop<//>` : html`<${Button} primary disabled=${!phone} onClick=${() => post("/api/simulator/app", { id: chosen.id })}>Open app<//>`}`
        : html`<small>No Xcode project found on ${host.name}</small>`}
      <small role="status">${job?.step === "building" ? `Building ${job.name}. The first time takes a few minutes` : job?.step === "opening" ? `Opening ${job.name}` : at ? `On ${host.name}` : ""}</small>
      ${phone && html`<${Button} quiet onClick=${() => post("/api/simulator/stop")}>Turn off<//>`}
    </header>
    ${job?.step === "failed" && job.error !== "Stopped" && html`<div class="sim-error" role="alert"><strong>${job.name} could not be built</strong><pre>${job.error}</pre></div>`}
    ${phone ? html`<iframe key=${`${phone.id}${tries}`} title=${`${phone.name} simulator`} src=${`http://${location.hostname}:${Number(location.port || 80) + 1}/`} allow="clipboard-read; clipboard-write; fullscreen"></iframe>`
      : html`<div class="sim-off"><${Icon} name="phone" size=${40} /><p>${state.starting ? "Starting the iPhone. This can take a minute" : state.problem || "The iPhone is off"}</p>
          ${!state.starting && html`<${Button} primary onClick=${() => start(state.usual)}>Turn on<//>`}</div>`}
    ${phone && parseInt(phone.os, 10) >= 27 && html`<p class="sim-note">To type on iOS ${phone.os}, click the keys on the iPhone's own keyboard. iPhones with iOS 26 also take your computer's keyboard</p>`}
  </main>`;
}
