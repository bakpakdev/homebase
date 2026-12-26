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
  /** Full paths of files from the shelf. */
  files: string[];
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
}

/** An error whose message is written for the person and safe to show. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
