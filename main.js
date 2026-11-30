// Electron main process: owns the window, the bundled tools, and runs conversions.
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { convert, UserError } = require("./converter");

const exe = (name) => (process.platform === "win32" ? `${name}.exe` : name);

// Bundled tools: inside the installed app (resources/bin), or resources/bin/<platform>-<arch> in dev.
const bundledBin = app.isPackaged
  ? path.join(process.resourcesPath, "bin")
  : path.join(__dirname, "resources", "bin", `${process.platform}-${process.arch}`);

// yt-dlp needs updates whenever YouTube changes things. The installed app folder may be read-only
// (and on Mac, changing it breaks the app's signature), so we keep a writable copy in the user's
// app-data folder and update that one.
const userBin = path.join(app.getPath("userData"), "bin");
const ytdlpPath = path.join(userBin, exe("yt-dlp"));

function ensureYtDlp() {
  if (fs.existsSync(ytdlpPath)) return;
  fs.mkdirSync(userBin, { recursive: true });
  fs.copyFileSync(path.join(bundledBin, exe("yt-dlp")), ytdlpPath);
  if (process.platform !== "win32") fs.chmodSync(ytdlpPath, 0o755);
}

// Check for a newer yt-dlp in the background at startup. Conversions wait for it (briefly).
let updating = Promise.resolve();
function updateYtDlp() {
  updating = new Promise((resolve) => {
    execFile(ytdlpPath, ["-U"], { windowsHide: true, timeout: 60_000 }, (err, stdout) => {
      if (err) console.warn("yt-dlp update check failed:", err.message);
      else console.log(stdout.trim());
      resolve();
    });
  });
}

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 640,
    height: 560,
    minWidth: 420,
    minHeight: 460,
    title: "YT Converter",
    autoHideMenuBar: true,
    backgroundColor: "#0a0a0a",
    // Installed builds use the icon baked into the .exe/.app; this covers `npm start`.
    ...(app.isPackaged ? {} : { icon: path.join(__dirname, "build", "icon-win.png") }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,   // page JS can't touch Node/Electron
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  // The window only ever shows our page: no popups, no navigating away.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

// ---- Conversions (one at a time) ----
let current = null;        // AbortController of the running conversion
const savedFiles = new Set(); // only paths we created can be revealed in the file browser

ipcMain.handle("convert", async (event, { url, format }) => {
  if (current) return { ok: false, error: "Already converting something." };
  current = new AbortController();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ytconv-"));
  try {
    await Promise.race([updating, new Promise((r) => setTimeout(r, 20_000))]);
    const { file } = await convert({
      url, format,
      bins: { ytdlp: ytdlpPath, ffmpegDir: bundledBin, deno: path.join(bundledBin, exe("deno")) },
      outDir: app.getPath("downloads"),
      tmpDir,
      signal: current.signal,
      onProgress: (p) => { if (!event.sender.isDestroyed()) event.sender.send("progress", p); },
    });
    savedFiles.add(file);
    return { ok: true, file, name: path.basename(file) };
  } catch (err) {
    if (err.details) console.warn(err.details);
    return { ok: false, error: err instanceof UserError ? err.message : "Something went wrong." };
  } finally {
    current = null;
    fs.rm(tmpDir, { recursive: true, force: true }, () => {});
  }
});

ipcMain.handle("cancel", () => { current?.abort(); });

ipcMain.handle("show-file", (_e, file) => {
  if (savedFiles.has(file) && fs.existsSync(file)) shell.showItemInFolder(file);
});

// ---- App lifecycle ----
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.whenReady().then(() => {
    try {
      ensureYtDlp();
      updateYtDlp();
    } catch (err) {
      console.error("Couldn't set up yt-dlp:", err);
    }
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on("window-all-closed", () => {
    current?.abort();
    app.quit();
  });
}
