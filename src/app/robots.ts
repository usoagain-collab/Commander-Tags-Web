import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/checkin/checkin";

// The sitemap link always names the real address (NEXT_PUBLIC_SITE_URL, default deckgenome.com), so a crawl of the old
// vercel.app address leads back to it instead of listing every page twice (Search Console, Dec 7, 2026).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/settings", "/collection", "/wishlist"] },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
