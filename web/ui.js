// Small shared pieces: icons, buttons, popups, messages, and how to talk to the server.
import { h, render } from "/lib/preact";
import { useEffect, useMemo, useRef, useState } from "/lib/hooks";
import htm from "/lib/htm";

export const html = htm.bind(h);
export { render, useEffect, useMemo, useRef, useState };
/** Set only inside the desktop window. A phone or a browser does not have it. */
export const desktop = window.homebase ?? null;

export async function api(path, body, host) {
  const url = host ? `${path}${path.includes("?") ? "&" : "?"}host=${host}` : path;
  const response = await fetch(url, body === undefined
    ? {}
    : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error ?? "Homebase did not answer");
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function upload(file, host) {
  const response = await fetch(`/api/file?name=${encodeURIComponent(file.name)}${host ? `&host=${host}` : ""}`, {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body: file,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data.name;
}

const PATHS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  chat: "M21 12a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 12z",
  columns: "M4 4h16v16H4zM12 4v16",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  folder: "M3 6h6l2 2h10v11H3z",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  sliders: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4",
  check: "M5 12.5 10 17 19 7",
  close: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  pin: "M9 3h6l-1 7 4 4H6l4-4zM12 14v7",
  spark: "M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3",
  prompt: "M3 5h18v14H3zM7 9.5l3 2.5-3 2.5M12.5 15H17",
  drop: "M12 3.5s6.5 7 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 10.5 12 3.5 12 3.5z",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z",
  branch: "M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 7v10M12 9c0 4-7 2-7 8M12 9c0 4 7 2 7 8M5 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  layers: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  repeat: "M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5",
  chart: "M5 20V11M12 20V4M19 20v-6",
  mail: "M3 6h18v13H3zM3.5 7l8.5 6.5L20.5 7",
  video: "M3 7h12v10H3zM15 11l6-4v10l-6-4",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6M17.5 14.5A6 6 0 0 1 21 20",
  note: "M5 6h14M5 11h14M5 16h9",
  place: "M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  phone: "M7 3h10v18H7zM11 18h2",
  arrow: "M7 17 17 7M9 7h8v8",
  toward: "M5 12h14M13 6l6 6-6 6",
  back: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  down: "M5 9l7 7 7-7",
  clip: "M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 17a1.7 1.7 0 0 1-2.4-2.4L15 7.2",
  menu: "M4 7h16M4 12h16M4 17h16",
  monitor: "M3 5h18v11H3zM8 20h8M12 16v4",
  steps: "M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};
/** The Codex logo. Claude's is claude.png, which `.logo` in style.css fills with the color around it. */
const CODEX = "M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z";
export const Icon = ({ name, size = 16 }) => name === "claude" ? html`<svg class="icon logo" width=${size} height=${size} aria-hidden="true"></svg>`
  : name === "codex" ? html`<svg class="icon" width=${size} height=${size} viewBox="2.5 2.5 19 19" fill="currentColor" aria-hidden="true"><path d=${CODEX} /></svg>`
  : html`
  <svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;

export const Button = ({ children, primary, quiet, icon, label, ...rest }) => html`
  <button type="button" class=${`button ${primary ? "primary" : ""} ${quiet ? "quiet" : ""} ${children ? "" : "square"}`}
    aria-label=${label} title=${label} ...${rest}>
    ${icon && html`<${Icon} name=${icon} />`}${children && html`<span>${children}</span>`}
  </button>`;

export const Mark = ({ provider }) =>
  html`<span class="mark">${provider === "claude" ? "Claude" : "Codex"}</span>`;

/** A round badge in the assistant's own color, the same one everywhere. */
export const Disc = ({ provider, icon, size = 32 }) => html`
  <span class="disc" data-provider=${provider} style=${{ width: `${size}px`, height: `${size}px` }}><${Icon} name=${icon ?? provider} size=${Math.round(size * 0.6)} /></span>`;

export const STATES = { working: "Working", needs: "Needs you", failed: "Stopped", done: "Done", idle: "" };
export const State = ({ state }) =>
  state === "idle" ? null : html`<span class=${`state ${state}`}>${STATES[state]}</span>`;

// ---- Short messages at the bottom of the screen

let say = () => {};
export const toast = (text) => say(text);
export function Toasts() {
  const [text, setText] = useState("");
  useEffect(() => {
    let timer;
    say = (next) => {
      setText(next);
      clearTimeout(timer);
      timer = setTimeout(() => setText(""), 5000);
    };
  }, []);
  return html`<div class="toast" role="status" data-open=${!!text}>${text}</div>`;
}
/** Runs a job and shows the reason when it fails. */
export async function attempt(job) {
  try {
    return await job();
  } catch (error) {
    toast(error.message);
    return null;
  }
}
export const copy = (text) =>
  navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Could not copy. Select the text instead"));

// ---- Popups

let openPopups = 0;
export function Popup({ title, onClose, children, wide, bare, side }) {
  const ref = useRef(null);
  const leave = () => {
    if (ref.current.dataset.leaving) return;
    ref.current.dataset.leaving = "yes";
    setTimeout(onClose, 160);
  };
  useEffect(() => {
    const box = ref.current;
    box.showModal();
    // The Claude and Codex pages are drawn over this one, so they step aside for a popup.
    openPopups += 1;
    desktop?.cover(true);
    return () => {
      openPopups -= 1;
      if (!openPopups) desktop?.cover(false);
      box.close();
    };
  }, []);
  return html`
    <dialog ref=${ref} class=${wide ? "wide" : bare ? "bare" : side ? "side" : ""} aria-label=${title}
      onCancel=${(event) => { event.preventDefault(); leave(); }}
      onClick=${(event) => event.target === ref.current && leave()}>
      <div class="popup">
        ${!bare && html`<header><h2>${title}</h2><${Button} quiet icon="close" label="Close" onClick=${leave} /></header>`}
        ${children}
      </div>
    </dialog>`;
}

/** The time, kept up to date. */
export function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  return now;
}

// ---- Words

export function ago(iso, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 43_200) return `${Math.floor(minutes / 1440)}d`;
  return `${Math.floor(minutes / 43_200)}mo`;
}
export const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const sizeOf = (bytes) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

/** Events that touch one day, whole-day ones first. */
export function eventsOn(events, day) {
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return events
    .filter((event) => {
      // A whole-day event is a date, not a moment, so it is compared as local midnight.
      const start = new Date(event.start);
      const end = new Date(event.end);
      return start < to && (end > from || (+start === +end && start >= from));
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}
