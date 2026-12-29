// What the page may ask the desktop window for. Only Homebase's own page gets this, never Claude's or Codex's.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("homebase", {
  show: (panes) => ipcRenderer.send("show", panes),
  cover: (on) => ipcRenderer.send("cover", on),
  /** Tabs that are still open. The pages of any other tab are closed. */
  keep: (tabs) => ipcRenderer.send("keep", tabs),
  back: (tab, id) => ipcRenderer.send("back", tab, id),
  /** Puts words in the message box of a Claude or Codex page. Answers "sent", "placed", "busy" or "none". */
  write: (tab, id, url, text, send) => ipcRenderer.invoke("write", tab, id, url, text, send),
  go: (tab, id, url) => ipcRenderer.send("go", tab, id, url),
  onKey: (job) => { ipcRenderer.removeAllListeners("key"); ipcRenderer.on("key", (_event, key) => job(key)); },
  onPage: (job) => { ipcRenderer.removeAllListeners("page"); ipcRenderer.on("page", (_event, page) => job(page)); },
  theme: (theme) => ipcRenderer.send("theme", theme),
  dragFile: (name) => ipcRenderer.send("drag", name),
  pathOf: (file) => webUtils.getPathForFile(file),
  pickFolder: () => ipcRenderer.invoke("folder"),
  openFolder: () => ipcRenderer.send("open-folder"),
  restart: () => ipcRenderer.send("restart"),
  startsAtLogin: () => ipcRenderer.invoke("login"),
  setStartsAtLogin: (on) => ipcRenderer.invoke("set-login", on),
});
