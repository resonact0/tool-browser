"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { earlierSteps, toolPath, versionKey, versionSlug } from "@/lib/tools/slug";
import type { Generation } from "@/lib/tools/types";
import { Chevron } from "./icons";

/** A tool, its history, and the keys of the versions that are already taken apart. */
export type VersionsOf = { slug: string; name: string; lineage: Generation[]; saved: string[] };

/**
 * The tool whose list was left open. Each version is its own page, so this keeps
 * the list open while someone goes from one to the next. Only set by a click.
 */
let openFor: string | null = null;

/**
 * One quiet line until someone is curious. A click opens the tool today and
 * every version before it, newest first, each taken apart on its own page.
 * Shows nothing for a tool with no earlier versions.
 */
export function VersionRail({
  of,
  current,
  building,
  done,
}: {
  of: VersionsOf;
  /** The key of the version on screen, or null for the tool as it is today. */
  current: string | null;
  building: boolean;
  /** The one on screen is finished, so it is saved by now. */
  done: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(() => openFor === of.slug);
  const nav = useRef<HTMLElement>(null);
  const steps = earlierSteps(of.lineage).reverse();

  // In the row on small screens, bring the one you are on into view.
  useEffect(() => {
    const row = nav.current?.querySelector("ol");
    const item = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && item) row.scrollLeft += item.getBoundingClientRect().left - row.getBoundingClientRect().left - 16;
  }, [current, open]);

  if (!steps.length) return null;
  const items = [
    { key: null, year: "Today", name: of.name, href: toolPath(of.slug), saved: true },
    ...steps.map((step) => {
      const key = versionKey(step);
      const saved = of.saved.includes(key) || (done && key === current);
      return { key, year: step.year, name: step.name, href: toolPath(versionSlug(of.slug, key)), saved };
    }),
  ];

  return (
    <nav ref={nav} aria-label={`Versions of ${of.name}`} className="tb-versions" data-open={open ? "" : undefined}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          openFor = open ? null : of.slug;
          setOpen(!open);
        }}
        className="tb-versions-toggle"
      >
        {steps.length} earlier {steps.length === 1 ? "version" : "versions"}
        <Chevron dir="right" />
      </button>
      <ol id={listId} hidden={!open}>
        {items.map(({ key, year, name, href, saved }) => {
          const on = key === current;
          return (
            <li key={key ?? "today"} className="flex-none">
              <Link href={href} aria-current={on ? "page" : undefined} className="tb-version">
                <span aria-hidden className="tb-version-dot" data-saved={saved ? "" : undefined} data-live={on && building ? "" : undefined} />
                <span className="min-w-0">
                  <span className="block font-mono text-[11.5px] leading-[18px] text-ink-3">{year}</span>
                  <span className="block truncate text-[14px] font-medium leading-5 text-ink xl:whitespace-normal">{name}</span>
                  {!saved && <span className="sr-only">Not taken apart yet. Takes about a minute.</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {open && items.some((item) => !item.saved) && (
        <p className="tb-versions-note mt-4 text-pretty text-[12.5px] leading-[1.45] text-ink-3">
          A hollow dot is not taken apart yet. It takes about a minute the first time.
        </p>
      )}
    </nav>
  );
}
