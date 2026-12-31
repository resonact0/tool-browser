import type { Box } from "@/lib/tools/types";

export type Point = { x: number; y: number };
/** [top-left, top-right, bottom-left, bottom-right] in canvas coordinates. */
export type Anchors = [Point, Point, Point, Point];

const SHAPES = "path,rect,circle,ellipse,line,polyline,polygon";

/**
 * Where a leader line may touch a part: the painted point nearest each corner.
 * A wheel's box corner is empty paper; the dot has to land on the tyre.
 */
export function findAnchors(face: SVGGElement | null, fallback: Box): Anchors {
  let box = fallback;
  let shapes: { el: SVGGeometryElement; fill: boolean; stroke: boolean }[] = [];
  const svg = face?.ownerSVGElement;
  if (face && svg) {
    try {
      const b = face.getBBox();
      if (b.width > 0 && b.height > 0) box = { x: b.x, y: b.y, w: b.width, h: b.height };
      shapes = [...face.querySelectorAll<SVGGeometryElement>(SHAPES)].map((el) => {
        const fill = el.closest("[fill]")?.getAttribute("fill");
        const stroke = el.closest("[stroke]")?.getAttribute("stroke");
        return { el, fill: fill !== "none", stroke: !!stroke && stroke !== "none" };
      });
    } catch {
      // Not rendered yet: the box is good enough.
    }
  }

  const dx = Math.min(20, Math.max(3, box.w * 0.12));
  const dy = Math.min(9, Math.max(2, box.h * 0.04));
  const probe = svg?.createSVGPoint();
  const painted = (p: Point) => {
    if (!probe) return true;
    probe.x = p.x;
    probe.y = p.y;
    return shapes.some((s) => (s.fill && s.el.isPointInFill(probe)) || (s.stroke && s.el.isPointInStroke(probe)));
  };

  const N = 22;
  const near = (right: boolean, bottom: boolean): Point => {
    const want = { x: right ? box.x + box.w - dx : box.x + dx, y: bottom ? box.y + box.h - dy : box.y + dy };
    if (!shapes.length || painted(want)) return want;
    const grid: (Point & { cost: number })[] = [];
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        const x = box.x + (box.w * (i + 0.5)) / (N + 1);
        const y = box.y + (box.h * (j + 0.5)) / (N + 1);
        grid.push({ x, y, cost: Math.hypot(x - want.x, y - want.y) });
      }
    }
    grid.sort((p, q) => p.cost - q.cost);
    return grid.find(painted) ?? want;
  };
  return [near(false, false), near(true, false), near(false, true), near(true, true)];
}
