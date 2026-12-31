// Fill the cache by asking the running dev server for each tool, one at a time.
// (Local mode shares one Claude Code plan. SEED_PARALLEL=2 is fine on the paid API.)
// Usage: node scripts/seed.mjs [--fresh] [names...]
import { toSlug } from "../src/lib/tools/slug.ts";

const BASE = process.env.TOOL_BASE_URL || "http://localhost:3411";
const DEFAULTS = [
  "iPhone", "Web browser", "Bicycle", "Espresso machine", "Laptop",
  "Notion", "Acoustic guitar", "Mechanical watch", "Google Search",
];
const args = process.argv.slice(2);
const fresh = args.includes("--fresh");
const names = args.filter((a) => !a.startsWith("--"));
const queue = names.length ? names : DEFAULTS;

async function seed(name) {
  const t0 = performance.now();
  const seconds = () => ((performance.now() - t0) / 1000).toFixed(1) + "s";
  const url = `${BASE}/api/tools/${toSlug(name)}?q=${encodeURIComponent(name)}${fresh ? "&fresh=1" : ""}`;
  let first, firstDrawing, last;
  try {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    let buffer = "";
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        first ??= seconds();
        if (event.t === "svg") firstDrawing ??= seconds();
        last = event;
      }
    }
    if (last?.t === "error") throw new Error(`${last.code}: ${last.message}`);
    if (last?.t !== "done") throw new Error("the stream ended early");
    const { tool } = last;
    console.log(
      `${tool.name.padEnd(20)} ${String(tool.parts.length).padStart(2)} parts   first event ${first}   first drawing ${firstDrawing ?? "cached"}   total ${seconds()}`,
    );
    return true;
  } catch (error) {
    // Nothing else can be built until the plan resets.
    if (/usage limit/i.test(error.message)) queue.length = 0;
    console.log(`${name.padEnd(20)} FAILED after ${seconds()}: ${error.message}`);
    return false;
  }
}

let failed = 0;
const worker = async () => {
  for (let name; (name = queue.shift()); ) if (!(await seed(name))) failed++;
};
await Promise.all(Array.from({ length: Number(process.env.SEED_PARALLEL) || 1 }, worker));
process.exit(failed ? 1 : 0);
