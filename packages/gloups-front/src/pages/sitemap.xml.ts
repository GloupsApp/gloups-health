import { site } from "../data/site";

export const GET = (): Response =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site.url}</loc><lastmod>${site.updated}</lastmod></url>
  <url><loc>${site.url}privacy</loc><lastmod>${site.updated}</lastmod></url>
  <url><loc>${site.url}terms</loc><lastmod>${site.updated}</lastmod></url>
  <url><loc>${site.url}support</loc><lastmod>${site.updated}</lastmod></url>
  <url><loc>${site.url}delete-account</loc><lastmod>${site.updated}</lastmod></url>
</urlset>
`,
    { headers: { "Content-Type": "application/xml" } }
  );
