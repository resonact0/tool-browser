import "server-only";
import type { LanguageModel } from "ai";
import { claudeCodeModel } from "./local-model";

/**
 * The one place that decides who plays the model. Every call in the build
 * pipeline asks `toolModel()` and uses the AI SDK as usual.
 *
 * Out of the box that is headless Claude Code on this machine's own login
 * (local-model.ts). To use another provider, return any AI SDK language model
 * from `toolModel()`: nothing else needs to change.
 */

/** The model every call asks for, written "provider/model". Claude Code runs it as "claude-opus-5-6". */
export const TOOL_MODEL_ID = process.env.TOOL_MODEL || "anthropic/claude-opus-5.6";

export function toolModel(): LanguageModel {
  return claudeCodeModel(TOOL_MODEL_ID);
}
