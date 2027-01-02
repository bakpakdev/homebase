import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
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
const { originOf, projectOf, remoteKey } = await import("../server/projects.ts");
const { isTailscale, peerUrl } = await import("../server/peers.ts");
const { freePath, safeName } = await import("../server/files.ts");
const { eventDetails, eventsBetween } = await import("../server/calendar.ts");
const { readSubagents, stateOf, summarize, workedIn } = await import("../server/subagents.ts");
const { justReads } = await import("../server/claude.ts");
const { addLine, mergeWater, water } = await import("../server/water.ts");
const { cleanMail } = await import("../server/mail.ts");
const { withUsual } = await import("../server/tools.ts");
const { fetchProceeds } = await import("../server/superwall.ts");
const { addUp, checkStripeKey, together } = await import("../server/stripe.ts");
const { engineAt } = await import("../web/engines.js" as string);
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

test("subagents: found next to a Claude thread or as a Codex thread of their own, with their job and answer", async () => {
  const fs = await import("node:fs/promises");
  const { findAll } = await import("../server/threads.ts");
  const [top, middle, low] = ["1", "2", "3"].map((n) => `${n.repeat(8)}-0000-4000-8000-000000000000`);
  const at = new Date().toISOString();
  const lines = (rows: object[]) => rows.map((row) => JSON.stringify({ timestamp: at, ...row })).join("\n");
  const project = path.join(home, "claude", "projects", "p");
  const helpers = path.join(project, top!, "subagents");
  const codex = path.join(home, "codex", "sessions", "2026", "12", "26");
  await fs.mkdir(helpers, { recursive: true });
  await fs.mkdir(codex, { recursive: true });
  const asked = { type: "user", uuid: "u", message: { content: "Find every slow query" } };
  await fs.writeFile(path.join(project, `${top}.jsonl`), lines([{ ...asked, cwd: home }]));
  await fs.writeFile(path.join(helpers, "agent-a1.jsonl"), lines([asked, { type: "assistant", uuid: "v", message: { content: [{ type: "text", text: "Two are slow" }] } }]));
  await fs.writeFile(path.join(helpers, "agent-a1.meta.json"), JSON.stringify({ agentType: "Explore", description: "Slow queries", finished: true }));
  await fs.writeFile(path.join(helpers, "agent-acompact-1.jsonl"), lines([asked]));
  const spawned = (id: string, by: string, job: string) => fs.writeFile(path.join(codex, `rollout-2026-12-26T00-00-00-${id}.jsonl`), lines([
    { type: "session_meta", payload: { id, cwd: home, source: { subagent: { thread_spawn: { parent_thread_id: by, agent_path: `/root/${job}`, agent_role: "worker" } } } } },
    { type: "session_meta", payload: { id: by, cwd: "/other", source: "cli" } },
    { type: "event_msg", payload: { type: "task_started" } },
  ]));
  await spawned(middle!, top!, "check_tests");
  await spawned(low!, middle!, "read_docs");
  const own = "44444444-0000-4000-8000-000000000000";
  await fs.writeFile(path.join(codex, `rollout-2026-12-26T00-00-00-${own}.jsonl`), lines([{ type: "session_meta", payload: { id: own, cwd: home, parent_thread_id: top, source: { subagent: { other: "guardian" } } } }]));
  const found = await readSubagents(await findAll());
  const by = Object.fromEntries(found.map((item) => [item.id, item]));
  assert.deepEqual(Object.keys(by).sort(), [middle, low, "a1"].sort());
  assert.deepEqual([by.a1!.kind, by.a1!.task, by.a1!.state, by.a1!.answer], ["Explore", "Slow queries", "done", "Two are slow"]);
  assert.deepEqual([by[middle!]!.task, by[middle!]!.kind, by[middle!]!.state], ["Check tests", "worker", "working"]);
  assert.equal(by[low!]!.thread, top, "a helper of a helper belongs to the thread you see");
});

test("subagents: one that went quiet has stopped, but a long step gets more time", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  assert.equal(stateOf({ end: null, busy: false, lastAt: ago(30) }, now), "working");
  assert.equal(stateOf({ end: null, busy: false, lastAt: ago(90) }, now), "failed");
  assert.equal(stateOf({ end: null, busy: true, lastAt: ago(90) }, now), "working");
  assert.equal(stateOf({ end: "answered", busy: false, lastAt: ago(30) }, now), "done");
  assert.equal(summarize("claude", [{ type: "user", uuid: "u", message: { content: "Warmup" } }], {}, now), null);
  assert.equal(summarize("codex", [{ type: "event_msg", payload: { type: "turn_aborted" } }], {}, now)?.end, "failed");
});

test("subagents you made show before their first job, and as that job while they work", async () => {
  const fs = await import("node:fs/promises");
  const { readClaudeAgent, readCodexAgent, readMade } = await import("../server/team.ts");
  assert.deepEqual(readClaudeAgent("---\nname: icon-artist\ndescription: >\n  Draws icons.\n  Use it for logos\ntools: Read\n---\nYou draw"), { name: "icon-artist", about: "Draws icons. Use it for logos" });
  assert.equal(readClaudeAgent('---\r\nname: "a"\r\ndescription: "Says \\"hi\\""\r\n---\r\n')?.about, 'Says "hi"');
  assert.equal(readClaudeAgent("# Just notes"), null);
  assert.deepEqual(readCodexAgent('developer_instructions = """\nname = "wrong"\n"""\nname = "tester"\ndescription = "Tests it"\n[mcp]\nname = "x"'), { name: "tester", about: "Tests it" });
  const root = path.join(home, "made");
  await fs.mkdir(path.join(root, ".claude", "agents", "art"), { recursive: true });
  await fs.mkdir(path.join(root, "web"), { recursive: true });
  await fs.writeFile(path.join(root, ".claude", "agents", "art", "icons.md"), "---\nname: icon-artist\ndescription: Draws icons\n---\n");
  const project = { key: "p", name: "Made", root };
  const made = await readMade([{ cwd: path.join(root, "web"), project, hasFolder: true }]);
  assert.deepEqual(made, [{ provider: "claude", name: "icon-artist", about: "Draws icons", project: "p" }]);
  const lists = [{ host: "pc", items: [], made }, { host: "mac", items: [], made }];
  assert.deepEqual(board.crewOf(lists, [], [project]).ready.map((one: any) => one.kind), ["icon-artist"]);
  assert.equal(board.crewOf(lists, [], []).made.length, 0, "only in the section of its project");
  const job = { id: "j", provider: "claude", kind: "icon-artist", task: "Draw", state: "working", project, parent: { project } };
  const busy = board.crewOf(lists, [job], [project]);
  assert.deepEqual([busy.ready.length, busy.working[0].seat, busy.made[0].state], [0, busy.made[0].id, "working"]);
});

test("a helper in an online thread that reported itself works in its project, until it is lost", async () => {
  const { readReport } = await import("../server/online.ts");
  const now = Date.parse("2026-12-27T12:00:00Z");
  const said = (change: object) => readReport("a", JSON.stringify({ kind: "artist", state: "working", started: now / 1000 - 60, at: now / 1000 - 60, ...change }), "p", now);
  assert.equal(said({})?.state, "working");
  assert.equal(said({ state: "done" })?.state, "done");
  assert.equal(said({ at: now / 1000 - 4000 })?.state, "done", "it never said that it finished");
  assert.deepEqual([said({ kind: 1 }), said({ at: "x" }), said({ at: 9e15 }), readReport("a", "null", "p", now), readReport("a", "{", "p", now)], [null, null, null, null, null]);
  const project = { key: "p", name: "P" };
  const made = [{ provider: "claude", name: "artist", about: "", project: "p" }];
  const lists = ["pc", "mac"].map((host) => ({ host, items: [], made, online: { items: [said({})] } }));
  const jobs = board.mergeSubagents(lists, [], [project]);
  assert.deepEqual(jobs.map((one: any) => [one.id, one.project.key, one.online]), [["online-a", "p", true]], "once, also when both computers read it");
  assert.equal(board.crewOf(lists, jobs, [project]).made[0].state, "working");
  assert.equal(board.mergeSubagents(lists, [], []).length, 0);
  assert.equal(board.jobOf({ ...jobs[0], kind: "general-purpose" }), "helper", "the words Homebase adds say nothing about its job");
  const kept = store.cleanSettings({ online: ["git:github.com/me/app", "name:app", 3] as string[] }, store.settings);
  assert.deepEqual(kept.online, ["git:github.com/me/app"]);
});

test("a section without projects gets the ones that share its name", () => {
  const group = (name: string, projects: string[] = []) => ({ name, projects, pins: [] });
  const projects = [{ key: "q", name: "notes-for-the-trail" }, { key: "h", name: "homebase" }, { key: "x", name: "popup", hidden: true }];
  const found = (name: string) => board.withProjects([group(name)], projects)[0].projects;
  assert.deepEqual([found("Trail Notes"), found("trailnotes"), found("Home"), found("popup")], [["q"], ["q"], [], []]);
  assert.deepEqual(board.withProjects([group("Other", ["q"]), group("Trail Notes")], projects)[1].projects, [], "not when it is in another section");
  assert.deepEqual(board.withProjects([group("Trail Notes")], [], [{ url: "u", name: "Trail Notes" }])[0].pins, ["u"]);
});

test("a subagent belongs where most of its files are", () => {
  const projects = [{ key: "a", root: "C:\\code\\app" }, { key: "b", root: "/code/app-two" }];
  assert.equal(workedIn(["c:/code/app/x.ts", "C:\\code\\app\\y.ts", "/code/app-two/z"], projects), "a");
  assert.equal(workedIn(["/code/app-twofold/z", "/usr/bin"], projects), undefined);
  const row = { type: "assistant", uuid: "v", message: { content: [{ type: "tool_use", id: "1", name: "Bash", input: { command: "cd /code/app-two && ls; curl https://x.com/a" } }] } };
  assert.deepEqual(summarize("claude", [{ type: "user", uuid: "u", message: { content: "Go" } }, row], {}, Date.now())?.paths, ["/code/app-two"]);
});

test("a subagent is dressed for its kind, or for the first word of its task that names a job", () => {
  const job = (kind: string, task: string) => board.jobOf({ kind, task });
  assert.equal(job("Explore", "Build a list"), "scout");
  assert.equal(job("code-reviewer", "Look at the new search"), "reviewer");
  assert.equal(job("default", "Test the upload form"), "tester");
  assert.equal(job("general-purpose", "Fix the test for the chart"), "builder");
  assert.equal(job("default", "Audit the login for security holes"), "guard");
  assert.equal(job("worker", "Something else"), "builder");
  assert.equal(job("default", "Something else"), "helper");
});

test("subagents of a thread on both computers show once, in the project they belong to", () => {
  const item = (id: string, thread: string, lastAt: string) => ({ id, thread, lastAt });
  const [here, there] = [{ key: "here" }, { key: "there" }];
  const threads = [{ id: "t", title: "T", project: here }, { id: "u", title: "U", project: here }];
  const merge = (items: object[], projects: object[], made: object[] = []) =>
    board.mergeSubagents([{ host: "pc", items, made }, { host: "mac", items: [item("a", "t", "2")] }], threads, projects).map((one: any) => [one.id, one.host, one.project.key]);
  assert.deepEqual(merge([item("a", "t", "1"), item("b", "gone", "1")], [here, there]), [["a", "mac", "here"]]);
  // Started from another folder, but made for this project. The other one of that thread goes along.
  threads.push({ id: "v", title: "V", project: there });
  const away = [{ ...item("c", "u", "4"), kind: "artist", provider: "claude" }, item("d", "u", "3")];
  assert.deepEqual(merge(away, [there], [{ provider: "claude", name: "artist", project: "there" }]), [["c", "pc", "there"], ["d", "pc", "there"]]);
  assert.deepEqual(merge([{ ...item("e", "u", "4"), project: "there" }], [there]), [["e", "pc", "there"]]);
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
    { accent: "red;}", size: 900, pins: [{ name: "x", url: "https://evil.example" }], sections: [{ id: "usage", shown: false, width: 2 }] },
    store.settings,
  );
  assert.equal(next.accent, store.settings.accent);
  assert.equal(next.size, store.settings.size);
  assert.deepEqual(next.pins, []);
  assert.deepEqual(next.sections[0], { id: "usage", shown: false, width: 6 });
  assert.equal(next.sections.length, store.settings.sections.length);
});

test("a second copy of a project counts as the project", async () => {
  const gone = await projectOf("C:\\code\\app\\.claude\\worktrees\\bold-name-1a2b3c");
  assert.deepEqual([gone.project.name, gone.exists], ["app", false]);
});

test("a project is in one section at most, and broken sections are dropped", () => {
  const { groups } = store.cleanSettings(
    { groups: [{ id: "a", name: " Work ", projects: ["p", "q"], pins: [] }, { id: "b", name: "", projects: ["q"], pins: [] }, { id: "../x", name: "x", projects: [], pins: [] }] },
    store.settings,
  );
  assert.deepEqual(groups, [{ id: "a", name: "Work", projects: ["p", "q"], pins: [] }, { id: "b", name: "Project", projects: [], pins: [] }]);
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

test("Home keeps one page, and Claude or Codex waiting", () => {
  let tabs = { section: "", at: null, list: [], last: {} } as any;
  ["#/calendar", "#/claude", "#/threads", "#/files", "#/claude"].forEach((hash, i) => (tabs = board.openTab(tabs, hash, { groups: [], threads: [], id: `n${i}` })));
  assert.deepEqual([tabs.at, tabs.list.map((tab: any) => tab.hash)], ["n1", ["#/claude", "#/files"]]);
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

test("a section says its important emails first, then the next meeting", () => {
  const now = new Date("2026-05-04T10:00:00");
  const [one, two] = [{ from: "Sam" }, { from: "Kim" }];
  const event = { title: "Launch call", start: "2026-05-06T13:30:00", end: "2026-05-06T14:00:00", allDay: false };
  assert.deepEqual(board.brief([], [event], now, () => "1:30 PM", [one, two]), ["Two important emails, the newest from Sam.", "Launch call is on Wednesday at 1:30 PM."]);
  assert.deepEqual(board.brief([{ state: "failed", title: "Fix login", project: { key: "p" } }], [], now, String, [one]), ["Fix login stopped before it finished.", "Sam sent you an important email."]);
  assert.deepEqual(board.comingUp([{ ...event, start: "2026-05-14T09:00:00", end: "2026-05-14T10:00:00" }, event], now), [event]);
});

test("Home lists everything new once, by section", () => {
  const now = new Date("2026-05-04T10:00:00");
  const thread = (id: string, key: string, state = "idle", lastActivityAt = "2026-05-04T09:00:00") => ({ id, state, lastActivityAt, project: { key } });
  const app = {
    threads: [thread("1", "p"), thread("2", "p", "needs"), thread("3", "q"), thread("4", "q", "idle", "2026-04-01T09:00:00"), thread("5", "name:homebase assistant")],
    settings: { groups: [{ id: "a", name: "Pop up", projects: ["p"] }, { id: "b", name: "Empty", projects: [] }] },
    mail: [{ id: "m1", section: "a" }, { id: "m1", section: "home" }, { id: "m2", section: "home" }], events: [],
    me: { proceeds: { periods: { month: { apps: [{ id: "1", name: "Popup" }, { id: "2", name: "Other" }] } } } },
  };
  const { parts } = board.updates(app, now);
  const ids = (list: { id: string }[]) => list.map((item) => item.id).join();
  assert.deepEqual(parts.map((part: any) => [part.name, ids(part.threads), ids(part.apps), ids(part.mail)]), [["Pop up", "2,1", "1", "m1"], ["Everything else", "3", "2", "m2"]]);
});

test("the assistant may look without asking, and nothing else", () => {
  for (const name of ["WebSearch", "mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Gmail_4d5e8407__get_thread", "mcp__claude_ai_Google_Calendar__list_events"]) assert.equal(justReads(name), true, name);
  for (const name of ["Bash", "Write", "WebFetch", "mcp__claude_ai_Gmail__send_message", "mcp__claude_ai_Gmail__trash_thread", "mcp__claude_ai_Stripe__get_balance_summary", "mcp__evil_claude_ai_Gmail__get_thread", "mcp__claude_ai_Google_Calendar__delete_event"]) assert.equal(justReads(name), false, name);
});

test("only well-formed emails for a known section are kept", () => {
  const good = { section: "a", thread: "19abc123def", from: "Sam", line: "Sam  approved\nthe plan", at: "2026-05-04T10:00:00Z", to: "me@example.com" };
  const list = cleanMail({ emails: [good, { ...good, section: "b" }, { ...good, thread: "x/../y?z" }, { ...good, at: "soon" }, { ...good, to: "a@b.c&evil=1" }, { ...good, newestIsMine: true }, good, good] }, ["a"]);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { id: "19abc123def", section: "a", from: "Sam", line: "Sam approved the plan", at: "2026-05-04T10:00:00.000Z", url: "https://mail.google.com/mail/?authuser=me%40example.com#all/19abc123def" });
  assert.equal(list[1]!.url, "https://mail.google.com/mail/#all/19abc123def");
  assert.deepEqual(cleanMail(null, ["a"]), []);
});

test("repeating events are expanded", () => {
  const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Gym\r\nDTSTART:20260101T150000Z\r\nDTEND:20260101T160000Z\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  assert.equal(eventsBetween(ics, new Date("2026-12-25T00:00:00Z"), new Date("2026-12-27T00:00:00Z")).length, 2);
});

test("an event keeps its meeting link, guests, notes and files", () => {
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:meet@google.com", "SUMMARY:Review", "DTSTART:20260105T150000Z", "DTEND:20260105T160000Z", "RRULE:FREQ=WEEKLY;INTERVAL=2",
    "X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij",
    "ORGANIZER;CN=Sara:mailto:sara@example.com", "ATTENDEE;CN=Sara;PARTSTAT=ACCEPTED:mailto:sara@example.com", "ATTENDEE;CN=Omar;PARTSTAT=NEEDS-ACTION:mailto:omar@example.com",
    "ATTACH;FILENAME=Plan:https://drive.google.com/file/1", "ATTACH;FILENAME=Bad:javascript:alert(1)",
    "DESCRIPTION:<b>Bring</b> the <a href=\"https://example.com/plan\">plan</a><br>Tea &amp\\; cake\\n-::~:~::~:~:~:~:~::~:~::-\\nJoin: https://meet.google.com/abc-defg-hij\\nPlease do not edit this section.\\n-::~:~::~:~:~:~:~::~:~::-", "END:VEVENT",
    "BEGIN:VEVENT", "UID:meet@google.com", "RECURRENCE-ID:20260119T150000Z", "SUMMARY:Review", "DTSTART:20260119T170000Z", "DTEND:20260119T180000Z", "DESCRIPTION:Later this time", "END:VEVENT",
    "BEGIN:VEVENT", "UID:zoom", "SUMMARY:Call", "DTSTART:20260106T150000Z", "DTEND:20260106T160000Z", "LOCATION:https://us02web.zoom.us/j/123?pwd=x", "END:VEVENT",
    "BEGIN:VEVENT", "UID:none", "SUMMARY:Gym", "DTSTART:20260107T150000Z", "DTEND:20260107T160000Z", "DESCRIPTION:https://example.com", "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n");
  const [review, call, gym, moved] = eventsBetween(ics, new Date("2026-01-01T00:00:00Z"), new Date("2026-01-20T00:00:00Z"));
  assert.deepEqual([review?.meeting, call?.meeting, gym?.meeting], ["https://meet.google.com/abc-defg-hij", "https://us02web.zoom.us/j/123?pwd=x", null]);
  assert.deepEqual(eventDetails(ics, review!.id), {
    notes: "Bring the plan (https://example.com/plan)\nTea & cake\n\nJoin: https://meet.google.com/abc-defg-hij",
    guests: [{ name: "Sara", answer: "yes", host: true }, { name: "Omar", answer: "waiting", host: false }],
    files: [{ name: "Plan", url: "https://drive.google.com/file/1" }], link: null, repeats: "Every 2 weeks",
  });
  assert.equal(eventDetails(ics, moved!.id)?.notes, "Later this time");
  assert.equal(eventDetails(ics, "gone:2026-01-07T15:00:00.000Z"), null);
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

test("proceeds are added up over every app, and a wrong key is explained", async () => {
  const real = globalThis.fetch;
  const stat = (total: number, days: number[]) => [{ key: "newUsers", value: { value: 9 } }, { key: "grossProceeds", value: { value: total }, previous_value: { value: 1 }, trend: days.map((value) => ({ value })) }];
  const base = { computed_at: 1000, params: { from: "2026-12-01T00:00:00" } };
  let status = 200;
  let dropped = false;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!dropped) {
      dropped = true;
      throw new TypeError("fetch failed");
    }
    asked.push(url);
    assert.equal((init.headers as Record<string, string>).authorization, "Bearer sk_test");
    const answer = url.includes("/projects?") ? { data: [{ id: "1", name: "Small", organization_id: 7, applications: [{ id: "11" }] }, { id: "2", name: "Big", organization_id: 7 }] }
      : url.includes("/recent-transactions") ? { data: [{ id: "t", event_type: "trial_convert", price: 9.99, purchased_at: "2026-12-02T10:00:00Z", country_code: "US", product: { label: "$9.99/mo" }, user: { app_user_id: "someone" } }] }
      : url.includes("/project-statistics") ? { ...base, projects: [
          { project_id: 1, name: "Small", applications: [{ id: 11, platform: "IOS" }], statistics: stat(5, [2, 3]) },
          { project_id: 2, name: "Big", applications: [{ id: 21, platform: "IOS" }, { id: 22, platform: "ANDROID" }], statistics: stat(30, [10, 20]) },
        ] }
      : { ...base, statistics: stat(url.includes("/21/") ? 28 : 2, []) };
    return new Response(JSON.stringify(answer), { status });
  }) as typeof fetch;
  try {
    const { periods: { month }, activity } = await fetchProceeds(" sk_test ");
    assert.deepEqual([month.total, month.before, month.days, month.from], [35, 2, [12, 23], "2026-12-01"]);
    assert.deepEqual(month.apps.map((app) => app.name), ["Big", "Small"]);
    assert.deepEqual(month.apps[0]?.platforms, [{ name: "iPhone", total: 28 }, { name: "Android", total: 2 }]);
    assert.deepEqual(activity, [{ id: "t", app: "1", appName: "Small", type: "trial_convert", product: "$9.99/mo", country: "US", price: 9.99, at: "2026-12-02T10:00:00Z" }], "who bought it is left out");
    assert.deepEqual([month.users, month.apps[1]?.users], [18, 9]);
    assert.equal(asked.length, 1 + 3 * 3 + 1, "one organization is asked once for each period");
    status = 401;
    await assert.rejects(fetchProceeds("sk_test"), /did not accept/);
    await assert.rejects(fetchProceeds("pk_test"), /public key/);
  } finally {
    globalThis.fetch = real;
  }
});

test("a card keeps the name you gave it", () => {
  const next = store.cleanSettings({ sections: [{ id: "threads", shown: true, width: 7, name: " Mine " }, { id: "claude", shown: true, width: 4, name: "" }] }, store.settings);
  assert.deepEqual(next.sections.slice(0, 2), [{ id: "threads", shown: true, width: 7, name: "Mine" }, { id: "claude", shown: true, width: 4 }]);
});

test("earnings are growing, steady or dropping by whole weeks", () => {
  const days = (before: number, now: number) => [...Array(16).fill(5), ...Array(7).fill(before), ...Array(7).fill(now), 0];
  assert.deepEqual([[10, 20], [10, 10.5], [20, 10], [0, 0], [0, 4]].map(([a, b]) => board.moodOf(days(a!, b!))), ["up", "steady", "down", "quiet", "up"]);
});

test("a section sees only its own threads, events and earnings", () => {
  const numbers = (total: number) => ({ total, before: 1, users: 2, usersBefore: 1, sales: 1, salesBefore: 1, days: [total, 0] });
  const period = { ...numbers(30), days: [30, 0], apps: [{ id: "1", name: "Pop Up", ...numbers(10) }, { id: "2", name: "Other", ...numbers(20) }] };
  const app = {
    threads: [{ project: { key: "p" } }, { project: { key: "q" } }], projects: [{ key: "p" }, { key: "q" }], pins: [{ url: "u" }], mail: [{ section: "a" }, { section: "b" }],
    events: [{ title: "Popup launch" }, { title: "Gym" }], me: { proceeds: { periods: { month: period }, activity: [{ app: "1" }, { app: "2" }] } },
  };
  const group = { id: "a", name: "popup", projects: ["p"], pins: [], words: "launch, demo" };
  const view = board.narrow(app, group);
  assert.deepEqual([view.threads.length, view.projects.length, view.pins.length, view.events.length, view.mail.length], [1, 1, 0, 1, 1]);
  assert.deepEqual([view.me.proceeds.periods.month.total, view.me.proceeds.periods.month.days, view.me.proceeds.activity.length], [10, [10, 0], 1], "an app with the section's name is found by itself");
  assert.equal(board.narrow(app, { ...group, apps: [] }).me.proceeds.choose, true);
  assert.equal(board.narrow(app, null), app);
});

test("events that overlap sit side by side", () => {
  const at = (from: string, to: string) => ({ title: from, start: `2026-03-04T${from}:00`, end: `2026-03-04T${to}:00`, allDay: false });
  const placed = board.layDay([at("09:00", "10:00"), at("09:30", "11:00"), at("10:00", "10:10"), at("13:00", "14:00")], new Date(2026, 2, 4));
  assert.deepEqual(placed.map((item: any) => [item.start, item.end, item.lane, item.lanes]), [[9, 10, 0, 2], [9.5, 11, 1, 2], [10, 10.5, 0, 2], [13, 14, 0, 1]]);
  const night = board.layDay([{ title: "x", start: "2026-03-03T22:00:00", end: "2026-03-04T02:00:00", allDay: false }], new Date(2026, 2, 4));
  assert.deepEqual([night[0].start, night[0].end], [0, 2]);
});

test("a tab can hold several screens and becomes a normal tab again", () => {
  const start = { section: "", at: "t", list: [{ id: "t", hash: "#/claude", section: "", title: "Chat", url: "u" }], last: {} };
  let tabs = board.addPane(start, "#/home", "n1");
  assert.deepEqual([tabs.at, tabs.list[0].hash, tabs.list[0].panes.map((pane: any) => pane.id)], ["t", "#/side/t", ["t", "n1"]]);
  tabs = board.addPane(board.setPane(tabs, "n1", { hash: "#/files" }), "#/home", "n2");
  assert.equal(tabs.list[0].panes.length, 3);
  tabs = board.closePane(board.closePane(tabs, "n2"), "t");
  assert.deepEqual([tabs.at, tabs.list], ["n1", [{ id: "n1", hash: "#/files", section: "", title: "", url: "" }]]);
  const fromHome = board.addPane({ ...start, at: null }, "#/home", "n3");
  assert.deepEqual([fromHome.list.length, fromHome.list[1].panes[0].hash], [2, "#/home"]);
});

test("the glass counts each answer once, on the day it was given", () => {
  const at = (hour: number) => new Date(2026, 2, 4, hour).toISOString();
  const said = (id: string, output: number, more = {}) => ({ type: "assistant", timestamp: at(9), message: { id, usage: { input_tokens: 0, output_tokens: output } }, ...more });
  const claude: any = { at: 0, days: {} };
  // Claude writes an answer down again as it grows, and a branched thread starts with the old answers.
  for (const row of [said("a", 100), said("a", 1000), said("b", 1000), said("c", 9000, { forkedFrom: { sessionId: "x" } })]) addLine(claude, "claude", row);
  assert.deepEqual(Object.keys(claude.days), ["2026-03-04"]);
  assert.deepEqual(claude.days["2026-03-04"], [0, 0, 0, 2000]);

  const codex: any = { at: 0, days: {} };
  const used = (total: number, hour: number) => ({ type: "event_msg", timestamp: at(hour), payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: 1000, cached_input_tokens: 1000, output_tokens: 1000 } } } });
  for (const row of [{ type: "session_meta", timestamp: at(9), payload: { forked_from_id: "p" } }, used(5, 9), used(2005, 10), used(2005, 11), used(4005, 12)]) addLine(codex, "codex", row);
  assert.deepEqual(codex.days["2026-03-04"], [0, 0, 2000, 2000], "the copied start and the repeated line are left out");
});

test("a thread that is on two computers counts once", () => {
  const day = (written: number) => ({ "2026-03-04": [0, 0, 1000, written] });
  assert.equal(mergeWater({ "claude:one": day(10_000), "nonsense": day(1), "codex:two": { "2026-03-03": 5 }, "codex:three": { "2026-03-03": [1, 2, "3", 4] } }), true);
  assert.equal(mergeWater({ "claude:one": day(8000) }), false);
  assert.equal(mergeWater({ "claude:one": day(20_000) }), true);
  const { week, by, since } = water(new Date(2026, 2, 4, 12).getTime());
  assert.deepEqual([week.length, week[6]!.day, week[6]!.tokens, Math.round(week[6]!.ml), by.claude.tokens, by.codex.tokens, since], [7, "2026-03-04", 21_000, 45, 21_000, 0, "2026-03-04"]);
  const morning = water(new Date(2026, 2, 5, 0, 1).getTime()).week;
  assert.deepEqual([morning[6]!.tokens, morning[6]!.ml, morning[5]!.tokens], [0, 0, 21_000], "it starts at nothing again after midnight");
});

test("a widget that is new waits to be added, and your own Home stays as it is", () => {
  const mine = [{ id: "team", shown: true, width: 8 }, { id: "brief", shown: true, width: 12 }, { id: "crew:abc", shown: true, width: 6 }, { id: "nonsense", shown: true, width: 6 }];
  const { sections } = store.cleanSettings({ sections: mine }, store.settings);
  assert.deepEqual(sections.filter((card) => card.shown), mine.slice(0, 3));
  assert.ok(sections.some((card) => card.id === "week" && !card.shown));
});

test("a Home from before the widgets keeps its water", () => {
  const card = (id: string, width: number, shown = true) => ({ id, width, shown });
  const home = [card("brief", 8), card("usage", 5), card("day", 7), card("team", 8), card("files", 4)];
  const wanted = [card("brief", 8), card("usage", 5), card("day", 7), card("water", 3), card("team", 5), card("files", 4)];
  assert.deepEqual(store.keepWater(home, 2), wanted);
  assert.deepEqual(store.keepWater([...home, card("week", 12, false), card("water", 3, false)], 3), [...wanted, card("week", 12, false)]);
  const hid = [...home, card("water", 3, false)];
  assert.equal(store.keepWater(hid, 2), hid, "you took it away yourself");
  assert.equal(store.keepWater(hid, 4), hid);
  const fresh = [card("brief", 8), card("week", 12), card("water", 3, false)];
  assert.equal(store.keepWater(fresh, 3), fresh, "someone new starts without it");
});

test("Home starts with three widgets for someone new", () => {
  assert.deepEqual(store.settings.sections.filter((card) => card.shown).map((card) => card.id), ["brief", "attention", "week"]);
  assert.deepEqual([store.settings.groups, store.settings.pins, store.settings.calendarUrl, store.settings.stripe, store.settings.superwallKey], [[], [], "", [], ""]);
});

test("only a secure address can be added as an AI site", () => {
  const engines = [{ id: "own-a", name: "Mine", url: "https://chat.example.com/" }, { id: "own-b", name: "B", url: "http://chat.example.com/" }, { id: "claude", name: "Fake", url: "https://example.com/" }, { id: "own-c", name: "C", url: "javascript:alert(1)" }];
  assert.deepEqual(store.cleanSettings({ engines }, store.settings).engines, [engines[0]]);
  assert.deepEqual(engineAt(board.readHash("#/ai/own-a"), engines), { id: "own-a", name: "Mine", home: engines[0]!.url, url: engines[0]!.url });
  assert.equal(engineAt(board.readHash("#/ai/toString")), null);
  assert.equal(engineAt(board.readHash("#/claude/https%3A%2F%2Fclaude.ai%2Fproject%2Fx/2")).url, "https://claude.ai/project/x");
});

test("the plus opens the same AI again as a tab of its own, and goes away when its page was already open", () => {
  const url = encodeURIComponent("https://claude.ai/project/x");
  assert.equal(board.another([{ hash: "#/claude" }], "#/claude"), "#/claude//2");
  assert.equal(board.another([{ hash: `#/claude/${url}` }, { hash: `#/claude/${url}/2` }], `#/claude/${url}`), `#/claude/${url}/3`);
  assert.equal(board.another([{ hash: "#/ai/grok" }], "#/ai/grok"), "#/ai/grok//2");
  assert.equal(board.another([{ hash: "#/terminal/shell" }], "#/terminal/shell"), "#/terminal/shell/2");
  const info = { groups: [{ id: "a", name: "A", projects: [], pins: [] }], threads: [] };
  let tabs = { section: "a", at: null as string | null, list: [] as { id: string; hash: string }[], last: {} };
  for (const [id, hash] of [["1", "#/files"], ["2", "#/open"]]) tabs = board.openTab(tabs, hash, { ...info, id });
  assert.deepEqual(board.openTab(tabs, "#/claude", { ...info, id: "3" }).list.map((tab: { hash: string }) => tab.hash), ["#/files", "#/claude"]);
  assert.deepEqual(board.openTab(tabs, "#/files", { ...info, id: "3" }).list.map((tab: { hash: string }) => tab.hash), ["#/files"]);
});

test("subagents belong to the project in their address, and a page to one project only", () => {
  const groups = [{ id: "a", name: "A", projects: [], pins: ["u"] }, { id: "b", name: "B", projects: [], pins: [] }];
  assert.equal(board.sectionOf("#/subagents/b", groups, []), "b");
  const moved = board.withPage({ groups, pins: [{ name: "A", url: "u" }] }, "b", "claude", "u");
  assert.deepEqual(moved.groups.map((group: { pins: string[] }) => group.pins), [[], ["u"]]);
  assert.equal(moved.pins.length, 1);
  assert.equal(board.withPage({ groups, pins: [] }, "b", "codex", "v").groups[1].codex, "v");
});

test("Stripe is added up without money it only moved, and joins Superwall day by day", async () => {
  const now = new Date(2026, 5, 20, 12).getTime();
  const line = (id: string, days: number, net: number, reporting_category: string) => ({ id, created: (now - days * 86_400_000) / 1000, net, amount: net, currency: "usd", reporting_category });
  const lines = [line("1", 0, 1000, "charge"), line("2", 2, 500, "charge"), line("3", 2, -200, "refund"), line("4", 1, -1300, "payout"), line("5", 9, 400, "charge")];
  const mine = addUp(lines as never, { id: "stripe:a", name: "A" }, now);
  assert.deepEqual([mine.periods.week.total, mine.periods.week.before, mine.periods.week.sales, mine.periods.day.total], [13, 4, 2, 10]);
  assert.equal(mine.periods.week.days.at(-1), 10);
  const both = together([mine, addUp([line("6", 0, 300, "charge")] as never, { id: "stripe:b", name: "B" }, now)])!;
  assert.equal(both.periods.month.total, 20);
  assert.deepEqual(both.periods.month.apps.map((app) => app.name), ["A", "B"]);
  assert.throws(() => addUp([{ ...line("7", 0, 1, "charge"), currency: "eur" }] as never, { id: "x", name: "X" }, now), /EUR/);
  await assert.rejects(async () => checkStripeKey("sk_live_everything"));
});

test("the folder picker finds a folder by its words, and takes a full path", () => {
  const places = ["shop", "blog", "notes", "site", "app", "tools", "old shop"].map((name) => ({ name, host: "a", root: `/Users/someone/code/${name}` }));
  const names = (text: string) => board.findFolders(places, text).found.map((place: { name: string }) => place.name);
  assert.equal(board.findFolders(places, "").found.length, 6);
  assert.equal(board.findFolders(places, "").more, 1);
  assert.deepEqual(names("shop old"), ["old shop"]);
  assert.deepEqual(names("someone"), [], "the home folder itself is not something to find");
  assert.equal(board.findFolders(places, " '/Users/someone/new thing/' ").path, "/Users/someone/new thing");
  assert.equal(board.findFolders(places, "C:\\code\\").path, "C:\\code");
  assert.equal(board.findFolders(places, "/Users/someone/code/shop").path, "", "a folder in the list is not shown twice");
  assert.equal(board.shortPath("/Users/someone/code"), "~/code");
});

test("the model button names the model you really get", () => {
  const list = [{ id: "opus", name: "Opus 9", full: "claude-opus-9" }, { id: "sonnet", name: "Sonnet 9", full: "claude-sonnet-9" }];
  const usual = (wanted: string) => withUsual(list, wanted).find((model) => model.usual)?.name;
  assert.equal(usual("sonnet"), "Sonnet 9");
  assert.equal(usual("claude-opus-9[1m]"), "Opus 9");
  assert.equal(usual("my-own-model"), "my-own-model");
  assert.equal(usual(""), undefined);
  const models = withUsual(list, "opus");
  assert.equal(board.modelChoices(models, null).own.name, "Opus 9");
  assert.equal(board.modelChoices(models, { model: "claude-sonnet-9" }).own.name, "Sonnet 9", "a thread goes on with its own model");
  assert.equal(board.modelChoices(models, { model: "claude-old-1" }).own.name, "claude-old-1");
  assert.equal(board.modelChoices(list, null).own.name, "Usual model", "an older Homebase does not say");
});

test("the effort shown is one the model can do", () => {
  const model = { effort: "medium", efforts: ["low", "medium", "xhigh"] };
  assert.equal(board.effortOf(model, "", null), "medium");
  assert.equal(board.effortOf(model, "xhigh", { effort: "low" }), "xhigh");
  assert.equal(board.effortOf(model, "", { effort: "low" }), "low", "a thread goes on as it did");
  assert.equal(board.effortOf(model, "ultra", null), "medium");
  assert.equal(board.effortOf({}, "low", null), "", "some models have no effort");
  assert.equal(board.effortName("xhigh"), "Extra high");
});

test("the Threads page keeps its list while something is open", () => {
  const thread = (id: string, more = {}) => ({ id, host: "a", provider: "claude", state: "idle", pinned: false, ...more });
  assert.deepEqual(board.readDesk(board.readHash(board.deskHash("at/a/1/codex"))), { kind: "thread", host: "a", id: "1", provider: "codex", seat: "at/a/1/codex" });
  assert.equal(board.readDesk(board.readHash("#/thread/a/1/claude")).seat, "at/a/1/claude");
  assert.deepEqual(board.readDesk(board.readHash("#/terminal")), { kind: "new", seat: "" });
  assert.equal(board.isDesk(board.readHash("#/new/app")), false);
  assert.equal(board.sectionOf("#/threads/at/a/1/claude", [{ id: "g", projects: ["p"], pins: [] }], [{ id: "1", project: { key: "p" } }]), "");
  const terminals = [{ id: "t" }];
  const list = board.listDesk([thread("1"), thread("2", { state: "working" }), thread("3", { state: "needs" }), thread("4", { pinned: true }), thread("5")], terminals, "at/a/5/claude", 1);
  assert.deepEqual(list, { now: ["at/a/3/claude", "at/a/2/claude", "terminal/t"], pinned: ["at/a/4/claude"], recent: ["at/a/5/claude", "at/a/1/claude"] });
  assert.equal(board.besideOf({ x: "terminal/t" }, "x", terminals), "terminal/t");
  assert.equal(board.besideOf({ x: "terminal/gone" }, "x", terminals), "");
  const projects = [{ key: "out", places: [{ host: "a", root: "/w/shop" }] }, { key: "in", places: [{ host: "a", root: "/w/shop/api" }] }];
  assert.equal(board.folderOf(projects, "/w/shop/api/src", "a").key, "in");
  assert.equal(board.folderOf(projects, "/w/shopping", "a"), null);
});

const todos = await import("../server/todos.ts");
test("to-dos: yours and Claude's share one list, and a removed one never comes back", () => {
  const mine = todos.addTodo("shop", "  Call the   printer ", 1000);
  assert.equal(mine.text, "Call the printer");
  assert.throws(() => todos.addTodo("shop", " "));
  const found = { provider: "codex", id: "11111111-1111-4111-8111-111111111111", file: "", mtimeMs: 0, size: 9 } as const;
  const chats = [{ found, title: "Launch", text: "", at: 9 }];
  const open = todos.todos().filter((item) => item.group === "shop");
  const answer = { add: [{ text: "call the printer!", chat: 1 }, { text: "Send the invoice", chat: 1 }, { text: "No such chat", chat: 7 }, { text: 5, chat: 1 }], done: [1, 99] };
  assert.equal(todos.takeAnswer(answer, "shop", open, chats, 2000), true);
  const [first, second, ...rest] = todos.todos();
  assert.deepEqual([first!.done, first!.ended, second!.text, second!.by, second!.from?.title, rest.length], [true, "claude", "Send the invoice", "codex", "Launch", 0]);
  todos.changeTodo(second!.id, { gone: true }, 3000);
  assert.equal(todos.takeAnswer({ add: [{ text: "Send the invoice.", chat: 1 }], done: [] }, "shop", [], chats, 4000), false);
  todos.changeTodo(first!.id, { done: false }, 3000);
  assert.deepEqual(todos.todos().map((item) => [item.done, item.ended]), [[false, undefined]]);
});

test("to-dos from another computer: the newest change wins, and broken ones are left out", () => {
  const now = Date.now();
  const item = { id: "one", group: "blog", text: "Write", done: false, by: "you", at: now, changed: now };
  assert.equal(todos.mergeTodos({ items: [item, { ...item, id: "../x" }, { ...item, id: "two", text: "" }, null], read: { "claude:abc": 50, "bad key": 3 } }), true);
  assert.equal(todos.mergeTodos({ items: [{ ...item, text: "Older", changed: now - 1 }, item] }), false, "nothing new, so computers do not keep telling each other");
  assert.equal(todos.mergeTodos({ items: [{ ...item, gone: true, changed: now + 1 }] }), true);
  assert.deepEqual(todos.todos().filter((one) => one.group === "blog"), []);
  assert.deepEqual([todos.todoBook().read["claude:abc"], todos.todoBook().read["bad key"]], [50, undefined]);
  assert.equal(todos.mergeTodos(undefined), false);
});

test("only the new words of a chat are read for to-dos, and by one computer", async () => {
  const file = path.join(home, "chat.jsonl");
  const line = (type: string, content: unknown, more = {}) => `${JSON.stringify({ type, uuid: Math.random().toString(), message: { content }, ...more })}\n`;
  const first = line("user", "Plan the launch") + line("assistant", [{ type: "text", text: "You still have to sign the form" }, { type: "tool_use", id: "t", name: "Bash", input: { command: "secret" } }]) + line("user", "A helper's words", { isSidechain: true });
  writeFileSync(file, first);
  const found = { provider: "claude" as const, id: "22222222-2222-4222-8222-222222222222", file, mtimeMs: Date.now(), size: Buffer.byteLength(first) };
  const old = { ...found, id: "33333333-3333-4333-8333-333333333333", mtimeMs: 0 };
  assert.deepEqual(todos.unread([found, old]).map((item) => item.id), [found.id]);
  const read = await todos.newWords(found);
  assert.equal(read.text, "Me: Plan the launch\n\nClaude: You still have to sign the form");
  todos.markRead([{ found, at: read.at }]);
  assert.deepEqual(todos.unread([found, old]), []);
  const next = first + line("user", "Thanks");
  writeFileSync(file, next);
  assert.equal((await todos.newWords({ ...found, size: Buffer.byteLength(next) })).text, "Me: Thanks");
  const other = { id: "a", ready: true, threads: ["x"] };
  assert.deepEqual([todos.readsIt("b", "x", [other]), todos.readsIt("b", "y", [other]), todos.readsIt("b", "x", [{ ...other, ready: false }]), todos.readsIt("a", "x", [{ ...other, id: "b" }])], [false, true, true, true]);
});

test("a project you arranged yourself gets its to-dos once", () => {
  const cards = [{ id: "brief", shown: true, width: 8 }, { id: "crew:abc", shown: true, width: 8 }, { id: "files", shown: false, width: 4 }];
  const next = store.withTodos(cards);
  assert.deepEqual(next.map((card) => card.id), ["brief", "crew:abc", "todos", "files"]);
  const hid = next.map((card) => (card.id === "todos" ? { ...card, shown: false } : card));
  assert.equal(store.withTodos(hid), hid);
  const group = { id: "abc", name: "Shop", projects: [], pins: [], todos: false as const, cards: hid };
  const saved = store.cleanSettings({ groups: [group] }, store.settings).groups[0]!;
  assert.deepEqual([saved.todos, saved.cards!.find((card) => card.id === "todos")!.shown], [false, false]);
});

test("the simulator picks an iPhone that is free and that you can type on", async () => {
  const { readPhones, usualPhone, buildErrors } = await import("../server/simulator.ts");
  const one = (udid: string, name: string, state = "Shutdown") => ({ udid, name, state, isAvailable: true });
  const phones = readPhones(JSON.stringify({ devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-4": [one("a", "iPhone 17 Pro", "Booted")],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [one("t", "iPad Air"), one("b", "iPhone 17"), one("c", "iPhone 17 Pro")],
    "com.apple.CoreSimulator.SimRuntime.iOS-27-0": [one("d", "iPhone 18 Pro")],
    "com.apple.CoreSimulator.SimRuntime.watchOS-27-0": [one("w", "Apple Watch")],
  } }));
  assert.deepEqual(phones.map((phone) => phone.id), ["d", "b", "c", "t", "a"]);
  assert.equal(usualPhone(phones)?.id, "c");
  assert.equal(usualPhone(phones, "d")?.id, "d");
  assert.equal(usualPhone([]), undefined);
  assert.deepEqual(buildErrors("note: hi\n/Users/x/app/Home.swift:12:5: error: cannot find 'foo' in scope\n/Users/x/app/Home.swift:12:5: error: cannot find 'foo' in scope\n"), ["Home.swift:12:5: error: cannot find 'foo' in scope"]);
});

test("the simulator's page gets through without the sign-in, and with the right address", async () => {
  const { createServer, request: ask } = await import("node:http");
  const { passPage, passSocket } = await import("../server/simulator.ts");
  const seen: Record<string, unknown>[] = [];
  const sim = createServer((request, response) => {
    seen.push(request.headers);
    response.writeHead(200, { "content-type": "text/html", "set-cookie": "x=1", "x-frame-options": "DENY" }).end(`<p>${request.headers.host}</p>`);
  });
  sim.on("upgrade", (request, socket) => { seen.push(request.headers); socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"); socket.pipe(socket); });
  const listen = (server: ReturnType<typeof createServer>) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
  const to = { host: "127.0.0.1", port: await listen(sim) };
  const door = createServer((request, response) => passPage(request, response, to, "http://127.0.0.1:1"));
  door.on("upgrade", (request, socket, head) => passSocket(request, socket, head, to));
  const port = await listen(door);
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie: "homebase=secret", authorization: "Bearer secret" } });
    assert.equal(await answer.text(), `<p>127.0.0.1:${port}</p>`);
    assert.equal(answer.headers.get("set-cookie"), null);
    assert.equal(answer.headers.get("x-frame-options"), null);
    assert.match(answer.headers.get("content-security-policy")!, /frame-ancestors http:\/\/127\.0\.0\.1:1/);
    const echo = await new Promise<string>((resolve, reject) => {
      const call = ask({ host: "127.0.0.1", port, headers: { connection: "Upgrade", upgrade: "websocket", cookie: "homebase=secret", origin: `http://127.0.0.1:${port}` } });
      call.on("upgrade", (_answer, socket) => { socket.once("data", (data: Buffer) => { socket.destroy(); resolve(String(data)); }); socket.write("tap"); }).on("error", reject).end();
    });
    assert.equal(echo, "tap");
    for (const headers of seen) { assert.equal(headers.cookie, undefined); assert.equal(headers.authorization, undefined); assert.equal(headers.host, `127.0.0.1:${to.port}`); }
    assert.equal(seen[1]!.origin, `http://127.0.0.1:${to.port}`);
  } finally { sim.closeAllConnections(); door.closeAllConnections(); sim.close(); door.close(); }
});

test("an app that is on the Mac more than once shows once, as the main one", async () => {
  const { appsFor } = board;
  const apps = [["a", "Soup", "git:soup"], ["b", "Garden", "git:garden"], ["c", "Soup", "git:soup"], ["d", "Soup", "git:other"]].map(([id, name, key]) => ({ id, name, key }));
  const ids = (list: { id: string }[]) => list.map((app) => app.id).join("");
  assert.equal(ids(appsFor(apps, undefined)), "abd");
  assert.equal(ids(appsFor(apps, ["git:garden"])), "bad");
});

test("a folder inside a second copy of a project belongs to that project", async () => {
  const { projectOf } = await import("../server/projects.ts");
  const { mkdirSync, mkdtempSync, writeFileSync } = await import("node:fs");
  const home = mkdtempSync(path.join(tmpdir(), "copies-"));
  mkdirSync(path.join(home, "soup", ".git", "worktrees", "soup-two"), { recursive: true });
  mkdirSync(path.join(home, "soup", "ios"));
  mkdirSync(path.join(home, "soup-two", "ios"), { recursive: true });
  writeFileSync(path.join(home, "soup", ".git", "config"), '[remote "origin"]\n\turl = https://github.com/example/soup.git\n');
  writeFileSync(path.join(home, "soup-two", ".git"), `gitdir: ${path.join(home, "soup", ".git", "worktrees", "soup-two")}\n`);
  const main = (await projectOf(path.join(home, "soup", "ios"))).project;
  assert.equal(main.key, "git:github.com/example/soup");
  assert.deepEqual((await projectOf(path.join(home, "soup-two", "ios"))).project, main);
});
