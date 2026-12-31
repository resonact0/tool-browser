import Link from "next/link";
import type { Tool } from "@/lib/tools/types";
import { ToolDrawing } from "./drawing";

/** One tool already taken apart. Rendered on the server; opens at once because it is saved. */
export function ShelfTile({ tool }: { tool: Tool }) {
  return (
    <Link
      href={`/tools/${tool.slug}`}
      prefetch
      className="tb-tile flex h-full flex-col items-center gap-3 px-4 pb-4 pt-6"
    >
      <ToolDrawing tool={tool} className="h-[112px] w-full" />
      <span className="max-w-full truncate text-[14.5px] font-medium text-ink">{tool.name}</span>
    </Link>
  );
}
