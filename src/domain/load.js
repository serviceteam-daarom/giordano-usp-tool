// How many pieces, pallets and containers does a customer need? For every product group.
import { fieldNames, base } from './attributes.js';
import { grams } from './normalize.js';

export const CONTAINERS = ['20 ft container', '40 ft container', '40 ft high cube', 'Standard truck 80 m3'];
const HOLDS = { 'Eggs per tray': 'eggs', 'Eggs per crate': 'eggs', 'Birds per crate': 'birds', 'Birds per container': 'birds', 'Birds per drinker': 'birds', 'Birds per feeder': 'birds' };
const WEIGHTS = ['Tray weight', 'Crate weight', 'Container weight', 'Pallet weight', 'Panel weight', 'Drinker weight', 'Feeder weight', 'Product weight', 'Device weight'];

const whole = (s) => {
  const m = String(s ?? '').trim().match(/^(\d{1,3}(?:,\d{3})+|\d+)(?!\d|[.,]\d)/);
  return m ? Number(m[1].replaceAll(',', '')) : null;
};

/** What one piece holds: { per, what, text }. The lowest number of a range, so nobody orders too few. */
export function contents(p) {
  for (const [attr, what] of Object.entries(HOLDS)) {
    const text = base(p, attr);
    // "16 rotisserie or 6 adult chickens" has no single answer.
    const per = / or |;|,\s*\D/.test(text) ? null : whole(text);
    if (per) return { per, what, text: String(text) };
  }
  return null;
}
export function pieceGrams(p) {
  for (const attr of WEIGHTS) {
    const v = base(p, attr);
    if (v && !/below|up to|from|to\s/i.test(v)) return grams(v);
  }
  return null;
}
function pack(p) {
  const m = String(p.extras['Standard packing'] ?? '').match(/^([\d,]+)\s+per\s+(pallet|carton|stack)/i);
  if (m) return { per: whole(m[1]), unit: m[2].toLowerCase() };
  const per = whole(p.extras['Standard packing']);
  return per && !/^per/i.test(p.extras['Standard packing']) && fieldNames.some((k) => k === 'Eggs per tray' && base(p, k)) ? { per, unit: 'standard pack' } : null;
}

/** `pieces`, or `amount` of what the product holds (eggs or birds). */
export function orderLoad(p, { pieces, amount }) {
  const holds = contents(p);
  if (!pieces && amount && holds) pieces = Math.ceil(amount / holds.per);
  if (!(pieces > 0)) return null;
  const g = pieceGrams(p);
  const packed = pack(p);
  return {
    pieces,
    holds,
    emptyKg: g === null ? null : Math.round((pieces * g) / 100) / 10,
    packs: packed?.per ? { unit: packed.unit, per: packed.per, number: Math.ceil(pieces / packed.per) } : null,
    containers: CONTAINERS.map((name) => ({ name, per: whole(p.extras[name]) }))
      .filter((c) => c.per)
      .map(({ name, per }) => ({ name, per, number: Math.ceil(pieces / per), lastFilled: Math.max(1, Math.round((((pieces - 1) % per) + 1) / per * 100)) })),
  };
}
export const canCalculate = (p) => !!orderLoad(p, { pieces: 1 })?.containers.length || !!contents(p);
