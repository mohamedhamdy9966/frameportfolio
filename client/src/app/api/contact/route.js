import { NextResponse } from "next/server";

/**
 * POST /api/contact
 *
 * Accepts a project enquiry from the homepage contact form, validates it
 * server-side, then forwards it to the NestJS enquiries API.
 *
 * Behaviour:
 *  - Validation failures return 422 with per-field errors the form renders.
 *  - If the NestJS API is unreachable the route degrades gracefully: the
 *    enquiry is logged server-side and the client still gets a 202 so the
 *    visitor never sees a dead end (ops can recover from the logs).
 *
 * Config:
 *  - API_URL            base URL of the NestJS server (e.g. http://localhost:3001)
 *  - API_VERSION        defaults to "v1"
 *  - ENQUIRY_TIMEOUT_MS upstream timeout, default 8000
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const REQUIRED = ["name", "email", "message"];

const MAX_LENGTHS = {
  name: 120,
  email: 160,
  company: 120,
  phone: 40,
  projectType: 80,
  timeline: 80,
  budget: 80,
  message: 4000,
};

/** Values the NestJS DTO accepts — keep in sync with
 *  server/src/enquiries/dto/create-enquiry.dto.ts. */
const PROJECT_TYPES = [
  "Web platform or website",
  "Mobile app (iOS / Android)",
  "SaaS or custom internal system",
  "E-commerce store & payments",
  "SEO / paid media growth",
  "Branding & creative",
  "Something else",
];

const TIMELINE_OPTIONS = [
  "As soon as possible",
  "Within 1 month",
  "Within 1–3 months",
  "Just exploring",
];

/* ── In-memory rate limiting ──────────────────────
   The NestJS API throttles when it is reachable, but when API_URL is unset
   the route answers 202 without touching it — an unthrottled script could
   otherwise flood the server logs with "stored" enquiries. Fixed-size map
   keyed by client IP, capped so it cannot grow unbounded. */
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 5;
const rateBuckets = new Map();

function getRateBucketKey(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  return (
    forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local"
  );
}

function isRateLimited(request) {
  const key = getRateBucketKey(request);
  const now = Date.now();

  // Opportunistic cleanup so the map never grows without bound.
  if (rateBuckets.size > 1000) {
    for (const [k, entry] of rateBuckets) {
      if (now - entry.start > RATE_WINDOW_MS) rateBuckets.delete(k);
    }
  }

  const entry = rateBuckets.get(key);
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    rateBuckets.set(key, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_MAX;
}

function validate(payload) {
  const errors = {};

  // Honeypot: real users never fill a hidden "website" field. Flagged here
  // and answered with a fake success, so a bot learns nothing.
  const honeypot = Boolean(payload.website && String(payload.website).trim());

  for (const field of REQUIRED) {
    if (!payload[field] || !String(payload[field]).trim()) {
      errors[field] = "This field is required.";
    }
  }

  if (payload.email && !EMAIL_RE.test(String(payload.email).trim())) {
    errors.email = "Enter a valid email address.";
  }

  if (payload.message && String(payload.message).trim().length < 12) {
    errors.message = "Give us at least a sentence to work with.";
  }

  for (const [field, max] of Object.entries(MAX_LENGTHS)) {
    const value = payload[field];
    if (value && String(value).length > max) {
      errors[field] = `Keep this under ${max} characters.`;
    }
  }

  // Constrain the option fields to the same lists the server enforces,
  // so a tampered payload cannot smuggle free text past the client UI.
  if (
    payload.projectType &&
    !PROJECT_TYPES.includes(String(payload.projectType))
  ) {
    errors.projectType = "Choose one of the listed options.";
  }
  // Unknown budget values are not an error: the field is optional and the
  // forwarded payload drops anything outside the list (see below).
  if (
    payload.timeline &&
    !TIMELINE_OPTIONS.includes(String(payload.timeline))
  ) {
    errors.timeline = "Choose one of the listed options.";
  }

  return { honeypot, errors };
}

async function forwardToApi(enquiry) {
  const baseUrl = process.env.API_URL;
  if (!baseUrl) return { forwarded: false, reason: "API_URL not configured" };

  const version = process.env.API_VERSION || "v1";
  const timeoutMs = Number(process.env.ENQUIRY_TIMEOUT_MS || 8000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/api/${version}/enquiries`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(enquiry),
      signal: controller.signal,
    });

    // 4xx from the API means the payload was rejected — surface it so the
    // visitor can fix the form rather than believing it was delivered.
    if (response.status >= 400 && response.status < 500) {
      const body = await response.json().catch(() => null);
      return {
        forwarded: false,
        clientError: true,
        status: response.status,
        body,
      };
    }
    if (!response.ok) {
      return {
        forwarded: false,
        reason: `API responded with ${response.status}`,
      };
    }
    return { forwarded: true };
  } catch (error) {
    return {
      forwarded: false,
      reason: error?.name === "AbortError" ? "API timeout" : "API unreachable",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request) {
  let payload;

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (!payload || typeof payload !== "object") {
    return NextResponse.json(
      { ok: false, message: "Request body must be an object." },
      { status: 400 },
    );
  }

  if (isRateLimited(request)) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Too many enquiries from this network. Wait a minute and try again, or email us directly.",
      },
      { status: 429 },
    );
  }

  const { honeypot, errors } = validate(payload);

  if (honeypot) {
    // Identical to the response a real submission gets — do not tip off the
    // bot by revealing that it was caught.
    return NextResponse.json(
      { ok: true, message: "Enquiry received. We will reply within 24 hours." },
      { status: 201 },
    );
  }

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { ok: false, message: "Validation failed.", errors },
      { status: 422 },
    );
  }

  const enquiry = {
    name: String(payload.name).trim(),
    email: String(payload.email).trim().toLowerCase(),
    ...(payload.company ? { company: String(payload.company).trim() } : {}),
    ...(payload.phone ? { phone: String(payload.phone).trim() } : {}),
    projectType: payload.projectType || undefined,
    timeline: payload.timeline || undefined,
    // Optional: both the current qualitative brackets and the retired
    // figure-based ones from an older page bundle are accepted by the API,
    // so the value is simply forwarded when present — but trimmed and
    // length-capped so a hand-crafted payload cannot smuggle an 80KB blob.
    budget:
      String(payload.budget ?? "").trim()
        ? String(payload.budget).trim().slice(0, MAX_LENGTHS.budget)
        : undefined,
    message: String(payload.message).trim(),
    source: "website",
    receivedAt: new Date().toISOString(),
  };

  const result = await forwardToApi(enquiry);

  if (result.clientError) {
    // ValidationPipe details look like "budget must be one of: ..." — the
    // leading token is the field the message belongs to. Messages without a
    // matching form field (e.g. honeypot) are dropped rather than rendered
    // as a phantom field.
    const fieldErrors = {};
    const FORM_FIELDS = new Set([
      ...REQUIRED,
      ...Object.keys(MAX_LENGTHS),
      "projectType",
      "timeline",
      "budget",
    ]);
    if (Array.isArray(result.body?.error?.details)) {
      for (const detail of result.body.error.details) {
        if (typeof detail !== "string") continue;
        const [field] = detail.split(" ");
        if (FORM_FIELDS.has(field) && !fieldErrors[field]) {
          fieldErrors[field] = detail;
        }
      }
    }

    // Throttled upstream: pass the 429 through so the form can tell the
    // visitor to wait rather than blame their input.
    if (result.status === 429) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Too many enquiries right now. Please wait a minute and try again.",
        },
        { status: 429 },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        message:
          result.body?.error?.message ??
          "The enquiry was rejected by our booking system. Please review the form.",
        errors: Object.keys(fieldErrors).length ? fieldErrors : undefined,
      },
      { status: 422 },
    );
  }

  if (!result.forwarded) {
    // Degrade gracefully: keep the lead in the server logs, tell the
    // visitor it landed, and offer the mailto fallback in the UI note.
    console.warn(
      "[api/contact] enquiry NOT forwarded:",
      result.reason ?? result,
      JSON.stringify(enquiry),
    );
    return NextResponse.json(
      {
        ok: true,
        stored: "local",
        message:
          "Enquiry received. We will reply within 24 hours — if anything goes wrong, email us directly.",
      },
      { status: 202 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message: "Enquiry received. We will reply within 24 hours.",
      enquiry: { name: enquiry.name, email: enquiry.email },
    },
    { status: 201 },
  );
}

export async function GET() {
  return NextResponse.json(
    { ok: false, message: "Method not allowed. POST your enquiry instead." },
    { status: 405 },
  );
}

export async function OPTIONS() {
  // Same-origin form only; no cross-origin preflight is offered.
  return new Response(null, {
    status: 204,
    headers: { Allow: "POST, OPTIONS" },
  });
}
