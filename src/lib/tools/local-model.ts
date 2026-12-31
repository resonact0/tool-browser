/**
 * Local AI mode: a language model played by headless Claude Code (`claude -p`)
 * on the developer's own Claude Code login, so a build costs no API money.
 *
 * Same idea as the Resonact app's local AI mode (ADR 0109 there), in one file
 * and with no server in between: each call starts one `claude -p`, with our
 * system prompt in place of Claude Code's, no tools, no settings, no MCP, in an
 * empty temp folder. Structured output uses `--json-schema`, and is streamed
 * token by token (`--include-partial-messages`), so the AI SDK's
 * `partialOutputStream` works here exactly as it does on the real API.
 *
 * It is an AI SDK `LanguageModelV4`, so the pipeline code is the same in every
 * mode: only the `model:` it is handed changes (see model.ts).
 *
 * No project imports and no `server-only` here, so Node can run this file
 * directly in a test script.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";

/**
 * The model Claude Code runs for an app model id: the exact one the API would
 * use ("anthropic/claude-opus-5.6" → "claude-opus-5-6"). `LOCAL_AI_MAX_MODEL`
 * (off unless set, e.g. "sonnet") caps Opus and Fable calls, to stretch the
 * subscription in long test rounds.
 */
export function claudeModel(id: string, max = process.env.LOCAL_AI_MAX_MODEL): string {
  if (max && /opus|fable/i.test(id)) return max;
  const exact = id.replace(/^anthropic\//, "").replaceAll(".", "-");
  return /^claude-[a-z0-9-]+$/.test(exact) ? exact : "haiku";
}

/**
 * The only env vars a run gets: what Claude Code needs to sign in and reach
 * the web. No API key (so it bills the Claude Code login, never an API
 * account) and none of this app's `.env.local`.
 */
const KEEP_ENV =
  /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TERM|TZ|XDG_\w+|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/i;

function runEnv(tmp: string): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP_ENV.test(k)));
  env.TMPDIR = tmp;
  // A model the plan can't run fails the call; Claude Code would otherwise play another one.
  env.CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK = "1";
  // No "@file" attachments (see noMentions).
  env.CLAUDE_CODE_DISABLE_ATTACHMENTS = "1";
  return env as NodeJS.ProcessEnv;
}

/** Thinking can't be turned off on current models, so "none" and "minimal" run at low. */
function effortFor(reasoning: LanguageModelV4CallOptions["reasoning"]): string | undefined {
  if (!reasoning || reasoning === "provider-default") return undefined;
  return reasoning === "none" || reasoning === "minimal" ? "low" : reasoning;
}

/**
 * Claude Code attaches a file to a prompt that names it with "@" ("@/etc/hosts",
 * "@~/notes.txt"), even with every tool off. Our prompts carry words a visitor
 * typed, so that would hand them any file on this machine. Three locks, each
 * enough alone, and scripts/local-safety.mjs checks them against the real
 * Claude Code: attachments are off in the env, Read is denied in the settings,
 * and here a zero-width space after each "@" means nothing reads as a mention.
 * A leading "/" would run a slash command, so that gets one too.
 */
const noMentions = (text: string) => text.replace(/@/g, "@\u200b").replace(/^(\s*)\//, "$1\u200b/");

/** The system prompt, and every other message as plain text. Tools and files are not supported here. */
function render(options: LanguageModelV4CallOptions): { system: string; text: string } {
  if (options.tools?.length) throw new Error("Local Claude Code model: tool calls are not supported.");
  const system: string[] = [];
  const blocks: { role: string; text: string }[] = [];
  for (const m of options.prompt) {
    if (m.role === "system") {
      system.push(m.content);
      continue;
    }
    const parts = m.content as { type: string; text?: string }[];
    if (parts.some((p) => p.type === "file")) throw new Error("Local Claude Code model: files are not supported.");
    const text = parts
      .filter((p) => p.type === "text" && p.text)
      .map((p) => p.text)
      .join("\n");
    if (text) blocks.push({ role: m.role, text });
  }
  const only = blocks.length === 1 && blocks[0].role === "user";
  return {
    system: system.join("\n\n") || "You are a helpful assistant.",
    text: noMentions(only ? blocks[0].text : blocks.map((b) => `[${b.role}]\n${b.text}`).join("\n\n")),
  };
}

/**
 * Claude Code answers a call past the plan's usage limit with plain text
 * ("You've hit your 5-hour limit · resets 9:10am"), not an error.
 */
function limitNotice(text: string | undefined): string | undefined {
  if (!text || text.length > 300 || !/^\s*(you['’]ve hit your (?:[\w-]+ )?limit|claude ai usage limit reached)/i.test(text)) return undefined;
  const resets = /resets ([^·|]+)/.exec(text)?.[1]?.trim();
  return `Claude Code usage limit reached${resets ? `, resets ${resets}` : ""}`;
}

/* A dozen `claude` processes at once is fine, and one build asks for eleven. The rest wait their turn. */
const gate = ((globalThis as { __toolBrowserLocalAiGate?: { active: number; waiting: (() => void)[] } }).__toolBrowserLocalAiGate ??= {
  active: 0,
  waiting: [],
});
const MAX_AT_ONCE = Math.max(1, Number(process.env.LOCAL_AI_CONCURRENCY) || 12);

const stopped = () => Object.assign(new Error("Local Claude Code call was stopped."), { name: "AbortError" });

/** Wait for a free slot. A call stopped while it waits leaves the queue and takes no slot. */
function takeTurn(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(stopped());
  if (gate.active < MAX_AT_ONCE) {
    gate.active++;
    return Promise.resolve();
  }
  return new Promise<void>((go, fail) => {
    const turn = () => {
      signal?.removeEventListener("abort", leave);
      go();
    };
    const leave = () => {
      const at = gate.waiting.indexOf(turn);
      if (at >= 0) gate.waiting.splice(at, 1);
      fail(stopped());
    };
    gate.waiting.push(turn);
    signal?.addEventListener("abort", leave, { once: true });
  });
}

function giveTurn(): void {
  const next = gate.waiting.shift();
  if (next) next();
  else gate.active--;
}

type RawUsage = { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number };

function usage(u: RawUsage = {}): LanguageModelV4Usage {
  const noCache = u.input_tokens ?? 0;
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  const out = u.output_tokens ?? 0;
  return {
    inputTokens: { total: noCache + cacheRead + cacheWrite, noCache, cacheRead, cacheWrite },
    outputTokens: { total: out, text: out, reasoning: undefined },
  };
}

/** One line of `claude -p --output-format stream-json`, loosely typed. */
type Line = {
  type?: string;
  event?: {
    type?: string;
    content_block?: { type?: string; name?: string };
    delta?: { type?: string; partial_json?: string; text?: string };
  };
  message?: { content?: { type?: string; text?: string }[] };
  is_error?: boolean;
  result?: string;
  subtype?: string;
  stop_reason?: string;
  structured_output?: unknown;
  usage?: RawUsage;
  total_cost_usd?: number;
};

type Outcome = { text: string; structured: unknown; usage: LanguageModelV4Usage; stopReason?: string; rewritten: boolean };

/**
 * One `claude -p` call. `onPiece` gets the answer as it is written: pieces of
 * the JSON for a structured call, pieces of text otherwise.
 */
async function run(modelId: string, options: LanguageModelV4CallOptions, onPiece?: (piece: string) => void): Promise<Outcome> {
  const { system, text } = render(options);
  const json = options.responseFormat?.type === "json" ? options.responseFormat : null;
  // Claude Code takes a plain JSON Schema; the `$schema` line zod adds is not part of it.
  const schema = json ? (({ $schema: _drop, ...rest }) => rest)((json.schema ?? { type: "object" }) as Record<string, unknown>) : null;
  const model = claudeModel(modelId);
  const effort = effortFor(options.reasoning);

  await takeTurn(options.abortSignal);
  const dir = path.join(tmpdir(), "tool-browser-local-ai", randomUUID());
  const started = Date.now();
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const args = [
      "-p",
      "--no-session-persistence",
      // No user, project or local settings load: no CLAUDE.md, plugins, hooks or MCP servers.
      "--setting-sources",
      "",
      "--strict-mcp-config",
      "--model",
      model,
      ...(effort ? ["--effort", effort] : []),
      // Replaces Claude Code's own system prompt, so the model sees ours alone.
      "--system-prompt",
      system,
      // No tools at all: the typed tool name is untrusted text, and this call can only write an answer.
      "--tools",
      "",
      ...(schema ? ["--json-schema", JSON.stringify(schema)] : []),
      // A flagged request ends as a refusal, as on the API; by default Claude Code re-runs it on another model.
      // Read is denied so nothing on disk can be pulled into the prompt (see noMentions).
      "--settings",
      JSON.stringify({ switchModelsOnFlag: false, permissions: { deny: ["Read"] } }),
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
    ];
    const child = spawn("claude", args, { cwd: dir, env: runEnv(dir), stdio: ["pipe", "pipe", "pipe"] });
    const abort = () => {
      child.kill("SIGTERM");
      // A process that ignores the polite stop must not keep its slot.
      setTimeout(() => child.kill("SIGKILL"), 3000).unref();
    };
    if (options.abortSignal?.aborted) abort();
    options.abortSignal?.addEventListener("abort", abort, { once: true });
    // A process that exits before it has read the prompt closes the pipe: that is reported below, not thrown here.
    child.stdin.on("error", () => {});
    child.stdin.end(text);

    let result: Line | undefined;
    let limit: string | undefined;
    let structuredBlocks = 0;
    let streaming = false;
    const texts: string[] = [];

    const read = (l: Line) => {
      if (l.type === "stream_event" && l.event) {
        const ev = l.event;
        if (ev.type === "content_block_start") {
          const isAnswer = schema ? ev.content_block?.type === "tool_use" && ev.content_block.name === "StructuredOutput" : ev.content_block?.type === "text";
          if (isAnswer && schema) structuredBlocks++;
          // Only the first structured answer is streamed. A second one means Claude Code asked the model to redo it.
          streaming = isAnswer && (!schema || structuredBlocks === 1);
        } else if (ev.type === "content_block_delta" && streaming) {
          const piece = schema ? ev.delta?.partial_json : ev.delta?.text;
          if (piece) onPiece?.(piece);
        } else if (ev.type === "content_block_stop") streaming = false;
        return;
      }
      if (l.type === "assistant") {
        for (const b of l.message?.content ?? []) {
          if (b.type !== "text" || !b.text) continue;
          limit ??= limitNotice(b.text);
          texts.push(b.text);
        }
        return;
      }
      if (l.type === "result") {
        result = l;
        limit ??= limitNotice(l.result);
      }
    };

    let buf = "";
    // Decoded by the stream, so a character split across two chunks stays whole.
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          read(JSON.parse(line) as Line);
        } catch {
          // A line that isn't JSON (a warning) is skipped.
        }
      }
    });
    let err = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c: string) => (err = (err + c).slice(-1200)));

    const code = await new Promise<number>((done) => {
      child.on("error", (e) => {
        err = `${err}\n${String(e)}`;
        done(127);
      });
      child.on("close", (c) => done(c ?? 1));
    });
    options.abortSignal?.removeEventListener("abort", abort);

    const final = result as Line | undefined;
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (options.abortSignal?.aborted) throw stopped();
    if (limit) throw Object.assign(new Error(limit), { status: 429 });
    if (code === 127 && !final) throw new Error(`Could not start Claude Code. Is the \`claude\` command installed and signed in? ${err.trim().slice(-200)}`);
    if (!final) throw new Error(`Claude Code failed (exit ${code}): ${err.trim().slice(0, 300) || "no result"}`);
    // The model declined. That is an answer, not a failure: the caller must not ask again.
    if (final.stop_reason === "refusal") return { text: "", structured: null, usage: usage(final.usage), stopReason: "refusal", rewritten: false };
    if (final.is_error) throw new Error(`Claude Code failed (${final.subtype ?? `exit ${code}`}): ${(final.result ?? err.trim()).slice(0, 300) || "no result"}`);
    if (schema && final.structured_output == null) throw new Error("Claude Code returned no structured output.");

    // One short line per call. Never the prompt. The cost is the list price; the plan is what pays.
    console.log(`[local-ai] ${model}${effort ? ` ${effort}` : ""}${schema ? " json" : ""} ${seconds}s, ${final.usage?.output_tokens ?? "?"} out tokens, list $${(final.total_cost_usd ?? 0).toFixed(3)}`);
    return {
      text: final.result ?? texts.join("\n"),
      structured: final.structured_output,
      usage: usage(final.usage),
      stopReason: final.stop_reason,
      rewritten: structuredBlocks > 1,
    };
  } finally {
    giveTurn();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A model that asks the local Claude Code. Give it the same id the API would get, e.g. "anthropic/claude-opus-5.6". */
export function claudeCodeModel(modelId: string): LanguageModelV4 {
  return {
    specificationVersion: "v4",
    provider: "claude-code-local",
    modelId,
    supportedUrls: {},

    async doGenerate(options): Promise<LanguageModelV4GenerateResult> {
      const out = await run(modelId, options);
      const refused = out.stopReason === "refusal";
      const answer = refused ? "" : options.responseFormat?.type === "json" ? JSON.stringify(out.structured) : out.text;
      return {
        content: [{ type: "text", text: answer }],
        finishReason: { unified: refused ? "content-filter" : "stop", raw: out.stopReason ?? "end_turn" },
        usage: out.usage,
        warnings: [],
      };
    },

    async doStream(options) {
      const wantsJson = options.responseFormat?.type === "json";
      // The reader can walk away early (the caller saw enough, or the request ended): stop Claude Code too.
      const left = new AbortController();
      const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, left.signal]) : left.signal;
      let live = true;
      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        start(ctrl) {
          const send = (part: LanguageModelV4StreamPart) => {
            if (!live) return;
            try {
              ctrl.enqueue(part);
            } catch {
              live = false;
            }
          };
          send({ type: "stream-start", warnings: [] });
          let open = false;
          const push = (piece: string) => {
            if (!open) {
              send({ type: "text-start", id: "t0" });
              open = true;
            }
            send({ type: "text-delta", id: "t0", delta: piece });
          };
          void (async () => {
            try {
              const out = await run(modelId, { ...options, abortSignal }, push);
              // What was streamed is a first draft Claude Code then had redone: it can't be taken back, so fail and let the caller retry.
              if (wantsJson && out.rewritten) throw new Error("Claude Code rewrote its structured answer mid-stream.");
              const refused = out.stopReason === "refusal";
              // Nothing streamed (an older Claude Code): send the whole answer at once.
              if (!open && !refused) push(wantsJson ? JSON.stringify(out.structured) : out.text);
              if (open) send({ type: "text-end", id: "t0" });
              send({ type: "finish", usage: out.usage, finishReason: { unified: refused ? "content-filter" : "stop", raw: out.stopReason ?? "end_turn" } });
            } catch (error) {
              send({ type: "error", error });
            }
            if (!live) return;
            live = false;
            try {
              ctrl.close();
            } catch {
              // Already closed by the reader.
            }
          })();
        },
        cancel() {
          live = false;
          left.abort();
        },
      });
      return { stream };
    },
  };
}
