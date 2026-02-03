import { execSync } from "child_process";
import { copyFileSync, mkdirSync, existsSync, rmSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const dist = resolve(root, "dist");

// Clean dist
if (existsSync(dist)) rmSync(dist, { recursive: true });
mkdirSync(dist, { recursive: true });

// Build each entry as a self-contained IIFE bundle
const entries = ["content", "background", "popup"];

for (const entry of entries) {
  console.log(`\nBuilding ${entry}...`);
  execSync(`ENTRY=${entry} npx vite build`, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ENTRY: entry },
  });
}

// Copy static files
console.log("\nCopying static files...");
mkdirSync(resolve(dist, "icons"), { recursive: true });

const copies = [
  ["manifest.json", "manifest.json"],
  ["src/popup/popup.html", "popup.html"],
  ["src/popup/popup.css", "popup.css"],
  ["src/content/content.css", "content.css"],
  ["src/icons/icon.svg", "icons/icon.svg"],
];

for (const [src, dest] of copies) {
  copyFileSync(resolve(root, src), resolve(dist, dest));
  console.log(`  ${src} → dist/${dest}`);
}

console.log("\nBuild complete!");
