import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("aa", {
  config: () => ipcRenderer.invoke("aa:config"),
  openExternal: (url: string) => ipcRenderer.invoke("aa:open-external", url),
});
