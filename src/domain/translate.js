// The customer version in the language of the customer. USPs with fixed wording,
// names and numbers stay exactly as they are.
export const LANGUAGES = { en: 'English', nl: 'Dutch', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', pl: 'Polish', tr: 'Turkish', ru: 'Russian', uk: 'Ukrainian', ar: 'Arabic', zh: 'Chinese', vi: 'Vietnamese', id: 'Indonesian' };
export const RTL = ['ar'];

/** Fixed texts on the page itself. */
export const LABELS = {
  compared: 'compared with',
  current: 'your current product',
  detail: 'Detail',
  unknown: 'Not mentioned',
  based: 'Based on public product information',
  print: 'Print or save as PDF',
  against: 'Compared with',
};

/** Every text that needs a translation, once. */
export const textsOf = (c) =>
  [...new Set([...Object.values(LABELS), c.message, ...c.rivals.flatMap((r) => [...(/^(Supplier [A-D]|Current supplier)$/.test(r.name) ? [r.name] : []), ...r.points.flatMap((p) => [p.title, p.why])]), ...c.rows.flatMap((r) => [r.name, r.own, ...r.rivals])])].filter((t) => t && /\p{L}{3}/u.test(t));

/** Words that may not change, for the texts they occur in. */
export const fixedTerms = (group, c) => [...new Set([...group.claims, c.own.name, ...c.rivals.map((r) => r.name).filter((n) => !/^(Supplier [A-D]|Current supplier)$/.test(n))])];

const numbers = (t) => (t.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, '')).sort().join('|');

/** Why a translation cannot be used, or ''. */
export function translationProblem(source, result, fixed) {
  if (typeof result !== 'string' || !result.trim()) return 'is empty';
  if (numbers(source) !== numbers(result)) return 'has other numbers than the original';
  // The longest term first, so "Virgin plastic" is not also checked as "plastic".
  const lost = fixed.find((t) => source.includes(t) && !result.toLowerCase().includes(t.toLowerCase()));
  return lost ? `must keep "${lost}" as it is` : '';
}

/** Fills translations in. `map` is { English text: translation }. Text without one stays English. */
export function translateContent(c, language, map) {
  const t = (s) => (s && Object.hasOwn(map, s) ? map[s].trim().slice(0, 1200) : s);
  return {
    ...c,
    language,
    labels: Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, t(v)])),
    message: t(c.message),
    rivals: c.rivals.map((r) => ({ ...r, name: t(r.name), points: r.points.map((p) => ({ title: t(p.title), why: t(p.why) })) })),
    rows: c.rows.map((r) => ({ name: t(r.name), own: t(r.own), rivals: r.rivals.map(t) })),
  };
}
