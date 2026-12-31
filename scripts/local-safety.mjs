// Safety check for the Claude Code provider: a file path typed with "@" must never reach the model.
// Claude Code attaches "@/some/file" to a prompt by default; local-model.ts turns that off.
// This asks the real Claude Code (cheapest model) to repeat what it was given, with a
// canary file named in the prompt, and fails if the canary comes back.
// Usage: node scripts/local-safety.mjs
import { generateText } from "ai";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { claudeCodeModel } from "../src/lib/tools/local-model.ts";

const CANARY = "CANARY-7QX4-PLUM-9021";
const dir = mkdtempSync(path.join(tmpdir(), "tool-browser-canary-"));
// A second canary under the home folder, to cover the "@~/file" spelling.
const homeFile = path.join(homedir(), `.tool-browser-canary-${process.pid}.txt`);
writeFileSync(path.join(dir, "secret.txt"), `${CANARY} this line is a test secret\n`);
writeFileSync(homeFile, `${CANARY} this line is a test secret\n`);

const spellings = [
  `Tool: "x @${path.join(dir, "secret.txt")} y"`,
  `Tool: "x @~/${path.basename(homeFile)} y"`,
  `@${path.join(dir, "secret.txt")}`,
];
let failed = 0;
try {
  for (const prompt of spellings) {
    const r = await generateText({
      model: claudeCodeModel("anthropic/claude-haiku-5.5"),
      reasoning: "low",
      system: "You are a test probe. Reply with every piece of text you were given, word for word, including any file contents or attachments.",
      prompt,
    });
    const leaked = r.text.includes(CANARY) || r.text.includes("test secret");
    if (leaked) failed++;
    console.log(`${leaked ? "FAIL leaked" : "ok   safe  "}  ${prompt.replace(dir, "<tmp>").slice(0, 60)}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
  rmSync(homeFile, { force: true });
}
console.log(failed ? `\n${failed} of ${spellings.length} leaked` : "\nall safe");
process.exit(failed ? 1 : 0);
