import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Project } from "./types.ts";

const cache = new Map<string, { at: number; project: Project; exists: boolean }>();
const KEEP_MS = 60_000;

/** `git@github.com:me/app.git` and `https://github.com/me/app` are the same project. */
export function remoteKey(url: string): string {
  return url
    .trim()
    .replace(/^[a-z+]+:\/\//i, "")
    .replace(/^[^@/]+@/, "")
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
}

export function originOf(gitConfig: string): string | null {
  const section = /\[remote "origin"\]([^[]*)/.exec(gitConfig)?.[1];
  return /^\s*url\s*=\s*(.+)$/m.exec(section ?? "")?.[1]?.trim() ?? null;
}

/** Handles paths from the other computer too, so it splits on both kinds of slash. */
export function folderName(cwd: string): string {
  return cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || cwd;
}

/** Claude and Codex often work in a second copy of a project. That is still the same project. */
async function mainFolder(cwd: string): Promise<string> {
  const inside = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/]/.exec(cwd);
  if (inside) return inside[1]!;
  const link = await readFile(path.join(cwd, ".git"), "utf8").catch(() => "");
  return /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(link)?.[1] ?? cwd;
}

export async function projectOf(cwd: string): Promise<{ project: Project; exists: boolean }> {
  const hit = cache.get(cwd);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit;
  const isFolder = async (folder: string) => (await stat(folder).catch(() => null))?.isDirectory() ?? false;
  const exists = await isFolder(cwd);
  const main = await mainFolder(cwd);
  let root = main;
  let key = "";
  if (await isFolder(main)) {
    for (let dir = main; ; dir = path.dirname(dir)) {
      if (await stat(path.join(dir, ".git")).catch(() => null)) {
        root = await mainFolder(dir);
        const origin = originOf(await readFile(path.join(root, ".git", "config"), "utf8").catch(() => ""));
        if (origin) key = `git:${remoteKey(origin)}`;
        break;
      }
      if (path.dirname(dir) === dir) break;
    }
  }
  const name = folderName(root);
  const found = { at: Date.now(), exists, project: { key: key || `name:${name.toLowerCase()}`, name, root } };
  cache.set(cwd, found);
  return found;
}
