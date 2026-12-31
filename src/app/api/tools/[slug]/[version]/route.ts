import type { NextRequest } from "next/server";
import { subscribeToVersion } from "@/lib/tools/build";
import { fromThisSite, streamResponse, wantsFresh } from "@/lib/tools/http";
import { getTool } from "@/lib/tools/store";

/**
 * GET /api/tools/[slug]/[version]
 * An earlier version of a saved tool, as the same stream of events. Only steps
 * in the tool's saved history can be asked for.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/tools/[slug]/[version]">) {
  if (!fromThisSite(request)) return new Response(null, { status: 403 });
  const { slug, version } = await params;
  const tool = await getTool(slug);
  const stream = tool && (await subscribeToVersion(tool, version, { fresh: wantsFresh(request) }));
  if (!stream) return Response.json({ error: "We do not know that version." }, { status: 404 });
  return streamResponse(stream);
}
