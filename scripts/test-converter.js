// Tests the conversion engine without opening the app window.
// Usage: node scripts/test-converter.js [youtube-url] [mp3|mp4]
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const assert = require("node:assert");
const { extractVideoId, convert } = require("../converter");

// ---- Link validation ----
const ok = {
  "https://www.youtube.com/watch?v=jNQXAC9IVRw": "jNQXAC9IVRw",
  "https://youtu.be/jNQXAC9IVRw?si=abc": "jNQXAC9IVRw",
  "https://m.youtube.com/watch?v=jNQXAC9IVRw&t=5": "jNQXAC9IVRw",
  "https://music.youtube.com/watch?v=jNQXAC9IVRw": "jNQXAC9IVRw",
  "https://www.youtube.com/shorts/jNQXAC9IVRw": "jNQXAC9IVRw",
  "https://youtube.com/embed/jNQXAC9IVRw": "jNQXAC9IVRw",
};
const bad = [
  "https://youtube.com.evil.site/watch?v=jNQXAC9IVRw",
  "https://evil.com/?v=jNQXAC9IVRw",
  "ftp://youtube.com/watch?v=jNQXAC9IVRw",
  "--exec calc",
  "https://www.youtube.com/watch?v=short",
  "https://www.youtube.com/playlist?list=PL123",
  "",
];
for (const [u, id] of Object.entries(ok)) assert.strictEqual(extractVideoId(u), id, u);
for (const u of bad) assert.strictEqual(extractVideoId(u), null, u);
console.log(`✓ link validation (${Object.keys(ok).length} good, ${bad.length} bad)`);

// ---- Real conversion ----
const url = process.argv[2] ?? "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const format = process.argv[3] ?? "mp3";
const bin = path.join(__dirname, "..", "resources", "bin", `${process.platform}-${process.arch}`);
const exe = (n) => (process.platform === "win32" ? `${n}.exe` : n);
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ytconv-out-"));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ytconv-tmp-"));

let last = "";
convert({
  url, format, outDir, tmpDir,
  bins: { ytdlp: path.join(bin, exe("yt-dlp")), ffmpegDir: bin, deno: path.join(bin, exe("deno")) },
  onProgress: (p) => {
    const s = p.stage === "download" ? `download ${Math.floor(p.percent / 25) * 25}%` : p.stage;
    if (s !== last) { console.log(`  ${s}`); last = s; }
  },
}).then(({ file }) => {
  console.log(`✓ ${format}: ${path.basename(file)} (${fs.statSync(file).size} bytes)`);
}).catch((err) => {
  console.error(`✗ ${err.message}\n${err.details ?? ""}`);
  process.exitCode = 1;
}).finally(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
