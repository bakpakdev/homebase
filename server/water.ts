import { open, stat } from "node:fs/promises";
import path from "node:path";
import { readJson, writeJson } from "./store.ts";
import { list, type Found } from "./threads.ts";
import type { Provider } from "./types.ts";

/**
 * Counts the tokens of your threads, and estimates the water that cools the data centers while they work on your threads.
 *
 * Neither company says what a thread uses, so this goes by the text that went in and out:
 * - Electricity for a million tokens, by Simon Couch: https://www.simonpcouch.com/blog/2026-01-20-cc-impact/
 * - Liters for a kilowatt hour, as Google measured in its own data centers: https://arxiv.org/abs/2508.15734
 */
/** For text that is new, new and kept for later, read again, and written. */
const WATT_HOURS = [390, 490, 39, 1950];
const ML_PER_WATT_HOUR = 1.15;

/** Tokens, in the order of WATT_HOURS. */
type Tokens = number[];
/** By day, such as 2026-12-27. */
type Days = Record<string, Tokens>;
interface Read {
  /** How far the file was read, in bytes. */
  at: number;
  days: Days;
  /** The last answer that was counted. Claude writes one down again as it grows, Codex repeats it. */
  last?: { id: string; day: string; used: Tokens };
  /** For a Codex thread that began as a copy of another one: when that was. */
  copied?: number;
}
interface Saved {
  files: Record<string, Read>;
  format: number;
  /** By thread. Threads are copied between computers, so the higher number wins and nothing counts twice. */
  threads: Record<string, Days>;
}
/** Raise this when what is saved changes. Everything is then counted again. */
const FORMAT = 2;
const before = readJson<Saved>("water.json");
const saved: Saved = before?.format === FORMAT ? before : { format: FORMAT, files: {}, threads: {} };
export const waterThreads = () => saved.threads;

const number = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);
const wattHours = (tokens: Tokens) => tokens.reduce((sum, some, at) => sum + (some * WATT_HOURS[at]!) / 1e6, 0);
const plus = (a: Tokens = [0, 0, 0, 0], b: Tokens, sign = 1): Tokens => a.map((some, at) => some + sign * b[at]!);
export function dayOf(time: number): string {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

function count(read: Read, id: string, time: number, used: Tokens): void {
  if (read.last?.id === id) read.days[read.last.day] = plus(read.days[read.last.day], read.last.used, -1);
  const day = read.last?.id === id ? read.last.day : dayOf(time);
  read.days[day] = plus(read.days[day], used);
  read.last = { id, day, used };
}

/** Adds one line of a thread's file. */
export function addLine(read: Read, provider: Provider, record: Record<string, any>): void {
  const time = Date.parse(record.timestamp);
  if (Number.isNaN(time)) return;
  if (provider === "claude") {
    const usage = record.message?.usage;
    // The start of a branched thread was already counted in the first one.
    if (record.type !== "assistant" || !usage || record.forkedFrom) return;
    return count(read, String(record.message.id), time, [usage.input_tokens, usage.cache_creation_input_tokens, usage.cache_read_input_tokens, usage.output_tokens].map(number));
  }
  const { payload } = record;
  if (record.type === "session_meta" && payload?.forked_from_id) read.copied ??= time;
  const info = payload?.type === "token_count" ? payload.info : null;
  if (!info?.last_token_usage || (read.copied !== undefined && time - read.copied < 2000)) return;
  const id = String(info.total_token_usage?.total_tokens);
  if (id === read.last?.id) return;
  const { input_tokens: all, cached_input_tokens: again, output_tokens: written } = info.last_token_usage;
  count(read, id, time, [number(all) - number(again), 0, again, written].map(number));
}

const MARKS = { claude: ['"usage"'], codex: ['"token_count"', '"session_meta"'] };

/** Reads what is new in a file, so even a very long thread is read only once. */
async function catchUp(found: Found): Promise<boolean> {
  let read = saved.files[found.file];
  if (read?.at === found.size) return false;
  // A shorter file is another file.
  if (!read || read.at > found.size) read = { at: 0, days: {} };
  const handle = await open(found.file, "r");
  try {
    let rest = Buffer.alloc(0);
    for (let at = read.at; ; ) {
      const chunk = Buffer.alloc(1024 * 1024);
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, at);
      if (!bytesRead) break;
      at += bytesRead;
      rest = Buffer.concat([rest, chunk.subarray(0, bytesRead)]);
      let start = 0;
      for (let end = rest.indexOf(10); end >= 0; end = rest.indexOf(10, start)) {
        const line = rest.subarray(start, end);
        start = end + 1;
        if (!MARKS[found.provider].some((mark) => line.includes(mark))) continue;
        try { addLine(read, found.provider, JSON.parse(line.toString("utf8"))); } catch { /* A broken line. */ }
      }
      read.at += start;
      rest = rest.subarray(start);
    }
  } finally {
    await handle.close();
  }
  saved.files[found.file] = read;
  return mergeWater({ [`${found.provider}:${found.id}`]: read.days });
}

/** Takes the higher number for each thread and day. Says if anything went up. */
export function mergeWater(threads: unknown): boolean {
  let more = false;
  for (const [id, days] of Object.entries(threads && typeof threads === "object" ? threads : {})) {
    if (!/^(claude|codex):[\w-]{1,80}$/.test(id) || !days || typeof days !== "object") continue;
    for (const [day, used] of Object.entries(days)) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Array.isArray(used) || used.length !== 4 || !used.every(Number.isFinite) || !(wattHours(used) > wattHours(saved.threads[id]?.[day] ?? []) + 1e-9)) continue;
      (saved.threads[id] ??= {})[day] = used;
      more = true;
    }
  }
  return more;
}

/** Everything that Claude's helpers wrote, next to their thread. */
async function helpersOf(thread: Found): Promise<Found[]> {
  const dir = path.join(thread.file.replace(/\.jsonl$/, ""), "subagents");
  const files = (await list(dir)).map(async ({ name }): Promise<Found | null> => {
    const id = /^(agent-[\w-]+)\.jsonl$/.exec(name)?.[1];
    const info = id ? await stat(path.join(dir, name)).catch(() => null) : null;
    return id && info ? { provider: "claude", id, file: path.join(dir, name), mtimeMs: info.mtimeMs, size: info.size } : null;
  });
  return (await Promise.all(files)).filter((file) => file !== null);
}

let counted = false;
let savedAt = 0;
let unsaved = false;
export function saveWater(now = Date.now()): void {
  if (!unsaved || now - savedAt < 30_000) return;
  writeJson("water.json", saved);
  [savedAt, unsaved] = [now, false];
}

/** Looks for new answers. The first time that is every thread, later only what changed. */
export async function readWater(threads: Found[], now = Date.now()): Promise<boolean> {
  let more = false;
  for (const thread of threads)
    for (const file of [thread, ...(thread.provider === "claude" && (!counted || now - thread.mtimeMs < 86_400_000) ? await helpersOf(thread) : [])]) {
      if (await catchUp(file).catch(() => false)) more = unsaved = true;
    }
  const first = !counted;
  counted = true;
  return more || first;
}
/** Another computer's threads. */
export function addWater(threads: unknown): boolean {
  const more = mergeWater(threads);
  if (more) unsaved = true;
  return more;
}

/** What the page shows: milliliters and tokens. */
export function water(now = Date.now()) {
  const days: Days = {};
  const by: Record<Provider, Tokens> = { claude: [0, 0, 0, 0], codex: [0, 0, 0, 0] };
  for (const [id, used] of Object.entries(saved.threads))
    for (const [day, tokens] of Object.entries(used)) {
      const provider = id.startsWith("codex") ? "codex" : "claude";
      days[day] = plus(days[day], tokens);
      by[provider] = plus(by[provider], tokens);
    }
  const sum = (tokens: Tokens = [0, 0, 0, 0]) => ({ ml: wattHours(tokens) * ML_PER_WATT_HOUR, tokens: tokens.reduce((all, some) => all + some, 0), again: tokens[2]!, written: tokens[3]! });
  const date = new Date(now);
  const week = Array.from({ length: 7 }, (_, at) => {
    const day = dayOf(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 6 + at).getTime());
    return { day, ...sum(days[day]) };
  });
  return { counting: !counted, week, by: { claude: sum(by.claude), codex: sum(by.codex) }, since: Object.keys(days).sort()[0] ?? null };
}
