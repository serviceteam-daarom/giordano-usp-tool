// Compares our products with the sitemap of giordanoglobal.com. Changes nothing itself.
export const SITE = 'https://giordanoglobal.com/';
export const SITEMAPS = { products: `${SITE}cpm_product-sitemap.xml`, pages: `${SITE}page-sitemap.xml` };

const norm = (url) => String(url ?? '').toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
const slug = (url) => norm(url).split('/').pop();
const title = (url) => slug(url).split('-').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ');

/**
 * `entries`: product pages from the sitemap ({ url, lastmod, image }).
 * `pages`: other pages, only used to see whether an address still exists.
 */
export function compareWithSite(own, entries, pages = []) {
  const byUrl = new Map(entries.map((e) => [norm(e.url), e]));
  const bySlug = new Map(entries.map((e) => [slug(e.url), e]));
  const other = new Set(pages.map((e) => norm(e.url)));
  const used = new Set();
  const out = { new: [], changed: [], moved: [], gone: [], no_link: [], without_photo: [], unchanged: 0 };
  for (const p of own) {
    if (!p.url) {
      if (p.status === 'active') out.no_link.push({ product: p });
      continue;
    }
    const hit = byUrl.get(norm(p.url)) ?? bySlug.get(slug(p.url));
    if (hit) used.add(norm(hit.url));
    if (hit?.image && !p.image) out.without_photo.push({ product: p, image: hit.image });
    if (!hit && !other.has(norm(p.url))) {
      if (p.status === 'active') out.gone.push({ product: p });
      continue;
    }
    if (hit && norm(hit.url) !== norm(p.url) && !other.has(norm(p.url))) {
      out.moved.push({ product: p, url: hit.url });
      continue;
    }
    const seen = p.checkedAt ?? p.createdAt;
    if (hit?.lastmod && seen && new Date(hit.lastmod) > new Date(seen)) out.changed.push({ product: p, on: hit.lastmod.slice(0, 10) });
    else out.unchanged++;
  }
  out.new = entries.filter((e) => !used.has(norm(e.url))).map((e) => ({ url: e.url, name: title(e.url), image: e.image ?? null, on: e.lastmod?.slice(0, 10) ?? null }));
  return out;
}
