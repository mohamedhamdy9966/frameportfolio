/**
 * Resolves the site's contact details and form options.
 *
 * Order of preference:
 *  1. Live values from the NestJS content API (so a phone number or an option
 *     list is changed in one place and every surface follows).
 *  2. The static copy in `constants.js` — the API is optional by design.
 *
 * Server components call this directly; client components call it inside an
 * effect, where it goes through `/api/content/...` instead.
 */
import {
  budgetRanges,
  projectTypes,
  siteConfig,
  timelineOptions,
} from "../constants/constants";
import { apiGet, isNonEmptyString, pickList } from "./api";

const CONTACT_FIELDS = [
  "brand",
  "tagline",
  "phoneDisplay",
  "phoneHref",
  "whatsapp",
  "email",
  "address",
  "workingHours",
  "responseTime",
];

/**
 * Merges only the well-formed fields from the API over the static config.
 * `workingHours` is normalised to include the timezone (the API keeps the
 * two separate, the site prints them together).
 */
export function mergeSiteConfig(live) {
  if (!live || typeof live !== "object") return siteConfig;

  const merged = { ...siteConfig };
  for (const field of CONTACT_FIELDS) {
    if (isNonEmptyString(live[field])) merged[field] = live[field];
  }

  if (
    isNonEmptyString(live.workingHours) &&
    isNonEmptyString(live.timezone) &&
    !live.workingHours.includes(live.timezone)
  ) {
    merged.workingHours = `${live.workingHours} (${live.timezone})`;
  }

  return merged;
}

export async function getSiteConfig() {
  const live = await apiGet("/content/site", null);
  return mergeSiteConfig(live);
}

export async function getFormOptions() {
  const live = await apiGet("/content/form-options", null);

  return {
    projectTypes: pickList(live?.projectTypes, projectTypes, isNonEmptyString),
    budgetRanges: pickList(live?.budgetRanges, budgetRanges, isNonEmptyString),
    timelines: pickList(live?.timelines, timelineOptions, isNonEmptyString),
  };
}
