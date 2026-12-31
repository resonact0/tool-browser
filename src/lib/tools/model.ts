import "server-only";
import type { LanguageModel } from "ai";
import { claudeCodeModel } from "./local-model";

/**
 * The one place that decides who plays the model. Every call in the build
 * pipeline asks `toolModel()` and uses the AI SDK as usual; nothing else knows
 * which mode is on.
 *
 *   local    Headless Claude Code on this machine's Claude Code login
 *            (local-model.ts). No API key, no API bill. The default while
 *            developing.
 *   gateway  The paid API through the Vercel AI Gateway (AI_GATEWAY_API_KEY).
 *            What a deployed app uses today.
 *
 * Next step, not built yet: a `console` mode that calls the Claude API with a
 * Claude Console key. It goes here as one more branch.
 *
 * When this moves into the Resonact app, delete this file and call the app's
 * `getLanguageModel()`: it already makes the same choice (ADR 0109 there).
 */
export type AiMode = "local" | "gateway";

/** The model every call asks for, in Gateway form. Local mode runs the same model ("claude-opus-5-6"). */
export const TOOL_MODEL_ID = process.env.TOOL_MODEL || "anthropic/claude-opus-5.6";

/** Local mode needs Claude Code on the machine, so a deployed app can never get it. */
export function aiMode(): AiMode {
  const deployed = process.env.NODE_ENV === "production" || !!process.env.VERCEL;
  if (deployed || process.env.TOOL_AI === "gateway") return "gateway";
  return "local";
}

export function toolModel(): LanguageModel {
  return aiMode() === "local" ? claudeCodeModel(TOOL_MODEL_ID) : TOOL_MODEL_ID;
}
