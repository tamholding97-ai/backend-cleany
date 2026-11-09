import { SITE_URL } from "@/lib/seo";

// /robots.txt: everything may be indexed except the API
export default function robots() {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: "/api/" }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
