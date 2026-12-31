import "server-only";
import { ask, askStreaming, ModelRefusal, UsageLimit } from "./ask";
import { TOOL_MODEL_ID } from "./model";
import {
  DETAILS_SYSTEM, detailsPrompt, detailsSchema,
  DRAW_SYSTEM, drawingSchema, drawPrompt,
  LINEAGE_SYSTEM, lineagePrompt, lineageSchema,
  OUTLINE_SYSTEM, outlinePartSchema, outlinePrompt, outlineSchema, partDetailsSchema,
  type Plan, type PlanPart, versionPrompt,
} from "./prompts";
import { sanitizeSvg } from "./sanitize";
import { queryFor, toSlug, versionKey, versionSlug } from "./slug";
import { getTool, saveAlias, saveTool } from "./store";
import type { Box, BuildEvent, Generation, Part, Tool, ToolKind } from "./types";

/**
 * Takes a tool apart, once, and streams it to everyone who is watching.
 *
 * A build belongs to its slug, not to the request that started it: it keeps
 * going when the browser leaves, and anyone who arrives meanwhile gets the
 * events so far and then the rest live.
 */

type Listener = (event: BuildEvent) => void;

/** One step in the history of a saved tool. */
type Version = { of: Tool; step: Generation };

type Build = {
  slug: string;
  /**
   * True for a build that another one handed over to, by its clean name. It
   * makes and saves the tool under its own slug, whatever the model calls it.
   */
  settled: boolean;
  /** Set when this takes apart an earlier version of a saved tool. */
  version: Version | null;
  /** The slug this build is handing over to: its outline named a tool that goes by another name. */
  handoff: string | null;
  log: BuildEvent[];
  listeners: Set<Listener>;
};

/**
 * Running builds by slug. A build only ever saves a tool under its own slug,
 * and its slug holds every word the model was shown as the tool's name. So a
 * crafted name can only write the page at its own crafted address, never the
 * page of "iphone". When the outline says the tool goes by another name
 * ("bike" is "Bicycle"), the build hands over to the build of that slug, which
 * starts from the clean name alone, and saves itself as an alias.
 * On globalThis so dev hot reload does not lose running builds.
 */
const running = ((globalThis as { __toolBuilds?: { builds: Map<string, Build> } }).__toolBuilds ??= { builds: new Map() });

/** New builds are refused above this many at once. Each one is about eleven model calls. */
const MAX_BUILDS = 4;

const FAILED_MESSAGE = "We could not take this one apart just now. Please try again.";
const BUSY_MESSAGE = "We are taking a few other tools apart right now. Please try again in a minute.";
const REFUSED_MESSAGE = "We can't take that one apart. Try the name of a tool, an app or a website.";

const limitMessage = (limit: UsageLimit) => {
  const resets = /resets (.+)$/.exec(limit.message)?.[1];
  return `The Claude Code plan's usage limit was reached.${resets ? ` It resets ${resets}.` : ""} Please try again after that.`;
};

const isLast = (e: BuildEvent) => e.t === "done" || e.t === "error";

/**
 * The same, for an earlier version of a saved tool. The version must be a step
 * in that tool's saved history, so nothing from the request reaches the model.
 * Null when there is no such step.
 */
export async function subscribeToVersion(of: Tool, key: string, options: { fresh?: boolean } = {}) {
  const step = of.lineage.find((s) => versionKey(s) === key);
  return step ? subscribeToBuild(versionSlug(of.slug, key), step.name, { ...options, version: { of, step } }) : null;
}

/** NDJSON for one visitor: the finished tool if we have it, otherwise the running build (started if needed). */
export async function subscribeToBuild(
  slug: string,
  query: string,
  { fresh = false, version = null }: { fresh?: boolean; version?: Version | null } = {},
): Promise<ReadableStream<Uint8Array>> {
  if (!fresh && !running.builds.has(slug)) {
    const tool = await getTool(slug);
    if (tool) return streamOf((send) => (send({ t: "done", tool }), () => {}));
  }
  // Nothing below awaits, so two requests at once cannot both start a build.
  const existing = running.builds.get(slug);
  if (!existing && running.builds.size >= MAX_BUILDS) {
    return streamOf((send) => (send({ t: "error", code: "failed", message: BUSY_MESSAGE }), () => {}));
  }
  const build = existing ?? startBuild(slug, query, fresh, !!version, version);
  return streamOf((send) => follow(build, send));
}

function streamOf(attach: (send: Listener) => () => void): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let detach = () => {};
  let closed = false;
  return new ReadableStream({
    start(controller) {
      detach = attach((event) => {
        if (closed) return;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        if (isLast(event)) {
          closed = true;
          controller.close();
        }
      });
    },
    cancel() {
      closed = true;
      detach();
    },
  });
}

/** Replay what has happened, then listen for the rest. Returns how to stop listening. */
function follow(build: Build, listener: Listener): () => void {
  for (const event of build.log) listener(event);
  build.listeners.add(listener);
  return () => build.listeners.delete(listener);
}

function emit(build: Build, event: BuildEvent) {
  build.log.push(event);
  for (const listener of [...build.listeners]) listener(event);
}

function startBuild(slug: string, query: string, fresh: boolean, settled: boolean, version: Version | null = null): Build {
  const build: Build = { slug, settled, version, handoff: null, log: [], listeners: new Set() };
  running.builds.set(slug, build);
  console.log(`[tools] build start ${slug}${fresh ? " (fresh)" : ""}`);

  const started = Date.now();
  const abort = new AbortController();
  void run(build, query, fresh, started, abort)
    .catch((error): BuildEvent => {
      if (error instanceof ModelRefusal) return { t: "error", code: "not-a-tool", message: REFUSED_MESSAGE };
      const limit = abort.signal.reason;
      if (limit instanceof UsageLimit) return { t: "error", code: "failed", message: limitMessage(limit) };
      console.error(`[tools] build failed ${slug}:`, error);
      return { t: "error", code: "failed", message: FAILED_MESSAGE };
    })
    .then((last) => {
      abort.abort(); // stop any call nobody needs any more
      // Free the slug before the last event, so a retry sent on "error" starts clean.
      running.builds.delete(slug);
      const what = last.t === "done" ? `done ${last.tool.slug}, ${last.tool.parts.length} parts` : last.t === "error" ? last.code : last.t;
      console.log(`[tools] build end ${slug}: ${what} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      emit(build, last);
    });
  return build;
}

/** The whole build. Resolves with the last event to send. */
async function run(build: Build, query: string, fresh: boolean, started: number, abort: AbortController): Promise<BuildEvent> {
  const { slug } = build;
  const { signal } = abort;
  // A build of the same tool may have finished while this request was on its way in.
  const ready = fresh ? null : await getTool(slug);
  if (ready) return { t: "done", tool: ready };

  // A version's history is already known: the saved steps up to and including its own.
  const { version } = build;
  const lineage = version
    ? Promise.resolve(version.of.lineage.slice(0, version.of.lineage.indexOf(version.step) + 1))
    : twice("lineage", signal, () =>
        ask({ system: LINEAGE_SYSTEM, prompt: lineagePrompt(query), schema: lineageSchema, build: abort }),
      ).then((r) => cleanLineage(r.lineage, 7), () => [] as Generation[]);

  let outline: Outline;
  try {
    outline = await readOutline(build, query, fresh, abort);
  } catch (error) {
    if (signal.aborted || error instanceof ModelRefusal) throw error;
    console.warn(`[tools] ${slug} outline failed, trying again: ${message(error)}`);
    // Start the story over. Part events carry their index, so a live screen overwrites the old ones.
    build.log = [];
    outline = await readOutline(build, query, fresh, abort);
  }

  if (outline.t === "refused") return { t: "error", code: "not-a-tool", message: outline.reason };
  if (outline.t === "cached") {
    await saveAlias(slug, outline.tool.slug);
    return { t: "done", tool: outline.tool };
  }
  if (outline.t === "same-as") {
    abort.abort(); // the other build writes the history
    // No await between the lookup and the start, so two spellings cannot both start it.
    const target = running.builds.get(outline.slug) ?? startBuild(outline.slug, outline.name, fresh, true);
    console.log(`[tools] ${slug} is ${outline.slug}: handing over`);
    const last = await new Promise<BuildEvent>((resolve) => {
      follow(target, (event) => (isLast(event) ? resolve(event) : emit(build, event)));
    });
    if (last.t === "done") await saveAlias(slug, last.tool.slug);
    return last;
  }

  const { plan } = outline;
  console.log(`[tools] ${slug} outline: ${plan.name}, ${plan.parts.length} parts at ${((Date.now() - started) / 1000).toFixed(1)}s`);
  // The list is complete: the page can number the parts and stop expecting more.
  emit(build, { t: "meta", count: plan.parts.length });

  const [steps, drawn, details] = await Promise.all([
    lineage.then((value) => {
      if (value.length) emit(build, { t: "lineage", lineage: value });
      return value;
    }),
    Promise.all(
      plan.parts.map(async (part) => {
        const drawing = await drawPart(plan, part, abort);
        emit(build, { t: "svg", id: part.id, svg: drawing.svg });
        return drawing;
      }),
    ),
    writeDetails(plan, slug, abort, (id, d) => emit(build, { t: "details", id, ...d })),
  ]);

  signal.throwIfAborted(); // never save a tool that a usage limit cut short
  // A saved tool is never built again, so one that mostly failed (an outage, a rate limit) must not be saved.
  const blanks = drawn.filter((d) => d.blank).length;
  if (blanks > plan.parts.length / 3 || details.size < plan.parts.length / 2) {
    throw new Error(`Too much failed to save it: ${blanks} blank drawings, notes for ${details.size} of ${plan.parts.length} parts`);
  }
  const tool: Tool = {
    v: 1,
    slug,
    query,
    name: plan.name,
    tagline: plan.tagline,
    kind: plan.kind,
    view: plan.view,
    canvas: plan.canvas,
    parts: plan.parts.map(({ id, name, role, box }, i): Part => ({
      id, name, role, box,
      svg: drawn[i].svg,
      ...(details.get(id) ?? { madeOf: [], story: "", lineage: [], openAs: null }),
    })),
    lineage: steps,
    createdAt: new Date().toISOString(),
    model: TOOL_MODEL_ID,
    ms: Date.now() - started,
  };
  await saveTool(tool);
  return { t: "done", tool };
}

// ── Outline ────────────────────────────────────────────────────────────────

type Outline =
  | { t: "plan"; plan: Plan }
  | { t: "refused"; reason: string }
  /** The tool goes by another name that is already built. */
  | { t: "cached"; tool: Tool }
  /** The tool goes by another name: the build of that slug makes it, from `name` alone. */
  | { t: "same-as"; slug: string; name: string };

/** True when the build of `slug`, or one it hands over to, is waiting for `own`. */
function leadsBackTo(own: string, slug: string): boolean {
  for (let next: string | null = slug, hops = 0; next; hops++) {
    if (next === own || hops > 8) return true;
    next = running.builds.get(next)?.handoff ?? null;
  }
  return false;
}

const FIELDS = ["ok", "reason", "name", "tagline", "kind", "view", "canvas", "parts"] as const;

/**
 * Stream the outline, sending each field and part on as soon as it is whole.
 * A field is whole once a later field has started; a part, once the next part has.
 */
async function readOutline(build: Build, query: string, fresh: boolean, abort: AbortController): Promise<Outline> {
  const stop = new AbortController();
  const plan: Plan = { name: "", tagline: "", kind: "physical", view: "front", canvas: { w: 400, h: 400 }, parts: [], year: build.version?.step.year };
  const seen = new Set<string>();
  const ids = new Set<string>();
  let scale = 1;
  let early: Outline | null = null;
  /** Set the moment this build decides to hand over. Nothing more is read from the outline. */
  let leaving = false;
  let broken: unknown = null;
  let lookup: Promise<unknown> = Promise.resolve();

  const finishEarly = (outcome: Outline) => {
    early ??= outcome;
    stop.abort();
  };

  const nameIt = (name: string) => {
    plan.name = name;
    const named = toSlug(name);
    if (!named || named === build.slug || build.settled) return;
    // Two builds that each name the other would wait for ever: the second to ask keeps its own slug.
    if (leadsBackTo(build.slug, named)) {
      build.settled = true;
      return;
    }
    // It goes by another name. What was typed here never writes that tool (see `running`).
    build.handoff = named;
    leaving = true;
    stop.abort();
    lookup = (fresh ? Promise.resolve(null) : getTool(named)).then((tool) => {
      early ??= tool ? { t: "cached", tool } : { t: "same-as", slug: named, name: queryFor(named, name) };
    });
  };

  const read = (partial: unknown, ended: boolean) => {
    if (early || leaving || !partial || typeof partial !== "object") return;
    const o = partial as Record<string, unknown>;
    const whole = (field: (typeof FIELDS)[number]) =>
      !seen.has(field) &&
      o[field] !== undefined &&
      (ended || FIELDS.slice(FIELDS.indexOf(field) + 1).some((later) => o[later] !== undefined)) &&
      !!seen.add(field);

    if (whole("reason") && o.ok === false) {
      return finishEarly({ t: "refused", reason: plain(o.reason) || REFUSED_MESSAGE });
    }
    const meta: Extract<BuildEvent, { t: "meta" }> = { t: "meta" };
    if (whole("name")) {
      nameIt(plain(o.name) || query);
      if (leaving) return;
      meta.name = plan.name;
    }
    if (whole("tagline")) meta.tagline = plan.tagline = plain(o.tagline);
    if (whole("kind")) meta.kind = plan.kind = pick<ToolKind>(o.kind, ["physical", "software", "service"]);
    if (whole("view")) meta.view = plan.view = pick<Tool["view"]>(o.view, ["front", "side", "top"]);
    if (whole("canvas")) {
      ({ canvas: plan.canvas, scale } = fitCanvas(o.canvas));
      meta.canvas = plan.canvas;
    }
    if (Object.keys(meta).length > 1) emit(build, meta);

    const parts = Array.isArray(o.parts) ? o.parts : [];
    const ready = Math.min(ended ? parts.length : parts.length - 1, MAX_PARTS);
    for (let i = plan.parts.length; i < ready; i++) {
      const parsed = outlinePartSchema.safeParse(parts[i]);
      if (!parsed.success) throw new Error(`Outline part ${i} is malformed`);
      const part = normalizePart(parsed.data, plan.canvas, scale, ids);
      plan.parts.push(part);
      const { id, name, role, box } = part;
      emit(build, { t: "part", index: i, part: { id, name, role, box } });
    }
  };

  try {
    const full = await askStreaming(
      { system: OUTLINE_SYSTEM, prompt: build.version ? versionPrompt(build.version.of.name, build.version.step) : outlinePrompt(query), schema: outlineSchema, build: abort, stop: stop.signal },
      (partial) => read(partial, false),
    );
    read(full, true);
  } catch (error) {
    broken = error ?? new Error("The outline failed");
    stop.abort(); // a malformed part must not leave the call running
  }
  await lookup;
  if (early) return early;
  if (broken) throw broken;
  if (plan.parts.length < MIN_PARTS) throw new Error(`Outline has only ${plan.parts.length} parts`);
  return { t: "plan", plan };
}

const MIN_PARTS = 3;
const MAX_PARTS = 10;
const LONGEST_SIDE = 400;

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const pick = <T extends string>(v: unknown, allowed: T[]): T => (allowed.includes(v as T) ? (v as T) : allowed[0]);

/** Scale the canvas so its longest side is 400. Boxes are multiplied by the same `scale`. */
function fitCanvas(raw: unknown): { canvas: Tool["canvas"]; scale: number } {
  const { w, h } = (raw ?? {}) as { w?: number; h?: number };
  if (!w || !h || !(w > 0) || !(h > 0)) return { canvas: { w: LONGEST_SIDE, h: 300 }, scale: 1 };
  const scale = LONGEST_SIDE / Math.max(w, h);
  return { canvas: { w: Math.max(40, Math.round(w * scale)), h: Math.max(40, Math.round(h * scale)) }, scale };
}

function normalizePart(raw: PlanPart, canvas: Tool["canvas"], scale: number, ids: Set<string>): PlanPart {
  const name = plain(raw.name) || "Part";
  const base = toSlug(raw.id) || toSlug(name) || "part";
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
  ids.add(id);
  const x = clamp(raw.box.x * scale, 0, canvas.w - 4);
  const y = clamp(raw.box.y * scale, 0, canvas.h - 4);
  const box: Box = {
    x: round1(x),
    y: round1(y),
    w: round1(clamp((raw.box.x + raw.box.w) * scale - x, 4, canvas.w - x)),
    h: round1(clamp((raw.box.y + raw.box.h) * scale - y, 4, canvas.h - y)),
  };
  return { id, name, role: plain(raw.role), box, look: plain(raw.look) };
}

// ── Drawings and details ───────────────────────────────────────────────────

/** One part's drawing. `blank` when it could not be drawn and a plain sheet stands in. */
async function drawPart(plan: Plan, part: PlanPart, build: AbortController): Promise<{ svg: string; blank: boolean }> {
  try {
    const svg = await twice(`draw:${part.id}`, build.signal, async () => {
      const { svg } = await ask({ system: DRAW_SYSTEM, prompt: drawPrompt(plan, part), schema: drawingSchema, build });
      const clean = sanitizeSvg(svg);
      if (!clean) throw new Error("Nothing drawable in the answer");
      return clean;
    });
    return { svg, blank: false };
  } catch (error) {
    if (build.signal.aborted) throw error;
    // Still a tool you can use when one part is missing: a plain sheet of paper where it belongs.
    const { x, y, w, h } = part.box;
    const svg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(6, w / 2, h / 2)}" fill="#eeecdf" stroke="#2f3320" stroke-width="1.5" stroke-linejoin="round"/>`;
    return { svg, blank: true };
  }
}

type Details = Pick<Part, "madeOf" | "story" | "lineage" | "openAs">;

/**
 * Two streamed calls, half the parts each, sent on part by part: together they
 * take about as long as the slowest drawing. A second try covers missing parts only.
 */
async function writeDetails(
  plan: Plan,
  slug: string,
  build: AbortController,
  onDetails: (id: string, details: Details) => void,
): Promise<Map<string, Details>> {
  const found = new Map<string, Details>();
  const wanted = new Set(plan.parts.map((p) => p.id));

  const read = (partial: unknown, ended: boolean) => {
    const list = (partial as { parts?: unknown[] } | null)?.parts;
    if (!Array.isArray(list)) return;
    for (const raw of ended ? list : list.slice(0, -1)) {
      const parsed = partDetailsSchema.safeParse(raw);
      if (!parsed.success) continue;
      const { id, madeOf, story, lineage, openAs } = parsed.data;
      if (!wanted.has(id) || found.has(id)) continue;
      const as = plain(openAs);
      const details: Details = {
        madeOf: madeOf.map(plain).filter(Boolean).slice(0, 5),
        story: plain(story),
        lineage: cleanLineage(lineage, 5),
        openAs: as && toSlug(as) && toSlug(as) !== slug ? as : null, // never a link to the page you are on
      };
      found.set(id, details);
      onDetails(id, details);
    }
  };

  const half = Math.ceil(plan.parts.length / 2);
  const write = (group: PlanPart[]) => twice("details", build.signal, async () => {
    const missing = group.filter((p) => !found.has(p.id));
    const full = await askStreaming(
      { system: DETAILS_SYSTEM, prompt: detailsPrompt(plan, missing), schema: detailsSchema, build, maxOutputTokens: 12_000 },
      (partial) => read(partial, false),
    );
    read(full, true);
    const left = group.filter((p) => !found.has(p.id));
    if (left.length) throw new Error(`No details for ${left.map((p) => p.id).join(", ")}`);
  }).catch(() => {});
  await Promise.all([write(plan.parts.slice(0, half)), write(plan.parts.slice(half))]);
  return found;
}

// ── Small helpers ──────────────────────────────────────────────────────────

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** Run it; if it fails, run it once more. A refusal or a cancelled build is not retried. */
async function twice<T>(label: string, signal: AbortSignal, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (signal.aborted || error instanceof ModelRefusal) throw error;
    console.warn(`[tools] ${label} failed, trying again: ${message(error)}`);
  }
  try {
    return await call();
  } catch (error) {
    if (!signal.aborted) console.warn(`[tools] ${label} failed twice, going on without it: ${message(error)}`);
    throw error;
  }
}

/** One line of text, with the em dashes the model was asked not to write turned into commas. */
function plain(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim() : "";
}

function cleanLineage(steps: Generation[], max: number): Generation[] {
  return steps
    .map((s) => ({ year: plain(s.year), name: plain(s.name), change: plain(s.change) }))
    .filter((s) => s.name && s.change)
    .slice(-max);
}
