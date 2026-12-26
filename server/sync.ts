import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { appendFile, copyFile, mkdir, open, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { codexAccount } from "./codex.ts";
import { emit, isRunning } from "./live.ts";
import { claudeFolder, claudeProjectDir } from "./memory.ts";
import { projectOf } from "./projects.ts";
import { config, DATA, readJson, writeJson } from "./store.ts";
import { claudeHome, codexHome, codexNames, findAll, findThread, list, parsed, type Found } from "./threads.ts";
import { claudeAccount } from "./tools.ts";
import { UserError, type Provider } from "./types.ts";

/**
 * Copies threads and memory between your computers when both use the same Claude or Codex account.
 *
 * Threads only ever grow, so one rule keeps them safe: a file is added when missing, and extended
 * when what is here is exactly the beginning of what is there. Anything else means the thread was
 * continued in both places, and then nothing is touched. Files are never deleted.
 */

/** Let a thread settle, so a half-written answer is not copied. */
const QUIET_MS = 20_000;
const CHUNK = 8 * 1024 * 1024;

export interface SyncThread {
  provider: Provider;
  id: string;
  title: string;
  cwd: string;
  /** The folder relative to the home folder, with forward slashes, or null when outside it. */
  homePath: string | null;
  projectKey: string;
  /** Where in the project the thread ran, with forward slashes. */
  inside: string;
  files: { path: string; size: number; at: number }[];
}
export interface SyncMemory {
  scope: "claude" | "codex" | "project";
  name: string;
  projectKey: string;
  homePath: string | null;
  text: string;
  at: number;
}
export interface SyncIndex {
  accounts: Record<Provider, { id: string; email: string } | null>;
  threads: SyncThread[];
  memory: SyncMemory[];
}

interface State {
  /** Where threads from another computer were put here. */
  places: Record<string, { cwd: string; title?: string }>;
  /** The last text of each memory file that every computer had. */
  memory: Record<string, string>;
}
const state: State = { places: {}, memory: {}, ...readJson<Partial<State>>("sync.json") };
export const places = state.places;

export interface SyncStatus {
  at: string | null;
  running: boolean;
  copied: number;
  /** Threads continued on both computers, which stay separate. */
  split: string[];
  message: string | null;
}
export const status: Record<string, SyncStatus> = {};

const slashes = (value: string) => value.replaceAll("\\", "/");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function homePath(cwd: string): string | null {
  const relative = path.relative(homedir(), cwd);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? slashes(relative) : null;
}

export async function accounts(): Promise<SyncIndex["accounts"]> {
  const [claude, codex] = await Promise.all([claudeAccount(), codexAccount().catch(() => null)]);
  return { claude, codex };
}

/** A thread's own file plus the files of its subagents and long tool answers. */
async function filesOf(found: Found): Promise<SyncThread["files"]> {
  const files = [{ path: path.basename(found.file), size: found.size, at: found.mtimeMs }];
  if (found.provider === "codex") return files;
  for (const folder of ["subagents", "tool-results"])
    for (const entry of await list(path.join(path.dirname(found.file), found.id, folder))) {
      if (!entry.isFile()) continue;
      const info = await stat(path.join(path.dirname(found.file), found.id, folder, entry.name)).catch(() => null);
      if (info) files.push({ path: `${found.id}/${folder}/${entry.name}`, size: info.size, at: info.mtimeMs });
    }
  return files;
}

async function memoryHere(): Promise<(SyncMemory & { file: string })[]> {
  const result: (SyncMemory & { file: string })[] = [];
  const add = async (file: string, about: Omit<SyncMemory, "text" | "at">) => {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || info.size > 1024 * 1024) return;
    result.push({ ...about, file, at: info.mtimeMs, text: await readFile(file, "utf8") });
  };
  const everywhere = { projectKey: "", homePath: null };
  await add(path.join(claudeHome(), "CLAUDE.md"), { scope: "claude", name: "CLAUDE.md", ...everywhere });
  await add(path.join(codexHome(), "AGENTS.md"), { scope: "codex", name: "AGENTS.md", ...everywhere });
  const roots = new Map<string, string>();
  for (const found of await findAll()) {
    const info = found.provider === "claude" ? await parsed(found) : null;
    if (!info) continue;
    const { project } = await projectOf(state.places[found.id]?.cwd ?? info.cwd);
    roots.set(project.root, project.key);
  }
  for (const [root, projectKey] of roots) {
    const dir = path.join(claudeProjectDir(root), "memory");
    for (const entry of await list(dir))
      if (entry.isFile() && entry.name.endsWith(".md"))
        await add(path.join(dir, entry.name), { scope: "project", name: entry.name, projectKey, homePath: homePath(root) });
  }
  return result;
}

export async function readIndex(): Promise<SyncIndex> {
  const [who, found, names, memory] = await Promise.all([accounts(), findAll(), codexNames(), memoryHere()]);
  const threads: SyncThread[] = [];
  for (const item of found) {
    if (!who[item.provider] || isRunning(item.id) || Date.now() - item.mtimeMs < QUIET_MS) continue;
    const info = await parsed(item);
    if (!info) continue;
    const cwd = state.places[item.id]?.cwd ?? info.cwd;
    const { project } = await projectOf(cwd);
    threads.push({
      provider: item.provider,
      id: item.id,
      title: names.get(item.id) ?? info.title,
      cwd,
      homePath: homePath(cwd),
      projectKey: project.key,
      inside: slashes(path.relative(project.root, cwd)),
      files: await filesOf(item),
    });
  }
  return { accounts: who, threads, memory: memory.map(({ file: _file, ...rest }) => rest) };
}

const FILE = {
  claude: /^(?:[0-9a-f-]{36}\.jsonl|[0-9a-f-]{36}\/(?:subagents|tool-results)\/[\w][\w. -]*)$/i,
  codex: /^rollout-[\w.-]*[0-9a-f-]{36}\.jsonl$/i,
};
/** Only a thread's own files can be named, whatever the other computer asks for or sends. */
export function isThreadFile(provider: Provider, id: string, name: string): boolean {
  return /^[0-9a-f-]{36}$/i.test(id) && FILE[provider].test(name) && name.includes(id) && !name.includes("..");
}

async function localFile(provider: Provider, id: string, name: string): Promise<string> {
  if (!isThreadFile(provider, id, name)) throw new UserError("Not a thread file");
  const found = await findThread(provider, id);
  if (!found) throw new UserError("No such thread", 404);
  return provider === "codex" ? found.file : path.join(path.dirname(found.file), name);
}

async function hashStart(file: string, length: number): Promise<string> {
  const hash = createHash("sha256");
  if (length > 0) for await (const chunk of createReadStream(file, { end: length - 1 })) hash.update(chunk);
  return hash.digest("hex");
}

export async function serveHash(provider: Provider, id: string, name: string, length: number): Promise<string> {
  return hashStart(await localFile(provider, id, name), length);
}
export async function serveChunk(provider: Provider, id: string, name: string, start: number): Promise<Buffer> {
  const handle = await open(await localFile(provider, id, name), "r");
  try {
    const buffer = Buffer.alloc(CHUNK);
    const { bytesRead } = await handle.read(buffer, 0, CHUNK, start);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** How this computer reaches another one. */
export interface Remote {
  id: string;
  name: string;
  index: () => Promise<SyncIndex>;
  hash: (thread: SyncThread, name: string, length: number) => Promise<string>;
  chunk: (thread: SyncThread, name: string, start: number) => Promise<Buffer>;
}

/** A folder inside the home folder, whatever the other computer sent. */
const underHome = (relative: string) =>
  path.join(homedir(), ...slashes(relative).split("/").filter((part) => part && part !== ".."));

/** The same project's folder here: matched by Git address or name, else the same spot in the home folder. */
async function placeFor(thread: SyncThread, roots: Map<string, string>): Promise<string> {
  const root = roots.get(thread.projectKey);
  if (root) return path.join(root, ...thread.inside.split("/").filter((part) => part && part !== ".."));
  return underHome(thread.homePath ?? `Homebase projects/${slashes(thread.cwd).split("/").pop()}`);
}

async function download(remote: Remote, thread: SyncThread, name: string, target: string, from: number, size: number) {
  const part = `${target}.homebase-part`;
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(part, "");
  try {
    let at = from;
    while (at < size) {
      const chunk = (await remote.chunk(thread, name, at)).subarray(0, size - at);
      if (!chunk.length) throw new Error("The file ended early");
      await appendFile(part, chunk);
      at += chunk.length;
    }
    if (from === 0) return void (await rename(part, target));
    // Someone may have used the thread while this was downloading.
    if ((await stat(target)).size !== from) return;
    await appendFile(target, await readFile(part));
  } finally {
    await rm(part, { force: true });
  }
}

async function takeThread(remote: Remote, thread: SyncThread, roots: Map<string, string>, here: Map<string, Found>) {
  const main = thread.files.find((file) => !file.path.includes("/"));
  if (!main || !thread.files.every((file) => isThreadFile(thread.provider, thread.id, file.path))) return "skip";
  const found = here.get(thread.id);
  const place = state.places[thread.id];
  if (place && place.title !== thread.title) {
    place.title = thread.title;
    writeJson("sync.json", state);
  }
  let folder: string;
  if (found) {
    if (isRunning(thread.id) || Date.now() - found.mtimeMs < QUIET_MS) return "skip";
    if (found.size > main.size) return "same";
    if (found.size > 0 && (await hashStart(found.file, found.size)) !== (await remote.hash(thread, main.path, found.size)))
      return "split";
    folder = path.dirname(found.file);
  } else {
    const cwd = await placeFor(thread, roots);
    state.places[thread.id] = { cwd, title: thread.title };
    writeJson("sync.json", state);
    const day = /^rollout-(\d{4})-(\d{2})-(\d{2})/.exec(main.path);
    if (thread.provider === "codex" && !day) return "skip";
    folder =
      thread.provider === "claude"
        ? claudeProjectDir(cwd)
        : path.join(codexHome(), "sessions", day![1]!, day![2]!, day![3]!);
  }
  let changed = false;
  // The main file goes last, so a thread only shows up once its other files are here.
  for (const file of [...thread.files.filter((item) => item !== main), main]) {
    const target = file === main && found ? found.file : path.join(folder, ...file.path.split("/"));
    const size = (await stat(target).catch(() => null))?.size ?? 0;
    if (size >= file.size) continue;
    if (size > 0 && file !== main && (await hashStart(target, size)) !== (await remote.hash(thread, file.path, size))) continue;
    await download(remote, thread, file.path, target, size, file.size);
    await utimes(target, new Date(file.at), new Date(file.at));
    changed = true;
  }
  return changed ? "copied" : "same";
}

/** Both sides' lines, the newer file first. Each computer works out the same answer by itself. */
export function mergeText(newer: string, older: string): string {
  const have = new Set(newer.split("\n").map((line) => line.trim()));
  const extra = older.split("\n").filter((line) => line.trim() && !have.has(line.trim()));
  return extra.length ? `${newer.replace(/\n+$/, "")}\n${extra.join("\n")}\n` : newer;
}

/** What a memory file should say here, or null to leave it alone. `base` is the hash both sides last agreed on. */
export function chooseText(
  mine: { text: string; at: number } | null,
  theirs: { text: string; at: number },
  base: string | undefined,
): string | null {
  if (!mine) return base === undefined ? theirs.text : null; // Known before and gone now: it was deleted here.
  if (mine.text === theirs.text || sha(theirs.text) === base) return null;
  if (sha(mine.text) === base) return theirs.text;
  const newerIsMine = mine.at > theirs.at || (mine.at === theirs.at && mine.text > theirs.text);
  const merged = newerIsMine ? mergeText(mine.text, theirs.text) : mergeText(theirs.text, mine.text);
  return merged === mine.text ? null : merged;
}

async function takeMemory(theirs: SyncMemory[], shared: Record<Provider, boolean>, roots: Map<string, string>) {
  const mine = await memoryHere();
  let copied = 0;
  for (const item of theirs) {
    if (!shared[item.scope === "codex" ? "codex" : "claude"]) continue;
    if (!/^[\w][\w. -]*\.md$/.test(item.name) || typeof item.text !== "string") continue;
    const key = `${item.scope}:${item.projectKey}:${item.name}`;
    const local = mine.find((m) => m.scope === item.scope && m.projectKey === item.projectKey && m.name === item.name);
    let file = local?.file;
    if (!file) {
      if (item.scope === "claude") file = path.join(claudeHome(), "CLAUDE.md");
      else if (item.scope === "codex") file = path.join(codexHome(), "AGENTS.md");
      else {
        const root = roots.get(item.projectKey) ?? (item.homePath && underHome(item.homePath));
        if (!root) continue;
        file = path.join(claudeProjectDir(root), "memory", item.name);
      }
    }
    const next = chooseText(local ?? null, item, state.memory[key]);
    if (next !== null) {
      if (local) {
        const kept = path.join(DATA, "backups", `${Date.now()}-${claudeFolder(key).slice(-80)}`);
        await mkdir(path.dirname(kept), { recursive: true });
        await copyFile(local.file, kept);
      }
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(`${file}.homebase-part`, next);
      await rename(`${file}.homebase-part`, file);
      copied += 1;
    }
    const now = next ?? local?.text;
    if (now === item.text) state.memory[key] = sha(item.text);
  }
  writeJson("sync.json", state);
  return copied;
}

let busy = false;

/** Brings over what the other computer has and this one does not. */
export async function pull(remote: Remote): Promise<void> {
  if (busy || !config.sync) return;
  busy = true;
  const now: SyncStatus = (status[remote.id] ??= { at: null, running: false, copied: 0, split: [], message: null });
  now.running = true;
  try {
    const [index, who, files] = await Promise.all([remote.index(), accounts(), findAll()]);
    const same = (provider: Provider) => !!who[provider] && who[provider]?.id === index.accounts[provider]?.id;
    const shared = { claude: same("claude"), codex: same("codex") };
    const different = (["claude", "codex"] as const).filter(
      (provider) => who[provider] && index.accounts[provider] && !shared[provider],
    );
    now.message = different.length
      ? `${different.map((p) => (p === "claude" ? "Claude" : "Codex")).join(" and ")} uses a different account on ${remote.name}, so those threads are not copied`
      : null;

    const roots = new Map<string, string>();
    for (const found of files) {
      const info = await parsed(found);
      if (!info) continue;
      const { project, exists } = await projectOf(state.places[found.id]?.cwd ?? info.cwd);
      if (exists && !roots.has(project.key)) roots.set(project.key, project.root);
    }
    const here = new Map(files.map((found) => [found.id, found]));
    const split: string[] = [];
    let copied = await takeMemory(index.memory, shared, roots);
    for (const thread of index.threads) {
      if (!shared[thread.provider]) continue;
      const result = await takeThread(remote, thread, roots, here).catch((error) => {
        console.error(`Could not copy a thread: ${error instanceof Error ? error.message : error}`);
        return "skip";
      });
      if (result === "split") split.push(thread.id);
      if (result === "copied") copied += 1;
    }
    now.split = split;
    now.copied += copied;
    now.at = new Date().toISOString();
    if (copied) emit({ type: "board" });
  } finally {
    now.running = false;
    busy = false;
  }
}
