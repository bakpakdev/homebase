// Sends your words to a project's own page on Claude or Codex, so the thread lives there and not in Homebase.
import { copy, desktop, toast } from "/ui.js";
import { ENGINES } from "/engines.js";
import { go } from "/app.js";
import { draft } from "/thread.js";

/** The page this project has there, if you linked one. */
export const pageOf = (section, which) => (which === "claude" ? section?.pins[0] : which === "codex" ? section?.codex : "") || "";

/** What still has to be written on the next page that opens. */
let waiting = null;
const SAID = {
  sent: (name) => `Sent to ${name}`,
  placed: (name) => `It is in the message box on ${name}. Press send there when it is right`,
  busy: (name) => `There is already something in the box on ${name}, so your words are copied. Paste them when you are ready`,
  none: (name) => `Could not find the message box on ${name}. Your words are copied, so you can paste them. Are you signed in there?`,
};

/** With `send` it goes off right away. Without, it waits in the box for you to look at. */
export function hand(section, which, text, send = false) {
  const url = pageOf(section, which);
  if (!desktop) {
    window.open(url || ENGINES[which].url, "_blank", "noopener");
    return void copy(text);
  }
  waiting = { which, url: url || ENGINES[which].url, text, send };
  go(...[which, url].filter(Boolean));
  dispatchEvent(new CustomEvent("hand"));
}

/** Called by the page once it is on screen. */
export async function takeHand(id, which) {
  if (waiting?.which !== which) return;
  const { url, text, send } = waiting;
  waiting = null;
  const answer = await desktop.write(id, which, url, text, send);
  if (answer === "busy" || answer === "none") await navigator.clipboard.writeText(text).catch(() => {});
  toast(SAID[answer ?? "none"](ENGINES[which].name));
}

/** Starts something new: on the project's own page inside a project, and as a thread here outside of one. */
export function begin(app, text, which = "claude", folder = "") {
  if (app.section) return hand(app.section, which, text);
  draft(text, folder);
  go("new", ...(folder ? [folder, which] : []));
}
