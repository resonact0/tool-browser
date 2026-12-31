import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ToolView } from "@/components/tools/tool-view";
import { parentOf, savedParts, versionsOf } from "@/lib/tools/page-data";
import { isSlug, queryFor, toSlug, toolHref } from "@/lib/tools/slug";
import { getTool } from "@/lib/tools/store";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export async function generateMetadata({ params, searchParams }: PageProps<"/tools/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  if (!isSlug(slug)) return {};
  const tool = await getTool(slug);
  if (!tool) return { title: `${queryFor(slug, one((await searchParams).q))}, taken apart`, robots: { index: false } };
  return { title: `${tool.name}, taken apart`, description: tool.tagline };
}

/** This render never starts a build, so it is always safe to prefetch. Only the client's fetch to the API builds. */
export default async function ToolPage({ params, searchParams }: PageProps<"/tools/[slug]">) {
  const { slug } = await params;
  if (!isSlug(slug)) {
    // "/tools/iPhone" typed by hand: send it to the right address.
    let words = "";
    try {
      words = decodeURIComponent(slug);
    } catch {}
    if (toSlug(words)) redirect(toolHref(words));
    notFound();
  }

  const query = await searchParams;
  const [tool, from] = await Promise.all([getTool(slug), parentOf(one(query.from), slug)]);
  if (tool) {
    const [saved, versions] = await Promise.all([savedParts(tool), versionsOf(tool)]);
    return <ToolView key={slug} initial={tool} from={from} saved={saved} versionsOf={versions} />;
  }

  const words = queryFor(slug, one(query.q));
  const api = `/api/tools/${slug}?q=${encodeURIComponent(words)}`;
  return <ToolView key={slug} slug={slug} query={words} api={api} from={from} />;
}
