// What is still missing for each of our products?
import * as C from './compare.js';

/** Details that decide who wins count as important, the rest is nice to have. */
export function gaps(p) {
  const missing = C.missingSpecs(p);
  const doubt = Object.entries(p.sources ?? {}).filter(([, s]) => s.status === 'unsure' || s.status === 'conflicting').map(([k]) => k);
  return {
    photo: !p.image,
    competitors: !C.rivals(p).length,
    description: !p.description,
    searchWords: !p.keywords.length,
    important: missing.filter((a) => a.better !== 'info').map((a) => a.name),
    other: missing.filter((a) => a.better === 'info').map((a) => a.name),
    doubt,
  };
}
export const KINDS = {
  photo: ['No photo', (g) => g.photo],
  competitors: ['No competitors', (g) => g.competitors],
  important: ['Important detail missing', (g) => g.important.length > 0],
  doubt: ['Value to check', (g) => g.doubt.length > 0],
};
