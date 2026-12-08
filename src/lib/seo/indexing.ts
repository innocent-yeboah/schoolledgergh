import type { Metadata, MetadataRoute } from "next";

/**
 * Directive for every HTML response. Crawlers only honour it after they fetch
 * the page, so robots.txt must keep those URLs crawlable.
 */
export const pageRobots = {
  index: false,
  follow: false,
} as const satisfies NonNullable<Metadata["robots"]>;

export const xRobotsTag = "noindex, nofollow";

export function indexingHeaders(): { key: string; value: string }[] {
  return [{ key: "X-Robots-Tag", value: xRobotsTag }];
}

/**
 * Allow crawling. `Disallow: /` would stop Google from fetching the HTML, so
 * it would never see the noindex directive and could keep the URL indexed.
 */
export function crawlerRobots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
  };
}
