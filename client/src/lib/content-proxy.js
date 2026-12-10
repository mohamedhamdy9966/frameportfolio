/**
 * Server-side helper for the `/api/content/*` read-only proxy routes.
 *
 * Client components never talk to the NestJS API directly — the base URL is
 * server-only — so these routes forward a small, explicit allowlist of public
 * content resources and re-shape the API envelope into `{ ok, data }`.
 *
 * Only GET is exposed and only read-only content endpoints are reachable; the
 * enquiry/admin surface stays on the API itself.
 */
import { NextResponse } from "next/server";

export function upstreamUrl(resource) {
  const base = process.env.API_URL;
  if (!base) return null;
  const version = process.env.API_VERSION || "v1";
  return `${base.replace(/\/+$/, "")}/api/${version}/content/${resource}`;
}

export async function proxyContent(request, resource) {
  const target = upstreamUrl(resource);
  if (!target) {
    return NextResponse.json(
      { ok: false, message: "Content API is not configured." },
      { status: 503 },
    );
  }

  const search = request.nextUrl.searchParams.toString();
  const timeoutMs = Number(process.env.CONTENT_TIMEOUT_MS || 4000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${target}${search ? `?${search}` : ""}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      return NextResponse.json(
        { ok: false, message: `Upstream responded with ${response.status}.` },
        { status: 502 },
      );
    }

    const body = await response.json();
    return NextResponse.json(
      { ok: true, data: body?.data ?? null },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message:
          error?.name === "AbortError"
            ? "Content API timed out."
            : "Content API is unreachable.",
      },
      { status: 504 },
    );
  } finally {
    clearTimeout(timer);
  }
}
