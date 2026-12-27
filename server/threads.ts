import { open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { projectOf } from "./projects.ts";
import type { Provider, Subagent, Thread } from "./types.ts";

export const MAX_THREADS = 200;
export const ACTIVE_MS = 60_000;
const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 64 * 1024;

interface Parsed {
  title: string;
  cwd: string;
  skip: boolean;
  /** For a Codex subagent: the thread that sent it, and what is known about it. */
  sent?: { by: string; kind: string; task: string };
}
/** One saved thread's main file. */
export interface Found {
  provider: Provider;
  id: string;
  file: string;
  mtimeMs: number;
  size: number;
}
export type Rows = Record<string, unknown>[];

/** Parsed heads keyed by file, so an unchanged thread is never read twice. */
const cache = new Map<string, { mtimeMs: number; parsed: Parsed | null }>();

export const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude");
export const codexHome = () => process.env.CODEX_HOME || path.join(homedir(), ".codex");

export async function list(dir: string) {
  return readdir(dir, { withFileTypes: true }).catch(() => []);
}

async function describe(provider: Provider, id: string, file: string): Promise<Found | null> {
  const info = await stat(file).catch(() => null);
  return info ? { provider, id, file, mtimeMs: info.mtimeMs, size: info.size } : null;
}

/** The first and last part of a transcript, as whole JSON lines. Long threads are never read in full. */
export async function readEnds(found: Found): Promise<Rows> {
  const handle = await open(found.file, "r");
  try {
    const slice = async (start: number, length: number) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      return buffer.toString("utf8", 0, bytesRead).split("\n");
    };
    const lines = await slice(0, Math.min(HEAD_BYTES, found.size));
    if (found.size > HEAD_BYTES) {
      const start = Math.max(HEAD_BYTES, found.size - TAIL_BYTES);
      lines.push(...(await slice(start, found.size - start)));
    }
    return lines.flatMap((line) => {
      try {
        const value: unknown = JSON.parse(line);
        return value && typeof value === "object" ? [value as Record<string, unknown>] : [];
      } catch {
        return []; // A cut or half-written line.
      }
    });
  } finally {
    await handle.close();
  }
}

export function tidyTitle(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 90 ? `${line.slice(0, 89)}…` : line;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join(" ");
}

/** Both apps put wrapped context such as `<system-reminder>` in user turns; a person did not type it. */
export function isTyped(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && !trimmed.startsWith("<") && !trimmed.startsWith("# AGENTS.md");
}

export function parseClaude(records: Rows): Parsed | null {
  let cwd = "";
  let prompt = "";
  let ai = "";
  let custom = "";
  let summary = "";
  for (const record of records) {
    if (!cwd && typeof record.cwd === "string") cwd = record.cwd;
    if (record.type === "custom-title" && typeof record.customTitle === "string") custom = record.customTitle;
    if (record.type === "ai-title" && typeof record.aiTitle === "string") ai = record.aiTitle;
    if (record.type === "summary" && typeof record.summary === "string") summary = record.summary;
    if (!prompt && record.type === "user" && !record.isMeta && !record.isSidechain) {
      const text = textOf((record.message as { content?: unknown } | undefined)?.content);
      if (isTyped(text)) prompt = text;
    }
  }
  const title = custom || ai || summary || prompt;
  return cwd && title ? { cwd, title: tidyTitle(title), skip: false } : null;
}

function sentBy(meta: Record<string, unknown>, source: unknown): Parsed["sent"] {
  // Codex also starts checks of its own this way, such as "guardian". Nobody sent those, so they are left out.
  const spawn = (source as { thread_spawn?: Record<string, unknown> } | null)?.thread_spawn;
  if (!spawn) return undefined;
  const read = (name: string) => [spawn[name], meta[name]].find((value) => typeof value === "string" && value) as string | undefined;
  const by = read("parent_thread_id");
  // Newer versions name the job in the path, such as /root/check_tests, and may hide the message itself.
  const job = read("agent_path")?.split("/").at(-1)?.replace(/[_-]+/g, " ").trim() ?? "";
  const task = job ? job.charAt(0).toUpperCase() + job.slice(1) : meta.forked_from_id ? (read("agent_nickname") ?? "") : "";
  return by ? { by, kind: read("agent_role") ?? "default", task } : undefined;
}

export function parseCodex(records: Rows): Parsed | null {
  let cwd = "";
  let prompt = "";
  let skip = false;
  let sent: Parsed["sent"];
  for (const record of records) {
    const payload = record.payload as Record<string, unknown> | undefined;
    // A subagent that got its parent's history also has the parent's line, after its own.
    if (record.type === "session_meta" && payload && !cwd) {
      if (typeof payload.cwd === "string") cwd = payload.cwd;
      // A subagent's own transcript names its parent here, so it is not listed as a thread.
      const source = payload.source;
      if (source && typeof source === "object" && "subagent" in source) {
        skip = true;
        sent = sentBy(payload, source.subagent);
      }
    }
    if (prompt || !payload) continue;
    // Older Codex versions wrote an event for each message, newer ones only the message itself.
    if (record.type === "event_msg" && payload.type === "user_message" && typeof payload.message === "string") {
      if (isTyped(payload.message)) prompt = payload.message;
    } else if (record.type === "response_item" && payload.type === "message" && payload.role === "user") {
      const text = textOf(payload.content);
      if (isTyped(text)) prompt = text;
    }
  }
  return cwd ? { cwd, title: tidyTitle(prompt) || "Untitled thread", skip, ...(sent && { sent }) } : null;
}

export async function parsed(found: Found): Promise<Parsed | null> {
  const hit = cache.get(found.file);
  if (hit?.mtimeMs === found.mtimeMs) return hit.parsed;
  const result = await readEnds(found)
    .then(found.provider === "claude" ? parseClaude : parseCodex)
    .catch(() => null);
  cache.set(found.file, { mtimeMs: found.mtimeMs, parsed: result });
  return result;
}

async function claudeFiles(): Promise<Found[]> {
  const root = path.join(claudeHome(), "projects");
  const folders = (await list(root)).filter((entry) => entry.isDirectory());
  const files = await Promise.all(
    folders.map(async (folder) => {
      const dir = path.join(root, folder.name);
      const names = (await list(dir)).filter((entry) => /^[0-9a-f-]{36}\.jsonl$/i.test(entry.name));
      return Promise.all(names.map((entry) => describe("claude", entry.name.slice(0, 36), path.join(dir, entry.name))));
    }),
  );
  return files.flat().filter((file) => file !== null);
}

async function codexFiles(): Promise<Found[]> {
  const found: (Found | null)[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    for (const entry of await list(dir)) {
      const full = path.join(dir, entry.name);
      const id = /^rollout-.*?([0-9a-f-]{36})\.jsonl$/i.exec(entry.name)?.[1];
      if (entry.isDirectory() && depth < 3) await walk(full, depth + 1);
      else if (id) found.push(await describe("codex", id, full));
    }
  };
  await walk(path.join(codexHome(), "sessions"), 0);
  return found.filter((file) => file !== null);
}

/** Every saved thread on this computer, newest first. */
export async function findAll(): Promise<Found[]> {
  return (await Promise.all([claudeFiles(), codexFiles()])).flat().sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export async function findThread(provider: Provider, id: string): Promise<Found | null> {
  const files = provider === "claude" ? await claudeFiles() : await codexFiles();
  return files.filter((file) => file.id === id).sort((a, b) => b.size - a.size)[0] ?? null;
}

export async function codexNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const index = await readFile(path.join(codexHome(), "session_index.jsonl"), "utf8").catch(() => "");
  for (const line of index.split("\n")) {
    try {
      const entry = JSON.parse(line) as { id?: string; thread_name?: string };
      if (entry.id && entry.thread_name) names.set(entry.id, entry.thread_name);
    } catch {
      // Blank or half-written line.
    }
  }
  return names;
}

/**
 * The recent threads. `places` says where a thread copied from another computer belongs here,
 * because its own file still names the other computer's folder.
 */
export async function readThreads(
  places: Record<string, { cwd: string; title?: string }>,
  files: Found[],
  helpers: Subagent[],
  now = Date.now(),
): Promise<Thread[]> {
  const names = await codexNames();
  const seen = new Set<string>();
  const threads = await Promise.all(
    files.slice(0, MAX_THREADS).map(async (found): Promise<Thread | null> => {
      const info = await parsed(found);
      if (!info || info.skip) return null;
      const place = places[found.id];
      const cwd = place?.cwd ?? info.cwd;
      const { project, exists } = await projectOf(cwd);
      const mine = helpers.filter((helper) => helper.thread === found.id);
      const subagents = { total: mine.length, active: mine.filter((helper) => helper.state === "working").length };
      const active = now - found.mtimeMs < ACTIVE_MS || subagents.active > 0;
      return {
        provider: found.provider,
        id: found.id,
        title: tidyTitle(names.get(found.id) ?? place?.title ?? info.title),
        cwd,
        hasFolder: exists,
        project,
        lastActivityAt: new Date(found.mtimeMs).toISOString(),
        state: active ? "working" : "idle",
        elsewhere: active,
        request: null,
        subagents,
      };
    }),
  );
  return threads.filter((thread) => thread !== null && !seen.has(thread.id) && !!seen.add(thread.id)) as Thread[];
}
