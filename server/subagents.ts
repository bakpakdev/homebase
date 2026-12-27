import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { claudeRows } from "./claude.ts";
import { readRecords } from "./codex.ts";
import { ACTIVE_MS, list, MAX_THREADS, parsed, readEnds, tidyTitle, type Found, type Rows } from "./threads.ts";
import type { Project, Subagent, Thread } from "./types.ts";

const MAX = 200;
/** One command can take minutes without a new line in the file. */
const LONG_STEP_MS = 5 * 60_000;

interface Helper {
  found: Found;
  thread: string;
}
/** What the files say, before the clock is looked at. */
type Summary = Omit<Subagent, "id" | "thread" | "state" | "project"> & { end: "done" | "failed" | "answered" | null; busy: boolean; paths: string[] };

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

/** The full paths in what a helper asked its tools to do. */
function pathsIn(records: Rows): string[] {
  const found: string[] = [];
  const look = (value: unknown): void => {
    if (typeof value === "string") {
      if (/^([a-z]:[\\/]|\/)/i.test(value) && !value.includes("\n")) found.push(value);
      else found.push(...(value.match(/(?<![\w.:/\\])(?:[a-z]:[\\/]|\/)[^\s"'`;|<>]+/gi) ?? []));
    } else if (value && typeof value === "object") Object.values(value).forEach(look);
  };
  for (const record of records) {
    const content = (record.message as { content?: unknown } | undefined)?.content;
    if (Array.isArray(content)) for (const part of content) if (part?.type === "tool_use") look(part.input);
    const payload = record.payload as { type?: unknown; arguments?: unknown } | undefined;
    if (payload?.type === "function_call" && typeof payload.arguments === "string")
      try { look(JSON.parse(payload.arguments)); } catch { /* Cut off. */ }
  }
  return found.slice(0, 200);
}

/** The project that most of these paths are in. */
export function workedIn(paths: string[], projects: Pick<Project, "key" | "root">[]): string | undefined {
  const plain = (text: string) => text.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  // The deepest folder wins when one project is inside another.
  const roots = projects.map(({ key, root }) => ({ key, root: plain(root) })).sort((a, b) => b.root.length - a.root.length);
  const votes = new Map<string, number>();
  for (const one of paths.map(plain)) {
    const key = roots.find(({ root }) => one === root || one.startsWith(`${root}/`))?.key;
    if (key) votes.set(key, (votes.get(key) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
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
    paths: pathsIn(records),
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

/** A thread can start in one folder and have its helpers work in another. Says so on those helpers. */
export function placeHelpers(helpers: Subagent[], threads: Pick<Thread, "id" | "project">[]): Subagent[] {
  const projects = [...new Map(threads.map(({ project }) => [project.root, project])).values()];
  const own = new Map(threads.map((thread) => [thread.id, thread.project.key]));
  return helpers.map((helper) => {
    const project = workedIn(pathsOf.get(helper.id) ?? [], projects);
    return project && project !== own.get(helper.thread) ? { ...helper, project } : helper;
  });
}
const pathsOf = new Map<string, string[]>();

/** The latest subagents of the recent threads, newest first. */
export async function readSubagents(files: Found[], now = Date.now()): Promise<Subagent[]> {
  const recent = files.slice(0, MAX_THREADS);
  const claude = await Promise.all(recent.filter((file) => file.provider === "claude").map(claudeHelpers));
  const helpers = [...claude.flat(), ...(await codexHelpers(recent.filter((file) => file.provider === "codex")))]
    .sort((a, b) => b.found.mtimeMs - a.found.mtimeMs).slice(0, MAX);
  const all = await Promise.all(helpers.map(async (helper): Promise<Subagent | null> => {
    const summary = await read(helper, now);
    if (!summary) return null;
    const { end, busy, paths, ...rest } = summary;
    pathsOf.set(helper.found.id, paths);
    return { ...rest, id: helper.found.id, thread: helper.thread, state: stateOf({ end, busy, lastAt: rest.lastAt }, now) };
  }));
  return all.filter((helper) => helper !== null).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
