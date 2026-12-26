// How things move: the opening, words and numbers that arrive, and the dark notes that follow the mouse.
import { html, useEffect, useRef, useState } from "/ui.js";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** True until Home has made its entrance once. Coming back to Home later is quicker. */
let first = true;
/** How long Home waits for the opening to finish, in milliseconds. */
let wait = 0;

/** The mark appears in the middle and flies to its place in the sidebar. Once each time the window opens. */
export function Opening({ skip }) {
  const ref = useRef(null);
  const [on, setOn] = useState(() => {
    const play = !skip && !still() && !sessionStorage.getItem("opened");
    sessionStorage.setItem("opened", "yes");
    if (play) wait = 900;
    return play;
  });
  useEffect(() => {
    if (!on) return;
    const home = document.querySelector(".brand img").getBoundingClientRect();
    const seen = home.left >= 0 ? home : { left: 12, top: 12, width: 40, height: 40 };
    ref.current.style.setProperty("--x", `${seen.left + seen.width / 2 - innerWidth / 2}px`);
    ref.current.style.setProperty("--y", `${seen.top + seen.height / 2 - innerHeight / 2}px`);
    const timer = setTimeout(() => { wait = 0; setOn(false); }, 1500);
    return () => clearTimeout(timer);
  }, []);
  return on && html`<div class="opening" ref=${ref} aria-hidden="true"><img src="/icon.svg" width="88" height="88" alt="" /></div>`;
}

/** Whether Home is arriving right now, and what its page needs for that. */
export function useEntrance() {
  const [state, setState] = useState(() => (still() ? {} : { "data-enter": first ? "first" : "again", style: { "--wait": `${wait}ms` } }));
  useEffect(() => {
    first = false;
    // Left on, the entrance would play again whenever a card is moved.
    const timer = setTimeout(() => setState({}), wait + 2400);
    return () => clearTimeout(timer);
  }, []);
  return state;
}

/** Words that sharpen into view one after another. A word that changes later does the same. */
export const Words = ({ text, from = 0 }) => text.split(" ").map((word, at) => html`<span class="word" key=${`${at}${word}`} style=${{ "--i": from + at }}>${word}</span> `);

/** The top of every page: where you are, the name of the page, and its buttons. */
export const PageHead = ({ app, title, children }) => html`<header class="hello"><div><p>${app.section?.name ?? app.settings.appName}</p><h1 key=${title}><${Words} text=${title} /></h1></div>${children}</header>`;

/** Counts up to a number, and on from there when it changes. */
export function useCount(value, fresh = first) {
  const [shown, setShown] = useState(() => (fresh && !still() ? 0 : value));
  const now = useRef(shown);
  useEffect(() => {
    const from = now.current;
    if (from === value) return;
    if (still()) { now.current = value; return setShown(value); }
    const start = performance.now() + (from === 0 && fresh ? wait + 300 : 0);
    let frame = requestAnimationFrame(function step(at) {
      const part = Math.min(1, Math.max(0, (at - start) / 1000));
      now.current = part === 1 ? value : from + (value - from) * (1 - (1 - part) ** 4);
      setShown(now.current);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

/** The dark note beside whatever the mouse is on: `data-tip` holds its lines, `data-tip-part` a share from 0 to 1. */
export function Tips() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  useEffect(() => {
    let on = null;
    const show = (event) => {
      const target = event.pointerType === "touch" ? null : event.target.closest?.("[data-tip]") ?? null;
      if (target === on) return;
      on = target;
      setTip(target && { box: target.getBoundingClientRect(), lines: target.dataset.tip.split("\n"), part: target.dataset.tipPart, right: target.dataset.tipSide === "right" });
    };
    const hide = () => { on = null; setTip(null); };
    const focus = (event) => event.target.matches(":focus-visible") && show(event);
    const events = [["pointerover", show], ["focusin", focus], ["focusout", hide], ["pointerdown", hide], ["scroll", hide], ["hashchange", hide]];
    for (const [name, job] of events) addEventListener(name, job, true);
    return () => { for (const [name, job] of events) removeEventListener(name, job, true); };
  }, []);
  useEffect(() => {
    const note = ref.current;
    if (!tip) return note.hidePopover();
    note.hidePopover();
    note.showPopover();
    const { box, right } = tip;
    const x = right ? box.right + 10 : box.left + box.width / 2 - note.offsetWidth / 2;
    const above = box.top - note.offsetHeight - 10;
    const y = right ? box.top + box.height / 2 - note.offsetHeight / 2 : above < 8 ? box.bottom + 10 : above;
    note.style.left = `${Math.max(8, Math.min(x, innerWidth - note.offsetWidth - 8))}px`;
    note.style.top = `${Math.max(8, Math.min(y, innerHeight - note.offsetHeight - 8))}px`;
  }, [tip]);
  return html`<div class="tip" popover="manual" ref=${ref} role="tooltip">${tip && html`
    <strong>${tip.lines[0]}</strong>${tip.part && html`<span class="share"><i style=${{ width: `${tip.part * 100}%` }}></i></span>`}
    ${tip.lines.slice(1).map((line) => html`<small key=${line}>${line}</small>`)}`}</div>`;
}
