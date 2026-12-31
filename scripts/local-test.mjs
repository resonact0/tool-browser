// Check the local Claude Code model end to end through the AI SDK:
//   node scripts/local-test.mjs [model id]
// Streams a small structured answer and shows that partial objects arrive over time.
import { streamText, generateText, Output } from "ai";
import { z } from "zod";
import { claudeCodeModel } from "../src/lib/tools/local-model.ts";

const id = process.argv[2] || "anthropic/claude-haiku-5.5";
const schema = z.object({
  name: z.string(),
  parts: z.array(z.object({ id: z.string(), role: z.string() })),
});
const t0 = Date.now();
const el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";

const res = streamText({
  model: claudeCodeModel(id),
  reasoning: "low",
  system: "You plan exploded-view drawings of tools.",
  prompt: "Tool: claw hammer. Name it and list its 4 main parts.",
  output: Output.object({ schema }),
  onError: ({ error }) => console.log("stream error:", String(error)),
});
let partials = 0, firstAt = null, lastParts = 0;
for await (const p of res.partialOutputStream) {
  partials++;
  firstAt ??= el();
  const n = p?.parts?.length ?? 0;
  if (n > lastParts) { lastParts = n; console.log(`[${el()}] part ${n} started (name so far: ${p.name})`); }
}
const out = await res.output;
console.log(`[${el()}] stream done: ${partials} partial objects, first at ${firstAt}, ${out.parts.length} parts, name "${out.name}"`);

const t1 = Date.now();
const g = await generateText({
  model: claudeCodeModel(id),
  reasoning: "low",
  system: "You answer in one short sentence.",
  prompt: "What is a claw hammer for?",
});
console.log(`[${((Date.now() - t1) / 1000).toFixed(1)}s] plain text: ${g.text.slice(0, 120)}`);
