import { networkInterfaces } from "node:os";
import { adoptAccount, account, config, saveConfig, settings, saveSettings, cleanSettings, type Peer, type Settings } from "./store.ts";
import { emit } from "./live.ts";
import { pull, type Remote, type SyncIndex } from "./sync.ts";
import { mergeTodos } from "./todos.ts";
import { UserError } from "./types.ts";

/** This computer's Tailscale address. Tailscale hands out 100.64.0.0 to 100.127.255.255. */
export function isTailscale(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return a === 100 && b !== undefined && b >= 64 && b <= 127;
}
export function tailscaleAddress(): string | null {
  for (const list of Object.values(networkInterfaces()))
    for (const item of list ?? []) if (item.family === "IPv4" && isTailscale(item.address)) return item.address;
  return null;
}

/** Only this computer and Tailscale addresses: the account's keys must never cross an open network. */
export function peerUrl(input: string, port: number): string {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    throw new UserError("That address does not look right");
  }
  if (!url.port && url.protocol === "http:") url.port = String(port);
  if (!isTailscale(url.hostname) && !url.hostname.endsWith(".ts.net"))
    throw new UserError("Use the other computer's Tailscale address. It starts with 100.");
  return url.origin;
}

export async function callPeer(peer: { url: string }, path: string, init: RequestInit = {}, timeout = 20_000) {
  let response: Response;
  try {
    response = await fetch(`${peer.url}${path}`, {
      ...init,
      redirect: "error",
      headers: { ...init.headers, ...(account ? { authorization: `Bearer ${account.secret}` } : {}) },
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new UserError("That computer did not answer. Check that it is awake and Homebase is open there", 502);
  }
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new UserError(error ?? `That computer answered with ${response.status}`, response.status);
  }
  return response;
}

export function addPeer(peer: Peer): void {
  if (peer.id === config.id) return;
  config.peers = [...config.peers.filter((old) => old.id !== peer.id && old.url !== peer.url), peer];
  saveConfig();
  watch(peer);
  emit({ type: "board" });
}
export function removePeer(id: string): void {
  config.peers = config.peers.filter((peer) => peer.id !== id);
  saveConfig();
  streams.get(id)?.abort();
  states.delete(id);
  emit({ type: "board" });
}

/** Signs this computer in to the account that already lives on another one, and links the two. */
export async function joinAccount(input: { url: string; username: string; password: string }, me: Peer, port: number) {
  if (account) throw new UserError("This computer already has an account", 409);
  const url = peerUrl(input.url, port);
  const response = await callPeer({ url }, "/api/link", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: input.username, password: input.password, peer: me }),
  });
  const answer = (await response.json()) as {
    account: Parameters<typeof adoptAccount>[0];
    peers: Peer[];
    settings: Settings;
  };
  adoptAccount(answer.account);
  takeSettings(answer.settings);
  for (const peer of answer.peers) addPeer({ ...peer, url: peer.id === answer.peers[0]?.id ? url : peer.url });
}

export function takeSettings(next: Settings | undefined): void {
  if (!next || !(next.updatedAt > settings.updatedAt)) return;
  // A computer that still has an older version leaves out settings it does not know.
  if ((next.format ?? 0) < settings.format) return;
  saveSettings(cleanSettings(next, settings));
  emit({ type: "settings" });
}

// ---- What the other computers are doing

const states = new Map<string, Record<string, unknown>>();
const streams = new Map<string, AbortController>();
export const peerState = (id: string) => states.get(id) ?? null;

const remoteOf = (peer: Peer): Remote => {
  const query = (thread: { provider: string; id: string }, name: string, extra: Record<string, number>) =>
    new URLSearchParams({ provider: thread.provider, id: thread.id, name, ...mapValues(extra) });
  return {
    id: peer.id,
    name: peer.name,
    index: async () => (await callPeer(peer, "/api/sync/index", {}, 120_000)).json() as Promise<SyncIndex>,
    hash: async (thread, name, length) =>
      ((await (await callPeer(peer, `/api/sync/hash?${query(thread, name, { length })}`, {}, 120_000)).json()) as { hash: string }).hash,
    chunk: async (thread, name, start) =>
      Buffer.from(await (await callPeer(peer, `/api/sync/chunk?${query(thread, name, { start })}`, {}, 120_000)).arrayBuffer()),
  };
};
const mapValues = (input: Record<string, number>) =>
  Object.fromEntries(Object.entries(input).map(([key, value]) => [key, String(value)]));

async function refresh(peer: Peer): Promise<void> {
  const state = (await (await callPeer(peer, "/api/here")).json()) as Record<string, unknown> & { settings: Settings };
  takeSettings(state.settings);
  if (typeof state.name === "string" && state.name !== peer.name) {
    peer.name = state.name.slice(0, 60);
    saveConfig();
  }
  mergeTodos(state.todos);
  const back = !states.has(peer.id);
  states.set(peer.id, state);
  // Marked as theirs, or the two computers would keep telling each other to look again.
  emit({ type: "board", host: peer.id });
  if (back) void syncAll();
}

/** Follows one computer: its live events, its threads, and a copy round now and then. */
function watch(peer: Peer): void {
  streams.get(peer.id)?.abort();
  const stop = new AbortController();
  streams.set(peer.id, stop);
  let wait = 2000;
  const loop = async () => {
    while (!stop.signal.aborted) {
      try {
        await refresh(peer);
        wait = 2000;
        await follow(peer, stop.signal);
      } catch {
        // Asleep or offline. Try again below, less and less often.
      }
      if (states.delete(peer.id)) emit({ type: "board" });
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 60_000);
    }
  };
  void loop();
}

async function follow(peer: Peer, signal: AbortSignal): Promise<void> {
  const response = await fetch(`${peer.url}/events`, {
    headers: { authorization: `Bearer ${account?.secret}` },
    redirect: "error",
    signal,
  });
  if (!response.ok || !response.body) throw new Error("No events");
  let buffer = "";
  let pending: NodeJS.Timeout | null = null;
  const decoder = new TextDecoder();
  // The other side sends a sign of life every 15 seconds. Silence means it fell asleep.
  let quiet: NodeJS.Timeout | undefined;
  const reader = response.body.getReader();
  const alive = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => void reader.cancel().catch(() => {}), 45_000);
  };
  try {
    for (alive(); ; alive()) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        if (!part.startsWith("data: ")) continue;
        const event = JSON.parse(part.slice(6)) as Record<string, unknown>;
        if (event.host) continue; // Something it heard from a third computer.
        if (["board", "settings", "state", "files"].includes(String(event.type)))
          pending ??= setTimeout(() => {
            pending = null;
            void refresh(peer).catch(() => {});
          }, 300);
        if (["item", "delta", "state"].includes(String(event.type))) emit({ ...event, host: peer.id });
      }
    }
  } finally {
    clearTimeout(quiet);
    if (pending) clearTimeout(pending);
  }
}

export async function syncAll(): Promise<void> {
  for (const peer of config.peers) if (states.has(peer.id)) await pull(remoteOf(peer)).catch(() => {});
}
export function startPeers(): void {
  for (const peer of config.peers) watch(peer);
  setInterval(() => void syncAll(), 30_000).unref();
}
