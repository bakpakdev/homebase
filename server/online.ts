import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DATA } from "./store.ts";
import { toolEnv } from "./tools.ts";
import type { OnlineHelper, Project } from "./types.ts";

/** The plugin in `online/` writes to this branch when a helper in an online thread starts or finishes. */
const BRANCH = "homebase-helpers";
/** A helper that works says so every 3 minutes. One step can take longer, but a thread that is cut off says nothing more. */
const LOST_MS = 12 * 60_000;
const COPY = path.join(DATA, "online.git");
const execute = promisify(execFile);

async function git(...words: string[]): Promise<string> {
  const { stdout } = await execute("git", words, { cwd: DATA, timeout: 30_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    env: { ...toolEnv(), GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" } });
  return stdout;
}

/** What one report says. Anyone who can write to the project can write these, so nothing in it is trusted. */
export function readReport(id: string, text: string, project: string, now: number): OnlineHelper | null {
  let said: Record<string, unknown>;
  try { said = JSON.parse(text); } catch { return null; }
  const { kind, state, started, at } = said ?? {};
  if (typeof kind !== "string" || !kind || typeof started !== "number" || typeof at !== "number" || !(started > 0 && at > 0 && at * 1000 < now + 86_400_000)) return null;
  return {
    id: `online-${id}`, provider: "claude", kind: kind.slice(0, 80), project,
    state: state === "working" && now - at * 1000 < LOST_MS ? "working" : "done",
    startedAt: new Date(started * 1000).toISOString(), lastAt: new Date(at * 1000).toISOString(),
  };
}

const seen = new Map<string, { commit: string; files: [string, string][] }>();

/** Asks the project's own Git address, with the sign-in Git already has. Your copy of the project is not touched. */
async function readProject({ key, root }: Project): Promise<OnlineHelper[]> {
  const address = (await git("-C", root, "remote", "get-url", "origin")).trim();
  const commit = (await git("ls-remote", "--", address, `refs/heads/${BRANCH}`)).split(/\s/)[0] ?? "";
  if (!commit) { seen.delete(key); return []; }
  if (seen.get(key)?.commit !== commit) {
    if (!(await stat(COPY).catch(() => null))) { await mkdir(DATA, { recursive: true }); await git("init", "--quiet", "--bare", COPY); }
    await git("-C", COPY, "fetch", "--quiet", "--no-tags", "--depth=1", "--no-write-fetch-head", "--", address, `+refs/heads/${BRANCH}:refs/homebase/${createHash("sha256").update(key).digest("hex")}`);
    const names = (await git("-C", COPY, "ls-tree", "--name-only", commit)).split("\n").filter((name) => /^[0-9a-f]{20}\.json$/.test(name)).slice(0, 100);
    const files = await Promise.all(names.map(async (name): Promise<[string, string]> => [name.slice(0, -5), await git("-C", COPY, "show", `${commit}:${name}`)]));
    seen.set(key, { commit, files });
  }
  const now = Date.now();
  return seen.get(key)!.files.map(([id, text]) => readReport(id, text, key, now)).filter((helper) => helper !== null);
}

/** One project after the other. `problem` is about the last one that could not be read. */
export async function readOnline(projects: Project[], before: OnlineHelper[]): Promise<{ items: OnlineHelper[]; problem: string }> {
  const items: OnlineHelper[] = [];
  let problem = "";
  for (const project of projects)
    try { items.push(...(await readProject(project))); } catch (error) {
      console.error(`Online helpers of ${project.name}: ${(error as Error).message}`);
      problem = `Could not look at ${project.name} on GitHub. Check that Git is signed in on this computer`;
      items.push(...before.filter((item) => item.project === project.key));
    }
  return { items, problem };
}
