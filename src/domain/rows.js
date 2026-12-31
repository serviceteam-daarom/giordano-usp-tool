import { FIELDS } from './attributes.js';

// ---------------------------------------------------------------------------
// Mapping between database rows and the objects the views and the MCP server use
// ---------------------------------------------------------------------------

export function productFromRow(r) {
  const fields = {};
  for (const f of FIELDS) fields[f.label] = r[f.col] === null || r[f.col] === undefined ? null : r[f.col];
  if (fields['Tray weight'] !== null) fields['Tray weight'] = Number(fields['Tray weight']);
  return {
    id: r.id,
    slug: r.slug,
    brand: r.brand,
    name: r.name,
    own: r.is_own,
    image: r.image_path,
    brandId: r.brand_id ? Number(r.brand_id) : null,
    url: r.source_url,
    fields,
    extras: r.extras ?? {},
    notes: r.field_notes ?? {},
    origin: r.data_origin,
    raw: r.raw_text ?? '',
    createdBy: r.created_by,
    groupId: Number(r.group_id ?? 1),
    description: r.description ?? '',
    applications: r.applications ?? [],
    keywords: r.keywords ?? [],
    usps: r.usps ?? [],
    uspsNot: r.usps_not ?? [],
    country: r.country ?? '',
    competesWith: (r.competes_with ?? []).map(Number),
    variants: r.variants ?? [],
    sources: r.field_sources ?? {},
    status: r.status ?? 'active',
    checkedAt: r.source_checked_at ?? null,
    createdAt: r.created_at ?? null,
  };
}

export function productToRow(p) {
  const row = {
    brand: p.brand,
    name: p.name,
    source_url: p.url || null,
    image_path: p.image || null,
    raw_text: p.raw || null,
    extras: p.extras ?? {},
    data_origin: p.origin ?? 'User supplied',
    description: p.description?.slice(0, 2000) || null,
    applications: p.applications ?? [],
    keywords: p.keywords ?? [],
    usps: p.usps ?? [],
    usps_not: p.uspsNot ?? [],
    country: p.country || null,
    competes_with: p.competesWith ?? [],
    field_notes: p.notes ?? {},
    variants: p.variants ?? [],
    field_sources: p.sources ?? {},
    status: p.status ?? 'active',
  };
  if (p.groupId) row.group_id = p.groupId;
  for (const f of FIELDS) row[f.col] = p.fields[f.label] ?? null;
  return row;
}

export function comparisonFromRow(r) {
  return {
    id: r.id,
    name: r.name,
    list: (r.product_ids ?? []).map(Number),
    pins: r.pins ?? [],
    rows: r.added_rows ?? [],
    hide: r.hidden_rows ?? [],
    over: r.overrides ?? {},
    diff: r.show_diff,
    us: r.imperial,
    note: r.note ?? '',
    qty: r.egg_qty,
    position: r.position,
  };
}

export function comparisonToRow(d) {
  return {
    name: d.name,
    product_ids: d.list,
    pins: d.pins ?? [],
    added_rows: d.rows ?? [],
    hidden_rows: d.hide ?? [],
    overrides: d.over ?? {},
    show_diff: !!d.diff,
    imperial: !!d.us,
    note: d.note || null,
    egg_qty: d.qty ?? null,
    position: d.position ?? 0,
  };
}

export const brandFromRow = (r) => ({ id: Number(r.id), name: r.name, own: r.is_own, logo: r.logo_path ?? null, website: r.website ?? '', country: r.country ?? '' });

export const questionFromRow = (r) => ({
  id: r.id,
  productId: r.product_id,
  q: r.question,
  draft: r.draft,
  done: r.done,
  demo: r.is_sample,
});

export const groupFromRow = (r) => ({ id: Number(r.id), name: r.name, attributes: r.attributes ?? [], claims: r.claims ?? [] });
export const groupToRow = (g) => ({ name: g.name, attributes: g.attributes, claims: g.claims });
export const searchFromRow = (r) => ({ productId: Number(r.product_id), country: r.country, words: r.words ?? [], found: r.found, leftOut: r.left_out ?? [], at: r.searched_at });
export const shareFromRow = (r) => ({ id: r.id, title: r.title, expires: r.expires_at, created: r.created_at });
export const suggestionFromRow = (r) => ({
  id: Number(r.id),
  productId: Number(r.product_id),
  company: r.company,
  product: r.product_name,
  country: r.country ?? '',
  url: r.url,
  description: r.description ?? '',
  claims: r.claims ?? [],
  specs: r.specs ?? {},
  status: r.status,
  reason: r.reason ?? '',
  libraryId: r.library_product_id ? Number(r.library_product_id) : null,
  found: r.created_at,
});
export const jobFromRow = (r) => ({ id: r.id, productId: Number(r.product_id), countries: r.countries ?? [], status: r.status, current: r.current ?? null, results: r.results ?? [], started: r.created_at, updated: r.updated_at });
export const changeFromRow = (r) => ({ id: Number(r.id), table: r.table_name, rowId: r.row_id, label: r.label, action: r.action, columns: r.changed_columns ?? [], before: r.before ?? null, after: r.after ?? null, by: r.changed_by_name ?? '', at: r.changed_at });
