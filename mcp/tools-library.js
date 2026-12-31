// Bulk import, comparing with the website, what is missing, history, calculator
// and links for customers.
import { obj, str, int, bool, list } from './schema.js';
import { ToolError } from './protocol.js';
import { check, loadBrands, loadProducts, getComparison, productLine, withLibrary } from './workspace.js';
import { PRODUCT_ID, COMPARISON_ID, PRODUCT_FIELDS, URL_FIELD, VARIANT, changed, https, photo, newProductRow, productPatch, sameUrl, variant } from './shared.js';
import { brandFromRow, shareFromRow, changeFromRow } from '../src/domain/rows.js';
import { gaps, KINDS } from '../src/domain/gaps.js';
import { compareWithSite, SITE, SITEMAPS } from '../src/domain/sync.js';
import { orderLoad } from '../src/domain/load.js';
import { LANGUAGES, textsOf, fixedTerms, translationProblem, translateContent } from '../src/domain/translate.js';
import * as C from '../src/domain/compare.js';

/** Runs `fn` for every item, a few at a time, and keeps the order. */
async function each(items, atOnce, fn) {
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const SHARE_INPUT = {
  comparison_id: { ...COMPARISON_ID, description: 'A saved comparison: the customer sees our product against every competitor in it' },
  product_id: int('Giordano product, instead of comparison_id', { minimum: 1 }),
  competitor_ids: list(int('Competitor product id', { minimum: 1 }), 'Together with product_id', { minItems: 1, maxItems: 4 }),
  variant: VARIANT('our product'),
  show_competitor_names: bool('Show the names of the competitors. Default true.'),
  show_competitor_logos: bool('Show the logos of the competitors. Default false. Only works together with their names. Ask the user before you turn this on.'),
  show_table: bool('Show the table with specifications, also where a competitor is stronger. Default true.'),
  message: str('Personal message to the customer, in English', { maxLength: 1000 }),
  leave_out: list(obj({ competitor_id: int('Competitor product id', { minimum: 1 }), key: str('Key of the selling point, from get_sales_brief', { maxLength: 75 }) }, ['competitor_id', 'key']), 'Selling points to leave out', { maxItems: 12 }),
};

/** What a customer would see: { title, content, fixed }. */
async function shared(a, db) {
  if (!a.comparison_id && !(a.product_id && a.competitor_ids)) throw new ToolError('Pass comparison_id, or product_id and competitor_ids.');
  const d = a.comparison_id ? await getComparison(db, a.comparison_id) : null;
  return withLibrary(db, (products) => {
    const ids = d ? d.list : [a.product_id, ...a.competitor_ids];
    const all = ids.map((id) => products.find((p) => p.id === id)).filter(Boolean);
    const base = all.find((p) => p.own);
    const rivals = all.filter((p) => !p.own);
    if (!base || !rivals.length) throw new ToolError('This needs one Giordano product and at least one competitor.');
    const own = variant(base, a.variant);
    const content = C.shareSet(own, rivals, d, { skip: (a.leave_out ?? []).map((x) => `${x.competitor_id}:${x.key}`), showNames: a.show_competitor_names ?? true, showLogos: a.show_competitor_logos ?? false, message: a.message ?? '', table: a.show_table ?? true });
    if (!content.rivals.some((r) => r.points.length)) throw new ToolError('There is no selling point to share yet. Fill in more details of the products.');
    return { title: `${own.name} against ${C.companies(rivals).map((r) => r.brand).join(', ')}`.slice(0, 160), content, fixed: fixedTerms(C.groupOf(own), content) };
  });
}

const brandLine = (b, appUrl, products) => ({ id: b.id, name: b.name, logo: b.logo ? new URL(b.logo, appUrl).href : null, website: b.website || null, country: b.country || null, giordano_brand: b.own, ...(products === undefined ? {} : { products }) });

export const LIBRARY_TOOLS = [
  {
    name: 'list_brands',
    title: 'List brands',
    role: 'viewer',
    kind: 'read',
    description: 'All brands with their logo, website, country and number of products. Every product belongs to one brand. Competitor companies with their products and claims: list_companies.',
    input: obj({ search: str('Part of the name', { maxLength: 45 }), without_logo: bool('Only brands that have no logo yet') }),
    async run({ search, without_logo }, { db, appUrl }) {
      const [brands, products] = await Promise.all([loadBrands(db), loadProducts(db)]);
      const q = search?.trim().toLowerCase();
      const hits = brands.filter((b) => (!q || b.name.toLowerCase().includes(q)) && (!without_logo || !b.logo));
      return { count: hits.length, brands: hits.map((b) => brandLine(b, appUrl, products.filter((p) => p.brandId === b.id).length)) };
    },
  },
  {
    name: 'save_brand',
    title: 'Save brand',
    role: 'editor',
    kind: 'write',
    web: true,
    description:
      "Adds a brand, or changes the brand with this name. Only the fields you pass change. To rename a brand pass brand_id with the new name: it changes on all its products. The logo is copied into Tray Studio; an SVG is cleaned first. When the logo fails the rest is still saved, with a warning. Take the logo from the brand's own website. Giordano's own brand can only be changed by an admin.",
    input: obj(
      {
        name: str('Name of the brand or company', { minLength: 1, maxLength: 45 }),
        brand_id: int('Only to rename: the brand to change, from list_brands', { minimum: 1 }),
        logo_url: str('Address of the logo, https. PNG, WebP or SVG up to 512 kB. Empty text removes the logo.', { maxLength: 1000 }),
        website: URL_FIELD('Website of the brand, https. Empty text removes it.'),
        country: str('Country of the brand, English name. Empty text removes it.', { maxLength: 60 }),
      },
      ['name'],
    ),
    async run(a, ctx) {
      const { db } = ctx;
      const name = a.name.trim();
      const brands = await loadBrands(db);
      const same = brands.find((b) => b.name.trim().toLowerCase() === name.toLowerCase());
      const old = a.brand_id ? brands.find((b) => b.id === a.brand_id) : same;
      if (a.brand_id && !old) throw new ToolError('No brand with this id. Use list_brands.');
      if (same && old && same.id !== old.id) throw new ToolError(`There is already a brand called ${same.name}, with id ${same.id}.`);
      if (old?.own && ctx.role !== 'admin') throw new ToolError("Giordano's own brand can only be changed by an admin.");
      const patch = {};
      if (!old || (a.brand_id && old.name !== name)) patch.name = name;
      if (a.website !== undefined) patch.website = a.website ? https(a.website) : null;
      if (a.country !== undefined) patch.country = a.country.trim() || null;
      let warning;
      if (a.logo_url === '') patch.logo_path = null;
      else if (a.logo_url) {
        const saved = await photo(ctx, a.logo_url, 'logo');
        warning = saved.warning;
        if (saved.image) patch.logo_path = saved.image;
      }
      if (!Object.keys(patch).length) throw new ToolError(warning?.replace(' The rest was.', '') ?? `Nothing to change: ${old.name} already exists. Pass a logo, website or country.`);
      const t = db.from('brands');
      const brand = brandFromRow(changed(check(await (old ? t.update(patch).eq('id', old.id) : t.insert(patch)).select()), 'brand'));
      return { [old ? 'changed' : 'created']: brandLine(brand, ctx.appUrl), ...(warning ? { warning } : {}) };
    },
  },
  {
    name: 'import_products',
    title: 'Import products',
    role: 'editor',
    kind: 'write',
    web: true,
    description:
      'Adds up to 25 products in one call. dry_run is true by default: it checks everything and saves nothing. Show the result to the user, then call again with dry_run false. A product whose page address, or brand and name, is already in the library counts as a duplicate. A photo that cannot be copied gives a warning, never a refusal.',
    input: obj(
      {
        products: list(obj(PRODUCT_FIELDS, ['brand', 'name']), 'Products, with the same fields as create_product', { minItems: 1, maxItems: 25 }),
        dry_run: bool('Only check. Default true.'),
        on_duplicate: str('skip: leave the existing product as it is (default). update: change only the fields you pass.', { enum: ['skip', 'update'] }),
      },
      ['products'],
    ),
    async run({ products, dry_run = true, on_duplicate = 'skip' }, ctx) {
      const library = await loadProducts(ctx.db);
      const name = (p) => `${p.brand} ${p.name}`.trim().toLowerCase();
      const plan = [];
      for (const [i, item] of products.entries()) {
        const line = { index: i, product: `${item.brand} ${item.name}` };
        const twin = library.find((p) => name(p) === name(item)) ?? library.find((p) => sameUrl(p.url, item.url) && !products.some((x, j) => j !== i && sameUrl(x.url, item.url)));
        const earlier = products.slice(0, i).findIndex((x) => name(x) === name(item));
        try {
          if (earlier >= 0) plan.push({ ...line, action: 'skip', why: `Same product as index ${earlier} in this list` });
          else if (twin && on_duplicate === 'skip') plan.push({ ...line, action: 'skip', why: 'Already in the library', product_id: twin.id });
          else if (twin) {
            if (twin.own && ctx.role !== 'admin') throw new ToolError("Giordano's own products can only be changed by an admin.");
            const { patch } = await productPatch(twin, { ...item, image_url: undefined }, ctx);
            const nothing = !Object.keys(patch).length && !item.image_url;
            plan.push({ ...line, action: nothing ? 'skip' : 'update', product_id: twin.id, ...(nothing ? { why: 'Nothing changed' } : { changes: [...Object.keys(patch), ...(item.image_url ? ['photo'] : [])] }), patch, item });
          } else plan.push({ ...line, action: 'create', row: await newProductRow(item, ctx), item });
        } catch (err) {
          if (!(err instanceof ToolError)) throw err;
          plan.push({ ...line, action: 'refused', why: err.message });
        }
      }
      const count = (list, action) => list.filter((x) => x.action === action).length;
      const totals = (list) => ({ create: count(list, 'create'), update: count(list, 'update'), skip: count(list, 'skip'), refused: count(list, 'refused') });
      const visible = ({ row: _row, patch: _patch, item: _item, ...x }) => x;
      if (dry_run) return { dry_run: true, saved: false, totals: totals(plan), products: plan.map(visible), next: 'Nothing was saved. Call again with dry_run false to save.' };

      const done = await each(plan, 5, async (x) => {
        if (x.action !== 'create' && x.action !== 'update') return visible(x);
        const { image, warning } = await photo(ctx, x.item.image_url);
        const { db } = ctx;
        const result = x.action === 'create' ? await db.from('products').insert({ ...x.row, image_path: image }).select('id') : Object.keys(x.patch).length || image ? await db.from('products').update({ ...x.patch, ...(image ? { image_path: image } : {}) }).eq('id', x.product_id).select('id') : { data: [{ id: x.product_id }] };
        if (result.error || !result.data?.length) return { ...visible(x), action: 'refused', why: result.error ? `The database refused it: ${String(result.error.message).slice(0, 160)}` : 'Your role may not change this product' };
        return { ...visible(x), product_id: result.data[0].id, ...(warning ? { warning } : {}) };
      });
      return { dry_run: false, totals: totals(done), products: done };
    },
  },
  {
    name: 'sync_giordano_products',
    title: 'Compare with our website',
    role: 'editor',
    kind: 'read',
    web: true,
    description:
      'Compares the Giordano products with the sitemap of giordanoglobal.com: new pages, pages that changed since the product was last compared, addresses that moved, products that are gone, and photos we still miss. Changes nothing. Use import_products for new ones, update_product with compared_with_website true after an update, and status discontinued for products that are gone. Ask the user first.',
    input: obj({}),
    async run(_args, ctx) {
      const [products, site, pages] = await Promise.all([
        loadProducts(ctx.db),
        ctx.call('read-page', { url: SITEMAPS.products, starts_with: `${SITE}products/` }),
        ctx.call('read-page', { url: SITEMAPS.pages, starts_with: SITE }),
      ]);
      // An empty answer would make every product look gone.
      if (!site.sitemap?.entries.length || !pages.sitemap?.entries.length) throw new ToolError('The sitemap of the website could not be read. Try again later.');
      const r = compareWithSite(products.filter((p) => p.own), site.sitemap?.entries ?? [], pages.sitemap?.entries ?? []);
      const brief = ({ product, ...x }) => ({ product_id: product.id, name: product.name, address: product.url, ...x });
      return {
        checked_against: SITEMAPS.products,
        pages_on_website: site.sitemap?.entries.length ?? 0,
        new: r.new,
        changed: r.changed.map(brief),
        moved: r.moved.map(({ url, ...x }) => brief({ ...x, new_address: url })),
        gone: r.gone.map(brief),
        without_link: r.no_link.map(brief),
        photo_available: r.without_photo.map(({ image, ...x }) => brief({ ...x, image_url: image })),
        unchanged: r.unchanged,
      };
    },
  },
  {
    name: 'list_missing_data',
    title: 'What is missing',
    role: 'viewer',
    kind: 'read',
    description: 'Giordano products without a photo, without competitors, without an important specification, or with a value that still has to be checked. One list to work through.',
    input: obj({ product_group_id: int('Only this product group', { minimum: 1 }), only: str('Only products with this gap', { enum: Object.keys(KINDS) }) }),
    async run({ product_group_id, only }, { db }) {
      return withLibrary(db, (products) => {
        const all = products.filter((p) => p.own && p.status === 'active' && (!product_group_id || p.groupId === product_group_id)).map((p) => ({ p, g: gaps(p) }));
        const rows = all.filter(({ g }) => (only ? KINDS[only][1](g) : Object.values(KINDS).some(([, test]) => test(g))));
        return {
          products_checked: all.length,
          totals: Object.fromEntries(Object.entries(KINDS).map(([k, [, test]]) => [k, all.filter(({ g }) => test(g)).length])),
          products: rows.map(({ p, g }) => ({ product_id: p.id, name: p.name, group: C.groupOf(p).name, no_photo: g.photo, no_competitors: g.competitors, missing_important: g.important, missing_other: g.other, to_check: g.doubt })),
        };
      });
    },
  },
  {
    name: 'list_history',
    title: 'History of changes',
    role: 'viewer',
    kind: 'read',
    description: 'Who changed, added or deleted what in products, brands, product groups and comparisons, newest first. Every change has a change_id with which restore_version goes back to just before it.',
    input: obj({ product_id: PRODUCT_ID, comparison_id: COMPARISON_ID, product_group_id: int('Product group id', { minimum: 1 }), brand_id: int('Brand id', { minimum: 1 }), limit: int('Default 30', { minimum: 1, maximum: 100 }) }),
    async run({ product_id, comparison_id, product_group_id, brand_id, limit = 30 }, { db }) {
      let query = db.from('change_log').select('*').order('id', { ascending: false }).limit(limit);
      const [table, id] = product_id ? ['products', product_id] : comparison_id ? ['comparisons', comparison_id] : product_group_id ? ['product_groups', product_group_id] : brand_id ? ['brands', brand_id] : [];
      if (table) query = query.eq('table_name', table).eq('row_id', String(id));
      return {
        changes: check(await query)
          .map(changeFromRow)
          .map((c) => ({
            change_id: c.id,
            what: `${{ products: 'product', product_groups: 'product group', comparisons: 'comparison', brands: 'brand' }[c.table]} ${c.label}`,
            id: c.rowId,
            action: c.action,
            by: c.by || 'the system',
            at: c.at,
            ...(c.action === 'update' ? { was: Object.fromEntries(c.columns.filter((k) => k !== 'raw_text').map((k) => [k, c.before?.[k] ?? null])), became: c.after } : {}),
            can_restore: !!c.before,
          })),
      };
    },
  },
  {
    name: 'restore_version',
    title: 'Go back to a version',
    role: 'editor',
    kind: 'delete',
    description: 'Puts a product, group or comparison back to how it was just before one change, or brings back something that was deleted. Later changes to the same item are undone too. Show the user what will change and ask first. The restore is logged and can be undone the same way.',
    input: obj({ change_id: int('From list_history', { minimum: 1 }) }, ['change_id']),
    async run({ change_id }, { db }) {
      return { restored: check(await db.rpc('restore_version', { p_id: change_id })), to: `the version before change ${change_id}` };
    },
  },
  {
    name: 'calculate_order',
    title: 'Pieces, pallets and containers',
    role: 'viewer',
    kind: 'read',
    description: 'For every product group: how many pieces, pallets and containers a customer needs, and the empty weight. Pass pieces, or eggs_or_birds for products that hold eggs or birds. For a range such as 18 to 20 birds it uses the lowest number.',
    input: obj(
      { product_ids: list(PRODUCT_ID, 'Products to calculate', { minItems: 1, maxItems: 20 }), pieces: int('Number of pieces', { minimum: 1, maximum: 100000000 }), eggs_or_birds: int('Number of eggs or birds, instead of pieces', { minimum: 1, maximum: 100000000 }), variant: VARIANT('the product, when you pass one product') },
      ['product_ids'],
    ),
    async run({ product_ids, pieces, eggs_or_birds, variant: wanted }, { db }) {
      if (!pieces === !eggs_or_birds) throw new ToolError('Pass pieces, or eggs_or_birds.');
      const products = await loadProducts(db);
      return {
        results: product_ids.map((id) => {
          const found = products.find((x) => x.id === id);
          if (!found) throw new ToolError(`No product with id ${id}.`);
          const p = product_ids.length === 1 ? variant(found, wanted) : found;
          const r = orderLoad(p, { pieces, amount: eggs_or_birds });
          if (!r) return { ...productLine(p), problem: 'We do not know how many eggs or birds fit in one piece. Pass pieces instead.' };
          return {
            product_id: id,
            name: C.fullName(p),
            pieces: r.pieces,
            ...(r.holds ? { one_piece_holds: `${r.holds.text} (${r.holds.what})` } : {}),
            empty_weight_kg: r.emptyKg,
            packing: r.packs,
            containers: r.containers.length ? r.containers.map((c) => ({ type: c.name, pieces_per_container: c.per, needed: c.number, last_one_filled_percent: c.lastFilled })) : 'Container numbers are not known for this product.',
          };
        }),
        remember: 'Weights exclude eggs, birds and packaging. Mixed loads and local weight limits are not included.',
      };
    },
  },
  {
    name: 'preview_customer_page',
    title: 'Preview for a customer',
    role: 'viewer',
    kind: 'read',
    description: 'What a customer would see for a comparison, without making a link. Also returns every text to translate and the terms that must stay in English, for create_customer_link in another language.',
    input: obj(SHARE_INPUT),
    async run(a, { db }) {
      const { title, content, fixed } = await shared(a, db);
      return { title, customer_sees: content, texts_to_translate: textsOf(content), keep_exactly: fixed };
    },
  },
  {
    name: 'create_customer_link',
    title: 'Share with a customer',
    role: 'editor',
    kind: 'write',
    description:
      'Creates a public link to a page for a customer: one Giordano product against one or more competitors, or a whole saved comparison. Anyone with the link can open it, without an account, for 90 days, and print it as PDF. Internal replies are never included. For another language: call preview_customer_page, translate the texts yourself and pass them in translations; numbers, names and fixed USP terms must stay the same. Show the user what will be shared and ask before you call this.',
    input: obj({
      ...SHARE_INPUT,
      language: str('Language of the page. Default en.', { enum: Object.keys(LANGUAGES) }),
      translations: list(obj({ english: str('Text from texts_to_translate', { minLength: 1, maxLength: 1000 }), translated: str('The translation', { minLength: 1, maxLength: 1200 }) }, ['english', 'translated']), 'Required for another language', { maxItems: 200 }),
    }),
    async run(a, ctx) {
      const made = await shared(a, ctx.db);
      let { content } = made;
      if (a.language && a.language !== 'en') {
        const map = Object.fromEntries((a.translations ?? []).map((t) => [t.english, t.translated]));
        const wrong = textsOf(content)
          .map((t) => [t, Object.hasOwn(map, t) ? translationProblem(t, map[t], made.fixed) : 'has no translation'])
          .filter(([, why]) => why);
        if (wrong.length) throw new ToolError(`Not shared yet. ${wrong.slice(0, 8).map(([t, why]) => `"${t.slice(0, 60)}" ${why}`).join('. ')}.${wrong.length > 8 ? ` And ${wrong.length - 8} more.` : ''}`);
        content = translateContent(content, a.language, map);
      }
      const saved = shareFromRow(check(await ctx.db.from('shares').insert({ title: made.title, content }).select('id,title,expires_at,created_at').single()));
      return { link: `${ctx.appUrl}?share=${saved.id}`, works_until: saved.expires, customer_sees: content };
    },
  },
  {
    name: 'list_customer_links',
    title: 'Customer links and how often they were opened',
    role: 'viewer',
    kind: 'read',
    description: 'Links that were shared with customers: until when they work, how often they were opened and when. Colleagues who are signed in do not count. Also the number of links made per month.',
    input: obj({}),
    async run(_args, { db, appUrl }) {
      const [shares, opens] = await Promise.all([db.from('shares').select('id,title,expires_at,created_at').order('created_at', { ascending: false }), db.from('share_opens').select('share_id,opened_at').order('opened_at', { ascending: false }).limit(5000)]);
      const rows = check(shares).map(shareFromRow);
      const seen = check(opens);
      const months = {};
      for (const r of rows) months[r.created.slice(0, 7)] = (months[r.created.slice(0, 7)] ?? 0) + 1;
      return {
        links: rows.map((r) => {
          const mine = seen.filter((o) => o.share_id === r.id);
          return { id: r.id, title: r.title, link: `${appUrl}?share=${r.id}`, made_on: r.created, works_until: r.expires, times_opened: mine.length, last_opened: mine[0]?.opened_at ?? null, first_opened: mine.at(-1)?.opened_at ?? null };
        }),
        links_made_per_month: months,
      };
    },
  },
];
