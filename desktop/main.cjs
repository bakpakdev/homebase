// The desktop window. It starts the server, shows Homebase, and draws the real Claude and Codex pages.
const { app, BrowserWindow, WebContentsView, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.HOMEBASE_PORT) || 4777;
const HOME = `http://127.0.0.1:${PORT}`;
const FILES = process.env.HOMEBASE_FILES || path.join(os.homedir(), "Downloads", "Homebase");
const ICON = path.join(ROOT, "web", "icon.png");
/** The AI sites a tab can open, from web/engines.js. The ones you added yourself come with the page that shows them. */
let ENGINES = {};
/** Sites a sign-in may pass through. Any other link opens in the normal browser. */
const SIGN_IN = ["claude.ai", "claude.com", "anthropic.com", "chatgpt.com", "openai.com", "accounts.google.com", "appleid.apple.com", "login.microsoftonline.com", "login.live.com"];

let window = null;
let tray = null;
let server = null;
let quitting = false;
let covered = false;
let panes = [];
/** One real page per tab, by "tab:claude", "tab:codex" and so on. */
const views = new Map();

const hostOf = (url) => { try { const u = new URL(url); return u.protocol === "https:" ? u.hostname : ""; } catch { return ""; } };
const within = (url, hosts) => hosts.some((host) => hostOf(url) === host || hostOf(url).endsWith(`.${host}`));
/** Where a page may go: its own site, and the sites you sign in with. */
const sitesOf = (id, home) => [hostOf(ENGINES[id]?.url ?? home).replace(/^www\./, ""), ...(ENGINES[id]?.also ?? []), ...SIGN_IN].filter(Boolean);
const homeOf = (pane) => ENGINES[pane.id]?.url ?? (hostOf(pane.home) ? pane.home : null);
const openOutside = (url) => /^(https?|mailto):/i.test(url) && void shell.openExternal(url);

function startServer() {
  server = spawn(process.execPath, [path.join(ROOT, "server", "main.ts")], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "inherit", "pipe", "ipc"],
    windowsHide: true,
  });
  let errors = "";
  server.stderr.on("data", (chunk) => { process.stderr.write(chunk); errors = (errors + chunk).slice(-1500); });
  const mine = server;
  return new Promise((resolve) => {
    mine.on("message", (message) => message === "ready" && resolve());
    mine.on("exit", (code) => {
      if (quitting || mine !== server) return;
      if (code === 3) dialog.showErrorBox("Homebase is already running", "Close the other copy and open it again.");
      else dialog.showErrorBox("Homebase stopped", errors || `Code ${code}`);
      quitting = true;
      app.quit();
    });
  });
}

/** A name in the shelf folder that is not taken, even by a download that is still running. */
const taken = new Set();
function freeName(name) {
  const clean = path.basename(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "") || "file";
  const { name: stem, ext } = path.parse(clean);
  for (let n = 1; ; n++) {
    const file = path.join(FILES, n === 1 ? clean : `${stem} (${n})${ext}`);
    if (!taken.has(file) && !fs.existsSync(file)) { taken.add(file); return file; }
  }
}

/** The sites each open page may use. */
const allowed = new WeakMap();
function webSession() {
  const web = session.fromPartition("persist:web");
  // Downloads from either AI go straight to the shelf.
  web.on("will-download", (_event, item) => {
    const file = freeName(item.getFilename());
    item.setSavePath(file);
    item.once("done", () => taken.delete(file));
  });
  web.setPermissionRequestHandler((contents, permission, answer) => {
    if (!within(contents.getURL(), allowed.get(contents) ?? SIGN_IN)) return answer(false);
    if (["clipboard-sanitized-write", "fullscreen", "notifications"].includes(permission)) return answer(true);
    if (permission !== "media") return answer(false);
    dialog.showMessageBox(window, { message: `Let ${hostOf(contents.getURL())} use your microphone or camera?`, buttons: ["Not now", "Allow"], defaultId: 0, cancelId: 0 })
      .then(({ response }) => answer(response === 1));
  });
  return web;
}

/** Tab shortcuts work wherever the keyboard is, also inside the pages of other sites. */
function shortcuts(contents) {
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.alt) return;
    const main = process.platform === "darwin" ? input.meta : input.control;
    const letter = input.key.toLowerCase();
    let key = null;
    if (input.control && input.key === "Tab") key = input.shift ? "back" : "next";
    else if (main && !input.shift && letter === "t") key = "new";
    else if (main && !input.shift && letter === "w") key = "close";
    else if (main && !input.shift && /^[1-9]$/.test(letter)) key = letter;
    if (!key) return;
    event.preventDefault();
    window?.webContents.focus();
    window?.webContents.send("key", key);
  });
}

function viewFor({ tab, id, url, home: wanted }) {
  const key = `${tab}:${id}`;
  if (views.has(key)) return views.get(key);
  const view = new WebContentsView({ webPreferences: { session: webSession.value ??= webSession(), sandbox: true, contextIsolation: true } });
  const { webContents } = view;
  const home = homeOf({ id, home: wanted });
  const sites = sitesOf(id, home);
  allowed.set(webContents, sites);
  const fits = (url) => within(url, sites);
  const guard = (event, url) => { if (!fits(url)) { event.preventDefault(); openOutside(url); } };
  const popups = (contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (url === "about:blank" || fits(url))
        return { action: "allow", overrideBrowserWindowOptions: { parent: window, width: 560, height: 720, autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true } } };
      openOutside(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", guard);
    contents.on("did-create-window", (child) => popups(child.webContents));
  };
  popups(webContents);
  shortcuts(webContents);
  // The tab shows the page's name, and opens the same page again after a restart. Sign-in addresses are left out.
  const tell = () => {
    const at = webContents.getURL();
    const plain = hostOf(at) === hostOf(home) && !/login|logout|auth|magic|verify/i.test(at) ? at.split(/[?#]/)[0] : null;
    window?.webContents.send("page", { id: tab, title: plain && webContents.getTitle().replace(/ [-|\\] (Claude|ChatGPT|Codex|Google Gemini|Gemini|Grok|Perplexity)$/, "").slice(0, 80), url: plain });
  };
  for (const name of ["page-title-updated", "did-navigate", "did-navigate-in-page"]) webContents.on(name, () => setImmediate(() => !webContents.isDestroyed() && tell()));
  webContents.on("context-menu", (_event, info) => {
    const items = [];
    if (info.linkURL) items.push({ label: "Open link in browser", click: () => openOutside(info.linkURL) });
    if (info.mediaType === "image") items.push({ label: "Save image to Files", click: () => webContents.downloadURL(info.srcURL) });
    if (info.isEditable) items.push({ role: "cut" }, { role: "copy" }, { role: "paste" });
    else if (info.selectionText) items.push({ role: "copy" });
    items.push({ label: "Reload", click: () => webContents.reload() });
    Menu.buildFromTemplate(items).popup({ window });
  });
  void webContents.loadURL(url && fits(url) ? url : home).catch(() => {});
  window.contentView.addChildView(view);
  views.set(key, view);
  return view;
}

function layout() {
  if (!window) return;
  const zoom = window.webContents.getZoomFactor();
  for (const [key, view] of views) {
    const pane = panes.find((item) => `${item.tab}:${item.id}` === key);
    view.setVisible(!!pane && !covered);
    if (pane) view.setBounds(Object.fromEntries(["x", "y", "width", "height"].map((side) => [side, Math.round(pane[side] * zoom)])));
  }
}

function openWindow() {
  if (window) { window.show(); return window.focus(); }
  window = new BrowserWindow({
    width: 1440, height: 920, minWidth: 420, minHeight: 560, icon: ICON, title: "Homebase",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#121413" : "#f3f4f2", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    // claude.ai links land in the Claude page here, everything else in the normal browser.
    if (hostOf(url) === "claude.ai") window.webContents.executeJavaScript(`location.hash = ${JSON.stringify(`/claude/${encodeURIComponent(url)}`)}`);
    else openOutside(url);
    return { action: "deny" };
  });
  shortcuts(window.webContents);
  window.webContents.on("will-navigate", (event, url) => { if (!url.startsWith(`${HOME}/`)) event.preventDefault(); });
  window.webContents.on("did-start-navigation", (details) => { if (details.isMainFrame && !details.isSameDocument) { panes = []; covered = false; layout(); } });
  // Closing keeps Homebase running in the corner, so your phone and other computer still reach it.
  window.on("close", (event) => { if (!quitting) { event.preventDefault(); window.hide(); } });
  window.on("closed", () => { window = null; });
  void window.loadURL(HOME);
}

/** Every message must come from Homebase's own page. */
const own = (event) => event.senderFrame?.url.startsWith(`${HOME}/`) && event.sender === window?.webContents;
const on = (name, job) => ipcMain.on(name, (event, ...args) => { if (own(event)) job(...args); });
const answer = (name, job) => ipcMain.handle(name, (event, ...args) => (own(event) ? job(...args) : null));

on("show", (next) => {
  panes = next.filter(homeOf);
  for (const pane of panes) viewFor(pane);
  layout();
});
on("keep", (tabs) => {
  for (const [key, view] of views) {
    if (tabs.includes(key.split(":")[0])) continue;
    views.delete(key);
    window.contentView.removeChildView(view);
    view.webContents.close();
  }
});
on("cover", (value) => { covered = value === true; layout(); });
on("back", (tab, id) => { const history = views.get(`${tab}:${id}`)?.webContents.navigationHistory; if (history?.canGoBack()) history.goBack(); });
on("go", (tab, id, url) => { const contents = views.get(`${tab}:${id}`)?.webContents; if (contents && within(url, allowed.get(contents))) void contents.loadURL(url).catch(() => {}); });
on("theme", (theme) => { if (["system", "light", "dark"].includes(theme)) nativeTheme.themeSource = theme; });
on("drag", (name) => {
  const file = path.join(FILES, path.basename(String(name)));
  if (fs.existsSync(file)) window.webContents.startDrag({ file, icon: nativeImage.createFromPath(ICON).resize({ width: 48 }) });
});
on("open-folder", () => void shell.openPath(ROOT));
on("restart", () => { app.relaunch(); quit(); });
/** Finds the message box, which on both sites is the widest thing on the page you can type in. */
const BOX = `(() => {
  const all = [...document.querySelectorAll('[contenteditable="true"], textarea')].filter((item) => {
    const { width, height } = item.getBoundingClientRect();
    return width > 160 && height > 10 && !item.disabled && !item.readOnly && !item.closest('[aria-hidden="true"], [inert]') && getComputedStyle(item).visibility === "visible";
  });
  const box = all.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  if (!box) return null;
  box.focus();
  return (box.value ?? box.innerText).trim();
})()`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plainUrl = (url) => url.split(/[?#]/)[0].replace(/\/+$/, "");
/** Writes your own words in the message box of the page you sent them to, and presses Enter when you asked for that. */
answer("write", async (tab, id, url, text, send) => {
  if (!ENGINES[id] || !within(url, sitesOf(id)) || typeof text !== "string" || !text) return "none";
  const find = () => views.get(`${tab}:${id}`)?.webContents;
  for (let tries = 0; !find() && tries < 30; tries++) await pause(100);
  const contents = find();
  if (!contents) return "none";
  const read = () => contents.executeJavaScriptInIsolatedWorld(77, [{ code: BOX }]).catch(() => null);
  // Back on the project's first page, it starts something new instead of answering in an open thread.
  if (contents.getURL() && plainUrl(contents.getURL()) !== plainUrl(url)) void contents.loadURL(url).catch(() => {});
  let there = null;
  for (let tries = 0; there === null && tries < 50; tries++) {
    await pause(400);
    if (contents.isDestroyed()) return "none";
    if (!contents.isLoadingMainFrame()) there = await read();
  }
  if (there === null) return "none";
  // The page may still be waking up, and would lose words that come too early.
  await pause(600);
  if ((await read()) !== "") return "busy";
  contents.focus();
  await contents.insertText(text);
  await pause(400);
  if (!(await read())) return "none";
  if (send !== true) return "placed";
  for (const type of ["keyDown", "char", "keyUp"]) contents.sendInputEvent({ type, keyCode: "Enter" });
  await pause(1500);
  return contents.isDestroyed() || (await read()) ? "placed" : "sent";
});
answer("folder", async () => (await dialog.showOpenDialog(window, { properties: ["openDirectory", "createDirectory"] })).filePaths[0] ?? null);
const login = () => ({ path: process.execPath, args: [ROOT, "--hidden"] });
answer("login", () => app.getLoginItemSettings(login()).openAtLogin);
answer("set-login", (value) => { app.setLoginItemSettings({ ...login(), openAtLogin: value === true }); return app.getLoginItemSettings(login()).openAtLogin; });

function quit() { quitting = true; app.quit(); }

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId("homebase");
  app.on("second-instance", openWindow);
  app.on("activate", openWindow);
  app.on("before-quit", () => { quitting = true; if (server?.connected) server.disconnect(); });
  app.on("window-all-closed", () => {});
  app.whenReady().then(async () => {
    fs.mkdirSync(FILES, { recursive: true });
    ({ ENGINES } = await import(pathToFileURL(path.join(ROOT, "web", "engines.js")).href));
    if (process.platform === "darwin") app.dock.setIcon(ICON);
    await startServer();
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 18 }));
    tray.setToolTip("Homebase");
    tray.setContextMenu(Menu.buildFromTemplate([{ label: "Open", click: openWindow }, { label: "Quit", click: quit }]));
    tray.on("click", openWindow);
    if (!process.argv.includes("--hidden")) openWindow();
  });
}
