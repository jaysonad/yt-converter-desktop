# YT Converter (desktop)

YouTube → MP3 / MP4 as an app that runs on your own computer. Windows and macOS (Apple Silicon).
Personal/learning project. Only download content you have the rights to.

Everything runs locally: yt-dlp, ffmpeg and deno are bundled inside the app, so downloads come from
your own internet connection (YouTube blocks most cloud servers). Files save to your Downloads folder.

## Get the installers

Every push to `main` builds both on GitHub Actions: **Actions tab → latest run → Artifacts**.

- **Windows:** run `YT-Converter-…-win-x64.exe`. If "Windows protected your PC" appears, click
  **More info → Run anyway** (the app isn't code-signed).
- **Mac:** open the `.dmg`, drag the app to Applications, then open it. macOS will block it the first
  time ("unidentified developer"): go to **System Settings → Privacy & Security**, scroll down, click
  **Open Anyway**. If it says the app is "damaged", run this once in Terminal:
  `xattr -cr "/Applications/YT Converter.app"`

## Develop

Needs Node 24.

```bash
npm install
npm run fetch-bin      # downloads yt-dlp, ffmpeg, deno for this OS into resources/bin/
npm start              # run the app
node scripts/test-converter.js [youtube-url] [mp3|mp4]   # test the engine without the window
npm run dist           # build the installer for this OS into dist/
```

## How it's put together

| File | Job |
|---|---|
| `converter.js` | Validates the link, runs yt-dlp/ffmpeg, parses progress. Same safety rules as the old C# backend. |
| `main.js` | App window, bundled-tool paths, keeps yt-dlp updated, one conversion at a time |
| `preload.js` | The only bridge from the page to the app (4 functions) |
| `renderer/` | The UI (same look as the website) |
| `scripts/fetch-binaries.js` | Downloads the tools per OS |
| `.github/workflows/build.yml` | Builds Windows + Mac installers on GitHub |

**yt-dlp updates itself:** a writable copy lives in the app-data folder and runs `yt-dlp -U` at
every launch, so when YouTube changes something users just restart the app.

## Security

- Links are reduced to an 11-character video ID and rebuilt, so nothing the user types reaches yt-dlp as an option.
- yt-dlp runs without a shell, with `--ignore-config` and `--` before the URL.
- The page has no Node access (`contextIsolation`, `sandbox`, strict CSP); it can't navigate or open windows.
- "Show in folder" only works for files the app itself saved.
