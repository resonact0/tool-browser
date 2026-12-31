import type { Generation } from "./types";

/** Tidy what the person typed: one line, single spaces, 80 characters at most. */
export function cleanQuery(q: string): string {
  // The cut can land inside an emoji: drop the half that is left.
  return q.replace(/\s+/g, " ").trim().slice(0, 80).replace(/[\uD800-\uDBFF]$/, "").trim();
}

/**
 * The cache key and URL segment for a tool name. "iPhone", " iphone " and
 * "IPHONE" all land on "iphone". Only a-z, 0-9 and "-" come out, so a slug is
 * always safe as a file name.
 */
export function toSlug(q: string): string {
  return cleanQuery(q)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function isSlug(s: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 80;
}

/** Best guess at the words behind a slug, for a direct visit with no ?q=. */
export function fromSlug(slug: string): string {
  return slug.replace(/-/g, " ");
}

/**
 * True when every letter in the words is one the slug keeps (a to z, with or
 * without accents). Letters in another script vanish from the slug, so they
 * could carry instructions for the model past it unseen: "hammer" plus a
 * sentence in Chinese is still the slug "hammer".
 */
function isPlainName(q: string): boolean {
  const letters = q.normalize("NFKD").replace(/[\p{M}\p{P}\p{S}\p{N}\s]/gu, "");
  return /^[a-zA-Z]*$/.test(letters);
}

/**
 * The words a slug's tool is built from: what was typed, when it is this slug
 * and nothing more; otherwise the slug's own words. So whatever the model is
 * shown as a tool's name can be read in its address.
 */
export function queryFor(slug: string, typed: string | null | undefined): string {
  const q = cleanQuery(typed ?? "");
  return q && isPlainName(q) && toSlug(q) === slug ? q : fromSlug(slug);
}

/** Where a tool lives. `q` carries the exact words typed, so "C++" and "iPhone" keep their spelling. */
export function toolHref(query: string): string {
  const q = cleanQuery(query);
  const slug = toSlug(q);
  return fromSlug(slug) === q ? `/tools/${slug}` : `/tools/${slug}?q=${encodeURIComponent(q)}`;
}

/*
 * Earlier versions. Each step in a tool's history can be taken apart too, and
 * is saved under "<tool>--<step>". A typed name can never make a "--", so
 * nothing a visitor types can land on a version's key.
 */
const VERSION_MARK = "--";

/** The address part for one step of a history: "1817-draisine". */
export function versionKey(step: Pick<Generation, "year" | "name">): string {
  return toSlug(`${step.year} ${step.name}`);
}

export function versionSlug(base: string, key: string): string {
  return `${base}${VERSION_MARK}${key}`;
}

/** "bicycle--1817-draisine" is version "1817-draisine" of "bicycle". A plain slug has no version. */
export function splitSlug(slug: string): { base: string; version: string | null } {
  const at = slug.indexOf(VERSION_MARK);
  return at < 0 ? { base: slug, version: null } : { base: slug.slice(0, at), version: slug.slice(at + VERSION_MARK.length) };
}

/** A key the store may use as a file name: a slug, or a version of one. */
export function isStoreKey(s: string): boolean {
  const { base, version } = splitSlug(s);
  return isSlug(base) && (version === null || isSlug(version));
}

/** The page of a saved tool or version. */
export function toolPath(slug: string): string {
  const { base, version } = splitSlug(slug);
  return version ? `/tools/${base}/${version}` : `/tools/${base}`;
}

/** The steps before today's, oldest first. The last step of a history is the tool as it is now. */
export function earlierSteps(lineage: Generation[] | undefined): Generation[] {
  return (lineage ?? []).slice(0, -1).filter((step) => versionKey(step));
}
