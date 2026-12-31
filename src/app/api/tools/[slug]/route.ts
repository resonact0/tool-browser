import type { NextRequest } from "next/server";
import { subscribeToBuild } from "@/lib/tools/build";
import { fromThisSite, streamResponse, wantsFresh } from "@/lib/tools/http";
import { isSlug, queryFor } from "@/lib/tools/slug";

/**
 * GET /api/tools/[slug]?q=<what was typed>
 * Newline-delimited JSON, one BuildEvent per line (see lib/tools/types.ts).
 * ?fresh=1 rebuilds a cached tool, outside production only.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!fromThisSite(request)) return new Response(null, { status: 403 });
  const { slug } = await params;
  if (!isSlug(slug)) return Response.json({ error: "That is not a valid tool address." }, { status: 400 });

  const query = queryFor(slug, request.nextUrl.searchParams.get("q"));
  return streamResponse(await subscribeToBuild(slug, query, { fresh: wantsFresh(request) }));
}
