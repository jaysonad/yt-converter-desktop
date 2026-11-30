// The only bridge between the page and the app. The page gets these 4 functions and nothing else.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  convert: (url, format) => ipcRenderer.invoke("convert", { url, format }),
  cancel: () => ipcRenderer.invoke("cancel"),
  showFile: (file) => ipcRenderer.invoke("show-file", file),
  onProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("progress", listener);
    return () => ipcRenderer.removeListener("progress", listener);
  },
});
