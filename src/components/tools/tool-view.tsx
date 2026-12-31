"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { splitSlug, toolPath, versionKey } from "@/lib/tools/slug";
import type { Tool, ToolDraft } from "@/lib/tools/types";
import { BuildErrorView, BuildStatus, BuildStopped } from "./build-status";
import { Inspector } from "./inspector";
import { PartChips } from "./part-chips";
import { Stage } from "./stage";
import { TopBar } from "./top-bar";
import { useToolBuild } from "./use-tool-build";
import { VersionRail, type VersionsOf } from "./version-rail";
import "./shell.css";

type From = { slug: string; name: string } | null;

/** The part named in the address, if any. A stray "%" there must not break the page. */
function hashId(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

type ToolViewProps = {
  /** The tool whose earlier versions are listed on the left. Missing while that tool is itself being built. */
  versionsOf?: VersionsOf;
} & (
  /** Already saved: complete in the server HTML. */
  | { initial: Tool; from?: From; saved?: string[] }
  /** Never built: the client starts the build and follows it. */
  | { initial?: undefined; slug: string; query: string; api: string; from?: From; saved?: undefined }
);

export function ToolView(props: ToolViewProps) {
  const { initial, from } = props;
  const build = useToolBuild(initial ? null : { slug: props.slug, query: props.query, url: props.api });
  const tool: ToolDraft = initial ?? build.draft;
  const status = initial ? "done" : build.status;
  const building = status === "building";
  const settled = initial ?? build.tool;
  const { version } = splitSlug(tool.slug);
  // A tool that was just built brings its own history. None of its versions has been opened yet.
  const versionsOf = props.versionsOf ?? (settled ? { slug: settled.slug, name: settled.name, lineage: settled.lineage, saved: [] } : null);
  const year = version ? versionsOf?.lineage.find((step) => versionKey(step) === version)?.year : undefined;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // No entrance on first paint: the text is already there, so let it be read.
  const [swapped, setSwapped] = useState(false);
  const inspector = useRef<HTMLElement>(null);

  const ids = tool.parts.map((p) => p.id).reverse(); // front to back
  const idKey = ids.join(" ");

  // What the last choice was, so the keyboard can be put back where it makes sense.
  const moved = useRef<{ from: string | null } | null>(null);
  const select = useCallback((id: string | null) => {
    setSelectedId((was) => {
      moved.current = { from: was };
      return id;
    });
    setHoveredId(null);
    setSwapped(true);
    window.history.replaceState(null, "", window.location.pathname + window.location.search + (id ? `#${id}` : ""));
    inspector.current?.scrollTo({ top: 0 });
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
  }, []);

  // The panel is replaced when a part opens or closes, and the button that was pressed goes with it.
  // Put the keyboard on the new heading, or back on the part's row, instead of leaving it nowhere.
  useEffect(() => {
    const move = moved.current;
    moved.current = null;
    if (!move || document.activeElement !== document.body) return;
    const panel = inspector.current;
    const row = !selectedId && move.from ? panel?.querySelector<HTMLElement>(`[data-row="${CSS.escape(move.from)}"]`) : null;
    (row ?? panel?.querySelector<HTMLElement>("h1"))?.focus({ preventScroll: true });
  }, [selectedId]);

  const step = useCallback(
    (by: 1 | -1) => {
      const order = idKey ? idKey.split(" ") : [];
      if (!order.length) return;
      const at = selectedId ? order.indexOf(selectedId) : -1;
      const next = at < 0 ? (by === 1 ? 0 : order.length - 1) : (at + by + order.length) % order.length;
      select(order[next]);
    },
    [idKey, selectedId, select],
  );

  // "Done in 24 seconds" stays long enough to read, then the usual label returns.
  const finished = !initial && build.status === "done" && build.watched;
  const [noteGone, setNoteGone] = useState(false);
  const showNote = finished && !noteGone;
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => setNoteGone(true), 7000);
    return () => clearTimeout(timer);
  }, [finished]);

  // A linked part (#battery) opens as soon as that part exists. Only once.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || !idKey) return;
    const id = hashId();
    if (id && idKey.split(" ").includes(id)) setSelectedId(id);
    if (!id || !building || idKey.split(" ").includes(id)) linked.current = true;
  }, [idKey, building]);

  // A part link pasted into a tab that already shows this tool.
  useEffect(() => {
    const onHash = () => {
      const id = hashId();
      setSelectedId(id && idKey.split(" ").includes(id) ? id : null);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [idKey]);

  // "bike" is saved as "bicycle": fix the address without a reload.
  const slug = settled?.slug;
  const name = settled?.name;
  useEffect(() => {
    if (!slug || !name) return;
    const { pathname, search, hash } = window.location;
    if (pathname !== toolPath(slug)) {
      const keep = new URLSearchParams(search);
      keep.delete("q");
      window.history.replaceState(null, "", `${toolPath(slug)}${keep.size ? `?${keep}` : ""}${hash}`);
    }
    if (!initial) document.title = `${name}, taken apart · Resonact Tool Browser`;
  }, [slug, name, initial]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Shift with an arrow turns the drawing (see the stage), so it is not a step.
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "Escape") {
        if (selectedId) select(null);
      } else if (e.key === "ArrowRight" || e.key === "j") {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowLeft" || e.key === "k") {
        e.preventDefault();
        step(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, select, step]);

  if (!initial && build.error && (build.error.code === "not-a-tool" || !tool.parts.length)) {
    return (
      <div className="tb-page">
        <div className="lg:col-span-full">
          <TopBar name={tool.query} focusSearch={build.error.code === "not-a-tool"} />
        </div>
        <BuildErrorView query={tool.query} error={build.error} onRetry={build.retry} back={version ? props.versionsOf : undefined} />
      </div>
    );
  }

  return (
    <div className="tb-page">
      <TopBar name={tool.name ?? tool.query} />
      {versionsOf && <VersionRail of={versionsOf} current={version} building={building} done={!!settled} />}
      <div className="tb-stage">
        <Stage
          tool={tool}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onSelect={select}
          onHover={setHoveredId}
          building={building}
          intro={!!initial}
          className="h-full w-full"
        />
      </div>
      <PartChips tool={tool} selectedId={selectedId} onSelect={select} building={building} />
      <main ref={inspector} className="tb-inspector" aria-label="About this tool">
        <div key={selectedId ?? "tool"} className={`px-6 pb-10 pt-4 lg:px-8 ${swapped ? "tb-swap" : ""}`}>
          {!initial && build.error && <BuildStopped message={build.error.message} onRetry={build.retry} />}
          <Inspector
            tool={tool}
            selectedId={selectedId}
            hoveredId={hoveredId}
            onSelect={select}
            onHover={setHoveredId}
            onStep={step}
            building={building}
            from={from}
            saved={props.saved}
            year={year}
            stopped={!!build.error}
            status={
              building || showNote ? (
                <BuildStatus
                  draft={tool}
                  counts={build.counts}
                  status={building ? "building" : "done"}
                  seconds={Math.max(1, Math.round((build.tool?.ms || build.elapsedMs) / 1000))}
                />
              ) : null
            }
          />
        </div>
      </main>
    </div>
  );
}
