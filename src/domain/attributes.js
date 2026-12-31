import { state, byId, products, rawText } from '../state.js';
import { fmt, cut } from '../lib/format.js';
import { grams } from './normalize.js';

/** Fixed product fields, in the order the comparison shows them. */
export const FIELDS = [
  { label: 'Egg size', col: 'egg_size' },
  { label: 'Tray weight', col: 'tray_weight_g', unit: ' g', number: true },
  { label: 'Eggs per tray', col: 'eggs_per_tray', number: true, integer: true },
  { label: 'Material', col: 'material' },
  { label: 'Footprint', col: 'footprint_mm', unit: ' mm' },
  { label: 'Customisation', col: 'customisation' },
  { label: 'Key benefit', col: 'key_benefit' },
  { label: 'Handling', col: 'handling' },
  { label: 'Intended use', col: 'intended_use' },
];
export const fieldNames = FIELDS.map((f) => f.label);
export const fieldByLabel = (label) => FIELDS.find((f) => f.label === label);

/** Rows shown on the "USPs" tab, besides the rows a user added. */
export const uspFields = ['Customisation', 'Key benefit', 'Handling', 'Intended use'];

/** Extra attributes we know from the product library. */
export const extraNames = [
  'UV protection',
  'Tray height',
  'Logo tag',
  'Warranty',
  'Weight tolerance',
  'Recycled material',
  'Standard packing',
  'BPA free',
  'Hygiene treatment',
  'Cell dimensions',
  'Order minimum for customisation',
  '20 ft container',
  'Product code',
];

const aliases = [
  [/uv|sunlight|zonlicht/i, 'UV protection'],
  [/height|hoogte/i, 'Tray height'],
  [/logo|branding/i, 'Logo tag'],
  [/warranty|garantie/i, 'Warranty'],
  [/tolerance|tolerantie/i, 'Weight tolerance'],
  [/recycled|recycl|gerecycled/i, 'Recycled material'],
  [/packing|verpakking/i, 'Standard packing'],
  [/bpa/i, 'BPA free'],
  [/hygiene|hygiëne|bsa/i, 'Hygiene treatment'],
  [/cell dim|celmaat/i, 'Cell dimensions'],
  [/minimum|moq/i, 'Order minimum for customisation'],
  [/container/i, '20 ft container'],
  [/sku|product code/i, 'Product code'],
  [/egg size|egg weight|eigewicht|eiergewicht/i, 'Egg size'],
  [/gewicht|weight|grams/i, 'Tray weight'],
  [/capaciteit|capacity|how many|aantal/i, 'Eggs per tray'],
  [/materiaal|material/i, 'Material'],
  [/afmetingen|dimension|length/i, 'Footprint'],
  [/colour|color|kleur/i, 'Customisation'],
];

/** Turns a free question ("does it have UV protection?") into a row name. */
export function norm(q) {
  return (
    [...fieldNames, ...extraNames].find((s) => s.toLowerCase() === q.toLowerCase()) ||
    aliases.find(([r]) => r.test(q))?.[1] ||
    q
  );
}

/** Value with unit, or "Not listed". Used in answers and summaries. */
export function val(p, label) {
  const v = p.fields[label];
  if (v === null || v === undefined || v === '') return 'Not listed';
  return v + (fieldByLabel(label)?.unit ?? '');
}

/** Saved value for a product and row, without review overrides. */
export function base(p, k) {
  if (!p) return '';
  if (fieldNames.includes(k)) {
    const v = p.fields[k];
    return v === null || v === undefined || v === '' ? '' : val(p, k);
  }
  return p.extras?.[k] || '';
}

export const overrideKey = (id, k) => JSON.stringify([id, k]);
export const isReviewed = (id, k) => Object.hasOwn(state.d.over, overrideKey(id, k));

/** Value shown in the comparison: review override, saved value, or a match in page text. */
export function get(id, k) {
  const p = byId(id);
  if (!p) return '';
  const over = state.d.over[overrideKey(id, k)];
  if (over !== undefined && over !== null) return over;
  return base(p, k) || (!fieldNames.includes(k) ? extract(rawText(p), k) : '');
}

export function display(id, k) {
  const v = get(id, k);
  if (!state.imperial || !v) return v;
  if (k === 'Footprint') return v.replace(/[\d.]+/g, (x) => fmt(x / 25.4)).replace('mm', 'in');
  if (k === 'Tray weight' || k === 'Egg size') return v.replace(/[\d.]+/g, (x) => fmt(x / 28.3495)).replace(/ g$/, ' oz');
  return v;
}

/** Visible rows, pinned rows first. */
export function keys() {
  const d = state.d;
  return allRows()
    .filter((k) => !d.hide.includes(k))
    .sort((a, b) => state.pins.includes(b) - state.pins.includes(a));
}

/** Rows of the product group. A fixed field of another group only shows when a product has a value for it. */
export function allRows() {
  const ps = products();
  const group = state.groups.find((g) => g.id === (ps.find((p) => p.own) ?? ps[0])?.groupId);
  const names = group ? [...group.attributes.map((a) => a.attr), ...fieldNames.filter((k) => ps.some((p) => base(p, k)))] : fieldNames;
  return [...new Set([...state.d.rows, ...names])];
}

/** Finds a value for a row in pasted text or page text. */
export function extract(s, k) {
  if (!s) return '';
  const flat = s.replace(/\s+/g, ' ');
  const patterns = {
    'Tray weight': /(?:tray )?weight\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|oz)\b/i,
    'Eggs per tray': /(\d{1,3})[ -]*(?:eggs|cells)\b/i,
    Material: /\b((?:virgin |recycled )?(?:HDPE|PET|PP|polypropylene|polystyrene))\b/i,
    Footprint: /(\d{2,4})\s*[x×*]\s*(\d{2,4})(?:\s*[x×*]\s*\d+)?\s*mm/i,
    'Tray height': /\d+\s*[x×*]\s*\d+\s*[x×*]\s*(\d+)\s*mm/i,
    'UV protection': /\b(uv[ -](?:stabili[sz]ed|resistant|protected))\b/i,
    'Egg size': /((?:up to |\d+[-–])?\d+\s*g)\s*(?:per egg|eggs)/i,
  };
  const r = patterns[k];
  const a = r && flat.match(r);
  if (a) {
    // Without a thousands separator: "7,820 g" would be read back as 7.82 g.
    if (k === 'Tray weight') return `${grams(`${a[1]} ${a[2]}`)} g`;
    if (k === 'Footprint') return a[1] + ' × ' + a[2] + ' mm';
    if (k === 'Tray height') return a[1] + ' mm';
    return a[1];
  }
  const lines = s.split(/[\n;|]/).map((x) => x.trim()).filter(Boolean);
  const i = lines.findIndex((x) => x.toLowerCase().startsWith(k.toLowerCase()));
  return i < 0 ? '' : cut(lines[i].slice(k.length).replace(/^\s*[:=–-]?\s*/, '') || lines[i + 1]).slice(0, 85);
}

/** Text a product can be found by. */
export const searchText = (p) =>
  [p.brand, p.name, p.url, ...Object.values(p.fields), ...Object.values(p.extras ?? {})].join(' ').toLowerCase();
