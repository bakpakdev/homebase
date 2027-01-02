import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { UserError } from "./types.ts";

/** Everything private lives here, outside the app's folder, so none of it can reach GitHub. */
export const DATA = process.env.HOMEBASE_DIR || path.join(homedir(), ".homebase");

/** Your Homebase account. Every linked computer holds the same copy; no company stores it. */
interface Account {
  username: string;
  salt: string;
  hash: string;
  /** What linked computers show each other instead of the password. */
  secret: string;
}

export interface Peer {
  id: string;
  name: string;
  url: string;
}

interface Config {
  id: string;
  name: string;
  /** Accept other devices over Tailscale. */
  devices: boolean;
  sync: boolean;
  peers: Peer[];
}

/** Shared by every linked computer. The newest copy wins. */
export interface Settings {
  updatedAt: number;
  appName: string;
  theme: "system" | "light" | "dark";
  accent: string;
  font: string;
  size: number;
  compact: boolean;
  /** The cards on Home, in order. Width is out of 12. */
  sections: Card[];
  home: number;
  /** Which settings the version that saved this knew. */
  format: number;
  /** What you changed about a project, by its key. */
  projects: Record<string, { name?: string; pinned?: boolean; hidden?: boolean }>;
  /** Your projects in the sidebar. The page calls these projects, and what is in `projects` their folders. A folder or claude.ai project is in one at most. */
  groups: Group[];
  pinnedThreads: string[];
  pins: { name: string; url: string }[];
  /** The projects whose online helpers report to Homebase, by key. */
  online: string[];
  calendarUrl: string;
  /** Never sent to the page, only to your own linked computers. */
  superwallKey: string;
  /** Stripe accounts to add up. The keys stay between your own computers, like the one above. */
  stripe: { id: string; name: string; key: string }[];
  /** AI sites you added to the ones a new tab offers. */
  engines: { id: string; name: string; url: string }[];
  setupSeen: boolean;
}

interface Group {
  id: string;
  name: string;
  projects: string[];
  pins: string[];
  /** The rest is only there once you change it. */
  color?: string;
  /** Its own page on ChatGPT, for its Codex tab. */
  codex?: string;
  /** Which Superwall apps and Stripe accounts earn for it. */
  apps?: string[];
  /** Its calendar events have one of these in their name, with commas between. */
  words?: string;
  /** Set when it shows important emails: who or what to look for. Empty goes by the section's name. */
  mail?: string;
  /** False when Claude may not add to-dos from its chats. */
  todos?: false;
  /** Its own cards. Without them it has the same ones as Home. */
  cards?: Card[];
}

interface Card {
  id: string;
  shown: boolean;
  width: number;
  /** Your own name for it. */
  name?: string;
}
/** Every widget there is. Only the first three are there from the start; the rest wait under "Add widgets". */
const CARDS: Card[] = (
  [
    ["brief", 8, true],
    ["attention", 4, true],
    ["week", 12, true],
    ["usage", 5, false],
    ["money", 3, false],
    ["day", 7, false],
    ["water", 3, false],
    ["team", 5, false],
    ["files", 4, false],
    ["todos", 5, false],
    ["threads", 7, false],
    ["projects", 4, false],
    ["claude", 4, false],
    ["start", 8, false],
    ["calendar", 4, false],
    ["computers", 4, false],
  ] as const
).map(([id, width, shown]) => ({ id, shown, width }));
/** Raise this when the cards change so much that a saved arrangement no longer fits. */
const HOME = 3;
/** Raise this when there is a new kind of setting. */
const FORMAT = 5;

const defaults: Settings = {
  updatedAt: 0,
  appName: "Homebase",
  theme: "system",
  accent: "#3f7d5a",
  font: "Geist",
  size: 14,
  compact: false,
  sections: CARDS,
  home: HOME,
  format: FORMAT,
  projects: {},
  groups: [],
  pinnedThreads: [],
  pins: [],
  online: [],
  calendarUrl: "",
  superwallKey: "",
  stripe: [],
  engines: [],
  setupSeen: false,
};

mkdirSync(DATA, { recursive: true, mode: 0o700 });

export function readJson<T>(name: string): T | null {
  const file = path.join(DATA, name);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    renameSync(file, `${file}.broken`);
    console.error(`${name} could not be read. It was kept as ${name}.broken`);
    return null;
  }
}

export function writeJson(name: string, value: unknown): void {
  const file = path.join(DATA, name);
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

export const config: Config = {
  id: randomUUID(),
  name: hostname().replace(/\.(local|lan|home)$/i, ""),
  devices: false,
  sync: true,
  peers: [],
  ...readJson<Partial<Config>>("config.json"),
};
export const saveConfig = () => writeJson("config.json", config);
saveConfig();


const text = (value: unknown, max: number, fallback: string) =>
  typeof value === "string" && value.length <= max ? value : fallback;

/** The widget with the subagents of one project has the project's id in its name. */
const isCard = (id: unknown) => CARDS.some((card) => card.id === id) || (typeof id === "string" && /^crew:[\w-]{1,40}$/.test(id));
function cleanCards(list: Card[]): Card[] {
  const cards = list
    .filter((item, at, all) => isCard(item?.id) && all.findIndex((x) => x?.id === item.id) === at)
    .map((item) => {
      const name = text(item.name, 40, "").trim();
      return { id: item.id, shown: item.shown !== false, width: [3, 4, 5, 6, 7, 8, 12].includes(item.width) ? item.width : 6, ...(name && { name }) };
    });
  // A widget that is new since you arranged them waits under "Add widgets", so your own Home stays as it is.
  for (const card of CARDS) if (!cards.some((item) => item.id === card.id)) cards.push({ ...card, shown: false });
  return cards;
}
/** A Home from before the widgets had the water on it without saying so in the file. Format 3 hid it by mistake. */
export function keepWater(cards: Card[], format: number): Card[] {
  const old = cards.find((card) => card.id === "water");
  const lost = format < 3 ? !old : format === 3 && !old?.shown && cards.some((card) => card.id === "usage" && card.shown);
  if (!lost) return cards;
  // The team made room for it.
  const rest = cards.filter((card) => card !== old).map((card) => (card.id === "team" && card.width === 8 ? { ...card, width: 5 } : card));
  const at = rest.findIndex((card) => card.id === "day");
  return rest.toSpliced(at < 0 ? rest.length : at + 1, 0, { id: "water", shown: true, width: 3, ...(old?.name && { name: old.name }) });
}
/** A project you arranged before there were to-dos gets them too, behind its subagents. */
export function withTodos(cards: Card[]): Card[] {
  if (cards.some((card) => card.id === "todos")) return cards;
  const at = cards.findLastIndex((card) => card.shown && (card.id.startsWith("crew:") || card.id === "money"));
  return cards.toSpliced(at < 0 ? cards.filter((card) => card.shown).length : at + 1, 0, { id: "todos", shown: true, width: 5 });
}
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** Keeps only known settings with sane values, since they arrive from the page or another computer. */
export function cleanSettings(input: Partial<Settings>, base: Settings): Settings {
  const projects = Object.fromEntries(
    Object.entries(input.projects ?? base.projects)
      .slice(0, 500)
      .map(([key, value]) => [
        key.slice(0, 300),
        { name: text(value?.name, 80, ""), pinned: value?.pinned === true, hidden: value?.hidden === true },
      ]),
  );
  const pins = Array.isArray(input.pins)
    ? input.pins
        .filter((pin) => typeof pin?.name === "string" && isClaudeUrl(pin.url))
        .map((pin) => ({ name: pin.name.slice(0, 80), url: pin.url }))
        .slice(0, 50)
    : base.pins;
  const taken = new Set<string>();
  const once = (list: unknown) =>
    (Array.isArray(list) ? list : []).filter(
      (item): item is string => typeof item === "string" && item.length <= 2000 && !taken.has(item) && !!taken.add(item),
    ).slice(0, 200);
  const groups = (Array.isArray(input.groups) ? input.groups : base.groups)
    .filter((item, at, all) => /^[\w-]{1,40}$/.test(item?.id) && all.findIndex((x) => x?.id === item.id) === at)
    .slice(0, 50)
    .map((item) => {
      const apps = (Array.isArray(item.apps) ? item.apps : []).filter((id) => typeof id === "string" && id.length <= 60).slice(0, 100);
      const words = text(item.words, 200, "").trim();
      return {
        id: item.id, name: text(item.name, 60, "").trim() || "Project", projects: once(item.projects), pins: once(item.pins),
        ...(isColor(item.color) && { color: item.color }), ...(isCodexUrl(item.codex) && { codex: item.codex }), ...(Array.isArray(item.apps) && { apps }), ...(words && { words }), ...(typeof item.mail === "string" && { mail: item.mail.slice(0, 300).trim() }),
        ...(item.todos === false && { todos: false as const }),
        ...(Array.isArray(item.cards) && { cards: cleanCards(item.cards) }),
      };
    });
  const size = Number(input.size ?? base.size);
  return {
    updatedAt: Number(input.updatedAt ?? base.updatedAt) || 0,
    appName: text(input.appName, 40, base.appName).trim() || "Homebase",
    theme: input.theme && ["system", "light", "dark"].includes(input.theme) ? input.theme : base.theme,
    accent: isColor(input.accent) ? input.accent : base.accent,
    font: text(input.font, 40, base.font).replace(/[^\w -]/g, ""),
    size: size >= 12 && size <= 20 ? size : base.size,
    compact: typeof input.compact === "boolean" ? input.compact : base.compact,
    sections: cleanCards(Array.isArray(input.sections) ? input.sections : base.sections),
    home: HOME,
    format: FORMAT,
    projects,
    groups,
    pinnedThreads: (Array.isArray(input.pinnedThreads) ? input.pinnedThreads : base.pinnedThreads)
      .filter((id) => typeof id === "string" && id.length === 36)
      .slice(0, 200),
    pins,
    online: (Array.isArray(input.online) ? input.online : base.online).filter((key) => typeof key === "string" && key.startsWith("git:") && key.length <= 300).slice(0, 20),
    calendarUrl: text(input.calendarUrl, 2000, base.calendarUrl).trim(),
    superwallKey: text(input.superwallKey, 300, base.superwallKey).trim(),
    stripe: (Array.isArray(input.stripe) ? input.stripe : base.stripe)
      .filter((item) => /^[\w-]{1,40}$/.test(item?.id) && typeof item.key === "string" && item.key.length <= 300)
      .map((item) => ({ id: item.id, name: text(item.name, 60, "").trim() || "Stripe", key: item.key })).slice(0, 20),
    engines: (Array.isArray(input.engines) ? input.engines : base.engines)
      .filter((item) => /^own-[\w-]{1,40}$/.test(item?.id) && isWebUrl(item.url))
      .map((item) => ({ id: item.id, name: text(item.name, 40, "").trim() || new URL(item.url).hostname, url: item.url })).slice(0, 30),
    setupSeen: typeof input.setupSeen === "boolean" ? input.setupSeen : base.setupSeen,
  };
}

const isPage = (value: unknown, host?: string): value is string => {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && (!host || url.hostname === host) && url.href.length <= 2000;
  } catch {
    return false;
  }
};
const isWebUrl = (value: unknown): value is string => isPage(value);
export const isClaudeUrl = (value: unknown): value is string => isPage(value, "claude.ai");
export const isCodexUrl = (value: unknown): value is string => isPage(value, "chatgpt.com");

const stored = readJson<Partial<Settings>>("settings.json") ?? {};
if (stored.home !== HOME) delete stored.sections;
if (stored.sections) stored.sections = keepWater(stored.sections, stored.format ?? 0);
if ((stored.format ?? 0) < 5) for (const group of stored.groups ?? []) if (group.cards) group.cards = withTodos(group.cards);
// The version before this one may have dropped a new setting from the other computer. A little older, it is fetched again.
if (stored.updatedAt && (stored.format ?? 0) < FORMAT) stored.updatedAt -= 1;
export let settings: Settings = cleanSettings(stored, defaults);
export function saveSettings(next: Settings): void {
  settings = next;
  writeJson("settings.json", settings);
}

// ---- Account and sign-in

export let account = readJson<Account>("account.json");
const SESSION_DAYS = 90;
const sessions = new Map(Object.entries(readJson<Record<string, number>>("sessions.json") ?? {}));
const derive = promisify(scrypt) as (password: string, salt: string, length: number) => Promise<Buffer>;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

function saveSessions() {
  for (const [key, until] of sessions) if (until < Date.now()) sessions.delete(key);
  writeJson("sessions.json", Object.fromEntries(sessions));
}

export function adoptAccount(next: Account): void {
  account = next;
  writeJson("account.json", next);
}

export async function createAccount(username: string, password: string): Promise<void> {
  if (account) throw new UserError("This computer already has an account", 409);
  const name = username.trim();
  if (!name || name.length > 60) throw new UserError("Choose a username");
  if (password.length < 10) throw new UserError("Use at least 10 characters for the password");
  const salt = randomBytes(16).toString("hex");
  const hash = (await derive(password, salt, 32)).toString("hex");
  if (account) throw new UserError("This computer already has an account", 409);
  adoptAccount({ username: name, salt, hash, secret: randomBytes(32).toString("hex") });
}

/** Wrong passwords slow everyone down, so a device on the network cannot guess quickly. */
let failures: number[] = [];

export async function checkPassword(username: string, password: string): Promise<void> {
  if (!account) throw new UserError("No account here yet", 409);
  failures = failures.filter((at) => Date.now() - at < 5 * 60_000);
  if (failures.length >= 10) throw new UserError("Too many tries. Wait five minutes", 429);
  failures.push(Date.now()); // Counted before the slow check, so parallel guesses cannot slip past.
  const hash = (await derive(password.slice(0, 1000), account.salt, 32)).toString("hex");
  if (!same(hash, account.hash) || username.trim().toLowerCase() !== account.username.toLowerCase())
    throw new UserError("Wrong username or password", 401);
  failures = [];
}

export function startSession(): string {
  const token = randomBytes(32).toString("hex");
  sessions.set(digest(token), Date.now() + SESSION_DAYS * 86_400_000);
  saveSessions();
  return token;
}
export function hasSession(token: string | undefined): boolean {
  return !!token && (sessions.get(digest(token)) ?? 0) > Date.now();
}
export function endSession(token: string | undefined): void {
  if (token && sessions.delete(digest(token))) saveSessions();
}
export function isPeerSecret(value: string | undefined): boolean {
  return !!value && !!account && same(value, account.secret);
}
