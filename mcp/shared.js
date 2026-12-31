// Input fields and helpers that several tools use.
import { obj, str, int, bool, list } from './schema.js';
import { ToolError } from './protocol.js';
import { check, loadProducts, loadGroups, getGroup, withComparison, table, attributeName, cellValue, toSpecifications } from './workspace.js';
import { productToRow, comparisonToRow, comparisonFromRow } from '../src/domain/rows.js';
import { FIELDS, extraNames } from '../src/domain/attributes.js';
import { formatFor } from '../src/domain/normalize.js';
import { setSource, STATUS } from '../src/domain/sources.js';
import { asVariant } from '../src/domain/compare.js';
import { safeUrl } from '../src/lib/format.js';

export const PRODUCT_ID = int('Product id, from list_products', { minimum: 1 });
export const COMPARISON_ID = str('Comparison id, from get_workspace', { minLength: 36, maxLength: 36 });
export const QUESTION_ID = int('Question id, from list_questions', { minimum: 1 });
export const PRODUCT_IDS = (text) => list(PRODUCT_ID, text, { minItems: 1, maxItems: 5 });
export const EXACT = bool('Store text values exactly as given instead of shortening them to the fixed notation. Default false.');
export const SPECS = {
  type: 'object',
  description:
    `Attribute name to value. Fixed attributes: ${FIELDS.map((f) => `${f.label} (${formatFor(f.label)})`).join('; ')}. ` +
    `Any other name is stored as an extra attribute, for example ${extraNames.join(', ')}. Use null to clear a value.`,
  additionalProperties: { type: ['string', 'number', 'null'], maxLength: 200 },
};
export const TEXTS = (text, max, items) => list(str('Text', { minLength: 1, maxLength: max }), text, { maxItems: items });
export const PRODUCT_TEXT = {
  description: str('What it is and what it is used for, plain English', { maxLength: 2000 }),
  usps: TEXTS('Full list of selling points the maker claims. Use the wording of the product group (list_product_groups), so the same claim of two companies counts as one.', 60, 30),
  country: str('Country of the company, English name. Empty text removes it.', { maxLength: 60 }),
  product_group_id: int('Product group, from list_product_groups', { minimum: 1 }),
  status: str('discontinued: no longer available. It stays in the library but is no longer compared.', { enum: ['active', 'discontinued'] }),
  notes: { type: 'object', description: 'Attribute name to a note about that value, for example how it was measured. Null removes a note.', additionalProperties: { type: ['string', 'null'], maxLength: 300 } },
  variants: list(
    obj({ name: str('For example "2 doors"', { minLength: 1, maxLength: 60 }), code: str('Product code of this version', { maxLength: 40 }), specifications: { type: 'object', description: 'Only what differs from the product, for example { "Crate weight": "7.88 kg" }', additionalProperties: { type: ['string', 'number'], maxLength: 160 } } }, ['name']),
    'Full list of versions. Replaces the current list. Put size, weight and code of every version here, never as text in one field.',
    { maxItems: 20 },
  ),
  sources: {
    type: 'object',
    description: 'Attribute name to where its value comes from. Null removes it. When you change a value and pass no source, the old source is dropped.',
    additionalProperties: obj({ url: str('Page the value was read on, https', { maxLength: 500 }), date: str('When it was read, YYYY-MM-DD. Default today.', { minLength: 10, maxLength: 10 }), status: str('checked: a person or the source confirms it. unsure: could be wrong. conflicting: sources disagree, explain in note.', { enum: Object.keys(STATUS) }), note: str('Short explanation', { maxLength: 300 }) }, [], { type: ['object', 'null'] }),
  },
  competes_with_product_ids: list(int('Giordano product id', { minimum: 1 }), 'For a competitor: the Giordano products it competes with. An empty list means every product in the group.', { maxItems: 60 }),
  applications: TEXTS('For a Giordano product: how it is applied', 120, 12),
  search_words: TEXTS('For a Giordano product: search words in English that AI uses to find competitors', 80, 12),
  usps_we_do_not_have: TEXTS('For a Giordano product: claims of competitors that Giordano confirmed it does not have', 60, 60),
};
/** Database columns for the texts above that were passed. */
export async function productText(db, a) {
  const patch = {};
  const map = { status: 'status', description: 'description', usps: 'usps', country: 'country', applications: 'applications', search_words: 'keywords', usps_we_do_not_have: 'usps_not', competes_with_product_ids: 'competes_with' };
  for (const [k, col] of Object.entries(map)) if (a[k] !== undefined) patch[col] = Array.isArray(a[k]) ? [...new Set(a[k].map((x) => (typeof x === 'string' ? x.trim() : x)))] : a[k].trim() || null;
  if (a.variants) patch.variants = a.variants.map((v) => ({ name: v.name.trim(), ...(v.code?.trim() ? { code: v.code.trim() } : {}), specs: Object.fromEntries(Object.entries(v.specifications ?? {}).map(([k, x]) => [attributeName(k), cellValue(attributeName(k), x, true).slice(0, 160)])) }));
  if (a.product_group_id !== undefined) patch.group_id = (await getGroup(db, a.product_group_id)).id;
  if (a.competes_with_product_ids?.length) await mustExist(db, [...new Set(a.competes_with_product_ids)]);
  return patch;
}
export const URL_FIELD = (text) => str(text, { maxLength: 500 });
export const PROVIDERS = ['tavily', 'openrouter', 'anthropic', 'openai', 'other'];

export const https = (url) => {
  const u = safeUrl(url);
  if (!u) throw new ToolError('Use a full https:// address.');
  return u;
};

export async function mustExist(db, ids) {
  if (new Set(ids).size !== ids.length) throw new ToolError('A product can only be in a comparison once.');
  const found = check(await db.from('products').select('id').in('id', ids)).map((r) => r.id);
  const missing = ids.filter((id) => !found.includes(id));
  if (missing.length) throw new ToolError(`Unknown product id: ${missing.join(', ')}. Use list_products to see the ids.`);
}

/** Row level security hides rows you may not change, so an empty result means "not allowed". */
export function changed(rows, what) {
  if (!rows?.length) throw new ToolError(`This ${what} does not exist, or your role may not change it. Giordano's own products can only be changed by an admin.`);
  return rows[0];
}

export const saveComparison = async (db, d) => comparisonFromRow(changed(check(await db.from('comparisons').update(comparisonToRow(d)).eq('id', d.id).select()), 'comparison'));
/** The comparison table, as on screen. */
export const show = async (db, d) => {
  const [products, groups] = await Promise.all([loadProducts(db), loadGroups(db)]);
  return withComparison(products, d, table, groups);
};
/** Address in our own storage: { image, warning }. A photo or logo that fails never blocks the rest. */
export async function photo(ctx, url, action = 'image') {
  if (!url) return { image: null };
  if (url.includes('.supabase.co/storage/')) return { image: url };
  try {
    return { image: (await ctx.call('research', { action, url: https(url) })).url };
  } catch (err) {
    if (!(err instanceof ToolError)) throw err;
    return { image: null, warning: `The ${action === 'logo' ? 'logo' : 'photo'} was not saved: ${err.message}. The rest was. Try another address with ${action === 'logo' ? 'save_brand' : 'update_product'}.` };
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Sources after a change: `changedAttrs` got a new value, `given` is what the caller passed. */
export function mergeSources(old, changedAttrs, given = {}, fallbackUrl = null) {
  let out = setSource(old, changedAttrs, fallbackUrl ? { url: fallbackUrl } : null);
  for (const [name, src] of Object.entries(given)) {
    if (src?.date && !DATE.test(src.date)) throw new ToolError(`The date of ${name} must look like 2026-12-31.`);
    out = setSource(out, [attributeName(name)], src && { ...src, url: src.url ? https(src.url) : undefined });
  }
  return out;
}
export const merge = (old, next) => Object.fromEntries(Object.entries({ ...old, ...next }).filter(([, v]) => v !== null && v !== ''));

/** Addresses that mean the same page. */
export const sameUrl = (a, b) => !!a && !!b && plain(a) === plain(b);
const plain = (u) => String(u).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');

/** Database row for a new product. Checks everything, saves nothing. */
export async function newProductRow(a, ctx) {
  if (a.giordano_product && ctx.role !== 'admin') throw new ToolError('Only an admin can add Giordano products.');
  const url = a.url ? https(a.url) : null;
  const spec = toSpecifications(a.specifications, a.keep_exact_text);
  const extras = merge({}, spec.extras);
  const filled = [...Object.keys(spec.fields).filter((k) => spec.fields[k] !== null), ...Object.keys(extras)];
  const row = productToRow({
    brand: a.brand.trim(),
    name: a.name.trim(),
    url,
    raw: a.source_text,
    fields: spec.fields,
    extras,
    notes: merge({}, a.notes ?? {}),
    sources: mergeSources({}, filled, a.sources, url),
    origin: a.data_origin ?? (url ? new URL(url).hostname.replace(/^www\./, '') : 'User supplied'),
  });
  if (a.giordano_product) row.is_own = true;
  return Object.assign(row, await productText(ctx.db, a));
}
export const PRODUCT_FIELDS = {
  brand: str('Brand or company', { minLength: 1, maxLength: 45 }),
  name: str('Product name', { minLength: 1, maxLength: 60 }),
  specifications: SPECS,
  url: URL_FIELD('Product page, https'),
  image_url: str('Photo address, https. JPG, PNG or WebP up to 2 MB. Copied into Tray Studio. When that fails the product is still saved, with a warning.', { maxLength: 1000 }),
  source_text: str('Text the specifications come from', { maxLength: 65000 }),
  data_origin: str('Where the data comes from, for example a website name', { maxLength: 80 }),
  giordano_product: bool('True for a Giordano product (admin only). Default false.'),
  keep_exact_text: EXACT,
  ...PRODUCT_TEXT,
};

/** Database columns for a change to a product: { patch, warning }. Only what was passed. */
export async function productPatch(p, a, ctx) {
  const spec = toSpecifications(a.specifications, a.keep_exact_text);
  const patch = await productText(ctx.db, a);
  if (a.brand !== undefined && a.brand.trim() !== p.brand) patch.brand = a.brand.trim();
  if (a.name !== undefined && a.name.trim() !== p.name) patch.name = a.name.trim();
  if (a.url !== undefined) patch.source_url = a.url ? https(a.url) : null;
  if (a.source_text !== undefined) patch.raw_text = a.source_text || null;
  if (a.data_origin !== undefined) patch.data_origin = a.data_origin || null;
  if (a.notes) patch.field_notes = merge(p.notes, a.notes);
  if (Object.keys(spec.extras).length) patch.extras = merge(p.extras, spec.extras);
  for (const f of FIELDS) if (spec.fields[f.label] !== undefined) patch[f.col] = spec.fields[f.label];
  // A value that really changed no longer has its old source.
  const next = { ...spec.fields, ...spec.extras };
  const moved = Object.keys(next).filter((k) => String(next[k] ?? '') !== String((k in p.fields ? p.fields[k] : p.extras[k]) ?? ''));
  const sources = mergeSources(p.sources, moved, a.sources);
  if (JSON.stringify(sources) !== JSON.stringify(p.sources)) patch.field_sources = sources;
  if (a.compared_with_website) patch.source_checked_at = new Date().toISOString();
  let warning;
  if (a.image_url === '') patch.image_path = null;
  else if (a.image_url) {
    const saved = await photo(ctx, a.image_url);
    warning = saved.warning;
    if (saved.image) patch.image_path = saved.image;
  }
  return { patch, warning };
}

/** The product as one of its versions, chosen by name or code. */
export function variant(p, wanted) {
  if (!wanted) return p;
  const i = p.variants.findIndex((v) => [v.name, v.code].some((x) => x?.toLowerCase() === wanted.trim().toLowerCase()));
  if (i < 0) throw new ToolError(p.variants.length ? `${p.name} has these versions: ${p.variants.map((v) => v.name).join(', ')}.` : `${p.name} has no versions.`);
  return asVariant(p, i);
}
export const VARIANT = (whose) => str(`Version of ${whose}, by name or code, for example "2 doors"`, { maxLength: 60 });
