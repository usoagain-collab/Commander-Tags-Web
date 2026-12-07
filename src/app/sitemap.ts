import type { MetadataRoute } from "next";
import { anonApi } from "@/api/anon";
import { siteOrigin } from "@/lib/checkin/checkin";

// Public pages, every public deck people built, every precon deck (public decks owned by the precon account) and a page per commander of a public
// deck, so search engines can find them. Always on the real address (deckgenome.com): when it followed the request's
// host, crawling the old vercel.app address listed every page a second time there (Search Console, Dec 7, 2026).
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteOrigin();
  const pages: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/precons`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/browse`, changeFrequency: "daily", priority: 0.7 },
    { url: `${base}/market`, changeFrequency: "daily", priority: 0.5 },
    { url: `${base}/guide`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
  const api = anonApi();
  const { data } = await api.browse.preconDeckIds();
  for (const d of data ?? []) pages.push({ url: `${base}/decks/${d.id}`, lastModified: d.updated_at, changeFrequency: "monthly", priority: 0.6 });
  const { data: built } = await api.browse.publicUserDeckIds();
  for (const d of built ?? []) pages.push({ url: `${base}/decks/${d.id}`, lastModified: d.updated_at, changeFrequency: "weekly", priority: 0.6 });
  // Commander pages (V3) for every commander that leads a public deck, precons included.
  const { data: leads } = await api.browse.publicCommanderIds();
  for (const id of new Set((leads ?? []).map((r) => r.oracle_id as string)))
    pages.push({ url: `${base}/commanders/${id}`, changeFrequency: "weekly", priority: 0.5 });
  return pages;
}
