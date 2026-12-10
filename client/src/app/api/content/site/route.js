import { proxyContent } from "../../../../lib/content-proxy";

/**
 * GET /api/content/site
 *
 * Browser-safe read-only access to the live site config (contact details,
 * hero stats, socials) for client components. See lib/content-proxy.js for
 * the allowlist and upstream behaviour.
 */
export const dynamic = "force-dynamic";

export async function GET(request) {
  return proxyContent(request, "site");
}
