import "server-only";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { isStoreKey, splitSlug } from "./slug";
import type { Tool } from "./types";

/**
 * The cache of tools already taken apart. Once a tool is here, no AI runs for
 * it again.
 *
 * Prototype storage: one JSON file per tool in data/tools/, plus a copy in
 * memory. When this moves into the Resonact app, keep these four functions and
 * swap the body for a Prisma table (slug primary key, json column).
 */

const DIR = path.join(process.cwd(), "data", "tools");

type Entry = Tool | { alias: string };

/*
 * On globalThis because Next can load this module more than once in one server
 * (the API route and the pages get their own copy). A plain module variable
 * would leave the home shelf showing an old list after a build.
 */
const memory = ((globalThis as { __toolBrowserStore?: Map<string, Entry> }).__toolBrowserStore ??= new Map<string, Entry>());

async function read(slug: string): Promise<Entry | null> {
  if (!isStoreKey(slug)) return null;
  if (memory.has(slug)) return memory.get(slug) ?? null;
  let entry: Entry | null = null;
  try {
    entry = JSON.parse(await readFile(path.join(DIR, `${slug}.json`), "utf8")) as Entry;
  } catch {
    entry = null;
  }
  // Only remember hits: a miss is about to be built, and must be seen once saved.
  if (entry) memory.set(slug, entry);
  return entry;
}

async function write(slug: string, entry: Entry): Promise<void> {
  if (!isStoreKey(slug)) throw new Error(`Bad slug: ${slug}`);
  await mkdir(DIR, { recursive: true });
  const file = path.join(DIR, `${slug}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(entry));
  await rename(tmp, file);
  memory.set(slug, entry);
}

/** A cached tool, following one alias ("bike" → "bicycle"). Null when it has never been built. */
export async function getTool(slug: string): Promise<Tool | null> {
  const entry = await read(slug);
  if (!entry) return null;
  if ("alias" in entry) {
    const target = await read(entry.alias);
    return target && !("alias" in target) ? target : null;
  }
  return entry;
}

export async function saveTool(tool: Tool): Promise<void> {
  await write(tool.slug, tool);
}

/** Point another spelling at a tool that is already saved. Never overwrites a real tool. */
export async function saveAlias(from: string, to: string): Promise<void> {
  if (from === to) return;
  const existing = await read(from);
  if (existing && !("alias" in existing)) return;
  await write(from, { alias: to });
}

/** Every cached tool, newest first, without the earlier versions (those are reached from their tool). Lists the folder each time (cheap); the tools themselves come from memory. */
export async function listTools(limit = 24): Promise<Tool[]> {
  let files: string[] = [];
  try {
    files = (await readdir(DIR)).filter((f) => f.endsWith(".json") && !splitSlug(f.slice(0, -5)).version);
  } catch {
    files = [];
  }
  const entries = await Promise.all(files.map((f) => read(f.slice(0, -5))));
  return entries
    .filter((e): e is Tool => !!e && !("alias" in e))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, limit);
}
