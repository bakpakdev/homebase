// Gets Homebase ready and opens it: installs what it needs the first time and after an update,
// adds an icon to open it with, then starts the window.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STAMP = path.join(ROOT, "node_modules", ".homebase-ready");
const windows = process.platform === "win32";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error("Homebase needs Node 22 or newer. Get it from https://nodejs.org and try again.");
  process.exit(1);
}

const lock = createHash("sha256").update(readFileSync(path.join(ROOT, "package-lock.json"))).digest("hex");
const ready = existsSync(STAMP) && readFileSync(STAMP, "utf8") === lock;
if (!ready) {
  console.log("Getting Homebase ready. The first time takes a few minutes.");
  // On Windows npm is a script file, which only starts through a shell. The words here are fixed.
  execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: ROOT, stdio: "inherit", shell: windows });
  execFileSync(process.execPath, [path.join(ROOT, "node_modules", "electron", "install.js")], { cwd: ROOT, stdio: "inherit" });
}

const electron = path.join(
  ROOT, "node_modules", "electron", "dist",
  windows ? "electron.exe" : process.platform === "darwin" ? "Electron.app/Contents/MacOS/Electron" : "electron",
);

function addIcon() {
  if (windows) {
    const quote = (text) => `'${text.replaceAll("'", "''")}'`;
    const script = `
      $shell = New-Object -ComObject WScript.Shell
      foreach ($folder in 'Desktop', 'Programs') {
        $link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($folder)) 'Homebase.lnk'))
        $link.TargetPath = ${quote(electron)}
        $link.Arguments = ${quote(`"${ROOT}"`)}
        $link.WorkingDirectory = ${quote(ROOT)}
        $link.IconLocation = ${quote(path.join(ROOT, "desktop", "icon.ico"))}
        $link.Save()
      }`;
    execFileSync("powershell", ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { stdio: "ignore" });
    console.log("Added Homebase to your desktop and Start menu.");
  } else if (process.platform === "darwin") {
    const contents = path.join(homedir(), "Applications", "Homebase.app", "Contents");
    const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
    mkdirSync(path.join(contents, "MacOS"), { recursive: true });
    writeFileSync(path.join(contents, "MacOS", "Homebase"), `#!/bin/sh\nexec ${quote(electron)} ${quote(ROOT)}\n`);
    chmodSync(path.join(contents, "MacOS", "Homebase"), 0o755);
    writeFileSync(
      path.join(contents, "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Homebase</string>
<key>CFBundleIdentifier</key><string>local.homebase</string>
<key>CFBundleExecutable</key><string>Homebase</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`,
    );
    console.log("Added Homebase to the Applications folder in your home folder.");
  }
}
if (!ready) {
  try {
    addIcon();
  } catch {
    console.log("Could not add an icon. You can still open Homebase with the Start Homebase file.");
  }
  writeFileSync(STAMP, lock);
}

if (process.argv.includes("--install-only")) process.exit(0);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
spawn(electron, [ROOT], { cwd: ROOT, detached: true, stdio: "ignore", env }).unref();
console.log("Homebase is opening.");
