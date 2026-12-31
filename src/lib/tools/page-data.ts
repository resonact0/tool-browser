import "server-only";
import { earlierSteps, isStoreKey, toSlug, versionKey, versionSlug } from "./slug";
import { getTool } from "./store";
import type { Tool } from "./types";

/** What the tool page and the version page both look up. Reads the store only: never starts a build. */

/** The tool named in ?from=, for the way back. */
export async function parentOf(from: string | undefined, own: string) {
  const parent = from && isStoreKey(from) && from !== own ? await getTool(from) : null;
  return parent ? { slug: parent.slug, name: parent.name } : null;
}

/** Which parts already have a saved page of their own, so the button can say if it opens at once. */
export async function savedParts(tool: Tool): Promise<string[]> {
  const links = [...new Set(tool.parts.map((p) => toSlug(p.openAs ?? "")).filter(Boolean))];
  const found = await Promise.all(links.map((s) => getTool(s)));
  return links.filter((_, i) => found[i]);
}

/** A tool's history for the list on the left, with the versions that open at once. */
export async function versionsOf(tool: Tool) {
  const keys = earlierSteps(tool.lineage).map(versionKey);
  const found = await Promise.all(keys.map((key) => getTool(versionSlug(tool.slug, key))));
  return { slug: tool.slug, name: tool.name, lineage: tool.lineage, saved: keys.filter((_, i) => found[i]) };
}
