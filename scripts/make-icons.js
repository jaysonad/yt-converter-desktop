// Renders build/icon.svg into the PNGs electron-builder turns into .ico (Windows) and .icns (Mac).
// One-off tool; the PNGs are committed. Usage: npm i --no-save sharp && node scripts/make-icons.js
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const dir = path.join(__dirname, "..", "build");
const svg = fs.readFileSync(path.join(dir, "icon.svg"));

(async () => {
  // Mac: keeps Apple's padding around the tile.
  await sharp(svg, { density: 300 }).resize(1024, 1024).png().toFile(path.join(dir, "icon.png"));

  // Windows: icons fill more of their square, so crop most of the padding.
  const crop = 72; // of 1024
  const full = await sharp(svg, { density: 300 }).resize(1024, 1024).png().toBuffer();
  await sharp(full)
    .extract({ left: crop, top: crop, width: 1024 - 2 * crop, height: 1024 - 2 * crop })
    .resize(512, 512).png().toFile(path.join(dir, "icon-win.png"));

  // Small copy for the app's own window/header.
  fs.copyFileSync(path.join(dir, "icon.svg"), path.join(__dirname, "..", "renderer", "icon.svg"));
  console.log("✓ build/icon.png, build/icon-win.png, renderer/icon.svg");
})();
