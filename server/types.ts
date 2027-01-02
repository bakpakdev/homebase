export type Provider = "claude" | "codex";

export interface Project {
  /** The same on every computer: the Git address, or the folder name when there is none. */
  key: string;
  name: string;
  root: string;
}

export interface Thread {
  provider: Provider;
  id: string;
  title: string;
  cwd: string;
  /** False when a copied thread's project folder is not on this computer yet. */
  hasFolder: boolean;
  project: Project;
  lastActivityAt: string;
  state: "idle" | "working" | "needs" | "failed";
  /** Working, but in the desktop app or a terminal rather than here. */
  elsewhere: boolean;
  request: Request | null;
  subagents: { total: number; active: number };
}

/** A helper that a thread sent off to do one part of the work. */
export interface Subagent {
  provider: Provider;
  id: string;
  /** The thread it works for. */
  thread: string;
  /** What kind of helper it is, such as Explore or worker. */
  kind: string;
  task: string;
  state: "working" | "done" | "failed";
  startedAt: string;
  lastAt: string;
  /** The last thing it did. */
  doing: string;
  answer: string;
  /** The project its files are in, when that is another one than its thread's. */
  project?: string;
}

/** A helper in an online thread that reported itself. Only its name and state are known. */
export interface OnlineHelper extends Pick<Subagent, "id" | "provider" | "kind" | "startedAt" | "lastAt"> {
  state: "working" | "done";
  project: string;
}

/** A subagent you made yourself. It is there before it gets a job. */
export interface Made {
  provider: Provider;
  name: string;
  /** What it is for, in the words of its file. */
  about: string;
  /** The key of its project, or null when it works in all of them. */
  project: string | null;
}

/** Something Claude or Codex waits for a person to answer. */
export interface Request {
  id: string;
  kind: "allow" | "question";
  title: string;
  detail: string;
  questions?: { id: string; text: string; many: boolean; options: { label: string; detail: string }[] }[];
}

export interface Answer {
  allow: boolean;
  answers?: Record<string, string>;
}

export interface Item {
  id: string;
  kind: "user" | "text" | "tool" | "note";
  text: string;
  title?: string;
  status?: "running" | "done" | "failed";
}

export type Mode = "ask" | "edits" | "plan";

export interface SendOptions {
  id: string | null;
  cwd: string;
  text: string;
  mode: Mode;
  model: string;
  /** How hard it thinks. Empty is what the model does by itself. */
  effort?: string;
  /** Full paths of files from the shelf. */
  files: string[];
  /** For the assistant on Home: who it is and what Homebase knows right now. */
  about?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  /** Where to join, when it is a video meeting. */
  meeting: string | null;
}

/** The rest of an event, read when you open it. */
export interface EventDetails {
  notes: string;
  guests: { name: string; answer: "yes" | "no" | "maybe" | "waiting"; host: boolean }[];
  files: { name: string; url: string }[];
  link: string | null;
  repeats: string | null;
}

/** One email worth knowing about, in one sentence. */
export interface Mail {
  id: string;
  /** The section it belongs to. */
  section: string;
  from: string;
  line: string;
  at: string;
  url: string;
}

/** One thing to do in a project. */
export interface Todo {
  id: string;
  /** The project it belongs to. */
  group: string;
  text: string;
  done: boolean;
  /** Who put it there: you, or a chat with one of them. */
  by: "you" | Provider;
  /** The chat it comes from. */
  from?: { id: string; title: string };
  /** When it was added and last changed, in milliseconds. */
  at: number;
  changed: number;
  /** Set when Claude saw in a chat that it was finished. */
  ended?: "claude";
  gone?: true;
}

export type Period = "day" | "week" | "month";

/** Numbers for one length of time, and for the same length just before it. */
export interface Numbers {
  /** Proceeds, in US dollars. */
  total: number;
  before: number;
  users: number;
  usersBefore: number;
  sales: number;
  salesBefore: number;
  /** Proceeds of each day in turn. The last one is not over yet. */
  days: number[];
}

/** One purchase, trial or cancellation. Never says who it was. */
export interface Sale {
  id: string;
  app: string;
  appName: string;
  type: string;
  product: string;
  country: string;
  price: number;
  at: string;
}

/** What your apps earned in one period. */
export interface Proceeds extends Numbers {
  /** The date of the first day. */
  from: string;
  /** When Superwall worked this out. */
  at: string;
  apps: (Numbers & { id: string; name: string; platforms: { name: string; total: number }[] })[];
}

/** An error whose message is written for the person and safe to show. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A model to pick. `full` is its whole name, as a thread saves it, `usual` the one you get without picking, and `more` one that is not in the short list. `effort` is what it does without picking one of its `efforts`. */
export interface Model {
  id: string;
  name: string;
  note?: string;
  full?: string;
  usual?: boolean;
  more?: boolean;
  efforts?: string[];
  effort?: string;
}
