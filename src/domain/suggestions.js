// A company that AI found becomes a competitor once someone approves it.
import { pageSpecs } from './specs.js';
import { setSource } from './sources.js';

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** The product this company already has in the library, for the same page or name. */
export const libraryHit = (products, groupId, s) => products.find((x) => !x.own && x.groupId === groupId && (x.url === s.url || (same(x.brand, s.company) && same(x.name, s.product)))) ?? products.find((x) => !x.own && x.groupId === groupId && same(x.brand, s.company));

export function suggestionToProduct(s, own, group, competesWith) {
  const { fields, extras } = pageSpecs({ specs: s.specs }, group);
  return {
    brand: s.company,
    name: s.product.slice(0, 60),
    url: s.url,
    country: s.country,
    description: s.description,
    usps: s.claims,
    groupId: own.groupId,
    competesWith,
    fields: { ...fields },
    extras,
    sources: setSource({}, [...Object.keys(fields), ...Object.keys(extras)], { url: s.url }),
    origin: new URL(s.url).hostname.replace(/^www\./, '').slice(0, 80),
  };
}
