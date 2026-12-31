import "server-only";
import { generateText, Output, streamText } from "ai";
import type { z } from "zod";
import { toolModel } from "./model";

/**
 * How the build pipeline talks to the model: one question, one typed answer.
 * Settings, timeouts and the two failures that must stop a build live here.
 */
export type Question<T> = {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** The build's controller. A spent usage limit aborts the whole build through it. */
  build: AbortController;
  /** Stops only this call. */
  stop?: AbortSignal;
  maxOutputTokens?: number;
};

/** The model declined to answer. Asking again will not help. */
export class ModelRefusal extends Error {}

/** The Claude Code plan is used up (local mode). Every other call would fail too. */
export class UsageLimit extends Error {}

function settings<T>({ system, prompt, schema, build, stop, maxOutputTokens = 8_000 }: Question<T>) {
  return {
    model: toolModel(),
    // Opus always thinks a little; low is what the timings were measured with.
    reasoning: "low" as const,
    system,
    prompt,
    output: Output.object({ schema }),
    maxOutputTokens,
    timeout: 90_000,
    abortSignal: stop ? AbortSignal.any([build.signal, stop]) : build.signal,
  };
}

/** Turn a raw failure into one of ours when it is one the build must not retry. */
function explain(error: unknown, build: AbortController): unknown {
  for (let e = error as { message?: string; status?: number; lastError?: unknown; cause?: unknown } | undefined, i = 0; e && i < 5; i++) {
    if (e.status === 429 && /^Claude Code usage limit reached/.test(e.message ?? "")) {
      const limit = new UsageLimit(e.message);
      build.abort(limit);
      return limit;
    }
    e = (e.lastError ?? e.cause) as typeof e;
  }
  return error;
}

export async function ask<T>(question: Question<T>): Promise<T> {
  try {
    const result = await generateText(settings(question));
    if (result.finishReason === "content-filter") throw new ModelRefusal("declined");
    return result.output as T;
  } catch (error) {
    throw explain(error, question.build);
  }
}

/**
 * The same, with the answer so far handed to `onPartial` as it is written.
 * The last value in a partial may be half written.
 */
export async function askStreaming<T>(question: Question<T>, onPartial: (partial: unknown) => void): Promise<T> {
  let failure: unknown;
  const result = streamText({
    ...settings(question),
    // Stream errors do not throw by themselves. Keep the first: it says more than "no output".
    onError: ({ error }) => {
      failure ??= error;
    },
  });
  try {
    for await (const partial of result.partialOutputStream) onPartial(partial);
    if (failure) throw failure;
    if ((await result.finishReason) === "content-filter") throw new ModelRefusal("declined");
    return (await result.output) as T;
  } catch (error) {
    throw explain(failure ?? error, question.build);
  }
}
