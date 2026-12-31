import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand/wordmark";
import { HomeSearch } from "@/components/tools/home-search";
import { ShelfTile } from "@/components/tools/shelf";
import { toSlug, toolHref } from "@/lib/tools/slug";
import { listTools } from "@/lib/tools/store";

export const metadata: Metadata = {
  title: { absolute: "Take anything apart · Resonact" },
};

export default async function ToolsHome({ searchParams }: PageProps<"/tools">) {
  // The search form posts here when there is no JavaScript yet: /tools?q=bicycle
  const { q } = await searchParams;
  if (typeof q === "string" && toSlug(q)) redirect(toolHref(q));

  const tools = await listTools(24);
  const items = tools.map((t) => ({ slug: t.slug, name: t.name, tile: <ShelfTile tool={t} /> }));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 flex-none items-center gap-3 px-5 lg:px-7">
        <Link href="/tools" aria-label="Resonact tools, home" className="rounded-md">
          <Wordmark className="text-[21px] lg:text-[23px]" />
        </Link>
        <span className="rounded-full bg-bone px-2.5 py-1 text-[12px] font-medium leading-none text-ink-2">Tools</span>
      </header>
      <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 pb-20 pt-[clamp(40px,11vh,120px)]">
        <h1 className="text-balance text-center font-display text-[38px] leading-[1.08] sm:text-[56px]">
          Take anything apart.
        </h1>
        <p className="mx-auto mb-9 mt-4 max-w-[640px] text-balance text-center text-[17px] leading-relaxed text-ink-2 sm:text-[18px]">
          Type any tool. See its parts, what they are made of, and how each one got here.
        </p>
        <HomeSearch items={items} />
      </main>
    </div>
  );
}
