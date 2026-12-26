// The setup popup: what is left to connect, checked live, one step at a time.
import { api, attempt, Button, copy, desktop, html, Icon, Popup, toast, useState } from "/ui.js";

const INSTALL = {
  claude: { win32: "irm https://claude.ai/install.ps1 | iex", darwin: "curl -fsSL https://claude.ai/install.sh | bash" },
  codex: {
    win32: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
    darwin: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
  },
};
const names = (list) => list.map((item) => item.name).join(" and ");

function agent(app, id, name) {
  const online = app.hosts.filter((host) => host.online && host.tools);
  const without = online.filter((host) => !host.tools[id].ready);
  return {
    id, title: `Get ${name} ready`, done: online.length > 0 && !without.length,
    why: `This lets threads run right here, with the same account and threads as the ${name} app`,
    status: without.length ? `Not signed in on ${names(without)}` : `Ready as ${online[0]?.tools[id].account ?? "your account"}`,
    todo: [`On ${names(without)}, open ${without.some((host) => host.platform === "win32") ? "PowerShell from the Start menu" : "Terminal"}`,
      "Paste the command below and press Enter", `Open a new window, type ${id}, and sign in with your usual account`, "Come back here. This checks again every minute"],
    commands: [...new Set(without.map((host) => host.platform))].map((os) => ({ label: os === "win32" ? "Windows" : "Mac", text: INSTALL[id][os] ?? INSTALL[id].darwin })),
  };
}

export function setupSteps(app) {
  const { settings, me, hosts } = app;
  return [
    agent(app, "claude", "Claude"),
    agent(app, "codex", "Codex"),
    {
      id: "calendar", title: "Add your Google Calendar", done: me.calendar.status === "ok", why: "Your events show on Home. Homebase can read them but never change them",
      status: me.calendar.message ?? (me.calendar.status === "ok" ? "Your calendar is connected" : "No calendar yet"),
      todo: ["Open Google Calendar settings with the button below", "On the left, choose your calendar, then Integrate calendar", "Copy the Secret address in iCal format and paste it here. Treat it like a password"],
      link: { label: "Open Google Calendar settings", url: "https://calendar.google.com/calendar/r/settings" },
      fields: [{ name: "calendarUrl", label: "Secret address in iCal format", type: "password" }],
      save: async (values) => {
        const { calendar } = await api("/api/settings", values);
        if (calendar.status === "error") throw new Error(calendar.message);
      },
    },
    {
      id: "superwall", title: "Add your Superwall proceeds", done: me.proceeds.status === "ok", why: "Home then shows what your apps earn. Homebase only reads your numbers. The sign-in is kept on this computer",
      status: me.proceeds.signIn ? "Waiting for you to approve in the browser" : (me.proceeds.message ?? (me.proceeds.status === "ok" ? "Superwall is connected" : "Not connected yet")),
      todo: me.proceeds.signIn ? ["Superwall is open in your browser. Sign in there if it asks", `Check that it shows the code ${me.proceeds.signIn.code}, then approve`, "Come back here. Your numbers show up by themselves"]
        : ["Press the button below. Superwall opens in your browser", "Sign in the way you always do, and approve"],
      link: me.proceeds.signIn && { label: "Open the page again", url: me.proceeds.signIn.url },
      action: !me.proceeds.signIn && { label: "Sign in with Superwall", run: () => api("/api/superwall", { signedIn: true }) },
      other: {
        title: "Use a key instead", text: "A key you make in Superwall under Settings, API Keys can be limited to Read for Projects and Applications. It also reaches your linked computers",
        fields: [{ name: "superwallKey", label: "API key", type: "password" }],
        save: async (values) => {
          const { proceeds } = await api("/api/settings", values);
          if (proceeds.status === "error") throw new Error(proceeds.message);
        },
      },
    },
    {
      id: "projects", title: "Add your Claude projects", done: settings.pins.length > 0, why: "Each one gets its own button that opens the real project, with its threads and memory",
      status: settings.pins.length ? `Added: ${settings.pins.map((pin) => pin.name).join(", ")}` : "None added yet",
      todo: ["Open the project on claude.ai", "Copy its address from the top of your browser", "Paste it here with a name. Add more later in Customize"],
      link: { label: "Open your Claude projects", url: "https://claude.ai/code/projects/browse" },
      fields: [{ name: "name", label: "Name" }, { name: "url", label: "Address", placeholder: "https://claude.ai/" }],
      save: async ({ name, url }) => {
        const { settings: next } = await api("/api/settings", { pins: [...settings.pins, { name, url: url.trim() }] });
        if (next.pins.length === settings.pins.length) throw new Error("Use the full address, starting with https://claude.ai");
      },
    },
    {
      id: "devices", title: "Let your other devices in", done: me.devices && !!me.address, why: "Your MacBook and phone reach this computer over Tailscale. Nobody else can, and they still need your password",
      status: me.devices ? `Open at ${me.address}:${me.port}` : me.address ? "Turned off" : "Tailscale is not on",
      todo: ["Open Tailscale here and make sure it says Connected", "Press Turn on", "On your phone, open the address shown below and sign in"],
      action: { label: "Turn on", run: () => api("/api/computer", { devices: true }) },
    },
    {
      id: "computer", title: "Add your other computer", done: hosts.length > 1, why: "Threads and memory then copy across by themselves when both use the same Claude or Codex account",
      status: hosts.length > 1 ? `Linked: ${names(hosts.slice(1))}` : "Only this computer so far",
      todo: ["On the other computer, download this app from GitHub and double-click Start Homebase", "Choose I already have an account on my other computer", "Enter the address below, with the same username and password"],
      commands: me.devices && me.address ? [{ label: "Address of this computer", text: me.address }] : [],
      link: { label: "Open the GitHub page", url: "https://github.com/bakpakdev/homebase" },
    },
  ];
}

export function Setup({ app, start, onClose }) {
  const steps = setupSteps(app);
  const [id, setId] = useState(start ?? (steps.find((step) => !step.done) ?? steps[0]).id);
  const [busy, setBusy] = useState(false);
  const at = steps.findIndex((step) => step.id === id);
  const step = steps[at];
  const work = async (job) => {
    setBusy(true);
    if ((await attempt(async () => { await job(); return true; }))) await app.load();
    setBusy(false);
  };
  const fill = ({ fields, save }) => html`<form key=${step.id} class="fields" onSubmit=${(event) => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.target)); work(() => save(values)); }}>
    ${fields.map((field) => html`<label key=${field.name}>${field.label}<input name=${field.name} type=${field.type ?? "text"} placeholder=${field.placeholder ?? ""} required autocomplete="off" /></label>`)}
    <button class="button primary" disabled=${busy}><span>${busy ? "Checking" : "Save"}</span></button></form>`;
  return html`<${Popup} title="Set up Homebase" onClose=${onClose}>
    <ol class="steps">${steps.map((item) => html`<li key=${item.id}><button type="button" aria-label=${item.title} aria-current=${item.id === id ? "step" : null} data-done=${item.done} onClick=${() => setId(item.id)}></button></li>`)}</ol>
    <small>Step ${at + 1} of ${steps.length}</small>
    <h3>${step.title}</h3><p class="muted">${step.why}</p>
    ${!step.done && html`<ol class="todo">${step.todo.map((text) => html`<li key=${text}>${text}</li>`)}</ol>
      ${step.commands?.map((command) => html`<div class="command" key=${command.text}><small>${command.label}</small><code>${command.text}</code><${Button} onClick=${() => copy(command.text)}>Copy<//></div>`)}
      ${step.link && html`<a class="button" href=${step.link.url} target="_blank" rel="noopener"><span>${step.link.label}</span><${Icon} name="arrow" /></a>`}
      ${step.action && html`<div><${Button} primary disabled=${busy} onClick=${() => work(step.action.run)}>${busy ? "One moment" : step.action.label}<//></div>`}
      ${step.fields && fill(step)}
      ${step.other && html`<details key=${step.id}><summary>${step.other.title}</summary><p class="muted">${step.other.text}</p>${fill(step.other)}</details>`}`}
    <p class="status" data-done=${step.done}><${Icon} name=${step.done ? "check" : "steps"} />${step.status}</p>
    <footer>${at > 0 && html`<${Button} onClick=${() => setId(steps[at - 1].id)}>Back<//>`}
      <${Button} primary=${step.done} onClick=${() => (at === steps.length - 1 ? onClose() : setId(steps[at + 1].id))}>${at === steps.length - 1 ? "Finish" : step.done ? "Next" : "Skip for now"}<//></footer>
  <//>`;
}
