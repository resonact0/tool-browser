// Check saved tools against the Tool type, and time a stream.
// Usage: node scripts/check.mjs                  check data/tools/*.json
//        node scripts/check.mjs --watch "Name"   print events with timestamps
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { toSlug } from "../src/lib/tools/slug.ts";
import { sanitizeSvg } from "../src/lib/tools/sanitize.ts";
if (process.argv[2] === "--watch") {
  const q = process.argv[3], t0 = performance.now();
  const res = await fetch(`http://localhost:3411/api/tools/${toSlug(q)}?q=${encodeURIComponent(q)}`);
  let buf = "";
  for await (const c of res.body.pipeThrough(new TextDecoderStream())) {
    buf += c; const lines = buf.split("\n"); buf = lines.pop();
    for (const l of lines) {
      const e = JSON.parse(l);
      const note = { meta: () => Object.entries(e).slice(1).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" "), part: () => `${e.index} ${e.part.id}`, svg: () => e.id, details: () => e.id, lineage: () => `${e.lineage.length} steps`, done: () => `${e.tool.slug}, ${e.tool.parts.length} parts, build ms=${e.tool.ms}`, error: () => `${e.code}: ${e.message}` }[e.t]();
      console.log(`${((performance.now() - t0) / 1000).toFixed(3).padStart(8)}s  ${e.t.padEnd(8)} ${note}`);
    }
  }
} else {
  const dir = path.resolve(import.meta.dirname, "../data/tools");
  let bad = 0;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const t = JSON.parse(readFileSync(path.join(dir, f), "utf8"));
    if (t.alias) { console.log(`ok   ${f} -> ${t.alias}`); continue; }
    const p = [];
    const need = (ok, what) => ok || p.push(what);
    const gens = (l, min, max) => Array.isArray(l) && l.length >= min && l.length <= max && l.every((g) => g.year && g.name && g.change);
    need(t.v === 1 && t.slug === f.slice(0, -5) && t.name && t.tagline && t.query && t.model && t.ms > 0 && !Number.isNaN(Date.parse(t.createdAt)), "header");
    need(["physical", "software", "service"].includes(t.kind) && ["front", "side", "top"].includes(t.view), "kind/view");
    need(Math.max(t.canvas.w, t.canvas.h) === 400, "canvas");
    // An earlier version ("bicycle--1817-draisine") keeps only the steps up to its own.
    need(gens(t.lineage, f.includes("--") ? 1 : 4, 7), `lineage ${t.lineage.length}`);
    need(t.parts.length >= 5 && t.parts.length <= 8 && new Set(t.parts.map((x) => x.id)).size === t.parts.length, `parts ${t.parts.length}`);
    for (const x of t.parts) {
      need(x.svg && sanitizeSvg(x.svg) === x.svg, `${x.id} svg not clean`);
      need((x.svg.match(/<[a-z]/g) ?? []).length > 1, `${x.id} is a fallback`);
      need(x.madeOf.length >= 1 && x.madeOf.length <= 5, `${x.id} madeOf ${x.madeOf.length}`);
      need(x.story && x.role && x.name, `${x.id} text`);
      need(gens(x.lineage, 3, 5), `${x.id} lineage ${x.lineage.length}`);
      need(x.openAs === null || x.openAs, `${x.id} openAs`);
    }
    need(!JSON.stringify(t).includes("—"), "em dash");
    if (p.length) bad++;
    console.log(`${p.length ? "FAIL" : "ok  "} ${f} ${t.name}, ${t.parts.length} parts, ${t.ms}ms ${p.join("; ")}`);
  }
  process.exit(bad ? 1 : 0);
}
