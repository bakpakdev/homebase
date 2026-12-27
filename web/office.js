// The office where your helpers live. They wander around on a break, walk to a computer when there is work,
// and a light hops between two of them whenever one sends something to the other.
import { html, useEffect, useRef, useState } from "/ui.js";
import { jobOf } from "/board.js";
import { Figure } from "/figures.js";

export const SAY = { working: "Working", waiting: "Waiting for answers", ready: "Ready", done: "Done", failed: "Stopped early" };
const still = matchMedia("(prefers-reduced-motion: reduce)");
const LIGHT = { claude: "255, 157, 112", codex: "110, 196, 255" };

// ---- Where things stand. Everything is drawn in squares of 4 pixels, the same size as those of the figures.

const SQUARE = 4;
const FIGURE = { width: 80, height: 72 };
const WALL = 72;
const ROW = 212;
/** From the top of a desk to the top of the one who works at it. */
const SEAT = 54;
const LOUNGE = 208;

export function plan(bosses, workers, width) {
  const across = Math.max(1, Math.min(6, Math.floor(width / 160)));
  const grid = (count, top) => Array.from({ length: count }, (_, at) => {
    const row = Math.floor(at / across);
    const here = Math.min(across, count - row * across);
    const cell = width / here;
    return { x: cell * ((at % across) + 0.5), y: top + row * ROW, aisle: Math.max(52, cell * (at % across) + 6) };
  });
  const top = WALL + 12;
  const bossRows = Math.ceil(bosses / across);
  // There is always a full row of desks, so the office does not look empty when few are working.
  const rows = Math.max(1, Math.ceil(workers / across));
  const lounge = top + (bossRows + rows) * ROW;
  return { width, height: lounge + LOUNGE, lounge, bosses: grid(bosses, top), desks: grid(rows * across, top + bossRows * ROW) };
}

const box = (pen, x, y, width, height, color) => { pen.fillStyle = color; pen.fillRect(Math.round(x), Math.round(y), width * SQUARE, height * SQUARE); };

function drawDesk(pen, { x, y }) {
  const part = (left, top, width, height, color) => box(pen, x + left * SQUARE, y + top * SQUARE, width, height, color);
  part(-15, 20, 2, 5, "#5d4029"); part(13, 20, 2, 5, "#5d4029");
  part(-16, 13, 32, 3, "#b98556"); part(-16, 16, 32, 4, "#8f623d");
  part(-2, 11, 4, 2, "#565d6b"); part(-8, 0, 16, 11, "#0b0c0f"); part(-7, 1, 14, 9, "#20262f");
  part(10, 10, 3, 3, "#e8e4da"); part(13, 11, 1, 1, "#e8e4da");
  part(-14, 11, 4, 2, "#d9574a"); part(-14, 10, 3, 1, "#f2c14e");
}

/** Lines of text run over the screen of whoever is working there. */
function drawScreen(pen, { x, y }, color, now) {
  box(pen, x - 7 * SQUARE, y + SQUARE, 14, 9, "#0d2430");
  const start = Math.floor(now / 260 + x);
  for (let line = 0; line < 4; line++) {
    const seed = Math.abs(Math.sin((start + line) * 12.9898) * 43758.5453) % 1;
    pen.globalAlpha = line === 3 ? 1 : 0.6;
    box(pen, x - 6 * SQUARE + (seed > 0.6 ? 2 * SQUARE : 0), y + (2 + line * 2) * SQUARE, 3 + Math.floor(seed * 7), 1, `rgb(${color})`);
  }
  pen.globalAlpha = 1;
}

function drawRoom(pen, { width, height, lounge, bosses, desks }) {
  const hour = new Date().getHours();
  const day = hour >= 7 && hour < 18;
  pen.fillStyle = "#23272f"; pen.fillRect(0, 0, width, height);
  pen.fillStyle = "#272c35";
  for (let y = WALL, row = 0; y < height; y += 32, row++) for (let x = row % 2 ? 32 : 0; x < width; x += 64) pen.fillRect(x, y, 32, 32);
  pen.fillStyle = "#414a5a"; pen.fillRect(0, 0, width, WALL - 8);
  pen.fillStyle = "#2f3643"; pen.fillRect(0, WALL - 8, width, 8);
  const panes = Math.max(2, Math.round(width / 190));
  for (let at = 0; at < panes; at++) {
    const x = Math.round((width * (at + 0.5)) / panes) - 40;
    if (at === Math.floor(panes / 2) && panes > 2) {
      // The board on the wall.
      box(pen, x - 8, 8, 24, 12, "#8f98a8"); box(pen, x - 4, 12, 22, 10, "#f1f3f6");
      box(pen, x + 4, 20, 9, 1, "#4f9d69"); box(pen, x + 4, 28, 13, 1, "#8b93a0"); box(pen, x + 4, 36, 7, 1, "#d97757"); box(pen, x + 60, 32, 3, 4, "#4a8fc2");
      continue;
    }
    box(pen, x, 8, 20, 12, "#2f3643"); box(pen, x + 4, 12, 18, 10, day ? "#8fc6ea" : "#121a33");
    if (day) { box(pen, x + 12, 24, 5, 1, "#ffffff"); box(pen, x + 16, 20, 3, 1, "#ffffff"); box(pen, x + 48, 32, 6, 1, "#ffffff"); }
    else { box(pen, x + 16, 20, 1, 1, "#f7f1d0"); box(pen, x + 28, 36, 1, 1, "#aab4d6"); box(pen, x + 52, 20, 3, 3, "#f7f1d0"); }
    box(pen, x + 36, 12, 1, 10, "#2f3643");
  }
  for (const desk of [...bosses, ...desks]) drawDesk(pen, desk);

  // The place to hang out.
  const y = lounge + 4;
  pen.fillStyle = "#2f3f3f"; pen.fillRect(16, y + 44, width - 32, LOUNGE - 60);
  pen.fillStyle = "#354949"; pen.fillRect(24, y + 52, width - 48, LOUNGE - 76);
  const sofa = sofaAt({ width, lounge });
  const seat = (left, top, w, h, color) => box(pen, sofa.x + left * SQUARE, y + top * SQUARE, w, h, color);
  seat(-18, 2, 36, 8, "#7a63b8"); seat(-20, 6, 4, 11, "#6a55a4"); seat(16, 6, 4, 11, "#6a55a4"); seat(-16, 10, 32, 5, "#9079cf"); seat(-1, 10, 1, 5, "#6a55a4"); seat(-16, 15, 32, 2, "#5a478c");
  const right = width - 40;
  box(pen, right - 16, y + 32, 8, 8, "#c98a5b"); box(pen, right - 12, y + 60, 6, 2, "#a56f47");
  box(pen, right - 20, y + 8, 10, 6, "#4f9d69"); box(pen, right - 8, y - 8, 4, 6, "#66b881"); box(pen, right - 28, y + 16, 3, 3, "#66b881"); box(pen, right + 16, y + 12, 4, 3, "#3f8257");
  // Coffee.
  const coffee = coffeeAt({ width, lounge });
  const cup = (left, top, w, h, color) => box(pen, coffee.x + left * SQUARE, y + top * SQUARE, w, h, color);
  cup(-9, 10, 18, 7, "#8f623d"); cup(-10, 9, 20, 2, "#b98556"); cup(-6, -1, 9, 10, "#565d6b"); cup(-5, 0, 7, 3, "#8b93a0"); cup(-4, 4, 5, 5, "#15171c"); cup(-3, 6, 3, 3, "#e8e4da"); cup(-5, 1, 1, 1, "#d9574a"); cup(5, 7, 2, 2, "#e8e4da");
  if (width > 900) {
    // A game to play.
    const x = width * 0.62;
    const game = (left, top, w, h, color) => box(pen, x + left * SQUARE, y + top * SQUARE, w, h, color);
    game(-6, -4, 12, 21, "#3b6fb0"); game(-6, -4, 12, 3, "#f2c14e"); game(-4, 0, 8, 6, "#0b0c0f"); game(-3, 2, 2, 1, "#4f9d69"); game(1, 3, 1, 1, "#d9574a"); game(-6, 7, 12, 3, "#2f5a91"); game(-3, 7, 1, 2, "#d9574a"); game(2, 8, 2, 1, "#f2c14e");
  }
}
const sofaAt = ({ width, lounge }) => ({ x: Math.max(100, width * 0.2), y: lounge + 4 });
const coffeeAt = ({ width, lounge }) => ({ x: width > 900 ? width * 0.42 : width - 128, y: lounge + 4 });

// ---- Moving around

const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** Somewhere to go on a break: the sofa, the coffee, or just anywhere. */
function stroll(map, others) {
  // Names sit under the figures, so people need more room to the side than up and down.
  const room = (spot) => Math.min(9, ...others.map((one) => Math.hypot(((one.goal ?? one).x - spot.x) / 108, ((one.goal ?? one).y - spot.y) / 72)));
  const places = [{ x: sofaAt(map).x - 34, nap: true }, { x: sofaAt(map).x + 34, nap: true }, { x: coffeeAt(map).x, nap: false }]
    .map((spot) => ({ ...spot, y: map.lounge + (spot.nap ? 2 : 34) })).filter((spot) => room(spot) >= 1);
  if (places.length && Math.random() < 0.4) return pick(places);
  // The emptiest of a few places.
  return Array.from({ length: 14 }, () => ({ x: 56 + Math.random() * (map.width - 112), y: map.lounge + 48 + Math.random() * (LOUNGE - FIGURE.height - 84) }))
    .reduce((best, spot) => (room(spot) > room(best) ? spot : best));
}

/** Desks are reached along the gap beside them, so nobody walks through a desk. */
function route(from, to, seat, map) {
  const steps = [];
  if (from.seat) steps.push({ x: from.seat.aisle, y: from.y + 8 }, { x: from.seat.aisle, y: map.lounge + 48 });
  if (seat) steps.push({ x: seat.aisle, y: map.lounge + 48 }, { x: seat.aisle, y: to.y + 8 });
  return [...steps, to];
}

/** The bent line between two figures, as a point some part of the way along. */
function along(from, to, part) {
  const bend = { x: (from.x + to.x) / 2 + (to.x - from.x) * 0.12, y: (from.y + to.y) / 2 + 22 };
  const rest = 1 - part;
  return {
    x: rest * rest * from.x + 2 * rest * part * bend.x + part * part * to.x,
    y: rest * rest * from.y + 2 * rest * part * bend.y + part * part * to.y,
  };
}

/** `people` point to one of the `bosses`, which are the threads that sent them. */
export function Office({ bosses, people, onOpen }) {
  const room = useRef(null);
  const paper = useRef(null);
  const [width, setWidth] = useState(0);
  const workers = people.filter((item) => item.state === "working");
  // Desks stay once they are there, so the room does not shrink around those still at work.
  const most = useRef(0);
  most.current = Math.max(most.current, workers.length);
  const map = plan(bosses.length, most.current, width);
  /** What moves. It runs on its own clock, so it lives outside of the page's own state. */
  const world = useRef({ actors: new Map(), lights: [], sparks: [], floor: null }).current;
  Object.assign(world, { map, bosses, people });

  const hop = (id) => {
    if (!still.matches) world.actors.get(id)?.element?.querySelector(".figure").animate(
      [{ translate: "0 0", scale: "1 1" }, { translate: "0 -14px", scale: "0.98 1.05" }, { translate: "0 0", scale: "1.08 0.9" }, { translate: "0 0", scale: "1 1" }], { duration: 420, easing: "cubic-bezier(0.3, 0, 0.3, 1)" });
  };
  const send = (from, to, provider, { small = false, delay = 0 } = {}) => {
    if (!still.matches) world.lights.push({ from, to, small, color: LIGHT[provider] ?? LIGHT.claude, start: performance.now() + delay, time: small ? 1100 : 1500 });
  };

  // Everyone keeps the same desk until the work is done.
  const seats = useRef(new Map()).current;
  for (const id of seats.keys()) if (!workers.some((item) => item.id === id)) seats.delete(id);
  for (const { id } of workers) if (!(seats.get(id) < map.desks.length)) {
    const taken = new Set([...seats].filter(([other]) => other !== id).map(([, seat]) => seat));
    seats.set(id, map.desks.findIndex((_, at) => !taken.has(at)));
  }
  world.seats = seats;

  // A helper gets its job, reports its steps, and brings its answer when it is done.
  const known = useRef(new Map());
  useEffect(() => {
    let turn = 0;
    for (const item of people) {
      const old = known.current.get(item.id);
      const actor = world.actors.get(item.id);
      if (item.state === "working" && old?.state !== "working") {
        const delay = turn++ * 260 + 200;
        send(item.boss, item.id, item.provider, { delay });
        // First the light arrives, then it gets up.
        if (actor) actor.pause = performance.now() + delay + 1600;
      } else if (old?.state === "working" && item.state !== "working") {
        send(item.id, item.boss, item.provider);
        if (actor) actor.pause = performance.now() + 900;
      } else if (item.state === "working" && old.lastAt !== item.lastAt) send(item.id, item.boss, item.provider, { small: true });
    }
    known.current = new Map(people.map((item) => [item.id, item]));
    const here = new Set([...people, ...bosses].map((item) => item.id));
    for (const id of world.actors.keys()) if (!here.has(id)) world.actors.delete(id);
  }, [people]);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watcher.observe(room.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    let frame = 0;
    let before = performance.now();
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const pass = Math.min(0.05, (now - before) / 1000);
      before = now;
      if (!paper.current || !world.map.width) return;
      move(world, now, pass);
      draw(world, paper.current, now, hop);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  /** Pick someone up and put them down somewhere else. A press without moving opens them. */
  const grab = (id, open) => ({
    // Called again on every render, so leaving is handled by the effect that knows who is still here.
    ref: (element) => { if (element) world.actors.set(id, Object.assign(world.actors.get(id) ?? {}, { element })); },
    onPointerDown: (event) => {
      if (event.button || event.pointerType === "touch") return;
      const target = event.currentTarget;
      const actor = world.actors.get(id);
      const start = { x: event.clientX, y: event.clientY, from: { x: actor.x, y: actor.y } };
      const listen = new AbortController();
      addEventListener("pointermove", (next) => {
        const dx = next.clientX - start.x;
        const dy = next.clientY - start.y;
        if (!actor.held && Math.hypot(dx, dy) < 5) return;
        Object.assign(actor, {
          held: true, path: [], goal: null, seat: null,
          x: Math.max(40, Math.min(world.map.width - 40, start.from.x + dx)),
          y: Math.max(8, Math.min(world.map.height - FIGURE.height - 24, start.from.y + dy)),
        });
      }, listen);
      const drop = () => {
        listen.abort();
        if (!actor.held) return;
        actor.held = false;
        actor.pause = performance.now() + 900;
        target.dataset.moved = "yes";
        setTimeout(() => delete target.dataset.moved);
        hop(id);
      };
      addEventListener("pointerup", drop, listen);
      addEventListener("pointercancel", drop, listen);
    },
    onClick: (event) => { if (!event.currentTarget.dataset.moved) open(); },
  });

  return html`<div class="office" ref=${room} style=${{ height: `${map.height}px` }} role="group" aria-label="The office of your helpers">
    <canvas ref=${paper} aria-hidden="true"></canvas>
    ${width > 0 && bosses.map((boss) => html`<button type="button" class="person" key=${boss.id} data-state="waiting" ...${grab(boss.id, () => (boss.open ? boss.open() : hop(boss.id)))}>
      <${Figure} provider=${boss.provider} job="boss" size=${FIGURE.width} />
      <strong>${boss.name}</strong><span class="task">${boss.text}</span><small class="does">${SAY[people.some((item) => item.boss === boss.id && item.state === "working") ? "waiting" : "done"]}</small></button>`)}
    ${width > 0 && people.map((item) => html`<button type="button" class="person" key=${item.id} data-state=${item.state} title=${item.state === "working" ? null : item.task || null}
      ...${grab(item.id, () => (onOpen ? onOpen(item) : hop(item.id)))}>
      <${Figure} provider=${item.provider} job=${jobOf(item)} size=${FIGURE.width} />
      <strong>${item.name}</strong>${item.state === "working" && html`<span class="task">${item.task}</span><small class="does">${SAY.working}</small>`}</button>`)}
  </div>`;
}

function move({ actors, map, bosses, people, seats }, now, pass) {
  const place = (actor, spot) => Object.assign(actor, { x: spot.x, y: spot.y, path: [], goal: null });
  const show = (actor, pose) => {
    const { element } = actor;
    element.style.transform = `translate(${Math.round(actor.x)}px, ${Math.round(actor.y)}px)`;
    element.style.zIndex = actor.held ? 9999 : Math.round(actor.y);
    if (element.dataset.pose !== pose) element.dataset.pose = pose;
    const left = actor.left && pose === "walk" ? "yes" : "no";
    if (element.dataset.left !== left) element.dataset.left = left;
  };
  bosses.forEach((boss, at) => {
    const actor = actors.get(boss.id);
    if (!actor?.element) return;
    const home = { x: map.bosses[at].x, y: map.bosses[at].y + SEAT };
    if (actor.x === undefined) place(actor, home);
    if (!actor.held && now > (actor.pause ?? 0)) walk(actor, [home], 150, pass);
    show(actor, actor.held ? "held" : Math.hypot(actor.x - home.x, actor.y - home.y) > 2 ? "walk" : "stand");
  });
  const all = people.map((item) => actors.get(item.id)).filter((actor) => actor?.element);
  for (const item of people) {
    const actor = actors.get(item.id);
    if (!actor?.element) continue;
    const others = all.filter((other) => other !== actor && other.x !== undefined);
    const desk = item.state === "working" ? map.desks[seats.get(item.id)] : null;
    const chair = desk && { x: desk.x, y: desk.y + SEAT };
    if (actor.x === undefined) { place(actor, stroll(map, others)); actor.pause ??= now + Math.random() * 3000; }
    if (still.matches) {
      if (chair) place(actor, chair);
      else if (actor.seat) place(actor, stroll(map, others));
      actor.seat = desk;
      show(actor, desk ? "desk" : "stand");
      continue;
    }
    if (actor.held) { show(actor, "held"); continue; }
    if (actor.pause > now) { show(actor, actor.seat && desk ? "desk" : actor.nap ? "nap" : "stand"); continue; }
    if (desk) {
      const moved = !actor.goal || Math.hypot(actor.goal.x - chair.x, actor.goal.y - chair.y) > 1;
      if (moved && !(actor.x === chair.x && actor.y === chair.y)) Object.assign(actor, { path: route(actor, chair, desk, map), goal: chair, seat: null, nap: false });
      if (walk(actor, actor.path ?? [], 190, pass)) show(actor, "walk");
      else { actor.seat = desk; show(actor, "desk"); }
      continue;
    }
    if (!actor.path?.length) {
      const goal = stroll(map, others);
      Object.assign(actor, { path: route(actor, goal, null, map), goal, seat: null, nap: false });
    }
    if (walk(actor, actor.path, 62, pass)) show(actor, "walk");
    else {
      actor.nap = !!actor.goal?.nap;
      actor.pause = now + (actor.nap ? 9000 : 2500) + Math.random() * 6000;
    }
  }
}

/** One step along the path. False when there is nowhere left to go. */
function walk(actor, path, speed, pass) {
  let left = speed * pass;
  while (path.length && left > 0) {
    const [next] = path;
    const dx = next.x - actor.x;
    const dy = next.y - actor.y;
    const far = Math.hypot(dx, dy);
    if (Math.abs(dx) > 1) actor.left = dx < 0;
    if (far <= left) { actor.x = next.x; actor.y = next.y; path.shift(); left -= far; }
    else { actor.x += (dx / far) * left; actor.y += (dy / far) * left; left = 0; }
  }
  return path.length > 0;
}

function draw(world, canvas, now, hop) {
  const { map, actors, people } = world;
  const { width, height } = map;
  const sharp = devicePixelRatio || 1;
  const size = [Math.round(width * sharp), Math.round(height * sharp)];
  const look = `${size} ${map.lounge} ${map.bosses.length} ${map.desks.length} ${new Date().getHours()}`;
  // The room itself hardly changes, so it is painted once and kept.
  if (world.look !== look) {
    world.look = look;
    world.floor = Object.assign(document.createElement("canvas"), { width: size[0], height: size[1] });
    const pen = world.floor.getContext("2d");
    pen.scale(sharp, sharp);
    drawRoom(pen, map);
  }
  if (canvas.width !== size[0] || canvas.height !== size[1]) Object.assign(canvas, { width: size[0], height: size[1] });
  const pen = canvas.getContext("2d");
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.drawImage(world.floor, 0, 0);
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  const dot = (x, y, radius, color, strength) => { pen.fillStyle = `rgba(${color}, ${strength})`; pen.beginPath(); pen.arc(x, y, radius, 0, 7); pen.fill(); };
  const glow = (x, y, radius, color, strength) => {
    const light = pen.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, `rgba(${color}, ${strength})`);
    light.addColorStop(1, `rgba(${color}, 0)`);
    pen.fillStyle = light;
    pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };
  const middle = (id) => { const actor = actors.get(id); return actor?.x === undefined ? null : { x: actor.x, y: actor.y + 42 }; };
  for (const actor of actors.values()) if (actor.x !== undefined && !actor.held) { pen.fillStyle = "rgba(0, 0, 0, 0.25)"; pen.beginPath(); pen.ellipse(actor.x - 6, actor.y + FIGURE.height - 4, 26, 5, 0, 0, 7); pen.fill(); }

  for (const item of people) {
    if (item.state !== "working") continue;
    const color = LIGHT[item.provider] ?? LIGHT.claude;
    const actor = actors.get(item.id);
    if (actor?.seat) { glow(actor.seat.x, actor.seat.y + 24, 84, color, 0.2); drawScreen(pen, actor.seat, color, now); }
    const [from, to] = [middle(item.boss), middle(item.id)];
    if (from && to) for (let step = 2; step < 30; step++) {
      const spot = along(from, to, step / 31);
      dot(spot.x, spot.y, 1.8, color, still.matches ? 0.4 : 0.3 + 0.22 * Math.sin(now / 260 - step * 0.7));
    }
  }

  // Two on a break next to each other have something to say.
  const idle = people.filter((item) => item.state !== "working").map((item) => actors.get(item.id)).filter((actor) => actor?.x !== undefined && ["stand"].includes(actor.element?.dataset.pose));
  idle.forEach((one, at) => {
    const near = idle.find((other, index) => index !== at && Math.hypot(other.x - one.x, other.y - one.y) < 130);
    if (!near || Math.floor(now / 2200) % 2 !== Number(one.x < near.x)) return;
    pen.fillStyle = "#f2f3f5"; pen.fillRect(one.x - 20, one.y - 18, 40, 20); pen.fillRect(one.x - 4, one.y + 2, 8, 4);
    for (let word = 0; word < 3; word++) if (Math.floor(now / 300) % 4 > word) { pen.fillStyle = "#50555c"; pen.fillRect(one.x - 12 + word * 10, one.y - 10, 4, 4); }
  });

  world.lights = world.lights.filter((light) => {
    const [from, to] = [middle(light.from), middle(light.to)];
    const part = (now - light.start) / light.time;
    if (part < 0) return true;
    if (!from || !to) return false;
    if (part >= 1) {
      hop(light.to);
      for (let one = 0; one < (light.small ? 5 : 12); one++) { const way = Math.random() * 6.3; world.sparks.push({ x: to.x, y: to.y, vx: Math.cos(way) * (40 + Math.random() * 70), vy: Math.sin(way) * 70 - 50, start: now, color: light.color }); }
      return false;
    }
    const radius = light.small ? 4 : 7;
    const hops = light.small ? 3 : 4;
    for (let back = 9; back >= 0; back--) {
      const then = Math.max(0, part - back * 0.014);
      const spot = along(from, to, then);
      const y = spot.y - Math.abs(Math.sin(then * Math.PI * hops)) * (light.small ? 16 : 34);
      if (back) dot(spot.x, y, radius * (1 - back / 11), light.color, 0.34 * (1 - back / 10));
      else { glow(spot.x, y, radius * 5, light.color, 0.6); dot(spot.x, y, radius, light.color, 1); dot(spot.x, y, radius * 0.5, "255, 255, 255", 0.95); }
    }
    return true;
  });
  world.sparks = world.sparks.filter((spark) => {
    const age = (now - spark.start) / 1000;
    if (age > 0.6) return false;
    dot(spark.x + spark.vx * age, spark.y + spark.vy * age + 190 * age * age, 2.4, spark.color, 1 - age / 0.6);
    return true;
  });
}
