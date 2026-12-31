// Keeps every specification short and in the same notation, so values line up
// in the comparison: "145 g", "30", "Recycled PP", "299 × 299 mm", "Yes".

/** Format hints sent to the AI, per field. */
export const FORMATS = {
  'Egg size': 'egg weight range or size class, max 4 words, e.g. "Up to 64 g", "53–63 g", "Medium to large"',
  'Tray weight': 'empty tray weight in grams as a number with unit, e.g. "145 g"',
  'Eggs per tray': 'number of eggs per tray as a number, e.g. "30"',
  Material: 'plastic type, max 3 words, e.g. "HDPE", "Recycled PP", "Virgin PP"',
  Footprint: 'outer length × width in mm, e.g. "299 × 299 mm"',
  Customisation: 'max 6 words, e.g. "RAL colours, logo tag", "No customisation"',
  'Key benefit': 'main selling point, max 6 words',
  Handling: 'max 3 words, e.g. "Stackable", "Washable, stackable"',
  'Intended use': 'max 5 words, e.g. "Chicken eggs", "Duck and goose eggs"',
};
export const formatFor = (label) => FORMATS[label] ?? 'short value, max 6 words; use "Yes" or "No" for yes/no features';

const MATERIALS = [
  [/recycled\s*(pp|polypropylene)/i, 'Recycled PP'],
  [/virgin\s*hdpe/i, 'Virgin HDPE'],
  [/hdpe|high[-\s]density polyethylene/i, 'HDPE'],
  [/ldpe|low[-\s]density polyethylene/i, 'LDPE'],
  [/virgin\s*(pp|polypropylene)/i, 'Virgin PP'],
  [/\bpp\b|polypropylene/i, 'PP'],
  [/\bpet\b|polyethylene terephthalate/i, 'PET'],
  [/\bps\b|polystyrene/i, 'PS'],
  [/pulp|cardboard|fibre|fiber/i, 'Moulded pulp'],
];

const num = (s) => {
  const m = String(s).replace(',', '.').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};
/** End of the first part of a text. A dot in "7.82 kg" is not an end. */
const END = /\.(?!\d)|[;(]/;
const STOP = /^(a|an|and|or|the|of|in|for|to|with|by|from|at|on|is|are|which|that)$/i;
/** First `max` words, without a dangling "for", "and" or comma at the end. */
const words = (s, max) => {
  const list = String(s).trim().split(/\s+/).slice(0, max);
  while (list.length > 1 && STOP.test(list[list.length - 1])) list.pop();
  return list.join(' ').replace(/[,:;\s]+$/, '');
};
const tidy = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^(the|this|it)\s+(product|tray|item)?\s*(is|has|offers|features|comes with)?\s*/i, '')
    .replace(/[.;:]+$/, '')
    .trim();

/** Number in grams from "145 g", "0.145 kg", "5.1 oz". */
export function grams(value) {
  let s = String(value ?? '').toLowerCase();
  const kilos = /\bkgs?\b|\d\s*kg|kilo/.test(s);
  // "7,820 g" is a thousands separator, "7,82 kg" and "7,820 kg" are decimals.
  if (!kilos) s = s.replace(/(\d{1,3})[.,](\d{3})(?!\d)/, '$1$2');
  const n = num(s);
  if (n === null) return null;
  if (kilos) return Math.round(n * 1000 * 10) / 10;
  if (/\boz\b|ounce/.test(s)) return Math.round(n * 28.3495 * 10) / 10;
  return n;
}

/** Short, comparable value for a field. Returns '' when nothing usable is left. */
export function normalize(label, value) {
  if (value === null || value === undefined) return '';
  const raw = tidy(value);
  if (!raw) return '';
  switch (label) {
    case 'Tray weight': {
      const g = grams(raw);
      return g ? String(g) : '';
    }
    case 'Eggs per tray': {
      const m = raw.match(/(\d{1,3})\s*(?:eggs|cells|-cell|x)?/i);
      const n = m ? Number(m[1]) : null;
      return n && n > 0 && n < 400 ? String(n) : '';
    }
    case 'Footprint': {
      const m = raw.replace(/,/g, '.').match(/(\d+(?:\.\d+)?)\s*(mm|cm|in|")?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|")?/i);
      if (!m) return '';
      const trailing = raw.match(/(mm|cm|in|")\s*$/i)?.[1];
      const unit = (m[4] || m[2] || trailing || 'mm').toLowerCase();
      const f = unit === 'cm' ? 10 : unit === 'in' || unit === '"' ? 25.4 : 1;
      const a = Math.round(Number(m[1]) * f * 10) / 10;
      const b = Math.round(Number(m[3]) * f * 10) / 10;
      return `${a} × ${b}`;
    }
    case 'Material': {
      const hit = MATERIALS.find(([r]) => r.test(raw));
      return hit ? hit[1] : words(raw, 3);
    }
    case 'Egg size': {
      const range = raw.match(/(\d{2,3})\s*(?:-|–|to)\s*(\d{2,3})\s*g/i);
      if (range) return `${range[1]}–${range[2]} g`;
      const upto = raw.match(/(?:up to|max(?:imum)?|≤)\s*(\d{2,3})\s*g/i);
      if (upto) return `Up to ${upto[1]} g`;
      return words(raw.split(/[,(]/)[0], 4);
    }
    case 'Handling':
      return words(raw.split(/\.(?!\d)|[;(,]/)[0], 3);
    case 'Customisation':
    case 'Key benefit':
      return words(raw.split(END)[0].replace(/^(it|the \w+)\s+(is|has)\s+/i, ''), 6);
    case 'Intended use':
      return words(raw.split(/\.(?!\d)|[;(,]/)[0], 5);
    default: {
      if (/^(yes|true|included|available)\b/i.test(raw)) return 'Yes';
      if (/^(it|the \w+)?\s*(is|has|offers|features)\s+(uv|bpa|food|stack|wash|recycl)/i.test(raw)) return 'Yes';
      if (/^(no|none|not (available|included|offered))\b/i.test(raw)) return 'No';
      return words(raw.split(END)[0].replace(/^(it|the \w+)\s+(is|has)\s+/i, ''), 6);
    }
  }
}
