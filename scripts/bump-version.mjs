#!/usr/bin/env node
// Sets one version everywhere: app/package.json (read by tauri.conf.json)
// and the Cargo workspace. Usage: node scripts/bump-version.mjs 0.2.0
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
  console.error("usage: node scripts/bump-version.mjs <semver>");
  process.exit(1);
}

execSync(`npm version ${version} --no-git-tag-version --allow-same-version`, {
  cwd: "app",
  stdio: "inherit",
});

const cargo = "Cargo.toml";
const text = readFileSync(cargo, "utf8");
const next = text.replace(
  /(\[workspace\.package\][^[]*?\nversion = ")[^"]+(")/,
  `$1${version}$2`,
);
if (next === text && !text.includes(`version = "${version}"`)) {
  console.error("could not find [workspace.package] version in Cargo.toml");
  process.exit(1);
}
writeFileSync(cargo, next);
execSync("cargo update --workspace", { stdio: "inherit" });

console.log(`\nVersion set to ${version}. Add a "## ${version} — <date>" section to CHANGELOG.md (and its Uzbek text to CHANGELOG.uz.md), commit, then:`);
console.log(`  git tag v${version} && git push origin main v${version}`);
