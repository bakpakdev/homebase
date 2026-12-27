import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { claudeRows } from "./claude.ts";
import { readRecords } from "./codex.ts";
import { ACTIVE_MS, list, MAX_THREADS, parsed, readEnds, tidyTitle, type Found, type Rows } from "./threads.ts";
import type { Subagent } from "./types.ts";

const MAX = 200;
/** One command can take minutes without a new line in the file. */
const LONG_STEP_MS = 5 * 60_000;

interface Helper {
  found: Found;
  thread: string;
}
/** What the files say, before the clock is looked at. */
type Summary = Omit<Subagent, "id" | "thread" | "state"> & { end: "done" | "failed" | "answered" | null; busy: boolean };

/** Read once for each change, because this is looked at every few seconds. */
const cache = new Map<string, { mtimeMs: number; summary: Summary | null }>();

/** Claude keeps them next to the thread. The ones it uses for its own upkeep are not helpers. */
async function claudeHelpers(thread: Found): Promise<Helper[]> {
  const dir = path.join(thread.file.replace(/\.jsonl$/, ""), "subagents");
  const helpers = (await list(dir)).map(async ({ name }): Promise<Helper | null> => {
    const id = /^agent-(?!acompact|aside_question)([\w-]+)\.jsonl$/.exec(name)?.[1];
    const file = path.join(dir, name);
    const info = id ? await stat(file).catch(() => null) : null;
    return id && info ? { thread: thread.id, found: { provider: "claude", id, file, mtimeMs: info.mtimeMs, size: info.size } } : null;
  });
  return (await Promise.all(helpers)).filter((helper) => helper !== null);
}

/** Codex saves each one as a thread of its own that names its parent. */
async function codexHelpers(files: Found[]): Promise<Helper[]> {
  const sent = new Map<string, { found: Found; by: string }>();
  for (const found of files) {
    const by = (await parsed(found))?.sent?.by;
    if (by) sent.set(found.id, { found, by });
  }
  return [...sent.values()].map(({ found, by }) => {
    // A helper can send helpers. They all belong to the thread you see.
    let thread = by;
    for (let step = 0; step < 10 && sent.has(thread); step++) thread = sent.get(thread)!.by;
    return { found, thread };
  });
}

export function summarize(provider: Subagent["provider"], records: Rows, meta: Record<string, unknown>, mtimeMs: number): Summary | null {
  const items = provider === "claude"
    ? claudeRows(records.filter((record) => (record.type === "user" || record.type === "assistant") && !record.isMeta) as unknown as Parameters<typeof claudeRows>[0])
    : readRecords(records);
  const asked = items.find((item) => item.kind === "user")?.text ?? "";
  if (provider === "claude" && (!asked || asked === "Warmup")) return null;
  const times = records.flatMap((record) => (typeof record.timestamp === "string" ? [record.timestamp] : []));
  const last = items.at(-1);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const turn = records.map((record) => text((record.payload as { type?: unknown } | undefined)?.type))
    .findLast((type) => ["task_started", "turn_started", "task_complete", "turn_complete", "turn_aborted"].includes(type));
  const end = provider === "claude"
    ? meta.finished === true ? "done" : last?.kind === "text" ? "answered" : null
    : turn === "turn_aborted" ? "failed" : turn?.endsWith("_complete") ? "done" : null;
  return {
    provider,
    kind: text(meta.agentType) || text(meta.kind) || text(records.find((record) => record.attributionAgent)?.attributionAgent) || "general-purpose",
    task: tidyTitle(text(meta.description) || text(meta.task) || asked) || "Untitled",
    startedAt: times[0] ?? new Date(mtimeMs).toISOString(),
    lastAt: times.at(-1) ?? new Date(mtimeMs).toISOString(),
    doing: items.findLast((item) => item.kind === "tool")?.title ?? "",
    answer: last?.kind === "text" ? last.text.slice(0, 600) : "",
    end,
    busy: last?.kind === "tool",
  };
}

/** Whether it still works is not written down, so it depends on how long ago it did something. */
export function stateOf({ end, busy, lastAt }: Pick<Summary, "end" | "busy" | "lastAt">, now: number): Subagent["state"] {
  if (end === "done" || end === "failed") return end;
  const quiet = now - Date.parse(lastAt);
  // Words can come just before the next step.
  if (end === "answered") return quiet < 10_000 ? "working" : "done";
  return quiet < (busy ? LONG_STEP_MS : ACTIVE_MS) ? "working" : "failed";
}

async function read({ found }: Helper, now: number): Promise<Summary | null> {
  const hit = cache.get(found.file);
  // Claude writes down that one is finished in a second file, a moment later.
  if (hit?.mtimeMs === found.mtimeMs && (hit.summary?.end === "done" || now - found.mtimeMs > LONG_STEP_MS)) return hit.summary;
  const meta = found.provider === "claude"
    ? await readFile(found.file.replace(/\.jsonl$/, ".meta.json"), "utf8").then(JSON.parse).catch(() => ({}))
    : ((await parsed(found))?.sent ?? {});
  const summary = await readEnds(found).then((records) => summarize(found.provider, records, meta ?? {}, found.mtimeMs)).catch(() => null);
  cache.set(found.file, { mtimeMs: found.mtimeMs, summary });
  return summary;
}

/** The latest subagents of the recent threads, newest first. */
export async function readSubagents(files: Found[], now = Date.now()): Promise<Subagent[]> {
  const recent = files.slice(0, MAX_THREADS);
  const claude = await Promise.all(recent.filter((file) => file.provider === "claude").map(claudeHelpers));
  const helpers = [...claude.flat(), ...(await codexHelpers(recent.filter((file) => file.provider === "codex")))]
    .sort((a, b) => b.found.mtimeMs - a.found.mtimeMs).slice(0, MAX);
  const all = await Promise.all(helpers.map(async (helper): Promise<Subagent | null> => {
    const summary = await read(helper, now);
    if (!summary) return null;
    const { end, busy, ...rest } = summary;
    return { ...rest, id: helper.found.id, thread: helper.thread, state: stateOf({ end, busy, lastAt: rest.lastAt }, now) };
  }));
  return all.filter((helper) => helper !== null).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
