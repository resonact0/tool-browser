import type { SVGProps } from "react";

/** The Resonact mark. */
export function ResonactMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 2000 2000"
      width="100%"
      height="100%"
      xmlns="http://www.w3.org/2000/svg"
      style={{ fillRule: "evenodd", clipRule: "evenodd", strokeLinejoin: "round", strokeMiterlimit: 2 }}
      {...props}
    >
      <g fill="currentColor">
        <path d="M302,1140c0,0 597.189,16.724 790,596c192.811,579.276 -790,-596 -790,-596Z" />
        <path d="M1200.114,1945.751c0,0 550.736,-866.76 -22.247,-1651.168c-572.982,-784.408 22.247,1651.168 22.247,1651.168Z" />
      </g>
    </svg>
  );
}

/**
 * The Resonact logo on paper (the lilac mark + "reson" in olive ink + lilac
 * "act") with a "tool browser" tag beside it. Size the logo with one
 * text-[Npx] class; the tag keeps its own size.
 */
export function Wordmark({ className = "", tagClassName = "" }: { className?: string; tagClassName?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
      <span
        className={`inline-block font-display text-[25px] leading-none tracking-[-0.035em] text-ink [font-weight:530] ${className}`}
      >
        <ResonactMark aria-hidden className="inline-block size-[1.01em] align-[-0.03em] text-lilac-deep" />
        reson<span className="text-lilac-ink [font-weight:410]">act</span>
      </span>
      <span className={`rounded-full bg-bone px-2.5 py-1 text-[12px] font-medium leading-none text-ink-2 ${tagClassName}`}>tool browser</span>
    </span>
  );
}
