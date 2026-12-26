import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Set before the app is loaded, so tests never touch your real files.
const home = mkdtempSync(path.join(tmpdir(), "homebase-test-"));
process.env.HOMEBASE_DIR = path.join(home, "data");
process.env.HOMEBASE_FILES = path.join(home, "files");
process.env.CLAUDE_CONFIG_DIR = path.join(home, "claude");
process.env.CODEX_HOME = path.join(home, "codex");

const store = await import("../server/store.ts");
const { chooseText, isThreadFile, mergeText } = await import("../server/sync.ts");
const { parseClaude, parseCodex } = await import("../server/threads.ts");
const { originOf, remoteKey } = await import("../server/projects.ts");
const { isTailscale, peerUrl } = await import("../server/peers.ts");
const { freePath, safeName } = await import("../server/files.ts");
const { eventsBetween } = await import("../server/calendar.ts");
const { readItem, readLines } = await import("../server/codex.ts");
const board = await import("../web/board.js" as string);
const sha = async (text: string) => (await import("node:crypto")).createHash("sha256").update(text).digest("hex");

test("titles come from what was typed, not from wrapped context", () => {
  const claude = parseClaude([
    { type: "user", cwd: "/a", message: { content: "<system-reminder>x</system-reminder>" } },
    { type: "user", cwd: "/a", message: { content: [{ type: "text", text: "Fix the\nlogin" }] } },
  ]);
  assert.equal(claude?.title, "Fix the login");
  const codex = parseCodex([
    { type: "session_meta", payload: { cwd: "/b" } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ text: "<environment_context>" }] } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ text: "Add tests" }] } },
  ]);
  assert.equal(codex?.title, "Add tests");
});

test("a project has the same key however its Git address is written", () => {
  for (const url of ["git@github.com:Me/App.git", "https://github.com/me/app", "ssh://git@github.com/me/app.git"])
    assert.equal(remoteKey(url), "github.com/me/app");
  assert.equal(originOf('[remote "origin"]\n\turl = https://github.com/me/app.git\n[branch "main"]'), "https://github.com/me/app.git");
});

test("only a thread's own files can be named when copying", () => {
  const id = "a29fae73-d84c-4258-9fcd-319457f94859";
  assert.ok(isThreadFile("claude", id, `${id}.jsonl`));
  assert.ok(isThreadFile("claude", id, `${id}/subagents/agent-1.jsonl`));
  assert.ok(isThreadFile("codex", id, `rollout-2026-12-26T00-00-00-${id}.jsonl`));
  for (const name of ["../../.bashrc", `${id}/../x`, `${id}/subagents/../../x`, "/etc/passwd", `${id}\\x`, "settings.json"])
    assert.equal(isThreadFile("claude", id, name), false, name);
});

test("memory: one side's change is taken, both sides' changes are joined", async () => {
  const at = (text: string, when: number) => ({ text, at: when });
  assert.equal(chooseText(null, at("a\n", 1), undefined), "a\n");
  assert.equal(chooseText(null, at("a\n", 1), await sha("a\n")), null, "a file deleted here stays deleted");
  assert.equal(chooseText(at("a\n", 1), at("b\n", 2), await sha("a\n")), "b\n");
  assert.equal(chooseText(at("b\n", 2), at("a\n", 1), await sha("a\n")), null);
  const left = chooseText(at("a\nx\n", 1), at("a\ny\n", 2), await sha("a\n"));
  const right = chooseText(at("a\ny\n", 2), at("a\nx\n", 1), await sha("a\n"));
  assert.equal(left, "a\ny\nx\n");
  assert.equal(right, left, "both computers must end with the same text");
  assert.equal(mergeText("a\nb\n", "b\na\n"), "a\nb\n");
});

test("the other computer must be on Tailscale", () => {
  assert.ok(isTailscale("100.101.1.2"));
  assert.ok(!isTailscale("100.1.1.2") && !isTailscale("192.168.1.2"));
  assert.equal(peerUrl("100.101.1.2", 4777), "http://100.101.1.2:4777");
  assert.throws(() => peerUrl("example.com", 4777), /Tailscale/);
});

test("file names cannot leave the shelf or replace a file", async () => {
  assert.equal(safeName("../../evil.sh"), "evil.sh");
  assert.equal(safeName("C:\\x\\a:b.txt"), "a_b.txt");
  assert.equal(safeName("con.txt"), "_con.txt");
  assert.ok((await freePath("a.txt")).endsWith("a.txt"));
});

test("accounts: the right password works, wrong ones run out", async () => {
  await assert.rejects(store.createAccount("me", "short"), /10 characters/);
  await store.createAccount("me", "a long password");
  await store.checkPassword("Me", "a long password");
  for (let i = 0; i < 10; i++) await assert.rejects(store.checkPassword("me", "nope"), /Wrong/);
  await assert.rejects(store.checkPassword("me", "a long password"), /Too many/);
  const token = store.startSession();
  assert.ok(store.hasSession(token) && !store.hasSession("0".repeat(64)) && !store.isPeerSecret(token));
  store.endSession(token);
  assert.ok(!store.hasSession(token));
});

test("settings keep only known values", () => {
  const next = store.cleanSettings(
    { accent: "red;}", size: 900, pins: [{ name: "x", url: "https://evil.example" }], sections: [{ id: "usage", shown: false, width: 3 }] },
    store.settings,
  );
  assert.equal(next.accent, store.settings.accent);
  assert.equal(next.size, store.settings.size);
  assert.deepEqual(next.pins, []);
  assert.deepEqual(next.sections[0], { id: "usage", shown: false, width: 6 });
  assert.equal(next.sections.length, store.settings.sections.length);
});

test("a project is in one section at most, and broken sections are dropped", () => {
  const { groups } = store.cleanSettings(
    { groups: [{ id: "a", name: " Work ", projects: ["p", "q"], pins: [] }, { id: "b", name: "", projects: ["q"], pins: [] }, { id: "../x", name: "x", projects: [], pins: [] }] },
    store.settings,
  );
  assert.deepEqual(groups, [{ id: "a", name: "Work", projects: ["p", "q"], pins: [] }, { id: "b", name: "Section", projects: [], pins: [] }]);
});

test("tabs open in the section of their project and move with it", () => {
  const threads = [{ id: "t1", project: { key: "p" } }, { id: "t2", project: { key: "z" } }];
  let groups = [{ id: "a", name: "Work", projects: ["p"], pins: [] as string[] }];
  let tabs = { section: "", at: null, list: [], last: {} } as any;
  let n = 0;
  const open = (hash: string) => (tabs = board.openTab(tabs, hash, { groups, threads, id: `n${++n}` }));
  open("#/thread/h/t1/claude");
  assert.equal(tabs.section, "a");
  open("#/calendar"); // Belongs nowhere, so it opens where you are.
  assert.equal(tabs.section, "a");
  open("#/thread/h/t2/claude");
  assert.equal(tabs.section, "");
  open("#/thread/h/t1/claude");
  assert.deepEqual([tabs.section, tabs.at, tabs.list.length], ["a", "n1", 3]);
  open("#/new");
  open("#/thread/h/new-thread/claude"); // An empty new tab turns into the thread, even before the list knows it.
  assert.deepEqual([tabs.section, tabs.list.length], ["a", 4]);
  tabs = board.moveTab(tabs, tabs.at, "n1");
  assert.equal(tabs.list[0].hash, "#/thread/h/new-thread/claude");
  const closed = board.closeTab(tabs, tabs.at, { groups, threads });
  assert.deepEqual([closed.next.id, closed.tabs.at], ["n1", "n1"]);
  assert.equal(board.closeTab(tabs, "n1", { groups, threads }).next, undefined);
  groups = [];
  assert.equal(board.tabSection(tabs.list[0], groups, threads), "");
});

test("a thread on two computers shows once, with the busy copy first", () => {
  const thread = (state: string, at: string) => ({ id: "t", state, lastActivityAt: at, project: { key: "k", name: "app", root: "/x" }, hasFolder: true });
  const list = board.mergeThreads([
    { id: "pc", name: "Desktop", threads: [thread("needs", "1")] },
    { id: "mac", name: "MacBook", threads: [thread("idle", "2")] },
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].host, "pc");
  assert.deepEqual(list[0].places, ["Desktop", "MacBook"]);
  assert.equal(board.groupProjects(list, { k: { name: "Mine" } })[0].name, "Mine");
});

test("Home sums up the day from what is really there", () => {
  const now = new Date("2026-05-04T10:00:00");
  const thread = (state: string, title = "Fix login", provider = "claude") => ({ state, title, provider, lastActivityAt: now.toISOString(), project: { name: "app" } });
  const event = { title: "Design review", start: "2026-05-04T13:30:00", end: "2026-05-04T14:00:00", allDay: false };
  const at = () => "1:30 PM";
  assert.deepEqual(board.brief([], [], now, at), ["Nothing is waiting for you."]);
  assert.deepEqual(board.brief([thread("needs"), thread("working", "x", "codex")], [event], now, at), [
    "Fix login is waiting for your answer.", "Codex is working on one thread.", "Design review is at 1:30 PM.",
  ]);
  assert.deepEqual(board.brief([thread("needs"), thread("failed"), thread("working"), thread("working", "y", "codex")], [], now, at), [
    "Two threads need you.", "Claude and Codex are working on two threads.",
  ]);
});

test("repeating events are expanded", () => {
  const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Gym\r\nDTSTART:20260101T150000Z\r\nDTEND:20260101T160000Z\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  assert.equal(eventsBetween(ics, new Date("2026-12-25T00:00:00Z"), new Date("2026-12-27T00:00:00Z")).length, 2);
});

test("a Codex command shows without its shell wrapper", () => {
  const item = readItem({ type: "commandExecution", id: "1", command: "/bin/bash -lc 'npm test'", status: "completed", aggregatedOutput: "ok" });
  assert.equal(item?.text, "npm test\n\nok");
});

test("a saved Codex thread reads back as messages and tools", () => {
  const line = (payload: object) => JSON.stringify({ type: "response_item", payload });
  const items = readLines([
    line({ type: "message", role: "user", content: [{ text: "<environment_context>" }] }),
    line({ type: "message", role: "user", content: [{ text: "Run the tests" }] }),
    line({ type: "function_call", call_id: "c", name: "exec_command", arguments: '{"cmd":"npm test"}' }),
    line({ type: "function_call_output", call_id: "c", output: "ok" }),
    line({ type: "message", role: "assistant", content: [{ text: "All pass" }] }),
    '{"type":"response_it',
  ]);
  assert.deepEqual(items.map((item) => [item.kind, item.text]), [["user", "Run the tests"], ["tool", "npm test\n\nok"], ["text", "All pass"]]);
});
