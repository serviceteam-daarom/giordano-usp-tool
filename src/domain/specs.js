// Turns what was read on a page into values for a product group.
import { fieldByLabel, extract } from './attributes.js';
import { normalize, formatFor, grams } from './normalize.js';

/** What the server needs to know to read a page for this group. */
export const readingFor = (group) => ({
  claims: group.claims,
  specs: group.attributes.map((a) => ({ name: a.attr, hint: [a.name !== a.attr ? a.name : '', fieldByLabel(a.attr) ? formatFor(a.attr) : a.unit ? `number with unit, in ${a.unit}` : ''].filter(Boolean).join('; ') || 'short value, max 6 words' })),
});

/** Page values in our notation: { fields, extras }. */
export function pageSpecs(page, group) {
  const fields = {};
  const extras = {};
  for (const a of group.attributes) {
    const f = fieldByLabel(a.attr);
    const found = page.specs?.[a.attr] || (f && page.text && !page.read_by_ai ? extract(page.text, a.attr) : '');
    if (!found) continue;
    if (!f) extras[a.attr] = found;
    else {
      const v = f.number || f.unit ? normalize(a.attr, found) : found;
      if (v) fields[a.attr] = f.number ? Number(v) : v;
    }
  }
  return { fields, extras };
}

const SIZE = /\d+(?:[.,]\d+)?\s*(?:mm|cm)?\s*[x×*]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm)?\s*[x×*]\s*\d+(?:[.,]\d+)?)?\s*(?:mm|cm)\b/i;
const round = (n) => Math.round(n * 1000) / 1000;

function weight(flat, unit) {
  const m = flat.match(/\bweight\b[^\d]{0,24}(\d+(?:[.,]\d+)*)\s*(kg|g|oz)\b/i) ?? flat.match(/\bweight\s*\((kg|g)\)[^\d]{0,12}(\d+(?:[.,]\d+)*)/i);
  if (!m) return '';
  const g = /\d/.test(m[1]) ? grams(`${m[1]} ${m[2]}`) : grams(`${m[2]} ${m[1]}`);
  if (!g) return '';
  return unit === 'g' || (!unit && g < 1000) ? `${g} g` : `${round(g / 1000)} kg`;
}

/**
 * Specifications that can be read from page text without AI. With a product group only
 * the details of that group, so a crate never gets a "Tray weight". Without a group:
 * neutral names.
 */
export function readSpecs(text, group) {
  const flat = text.replace(/\s+/g, ' ');
  const size = (flat.match(SIZE)?.[0] ?? '').replace(/\s*[x*×]\s*/g, ' × ');
  const out = {};
  if (!group) {
    const found = { Weight: weight(flat, ''), Size: size, Material: normalize('Material', extract(text, 'Material')), Warranty: flat.match(/(\d+\s+years?)\s+warranty|warranty[^\d]{0,12}(\d+\s+years?)/i)?.slice(1).find(Boolean) };
    return Object.fromEntries(Object.entries(found).filter(([, v]) => v));
  }
  for (const { attr, unit } of group.attributes) {
    const f = fieldByLabel(attr);
    let v = '';
    if (f) {
      v = attr === 'Tray weight' ? String(grams(weight(flat, 'g')) ?? '') : normalize(attr, extract(text, attr));
      if (!v && attr === 'Footprint') v = normalize(attr, size);
      if (!v && attr === 'Egg size') v = normalize(attr, flat.match(/(?:up to|max(?:imum)?)\s*\d{2,3}\s*g\b|\d{2,3}\s*(?:-|–|to)\s*\d{2,3}\s*g\b/i)?.[0]);
      if (v) v += f.unit ?? '';
    } else if (/weight/i.test(attr)) v = weight(flat, unit);
    else if (/size$/i.test(attr)) v = size;
    else v = extract(text, attr).slice(0, 90);
    if (v) out[attr] = v;
  }
  return out;
}

