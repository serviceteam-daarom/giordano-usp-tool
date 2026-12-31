// Loads the workspace for one MCP call and reuses the domain code of the tool,
// so a brief, CSV or value read by an AI is the same as on screen.
import { state } from '../src/state.js';
import * as C from '../src/domain/compare.js';
import { sourceOf } from '../src/domain/sources.js';
import { brandFromRow, productFromRow, comparisonFromRow, questionFromRow, groupFromRow, searchFromRow } from '../src/domain/rows.js';
import { FIELDS, fieldNames, fieldByLabel, extraNames, keys, get, isReviewed } from '../src/domain/attributes.js';
import { normalize } from '../src/domain/normalize.js';
import { ToolError } from './protocol.js';

export function check({ data, error }) {
  if (error) throw error;
  return data;
}

export async function loadProducts(db) {
  return check(await db.from('products').select('*').order('is_own', { ascending: false }).order('id')).map(productFromRow);
}
export async function loadComparisons(db) {
  return check(await db.from('comparisons').select('*').order('position').order('created_at')).map(comparisonFromRow);
}
export async function loadQuestions(db) {
  return check(await db.from('questions').select('*').order('created_at', { ascending: false })).map(questionFromRow);
}
export async function loadGroups(db) {
  return check(await db.from('product_groups').select('*').order('id')).map(groupFromRow);
}
export async function loadBrands(db) {
  return check(await db.from('brands').select('*').order('name')).map(brandFromRow);
}
export async function getGroup(db, id) {
  const g = (await loadGroups(db)).find((x) => x.id === id);
  if (!g) throw new ToolError(`No product group with id ${id}. Use list_product_groups to see the ids.`);
  return g;
}

/** Runs synchronous domain code on the whole library, as the tool does on screen. */
export async function withLibrary(db, fn) {
  const [products, groups, brands, searches] = await Promise.all([loadProducts(db), loadGroups(db), loadBrands(db), db.from('market_searches').select('*').order('country').then(check)]);
  Object.assign(state, { products, groups, brands, searches: searches.map(searchFromRow) });
  try {
    return fn(products);
  } finally {
    Object.assign(state, { products: [], groups: [], brands: [], searches: [] });
  }
}

export async function getProduct(db, id) {
  const row = check(await db.from('products').select('*').eq('id', id).maybeSingle());
  if (!row) throw new ToolError(`No product with id ${id}. Use list_products to see the ids.`);
  return productFromRow(row);
}
export async function getComparison(db, id) {
  const row = check(await db.from('comparisons').select('*').eq('id', id).maybeSingle());
  if (!row) throw new ToolError(`No comparison with id ${id}. Use get_workspace to see the ids.`);
  return comparisonFromRow(row);
}

/**
 * Runs `fn` with a comparison "open", as the tool does on screen. `fn` must be
 * synchronous: the domain code reads one shared state object.
 */
export function withComparison(products, comparison, fn, groups = []) {
  const known = new Set(products.map((p) => p.id));
  const d = { ...comparison, list: comparison.list.filter((id) => known.has(id)) };
  Object.assign(state, { products, groups, d, ids: d.list, pins: d.pins, diff: d.diff, imperial: !!d.us });
  state.rawCache.clear();
  try {
    return fn(d);
  } finally {
    Object.assign(state, { products: [], groups: [], d: null, ids: [], pins: [], diff: false, imperial: false });
  }
}

export const productLine = (p) => ({
  id: p.id,
  brand: p.brand,
  brand_id: p.brandId,
  name: p.name,
  giordano_product: p.own,
  product_group_id: p.groupId,
  ...(p.own ? {} : { country: p.country || null }),
  ...(p.status === 'discontinued' ? { no_longer_available: true } : {}),
  url: p.url,
});

/** Only details of its own group, plus whatever else has a value. `groups` comes from loadGroups. */
export function productDetails(p, groups) {
  const group = groups.find((g) => g.id === p.groupId) ?? { name: null, attributes: [] };
  const names = group.attributes.map((a) => a.attr);
  const values = (list) => Object.fromEntries(list.map((k) => [k, C.value(p, group.attributes.find((a) => a.attr === k) ?? { attr: k }) || null]));
  const rest = [...FIELDS.map((f) => f.label), ...Object.keys(p.extras)].filter((k) => !names.includes(k));
  const other = values([...new Set(rest)]);
  return {
    ...productLine(p),
    product_group: group.name,
    image: p.image,
    specifications: values(names),
    other_details: Object.fromEntries(Object.entries(other).filter(([, v]) => v !== null)),
    variants: p.variants.map((v) => ({ name: v.name, code: v.code ?? null, specifications: v.specs ?? {} })),
    sources: Object.fromEntries(Object.keys(p.sources).map((k) => [k, (({ saved: _saved, ...x }) => x)(sourceOf(p, k))])),
    description: p.description || null,
    usps: p.usps,
    ...(p.own ? { applications: p.applications, search_words: p.keywords, usps_we_do_not_have: p.uspsNot } : { competes_with_product_ids: p.competesWith }),
    notes: p.notes,
    status: p.status,
    data_origin: p.origin,
    added_on: p.createdAt?.slice(0, 10) ?? null,
    compared_with_website_on: p.checkedAt?.slice(0, 10) ?? null,
    has_source_text: !!p.raw,
  };
}

/** Full comparison table. Must run inside withComparison. */
export function table(d) {
  const all = keys();
  return {
    id: d.id,
    name: d.name,
    products: d.list.map((id) => productLine(state.products.find((p) => p.id === id))),
    rows: all.map((k) => {
      const values = d.list.map((id) => ({
        product_id: id,
        value: get(id, k) || null,
        ...(isReviewed(id, k) ? { set_in_this_comparison: true } : {}),
      }));
      return { attribute: k, pinned: d.pins.includes(k), differs: new Set(values.map((v) => v.value)).size > 1, values };
    }),
    hidden_rows: d.hide,
    settings: { show_only_differences: d.diff, us_units: d.us, egg_quantity: d.qty, position: d.position },
    note: d.note,
  };
}

/**
 * Known names in their fixed spelling ("uv protection" -> "UV protection"). Unlike
 * the search box in the tool this does not guess: "Material certificate" must
 * never overwrite "Material".
 */
export function attributeName(name) {
  const k = name.trim().replace(/\s+/g, ' ').slice(0, 75);
  return [...fieldNames, ...extraNames].find((s) => s.toLowerCase() === k.toLowerCase()) ?? k;
}

/** Short notation for a comparison cell, with the unit the row uses. */
export function cellValue(label, value, exact) {
  const typed = String(value).trim();
  if (!typed) return '';
  const v = exact ? typed : normalize(label, typed) || typed;
  const unit = fieldByLabel(label)?.unit;
  return unit && /^[\d.]+(\s*[x×]\s*[\d.]+)?$/.test(v) ? v + unit : v;
}

/** Turns { "Tray weight": "0.145 kg", "UV protection": "yes" } into product columns and extras. */
export function toSpecifications(input, exact) {
  const fields = {};
  const extras = {};
  for (const [name, value] of Object.entries(input ?? {})) {
    const label = attributeName(name);
    const empty = value === null || String(value).trim() === '';
    if (!fieldNames.includes(label)) {
      extras[label] = empty ? null : (exact ? String(value).trim() : normalize(label, value) || String(value).trim()).slice(0, 160);
      continue;
    }
    const f = fieldByLabel(label);
    if (empty) {
      fields[label] = null;
      continue;
    }
    // Numbers and dimensions always use the fixed notation, the tool calculates with them.
    const v = exact && !f.number && !f.unit ? String(value).trim() : normalize(label, value) || (f.number || f.unit ? '' : String(value).trim());
    if (!v) throw new ToolError(`"${String(value).slice(0, 60)}" is not a valid ${label}. Example: ${{ 'Tray weight': '145 g', 'Eggs per tray': '30', Footprint: '299 × 299 mm' }[label]}.`);
    fields[label] = f.number ? Number(v) : v.slice(0, 110);
  }
  return { fields, extras };
}
