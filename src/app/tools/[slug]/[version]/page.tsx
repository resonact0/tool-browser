import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ToolView } from "@/components/tools/tool-view";
import { parentOf, savedParts, versionsOf } from "@/lib/tools/page-data";
import { earlierSteps, toolPath, versionKey, versionSlug } from "@/lib/tools/slug";
import { getTool } from "@/lib/tools/store";

/** The saved tool and the step of its history that this address names. */
async function find(slug: string, version: string) {
  const base = await getTool(slug);
  const step = base && earlierSteps(base.lineage).find((s) => versionKey(s) === version);
  return { base, step };
}

export async function generateMetadata({ params }: PageProps<"/tools/[slug]/[version]">): Promise<Metadata> {
  const { slug, version } = await params;
  const { base, step } = await find(slug, version);
  if (!base || !step) return {};
  const tool = await getTool(versionSlug(base.slug, version));
  const title = `${tool?.name ?? step.name} (${step.year}), taken apart`;
  return tool ? { title, description: tool.tagline } : { title, robots: { index: false } };
}

/** An earlier version of a saved tool. Like the tool page, this render never starts a build. */
export default async function VersionPage({ params, searchParams }: PageProps<"/tools/[slug]/[version]">) {
  const { slug, version } = await params;
  const { base, step } = await find(slug, version);
  if (!base) notFound();
  if (!step) redirect(toolPath(base.slug)); // its history was written again since

  const own = versionSlug(base.slug, version);
  const { from: fromKey } = await searchParams;
  const [tool, versions, from] = await Promise.all([
    getTool(own),
    versionsOf(base),
    parentOf(typeof fromKey === "string" ? fromKey : undefined, own),
  ]);
  if (tool) return <ToolView key={own} initial={tool} from={from} saved={await savedParts(tool)} versionsOf={versions} />;
  return <ToolView key={own} slug={own} query={step.name} api={`/api/tools/${base.slug}/${version}`} from={from} versionsOf={versions} />;
}
