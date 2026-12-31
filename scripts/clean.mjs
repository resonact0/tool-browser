// Run every saved drawing through the current sanitizer again, in place. No AI.
// Usage: node scripts/clean.mjs [slugs...]   (default: every tool)
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sanitizeSvg } from "../src/lib/tools/sanitize.ts";
const dir = path.resolve(import.meta.dirname, "../data/tools");
const slugs = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
for (const slug of slugs) {
  const file = path.join(dir, `${slug}.json`);
  const tool = JSON.parse(readFileSync(file, "utf8"));
  if (tool.alias) continue;
  let changed = 0;
  for (const part of tool.parts) {
    const svg = sanitizeSvg(part.svg);
    if (!svg) throw new Error(`${slug}/${part.id}: nothing left`);
    if (svg !== part.svg) changed++;
    part.svg = svg;
  }
  writeFileSync(`${file}.clean.tmp`, JSON.stringify(tool));
  renameSync(`${file}.clean.tmp`, file);
  console.log(`${slug}: ${tool.parts.length} parts, ${changed} rewritten`);
}
