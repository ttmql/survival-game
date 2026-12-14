import { readFileSync, writeFileSync } from "node:fs";

const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const version = process.argv[2] || today;
if (!/^[A-Za-z0-9._-]+$/.test(version)) {
  throw new Error(`Invalid version tag: ${version}`);
}

const indexPath = new URL("../index.html", import.meta.url);
const original = readFileSync(indexPath, "utf8");
const updated = original
  .replace(/(href="css\/[^"?]+)(?:\?v=[^"]*)?"/g, `$1?v=${version}"`)
  .replace(/(src="js\/[^"?]+)(?:\?v=[^"]*)?"/g, `$1?v=${version}"`);

if (updated !== original) {
  writeFileSync(indexPath, updated, "utf8");
}
console.log(`Updated static asset versions in index.html to ?v=${version}`);
