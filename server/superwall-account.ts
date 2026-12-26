// Signing in to Superwall in the browser instead of making a key. Superwall's own tool does the sign-in and keeps it
// in Homebase's private folder. That sign-in can do whatever you can do in Superwall, so only reads may use it.
import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { DATA } from "./store.ts";
import { SuperwallError } from "./superwall.ts";

const HOME = path.join(DATA, "superwall");
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "superwall-cli.mjs");
const run = promisify(execFile);

interface Answer { status?: string; verification_url?: string; user_code?: string; expires_at?: string; error?: { message: string } }

async function superwall(...words: string[]): Promise<Answer> {
  const env: NodeJS.ProcessEnv = { ...process.env, SUPERWALL_HOME: HOME, SUPERWALL_NO_UPDATE: "1", DO_NOT_TRACK: "1" };
  delete env.SUPERWALL_API_KEY;
  // It says why it failed in the same place as its answer, and then also ends with an error.
  const { stdout } = await run(process.execPath, [CLI, ...words, "--json"], { cwd: DATA, env, timeout: 90_000, windowsHide: true })
    .catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
  try {
    return JSON.parse(stdout) as Answer;
  } catch {
    return { error: { message: "Superwall's sign-in did not start" } };
  }
}

/** What the tool saved. Its version is pinned in package.json because this reads its file. */
function saved(): { accessToken?: string; accessTokenExpiresAt?: number } | null {
  try {
    return JSON.parse(readFileSync(path.join(HOME, "auth.json"), "utf8"));
  } catch {
    return null;
  }
}

export const signedIn = () => !!saved()?.accessToken;

/** Opens the browser, and answers with the page and code to approve there. */
export async function startSignIn(): Promise<{ url: string; code: string; until: number }> {
  const answer = await superwall("login");
  if (!answer.verification_url?.startsWith("https://")) throw new SuperwallError("Could not reach Superwall to sign in. Try again");
  return { url: answer.verification_url, code: answer.user_code ?? "", until: Date.parse(answer.expires_at ?? "") || Date.now() + 600_000 };
}

/** Waits up to a minute for the approval. */
export async function finishSignIn(): Promise<boolean> {
  const answer = await superwall("login", "--poll");
  if (answer.status === "logged_in") return true;
  if (answer.status === "pending") return false;
  throw new SuperwallError(answer.status === "needs_organization" ? "That Superwall account has no apps yet" : "Superwall did not finish the sign-in. Try again");
}

/** A pass for reading, renewed by the tool when it runs out. */
export async function accessToken(): Promise<string> {
  const fresh = () => {
    const session = saved();
    return session?.accessToken && (session.accessTokenExpiresAt ?? Infinity) > Date.now() + 90_000 ? session.accessToken : null;
  };
  const ready = fresh();
  if (ready) return ready;
  const answer = await superwall("get", "/v2/me");
  const renewed = fresh();
  if (renewed) return renewed;
  throw new SuperwallError(/logged in/.test(answer.error?.message ?? "") ? "Superwall signed you out. Sign in again" : "Could not reach Superwall");
}

export async function signOut(): Promise<void> {
  await superwall("logout");
  rmSync(HOME, { recursive: true, force: true });
}
