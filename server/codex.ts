import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { addText, ask, emit, finish, note, putItem, runs, setState, type Run } from "./live.ts";
import { readJson, writeJson } from "./store.ts";
import { findThread, isTyped, tidyTitle } from "./threads.ts";
import { findTool, toolEnv, withUsual } from "./tools.ts";
import { UserError, type Item, type Model, type Request, type SendOptions } from "./types.ts";

type Json = Record<string, any>;

/** One `codex app-server`, the same door the Codex desktop app uses. Started when first needed. */
class Codex {
  private next = 1;
  private waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private child: ChildProcess;
  readonly ready: Promise<unknown>;
  dead = false;

  constructor(command: string) {
    this.child = spawn(command, ["app-server"], {
      stdio: ["pipe", "pipe", "ignore"],
      env: toolEnv(),
      windowsHide: true,
    });
    createInterface({ input: this.child.stdout! }).on("line", (line) => {
      let message: Json;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.method && message.id !== undefined) void this.serve(message);
      else if (message.method) onNotice(message.method, message.params ?? {});
      else {
        const call = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.error) call?.reject(new UserError(message.error.message ?? "Codex said no", 502));
        else call?.resolve(message.result);
      }
    });
    this.child.stdin!.on("error", () => {});
    const end = () => {
      if (this.dead) return;
      this.dead = true;
      for (const call of this.waiting.values()) call.reject(new UserError("Codex stopped", 502));
      this.waiting.clear();
      for (const run of [...runs.values()])
        if (run.provider === "codex" && run.state !== "failed") {
          note(run, "Codex stopped");
          finish(run, true);
        }
    };
    this.child.on("exit", end);
    this.child.on("error", end);
    this.ready = this.call("initialize", {
      clientInfo: { name: "homebase", title: "Homebase", version: "1.0.0" },
      capabilities: { experimentalApi: true, requestAttestation: false },
    }).then(() => this.write({ method: "initialized" }));
  }

  private write(message: Json) {
    this.child.stdin!.write(`${JSON.stringify(message)}\n`);
  }
  call(method: string, params: Json, timeout = 60_000): Promise<any> {
    if (this.dead) return Promise.reject(new UserError("Codex stopped", 502));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new UserError("Codex did not answer", 504));
      }, timeout);
      const settle = <T>(done: (value: T) => void) => (value: T) => {
        clearTimeout(timer);
        done(value);
      };
      this.waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
      this.write({ id, method, params });
    });
  }
  private async serve(message: Json) {
    const result = await onRequest(message.method, message.params ?? {}).catch(() => null);
    if (this.dead) return;
    if (result) this.write({ id: message.id, result });
    else this.write({ id: message.id, error: { code: -32601, message: "Homebase cannot answer this" } });
  }
  stop() {
    this.child.kill();
  }
}

let server: Codex | null = null;
export async function codex(): Promise<Codex> {
  if (!server || server.dead) {
    const command = await findTool("codex");
    if (!command) throw new UserError("Codex is not installed on this computer", 503);
    if (!server || server.dead) server = new Codex(command);
  }
  await server.ready;
  return server;
}
export const stopCodex = () => server?.stop();

const plain = (command: string) => /^(?:\S*\/)?(?:bash|sh|zsh) -l?c (['"])([\s\S]*)\1$/.exec(command)?.[2] ?? command;

/** Turns one Codex item into a row on the page, or null for the ones with nothing to show. */
export function readItem(item: Json): Item | null {
  const status = ["failed", "declined"].includes(item.status) ? "failed" : item.status === "inProgress" ? "running" : "done";
  const tool = (title: string, text = ""): Item => ({ id: item.id, kind: "tool", title, text, status });
  switch (item.type) {
    case "userMessage": {
      const text = (item.content as Json[])
        .map((part) => part.text ?? part.path ?? "")
        .filter((part) => isTyped(part))
        .join("\n");
      return text ? { id: item.id, kind: "user", text } : null;
    }
    case "agentMessage":
    case "plan":
      return { id: item.id, kind: "text", text: item.text };
    case "commandExecution":
      return tool("Run a command", [plain(item.command), item.aggregatedOutput?.slice(-4000)].filter(Boolean).join("\n\n"));
    case "fileChange":
      return tool(
        `Edit ${(item.changes as Json[]).map((change) => change.path).join(", ")}`,
        (item.changes as Json[]).map((change) => change.diff).join("\n").slice(0, 8000),
      );
    case "mcpToolCall":
      return tool(`${item.server}: ${item.tool}`, JSON.stringify(item.arguments ?? {}, null, 2).slice(0, 4000));
    case "webSearch":
      return tool(`Search the web for ${item.query ?? "something"}`);
    case "collabAgentToolCall":
      return tool("Subagent", item.prompt ?? "");
    case "contextCompaction":
      return { id: item.id, kind: "note", text: "Codex shortened the earlier part of this thread" };
    default:
      return null;
  }
}

function onNotice(method: string, params: Json): void {
  if (method === "account/rateLimits/updated") return emit({ type: "board" });
  const run = runs.get(params.threadId);
  if (!run || run.provider !== "codex") return;
  if (method === "turn/started") turns.set(run.id, params.turn.id);
  else if (method === "item/agentMessage/delta") addText(run, params.itemId, params.delta);
  else if (method === "item/started" || method === "item/completed") {
    const item = readItem(params.item);
    // The person's own message is already on the page.
    if (item && item.kind !== "user" && (item.kind !== "text" || method === "item/completed")) putItem(run, item);
  } else if (method === "error" && !params.willRetry) note(run, params.error?.message ?? "Codex had a problem");
  else if (method === "turn/completed") {
    turns.delete(run.id);
    const failed = params.turn.status === "failed";
    if (failed && params.turn.error && !run.items.some((item) => item.text === params.turn.error.message))
      note(run, params.turn.error.message);
    finish(run, failed);
    // Lets go of the thread, so the desktop app is free to carry it on.
    void server?.call("thread/unsubscribe", { threadId: run.id }).catch(() => {});
  }
}
const turns = new Map<string, string>();

async function onRequest(method: string, params: Json): Promise<Json | null> {
  const run = runs.get(params.threadId);
  if (!run) return null;
  const id = randomUUID();
  if (method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval") {
    const command = method.includes("command");
    const change = run.items.find((item) => item.id === params.itemId);
    const request: Request = {
      id,
      kind: "allow",
      title: command ? (params.reason ?? "Run a command") : (change?.title ?? "Edit files"),
      detail: command ? plain(params.command ?? "") : (change?.text ?? params.reason ?? ""),
    };
    return { decision: (await ask(run, request)).allow ? "accept" : "decline" };
  }
  if (method === "item/tool/requestUserInput") {
    const questions = params.questions as Json[];
    const answer = await ask(run, {
      id,
      kind: "question",
      title: "Codex has a question",
      detail: "",
      questions: questions.map((item) => ({
        id: item.id,
        text: item.question,
        many: false,
        options: (item.options ?? []).map((o: Json) => ({ label: o.label, detail: o.description ?? "" })),
      })),
    });
    const given = answer.answers ?? {};
    return { answers: Object.fromEntries(Object.entries(given).map(([key, value]) => [key, { answers: [value] }])) };
  }
  if (method === "item/permissions/requestApproval") {
    const request: Request = {
      id,
      kind: "allow",
      title: params.reason ?? "Give Codex more access",
      detail: JSON.stringify(params.permissions, null, 2),
    };
    const { allow } = await ask(run, request);
    return { permissions: allow ? params.permissions : {}, scope: "turn" };
  }
  return null;
}

const access = (mode: SendOptions["mode"]) =>
  mode === "ask"
    ? {} // Whatever the person set up in Codex itself.
    : { approvalPolicy: "on-request", sandbox: mode === "plan" ? "read-only" : "workspace-write" };

export async function sendCodex(options: SendOptions): Promise<string> {
  const app = await codex();
  const input: Json[] = [];
  const images = options.files.filter((file) => /\.(png|jpe?g|gif|webp)$/i.test(file));
  const others = options.files.filter((file) => !images.includes(file));
  const text = others.length ? `${options.text}\n\nFiles for you:\n${others.join("\n")}` : options.text;
  input.push({ type: "text", text, text_elements: [] });
  for (const image of images) input.push({ type: "localImage", path: image });

  const busy = options.id ? turns.get(options.id) : undefined;
  if (busy && options.id) {
    await app.call("turn/steer", { threadId: options.id, expectedTurnId: busy, input });
    putItem(runs.get(options.id)!, { id: randomUUID(), kind: "user", text });
    return options.id;
  }
  if (!(await stat(options.cwd).catch(() => null))?.isDirectory())
    throw new UserError(`This project's folder is not on this computer yet: ${options.cwd}`);
  const setup = { cwd: options.cwd, ...access(options.mode), ...(options.model ? { model: options.model } : {}) };
  const opened = options.id
    ? await app.call("thread/resume", { threadId: options.id, ...setup })
    : await app.call("thread/start", setup);
  const id: string = opened.thread.id;
  const run: Run = {
    provider: "codex",
    id,
    cwd: options.cwd,
    title: tidyTitle(options.text),
    startedAt: Date.now(),
    state: "working",
    items: [],
    requests: [],
    stop: () => {
      const turnId = turns.get(id);
      if (turnId) void app.call("turn/interrupt", { threadId: id, turnId }).catch(() => {});
    },
  };
  runs.set(id, run);
  putItem(run, { id: randomUUID(), kind: "user", text });
  setState(run, "working");
  try {
    const { turn } = await app.call("turn/start", { threadId: id, input, ...(options.effort ? { effort: options.effort } : {}) });
    if (run.state !== "idle" && turn?.id && !turns.has(id) && runs.get(id) === run) turns.set(id, turn.id);
  } catch (error) {
    note(run, error instanceof Error ? error.message : "Codex could not start");
    finish(run, true);
  }
  emit({ type: "board" });
  return id;
}

export function readLines(lines: string[]): Item[] {
  return readRecords(lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as Json];
    } catch {
      return []; // A cut or half-written line.
    }
  }));
}

/** Rows from a saved thread's own lines: messages, and each tool call joined with its answer. */
export function readRecords(records: Json[]): Item[] {
  const items: Item[] = [];
  const add = (item: Omit<Item, "id">, id = `line:${items.length}`) => items.push({ id, ...item });
  for (const record of records) {
    const payload: Json = record.payload ?? {};
    if (record.type === "compacted") add({ kind: "note", text: "Codex shortened the earlier part of this thread" });
    if (record.type !== "response_item") continue;
    if (payload.type === "message") {
      const text = (payload.content as Json[]).map((part) => part.text ?? "").join("\n").trim();
      if (payload.role === "assistant" && text) add({ kind: "text", text });
      else if (payload.role === "user" && isTyped(text)) add({ kind: "user", text });
    } else if (payload.type === "function_call" || payload.type === "custom_tool_call" || payload.type === "local_shell_call") {
      let input: Json = {};
      try {
        input = JSON.parse(payload.arguments ?? "{}");
      } catch {
        // Not every tool takes JSON.
      }
      const command = input.cmd ?? input.command ?? payload.action?.command;
      const text = Array.isArray(command) ? command.join(" ") : (command ?? payload.input ?? payload.arguments ?? "");
      const title = command ? "Run a command" : payload.name === "apply_patch" ? "Edit files" : (payload.name ?? "Use a tool");
      add({ kind: "tool", title, text: plain(String(text)).slice(0, 4000), status: "done" }, payload.call_id);
    } else if (payload.type === "function_call_output" || payload.type === "custom_tool_call_output") {
      const tool = items.find((item) => item.id === payload.call_id);
      const output = typeof payload.output === "string" ? payload.output : (payload.output?.content ?? "");
      if (tool && typeof output === "string") tool.text = `${tool.text}\n\n${output.slice(-4000)}`.trim();
    } else if (payload.type === "web_search_call") add({ kind: "tool", title: `Search the web for ${payload.action?.query ?? "something"}`, text: "", status: "done" });
  }
  return items;
}

const MAX_HISTORY = 20 * 1024 * 1024;

/** Read from the file, because Codex itself does not notice what was copied from another computer until it is used. */
export async function codexHistory(id: string): Promise<Item[]> {
  const found = await findThread("codex", id);
  if (!found) return [];
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(found.file, { start: Math.max(0, found.size - MAX_HISTORY) })) chunks.push(chunk as Buffer);
  return readLines(Buffer.concat(chunks).toString("utf8").split("\n"));
}

/** The model a thread used last, and how hard it thought. A reply carries on with them. */
export async function codexModel(id: string): Promise<{ model: string; effort: string }> {
  const found = await findThread("codex", id);
  const last = { model: "", effort: "" };
  if (!found) return last;
  for await (const line of createInterface({ input: createReadStream(found.file, { start: Math.max(0, found.size - MAX_HISTORY) }) }))
    if (line.includes('"turn_context"'))
      try {
        const record = JSON.parse(line) as Json;
        if (record.type === "turn_context" && record.payload?.model) Object.assign(last, { model: String(record.payload.model), effort: String(record.payload.effort ?? "") });
      } catch {} // A cut or half-written line.
  return last;
}

/** Who Codex is signed in as. It asks OpenAI, so the last answer is kept for when that fails. */
export async function codexAccount(): Promise<{ id: string; email: string } | null> {
  type Who = { id: string; email: string } | null;
  if (!(await findTool("codex"))) return null;
  try {
    const result = await (await codex()).call("account/read", { refreshToken: false }, 8000);
    const email = result.account?.email ?? "";
    const id = result.account?.type === "chatgpt" ? (result.userId ?? email) : "";
    const who: Who = id ? { id, email } : null;
    writeJson("codex-account.json", who);
    return who;
  } catch {
    return readJson<Who>("codex-account.json");
  }
}

export interface Meter {
  provider: "claude" | "codex";
  label: string;
  percent: number;
  resetsAt: string | null;
}
export async function codexUsage(): Promise<Meter[]> {
  const { rateLimits } = await (await codex()).call("account/rateLimits/read", {}, 10_000);
  return [rateLimits?.primary, rateLimits?.secondary].filter(Boolean).map((window: Json) => ({
    provider: "codex",
    label: (window.windowDurationMins ?? 0) > 24 * 60 ? "This week" : `${Math.round((window.windowDurationMins ?? 300) / 60)} hours`,
    percent: window.usedPercent,
    resetsAt: window.resetsAt ? new Date(window.resetsAt * 1000).toISOString() : null,
  }));
}

export async function codexModels(): Promise<Model[]> {
  const app = await codex();
  const [{ data }, own] = await Promise.all([app.call("model/list", {}, 10_000), app.call("config/read", {}, 10_000).catch(() => null)]);
  const shown = (data as Json[]).filter((model) => !model.hidden);
  return withUsual(
    shown.map((model, at) => {
      const efforts = (model.supportedReasoningEfforts as Json[] | undefined)?.map((item) => String(item.reasoningEffort));
      const mine = own?.config?.model_reasoning_effort;
      // Codex lists its newest models first.
      return { id: model.id, name: model.displayName, note: model.description || undefined, full: model.model, more: at > 3, efforts, effort: efforts?.includes(mine) ? mine : model.defaultReasoningEffort };
    }),
    own?.config?.model ?? shown.find((model) => model.isDefault)?.id ?? "",
  );
}
