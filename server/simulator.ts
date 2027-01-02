// The iPhone simulator. Apple's only runs on a Mac with Xcode. serve-sim, a small open source tool, shows its screen as a
// web page on that Mac, and Homebase passes that page on, behind your sign-in, to all your computers.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, stat } from "node:fs/promises";
import { request as ask, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import { projectOf } from "./projects.ts";
import { DATA, readJson, writeJson } from "./store.ts";
import { UserError } from "./types.ts";

/** A stand-in for serve-sim, to try this without a Mac. */
const STAND_IN = process.env.HOMEBASE_SIMULATOR;
export const canSimulate = process.platform === "darwin" || !!STAND_IN;

export interface Phone { id: string; name: string; os: string; on: boolean }
export interface PhoneApp { id: string; name: string; folder: string; key: string; file: string }

function run(command: string, args: string[], timeout = 60_000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(command, args, { timeout, maxBuffer: 64 * 1024 * 1024 }, (error, out, err) =>
      error ? reject(Object.assign(new Error((err || error.message).trim()), { out })) : resolve(out)));
}
const simctl = (...args: string[]) => run("xcrun", ["simctl", ...args], 240_000);

/** The iPhones and iPads in `simctl list`, the newest system first. */
export function readPhones(text: string): Phone[] {
  const { devices } = JSON.parse(text) as { devices: Record<string, { udid: string; name: string; state: string; isAvailable?: boolean }[]> };
  return Object.entries(devices)
    .flatMap(([runtime, list]) => {
      const os = /SimRuntime\.iOS-([\d-]+)$/.exec(runtime)?.[1]?.replaceAll("-", ".");
      return os ? list.filter((one) => one.isAvailable !== false && /^iP(hone|ad)/.test(one.name)).map((one) => ({ id: one.udid, name: one.name, os, on: one.state === "Booted" })) : [];
    })
    .sort((a, b) => b.os.localeCompare(a.os, undefined, { numeric: true }) || Number(b.name.startsWith("iPhone")) - Number(a.name.startsWith("iPhone")));
}

/** The one to start when you picked none. Typing does not reach iOS 27 from outside Apple's own window, so an iPhone before that
 * comes first. One that is on already belongs to another program. */
export function usualPhone(phones: Phone[], last?: string): Phone | undefined {
  const score = (one: Phone) => Number(one.name.startsWith("iPhone")) * 8 + Number(parseInt(one.os, 10) < 27) * 4 + Number(!one.on) * 2 + Number(/ Pro$/.test(one.name));
  return phones.find((one) => one.id === last) ?? phones.reduce<Phone | undefined>((best, one) => (!best || score(one) > score(best) ? one : best), undefined);
}

/** What went wrong, out of everything Xcode writes. */
export function buildErrors(log: string): string[] {
  return [...new Set(log.split("\n").filter((line) => /(^|\s)(fatal )?error: /.test(line)).map((line) => line.replace(/^.*\/([^/]+:\d+:)/, "$1").trim().slice(0, 300)))].slice(0, 4);
}

/** What keeps the simulator from working: "" when nothing does. */
async function missing(): Promise<"" | "xcode" | "open" | "phone"> {
  const folder = await run("xcode-select", ["-p"]).catch(() => "");
  if (!folder || folder.includes("CommandLineTools")) return "xcode";
  if (await run("xcodebuild", ["-checkFirstLaunchStatus"]).then(() => false, () => true)) return "open";
  return phones.length ? "" : "phone";
}

const ID = (file: string) => createHash("sha256").update(file).digest("hex").slice(0, 16);
/** Every Xcode project on this Mac, found with Spotlight. Your own folders only, without what other tools put in them. */
async function findApps(): Promise<PhoneApp[]> {
  const home = homedir();
  const files = (await run("mdfind", ["-onlyin", home, 'kMDItemFSName == "*.xcodeproj"']).catch(() => "")).split("\n")
    .filter((file) => file.endsWith(".xcodeproj") && !/\/(node_modules|Pods|DerivedData|Library|SourcePackages|\.build|\.Trash)\//.test(file)).slice(0, 60);
  const found = await Promise.all(files.map(async (file) => {
    const folder = path.dirname(file);
    const name = path.basename(file, ".xcodeproj");
    const { project } = await projectOf(folder);
    const space = path.join(folder, `${name}.xcworkspace`);
    const copy = !`${folder}/`.startsWith(`${project.root}/`) || folder.includes("/.claude/worktrees/");
    return { id: ID(file), name, folder: folder.startsWith(home) ? `~${folder.slice(home.length)}` : folder, key: project.key, file: (await stat(space).catch(() => null)) ? space : file, copy };
  }));
  // A second copy of a project comes after the project itself.
  return found.sort((a, b) => Number(a.copy) - Number(b.copy) || a.file.length - b.file.length).map(({ copy: _, ...app }) => app);
}

interface Job { app: string; name: string; step: "building" | "opening" | "done" | "failed"; error: string }
let phones: Phone[] = [];
let apps: PhoneApp[] = [];
let appsAt = 0;
let need: Awaited<ReturnType<typeof missing>> = "";
let job: Job | null = null;
let building: ChildProcess | null = null;
let screen: { child: ChildProcess; phone: string; port: number } | null = null;
let starting: Promise<void> | null = null;
let problem = "";
/** The phones Homebase turned on itself. Only those are turned off again. */
const saved = readJson<{ phone?: string; mine?: string[] }>("simulator.json") ?? {};
const mine = new Set<string>(saved.mine);
const keep = () => writeJson("simulator.json", { phone: saved.phone, mine: [...mine] });

async function look(): Promise<void> {
  phones = readPhones(await simctl("list", "devices", "available", "-j").catch(() => '{"devices":{}}'));
  if (!phones.length || need) need = await missing();
}
export async function simulatorState() {
  if (!canSimulate) return { can: false };
  await Promise.all([look(), Date.now() - appsAt > 60_000 && findApps().then((list) => { apps = list; appsAt = Date.now(); })]);
  const usual = usualPhone(phones, saved.phone);
  return { can: true, need, phones, apps: apps.map(({ file: _, ...app }) => app), phone: screen?.phone ?? null, starting: !!starting, usual: usual?.id ?? null, problem, job };
}

const freePort = () => new Promise<number>((resolve, reject) => {
  const server = createServer().once("error", reject).listen(0, "127.0.0.1", () => { const { port } = server.address() as { port: number }; server.close(() => resolve(port)); });
});
const answers = (port: number) => new Promise<boolean>((resolve) => {
  const call = ask({ host: "127.0.0.1", port, timeout: 2000 }, (response) => { response.resume(); resolve(true); });
  call.on("error", () => resolve(false)).on("timeout", () => call.destroy()).end();
});

async function open(id: string): Promise<void> {
  problem = "";
  const phone = phones.find((one) => one.id === id)!;
  screen?.child.kill();
  screen = null;
  if (!phone.on) mine.add(id);
  await simctl("bootstatus", id, "-b");
  const port = await freePort();
  const script = STAND_IN ?? path.join(path.dirname(createRequire(import.meta.url).resolve("serve-sim/middleware")), "serve-sim.js");
  // Without its host shell: nobody can run commands on the Mac through that page.
  const child = spawn(process.execPath, [script, id, "--port", String(port), "--panes", "none", "--fit"], { stdio: ["ignore", "ignore", "pipe"] });
  let words = "";
  child.stderr!.on("data", (chunk) => { words = (words + chunk).slice(-600); });
  let gone = false;
  child.on("error", (error) => { gone = true; words = error.message; });
  child.on("exit", () => { gone = true; if (screen?.child === child) screen = null; });
  for (const until = Date.now() + 60_000; !(await answers(port)); await new Promise((resolve) => setTimeout(resolve, 250))) {
    if (!gone && Date.now() < until) continue;
    child.kill();
    throw new Error(words.trim() || "The simulator's screen did not start");
  }
  screen = { child, phone: id, port };
  saved.phone = id;
  keep();
}

/** Turns a simulator on and shows it. That takes a while, so it goes on by itself; the state tells when its screen is there. */
export async function startSimulator(id: unknown): Promise<void> {
  if (!canSimulate) throw new UserError("The iPhone simulator only runs on a Mac");
  if (starting) return;
  await look();
  const phone = id ? phones.find((one) => one.id === id) : usualPhone(phones, saved.phone);
  if (!phone) throw new UserError("That iPhone is not on this Mac");
  if (screen?.phone === phone.id) return;
  starting = open(phone.id).catch((error: Error) => {
    console.error(`Simulator: ${error.message}`);
    problem = `The iPhone did not start: ${error.message.slice(0, 300)}`;
  }).finally(() => { starting = null; });
}

/** Turns the screen off, and the phone too when Homebase turned it on. */
export async function stopSimulator(): Promise<void> {
  const phone = screen?.phone;
  closeSimulator();
  if (!phone || !mine.delete(phone)) return;
  keep();
  await simctl("shutdown", phone).catch(() => "");
}
export function closeSimulator(): void {
  building?.kill();
  screen?.child.kill();
  screen = null;
}

async function schemeOf(app: PhoneApp): Promise<string> {
  const shared = (await Promise.all([app.file, path.join(path.dirname(app.file), `${app.name}.xcodeproj`)].map((folder) => readdir(path.join(folder, "xcshareddata", "xcschemes")).catch(() => [] as string[])))).flat()
    .filter((file) => file.endsWith(".xcscheme")).map((file) => file.slice(0, -9));
  return shared.includes(app.name) ? app.name : (shared[0] ?? app.name);
}

/** Builds an app, puts it on the phone that is on screen and opens it. What it builds stays out of the app's own folder. */
export async function openApp(id: unknown): Promise<void> {
  const app = apps.find((one) => one.id === id);
  if (!app) throw new UserError("That app is no longer on this Mac", 404);
  if (!screen) throw new UserError("Start the simulator first", 409);
  if (building) throw new UserError("Another app is still being built", 409);
  const { phone } = screen;
  const now: Job = job = { app: app.id, name: app.name, step: "building", error: "" };
  const folder = path.join(DATA, "simulator", app.id);
  await mkdir(folder, { recursive: true });
  const common = [app.file.endsWith(".xcworkspace") ? "-workspace" : "-project", app.file, "-scheme", await schemeOf(app), "-configuration", "Debug", "-destination", `id=${phone}`, "-derivedDataPath", folder];
  const child = building = spawn("xcodebuild", [...common, "build"], { cwd: path.dirname(app.file), stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  const add = (chunk: Buffer) => { log = (log + chunk).slice(-400_000); };
  child.stdout!.on("data", add);
  child.stderr!.on("data", add);
  const fail = (error: string) => { now.step = "failed"; now.error = error; };
  child.on("error", (error) => { building = null; fail(error.message); });
  child.on("close", async (code, signal) => {
    building = null;
    if (signal) return fail("Stopped");
    if (code !== 0) return fail(buildErrors(log).join("\n") || log.trim().split("\n").slice(-3).join("\n").slice(-600) || `Xcode stopped with code ${code}`);
    try {
      now.step = "opening";
      const built = (JSON.parse(await run("xcodebuild", [...common, "-showBuildSettings", "-json"], 120_000)) as { buildSettings: Record<string, string> }[])
        .map((one) => one.buildSettings).find((one) => one.WRAPPER_EXTENSION === "app" && !/Watch/.test(one.PRODUCT_TYPE ?? ""));
      if (!built) throw new Error("This project does not make an iPhone app");
      await simctl("install", phone, path.join(built.TARGET_BUILD_DIR!, built.WRAPPER_NAME!));
      await simctl("launch", "--terminate-running-process", phone, built.PRODUCT_BUNDLE_IDENTIFIER!);
      now.step = "done";
    } catch (error) {
      fail((error as Error).message.slice(0, 600));
    }
  });
}
export const stopBuild = () => void building?.kill();

// ---- Passing the page on

export interface Place { host: string; port: number; secret?: string }
/** This Mac's own screen, when it is on. */
export const screenHere = (): Place | null => (screen ? { host: "127.0.0.1", port: screen.port } : null);

const DROP = new Set(["host", "origin", "referer", "cookie", "authorization", "accept-encoding", "connection", "forwarded", "via", "x-real-ip"]);
/** What the next one may know of a request: nothing about your sign-in, and always from its own address. */
function pass(request: IncomingMessage, to: Place, upgrade: boolean) {
  const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !DROP.has(name) && !/^(x-forwarded-|tailscale-)/.test(name)));
  const own = `${to.host}:${to.port}`;
  const call = ask({ host: to.host, port: to.port, method: request.method, path: request.url, headers: {
    ...headers, host: own, ...(to.secret && { authorization: `Bearer ${to.secret}` }),
    ...((upgrade || request.method !== "GET") && { origin: `http://${own}` }), ...(upgrade && { connection: "Upgrade" }),
  } });
  return { call, own };
}
export function passPage(request: IncomingMessage, response: ServerResponse, to: Place, frame: string): void {
  const { call, own } = pass(request, to, false);
  call.on("response", async (answer) => {
    const { "set-cookie": _, connection: __, "keep-alive": ___, "x-frame-options": ____, ...headers } = answer.headers;
    const type = headers["content-type"] ?? "";
    const rules = [headers["content-security-policy"]].flat().filter((rule): rule is string => !!rule && !rule.includes("frame-ancestors"));
    const out: Record<string, string | string[] | undefined> = { ...headers, "content-security-policy": [...rules, `frame-ancestors ${frame}`] };
    if (!/^(text\/html|application\/json)/.test(type)) {
      response.writeHead(answer.statusCode ?? 502, out as Record<string, string>);
      response.flushHeaders();
      answer.on("error", () => response.destroy());
      return void answer.pipe(response);
    }
    // It names its own address in the page, which only this computer knows.
    const parts: Buffer[] = [];
    try { for await (const part of answer) parts.push(part); } catch { return void response.destroy(); }
    const { "content-length": length, "transfer-encoding": _t, etag: _e, ...rest } = out;
    response.writeHead(answer.statusCode ?? 502, rest as Record<string, string>);
    response.end(Buffer.concat(parts).toString("utf8").replaceAll(own, request.headers.host ?? own));
  });
  call.on("error", () => { if (response.headersSent) response.destroy(); else response.writeHead(502, { "content-type": "text/plain" }).end("The simulator is not answering"); });
  response.on("close", () => call.destroy());
  request.pipe(call);
}
export function passSocket(request: IncomingMessage, socket: Duplex, head: Buffer, to: Place): void {
  const { call } = pass(request, to, true);
  const end = () => { socket.destroy(); call.destroy(); };
  socket.on("error", end).on("close", end);
  call.on("error", end);
  call.on("response", end);
  call.on("upgrade", (answer, other, first) => {
    other.on("error", end).on("close", end);
    const lines = answer.rawHeaders.flatMap((name, at, all) => (at % 2 ? [] : [`${name}: ${all[at + 1]}`]));
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join("\r\n")}\r\n\r\n`);
    if (first.length) socket.write(first);
    if (head.length) other.write(head);
    socket.pipe(other).pipe(socket);
  });
  call.end();
}
