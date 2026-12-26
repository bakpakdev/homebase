import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { claudeHome, codexHome } from "./threads.ts";

const MAX_CHARS = 20_000;
export interface MemoryFile {
  name: string;
  path: string;
  text: string;
}

async function load(name: string, file: string): Promise<MemoryFile | null> {
  const text = await readFile(file, "utf8").catch(() => null);
  if (!text?.trim()) return null;
  return { name, path: file, text: text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n\n(cut here)` : text };
}

/** Claude names a project's folder after its path, with every other character turned into a dash. */
export function claudeFolder(root: string): string {
  const name = root.replace(/[^a-zA-Z0-9]/g, "-");
  if (name.length <= 200) return name;
  let hash = 0;
  for (let i = 0; i < root.length; i++) hash = ((hash << 5) - hash + root.charCodeAt(i)) | 0;
  return `${name.slice(0, 200)}-${Math.abs(hash).toString(36)}`;
}
export const claudeProjectDir = (root: string) => path.join(claudeHome(), "projects", claudeFolder(root));

/** What Claude and Codex remember about a project on this computer. Reads fixed names only. */
export async function readMemory(root: string): Promise<MemoryFile[]> {
  const memoryDir = path.join(claudeProjectDir(root), "memory");
  const notes = (await readdir(memoryDir).catch(() => []))
    .filter((name) => name.endsWith(".md"))
    .sort((a, b) => Number(b === "MEMORY.md") - Number(a === "MEMORY.md") || a.localeCompare(b));
  const files = await Promise.all([
    load("Project rules for Claude", path.join(root, "CLAUDE.md")),
    load("Project rules for Codex", path.join(root, "AGENTS.md")),
    ...notes.map((name) => load(`Claude memory: ${name}`, path.join(memoryDir, name))),
    load("Your rules for Claude", path.join(claudeHome(), "CLAUDE.md")),
    load("Your rules for Codex", path.join(codexHome(), "AGENTS.md")),
    load("Codex memory", path.join(codexHome(), "memories", "MEMORY.md")),
  ]);
  return files.filter((file) => file !== null);
}
