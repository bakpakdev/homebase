// Everything about how the app looks and what it is connected to.
import { api, attempt, Button, desktop, html, Popup, toast, useEffect, useState } from "/ui.js";
import { go } from "/app.js";
import { COLORS } from "/board.js";

export function Customize({ app, at, onClose, onSignOut }) {
  const { settings, me, save } = app;
  const [name, setName] = useState(settings.appName);
  const [pin, setPin] = useState({ name: "", url: "" });
  const [login, setLogin] = useState(null);
  useEffect(() => { desktop?.startsAtLogin().then(setLogin); }, []);
  useEffect(() => { if (at) document.getElementById(at)?.scrollIntoView(); }, []);
  const computer = (change) => attempt(() => api("/api/computer", change).then(app.load));
  const toggle = (label, note, value, onChange) => html`<label class="toggle"><span>${label}${note && html`<small>${note}</small>`}</span>
    <input type="checkbox" role="switch" checked=${value} onChange=${(event) => onChange(event.target.checked)} /></label>`;
  return html`<${Popup} title="Customize" wide onClose=${onClose}>
    <section class="group"><h3>Look</h3>
      <label class="line-field">Name<input value=${name} maxlength="40" onInput=${(event) => setName(event.target.value)} onBlur=${() => name !== settings.appName && save({ appName: name })} /></label>
      <div class="line-field"><span>Theme</span><div class="switch" role="group" aria-label="Theme">${["system", "light", "dark"].map((id) => html`<button type="button" key=${id} aria-pressed=${settings.theme === id} onClick=${() => save({ theme: id })}>${id === "system" ? "Same as computer" : id === "light" ? "Light" : "Dark"}</button>`)}</div></div>
      <div class="line-field"><span>Color</span><div class="colors">${COLORS.map((color) => html`<button type="button" key=${color} aria-label=${color} aria-pressed=${settings.accent === color} style=${{ background: color }} onClick=${() => save({ accent: color })}></button>`)}
        <input type="color" aria-label="Your own color" value=${settings.accent} onChange=${(event) => save({ accent: event.target.value })} /></div></div>
      <label class="line-field">Font<select value=${settings.font} onChange=${(event) => save({ font: event.target.value })}>${["Geist", "Figtree", "Source Serif 4", "System"].map((font) => html`<option key=${font}>${font}</option>`)}</select></label>
      <label class="line-field">Text size<input type="range" min="12" max="20" value=${settings.size} onChange=${(event) => save({ size: Number(event.target.value) })} /></label>
      ${toggle("Compact rows", "", settings.compact, (compact) => save({ compact }))}
      <div class="line-field"><span>Widgets on Home</span><${Button} onClick=${() => { onClose(); go("home"); toast("Press Edit widgets at the top of Home"); }}>Go to Home<//></div>
    </section>
    <section class="group"><h3>Claude projects</h3>
      <ul class="rows">${settings.pins.map((item) => html`<li class="row" key=${item.url}><span class="title">${item.name}</span><${Button} quiet icon="close" label=${`Remove ${item.name}`} onClick=${() => save({ pins: settings.pins.filter((other) => other !== item) })} /></li>`)}</ul>
      <form class="inline" onSubmit=${async (event) => { event.preventDefault(); if (!pin.url.startsWith("https://claude.ai/")) return toast("Use the full address, starting with https://claude.ai"); await save({ pins: [...settings.pins, pin] }); setPin({ name: "", url: "" }); }}>
        <input required aria-label="Project name" placeholder="Name" value=${pin.name} onInput=${(event) => setPin({ ...pin, name: event.target.value })} />
        <input required aria-label="Project address" placeholder="https://claude.ai/" value=${pin.url} onInput=${(event) => setPin({ ...pin, url: event.target.value })} /><button class="button"><span>Add</span></button></form>
    </section>
    <section class="group" id="account"><h3>Computers and account</h3>
      ${toggle("Let my other devices in", me.devices && me.address ? `Over Tailscale, at ${me.address}:${me.port}` : "Over Tailscale, with your password", me.devices, (devices) => computer({ devices }))}
      ${toggle("Copy threads and memory between my computers", "Only when both use the same Claude or Codex account. Nothing is ever deleted", me.sync, (sync) => computer({ sync }))}
      ${desktop && login !== null && toggle("Open when I sign in to this computer", "", login, async (on) => setLogin(await desktop.setStartsAtLogin(on)))}
      ${app.hosts.slice(1).map((host) => html`<div class="line-field" key=${host.id}><span>${host.name}</span><${Button} onClick=${() => confirm(`Stop sharing with ${host.name}? Threads already copied stay on both`) && attempt(() => api("/api/unlink", { id: host.id }).then(app.load))}>Unlink<//></div>`)}
      <div class="line-field"><span>Calendar</span>${settings.calendarUrl ? html`<${Button} onClick=${() => save({ calendarUrl: "" })}>Disconnect<//>` : html`<${Button} onClick=${() => app.popup({ setup: "calendar" })}>Connect<//>`}</div>
      <div class="line-field"><span>Superwall</span>${me.proceeds.superwall ? html`<${Button} onClick=${() => attempt(() => api("/api/superwall", { signedIn: false }).then(app.load))}>Disconnect<//>` : html`<${Button} onClick=${() => app.popup({ setup: "proceeds" })}>Connect<//>`}</div>
      ${settings.stripe.map((item) => html`<div class="line-field" key=${item.id}><span>${item.name} on Stripe</span><${Button} onClick=${() => attempt(() => api("/api/stripe", { remove: item.id }).then(app.load))}>Disconnect<//></div>`)}
      <div class="line-field"><span>Stripe</span><${Button} onClick=${() => app.popup({ setup: "proceeds", group: settings.groups[0]?.id })}>${settings.stripe.length ? "Add another" : "Connect"}<//></div>
      <div class="line-field"><span>Signed in as ${app.state.username}</span><${Button} onClick=${() => attempt(() => api("/api/signout", {})).then(onSignOut)}>Sign out<//></div>
      ${app.allProjects.some((project) => project.hidden) && html`<div class="line-field"><span>Hidden folders</span><${Button} onClick=${() => save({ projects: Object.fromEntries(Object.entries(settings.projects).map(([key, value]) => [key, { ...value, hidden: false }])) })}>Show all again<//></div>`}
    </section>
    <section class="group"><h3>Make it yours</h3>
      <p class="muted">Want something these settings cannot do? Tell Claude, and it changes the app's own code</p>
      <div class="actions left"><${Button} primary onClick=${() => { onClose(); go("new", "app", "claude"); }}>Change this app<//>
        ${desktop && html`<${Button} onClick=${() => desktop.openFolder()}>Open its folder<//><${Button} onClick=${() => desktop.restart()}>Restart<//>`}</div>
    </section>
  <//>`;
}
