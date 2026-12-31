import type { NextRequest } from "next/server";

/**
 * A request can start a build, which costs money or plan usage. So only this
 * site's own pages may ask: another website cannot start one with an image tag
 * or a link. Requests with no such header (curl, the seed script) are let in.
 */
export function fromThisSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  return request.method === "GET" && (!site || site === "same-origin" || site === "none");
}

/** ?fresh=1 rebuilds a cached tool, outside production only. */
export function wantsFresh(request: NextRequest): boolean {
  return request.nextUrl.searchParams.get("fresh") === "1" && process.env.NODE_ENV !== "production";
}

export function streamResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
