// What the page may ask the desktop window for. Only Homebase's own page gets this, never Claude's or Codex's.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("homebase", {
  show: (panes) => ipcRenderer.send("show", panes),
  cover: (on) => ipcRenderer.send("cover", on),
  back: (id) => ipcRenderer.send("back", id),
  go: (id, url) => ipcRenderer.send("go", id, url),
  theme: (theme) => ipcRenderer.send("theme", theme),
  dragFile: (name) => ipcRenderer.send("drag", name),
  pathOf: (file) => webUtils.getPathForFile(file),
  pickFolder: () => ipcRenderer.invoke("folder"),
  openFolder: () => ipcRenderer.send("open-folder"),
  restart: () => ipcRenderer.send("restart"),
  startsAtLogin: () => ipcRenderer.invoke("login"),
  setStartsAtLogin: (on) => ipcRenderer.invoke("set-login", on),
});
