// Mac only: give the app (and the bundled tools inside it) an "ad-hoc" signature.
// Apple Silicon Macs refuse to run unsigned code at all. Ad-hoc signing is free; it doesn't remove
// the "unidentified developer" warning (that needs a $99/yr Apple account), but it lets the app run.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • ad-hoc signing ${appPath}`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
};
