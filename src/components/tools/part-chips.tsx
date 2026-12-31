"use client";

import { useEffect, useRef } from "react";
import { partNumber, type ToolDraft } from "@/lib/tools/types";

/** Phones only: the stage hides its labels there, so the parts live in this row. */
export function PartChips({
  tool,
  selectedId,
  onSelect,
  building = false,
}: {
  tool: ToolDraft;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  building?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  // Parts arrive back to front, so a number is only right once the whole list is in.
  const numbered = building ? tool.count != null : true;

  useEffect(() => {
    const el = row.current;
    const chip = el?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (!el) return;
    const left = chip ? chip.offsetLeft - (el.clientWidth - chip.offsetWidth) / 2 : 0;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left, behavior: calm ? "auto" : "smooth" });
  }, [selectedId]);

  return (
    <div
      ref={row}
      role="group"
      aria-label="Parts"
      className="tb-chips sticky top-0 z-10 flex h-[60px] flex-none items-center gap-2 overflow-x-auto bg-sheet px-5 lg:hidden"
    >
      {tool.parts
        .map((p, i) => {
          const on = p.id === selectedId;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? null : p.id)}
              className={`pill h-10 flex-none whitespace-nowrap px-3.5 text-[14px] ${on ? "!border-transparent !bg-lilac !text-ink" : ""}`}
            >
              {numbered && (
                <span className={`font-mono text-[11.5px] ${on ? "text-ink" : "text-ink-3"}`}>
                  {partNumber(i, tool.parts.length)}
                </span>
              )}
              {p.name}
            </button>
          );
        })
        .reverse()}
    </div>
  );
}
