"use client";

/** Height of the sticky header plus a little breathing room. */
const HEADER_OFFSET = 90;

/**
 * Scrolls to an in-page section, clearing the sticky header, and records the
 * hash in the URL.
 *
 * Pass the click event to keep the default anchor behaviour only when the
 * target is missing (e.g. a deep link to a section that did not render).
 * Without an event it is a programmatic scroll.
 */
export function scrollToSection(href, event) {
  if (typeof document === "undefined") return;
  if (!href || !href.startsWith("#")) return;

  const target = document.getElementById(href.slice(1));
  if (!target) return;

  if (event) event.preventDefault();

  const top =
    target.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET;
  window.scrollTo({ top, behavior: "smooth" });
  window.history.replaceState(null, "", href);
}

/**
 * Scrolls to `location.hash` once on mount. Opening `/#contact` from another
 * page, a 404 link or a shared URL lands on the right section instead of the
 * top of the page.
 */
export function scrollToHashOnLoad() {
  if (typeof window === "undefined") return;
  const { hash } = window.location;
  if (!hash || hash.length < 2) return;

  // Wait a frame so the sections have mounted and laid out.
  window.requestAnimationFrame(() => {
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    window.scrollTo({
      top: target.getBoundingClientRect().top + window.scrollY - HEADER_OFFSET,
      behavior: "auto",
    });
  });
}
