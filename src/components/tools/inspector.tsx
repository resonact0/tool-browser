"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { toSlug, toolHref, toolPath } from "@/lib/tools/slug";
import { partNumber, type Generation, type PartDraft, type ToolDraft } from "@/lib/tools/types";
import { ArrowRight, Chevron } from "./icons";
import { Timeline, TimelineWait, WaitLines } from "./timeline";
import "./shell.css";

export type InspectorProps = {
  tool: ToolDraft;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  /** Move to the next (1) or previous (-1) part, front to back. */
  onStep: (by: 1 | -1) => void;
  building: boolean;
  /** The cached tool this page was opened from. */
  from?: { slug: string; name: string } | null;
  /** The live build line. While present it takes the place of the small label. */
  status?: ReactNode;
  /** The build failed part way. */
  stopped?: boolean;
  /** When this is an earlier version of a tool: its year. */
  year?: string;
  /** Addresses of parts that already have a saved page. Unknown while a tool is still being built. */
  saved?: string[];
};

/**
 * One template for the tool and for a part: where you are, its name, one
 * sentence, its contents, how it got here. Learn it once.
 */
export function Inspector(props: InspectorProps) {
  const { tool, selectedId } = props;
  const index = tool.parts.findIndex((p) => p.id === selectedId);
  return index < 0 ? <ToolPanel {...props} /> : <PartPanel {...props} part={tool.parts[index]} index={index} />;
}

function Head(props: { where: ReactNode; side?: ReactNode; title: string; line?: string; waiting: boolean }) {
  const { where, side, title, line, waiting } = props;
  return (
    <header>
      <div className="flex h-8 items-center justify-between">
        {where}
        {side}
      </div>
      {/* Focusable so the keyboard lands here when a part opens (see tool-view). */}
      <h1 tabIndex={-1} className="mt-3 text-balance font-display text-[31px] leading-[1.12] text-ink outline-none [overflow-wrap:anywhere]">
        {title}
      </h1>
      {(line || waiting) && (
        <div className={`mt-2.5 text-[16.5px] leading-[1.5] text-ink-2 ${line ? "" : "min-h-[50px]"}`}>
          {line ? <p className="text-pretty">{line}</p> : <WaitLines widths={["94%", "60%"]} />}
        </div>
      )}
    </header>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="eyebrow mb-3.5">{title}</h2>
      {children}
    </section>
  );
}

function History({ steps, waiting }: { steps?: Generation[]; waiting: boolean }) {
  if (steps ? !steps.length : !waiting) return null;
  return <Section title="How it got here">{steps ? <Timeline steps={steps} /> : <TimelineWait />}</Section>;
}

function ToolPanel({ tool, hoveredId, onSelect, onHover, building, from, status, stopped, year }: InspectorProps) {
  const total = tool.parts.length;
  const frontToBack = tool.parts.map((part, i) => ({ part, n: partNumber(i, total) })).reverse();
  // Parts arrive back to front, so each new one would push in at the top of this list and renumber the rest.
  // Wait for the whole list, then show it once. The drawing fills in live meanwhile.
  const listed = total > 0 && (!building || tool.count != null);
  return (
    <>
      <Head
        where={
          status ? (
            status
          ) : from ? (
            <Link
              href={toolPath(from.slug)}
              prefetch
              className="-ml-1.5 inline-flex items-center gap-1 rounded-full py-1 pr-2 text-[14px] text-ink-2 hover:text-ink"
            >
              <Chevron dir="left" />
              Back to {from.name}
            </Link>
          ) : (
            <span className="eyebrow">{stopped ? "Not finished" : year ? `Earlier version · ${year}` : "Taken apart"}</span>
          )
        }
        title={tool.name ?? tool.query}
        line={tool.tagline}
        waiting={building}
      />
      <Section title={total && !building ? `${total} parts` : "Parts"}>
        {listed ? (
          <ol className="-mx-3" onPointerLeave={() => onHover(null)}>
            {frontToBack.map(({ part, n }) => (
              <li key={part.id} className={building ? "tb-arrive" : ""}>
                <button
                  type="button"
                  data-row={part.id}
                  onClick={() => onSelect(part.id)}
                  onPointerEnter={(e) => e.pointerType === "mouse" && onHover(part.id)}
                  onFocus={() => onHover(part.id)}
                  onBlur={() => onHover(null)}
                  className={`grid w-full grid-cols-[22px_minmax(0,1fr)] gap-x-3 rounded-md px-3 py-2.5 text-left transition-colors duration-150 ${
                    hoveredId === part.id ? "bg-bone" : ""
                  }`}
                >
                  <span className="pt-[3px] font-mono text-[12px] leading-[18px] text-ink-3">{n}</span>
                  <span>
                    <span className="block text-[15.5px] font-medium leading-6 text-ink">{part.name}</span>
                    <span className="block text-pretty text-[14px] leading-[1.45] text-ink-3">{part.role}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <div className="space-y-9 pt-1 text-[14px]">
            {["72%", "84%", "64%", "78%"].map((w) => (
              <WaitLines key={w} widths={["38%", w]} />
            ))}
          </div>
        )}
      </Section>
      <History steps={tool.lineage} waiting={building} />
    </>
  );
}

function PartPanel({ tool, part, index, onSelect, onStep, building, saved }: InspectorProps & { part: PartDraft; index: number }) {
  const opens = part.openAs && toSlug(part.openAs) && toSlug(part.openAs) !== tool.slug ? part.openAs : null;
  const ready = opens && saved ? saved.includes(toSlug(opens)) : null;
  return (
    <>
      <Head
        where={
          <nav aria-label="Where you are" className="flex min-w-0 items-center gap-2 text-[14px]">
            <button
              type="button"
              onClick={() => onSelect(null)}
              className="min-w-0 truncate rounded-sm text-ink-2 underline decoration-hair underline-offset-4 transition-colors hover:text-ink hover:decoration-lilac-deep"
            >
              {tool.name ?? tool.query}
            </button>
            <span aria-hidden className="text-ink-3">
              /
            </span>
            <span className="font-mono text-[12.5px] text-lilac-ink">{partNumber(index, tool.parts.length)}</span>
          </nav>
        }
        side={
          <span className="-mr-2 flex flex-none">
            <StepButton dir="left" label="Previous part" onClick={() => onStep(-1)} />
            <StepButton dir="right" label="Next part" onClick={() => onStep(1)} />
          </span>
        }
        title={part.name}
        line={part.role}
        waiting={building}
      />
      {(part.story || building) && (
        <div className="mt-5 text-[15.5px] leading-[1.6] text-ink-2">
          {part.story ? <p className="text-pretty">{part.story}</p> : <WaitLines widths={["100%", "96%", "98%", "52%"]} />}
        </div>
      )}
      {(part.madeOf ? part.madeOf.length > 0 : building) && (
        <Section title="Made of">
          {part.madeOf ? (
            <ul className="flex flex-wrap gap-1.5">
              {part.madeOf.map((m) => (
                <li key={m} className="rounded-full bg-bone px-3 py-1.5 text-[13.5px] leading-5 text-ink">
                  {m}
                </li>
              ))}
            </ul>
          ) : (
            <WaitLines widths={["70%"]} className="text-[20px]" />
          )}
        </Section>
      )}
      <History steps={part.lineage} waiting={building} />
      {/* The paper-coloured shadow covers a sliver at the very bottom where the text scrolling beneath showed through. */}
      {opens && (
        <div className="mt-9 lg:sticky lg:bottom-0 lg:-mx-8 lg:-mb-10 lg:mt-4 lg:bg-linear-to-t lg:from-paper lg:from-75% lg:to-transparent lg:px-8 lg:pb-6 lg:pt-8 lg:shadow-[0_8px_0_var(--paper)]">
          <Link
            href={withFrom(toolHref(opens), tool.slug)}
            className="btn-ink h-[52px] w-full !justify-between pl-6 pr-5 text-[15.5px]"
          >
            <span className="flex-none">Take it apart</span>
            <span className="flex min-w-0 items-center gap-2.5 font-normal opacity-80">
              <span className="truncate text-[14px]">{opens}</span>
              <span className="flex-none">
                <ArrowRight />
              </span>
            </span>
          </Link>
          {ready !== null && (
            <p className="mt-2.5 text-center text-[13px] text-ink-3">
              {ready ? "Already taken apart. Opens right away." : "Not taken apart yet. Takes about a minute."}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function StepButton({ dir, label, onClick }: { dir: "left" | "right"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
className="-my-1 grid size-10 place-items-center rounded-full text-ink-2 transition-colors hover:bg-bone hover:text-ink"
    >
      <Chevron dir={dir} />
    </button>
  );
}

function withFrom(href: string, from: string) {
  return `${href}${href.includes("?") ? "&" : "?"}from=${from}`;
}
