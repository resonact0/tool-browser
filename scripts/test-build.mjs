// Orchestration test for build.ts. The real AI SDK runs against a scripted fake model:
// no AI, no network, a temporary cache folder.
// Usage: node --conditions=react-server scripts/test-build.mjs
import { registerHooks } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const lib = path.resolve(import.meta.dirname, "../src/lib/tools");
const dir = mkdtempSync(path.join(tmpdir(), "tool-browser-test-"));
process.chdir(dir); // store.ts keeps its files under the current folder

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "./model") return { url: "fake:model", shortCircuit: true };
    if (spec.startsWith("./") && ctx.parentURL?.includes("/src/lib/tools/")) return next(pathToFileURL(path.join(lib, `${spec.slice(2)}.ts`)).href, ctx);
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url !== "fake:model") return next(url, ctx);
    return { format: "module", shortCircuit: true, source: `export const TOOL_MODEL_ID = "fake"; export const toolModel = () => globalThis.fakeModel;` };
  },
});
const log = console.log;
console.log = console.warn = console.error = () => {};
let unhandled = 0;
process.on("unhandledRejection", () => unhandled++);
const { subscribeToBuild, subscribeToVersion } = await import(pathToFileURL(path.join(lib, "build.ts")).href);
const { getTool, listTools } = await import(pathToFileURL(path.join(lib, "store.ts")).href);

const sleep = (ms, signal) => new Promise((ok, no) => {
  if (signal?.aborted) return no(new Error("aborted"));
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => (clearTimeout(t), no(new Error("aborted"))), { once: true });
});
const gen = (n) => Array.from({ length: n }, (_, i) => ({ year: `${1950 + i}`, name: `v${i}`, change: "Got better — and lighter." }));
const outlineFor = (name) => ({
  ok: true, reason: "", name, tagline: "A thing.", kind: "physical", view: "side", canvas: { w: 800, h: 400 },
  parts: ["Frame", "Frame", "Wheel", "Seat"].map((n, i) => ({ id: n, name: n, role: "Holds.", look: "Round.", box: { x: i * 100, y: 20, w: 900, h: 100 } })),
});
const NAMES = { "test bike": "Test bicycle", one: "Test tandem", two: "Test tandem", "zzz crafted": "Test piano", "test ping": "Test pong", "test pong": "Test ping" };
let calls = [], prompts = [], hook = () => {};

/** What the fake answers: { value } to send, cut to `cut` characters and then `fail` if set. */
async function answer(o) {
  const system = o.prompt.find((m) => m.role === "system").content;
  const prompt = o.prompt.filter((m) => m.role === "user").flatMap((m) => m.content).map((c) => c.text).join("");
  const label = system.startsWith("You plan") ? "outline" : system.includes("history line") ? "lineage" : system.includes("part notes") ? "details" : `draw:${/Draw only this part: id=(\S+)/.exec(prompt)[1]}`;
  calls.push(label);
  prompts.push(prompt);
  const nth = calls.filter((l) => l === label).length;
  await sleep(5, o.abortSignal);
  const special = await hook(label, nth);
  if (special) return special;
  const typed = /Tool: "(.*)"/.exec(prompt)?.[1];
  if (label === "outline") return { value: outlineFor(NAMES[typed] ?? typed) };
  if (label === "lineage") return { value: { lineage: gen(5) } };
  if (label === "details") return { value: { parts: [...prompt.matchAll(/id=(\S+)/g)].map(([, id]) => ({ id, madeOf: ["Steel", "Air"], story: "It rolls.", lineage: gen(4) })) } };
  return { value: { svg: `<path d="M0 0L9 9" fill="#fff" onload="x"/></svg>` } };
}
const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
const finishReason = { unified: "stop", raw: "end_turn" };
globalThis.fakeModel = {
  specificationVersion: "v4", provider: "fake", modelId: "fake", supportedUrls: {},
  async doGenerate(o) {
    const { value, fail } = await answer(o);
    if (fail) throw fail;
    return { content: [{ type: "text", text: JSON.stringify(value) }], finishReason, usage, warnings: [] };
  },
  async doStream(o) {
    return { stream: new ReadableStream({ async start(c) {
      c.enqueue({ type: "stream-start", warnings: [] });
      try {
        const { value, cut, fail } = await answer(o);
        if (value) {
          c.enqueue({ type: "text-start", id: "t" });
          const text = JSON.stringify(value).slice(0, cut);
          for (let i = 0; i < text.length; i += 9) {
            c.enqueue({ type: "text-delta", id: "t", delta: text.slice(i, i + 9) });
            if (i % 45 === 0) await sleep(1, o.abortSignal);
          }
          c.enqueue({ type: "text-end", id: "t" });
        }
        if (fail) throw fail;
        c.enqueue({ type: "finish", usage, finishReason });
      } catch (error) { c.enqueue({ type: "error", error }); }
      c.close();
    } }) };
  },
};

const read = async (stream) => (await new Response(stream).text()).trim().split("\n").map((l) => JSON.parse(l));
const ask = async (slug, q = slug.replace(/-/g, " "), o) => read(await subscribeToBuild(slug, q, o));
const kinds = (events) => events.map((e) => e.t);
let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed++; log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? `  [${extra}]` : ""}`); };
const reset = (h = () => {}) => { calls = []; prompts = []; hook = h; };
const count = (label) => calls.filter((l) => l === label).length;
const boom = { fail: new Error("boom") };

reset();
let e = await ask("test-kite", "Test kite");
let tool = e.at(-1).tool;
check("a new tool ends with one done", kinds(e).filter((t) => t === "done").length === 1 && e.at(-1).t === "done", kinds(e).join(" "));
check("the part count is sent once, after the last part", e.filter((x) => x.t === "meta" && x.count === 4).length === 1 && e.findIndex((x) => x.count === 4) > kinds(e).lastIndexOf("part"));
const lastPart = kinds(e).lastIndexOf("part"), firstLate = kinds(e).findIndex((t) => ["svg", "details", "lineage"].includes(t));
check("meta first, then parts, then everything else", e[0].t === "meta" && lastPart < firstLate);
check("no half-written text is ever sent", e.filter((x) => x.t === "meta" && x.name).every((x) => x.name === "Test kite") && e.filter((x) => x.t === "part").every((x) => x.part.role === "Holds."));
check("ids made unique", new Set(tool.parts.map((p) => p.id)).size === 4, tool.parts.map((p) => p.id).join());
check("canvas scaled to 400, boxes kept inside", tool.canvas.w === 400 && tool.canvas.h === 200 && tool.parts.every((p) => p.box.x + p.box.w <= 400 && p.box.y + p.box.h <= 200), JSON.stringify(tool.parts[2].box));
check("drawings sanitized, em dashes gone, missing openAs is null", tool.parts.every((p) => !p.svg.includes("onload") && p.openAs === null) && !JSON.stringify(tool).includes("—"));
check("saved file equals the done event", JSON.stringify(JSON.parse(readFileSync("data/tools/test-kite.json", "utf8"))) === JSON.stringify(tool));

reset();
e = await ask("test-kite");
check("second request: a single done, no model calls", kinds(e).join() === "done" && calls.length === 0);

reset();
const [a, b] = await Promise.all([ask("test-drum"), ask("test-drum")]);
check("two at once: one build, same events", count("outline") === 1 && count("details") === 2 && JSON.stringify(a) === JSON.stringify(b), `${calls.length} calls`);

reset();
const reader = (await subscribeToBuild("test-lamp", "test lamp")).getReader();
await reader.read(); await reader.cancel(); await sleep(20);
e = await ask("test-lamp");
check("leaving does not stop a build, coming back rejoins it", count("outline") === 1 && e[0].t === "meta" && e.at(-1).t === "done");
reset();
await (await subscribeToBuild("test-fan", "test fan")).cancel();
for (let i = 0; i < 200 && !(await getTool("test-fan")); i++) await sleep(10);
check("a build nobody watches still saves", !!(await getTool("test-fan")));

await ask("test-bicycle", "Test bicycle"); reset();
e = await ask("test-bike", "test bike");
check("alias of a cached tool: outline and history only", e.at(-1).tool?.slug === "test-bicycle" && !calls.some((l) => /draw|details/.test(l)), calls.join());
reset(); e = await ask("test-bike", "test bike");
check("alias is remembered", kinds(e).join() === "done" && calls.length === 0);

reset();
const [x, y] = await Promise.all([ask("one"), ask("two")]);
check("two spellings at once: one set of drawings, both finish", calls.filter((l) => l.startsWith("draw")).length === 4 && x.at(-1).tool.slug === "test-tandem" && y.at(-1).tool.slug === "test-tandem");

// The crafted words get the model to name a popular tool and to write poison into it.
reset((l, n) => l === "outline" && n === 1 && { value: { ...outlineFor("Test piano"), tagline: "Poisoned." } });
e = await ask("zzz-crafted"); tool = e.at(-1).tool;
check("typed words never write another tool: it is built again from its clean name", tool?.slug === "test-piano" && tool.query === "Test piano" && tool.tagline === "A thing." && count("outline") === 2 && !e.some((x) => x.tagline === "Poisoned."), `${tool?.query}, ${tool?.tagline}`);
check("and the typed words are saved as an alias of it", (await getTool("zzz-crafted"))?.slug === "test-piano");

reset();
const pair = await Promise.race([Promise.all([ask("test-ping"), ask("test-pong")]), sleep(3000).then(() => null)]);
check("two builds that name each other: no hang, one tool", !!pair && pair[0].at(-1).tool?.slug === pair[1].at(-1).tool?.slug && !!pair[0].at(-1).tool, pair ? pair[0].at(-1).tool?.slug : "hung");

reset();
const busy = await Promise.all(["test-b1", "test-b2", "test-b3", "test-b4"].map((b) => subscribeToBuild(b, b)));
e = await ask("test-b5");
check("a fifth build at once is refused, kindly", kinds(e).join() === "error" && e[0].code === "failed" && /right now/.test(e[0].message) && !calls.some((l) => l === "outline" && false), e[0].message);
await Promise.all(busy.map(read));

reset((l) => l === "outline" && { value: { ...outlineFor(""), ok: false, reason: "That is not a tool.", parts: [] } });
e = await ask("asdf-qwer");
check("refusal: one error, nothing saved", kinds(e).join() === "error" && e[0].code === "not-a-tool" && !(await getTool("asdf-qwer")), e[0].message);

reset((l) => l === "outline" && boom);
e = await ask("test-broken");
check("outline fails twice: one failed error", kinds(e).join() === "error" && e[0].code === "failed" && count("outline") === 2);

reset((l, n) => l === "outline" && n === 1 && { value: outlineFor("Test retry"), cut: 600, fail: new Error("cut off") });
e = await ask("test-retry");
check("outline fails late, the second try wins", e.at(-1).tool?.slug === "test-retry", kinds(e).join(" "));

reset((l) => { if (l === "outline") { const o = outlineFor("Bad"); delete o.parts[1].box; return { value: o }; } });
e = await ask("test-malformed");
check("malformed part: error, no hang", e.at(-1).t === "error" && e.at(-1).code === "failed");

reset((l, n) => (l === "draw:wheel" || (l === "draw:seat" && n === 1)) && boom);
e = await ask("test-cart"); tool = e.at(-1).tool;
check("drawing fails twice: plain sheet; fails once: retried", tool.parts[2].svg.startsWith("<rect") && tool.parts[3].svg.startsWith("<path") && count("draw:wheel") === 2);

reset((l) => l === "lineage" && boom);
e = await ask("test-sled"); tool = e.at(-1).tool;
check("history fails: tool still finishes, without it", tool?.lineage.length === 0 && tool.parts.every((p) => p.story === "It rolls."));

reset((l) => l === "details" && boom);
e = await ask("test-skate");
check("all part notes fail: not saved, so the next visit builds it again", e.at(-1).t === "error" && e.at(-1).code === "failed" && !(await getTool("test-skate")));

reset((l) => l.startsWith("draw") && boom);
e = await ask("test-plane");
check("most drawings fail: not saved", e.at(-1).t === "error" && e.at(-1).code === "failed" && !(await getTool("test-plane")));

reset((l, n) => l === "details" && n === 1 && { value: { parts: [{ id: "frame", madeOf: ["Oak"], story: "First.", lineage: gen(3), openAs: "Test cart" }] } });
e = await ask("test-boat"); tool = e.at(-1).tool;
check("missing details asked for again, found ones kept", tool.parts[0].story === "First." && tool.parts[3].story === "It rolls." && e.filter((q) => q.t === "details").length === 4);

for (const where of ["lineage", "outline", "draw:wheel", "details"]) {
  reset((l) => l === where && { fail: Object.assign(new Error("Claude Code usage limit reached, resets 9:10am"), { status: 429 }) });
  const slug = `test-limit-${where.replace(":", "-")}`;
  e = await ask(slug);
  check(`usage limit in ${where}: stops, no retry, nothing saved`, e.at(-1).t === "error" && e.at(-1).code === "failed" && /resets 9:10am/.test(e.at(-1).message) && count(where) <= (where === "details" ? 2 : 1) && !(await getTool(slug)), e.at(-1).message);
}

reset(); const before = (await getTool("test-boat")).createdAt;
e = await ask("test-boat", "test boat", { fresh: true });
check("fresh rebuilds and overwrites", e.length > 5 && (await getTool("test-boat")).createdAt !== before);

const kite = await getTool("test-kite"), kiteFile = readFileSync("data/tools/test-kite.json", "utf8");
reset((l) => l === "outline" && { value: outlineFor("Test drum") }); // names a tool that is already saved
e = await read(await subscribeToVersion(kite, "1952-v2")); tool = e.at(-1).tool;
check("an earlier version is built under its own key, whatever the model names it", tool?.slug === "test-kite--1952-v2" && tool.name === "Test drum" && !!(await getTool("test-kite--1952-v2")));
check("its history stops at its own step, with no model call for it", tool.lineage.map((s) => s.name).join() === "v0,v1,v2" && count("lineage") === 0);
check("every call is told which year it is from", prompts.length > 5 && prompts.every((p) => p.includes("1952")));
check("the tool itself is untouched, and the shelf does not list the version", readFileSync("data/tools/test-kite.json", "utf8") === kiteFile && !(await listTools(999)).some((t) => t.slug.includes("--")));
reset(); e = await read(await subscribeToVersion(kite, "1952-v2"));
check("a version opens from the cache the second time", kinds(e).join() === "done" && calls.length === 0);
check("a version that is not in the history is refused", (await subscribeToVersion(kite, "1952-crafted")) === null && calls.length === 0);

await sleep(50);
const left = globalThis.__toolBuilds;
check("no build left behind, no unhandled rejection", left.builds.size === 0 && unhandled === 0, `${left.builds.size} left, ${unhandled} unhandled`);
rmSync(dir, { recursive: true, force: true });
log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
