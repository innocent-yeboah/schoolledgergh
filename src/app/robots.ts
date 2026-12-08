import type { MetadataRoute } from "next";
import { crawlerRobots } from "@/lib/seo/indexing";

export default function robots(): MetadataRoute.Robots {
  return crawlerRobots();
}
