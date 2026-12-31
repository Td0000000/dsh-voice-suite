// Pack dsh-voice-suite as an npm-compatible tarball with top-level `package/`.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "..");
const pkgJson = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
const version = pkgJson.version;
const out = path.join(repo, `dsh-voice-suite-${version}.tgz`);

const fileEntries = Array.isArray(pkgJson.files) ? pkgJson.files : [];
if (fileEntries.length === 0) {
  console.error("package.json is missing `files` field");
  process.exit(1);
}
const entries = Array.from(new Set(["package.json", ...fileEntries]));

const stage = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-pack-"));
const pkgDir = path.join(stage, "package");
fs.mkdirSync(pkgDir, { recursive: true });

for (const entry of entries) {
  const src = path.join(repo, entry);
  if (!fs.existsSync(src)) {
    console.warn(`Skip missing entry: ${entry}`);
    continue;
  }
  fs.cpSync(src, path.join(pkgDir, entry), { recursive: true });
}

fs.rmSync(out, { force: true });
execFileSync("tar", ["-czf", out, "package"], { cwd: stage, stdio: "inherit" });
fs.rmSync(stage, { recursive: true, force: true });

const stat = fs.statSync(out);
console.log(`Generated ${out} (${stat.size} bytes)`);

const listing = execFileSync("tar", ["-tzf", out], { encoding: "utf8" }).trim().split(/\r?\n/);
const normalizedListing = new Set(listing.map((line) => line.replace(/\/$/, "")));
if (!listing[0].startsWith("package/")) {
  console.error("Pack error: top-level entry is not package/");
  process.exit(1);
}

const requiredFiles = [
  "package/package.json",
  "package/cordis.patch.yml",
  "package/icon.svg",
  "package/client.js",
  "package/lib/index.js",
  "package/lib/config.js",
  "package/lib/audio.js",
  "package/lib/audio-cache.js",
  "package/lib/tts-engines.js",
  "package/lib/tts-bridge.js",
  "package/lib/tts-lifecycle.js",
  "package/lib/autospeak-hub.js",
  "package/lib/autospeak-plugin.js",
  "package/lib/tag-autospeak.js",
  "package/lib/stt-engines.js",
  "package/lib/stt-bridge.js",
  "package/locale/zh.json",
  "package/locale/en.json",
  "package/assets/banner.svg",
  "package/docs/DETAIL.md",
  "package/docs/DETAIL.zh.md",
  "package/docs/preview.svg",
  "package/README.md",
  "package/README.en.md",
  "package/CHANGELOG.md",
  "package/LICENSE",
];
for (const reqFile of requiredFiles) {
  if (!normalizedListing.has(reqFile)) {
    console.error(`Pack error: missing required file ${reqFile}`);
    process.exit(1);
  }
}

if (pkgJson.dsh?.manifestVersion !== 1 || !pkgJson.dsh?.bundle?.patch) {
  console.error("Pack error: package.json missing dsh.manifestVersion=1 or dsh.bundle.patch");
  process.exit(1);
}

console.log("Pack verification passed: package/ layout and all required DSH bundle files present.");
