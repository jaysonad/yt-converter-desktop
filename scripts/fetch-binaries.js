// Downloads yt-dlp, ffmpeg/ffprobe and deno for THIS computer's OS into resources/bin/<platform>-<arch>/.
// The installer bundles that folder. Run on each OS you build for (GitHub Actions does Windows + Mac).
// Usage: node scripts/fetch-binaries.js [--force]
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const extract = require("extract-zip");

const key = `${process.platform}-${process.arch}`;
const outDir = path.join(__dirname, "..", "resources", "bin", key);
const force = process.argv.includes("--force");

const GH = "https://github.com";
const SOURCES = {
  "win32-x64": [
    { url: `${GH}/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe`, save: "yt-dlp.exe" },
    // "shared" build: ffmpeg + ffprobe share one set of DLLs instead of each embedding them (~half the size).
    { url: `${GH}/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip`,
      zip: ["ffmpeg.exe", "ffprobe.exe"], withSiblings: /\.dll$/i },
    { url: `${GH}/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip`, zip: ["deno.exe"] },
  ],
  "darwin-arm64": [
    { url: `${GH}/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos`, save: "yt-dlp" },
    { url: "https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip", zip: ["ffmpeg"] },
    { url: "https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffprobe.zip", zip: ["ffprobe"] },
    { url: `${GH}/denoland/deno/releases/latest/download/deno-aarch64-apple-darwin.zip`, zip: ["deno"] },
  ],
};

async function download(url, dest) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const hit = findFile(full, name); if (hit) return hit; }
    else if (entry.name === name) return full;
  }
  return null;
}

async function main() {
  const sources = SOURCES[key];
  if (!sources) throw new Error(`No downloads set up for ${key} yet (supported: ${Object.keys(SOURCES).join(", ")}).`);
  fs.mkdirSync(outDir, { recursive: true });

  for (const src of sources) {
    const wanted = src.save ? [src.save] : src.zip;
    if (!force && wanted.every((f) => fs.existsSync(path.join(outDir, f)))) {
      console.log(`✓ ${wanted.join(", ")} (already there)`);
      continue;
    }
    console.log(`↓ ${src.url}`);
    if (src.save) {
      await download(src.url, path.join(outDir, src.save));
    } else {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ytbin-"));
      try {
        const zipPath = path.join(tmp, "dl.zip");
        await download(src.url, zipPath);
        await extract(zipPath, { dir: path.join(tmp, "x") });
        for (const name of src.zip) {
          const found = findFile(path.join(tmp, "x"), name);
          if (!found) throw new Error(`${name} not found inside ${src.url}`);
          fs.copyFileSync(found, path.join(outDir, name));
          // Libraries the program needs, sitting next to it in the zip (e.g. ffmpeg's DLLs).
          if (src.withSiblings) {
            for (const sib of fs.readdirSync(path.dirname(found))) {
              if (src.withSiblings.test(sib)) fs.copyFileSync(path.join(path.dirname(found), sib), path.join(outDir, sib));
            }
          }
        }
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
    for (const f of wanted) {
      if (process.platform !== "win32") fs.chmodSync(path.join(outDir, f), 0o755);
      console.log(`✓ ${f}`);
    }
  }
  console.log(`Done: ${outDir}`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
