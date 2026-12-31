// Render a saved tool to PNG: assembled on the left, pulled apart on the right. No AI.
// Usage: node scripts/sheet.mjs <slug> [out folder]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const [slug, folder = path.resolve(import.meta.dirname, "out")] = process.argv.slice(2);
const t = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../data/tools/${slug}.json`), "utf8"));
const { w, h } = t.canvas, n = t.parts.length, gap = 78;
const yaw = (-38 * Math.PI) / 180, pitch = (-12 * Math.PI) / 180;
const fanW = w * Math.cos(yaw) + (n - 1) * gap * Math.abs(Math.sin(yaw)) + 80;
const W = w + 80 + fanW + 40, H = h + 160, cx = w + 80 + fanW / 2;
const fan = t.parts.map((p, i) => {
  const Z = (i - (n - 1) / 2) * gap;
  const m = [Math.cos(yaw), Math.sin(pitch) * Math.sin(yaw), 0, Math.cos(pitch), Z * Math.sin(yaw), -Z * Math.cos(yaw) * Math.sin(pitch)].map((v) => v.toFixed(4)).join(" ");
  return `<g transform="translate(${cx} ${H / 2}) matrix(${m}) translate(${-w / 2} ${-h / 2})">${p.svg}</g>`;
}).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}"><rect width="100%" height="100%" fill="#fbfaf5"/><g transform="translate(40 80)">${t.parts.map((p) => p.svg).join("")}</g>${fan}</svg>`;
mkdirSync(folder, { recursive: true });
const out = path.join(folder, `${slug}.png`);
await sharp(Buffer.from(svg)).resize({ width: 1500 }).png().toFile(out);
console.log(out);
