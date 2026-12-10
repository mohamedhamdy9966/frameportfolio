const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://taxidigital.solutions";

/**
 * The site is a single-page experience.
 *
 * Section anchors (#contact, #projects, …) are deliberately NOT listed as
 * separate URLs: search engines treat `/#contact` as the same document as
 * `/`, so listing them only produces duplicate entries pointing at one page.
 * The homepage is the one indexable URL.
 */
export default function sitemap() {
  return [
    {
      url: `${SITE_URL}/`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 1,
    },
  ];
}
