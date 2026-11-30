// The conversion engine: validates the link, runs yt-dlp (which calls ffmpeg), reports progress.
// Ported from the C# backend (backend/Program.cs). Plain Node, no Electron, so it can be tested alone.
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");

// ---- Link validation ----
// Only real YouTube hosts, exact match, so "youtube.com.evil.site" fails.
const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);
const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** Returns the 11-char video ID, or null if this isn't a YouTube video link. */
function extractVideoId(input) {
  if (typeof input !== "string" || !input.trim() || input.length > 300) return null;
  let uri;
  try { uri = new URL(input.trim()); } catch { return null; }
  if (!["https:", "http:"].includes(uri.protocol) || !HOSTS.has(uri.hostname.toLowerCase())) return null;

  const segments = uri.pathname.replace(/^\/+|\/+$/g, "").split("/");
  let id = null;
  if (uri.hostname.toLowerCase() === "youtu.be") id = segments[0];                       // youtu.be/ID
  else if (segments[0] === "watch") id = uri.searchParams.get("v");                       // /watch?v=ID
  else if (segments.length >= 2 && ["shorts", "embed", "live"].includes(segments[0])) id = segments[1]; // /shorts/ID etc.

  return id && ID_PATTERN.test(id) ? id : null;
}

// ---- Running yt-dlp ----
const PROGRESS = "@@PROG";
const FILE = "@@FILE";

/**
 * Convert one video. Resolves with { file } (full path of the saved file).
 * opts: { url, format: "mp3"|"mp4", bins: { ytdlp, ffmpegDir, deno }, outDir, tmpDir, onProgress, signal }
 */
function convert({ url, format, bins, outDir, tmpDir, onProgress = () => {}, signal }) {
  return new Promise((resolve, reject) => {
    if (format !== "mp3" && format !== "mp4") return reject(new UserError("Format must be mp3 or mp4."));

    // We never hand the user's raw string to yt-dlp; we rebuild a clean URL from the video ID.
    // Blocks argument injection ("--exec ..."), non-YouTube sites, and playlists.
    const videoId = extractVideoId(url);
    if (!videoId) return reject(new UserError("That doesn't look like a YouTube video link."));
    const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const args = [
      "--ignore-config",            // don't load config files that could sneak in flags like --exec
      "--no-playlist",
      "--windows-filenames",        // names that are valid on Windows and macOS
      "--newline", "--progress",
      "--progress-template", `download:${PROGRESS} %(progress._percent_str)s`,
      "--print", `after_move:${FILE} %(filepath)s`,  // tells us where the final file ended up
      "-P", `home:${outDir}`,       // finished file goes here (Downloads)
      "-P", `temp:${tmpDir}`,       // half-downloaded pieces go here, not in Downloads
      "-o", "%(title).150B.%(ext)s",
      "--ffmpeg-location", bins.ffmpegDir,
      "--js-runtimes", `deno:${bins.deno}`,  // yt-dlp needs a JS runtime for YouTube
    ];

    if (format === "mp3") {
      // -x = extract audio; ffmpeg converts it to mp3. Quality 0 = best VBR.
      args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
    } else {
      // Best video <=1080p + best audio, merged into one .mp4. Prefers H.264 so it plays
      // everywhere (QuickTime on Mac can't play VP9/AV1).
      args.push(
        "-f", "bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
        "--merge-output-format", "mp4");
    }
    args.push("--", cleanUrl);     // everything after "--" is a URL, never an option

    // Args passed as a list, no shell -> no command injection.
    const proc = spawn(bins.ytdlp, args, {
      windowsHide: true,
      detached: process.platform !== "win32",  // own process group on Mac, so cancel kills ffmpeg too
      env: { ...process.env, NO_COLOR: "1", PYTHONIOENCODING: "utf-8" },
    });

    let file = null;
    let stderr = "";
    let lastPct = -1;
    let cancelled = false;

    const onAbort = () => { cancelled = true; killTree(proc); };
    signal?.addEventListener("abort", onAbort, { once: true });

    let buf = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\x1b\[[0-9;]*m/g, "").trim();
        buf = buf.slice(nl + 1);
        if (line.startsWith(PROGRESS)) {
          const pct = parseFloat(line.slice(PROGRESS.length));
          if (!Number.isNaN(pct) && Math.floor(pct) !== lastPct) {
            lastPct = Math.floor(pct);
            onProgress({ stage: "download", percent: pct });
            if (pct >= 100) onProgress({ stage: "convert" });
          }
        } else if (line.startsWith(FILE)) {
          file = line.slice(FILE.length).trim();
        }
      }
    });
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => { stderr += chunk; if (stderr.length > 20000) stderr = stderr.slice(-20000); });

    proc.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(new UserError(`Couldn't start yt-dlp (${err.code ?? err.message}).`));
    });
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (cancelled) return reject(new UserError("Cancelled."));
      if (code === 0 && file && fs.existsSync(file)) return resolve({ file });
      reject(new UserError(friendlyError(stderr), stderr));
    });
  });
}

/** Turn yt-dlp's error output into something a person can act on. */
function friendlyError(stderr) {
  const s = stderr.toLowerCase();
  if (s.includes("confirm you") && s.includes("bot")) return "YouTube wants to check you're not a bot. Try again in a bit, or try a different video.";
  if (s.includes("private video")) return "That video is private.";
  if (s.includes("sign in to confirm your age") || s.includes("age-restricted")) return "That video is age-restricted, so it can't be downloaded without signing in.";
  if (s.includes("video unavailable") || s.includes("not available")) return "That video is unavailable (removed, region-locked, or members-only).";
  if (s.includes("live event") || s.includes("is live")) return "Live streams can't be converted until they've finished.";
  if (s.includes("no space left")) return "Your disk is full.";
  const errLine = stderr.split("\n").find((l) => l.startsWith("ERROR:"));
  return errLine ? `Couldn't convert that video. ${errLine.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, "")}` : "Couldn't convert that video.";
}

/** Kill yt-dlp and its ffmpeg child. */
function killTree(proc) {
  if (proc.exitCode !== null || !proc.pid) return;
  if (process.platform === "win32") {
    execFile("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { windowsHide: true }, () => {});
  } else {
    try { process.kill(-proc.pid, "SIGKILL"); } catch { try { proc.kill("SIGKILL"); } catch {} }
  }
}

/** Errors whose message is safe and meant to be shown to the user. */
class UserError extends Error {
  constructor(message, details) { super(message); this.details = details; }
}

module.exports = { extractVideoId, convert, UserError };
