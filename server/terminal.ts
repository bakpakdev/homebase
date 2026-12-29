// Real terminals inside Homebase: Claude, Codex or an ordinary command line, in the folder of a project.
// main.ts only lets the computer itself use them, never a phone or another computer.
import { randomUUID } from "node:crypto";
import { chmod, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import type { IPty } from "node-pty";
import { emit } from "./live.ts";
import { folderName } from "./projects.ts";
import { toolEnv } from "./tools.ts";
import { UserError } from "./types.ts";

export type Run = "claude" | "codex" | "shell";
interface Terminal {
  id: string;
  run: Run;
  cwd: string;
  /** The command it started with, which is what it is called. */
  name: string;
  at: string;
  pty: IPty;
  /** What was on screen, for when you come back to it. */
  text: string;
  open: boolean;
  followers: Set<(event: { text?: string; done?: true }) => void>;
}
const terminals = new Map<string, Terminal>();
const KEEP = 200_000;
const MOST = 12;
const windows = process.platform === "win32";

/** Loaded when the first terminal opens, so Homebase still starts on a computer where it cannot run. */
async function load(): Promise<typeof import("node-pty")> {
  try {
    if (process.platform === "darwin") {
      // The package comes without the right to run this one file.
      const folder = path.dirname(createRequire(import.meta.url).resolve("node-pty/package.json"));
      await chmod(path.join(folder, "prebuilds", `darwin-${process.arch}`, "spawn-helper"), 0o755);
    }
    return await import("node-pty");
  } catch (error) {
    console.error(error);
    throw new UserError("The terminal cannot run on this computer", 500);
  }
}

const find = (id: unknown): Terminal => {
  const terminal = terminals.get(String(id));
  if (!terminal) throw new UserError("That terminal is closed", 404);
  return terminal;
};
const size = (value: unknown, usual: number) => Math.max(2, Math.min(500, Math.round(Number(value)) || usual));

export const listTerminals = () => [...terminals.values()].map(({ id, run, cwd, name, at, open }) => ({ id, run, cwd, name, at, open, folder: folderName(cwd) }));

export async function openTerminal(input: { cwd?: unknown; run?: unknown; command?: unknown; cols?: unknown; rows?: unknown }): Promise<string> {
  if (terminals.size >= MOST) throw new UserError("Close a terminal first");
  const run: Run = input.run === "claude" || input.run === "codex" ? input.run : "shell";
  const command = run === "shell" ? String(input.command ?? "").trim() : run;
  const wanted = String(input.cwd ?? "");
  const cwd = path.isAbsolute(wanted) ? wanted : homedir();
  if (!(await stat(cwd).catch(() => null))?.isDirectory()) throw new UserError("That folder is not on this computer");
  const { spawn } = await load();
  const [shell, args] = windows ? ["powershell.exe", ["-NoLogo"]] : [process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash"), ["-l"]];
  const pty = spawn(shell, args, { name: "xterm-256color", cols: size(input.cols, 100), rows: size(input.rows, 30), cwd, env: toolEnv() });
  const terminal: Terminal = { id: randomUUID(), run, cwd, name: run === "shell" ? command.replace(/\n[^]*/, "").slice(0, 80) : "", at: new Date().toISOString(), pty, text: "", open: true, followers: new Set() };
  terminals.set(terminal.id, terminal);
  pty.onData((text) => {
    terminal.text = (terminal.text + text).slice(-KEEP);
    for (const follow of terminal.followers) follow({ text });
  });
  pty.onExit(() => {
    terminal.open = false;
    emit({ type: "terminals" });
    for (const follow of terminal.followers) follow({ done: true });
  });
  if (command) {
    // Once the command line is there. Before that, the words would show up twice.
    const type = () => { first.dispose(); if (terminal.open) pty.write(`${command}\r`); };
    let timer = setTimeout(type, 3000);
    const first = pty.onData(() => { clearTimeout(timer); timer = setTimeout(type, 150); });
  }
  emit({ type: "terminals" });
  return terminal.id;
}

/** Everything so far, and then what comes. */
export function followTerminal(id: unknown, follow: (event: { text?: string; done?: true }) => void): () => void {
  const terminal = find(id);
  follow({ text: terminal.text });
  if (!terminal.open) follow({ done: true });
  terminal.followers.add(follow);
  return () => terminal.followers.delete(follow);
}
export function writeTerminal(id: unknown, text: unknown): void {
  const terminal = find(id);
  if (terminal.open) terminal.pty.write(String(text ?? ""));
}
export function sizeTerminal(id: unknown, cols: unknown, rows: unknown): void {
  const terminal = find(id);
  if (terminal.open) terminal.pty.resize(size(cols, 100), size(rows, 30));
}
export function closeTerminal(id: unknown): void {
  const terminal = find(id);
  terminals.delete(terminal.id);
  if (terminal.open) terminal.pty.kill();
  emit({ type: "terminals" });
}
export const closeTerminals = () => { for (const id of [...terminals.keys()]) closeTerminal(id); };
