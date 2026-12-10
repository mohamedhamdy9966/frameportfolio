/**
 * Read-only client for the NestJS content API.
 *
 * The site is built to work with or without the API: every caller receives a
 * fallback (usually the constants in `src/constants/constants.js`) when the
 * API is unconfigured, slow or down. Nothing here may throw.
 *
 * Server components call these helpers directly, so the API base URL stays
 * server-side (no NEXT_PUBLIC_* needed) and the first paint already carries
 * live data. Client components call the same helpers through
 * `/api/content/site` and `/api/content/form-options`, which keep the base
 * URL off the browser bundle.
 *
 * Config:
 *  - API_URL       base URL of the NestJS server (e.g. http://localhost:3001)
 *  - API_VERSION   defaults to "v1"
 *  - CONTENT_TIMEOUT_MS  upstream timeout, default 4000
 */

const isServer = typeof window === "undefined";

/**
 * Base URL including the version segment on the server, or the local proxy
 * path in the browser. Null when the API is not configured (server only).
 *
 * In the browser the caller's path already starts with `/content/…`, so the
 * proxy base is just `/api`.
 */
export function apiBase() {
  if (!isServer) return "/api";
  const base = process.env.API_URL;
  if (!base) return null;
  const version = process.env.API_VERSION || "v1";
  return `${base.replace(/\/+$/, "")}/api/${version}`;
}

/**
 * Fetches `${apiBase()}${path}` and returns the `data` field of the API's
 * standard envelope. Returns `fallback` on any failure.
 */
export async function apiGet(path, fallback, { revalidate = 300 } = {}) {
  const base = apiBase();
  if (!base) return fallback;

  const timeoutMs = Number(process.env.CONTENT_TIMEOUT_MS || 4000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${base}${path}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      // Server-side fetches participate in Next's data cache; the browser
      // goes through the proxy route, which sets its own cache headers.
      ...(isServer ? { next: { revalidate } } : {}),
    });

    if (!response.ok) return fallback;

    const body = await response.json();
    return body?.data ?? fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shape-checks a value pulled from the API against a fallback. A malformed
 * or half-deployed API should never render an empty section, so any missing
 * or wrongly-typed field falls back to the static copy.
 */
export function pickList(value, fallback, isValid = () => true) {
  return Array.isArray(value) && value.length > 0 && value.every(isValid)
    ? value
    : fallback;
}

export const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;
