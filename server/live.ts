import { randomUUID } from "node:crypto";
import type { Answer, Item, Provider, Request } from "./types.ts";

/** A turn this app is running right now. */
export interface Run {
  provider: Provider;
  id: string;
  cwd: string;
  title: string;
  startedAt: number;
  state: "working" | "needs" | "failed" | "idle";
  /** What has happened since the turn began, for a page that opens halfway through. */
  items: Item[];
  requests: { request: Request; answer: (answer: Answer) => void }[];
  stop: () => void;
}

export const runs = new Map<string, Run>();
type Listener = (event: Record<string, unknown>) => void;
const listeners = new Set<Listener>();

export function listen(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function emit(event: Record<string, unknown>): void {
  for (const listener of listeners) listener(event);
}

export function putItem(run: Run, item: Item): void {
  const at = run.items.findIndex((old) => old.id === item.id);
  if (at < 0) run.items.push(item);
  else run.items[at] = item;
  emit({ type: "item", id: run.id, item });
}
export function addText(run: Run, itemId: string, text: string): void {
  const item = run.items.find((old) => old.id === itemId);
  if (!item) return putItem(run, { id: itemId, kind: "text", text });
  item.text += text;
  emit({ type: "delta", id: run.id, itemId, text });
}
export function setState(run: Run, state: Run["state"]): void {
  run.state = state;
  emit({ type: "state", id: run.id, state, request: run.requests[0]?.request ?? null });
}
export function note(run: Run, text: string): void {
  putItem(run, { id: randomUUID(), kind: "note", text });
}

/** Shows a request to the person and waits. Resolves to a no when the turn stops first. */
export function ask(run: Run, request: Request, signal?: AbortSignal): Promise<Answer> {
  return new Promise((resolve) => {
    const answer = (value: Answer) => {
      signal?.removeEventListener("abort", cancel);
      const at = run.requests.indexOf(entry);
      if (at < 0) return;
      run.requests.splice(at, 1);
      setState(run, run.requests.length ? "needs" : "working");
      resolve(value);
    };
    const cancel = () => answer({ allow: false });
    const entry = { request, answer };
    if (signal?.aborted) return resolve({ allow: false });
    signal?.addEventListener("abort", cancel);
    run.requests.push(entry);
    setState(run, "needs");
  });
}

/** When a turn here last wrote to a thread's file, to tell that apart from another app writing to it. */
export const endedAt = new Map<string, number>();

/** Ends a turn. A failed one stays listed until the thread is used again, so it is not missed. */
export function finish(run: Run, failed = false): void {
  endedAt.set(run.id, Date.now());
  for (const { answer } of [...run.requests]) answer({ allow: false });
  if (failed) setState(run, "failed");
  else {
    if (runs.get(run.id) === run) runs.delete(run.id);
    setState(run, "idle");
  }
  emit({ type: "board" });
}
export const isRunning = (id: string) => ["working", "needs"].includes(runs.get(id)?.state ?? "");
