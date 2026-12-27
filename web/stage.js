// The room where a thread and its helpers work. A light hops along the line whenever one sends something to another.
import { html, useEffect, useRef, useState } from "/ui.js";
import { jobOf } from "/board.js";
import { Figure } from "/figures.js";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const LIGHT = { claude: "255, 157, 112", codex: "110, 196, 255" };
const WIDE = 160;
const TALL = 196;
const TOP = 172;
/** The height of a figure's middle inside its place. */
const MIDDLE = 44;

/** Where everyone stands: the thread on top, its helpers in rows below. */
export function places(count, width) {
  const across = Math.max(1, Math.min(count, Math.floor(width / WIDE)));
  const rows = Math.ceil(count / across);
  return {
    height: TOP + rows * TALL + 16,
    main: { x: width / 2, y: 16 },
    helpers: Array.from({ length: count }, (_, at) => {
      const row = Math.floor(at / across);
      const here = row === rows - 1 ? count - row * across : across;
      return { x: (width * ((at % across) + 0.5)) / here, y: TOP + row * TALL + (here > 2 && at % across % 2 ? 0 : 12) };
    }),
  };
}

/** A point on the bent line between two figures. */
function along(from, to, part) {
  const bend = { x: (from.x + to.x) / 2 + (to.x - from.x) * 0.12, y: (from.y + to.y) / 2 + 22 };
  const rest = 1 - part;
  return {
    x: rest * rest * from.x + 2 * rest * part * bend.x + part * part * to.x,
    y: rest * rest * from.y + 2 * rest * part * bend.y + part * part * to.y,
  };
}

export function Stage({ main, items, onOpen, onMain, label }) {
  const box = useRef(null);
  const paper = useRef(null);
  const [width, setWidth] = useState(0);
  const [moved, setMoved] = useState({});
  const spots = places(items.length, width);
  const at = (id, spot) => ({ x: spot.x + (moved[id]?.x ?? 0), y: spot.y + (moved[id]?.y ?? 0) });
  const where = new Map([["main", at("main", spots.main)], ...items.map((item, index) => [item.id, at(item.id, spots.helpers[index])])]);
  /** What the drawing needs. It runs on its own clock, so it looks here instead of being told. */
  const scene = useRef({ lights: [], sparks: [] }).current;
  Object.assign(scene, { where, items, width, height: spots.height });

  const hop = (id) => {
    if (!still()) box.current?.querySelector(`[data-id="${CSS.escape(id)}"] .figure`)?.animate(
      [{ transform: "none" }, { transform: "translateY(-14px) scale(0.98, 1.05)" }, { transform: "translateY(0) scale(1.08, 0.9)" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(0.3, 0, 0.3, 1)" });
  };
  const send = (from, to, provider, { small = false, delay = 0 } = {}) => {
    if (!still()) scene.lights.push({ from, to, small, color: LIGHT[provider] ?? LIGHT.claude, start: performance.now() + delay, time: small ? 1100 : 1500 });
  };

  // A new helper gets its job, a working one reports each step, and a finished one brings its answer.
  const known = useRef(new Map());
  useEffect(() => {
    let turn = 0;
    for (const item of items) {
      const old = known.current.get(item.id);
      if (!old) { if (item.state === "working") send("main", item.id, item.provider, { delay: turn++ * 260 + 200 }); }
      else if (old.state === "working" && item.state !== "working") send(item.id, "main", item.provider);
      else if (old.lastAt !== item.lastAt) send(item.id, "main", item.provider, { small: true });
    }
    known.current = new Map(items.map((item) => [item.id, item]));
  }, [items]);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    let frame = 0;
    const middle = (id) => { const spot = scene.where.get(id); return spot && { x: spot.x, y: spot.y + MIDDLE }; };
    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      const canvas = paper.current;
      const { width, height } = scene;
      if (!canvas || !width) return;
      const sharp = devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) { canvas.width = Math.round(width * sharp); canvas.height = Math.round(height * sharp); }
      const pen = canvas.getContext("2d");
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      pen.clearRect(0, 0, width, height);
      const dot = (x, y, size, color, strength) => { pen.fillStyle = `rgba(${color}, ${strength})`; pen.beginPath(); pen.arc(x, y, size, 0, 7); pen.fill(); };
      const glow = (x, y, size, color, strength) => {
        const light = pen.createRadialGradient(x, y, 0, x, y, size);
        light.addColorStop(0, `rgba(${color}, ${strength})`);
        light.addColorStop(1, `rgba(${color}, 0)`);
        pen.fillStyle = light;
        pen.fillRect(x - size, y - size, size * 2, size * 2);
      };
      const top = middle("main");
      for (const item of scene.items) {
        const end = middle(item.id);
        const busy = item.state === "working";
        const color = LIGHT[item.provider] ?? LIGHT.claude;
        for (let step = 2; step < 30; step++) {
          const spot = along(top, end, step / 31);
          // While a helper works its line shimmers, so you can see who is connected.
          const shine = busy && !still() ? 0.28 + 0.22 * Math.sin(now / 260 - step * 0.7) : busy ? 0.4 : 0.14;
          dot(spot.x, spot.y, 1.8, color, shine);
        }
      }
      scene.lights = scene.lights.filter((light) => {
        const from = middle(light.from);
        const to = middle(light.to);
        const part = (now - light.start) / light.time;
        if (part < 0) return true;
        if (!from || !to) return false;
        if (part >= 1) {
          hop(light.to);
          for (let one = 0; one < (light.small ? 5 : 12); one++) { const way = Math.random() * 6.3; scene.sparks.push({ x: to.x, y: to.y, vx: Math.cos(way) * (40 + Math.random() * 70), vy: Math.sin(way) * 70 - 50, start: now, color: light.color }); }
          return false;
        }
        const size = light.small ? 4 : 7;
        const hops = light.small ? 3 : 4;
        for (let back = 9; back >= 0; back--) {
          const then = Math.max(0, part - back * 0.014);
          const spot = along(from, to, then);
          const y = spot.y - Math.abs(Math.sin(then * Math.PI * hops)) * (light.small ? 16 : 34);
          if (back) dot(spot.x, y, size * (1 - back / 11), light.color, 0.34 * (1 - back / 10));
          else { glow(spot.x, y, size * 5, light.color, 0.6); dot(spot.x, y, size, light.color, 1); dot(spot.x, y, size * 0.5, "255, 255, 255", 0.95); }
        }
        return true;
      });
      scene.sparks = scene.sparks.filter((spark) => {
        const age = (now - spark.start) / 1000;
        if (age > 0.6) return false;
        dot(spark.x + spark.vx * age, spark.y + spark.vy * age + 190 * age * age, 2.4, spark.color, 1 - age / 0.6);
        return true;
      });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  /** Pick someone up and put them somewhere else. A press without moving opens them. */
  const grab = (id, spot, open) => ({
    onPointerDown: (event) => {
      if (event.button || event.pointerType === "touch") return;
      const target = event.currentTarget;
      const start = { x: event.clientX, y: event.clientY, old: moved[id] ?? { x: 0, y: 0 } };
      let far = false;
      const move = (next) => {
        const dx = next.clientX - start.x;
        const dy = next.clientY - start.y;
        if (!far && Math.hypot(dx, dy) < 5) return;
        far = true;
        target.dataset.held = "yes";
        const keep = (value, low, high) => Math.max(low, Math.min(Math.max(low, high), value));
        setMoved((old) => ({ ...old, [id]: {
          x: keep(spot.x + start.old.x + dx, WIDE / 2, scene.width - WIDE / 2) - spot.x,
          y: keep(spot.y + start.old.y + dy, 8, scene.height - TALL + 20) - spot.y,
        } }));
      };
      const drop = () => {
        for (const [name, job] of [["pointermove", move], ["pointerup", drop], ["pointercancel", drop]]) removeEventListener(name, job);
        delete target.dataset.held;
        if (far) { target.dataset.moved = "yes"; setTimeout(() => delete target.dataset.moved); hop(id); }
      };
      for (const [name, job] of [["pointermove", move], ["pointerup", drop], ["pointercancel", drop]]) addEventListener(name, job);
    },
    onClick: (event) => { if (!event.currentTarget.dataset.moved) open(); },
  });
  const Person = ({ id, spot, figure, name, text, state, open }) => html`<button type="button" class="person" key=${id} data-id=${id} data-state=${state}
    style=${{ left: `${where.get(id).x}px`, top: `${where.get(id).y}px` }} ...${grab(id, spot, open)}>
    ${figure}<strong>${name}</strong><span class="task">${text}</span><small class="does">${SAY[state]}</small></button>`;
  const busy = items.some((item) => item.state === "working");
  return html`<div class="room" ref=${box} style=${{ height: `${spots.height}px` }} role="group" aria-label=${label}>
    <canvas ref=${paper} aria-hidden="true"></canvas>
    ${width > 0 && html`
      ${Person({ id: "main", spot: spots.main, name: main.name, text: main.text, state: busy ? "waiting" : "done", open: () => (onMain ? onMain() : hop("main")),
        figure: html`<${Figure} provider=${main.provider} job="boss" state="working" size=${96} />` })}
      ${items.map((item, index) => Person({ id: item.id, spot: spots.helpers[index], name: item.name, text: item.task, state: item.state,
        open: () => { if (onOpen) onOpen(item); else send("main", item.id, item.provider); },
        figure: html`<${Figure} provider=${item.provider} job=${jobOf(item)} state=${item.state} />` }))}`}
  </div>`;
}
export const SAY = { working: "Working", waiting: "Waiting for answers", done: "Done", failed: "Stopped early" };
