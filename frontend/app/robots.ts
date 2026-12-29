import type { MetadataRoute } from "next"
import { SITE_URL } from "@/lib/site"

/** Everyone may read the pages, the crawlers of AI assistants included. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: "/api/" }, sitemap: `${SITE_URL}/sitemap.xml` }
}
