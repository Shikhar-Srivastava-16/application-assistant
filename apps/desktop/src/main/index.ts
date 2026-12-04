import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, ipcMain, shell } from "electron";
import { createServer } from "@aa/server";

process.env.AA_ROOT_DIR = app.isPackaged
  ? path.join(process.resourcesPath, "app.asar")
  : path.resolve(app.getAppPath(), "..", "..");
if (app.isPackaged) {
  process.env.WORKSPACE_DIR = path.join(app.getPath("userData"), "workspace");
  const envFile = path.join(app.getPath("userData"), ".env");
  if (!existsSync(envFile)) {
    copyFileSync(path.join(process.env.AA_ROOT_DIR!, ".env.example"), envFile);
  }
  process.env.APP_ENV_FILE = envFile;
}

let apiUrl = "";
let token = "";

async function startApi(): Promise<void> {
  token = randomBytes(24).toString("hex");
  process.env.AA_AUTH_TOKEN = token;
  const server = await createServer();
  await server.listen({ port: 0, host: "127.0.0.1" });
  const address = server.server.address();
  const port = typeof address === "object" && address ? address.port : 8787;
  apiUrl = `http://127.0.0.1:${port}`;
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    webPreferences: {
      preload: fileURLToPath(new URL("../preload/index.js", import.meta.url)),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    await window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await window.loadFile(new URL("../renderer/index.html", import.meta.url).pathname);
  }
}

ipcMain.handle("aa:config", () => ({ apiUrl, token }));
ipcMain.handle("aa:open-external", (_event, url: string) => {
  if (/^https?:\/\//.test(url)) return shell.openExternal(url);
  return false;
});

app.whenReady().then(async () => {
  await startApi();
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
