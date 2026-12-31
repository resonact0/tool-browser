import type { CSSProperties } from "react";
import type { Tool } from "@/lib/tools/types";

/** The assembled tool, small. Each part is its own layer so a hover can part them a little. */
export function ToolDrawing({ tool, className = "" }: { tool: Pick<Tool, "canvas" | "parts">; className?: string }) {
  const mid = (tool.parts.length - 1) / 2;
  return (
    <svg viewBox={`0 0 ${tool.canvas.w} ${tool.canvas.h}`} aria-hidden className={`overflow-visible ${className}`}>
      {tool.parts.map((p, i) => (
        <g
          key={p.id}
          className="tb-layer"
          style={{ "--d": i - mid } as CSSProperties}
          dangerouslySetInnerHTML={{ __html: p.svg }}
        />
      ))}
    </svg>
  );
}
