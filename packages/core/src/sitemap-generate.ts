// Builds an XML sitemap from a crawl run: pages that answered 200 under their own URL, are not noindex and do
// not point their canonical elsewhere. priority and changefreq are left out (Google ignores them). lastmod is
// written only when the site's own sitemap gave one for that URL (the crawl cannot know it); it is never invented.
import type { Store } from "./db/store.js";
import { comparableUrl } from "./domain.js";
import { isNoindexRow } from "./indexability.js";

const MAX_URLS = 50_000; // sitemap protocol limit per file

const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function generateSitemap(store: Store, siteId: string, runId: string): { xml: string; urls: number; omitted: number; withLastmod: number } {
  const rows = store.sqlite
    .prepare(
      `SELECT p.url AS url, r.status AS status, r.final_url AS finalUrl, r.redirect_chain_json AS redirect, r.canonical AS canonical,
              r.hreflang_json AS hreflang, p.lastmod AS lastmod, r.signals_json AS signals, r.errors_json AS errors
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id = ? AND p.site_id = ? ORDER BY p.url`,
    )
    .all(runId, siteId) as { url: string; status: number | null; finalUrl: string | null; redirect: string | null; canonical: string | null; hreflang: string | null; lastmod: string | null; signals: string | null; errors: string | null }[];
  const keep = rows.filter(
    (r) =>
      r.status === 200 && JSON.parse(r.errors ?? "[]").length === 0 && // non-HTML carries NOT_HTML
      JSON.parse(r.redirect ?? "[]").length === 0 &&
      !isNoindexRow(r.signals) && (!r.canonical || (r.finalUrl !== null && comparableUrl(r.canonical) === comparableUrl(r.finalUrl))),
  );
  const listed = keep.slice(0, MAX_URLS);
  const entries = listed.map((r) => {
    const alternates = (JSON.parse(r.hreflang ?? "[]") as { lang: string; href: string }[]).map(
      (a) => `\n    <xhtml:link rel="alternate" hreflang="${escape(a.lang)}" href="${escape(a.href)}"/>`,
    );
    const lastmod = r.lastmod ? `\n    <lastmod>${escape(r.lastmod)}</lastmod>` : "";
    return `  <url>\n    <loc>${escape(r.url)}</loc>${lastmod}${alternates.join("")}\n  </url>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`;
  return { xml, urls: listed.length, omitted: rows.length - listed.length, withLastmod: listed.filter((r) => r.lastmod).length };
}
