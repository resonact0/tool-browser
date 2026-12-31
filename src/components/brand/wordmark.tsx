import type { SVGProps } from "react";

/** The Resonact mark (same paths as the app's resonact-logo.tsx). */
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
 * The Resonact logo on paper: the lilac mark + "reson" in olive ink + lilac
 * "act". Same lockup as the app's Wordmark (Quicksand 530, "act" 410,
 * tracking -0.035em, everything in em), with the colours turned over for a
 * light ground. Size it with one text-[Npx] class.
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap font-display text-[25px] leading-none tracking-[-0.035em] text-ink [font-weight:530] ${className}`}
    >
      <ResonactMark aria-hidden className="inline-block size-[1.01em] align-[-0.03em] text-lilac-deep" />
      reson<span className="text-lilac-ink [font-weight:410]">act</span>
    </span>
  );
}
