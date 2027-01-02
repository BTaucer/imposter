import type { MetadataRoute } from "next"
import { SITE_URL } from "@/lib/site"

/** Everyone may read the pages, the crawlers of AI assistants included; the admin is nobody's to read. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin"] }, sitemap: `${SITE_URL}/sitemap.xml` }
}
