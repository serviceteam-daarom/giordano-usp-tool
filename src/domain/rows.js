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
    logo: r.logo_path,
    url: r.source_url,
    fields,
    extras: r.extras ?? {},
    notes: r.field_notes ?? {},
    origin: r.data_origin,
    raw: r.raw_text ?? '',
    createdBy: r.created_by,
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
  };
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

export const questionFromRow = (r) => ({
  id: r.id,
  productId: r.product_id,
  q: r.question,
  draft: r.draft,
  done: r.done,
  demo: r.is_sample,
});
