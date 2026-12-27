import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { claudeHome, codexHome, list } from "./threads.ts";
import type { Made, Provider, Thread } from "./types.ts";

/** Subagents you made yourself. Claude keeps each in a Markdown file, Codex in a TOML file. They are only read here. */
type File = Pick<Made, "name" | "about">;

/** The two fields that matter, out of the lines between `---`. */
export function readClaudeAgent(text: string): File | null {
  const lines = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]?.split(/\r?\n/);
  const field = (name: string): string => {
    const at = lines?.findIndex((line) => line.startsWith(`${name}:`)) ?? -1;
    if (!lines || at < 0) return "";
    const first = lines[at]!.slice(name.length + 1).trim();
    const more = lines.slice(at + 1);
    const end = more.findIndex((line) => line.trim() && !/^\s/.test(line));
    const rest = more.slice(0, end < 0 ? undefined : end).map((line) => line.trim());
    const whole = [/^[|>][+-]?\d?$/.test(first) ? "" : first, ...rest].filter(Boolean).join(" ");
    return whole.replace(/^(["'])([\s\S]*)\1$/, "$2").replace(/\\n/g, " ").replace(/\\"/g, '"');
  };
  return file(field("name"), field("description"));
}

export function readCodexAgent(text: string): File | null {
  // The instructions can hold anything, so they are taken out before looking for the names.
  const long = /^[ \t]*([\w-]+)[ \t]*=[ \t]*("""|''')([\s\S]*?)\2/gm;
  const fields: Record<string, string> = {};
  for (const [, name, , value] of text.matchAll(long)) fields[name!] ??= value!;
  for (const [, name, , value] of text.replace(long, "").split(/^[ \t]*\[/m)[0]!.matchAll(/^[ \t]*([\w-]+)[ \t]*=[ \t]*(["'])(.*?)(?<!\\)\2/gm)) fields[name!] ??= value!;
  return file(fields.name ?? "", (fields.description ?? "").replace(/\\n/g, " ").replace(/\\"/g, '"'));
}

const file = (name: string, about: string): File | null =>
  name.trim() ? { name: name.trim().slice(0, 100), about: about.replace(/\s+/g, " ").trim().slice(0, 400) } : null;

const cache = new Map<string, { mtimeMs: number; found: File | null }>();
async function readOne(provider: Provider, full: string): Promise<File | null> {
  const info = await stat(full).catch(() => null);
  if (!info?.isFile() || info.size > 1_000_000) return null;
  const hit = cache.get(full);
  if (hit?.mtimeMs === info.mtimeMs) return hit.found;
  const text = await readFile(full, "utf8").catch(() => "");
  const found = provider === "claude" ? readClaudeAgent(text) : readCodexAgent(text);
  cache.set(full, { mtimeMs: info.mtimeMs, found });
  return found;
}

async function readFolder(provider: Provider, dir: string, project: string | null): Promise<Made[]> {
  // Claude also looks in the folders inside.
  const names = provider === "claude"
    ? (await readdir(dir, { recursive: true }).catch(() => [])).filter((name) => name.endsWith(".md"))
    : (await list(dir)).map((entry) => entry.name).filter((name) => name.endsWith(".toml"));
  const files = await Promise.all(names.slice(0, 200).map((name) => readOne(provider, path.join(dir, name))));
  return files.flatMap((found) => (found ? [{ ...found, provider, project }] : []));
}

/** From where a thread works up to the top of its project, which is how Claude looks for them too. */
function foldersOf({ cwd, project }: Pick<Thread, "cwd" | "project">): string[] {
  const folders = [cwd];
  const inside = path.relative(project.root, cwd);
  if (inside && !inside.startsWith("..") && !path.isAbsolute(inside))
    for (let dir = path.dirname(cwd); dir !== project.root && dir !== path.dirname(dir); dir = path.dirname(dir)) folders.push(dir);
  return [...folders, project.root];
}

/** The ones for all projects, and those of every project that has a thread here. */
export async function readMade(threads: Pick<Thread, "cwd" | "project" | "hasFolder">[]): Promise<Made[]> {
  const homes = { claude: path.join(claudeHome(), "agents"), codex: path.join(codexHome(), "agents") };
  const places = new Map<string, { provider: Provider; dir: string; project: string | null }>();
  for (const provider of ["claude", "codex"] as const) places.set(homes[provider], { provider, dir: homes[provider], project: null });
  for (const thread of threads) {
    if (!thread.hasFolder) continue;
    for (const folder of foldersOf(thread))
      for (const provider of ["claude", "codex"] as const) {
        const dir = path.join(folder, `.${provider}`, "agents");
        if (!places.has(dir)) places.set(dir, { provider, dir, project: thread.project.key });
      }
  }
  const all = (await Promise.all([...places.values()].map(({ provider, dir, project }) => readFolder(provider, dir, project)))).flat();
  const byName = new Map(all.map((made) => [`${made.provider} ${made.project} ${made.name}`, made]));
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
