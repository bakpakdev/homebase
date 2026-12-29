import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { getSessionMessages, getSubagentMessages, query, type Query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { ask, emit, finish, note, putItem, runs, setState, addText, type Run } from "./live.ts";
import type { Meter } from "./codex.ts";
import { FILES } from "./files.ts";
import { start } from "./mail.ts";
import { claudeHome, isTyped, tidyTitle } from "./threads.ts";
import { findTool, toolEnv, withUsual } from "./tools.ts";
import { UserError, type Item, type Model, type Request, type SendOptions } from "./types.ts";

type Block = Record<string, any>;
const short = (value: unknown, max = 4000) => {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "";
  return text.length > max ? `${text.slice(0, max)}\n(cut here)` : text;
};

/** One plain line for what a tool is about to do. */
export function describeTool(name: string, input: Block): { title: string; detail: string } {
  const file = input.file_path ?? input.notebook_path;
  switch (name) {
    case "Bash":
    case "PowerShell":
      return { title: input.description || "Run a command", detail: short(input.command) };
    case "Read":
      return { title: `Read ${file}`, detail: "" };
    case "Write":
      return { title: `Write ${file}`, detail: short(input.content) };
    case "Edit":
      return { title: `Edit ${file}`, detail: short(`- ${input.old_string}\n+ ${input.new_string}`) };
    case "Glob":
    case "Grep":
      return { title: `Search for ${input.pattern}`, detail: "" };
    case "WebFetch":
      return { title: `Open ${input.url}`, detail: "" };
    case "WebSearch":
      return { title: `Search the web for ${input.query}`, detail: "" };
    case "Task":
    case "Agent":
      return { title: `Subagent: ${input.description ?? "working"}`, detail: short(input.prompt) };
    case "ExitPlanMode":
      return { title: "Start on this plan", detail: short(input.plan, 20_000) };
    default:
      return { title: name.replace(/^mcp__/, "").replaceAll("__", ": "), detail: short(input) };
  }
}

function resultText(content: unknown): string {
  if (typeof content === "string") return short(content);
  if (!Array.isArray(content)) return "";
  return short(content.map((part) => (part.type === "text" ? part.text : `(${part.type})`)).join("\n"));
}

/** Turns one saved or live Claude message into rows on the page. */
function readMessage(type: string, message: Block, uuid: string, items: Item[]): Item[] {
  const changed: Item[] = [];
  const blocks: Block[] =
    typeof message?.content === "string" ? [{ type: "text", text: message.content }] : (message?.content ?? []);
  blocks.forEach((block, index) => {
    if (block.type === "text" && type === "user") {
      if (isTyped(block.text)) changed.push({ id: `${uuid}:${index}`, kind: "user", text: block.text });
    } else if (block.type === "text") {
      changed.push({ id: `${uuid}:${index}`, kind: "text", text: block.text });
    } else if (block.type === "tool_use") {
      const { title, detail } = describeTool(block.name, block.input ?? {});
      changed.push({ id: block.id, kind: "tool", title, text: detail, status: "running" });
    } else if (block.type === "tool_result") {
      const tool = [...items, ...changed].find((item) => item.id === block.tool_use_id);
      const output = resultText(block.content);
      if (tool)
        changed.push({
          ...tool,
          status: block.is_error ? "failed" : "done",
          text: [tool.text, output].filter(Boolean).join("\n\n"),
        });
    }
  });
  return changed;
}

/** Rows from saved messages. A tool that never got an answer stays "running". */
export function claudeRows(entries: { type: string; uuid: string; message: unknown }[]): Item[] {
  const items: Item[] = [];
  for (const entry of entries) {
    for (const item of readMessage(entry.type, entry.message as Block, entry.uuid, items)) {
      const at = items.findIndex((old) => old.id === item.id);
      if (at < 0) items.push(item);
      else items[at] = item;
    }
  }
  return items;
}

export async function claudeHistory(id: string, subagent?: string): Promise<Item[]> {
  const entries = subagent ? await getSubagentMessages(id, subagent) : (await getSessionMessages(id)).filter((entry) => !entry.parent_tool_use_id);
  // A tool with no saved answer was cut off; it is not still running.
  return claudeRows(entries).map((item) => (item.status === "running" ? { ...item, status: "done" as const } : item));
}

/** The model a thread used last. A reply carries on with it. */
export async function claudeModel(id: string): Promise<string> {
  const used = (await getSessionMessages(id)).filter((entry) => entry.type === "assistant" && !entry.parent_tool_use_id).map((entry) => String((entry.message as Block)?.model ?? ""));
  return used.findLast((model) => model && !model.startsWith("<")) ?? "";
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const isEffort = (value: unknown): value is (typeof EFFORTS)[number] => (EFFORTS as readonly unknown[]).includes(value);

/** The models of your plan, and which one you get without picking. Asks Claude nothing, so it uses nothing of the plan. */
export async function claudeModels(): Promise<Model[]> {
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), 60_000);
  async function* silence(): AsyncGenerator<SDKUserMessage> {
    await new Promise((resolve) => stop.signal.addEventListener("abort", resolve));
  }
  try {
    const [turn, own] = await Promise.all([
      start(silence(), stop),
      readFile(path.join(claudeHome(), "settings.json"), "utf8").then((text) => JSON.parse(text) as Block).catch((): Block => ({})),
    ]);
    const rows = await turn.supportedModels();
    const wanted = toolEnv().ANTHROPIC_MODEL || own.env?.ANTHROPIC_MODEL || own.model;
    const effort = toolEnv().CLAUDE_CODE_EFFORT_LEVEL || own.env?.CLAUDE_CODE_EFFORT_LEVEL || own.effortLevel;
    const models: Model[] = [];
    for (const row of rows.filter((item) => item.value !== "default")) {
      const efforts = row.supportedEffortLevels;
      // Claude marks the models it keeps out of its own short list, and knows how hard each one thinks by itself. Neither is in the types yet.
      const { overflow } = row as { overflow?: boolean };
      const usual = !efforts ? undefined : isEffort(effort) && efforts.includes(effort) ? effort
        : await turn.setModel(row.value).then(() => (turn as unknown as { getSettings(): Promise<Block> }).getSettings()).then((now) => now.applied?.effort ?? undefined, () => undefined);
      models.push({ id: row.value, name: row.displayName, note: row.description, full: row.resolvedModel, more: overflow, efforts, effort: usual });
    }
    return withUsual(
      models,
      wanted && wanted !== "default" ? String(wanted) : rows.find((row) => row.value === "default")?.resolvedModel ?? "",
    );
  } finally {
    clearTimeout(limit);
    stop.abort();
  }
}

/** Messages for a running turn. Claude reads from it until it is closed. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private waiting: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private closed = false;
  /** Messages Claude has not finished answering. */
  open = 0;

  push(text: string) {
    this.open += 1;
    this.waiting.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
    this.wake?.();
  }
  close() {
    this.closed = true;
    this.wake?.();
  }
  async *[Symbol.asyncIterator]() {
    while (true) {
      const next = this.waiting.shift();
      if (next) yield next;
      else if (this.closed) return;
      else await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
}
const inboxes = new Map<string, Inbox>();

/** Claude only tells its limits to a running thread, so the last answer is kept. */
export let claudeMeters: Meter[] = [];
async function readMeters(turn: Query): Promise<void> {
  const usage = await turn.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
  const windows = [
    ["5 hours", usage.rate_limits?.five_hour],
    ["This week", usage.rate_limits?.seven_day],
  ] as const;
  claudeMeters = windows.flatMap(([label, window]) =>
    window && window.utilization !== null
      ? [{ provider: "claude" as const, label, percent: window.utilization, resetsAt: window.resets_at }]
      : [],
  );
}

/** What the assistant on Home may do without asking: search the web, and look in your mail, calendar and Drive. Sending or changing anything still asks. */
export const justReads = (name: string) =>
  name === "WebSearch" || /^mcp__claude_ai_(Gmail|Google_Calendar|Google_Drive)(_[0-9a-f]+)?__(search|list|get|read)_[a-z_]+$/.test(name);

const withFiles = (options: SendOptions) =>
  options.files.length ? `${options.text}\n\nFiles for you:\n${options.files.join("\n")}` : options.text;

export async function sendClaude(options: SendOptions): Promise<string> {
  const text = withFiles(options);
  const busy = options.id ? inboxes.get(options.id) : undefined;
  if (busy && options.id) {
    putItem(runs.get(options.id)!, { id: randomUUID(), kind: "user", text });
    busy.push(text);
    return options.id;
  }
  if (!(await stat(options.cwd).catch(() => null))?.isDirectory())
    throw new UserError(`This project's folder is not on this computer yet: ${options.cwd}`);

  const id = options.id ?? randomUUID();
  const inbox = new Inbox();
  const stop = new AbortController();
  const run: Run = {
    provider: "claude",
    id,
    cwd: options.cwd,
    title: tidyTitle(options.text),
    startedAt: Date.now(),
    state: "working",
    items: [],
    requests: [],
    stop: () => {
      inbox.close();
      void turn.interrupt().catch(() => {});
      setTimeout(() => stop.abort(), 3000).unref();
    },
  };
  let errors = "";
  const tool = await findTool("claude");
  const turn: Query = query({
    prompt: inbox,
    options: {
      cwd: options.cwd,
      ...(options.id ? { resume: id } : { sessionId: id }),
      ...(options.model ? { model: options.model } : {}),
      ...(isEffort(options.effort) ? { effort: options.effort } : {}),
      ...(tool ? { pathToClaudeCodeExecutable: tool } : {}),
      permissionMode: options.mode === "edits" ? "acceptEdits" : options.mode === "plan" ? "plan" : "default",
      systemPrompt: { type: "preset", preset: "claude_code", ...(options.about ? { append: options.about } : {}) },
      settingSources: ["user", "project", "local"],
      additionalDirectories: [FILES],
      includePartialMessages: true,
      env: toolEnv(),
      abortController: stop,
      stderr: (chunk) => (errors = (errors + chunk).slice(-2000)),
      canUseTool: async (name, input, { signal }) => {
        if (options.about && justReads(name)) return { behavior: "allow", updatedInput: input };
        const question = name === "AskUserQuestion" ? (input.questions as Block[] | undefined) : undefined;
        const request: Request = question
          ? {
              id: randomUUID(),
              kind: "question",
              title: "Claude has a question",
              detail: "",
              questions: question.map((item) => ({
                id: item.question,
                text: item.question,
                many: !!item.multiSelect,
                options: (item.options ?? []).map((o: Block) => ({ label: o.label, detail: o.description ?? "" })),
              })),
            }
          : { id: randomUUID(), kind: "allow", ...describeTool(name, input) };
        const answer = await ask(run, request, signal);
        if (!answer.allow) return { behavior: "deny", message: "The person said no to this." };
        return { behavior: "allow", updatedInput: question ? { ...input, answers: answer.answers ?? {} } : input };
      },
    },
  });
  runs.set(id, run);
  inboxes.set(id, inbox);
  putItem(run, { id: randomUUID(), kind: "user", text });
  setState(run, "working");
  inbox.push(text);
  emit({ type: "board" });
  void follow(run, turn, inbox, () => errors);
  return id;
}

async function follow(run: Run, turn: Query, inbox: Inbox, errors: () => string): Promise<void> {
  let failed = false;
  let live = "";
  let streamed: string[] = [];
  try {
    for await (const message of turn) {
      if (message.type === "system" && message.subtype === "init") void readMeters(turn).catch(() => {});
      if (message.type === "stream_event" && !message.parent_tool_use_id) {
        const event = message.event as Block;
        if (event.type === "message_start") streamed = [];
        if (event.type === "content_block_start" && event.content_block.type === "text") {
          live = `live:${randomUUID()}`;
          streamed.push(live);
        }
        if (event.type === "content_block_delta" && event.delta.type === "text_delta")
          addText(run, live, event.delta.text);
      } else if ((message.type === "assistant" || message.type === "user") && !message.parent_tool_use_id) {
        if (message.type === "user" && message.isSynthetic) continue;
        for (const item of readMessage(message.type, message.message as Block, message.uuid ?? randomUUID(), run.items)) {
          // The person's own words are already on the page, and text already arrived piece by piece.
          if (item.kind === "user") continue;
          if (item.kind === "text" && streamed.length) item.id = streamed.shift()!;
          putItem(run, item);
        }
      } else if (message.type === "result") {
        // A message sent while Claude works can join that turn, and then both get one answer. So Claude says how many still wait.
        inbox.open = message.queued_turn_count ?? inbox.open - 1;
        if (message.is_error && message.subtype !== "success") {
          failed = true;
          note(run, message.errors?.join("\n") || "Claude stopped with a problem");
        } else failed = message.is_error;
        // Closing lets the desktop app pick the thread up from exactly here.
        if (inbox.open <= 0) {
          inboxes.delete(run.id);
          inbox.close();
        }
      }
    }
  } catch (error) {
    if (inbox.open > 0) {
      failed = true;
      note(run, errors().trim() || (error instanceof Error ? error.message : "Claude stopped with a problem"));
    }
  } finally {
    if (inboxes.get(run.id) === inbox) inboxes.delete(run.id);
    finish(run, failed);
  }
}
