"use client";

import { useCallback, useEffect, useReducer, useState } from "react";
import type { BuildEvent, PartDraft, Tool, ToolDraft } from "@/lib/tools/types";

export type BuildError = { code: "not-a-tool" | "failed"; message: string };

type State = {
  draft: ToolDraft;
  /** Set once the build is finished: the full tool, exactly as it was saved. */
  tool: Tool | null;
  status: "building" | "done" | "error";
  error: BuildError | null;
  startedAt: number;
  elapsedMs: number;
  /** True when we saw it being built, so a plain cache hit stays quiet. */
  watched: boolean;
};

type Action = { type: "start"; slug: string; query: string } | { type: "event"; event: BuildEvent };

function start(slug: string, query: string): State {
  return {
    draft: { slug, query, parts: [] },
    tool: null,
    status: "building",
    error: null,
    startedAt: Date.now(),
    elapsedMs: 0,
    watched: false,
  };
}

function patchPart(draft: ToolDraft, id: string, patch: Partial<PartDraft>): ToolDraft {
  return { ...draft, parts: draft.parts.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

function applyEvent(state: State, e: BuildEvent): State {
  const next = { ...state, elapsedMs: Date.now() - state.startedAt, watched: true };
  const { draft } = state;
  switch (e.t) {
    case "meta": {
      const { t: _t, ...rest } = e;
      const known = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null));
      return { ...next, draft: { ...draft, ...known } };
    }
    case "part": {
      // Parts come back to front, in order. If the server starts its list over, so do we.
      const { index, part } = e;
      if (draft.parts[index]?.id === part.id) return { ...next, draft: patchPart(draft, part.id, part) };
      const kept = draft.parts.slice(0, index).filter((p) => p.id !== part.id);
      return { ...next, draft: { ...draft, parts: [...kept, part] } };
    }
    case "lineage":
      return { ...next, draft: { ...draft, lineage: e.lineage } };
    case "svg":
      return { ...next, draft: patchPart(draft, e.id, { svg: e.svg }) };
    case "details": {
      const { t: _t, id, ...details } = e;
      return { ...next, draft: patchPart(draft, id, details) };
    }
    case "done":
      return { ...next, draft: e.tool, tool: e.tool, status: "done", watched: state.watched };
    case "error":
      return { ...next, status: "error", error: { code: e.code, message: e.message } };
    default:
      return state;
  }
}

function reducer(state: State, a: Action): State {
  return a.type === "start" ? start(a.slug, a.query) : applyEvent(state, a.event);
}

/** Read newline-delimited JSON as it arrives. A line may be split across chunks. */
async function readLines(body: ReadableStream<Uint8Array>, onEvent: (e: BuildEvent) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  const take = (line: string) => {
    if (!line.trim()) return;
    let event: BuildEvent;
    try {
      event = JSON.parse(line) as BuildEvent;
    } catch {
      return; // One bad line must not stop the build.
    }
    onEvent(event);
  };
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    lines.forEach(take);
    if (done) break;
  }
  take(rest);
}

/**
 * Follows a live build. Pass null when the tool is already in hand.
 * Leaving the page stops listening, not the build: coming back rejoins it.
 */
export function useToolBuild(job: { slug: string; query: string; url: string } | null) {
  const slug = job?.slug ?? "";
  const query = job?.query ?? "";
  const url = job?.url ?? "";
  const [attempt, setAttempt] = useState(0);
  const [state, dispatch] = useReducer(reducer, null, () => start(slug, query));

  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    let settled = false;
    const send = (event: BuildEvent) => {
      if (abort.signal.aborted || settled) return;
      settled = event.t === "done" || event.t === "error";
      dispatch({ type: "event", event });
    };
    const lost = (message: string) => send({ t: "error", code: "failed", message });

    dispatch({ type: "start", slug, query });
    fetch(url, { signal: abort.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.body) throw new Error("empty");
        await readLines(res.body, send);
        lost("The connection closed before this was finished.");
      })
      .catch(() => lost("We lost the connection. Check your internet and try again."));
    return () => abort.abort();
  }, [url, slug, query, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const listed = state.draft.parts.length;
  const drawn = state.draft.parts.filter((p) => p.svg).length;
  const written = state.draft.parts.filter((p) => p.story).length;
  return { ...state, counts: { listed, drawn, written }, retry };
}
