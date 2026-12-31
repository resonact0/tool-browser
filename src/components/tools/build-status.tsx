import Link from "next/link";
import { toolHref, toolPath } from "@/lib/tools/slug";
import type { ToolDraft } from "@/lib/tools/types";
import type { BuildError } from "./use-tool-build";

type Counts = { listed: number; drawn: number; written: number };

/** What is happening right now, in plain words that follow the real events. */
function phase(draft: ToolDraft, { listed, drawn, written }: Counts): [string, string?] {
  if (!draft.name && !listed) return ["Reading what it is"];
  if (!drawn && !written && !draft.lineage) return ["Finding its parts", listed ? String(listed) : undefined];
  if (drawn < listed) return ["Drawing its parts", `${drawn} of ${listed}`];
  return ["Writing its history", written < listed ? `${written} of ${listed}` : undefined];
}

/**
 * One line that takes the place of the small label over the title, so it never
 * moves anything when it comes or goes.
 */
export function BuildStatus({
  draft,
  counts,
  status,
  seconds,
}: {
  draft: ToolDraft;
  counts: Counts;
  status: "building" | "done";
  seconds: number;
}) {
  const [words, detail] = phase(draft, counts);
  return (
    <div className="text-[14px] leading-6">
      <span role="status" className="sr-only">
        {status === "building" ? words : `Done in ${seconds} seconds`}
      </span>
      {status === "building" ? (
        <p aria-hidden className="flex items-center gap-2.5">
          <span className="tb-dot tb-dot-live" />
          <span className="glint font-medium">{words}</span>
          {detail && <span className="-ml-1 tabular-nums text-ink-3">· {detail}</span>}
        </p>
      ) : (
        <p aria-hidden className="tb-note flex items-center gap-2.5 text-ink-2">
          <span className="tb-dot bg-sage" />
          Done in {seconds} seconds. Next time, instant.
        </p>
      )}
    </div>
  );
}

/** The build stopped part way: keep what we have, say so, offer another go. */
export function BuildStopped({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mb-4 flex items-start gap-2.5 border-b border-hair-2 pb-4 text-[14.5px] leading-6 text-ink-2">
      <span className="tb-dot mt-2 bg-warm" />
      <p className="flex-1">{message}</p>
      <button type="button" onClick={onRetry} className="pill h-8 flex-none px-3.5 text-[13.5px]">
        Try again
      </button>
    </div>
  );
}

const EXAMPLES = ["iPhone", "Bicycle", "Web browser"];

/** Nothing to show at all: say why, and give one clear way on. */
export function BuildErrorView({
  query,
  error,
  onRetry,
  back,
}: {
  query: string;
  error: BuildError;
  onRetry: () => void;
  /** The tool this is an earlier version of. */
  back?: { slug: string; name: string };
}) {
  const notTool = error.code === "not-a-tool";
  return (
    <main className="tb-swap mx-auto w-full max-w-[560px] flex-1 px-6 pt-[clamp(48px,18vh,180px)] lg:col-span-full lg:row-span-2">
      <p className="flex items-center gap-2.5 text-[14.5px] text-ink-2">
        <span className="tb-dot bg-warm" />
        {notTool ? "Not something we can take apart" : "That did not work"}
      </p>
      <h1 className="mt-4 font-display text-[34px] leading-[1.12] [overflow-wrap:anywhere] first-letter:uppercase sm:text-[42px]">
        {query}
      </h1>
      <p role="alert" className="mt-3 text-[17px] leading-relaxed text-ink-2">
        {error.message}
      </p>
      {notTool ? (
        <div className="mt-8 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[14.5px] text-ink-3">Try one of these</span>
          {EXAMPLES.map((name) => (
            <Link key={name} href={toolHref(name)} prefetch className="pill h-10 px-4 text-[14.5px]">
              {name}
            </Link>
          ))}
        </div>
      ) : (
        <button type="button" onClick={onRetry} className="btn-ink mt-8 h-12 px-6 text-[15.5px]">
          Try again
        </button>
      )}
      {back && (
        <Link href={toolPath(back.slug)} className="mt-6 block w-fit text-[14.5px] text-ink-2 underline decoration-hair underline-offset-4 hover:text-ink">
          Back to {back.name}
        </Link>
      )}
    </main>
  );
}
