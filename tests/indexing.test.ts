import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crawlerRobots, indexingHeaders, pageRobots, xRobotsTag } from "@/lib/seo/indexing";

describe("search indexing", () => {
  it("tells crawlers not to index or follow", () => {
    expect(pageRobots).toEqual({ index: false, follow: false });
    expect(xRobotsTag).toBe("noindex, nofollow");
    expect(indexingHeaders()).toEqual([{ key: "X-Robots-Tag", value: "noindex, nofollow" }]);
  });

  it("keeps HTML crawlable so the noindex directive can be seen", () => {
    expect(crawlerRobots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
    });
  });

  it("marks the offline document itself", () => {
    const html = readFileSync("public/offline.html", "utf8");
    expect(html).toContain(`name="robots" content="${xRobotsTag}"`);
  });
});
