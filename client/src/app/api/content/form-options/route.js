import { proxyContent } from "../../../../lib/content-proxy";

/**
 * GET /api/content/form-options
 *
 * The project-type / budget / timeline lists the quote form renders. Served
 * from the API so the form and the server validation never drift apart.
 */
export const dynamic = "force-dynamic";

export async function GET(request) {
  return proxyContent(request, "form-options");
}
