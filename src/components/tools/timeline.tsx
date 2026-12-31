import type { Generation } from "@/lib/tools/types";

/** How something changed over time, oldest first. The last step is today. */
export function Timeline({ steps }: { steps: Generation[] }) {
  return (
    <ol>
      {steps.map((g, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={i} className="grid grid-cols-[58px_9px_minmax(0,1fr)] gap-x-3.5">
            <span className="pt-[3px] font-mono text-[12px] leading-[18px] text-ink-3">{g.year}</span>
            <span aria-hidden className="relative flex justify-center">
              {!last && <span className="absolute bottom-[-8px] top-[17px] w-px bg-hair" />}
              <span
                className={`relative mt-[8px] size-[9px] rounded-full border-2 border-paper ${last ? "bg-lilac-deep" : "bg-olive"}`}
              />
            </span>
            <span className={`block ${last ? "" : "pb-5"}`}>
              <span className="block text-[15px] font-medium leading-6 text-ink">{g.name}</span>
              <span className="mt-0.5 block text-pretty text-[14px] leading-[1.5] text-ink-2">{g.change}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function WaitLines({ widths, className = "" }: { widths: string[]; className?: string }) {
  return (
    <span aria-hidden className={`block ${className}`}>
      {widths.map((width, i) => (
        <span key={i} className="tb-wait" style={{ width, animationDelay: `${i * 120}ms` }} />
      ))}
    </span>
  );
}

export function TimelineWait() {
  return (
    <div aria-hidden className="space-y-5">
      {["92%", "78%", "86%"].map((w, i) => (
        <div key={i} className="grid grid-cols-[58px_minmax(0,1fr)] gap-x-[37px] text-[14px]">
          <WaitLines widths={["70%"]} />
          <WaitLines widths={["45%", w]} />
        </div>
      ))}
    </div>
  );
}
