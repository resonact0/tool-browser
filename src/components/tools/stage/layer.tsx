import { memo, useMemo, useState } from "react";
import type { PartDraft } from "@/lib/tools/types";
import { EDGE_DEPTHS } from "./geometry";

/** ghosted sits behind the selected part, veiled in front of it. */
export type Emphasis = "rest" | "lit" | "dim" | "ghosted" | "veiled" | "selected";

/** One copy of a part's drawing at a depth. The engine writes its transform. */
const Plane = memo(function Plane({ svg, dz, kind }: { svg: string; dz: number; kind: "face" | "edge" | "halo" }) {
  // A stable object: React would otherwise re-parse the drawing on every render.
  const html = useMemo(() => ({ __html: svg }), [svg]);
  return <g data-dz={dz} data-face={kind === "face" ? "" : undefined} className={`stage-${kind}`} dangerouslySetInnerHTML={html} />;
});

/** A part on the stage: a cut-out slab, or a ghost of its box until the drawing arrives. */
export const Layer = memo(function Layer({ part, emphasis, order }: { part: PartDraft; emphasis: Emphasis; order: number }) {
  // Only a drawing that replaces a ghost fades in. Cached tools are simply there.
  const [wasGhost] = useState(!part.svg);
  const { x, y, w, h } = part.box;
  return (
    <g data-part={part.id} data-emphasis={emphasis} className="stage-layer">
      {wasGhost && (
        <g data-dz={0} className="stage-ghost" data-gone={part.svg ? "" : undefined} style={{ animationDelay: `${order * -0.55}s` }}>
          <rect x={x} y={y} width={w} height={h} rx={Math.min(14, w / 5, h / 5)} />
        </g>
      )}
      {part.svg && (
        <g className={wasGhost ? "stage-landing" : undefined}>
          {emphasis === "selected" && <Plane svg={part.svg} dz={-7} kind="halo" />}
          {EDGE_DEPTHS.map((dz) => (
            <Plane key={dz} svg={part.svg!} dz={dz} kind="edge" />
          ))}
          <Plane svg={part.svg} dz={0} kind="face" />
        </g>
      )}
    </g>
  );
});
